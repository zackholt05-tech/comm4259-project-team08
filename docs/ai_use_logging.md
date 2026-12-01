# Automatic AI-use logging for Claude Code

The project hooks in `.claude/settings.json` run `.claude/hooks/ai_session_log.py`:

- **When a Claude Code session ends** (`/exit`, Ctrl-D, `/clear`, switching with `/resume`), the
  hook writes a readable transcript to `ai_sessions/` and drafts one row at the bottom of the
  `AI_USE_LOG.md` table. The row has the date, your name, the tool and model, the first prompt,
  the files Claude edited and commands it ran, and a link to the transcript.
- **When a session starts**, it warns you if your name is not set or the last export failed.

Nothing is committed or pushed. You review the files and commit them yourself.

Each session ID gets one file and one row. If you resume a session (`claude --resume`) and exit
again, new messages are appended to the same file under *Resumed session*, and the same row is
refreshed. Your edits are kept: the hook never changes the "What the team checked or changed"
column, a column you edited, or text you changed in the transcript.

## One-time setup

1. **Set your name.** Create or edit `.claude/settings.local.json` in the repository root. Git
   ignores it, so the name stays on your computer. Add the `env` entry and keep any keys already
   in the file:

   ```json
   {
     "env": {
       "AI_LOG_TEAMMATE": "Your Full Name"
     }
   }
   ```

2. **Start Claude Code where `python` works.** The hook runs the `python` on your PATH (Python
   3.11 or later). Start `claude` from the activated `comm4259-team8` environment:
   Terminal on Mac, Anaconda Prompt on Windows ([reproduce.md](reproduce.md)). On Windows,
   Claude Code runs hooks in Git Bash, or in PowerShell if Git for Windows is not installed. The
   command is meant to work in both, but so far it has only been tested on a Mac. If you see no
   `AI-use log` file after your first session, run the `status` command below and tell the team.

3. **Restart Claude Code.** In the new session, `/hooks` lists one `SessionStart` and one
   `SessionEnd` hook from project settings. If your name is missing, the start of the session
   shows a message beginning `AI-use log:`.

## After each session

1. Check that the hook ran:

   ```
   python .claude/hooks/ai_session_log.py status
   git status
   ```

   `status` shows your configured name and the last runs (`OK` or `FAILED`, with the reason).
   `git status` shows the new `ai_sessions/<date>_<name>_<title>_<id>.md` and a modified
   `AI_USE_LOG.md`.

2. Review the transcript before you commit it, including tool output (file contents, command
   results). The hook removes email addresses, common key formats (`sk-`, `ghp_`, `AKIA`, private
   keys, JWTs), `PASSWORD=`/`TOKEN=`/`API_KEY=`-style values, URL credentials and bearer tokens.
   That is a backstop, not a review. Look for other secrets, personal details and anything else
   you would not hand in.
   Replace or delete it in the file; your edits stay when the hook updates the file. Keep the
   first line (`<!-- ai-log session=... -->`): the hook uses it to find the file.

3. Review the row. Cells starting with **Draft, review:** were generated from the transcript, and
   *Check:* lists details the hook could not see (for example, files changed by shell commands).
   Correct them and delete the `**Draft, review:**` label. Replace the **Teammate to complete:**
   text with what you checked, changed or rejected. That column is yours: the AI does not fill it.
   Keep the hidden `<!-- ai-log ... -->` comment in the last cell.

4. Commit both files on your branch: `git add AI_USE_LOG.md ai_sessions/<your file>.md`.

Sessions with no prompts (for example, opening and closing Claude Code) are skipped.

## If the hook fails

When the export fails, you see `AI-use log NOT saved for session ...` as you exit, with the
reason. The next session also starts with a warning. The usual causes are an unset name, a
missing transcript, or no working `python`. Nothing is written to the log or `ai_sessions/` when
it fails.

1. Fix the cause, then rerun the export with the command printed in the message:

   ```
   python .claude/hooks/ai_session_log.py export "<path to the session's .jsonl transcript>"
   ```

2. If that is not possible, use `/export`. Run it before you exit, or reopen the session with
   `claude --resume <session id>` first: `/export ai_sessions/<date>_<name>_manual.txt`.
   `/export` writes plain text and will not overwrite an existing file. Then add the
   `AI_USE_LOG.md` row by hand, with the same columns.

Hook timing details used here, from Anthropic's hooks reference: SessionEnd hooks cannot stop a
session from closing. On exit code 2 their error text is shown to you. Their default time budget
is 1.5 seconds, so the hook sets its own 30-second timeout; a typical export takes well under a
second.
