# COMM 4259 Team 8 conventions

Private GitHub: zackholt05-tech/comm4259-project-team08. Python 3.12 Anaconda;
install requirements.txt and the editable src package. Read README, config.yaml,
docs/project_plan.md and docs/assumptions_and_deviations.md before work.

## Binding leakage rules

- Primary target: next 20 SPX log returns t+1..t+20, sample std ddof=1 times
  sqrt(252), strictly above the eligible purged-train 75th percentile. Backup:
  min close over those sessions <=0.95 times current close. Missing labels stay NA.
- Train 1990–2014, validation 2015–2019, test 2020–present. Remove last 20 origin
  sessions of train and validation; explicit label-end dates cannot cross boundaries.
- At 4 p.m. ET: SPX current close; VIX/USD prior session; FRED two-session delays
  are classroom assumptions, not verified historical availability. Keep the vintage
  limitation visible. Never claim current FRED histories are point-in-time safe.
- FRED forward fill at most five missing SPX sessions, then delay. Never bfill.
  No future feature operations; initial 199-session warm-up is excluded. Negative
  WTI stays intact; use the documented symmetric oil change, never log oil.
- Only the 15 allowlisted features enter pipelines. Regime is generated inside
  each fitted pipeline and one-hot encoded; date/forward outcomes/audit stay out.
- Fit medians, scalers, KMeans/GMM, k selection and thresholds on training only.
  CV is expanding TimeSeriesSplit with gap=20 plus explicit label-window checks;
  each fold refits preprocessing, k selection, and its own label cutoff.
- Select probability/VIX thresholds on purged training OOF coverage, never on
  validation/test. Regime profiles and target-dependent exploration use train only.
- Test performance is frozen and scored once through the explicit final command.
  Do not invoke that command, delete the scoring ledger, or change a frozen run
  during routine baseline/report work.

## Workflow

Reusable code in src; notebooks/Project_Analysis.ipynb (CRISP-DM order) imports it
and is the only notebook. `make all` (data, features, baseline, models,
export-dashboard), then `make notebooks` and `make check`, reproduce results. Committed
on purpose: data/raw, data/prepared/modeling.{parquet,csv}, dashboard/results/, and
the executed Project_Analysis.ipynb (pre-commit exempts only it from output
stripping). Other prepared data, artifacts and reports stay ignored. Offline pytest
disables sockets; never call live providers from tests.

The Streamlit dashboard (dashboard/) reads only dashboard/results/ and committed
prepared data. Never type numbers into the app; change code and rerun the export.
No generative AI model in the app. Keep every view file under 400 lines.

Follow the Git rules below: work reaches main only through a pull request from the
author's own branch that a different teammate reviews and merges, with Ruff/pytest
passing. All teammates contribute analysis and writing.
Never invent counts, metrics, profits or persona findings. Thresholds and model
selection use the daily P&L in config.yaml `pnl.scenarios` (spread revenue minus
inventory x adverse move); its inputs are team assumptions sourced in
docs/assumptions_and_deviations.md, not observed P&L. Never tune those inputs to make a model look better. The legacy FN=10 matrix is
kept only for the baseline command. The decision table, cost matrix values, findings,
persona names, README memo and the notebook's verification section are the team's
own writing; AI helps with code only.

The SessionEnd hook (.claude/hooks/ai_session_log.py, docs/ai_use_logging.md) drafts
AI_USE_LOG.md rows and ai_sessions/ exports. Never fill a row's "checked or changed"
column or remove its hidden ai-log comment.

Ask the user before public visibility, target/split changes, or paid data. Prof. Li
approved the Yahoo Finance and FRED data in her proposal feedback (2026-11).
Document source gaps, dates, and proposal differences. Do not add `.remember`,
secrets, or Office lock files to Git.

## Git rules
- Work only on my own branch. Never commit to main or delete a branch.
- Before work and after every merge: switch to main, pull, switch to my
  branch, and run git merge main --no-edit.
- Add only the files I name. Never git add . or git add -A.
- Never merge a pull request, force push, or run git reset --hard.
- Never commit files over 100 MB, .env files, or keys.
- Show every git command before running it.
