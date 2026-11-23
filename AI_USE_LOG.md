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
| 2026-11-23 | Antranig Kasbarian | Claude Code (Claude Opus 5.5) | Task-sheet item 1 (Patrick's, reassigned with his agreement): final low/medium/high P&L values with a business justification; test using the VIX "rule of 16" and HY OAS credit spreads. | Research: rule of 16 checked on training data and dropped (makes every policy always-defensive); FRED HY OAS limited to ~3 years and ICE-licensed, so the approved Baa spread was used. `pnl.credit_spread_multipliers` with a test; `config.yaml` spread multipliers 1.4/1.6/2.3; dated entry in `docs/assumptions_and_deviations.md`. | Antranig chose to tweak only the spread multiplier and picked 1.4/1.6/2.3 after being told the high case becomes always-defensive. The justification is Antranig's own answers; the AI edited only spelling and grammar. Antranig then dropped his paragraph on keeping the other inputs unchanged and kept his trader examples as general context. Not rerun: Zack reruns `make all` and `make notebooks`. Session file lightly redacted (personal remarks, location, profanity; each marked). | [2026-11-23_antranig_pnl-values.md](ai_sessions/2026-11-23_antranig_pnl-values.md) |
| 2026-11-23 | Antranig Kasbarian | Claude Code (Claude Opus 5.5) | Memo §2 (business problem, success criteria, cost matrix) and §3 (data); reword notebook section a narrative and the section b data-quality paragraph, in plain business language with analogies. | Multiple-choice questions on structure and analogies; README §2–§3 and notebook a/b text assembled from Antranig's answers; medium-case cost table from `config.yaml`; a training-data check of his claim that credit spreads lead the VIX (not supported in Baa data: VIX moves first; credit widening still a strong warning, 45% vs 18% storm rate), and a correction of his leakage definition. | Antranig chose every angle and analogy (exchange booth, driving in the rain, tail risk, desk-manager success test, credit-first buckets, Goldman credit thesis) and typed most points himself; where he only picked an option (three kinds of storms, crash-day consequence, signal buckets), the AI wrote the sentence from that option. He dropped the 'credit leads VIX' claim after the data check. The AI added the required FRED-revision caveat. Not re-executed: Zack runs `make notebooks`. | [2026-11-23_antranig_pnl-values.md](ai_sessions/2026-11-23_antranig_pnl-values.md) |

## 2. Verification (no generative AI)

TEAM TO WRITE after completing `notebooks/Project_Analysis.ipynb` section f: the three dashboard numbers
recomputed, what the app showed, what your code showed, and whether they matched (and why not, if not).

## 3. What the AI got wrong or added

TEAM TO WRITE: at least two specific items and what the team changed. If the AI got nothing wrong, say so and
describe how the team checked its work. Candidate items from the 2026-11-23 build session, which the team
should confirm against the session file before using:

- The first model run crashed after writing its results: the AI returned `NaN` AUC values for the constant
  baselines in JSON output. It was fixed before any result was used.
- The AI's first version of the notebook failed the repository's own Ruff lint (8 issues, for example `zip()`
  without `strict=`), and its first dashboard export produced run-to-run float noise in committed CSVs. Both were
  fixed (lint cleanup; exports rounded to 10 significant digits).
- The AI's pre-set rule would have adopted the MLP as the best model: it passed the gate by about $10 a day only
  because its thresholds were near zero (defensive almost every day). The AI flagged it; the team overrode it.
- Added without being asked: a fourth "Market regimes" dashboard tab (optional for Milestone 2, planned as a stretch).
- Placeholder P&L input values were chosen by the AI, not the team. They are labeled as placeholders in
  `config.yaml`, the notebook and the dashboard until the team sets final values.
