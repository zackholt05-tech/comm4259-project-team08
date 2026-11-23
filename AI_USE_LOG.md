# AI use log

Every AI session that touched this project gets one row, with its full session in `ai_sessions/` (course
AI policy: transparency, provenance, verification). Add new rows at the bottom. Teammates who used any AI
tool (Claude Code, ChatGPT, Copilot, Gemini) add their own rows and session files.

## 1. Log table

| Date | Team member | Tool | What was asked | What the AI produced | What the team checked or changed | Session file |
|---|---|---|---|---|---|---|
| 2026-11-01 | Zackary Holt | Claude Code (Claude Opus 5.5) | Create the team repository from the existing Team 8 project, following the course's Team Repository Guide; add teammates and the teaching team; explain the Milestone 1 submission steps. | Private repo `comm4259-project-team08` with course staff invited; imported code, tests, notebooks and docs; committed the raw data snapshot to `data/raw`; renamed `data/processed` to `data/prepared`; added `dashboard/`, `ai_sessions/`, `.gitattributes`; extended `data/DATA_DICTIONARY.md`; updated README, CLAUDE.md, CONTRIBUTING.md; Git-rules pull request. | Zack reviewed every command before it ran, asked for the CI warning to be removed from the README, and supplied teammates' GitHub names; teammates each made their first commit. | [2026-11-01_zack_create-team-repository.md](ai_sessions/2026-11-01_zack_create-team-repository.md) |
| 2026-11-23 | Zackary Holt | Claude Code (Claude Opus 5.5) | Fix `ModuleNotFoundError: team8_volatility` in a notebook; set the notebooks' kernel. | Registered the `comm4259-team8` Jupyter kernel on Zack's laptop; changed the kernel name in the six phase notebooks. | Zack asked for the kernel change; the deletion of the "approval not yet confirmed" line in notebook 01 was Zack's own edit after Prof. Li's feedback. | [2026-11-23_zack_notebook-kernel-change.md](ai_sessions/2026-11-23_zack_notebook-kernel-change.md) |
| 2026-11-23 | Zackary Holt | Claude Code (Claude Opus 5.5) | Plan and build Milestone 2 from the course instructions and Prof. Li's feedback: P&L-based cost matrix with low/medium/high cases; LR, tree and RF (MLP only if it beats them); TimeSeriesSplit tuning inside 1990–2014; one CRISP-DM notebook; three-tab dashboard; AI log. Later: divide the remaining work among the five members by role and availability. | Plan; `src/team8_volatility/pnl.py`, `model_selection.py`, `dashboard_export.py` with tests; `notebooks/Project_Analysis.ipynb` (replacing the six phase notebooks); Streamlit app in `dashboard/`; scaffolds for the decision table, README memo, and verification section; updated data dictionary, CLAUDE.md, docs; session exports; a fresh-clone and browser check of the dashboard (fixed truncated labels; raised the Streamlit floor to 1.64 after 1.50 failed); a work-division plan by role and availability. | Zack answered the plan's questions (Streamlit; one notebook; AI writes code but not the decisions or memo; test stays frozen; placeholder P&L values for the team to set; gated MLP; commit results for graders; local compute) and approved the plan. The team judged the MLP gate *not met* after seeing it passed only by being defensive almost every day. Zack merged PR #1. Zack changed the work plan: Antranig and Zack write the video script together and record the video at the end. TEAM TO ADD: what each reviewer checked in PR 2. | [2026-11-23_zack_milestone-2-build.md](ai_sessions/2026-11-23_zack_milestone-2-build.md) |
| 2026-11-23 | Vishal Sreedevi | Claude in Chrome (Claude Opus 5.5) | Help with Vishal's Milestone 2 writing tasks (notebook section (d) regime personas, log §3, README §5): guiding questions, fact checks of his drafts, and the Git edits and pull request. | Guiding questions, but no draft text for the persona lines, §3 or §5. It formatted this log row and wrote the session file, commit messages and PR description. A number-by-number check of Vishal's persona lines against the training GMM profile table, flagging three overclaims ("Mid-Cycle", "Tight-Money", and rule-like "quote fully defensively"). A check of the §3 candidate items against Zack's build session file (the Regimes tab item was inaccurate: the tab was in the approved plan as a stretch goal). Commits on the `vishal` branch and the pull request. | Vishal wrote the persona lines, §3 and §5 himself and chose how to revise each flagged point. Constraints given to the AI: training-table figures only, no P&L dollar amounts, no validation/test figures, regimes described rather than used as predictions. The notebook was not re-run. | [vishal_personas_2026-11-23.md](ai_sessions/vishal_personas_2026-11-23.md) |

## 2. Verification (no generative AI)

TEAM TO WRITE after completing `notebooks/Project_Analysis.ipynb` section f: the three dashboard numbers
recomputed, what the app showed, what your code showed, and whether they matched (and why not, if not).

## 3. What the AI got wrong or added

**Mistakes**

1. **NaN crash (bug; caught by the program crashing).** The first model run crashed while printing NaN AUC values for the constant baselines. The result files had already been written. The bug was fixed in the same session, before any result was used.

2. **Lint failures and float noise (code quality; caught by Ruff and by comparing reruns).** The generated notebook failed 8 Ruff checks (for example, `zip()` without `strict=`). The exported CSVs also changed slightly from run to run, so they were rounded to 10 significant digits.

**Judgment calls the AI made**

3. **MLP selection gate (AI recommendation; accepted by Zack).** Under the pre-set rule, the MLP would have been picked as best. But it won by only about $10/day, and only because its thresholds were near zero, so it quoted defensively almost every day and kept just 26 calm days. The AI flagged this and recommended "gate not met; random forest best," and Zack accepted. The team did not override the AI here. The AI caught the problem and a person agreed. The log does not record an independent check of that reasoning, so this decision depends on the AI's analysis.

4. **Placeholder P&L values (AI choice, at Zack's request).** Zack chose to have the AI put placeholder P&L values in `config.yaml` for the team to replace, and the AI chose the values. Every result in the README is computed from those placeholders, not from the P&L values the team agreed on. Until they are replaced, the results reflect numbers a tool picked.

**Scope the AI took on early**

5. **Regimes tab (scope; the log shows no discussion of it at the time).** The approved plan listed the Regimes tab as a stretch goal, "only if time remains after 8 pm." The AI built it early in the session anyway.

**Where oversight was weakest:** in items 3–5. A person approved the outcome but did not independently check it, or nobody flagged it at the time. Items 1–2 were caught by a crash and a linter.
