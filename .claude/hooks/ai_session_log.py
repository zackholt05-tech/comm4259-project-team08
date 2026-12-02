"""Draft AI_USE_LOG.md rows and readable ai_sessions/ exports from Claude Code sessions.

Run by the project hooks in .claude/settings.json:
  SessionEnd   -> ai_session_log.py end    (hook JSON on stdin: session_id, transcript_path)
  SessionStart -> ai_session_log.py start  (warns if the name is unset or the last export failed)
Manual use:
  python .claude/hooks/ai_session_log.py export <transcript.jsonl>
  python .claude/hooks/ai_session_log.py status

Everything is written locally for the teammate to review before committing. One export
file and one log row per session ID: exiting a resumed session appends to the same file
and refreshes the same row, keeping anything the teammate edited. Setup and fallback
steps: docs/ai_use_logging.md. Standard library only; Python 3.11+.
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import os
import re
import sys
import time
from contextlib import contextmanager
from pathlib import Path

if sys.version_info < (3, 11):  # noqa: UP036 - hooks run with whatever `python` is on PATH
    print("AI-use log hook needs Python 3.11+ (start Claude Code from the comm4259-team8 "
          "environment).", file=sys.stderr)
    sys.exit(2)

ROOT = Path(__file__).resolve().parents[2]
LOG_FILE = ROOT / "AI_USE_LOG.md"
SESSIONS_DIR = ROOT / "ai_sessions"
LOCAL_SETTINGS = ROOT / ".claude" / "settings.local.json"
STATE_DIR = ROOT / ".claude" / "ai-log.local"
STATUS_LOG = STATE_DIR / "status.log"
NAME_VAR = "AI_LOG_TEAMMATE"
SCRIPT = ".claude/hooks/ai_session_log.py"

DRAFT = "**Draft, review:**"
TO_COMPLETE = "**Teammate to complete:** what you checked, changed or rejected."
TABLE_HEADER = "| Date | Team member | Tool |"
COLUMNS = 7
TRUNCATE = 1500
EDIT_TOOLS = {"Write", "Edit", "MultiEdit", "NotebookEdit"}
SHELL_TOOLS = {"Bash", "PowerShell"}
AGENT_TOOLS = {"Agent", "Task"}

REMINDER = re.compile(r"<system-reminder>.*?</system-reminder>", re.S)
PASTE_TAG = re.compile(r"</?pasted_content[^>]*>")
COMMAND = re.compile(r"<command-name>(.*?)</command-name>", re.S)
COMMAND_ARGS = re.compile(r"<command-args>(.*?)</command-args>", re.S)
BANG = re.compile(r"<bash-input>(.*?)</bash-input>", re.S)
COMMAND_OUT = re.compile(r"<(local-command-stdout|local-command-stderr|bash-stdout|bash-stderr)>(.*?)</\1>",
                         re.S)
SECRETS = [
    (re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----.*?-----END [A-Z ]*PRIVATE KEY-----", re.S),
     "[private key removed]"),
    (re.compile(r"\b(?:sk-ant-|sk-|ghp_|gho_|ghs_|github_pat_|xox[abprs]-|AKIA)[A-Za-z0-9_\-]{12,}"),
     "[key removed]"),
    (re.compile(r"\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}"), "[token removed]"),
    (re.compile(r"(?i)\b(bearer|basic|token)\s+[A-Za-z0-9._~+/=-]{16,}"), r"\1 [token removed]"),
    # Everything in a URL's userinfo, up to the last "@" before the host.
    (re.compile(r"(?<=://)[^\s/?#]{1,256}(?=@[^\s/?#@]+)"), "[credentials removed]"),
    # Repetition is bounded so long crafted text cannot make scrubbing quadratic.
    (re.compile(r"(?i)([A-Z0-9_]{0,40}(?:SECRET|TOKEN|PASSWORD|PASSWD|API_?KEY|ACCESS_?KEY|PRIVATE_?KEY)"
                r"[A-Z0-9_]{0,40})([\"']?[ \t]{0,5}[:=][ \t]{0,5})([\"']?)([^\s\"',;]{6,})"),
     r"\1\2\3[secret removed]"),
    (re.compile(r"[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63}){0,8}\.[A-Za-z]{2,24}"),
     "[email removed]"),
]


class HookError(Exception):
    """A problem the teammate must fix; the message says how."""


# ---------- identity, status and locking ----------

def teammate_name() -> str:
    data: dict = {}
    if LOCAL_SETTINGS.exists():
        try:
            data = json.loads(LOCAL_SETTINGS.read_text(encoding="utf-8"))
        except ValueError as exc:
            raise HookError(f".claude/settings.local.json is not valid JSON ({exc}).") from exc
    name = (data.get("env") or {}).get(NAME_VAR) or os.environ.get(NAME_VAR) or ""
    name = " ".join(str(name).split())
    if not name:
        raise HookError(f'Your name is not set. Add "env": {{"{NAME_VAR}": "Your Name"}} to '
                        ".claude/settings.local.json (docs/ai_use_logging.md).")
    return name


def record_status(state: str, session_id: str, transcript: str, message: str) -> None:
    STATE_DIR.mkdir(parents=True, exist_ok=True)
    stamp = dt.datetime.now().astimezone().isoformat(timespec="seconds")
    line = "\t".join([stamp, state, session_id or "-", transcript or "-", " ".join(message.split())])
    with STATUS_LOG.open("a", encoding="utf-8") as fh:
        fh.write(line + "\n")


def last_status() -> list[str] | None:
    if not STATUS_LOG.exists():
        return None
    lines = STATUS_LOG.read_text(encoding="utf-8").splitlines()
    return lines[-1].split("\t") if lines else None


@contextmanager
def locked():
    STATE_DIR.mkdir(parents=True, exist_ok=True)
    lock = STATE_DIR / "lock"
    deadline = time.monotonic() + 10
    while True:
        try:
            os.close(os.open(lock, os.O_CREAT | os.O_EXCL | os.O_WRONLY))
            break
        except FileExistsError:
            try:
                if time.time() - lock.stat().st_mtime > 120:
                    lock.unlink(missing_ok=True)
                    continue
            except FileNotFoundError:
                continue
            if time.monotonic() > deadline:
                raise HookError("Another session is writing the AI log right now.") from None
            time.sleep(0.2)
    try:
        yield
    finally:
        lock.unlink(missing_ok=True)


def write_atomic(path: Path, text: str) -> None:
    tmp = path.with_name(path.name + ".tmp")
    with tmp.open("w", encoding="utf-8", newline="") as fh:
        fh.write(text)
    os.replace(tmp, path)


# ---------- transcript reading ----------

def parse_time(stamp: str) -> dt.datetime:
    return dt.datetime.fromisoformat(stamp.replace("Z", "+00:00"))


def utc(stamp: str) -> str:
    return parse_time(stamp).astimezone(dt.UTC).strftime("%Y-%m-%d %H:%M:%S UTC")


def scrub(text: str, counter: list[int]) -> str:
    for pattern, replacement in SECRETS:
        text, n = pattern.subn(replacement, text)
        counter[0] += n
    return text


def scrub_value(value, counter: list[int]):
    """Scrub every string inside a tool input before JSON encoding escapes its quotes."""
    if isinstance(value, str):
        return scrub(value, counter)
    if isinstance(value, list):
        return [scrub_value(v, counter) for v in value]
    if isinstance(value, dict):
        return {k: scrub_value(v, counter) for k, v in value.items()}
    return value


def clip(text: str, limit: int = TRUNCATE) -> str:
    return text if len(text) <= limit else text[:limit] + f"\n... [{len(text) - limit:,} more characters]"


def block_text(content) -> str:
    if isinstance(content, str):
        return content
    parts = []
    for block in content or []:
        kind = block.get("type")
        if kind == "text":
            parts.append(block.get("text", ""))
        elif kind in ("image", "document"):
            parts.append(f"[{kind}]")
    return "\n".join(parts)


def load_transcript(path: Path) -> tuple[list[dict], int]:
    records, bad = [], 0
    with path.open(encoding="utf-8") as fh:
        for line in fh:
            if line.strip():
                try:
                    records.append(json.loads(line))
                except ValueError:
                    bad += 1
    return records, bad


def messages(records: list[dict]) -> list[dict]:
    return [r for r in records if r.get("type") in ("user", "assistant") and not r.get("isSidechain")]


def events(records: list[dict], counter: list[int]) -> list[dict]:
    """Ordered user/Claude/tool events; meta messages, reminders and thinking are dropped."""
    out = []
    for rec in records:
        ts, content = rec.get("timestamp", ""), rec.get("message", {}).get("content")
        if rec.get("isMeta"):
            continue
        if rec["type"] == "user":
            if isinstance(content, str) and "<local-command-caveat>" in content:
                continue
            if isinstance(content, str) and (m := COMMAND.search(content)):
                args = COMMAND_ARGS.search(content)
                out.append({"kind": "command", "ts": ts,
                            "text": scrub(f"{m[1]} {args[1] if args else ''}".strip(), counter)})
                continue
            if isinstance(content, str) and (m := BANG.search(content)):
                out.append({"kind": "command", "ts": ts, "text": scrub(f"! {m[1].strip()}", counter)})
                continue
            if isinstance(content, str) and COMMAND_OUT.search(content):
                body = "\n".join(m[2].strip() for m in COMMAND_OUT.finditer(content) if m[2].strip())
                out.append({"kind": "command_output", "ts": ts, "text": scrub(body, counter)})
                continue
            blocks = [{"type": "text", "text": content}] if isinstance(content, str) else content or []
            text = []
            for block in blocks:
                if block.get("type") == "tool_result":
                    body = REMINDER.sub("", block_text(block.get("content"))).strip()
                    out.append({"kind": "tool_result", "ts": ts, "error": bool(block.get("is_error")),
                                "text": scrub(body, counter)})
                else:
                    text.append(block_text([block]))
            prompt = REMINDER.sub("", "\n".join(text)).strip()
            if prompt and not prompt.startswith("[Request interrupted"):
                out.append({"kind": "user", "ts": ts, "text": scrub(prompt, counter)})
        else:
            for block in content or []:
                if block.get("type") == "text" and block.get("text", "").strip():
                    out.append({"kind": "claude", "ts": ts, "text": scrub(block["text"].strip(), counter)})
                elif block.get("type") == "tool_use":
                    out.append({"kind": "tool_call", "ts": ts, "name": block.get("name", "?"),
                                "input": block.get("input") or {},
                                "text": json.dumps(scrub_value(block.get("input"), counter),
                                                   ensure_ascii=False)})
    return out


def fence(text: str) -> str:
    longest = max((len(run) for run in re.findall(r"`+", text)), default=0)
    ticks = "`" * max(3, longest + 1)
    return f"{ticks}\n{text}\n{ticks}"


def render(evts: list[dict]) -> str:
    parts = []
    for e in evts:
        if e["kind"] == "user":
            body = PASTE_TAG.sub(lambda m: "\n[end of pasted text]\n" if m[0].startswith("</")
                                 else "\n[pasted text]\n", e["text"])
            parts.append(f"### User ({utc(e['ts'])})\n\n{body.strip()}")
        elif e["kind"] == "claude":
            parts.append(f"### Claude ({utc(e['ts'])})\n\n{e['text']}")
        elif e["kind"] == "command":
            parts.append(f"*Slash command* ({utc(e['ts'])}): `{e['text']}`")
        elif e["kind"] == "command_output":
            parts.append("*Command output:*\n\n" + fence(clip(e["text"])))
        elif e["kind"] == "tool_call":
            parts.append(f"**Tool call** ({utc(e['ts'])[11:]}):\n" + fence(clip(f"{e['name']}: {e['text']}")))
        else:
            label = "Tool error" if e["error"] else "Tool result"
            parts.append(f"<details><summary>{label}</summary>\n\n{fence(clip(e['text']))}\n</details>")
    return "\n\n".join(parts) + "\n"


# ---------- summaries for the log row ----------

def model_label(model_id: str) -> str:
    m = re.fullmatch(r"claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?(?:\[.*\])?", model_id)
    if not m:
        return model_id
    return f"Claude {m[1].title()} {m[2]}" + (f".{m[3]}" if m[3] else "")


def models_used(records: list[dict]) -> list[str]:
    seen = []
    for rec in messages(records):
        model = rec.get("message", {}).get("model")
        if rec["type"] == "assistant" and model and not model.startswith("<") and model not in seen:
            seen.append(model)
    return [model_label(m) for m in seen]


def title(records: list[dict], first_prompt: str) -> str:
    custom = [r.get("customTitle") for r in records if r.get("type") == "custom-title"]
    auto = [r.get("aiTitle") for r in records if r.get("type") == "ai-title"]
    named = [t for t in custom if t] or [t for t in auto if t]
    return " ".join(named[-1].split()) if named else shorten(first_prompt, 60)


def shorten(text: str, limit: int) -> str:
    text = " ".join(PASTE_TAG.sub(" ", text).split())
    return text if len(text) <= limit else text[: limit - 3].rstrip() + "..."


def cell(text: str) -> str:
    text = " ".join(text.split()).replace("<", "&lt;")
    return re.sub(r"\\+(?=\|)", "", text).replace("|", "\\|")


def relative(path: str) -> str | None:
    try:
        return Path(path).resolve().relative_to(ROOT).as_posix()
    except (ValueError, OSError):
        return None


def summarize(evts: list[dict], redactions: int, bad_lines: int) -> tuple[str, str]:
    prompts = [e["text"] for e in evts if e["kind"] == "user"]
    asked = f'{DRAFT} First prompt: "{shorten(prompts[0], 260)}"'
    if len(prompts) > 1:
        asked += f" Plus {len(prompts) - 1} follow-up prompt(s); see the session file."
    calls = [e for e in evts if e["kind"] == "tool_call"]
    files, outside = [], 0
    for call in calls:
        if call["name"] in EDIT_TOOLS:
            target = call["input"].get("file_path") or call["input"].get("notebook_path") or ""
            rel = relative(target) if target else None
            if rel is None:
                outside += 1
            elif rel not in files:
                files.append(rel)
    shell = [str(c["input"].get("command", "")) for c in calls if c["name"] in SHELL_TOOLS]
    agents = sum(c["name"] in AGENT_TOOLS for c in calls)
    done = []
    if files:
        shown = ", ".join(f"`{f}`" for f in files[:8])
        done.append(f"Wrote or edited {shown}" + (f" and {len(files) - 8} more" if len(files) > 8 else ""))
    if shell:
        notable = [f"{n} `{label}`" for label, pattern in
                   (("git commit", r"\bgit\s+commit\b"), ("git push", r"\bgit\s+push\b"),
                    ("gh pr create", r"\bgh\s+pr\s+create\b"))
                   if (n := sum(bool(re.search(pattern, s)) for s in shell))]
        done.append(f"ran {len(shell)} shell command(s)" + (f" ({', '.join(notable)})" if notable else ""))
    if agents:
        done.append(f"used {agents} subagent(s)")
    replies = [e["text"] for e in evts if e["kind"] == "claude"]
    summary = "; ".join(done) if done else "no file edits or commands"
    produced = f"{DRAFT} {summary[0].upper()}{summary[1:]}."
    if replies:
        produced += f' Last reply: "{shorten(replies[-1], 200)}"'
    checks = []
    if shell:
        checks.append("shell commands may have changed files not listed")
    if agents:
        checks.append("subagent work appears only as its returned report")
    if outside:
        checks.append(f"{outside} edit(s) outside the repo not listed")
    if redactions:
        checks.append(f"{redactions} possible secret(s) or email address(es) removed automatically")
    if bad_lines:
        checks.append(f"{bad_lines} unreadable transcript line(s) skipped")
    if checks:
        produced += " *Check: " + "; ".join(checks) + ".*"
    return asked, produced


# ---------- export file and log row ----------

def find_export(session_id: str) -> Path | None:
    needle = f"<!-- ai-log session={session_id} "
    hits = []
    for path in sorted(SESSIONS_DIR.glob("*.md")):
        with path.open(encoding="utf-8", errors="replace") as fh:
            if needle in fh.read(2048):
                hits.append(path)
    if len(hits) > 1:
        raise HookError(f"Several ai_sessions/ files claim session {session_id}: "
                        + ", ".join(p.name for p in hits) + ". Keep one and delete the others.")
    return hits[0] if hits else None


def marker(session_id: str, last_uuid: str) -> str:
    return (f"<!-- ai-log session={session_id} last={last_uuid} "
            "(keep this line: the hook uses it to update this file) -->")


def update_export(session_id, name, records, evts, model_names, when):
    msgs = messages(records)
    last_uuid = msgs[-1].get("uuid", "")
    existing = find_export(session_id)
    if existing is None:
        first = next(e["text"] for e in evts if e["kind"] == "user")
        heading = title(records, first)
        slug = re.sub(r"[^a-z0-9]+", "-", heading.lower()).strip("-")[:50].strip("-") or "session"
        handle = re.sub(r"[^a-z0-9]+", "", name.split()[0].lower()) or "teammate"
        path = SESSIONS_DIR / f"{when}_{handle}_{slug}_{session_id[:8]}.md"
        header = (f"{marker(session_id, last_uuid)}\n# {when} - {name} - {heading}\n\n"
                  f"Claude Code session `{session_id}` ({', '.join(model_names) or 'model unknown'}), "
                  f"exported by `{SCRIPT}` when the session ended.\nStarted: {utc(evts[0]['ts'])}. "
                  "Each later exit of this session appends a *Resumed session* section.\n\n"
                  "**Draft: review before committing.** Tool output is truncated to 1,500 characters; "
                  "system reminders and Claude's thinking are omitted; email addresses, common key "
                  "formats, password/token assignments, URL credentials and bearer tokens are removed "
                  "automatically. That is a backstop, not a review: check the rest for secrets and "
                  "personal details. "
                  "Your edits to this file are kept when the hook updates it.\n\n")
        write_atomic(path, header + render(evts))
        return path, "created"
    text = existing.read_text(encoding="utf-8")
    found = re.search(r"<!-- ai-log session=[\w-]+ last=([\w-]*) [^\n]*-->", text)
    uuids = [r.get("uuid") for r in msgs]
    if not found or found[1] not in uuids:
        raise HookError(f"{existing.name} does not say where its last export stopped, so new messages "
                        "cannot be appended safely.")
    new = events(msgs[uuids.index(found[1]) + 1:], [0])
    text = text.replace(found[0], marker(session_id, last_uuid), 1)
    if new:
        stamp = dt.datetime.now(dt.UTC).strftime("%Y-%m-%d %H:%M UTC")
        text = text.rstrip("\n") + f"\n\n## Resumed session (exported {stamp})\n\n" + render(new)
    write_atomic(existing, text)
    return existing, "appended to" if new else "checked (no new messages)"


def short_hash(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:8]


def split_row(line: str) -> list[str]:
    body = line.strip()
    return [c.strip() for c in re.split(r"(?<!\\)\|", body[1:-1])]


def upsert_row(session_id: str, generated: list[str], export: Path) -> str:
    raw = LOG_FILE.read_bytes().decode("utf-8")
    newline = "\r\n" if "\r\n" in raw else "\n"
    lines = raw.splitlines(keepends=True)
    try:
        header = next(i for i, ln in enumerate(lines) if ln.startswith(TABLE_HEADER))
    except StopIteration:
        raise HookError(f"AI_USE_LOG.md has no table starting with '{TABLE_HEADER}'.") from None
    if len(split_row(lines[header])) != COLUMNS:
        raise HookError("The AI_USE_LOG.md table no longer has 7 columns; update the hook first.")
    end = header + 2
    while end < len(lines) and lines[end].startswith("|"):
        end += 1
    rel = export.relative_to(ROOT).as_posix()
    hashes = ",".join(short_hash(c) for c in generated)
    link = f"[{export.name}]({rel}) <!-- ai-log session={session_id} gen={hashes} -->"
    needle = f"<!-- ai-log session={session_id} "
    row_at = next((i for i in range(header + 2, end) if needle in lines[i]), None)
    if row_at is None:
        cells, action = [*generated, TO_COMPLETE, link], "added"
        if not lines[end - 1].endswith(("\n", "\r")):
            lines[end - 1] += newline
        lines.insert(end, "")
        row_at = end
    else:
        old = split_row(lines[row_at])
        if len(old) != COLUMNS:
            raise HookError(f"The AI_USE_LOG.md row for session {session_id} has {len(old)} cells, "
                            "not 7; fix the row by hand.")
        stored = re.search(r"gen=([0-9a-f,]*)", old[-1])
        stored = stored[1].split(",") if stored else []
        kept = [i for i in range(len(generated))
                if i >= len(stored) or short_hash(old[i]) != stored[i]]
        cells = [old[i] if i in kept else generated[i] for i in range(len(generated))]
        cells += [old[len(generated)], link]
        action = "updated" + (f" (kept your edits in {len(kept)} column(s))" if kept else "")
    lines[row_at] = "| " + " | ".join(cells) + " |" + newline
    write_atomic(LOG_FILE, "".join(lines))
    return action


def export_session(session_id: str | None, transcript: Path | None) -> str:
    problems = []
    try:
        name = teammate_name()
    except HookError as exc:
        problems.append(str(exc))
    if transcript is None or not transcript.is_file():
        problems.append(f"Transcript not found: {transcript or '(no transcript_path given)'}.")
    if problems:
        raise HookError(" ".join(problems))
    records, bad = load_transcript(transcript)
    session_id = session_id or next((r["sessionId"] for r in records if r.get("sessionId")),
                                    transcript.stem)
    counter = [0]
    evts = events(messages(records), counter)
    if not any(e["kind"] == "user" for e in evts):
        return "skipped: the session has no prompts"
    when = parse_time(evts[0]["ts"]).astimezone().date().isoformat()
    model_names = models_used(records)
    tool = "Claude Code" + (f" ({', '.join(model_names)})" if model_names else "")
    asked, produced = summarize(evts, counter[0], bad)
    generated = [when, cell(name), cell(tool), cell(asked), cell(produced)]
    SESSIONS_DIR.mkdir(exist_ok=True)
    with locked():
        export, done = update_export(session_id, name, records, evts, model_names, when)
        row = upsert_row(session_id, generated, export)
    return f"{done} {export.relative_to(ROOT).as_posix()}; {row} its AI_USE_LOG.md row"


def fallback(session_id: str, transcript: str) -> str:
    return (f"Fix that, then run: python {SCRIPT} export \"{transcript or '<transcript.jsonl>'}\"\n"
            f"Or reopen the session (claude --resume {session_id or '<session id>'}), run "
            "/export ai_sessions/<date>_<name>_manual.txt, and add the AI_USE_LOG.md row by hand.")


# ---------- entry points ----------

def run_export(session_id: str, transcript: str) -> int:
    try:
        message = export_session(session_id or None, Path(transcript) if transcript else None)
    except Exception as exc:  # every failure must reach the teammate, never pass silently
        reason = str(exc) if isinstance(exc, HookError) else f"{type(exc).__name__}: {exc}"
        record_status("FAILED", session_id, transcript, reason)
        print(f"AI-use log NOT saved for session {session_id or '?'}: {reason}\n"
              f"{fallback(session_id, transcript)}", file=sys.stderr)
        return 2
    record_status("OK", session_id, transcript, message)
    print(f"AI-use log: {message}. Review it before committing.", file=sys.stderr)
    return 0


def run_start() -> int:
    warnings = []
    try:
        teammate_name()
    except HookError as exc:
        warnings.append(f"{exc} Until then this session will not be logged when you exit; "
                        "use /export before exiting instead.")
    last = last_status()
    if last and len(last) >= 5 and last[1] == "FAILED":
        warnings.append(f"The last AI-log export (session {last[2][:8]}, {last[0][:16]}) failed: "
                        f"{last[4]} {fallback(last[2], last[3])}")
    if warnings:
        print(json.dumps({"systemMessage": "AI-use log: " + " ".join(warnings)}))
    return 0


def run_status() -> int:
    try:
        print(f"Teammate name: {teammate_name()}")
    except HookError as exc:
        print(f"Teammate name: NOT SET. {exc}")
    if not STATUS_LOG.exists():
        print("No hook runs recorded yet in .claude/ai-log.local/status.log.")
        return 0
    print("Last hook runs (time, result, session, transcript, details):")
    for line in STATUS_LOG.read_text(encoding="utf-8").splitlines()[-10:]:
        print("  " + "  ".join(line.split("\t")))
    return 0


def main(argv: list[str] | None = None) -> int:
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(errors="replace")
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    sub = parser.add_subparsers(dest="mode", required=True)
    sub.add_parser("end", help="SessionEnd hook: read the hook JSON from stdin")
    sub.add_parser("start", help="SessionStart hook: warn about setup problems")
    manual = sub.add_parser("export", help="export a transcript by hand")
    manual.add_argument("transcript")
    manual.add_argument("--session-id", default="")
    sub.add_parser("status", help="show the configured name and recent hook runs")
    args = parser.parse_args(argv)
    if args.mode == "start":
        return run_start()
    if args.mode == "status":
        return run_status()
    if args.mode == "export":
        return run_export(args.session_id, args.transcript)
    try:
        payload = json.loads(sys.stdin.buffer.read().decode("utf-8") or "{}")
    except ValueError as exc:
        payload = {}
        print(f"AI-use log: hook input was not JSON ({exc}).", file=sys.stderr)
    return run_export(str(payload.get("session_id") or ""), str(payload.get("transcript_path") or ""))


if __name__ == "__main__":
    sys.exit(main())
