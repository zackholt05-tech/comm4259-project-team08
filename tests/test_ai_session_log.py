"""Tests for the SessionEnd AI-use logging hook (.claude/hooks/ai_session_log.py).

Each test copies the hook and the real AI_USE_LOG.md into a temporary project and feeds it
disposable transcript fixtures, so the repository's own log and ai_sessions/ are never touched.
"""

import datetime as dt
import json
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[1]
HOOK = Path(".claude") / "hooks" / "ai_session_log.py"
SID = "11111111-2222-3333-4444-555555555555"
DRAFT = "**Draft, review:**"
TO_COMPLETE = "**Teammate to complete:** what you checked, changed or rejected."


class Transcript:
    """A disposable Claude Code transcript in the JSONL shape the CLI writes."""

    def __init__(self, path: Path, project: Path):
        self.path, self.project, self.n = path, project, 0

    def _add(self, record: dict) -> None:
        self.n += 1
        record.update(uuid=f"uuid-{self.n}", sessionId=SID, isSidechain=False,
                      timestamp=f"2026-11-30T15:{self.n:02d}:00.000Z")
        with self.path.open("a", encoding="utf-8") as fh:
            fh.write(json.dumps(record) + "\n")

    def user(self, text: str, **extra) -> None:
        self._add({"type": "user", "message": {"role": "user", "content": text}, **extra})

    def claude(self, *blocks: dict) -> None:
        self._add({"type": "assistant",
                   "message": {"role": "assistant", "model": "claude-opus-5-5", "content": list(blocks)}})

    def tool(self, name: str, tool_input: dict, result: str) -> None:
        self.claude({"type": "tool_use", "id": f"tool-{self.n}", "name": name, "input": tool_input})
        self._add({"type": "user", "message": {"role": "user", "content": [
            {"type": "tool_result", "tool_use_id": f"tool-{self.n}", "content": result}]}})

    def first_session(self) -> None:
        self._add({"type": "ai-title", "aiTitle": "Fix the notebook kernel"})
        self.user("<local-command-caveat>Caveat text.</local-command-caveat>", isMeta=True)
        self.user("Fix the kernel | it fails. Mail me at someone@example.com "
                  "<system-reminder>SECRET REMINDER</system-reminder>")
        self.claude({"type": "thinking", "thinking": "PRIVATE THINKING"},
                    {"type": "text", "text": "Checking the notebook kernel."})
        self.tool("Edit", {"file_path": str(self.project / "src" / "x.py"), "old_string": "a",
                           "new_string": "b"}, "The file was updated.")
        self.tool("Bash", {"command": "git commit -m 'Fix kernel'"}, "[zack abc123] Fix kernel")
        self.claude({"type": "text", "text": "Changed the kernel name in src/x.py."})

    def resumed_part(self) -> None:
        self.user("Now also update the README.")
        self.tool("Write", {"file_path": str(self.project / "README.md"), "content": "x"}, "Done.")
        self.claude({"type": "text", "text": "Updated the README."})


@pytest.fixture
def project(tmp_path):
    root = tmp_path / "repo"
    (root / HOOK.parent).mkdir(parents=True)
    (root / "ai_sessions").mkdir()
    shutil.copy2(REPO / HOOK, root / HOOK)
    shutil.copy2(REPO / "AI_USE_LOG.md", root / "AI_USE_LOG.md")
    return root


def set_name(root: Path, name: str = "Test Teammate") -> None:
    (root / ".claude" / "settings.local.json").write_text(
        json.dumps({"env": {"AI_LOG_TEAMMATE": name}}), encoding="utf-8")


def run(root: Path, *args: str, payload: dict | None = None) -> subprocess.CompletedProcess:
    env = {k: v for k, v in os.environ.items() if k not in ("AI_LOG_TEAMMATE", "CLAUDE_PROJECT_DIR")}
    return subprocess.run([sys.executable, str(root / HOOK), *args], cwd=root, env=env, text=True,
                          input=json.dumps(payload) if payload is not None else "",
                          capture_output=True, timeout=60, check=False)


def end(root: Path, transcript: Path, session_id: str = SID) -> subprocess.CompletedProcess:
    return run(root, "end", payload={"session_id": session_id, "transcript_path": str(transcript),
                                     "hook_event_name": "SessionEnd", "reason": "prompt_input_exit"})


def our_rows(root: Path) -> list[str]:
    text = (root / "AI_USE_LOG.md").read_text(encoding="utf-8")
    return [line for line in text.splitlines() if f"ai-log session={SID} " in line]


def cells(row: str) -> list[str]:
    return [c.strip() for c in re.split(r"(?<!\\)\|", row.strip()[1:-1])]


def exports(root: Path) -> list[Path]:
    return sorted((root / "ai_sessions").glob("*.md"))


