# Contributing

Use the `comm4259-team8` environment and read the methodology before changing data
or models. Pick an issue and coordinate ownership with the team; do not split the
team permanently into modelers and writers. Every owner explains their analysis
and contributes its report language. Pair with a reviewer from another workstream.

## Branches and reviews

Follow the course *Team Repository Guide* (Part 2):

- Each member works on one personal branch named after them (for example `zack`).
  Never commit directly to `main`, and never delete a branch.
- Before each session and after every merge, update your branch: switch to `main`,
  `git pull`, switch to your branch, `git merge main --no-edit`. Only pull on `main`.
- Stage only the files you name; never `git add .` or `git add -A`.
- Push your branch and keep one pull request open into `main`. A **different
  teammate** reviews it, comments, and merges it. Authors never merge their own PR.
- Never force-push, `git reset --hard`, or commit files over 100 MB, `.env` files,
  or keys.
- Commit the raw snapshot in `data/raw/` only when the team agrees to a new
  snapshot. Generated outputs stay uncommitted (`artifacts/`, `reports/` contents,
  other `data/prepared/` tables) except the graded ones: `data/prepared/modeling.*`,
  `dashboard/results/`, and the executed `notebooks/Project_Analysis.ipynb`.
  Never commit credentials or chat memory (exported sessions go in `ai_sessions/`
  after checking them for keys).
  Do not add an open-source license or change visibility without discussing it.
- Log every Claude Code session in `AI_USE_LOG.md`. The project hook drafts the row and the
  `ai_sessions/` transcript when a session ends. Set your name once and review the draft before
  committing it ([docs/ai_use_logging.md](docs/ai_use_logging.md)).

## Before a PR

Run `make check` and reproduce commands affected by the change. Tests use synthetic
fixtures with sockets disabled; never introduce a network call into pytest. Add
meaningful tests for timing, splits, fitting, or failure behavior you change.

`notebooks/Project_Analysis.ipynb` is committed with outputs: run it top to bottom
(`make notebooks` or Restart & Run All) before committing so outputs match the code.
Any other notebook you add is stripped by pre-commit.

Keep predictors separate from targets/audit columns. Never use forward volatility,
backup labels, dates, or cached globally fitted clusters as model inputs. Refit
preprocessing, cluster selection, and target/decision thresholds on the relevant
training partition. Use 20-session purges and check actual label-window dates.

Validation is for development; real test performance is reserved for the final
frozen batch. Do not tune models or costs after looking at test results. Ask Zack
before changing the target, split dates, public visibility, or data budget.

## Dependencies and reproducibility

Change `requirements.in` deliberately, then regenerate the universal Python 3.12
lock with `uv pip compile requirements.in --python-version 3.12 --universal
--output-file requirements.txt`. Install the lock and run `make check` on Mac and Windows
before merging. Review every dependency update; do not commit platform-specific `pip freeze`
output over the universal lock. Record config/snapshot changes and rerun downstream
commands; stale checksums deliberately stop mixed runs.

Write real measured numbers with the snapshot date, split, target definition, and
cost assumption. A disappointing model is a finding, not a reason to alter the
test period or omit a benchmark. Track deviations in `docs/assumptions_and_deviations.md`.