def test_normal_exit_writes_export_and_one_draft_row(project):
    set_name(project)
    transcript = Transcript(project / "t.jsonl", project)
    transcript.first_session()
    original = (project / "AI_USE_LOG.md").read_text(encoding="utf-8").splitlines()

    result = end(project, transcript.path)

    assert result.returncode == 0, result.stderr
    [export] = exports(project)
    assert export.name.startswith("2026-11-30_test_fix-the-notebook-kernel_11111111")
    body = export.read_text(encoding="utf-8")
    assert body.startswith(f"<!-- ai-log session={SID} last=uuid-{transcript.n} ")
    assert "Fix the kernel | it fails" in body and "Changed the kernel name" in body
    assert "git commit -m 'Fix kernel'" in body and "[zack abc123] Fix kernel" in body
    for hidden in ("SECRET REMINDER", "PRIVATE THINKING", "Caveat text", "someone@example.com"):
        assert hidden not in body
    assert "[email removed]" in body

    updated = (project / "AI_USE_LOG.md").read_text(encoding="utf-8").splitlines()
    [row] = our_rows(project)
    added_at = updated.index(row)
    assert updated[:added_at] + updated[added_at + 1:] == original  # history untouched
    assert updated[added_at - 1].startswith("|") and not updated[added_at + 1].startswith("|")
    expected_date = dt.datetime(2026, 11, 30, 15, 2, tzinfo=dt.UTC).astimezone().date().isoformat()
    date, member, tool, asked, produced, checked, link = cells(row)
    assert (date, member, tool) == (expected_date, "Test Teammate", "Claude Code (Claude Opus 5.5)")
    assert asked.startswith(DRAFT) and "Fix the kernel \\| it fails" in asked
    assert produced.startswith(DRAFT) and "`src/x.py`" in produced and "1 `git commit`" in produced
    assert "*Check:" in produced and "1 possible secret(s) or email address(es) removed" in produced
    assert checked == TO_COMPLETE
    assert link.startswith(f"[{export.name}](ai_sessions/{export.name})")
    status = (project / ".claude" / "ai-log.local" / "status.log").read_text(encoding="utf-8")
    assert f"\tOK\t{SID}\t" in status


def test_resumed_session_updates_the_same_export_and_row(project):
    set_name(project)
    transcript = Transcript(project / "t.jsonl", project)
    transcript.first_session()
    assert end(project, transcript.path).returncode == 0
    transcript.resumed_part()

    result = end(project, transcript.path)

    assert result.returncode == 0, result.stderr
    [export] = exports(project)
    body = export.read_text(encoding="utf-8")
    assert body.count("Fix the kernel | it fails") == 1  # earlier messages are not repeated
    assert body.count("## Resumed session") == 1
    assert body.index("## Resumed session") < body.index("Now also update the README.")
    assert f"last=uuid-{transcript.n} " in body.splitlines()[0]
    [row] = our_rows(project)
    assert "Plus 1 follow-up prompt(s)" in cells(row)[3]
    assert "`src/x.py`, `README.md`" in cells(row)[4]

    assert end(project, transcript.path).returncode == 0  # exiting again with nothing new
    assert exports(project) == [export] and len(our_rows(project)) == 1
    assert export.read_text(encoding="utf-8").count("## Resumed session") == 1


def test_resume_keeps_teammate_edits_in_row_and_export(project):
    set_name(project)
    transcript = Transcript(project / "t.jsonl", project)
    transcript.first_session()
    assert end(project, transcript.path).returncode == 0
    log = project / "AI_USE_LOG.md"
    [row] = our_rows(project)
    old = cells(row)
    edited = [*old[:3], "Fix the notebook kernel (reviewed).", old[4],
              "Zack reran the notebook and rejected one edit.", old[6]]
    log.write_text(log.read_text(encoding="utf-8").replace(row, "| " + " | ".join(edited) + " |"),
                   encoding="utf-8")
    [export] = exports(project)
    export.write_text(export.read_text(encoding="utf-8").replace("Fix kernel", "[redacted by Zack]"),
                      encoding="utf-8")
    transcript.resumed_part()

    result = end(project, transcript.path)

    assert result.returncode == 0, result.stderr
    [row] = our_rows(project)
    now = cells(row)
    assert now[5] == "Zack reran the notebook and rejected one edit."  # verification note kept
    assert now[3] == "Fix the notebook kernel (reviewed)."  # edited summary kept
    assert "`README.md`" in now[4]  # untouched draft column refreshed
    body = export.read_text(encoding="utf-8")
    assert "Fix kernel" not in body and "[redacted by Zack]" in body
    assert "Now also update the README." in body
    assert "kept your edits in 1 column(s)" in result.stderr


def test_missing_identity_fails_clearly_and_writes_nothing(project):
    transcript = Transcript(project / "t.jsonl", project)
    transcript.first_session()
    before = (project / "AI_USE_LOG.md").read_bytes()

    result = end(project, transcript.path)

    assert result.returncode == 2  # SessionEnd shows stderr to the user on exit code 2
    assert "NOT saved" in result.stderr and "AI_LOG_TEAMMATE" in result.stderr
    assert "/export" in result.stderr and str(transcript.path) in result.stderr
    assert (project / "AI_USE_LOG.md").read_bytes() == before and exports(project) == []
    warning = json.loads(run(project, "start").stdout)["systemMessage"]
    assert "name is not set" in warning and "failed" in warning and "/export" in warning

    set_name(project)  # the fix the message asks for, then the manual rerun it prints
    assert run(project, "export", str(transcript.path)).returncode == 0
    assert len(exports(project)) == 1 and len(our_rows(project)) == 1
    assert run(project, "start").stdout == ""  # no warning once fixed


def test_missing_transcript_fails_clearly_and_writes_nothing(project):
    set_name(project)
    before = (project / "AI_USE_LOG.md").read_bytes()
    missing = project / "gone.jsonl"

    result = end(project, missing)

    assert result.returncode == 2
    assert "Transcript not found" in result.stderr and str(missing) in result.stderr
    assert "/export" in result.stderr and f"claude --resume {SID}" in result.stderr
    assert (project / "AI_USE_LOG.md").read_bytes() == before and exports(project) == []


def test_session_without_prompts_is_skipped(project):
    set_name(project)
    transcript = Transcript(project / "t.jsonl", project)
    transcript.user("<command-name>/model</command-name><command-args></command-args>")
    before = (project / "AI_USE_LOG.md").read_bytes()

    assert end(project, transcript.path).returncode == 0
    assert (project / "AI_USE_LOG.md").read_bytes() == before and exports(project) == []


def test_secrets_in_tool_output_are_removed(project):
    set_name(project)
    transcript = Transcript(project / "t.jsonl", project)
    transcript.user("Show me the config.")
    secrets = ["hunter2pass", "tok_abcdef123456", "s3cr3tvalue",
               "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N",
               "abcdefghijklmnop1234", "pa55word"]
    transcript.tool("Bash", {"command": "cat .env"},
                    f"DB_PASSWORD={secrets[0]}\nexport GITHUB_TOKEN='{secrets[1]}'\n"
                    f'{{"api_key": "{secrets[2]}"}}\njwt {secrets[3]}\n'
                    f"Authorization: Bearer {secrets[4]}\nhttps://zack:{secrets[5]}@example.org/repo")
    # Quoted values inside tool inputs, a URL password containing "@", and a token-only userinfo.
    inputs = ["quotedpass1", "w0rd@x9", "qwertyuiop12", "zzzzzz999999"]
    transcript.tool("Bash", {"command": f'export DB_PASSWORD="{inputs[0]}" && '
                                        f"curl https://bob:p@ss{inputs[1]}@example.com/x "
                                        f"https://{inputs[2]}@github.com/org/repo"}, "ok")
    transcript.tool("Write", {"file_path": str(project / "cfg.txt"),
                              "content": f"API_KEY='{inputs[3]}'\n"}, "ok")
    transcript.claude({"type": "text", "text": f"Session {SID} used max_tokens=1000."})

    assert end(project, transcript.path).returncode == 0
    body = exports(project)[0].read_text(encoding="utf-8")
    for secret in secrets + inputs + ["p@ss"]:
        assert secret not in body
    assert "DB_PASSWORD=[secret removed]" in body and "Bearer [token removed]" in body
    assert "https://[credentials removed]@example.com/x" in body
    assert f"Session {SID} used max_tokens=1000." in body  # ordinary IDs and settings survive


def test_scrubbing_long_crafted_text_stays_fast(project):
    set_name(project)
    transcript = Transcript(project / "t.jsonl", project)
    transcript.user("Run it.")
    transcript.tool("Bash", {"command": "x"},
                    "TOKEN" * 40_000 + " " + "a" * 200_000 + " ://" + "b" * 200_000)

    started = time.monotonic()
    assert end(project, transcript.path).returncode == 0
    assert time.monotonic() - started < 20  # quadratic patterns took far longer than the hook timeout


def test_windows_line_endings_are_kept(project):
    set_name(project)
    log = project / "AI_USE_LOG.md"
    log.write_bytes(log.read_bytes().replace(b"\r\n", b"\n").replace(b"\n", b"\r\n"))
    transcript = Transcript(project / "t.jsonl", project)
    transcript.first_session()

    assert end(project, transcript.path).returncode == 0
    data = log.read_bytes()
    assert data.count(b"\n") == data.count(b"\r\n")
    assert len(our_rows(project)) == 1
