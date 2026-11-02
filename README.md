# COMM 4259 Team 08 — Volatility and defensive quoting

Can daily market and economic observations predict whether the next 20 U.S.
trading sessions will have unusually high S&P 500 volatility? This UVA McIntire
class project studies a hypothetical electronic market maker's choice between
normal and defensive quoting using CRISP-DM.

**Team number:** 08. Members: Zackary Holt, Antranig Kasbarian, Armen Boghosian,
Vishal Sreedevi, and Patrick Wuensch (see [Team](#team)). External-data approval
from Prof. Li remains unconfirmed.

**Data source:** public daily market and economic series from 1990-01-02 to
2026-10-16 — Yahoo Finance via yfinance (`^GSPC` S&P 500 close/volume, `^VIX`,
`DX-Y.NYB` U.S. dollar index) and FRED (`DGS10`, `T10Y2Y`, `BAA10Y`, `DFF`,
`DCOILWTICO`). The frozen raw snapshot is committed in `data/raw/`; columns and
the target variable are described in [data/DATA_DICTIONARY.md](data/DATA_DICTIONARY.md).

## Repository layout

| Folder               | Contents                                                                                     |
| -------------------- | -------------------------------------------------------------------------------------------- |
| `data/raw/`        | Frozen raw CSV snapshot, `manifest.json` with checksums, `latest.json` pointer           |
| `data/prepared/`   | Aligned and modeling tables written by the pipeline (Git-ignored)                            |
| `notebooks/`       | Six CRISP-DM notebooks (business understanding through evaluation)                           |
| `dashboard/`       | Milestone 2 dashboard (to come)                                                              |
| `ai_sessions/`     | Saved AI session notes; every Claude Code session is logged in [AI_USE_LOG.md](AI_USE_LOG.md) |
| `src/`, `tests/` | Reusable `team8_volatility` package and offline tests                                      |
| `docs/`            | Methodology, assumptions, and diagnosis notes                                                |

## Setup on Mac and Windows

Install Anaconda (or Miniconda), Git, and the GitHub CLI (`gh`), accept the
collaborator invitation, then make an empty folder named `comm4259-project` and
open Terminal (Mac) or Anaconda Prompt (Windows) inside it:

```sh
gh repo clone zackholt05-tech/comm4259-project-team08 .
conda create --name comm4259-team8 --override-channels --channel conda-forge python=3.12 pip
conda activate comm4259-team8
python -m pip install -r requirements.txt
python -m pip install --no-deps --no-build-isolation -e .
python -m pre_commit install
python -m pytest
```

The environment uses Python 3.12. `requirements.txt` pins all resolved Python
dependencies, with platform markers for Windows/macOS/Linux. `requirements.in`
lists the direct dependencies; the editable package imports from `src/`.
`environment.yml` also describes the environment. The explicit conda-forge setup
above was verified on Mac and avoids relying on Anaconda defaults-channel settings
or their Terms of Service plugin; it does not change teammates' global configuration.

If Make is unavailable on Windows, install it in the activated environment:

```sh
conda install anaconda::msys2-make
```

On Mac, Make is provided by the Xcode command-line tools (`xcode-select --install`).
Every Make target also has the portable Python equivalent below; Make is optional
for Windows teammates. No FRED API key, `.env` file, paid data, or GPU is needed.

## Reproduce the results

Run from the repository root in the activated environment, in this order:

| Make                       | Portable Python command                              | Output                                                                                                       |
| -------------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `make data`              | `python -m team8_volatility.cli data`              | Immutable raw cache, manifest, aligned data, acquisition audit                                               |
| `make features`          | `python -m team8_volatility.cli features`          | 18-column modeling view, split/target audit, regime diagnostics and profiles                                 |
| `make baseline`          | `python -m team8_volatility.cli baseline`          | Training OOF thresholds, logistic pipeline, validation metrics and importance                                |
| `make diagnose-baseline` | `python -m team8_volatility.cli diagnose-baseline` | Verified probability/calibration summaries, cost curves, threshold stability and hypothetical cost scenarios |
| `make check`             | `python -m ruff check .` then `python -m pytest` | Lint and offline fixture tests                                                                               |
| `make notebooks`         | `python -m team8_volatility.cli notebooks`         | Executed copies and figures under `reports/`                                                               |
| `make appendix`          | `python -m team8_volatility.cli appendix`          | Executed notebooks, data, models, code and metadata in an appendix ZIP                                       |

`make data` reuses the latest **local frozen snapshot**, even on a later date.
For a new pull, explicitly run `make refresh-data` (or append `--refresh` to the
Python data command), then rerun features and baseline. To use an older snapshot,
set `data/raw/latest.json` to its relative manifest path before `make data`.
Never edit cached CSVs: every cache read verifies SHA-256 checksums.

Inspect `reports/metrics/data_summary.json`, `features_summary.json`, and
`validation_metrics.json` for actual counts, dates, filling, class balance, and
performance. `docs/assumptions_and_deviations.md` records this session's measured
findings. The raw snapshot in `data/raw/` is committed, so `make data` reproduces
the same inputs on every laptop; the derived summaries are Git-ignored and rebuilt
locally. Check dates and hashes before comparing runs.

Run `make diagnose-baseline` after baseline and before notebooks/appendix. It reads
saved predictions, verifies their fold-local labels and recorded metrics, and
writes separate `baseline_diagnostics_*` tables/figures plus a checksummed report.
It never fits a calibrator or changes the baseline threshold. Fixed 0.1/0.5
thresholds and FN=2/5/10/20 cost scenarios are diagnostic comparisons; scenario
thresholds are selected on training OOF only. Validation curves have no selected
optimum. Notebook display rejects modified/stale diagnostic outputs.
See [diagnosis plan](docs/baseline_diagnosis_plan.md) and
[measured diagnosis](docs/baseline_diagnosis.md).

Open notebooks with `jupyter lab`. Notebooks find the project root automatically
from the root or `notebooks/` folder. If needed, register this environment with:

```sh
python -m ipykernel install --user --name comm4259-team8 --display-name "Python 3.12 (Team 8)"
```

Choose that kernel in Jupyter. Source notebooks import the package and have no
committed outputs. `make notebooks` executes copies using cached artifacts;
`make appendix` also packages exactly the referenced raw snapshot, prepared data,
figures, tables, models, configuration, dependencies and source. The ZIP has its own
file/checksum index. It excludes credentials and chat memory.
The ZIP includes a portable cache pointer, Makefile and offline tests, so extracting
it and following the same command order reuses the packaged snapshot. Report
commands reject stale models/metrics or mixed feature runs; rerun baseline after
refreshing data, configuration, source code or the numerical runtime.

## Method and safeguards

- Sources: Yahoo Finance via yfinance (`^GSPC` close/volume, `^VIX`, `DX-Y.NYB`)
  and public FRED CSVs (`DGS10`, `T10Y2Y`, `BAA10Y`, `DFF`, `DCOILWTICO`).
- Calendar: SPX dates, audited against XNYS sessions. Incomplete daily sessions
  are excluded. Missing SPX sessions stop acquisition.
- Information cutoff: 4 p.m. ET; VIX/USD lag one SPX session; all FRED inputs lag
  two sessions. **The FRED delays are classroom assumptions. Current-vintage
  CSVs do not reconstruct historical releases/revisions.**
- FRED alone is forward-filled for at most five missing SPX sessions before
  delaying; no backward fills. Remaining predictor gaps use train-only medians.
- Primary event: next-20-session log-return sample volatility × sqrt(252),
  strictly above the eligible purged-training 75th percentile. Backup: next-20
  minimum close <=95% of today's close. Incomplete labels stay missing.
- Train 1990–2014, validation 2015–2019, test 2020–present; final 20 origin
  sessions are removed from train and validation. Warm-up uses no pre-1990 data.
- Five expanding CV folds refit the target cutoff, imputer, scaler, cluster
  selection, encoder and classifier. Explicit window dates supplement the gap.
- KMeans selects k=2..6 using training silhouette (elbow reported); diagonal GMM
  selects minimum training BIC. Regime IDs are nominal; personas are future work.
- Logistic baseline runs now. Tree, random forest and MLP factories and training
  grids are scaffolded. Call `models.generate_oof` with the model name and parameter
  overrides for later tuning; compare on validation only. LSTM raises a clear stub.
- Probability and VIX thresholds minimize hypothetical cost on training OOF
  coverage. OOF labels use each fold's training-derived volatility cutoff.
- Cost matrix TP=1, FP=1, FN=10, TN=0 is in **hypothetical normalized units**.
  It is not measured P&L. Daily outcomes overlap; no IID confidence intervals or
  claim about distinct independent crises is justified.
- Metrics include trapezoidal PR AUC and average precision separately. Constant
  scores can have a misleading trapezoidal PR area; model-selection ties use AP.

See [data dictionary](data/DATA_DICTIONARY.md) and [methodology](docs/methodology.md).

## Final test protocol — deferred

Baseline, notebook, appendix, and CI commands never evaluate real test performance.
After the team finishes tuning and validation selection, freeze the selected model
runs and evaluate all comparisons in one explicit batch:

```sh
python -m team8_volatility.cli freeze --runs artifacts/baseline_run.json
python -m team8_volatility.cli score-test --frozen artifacts/frozen_evaluation.json --confirm-final
```

The freeze example names only the baseline; include each selected model's compatible
run manifest when those models are implemented. The manifest freezes dataset,
audit, configuration, dependency, executable-source and pipeline hashes, actual
numerical-runtime versions, and thresholds. Scoring
verifies them, then exclusively creates `artifacts/final_test/test_scoring_ledger.json`.
A completed or failed attempt blocks another attempt; do not delete the ledger to
try models again. Final comparisons must be interpreted under the declared costs.

## Team workflow and deliverables

See [CONTRIBUTING](CONTRIBUTING.md) and the course *Team Repository Guide*. Each
member works on a personal branch named after them; work reaches `main` only through
a pull request that a different teammate reviews and merges. Branch protection is
not enabled on this private repository, so follow the review rule manually.

GitHub-hosted CI (`.github/workflows/ci.yml`) may be blocked by the owner account's
billing status; run `make check` (Ruff + offline pytest) locally before every PR
and report that result rather than relying on hosted CI.

- Progress report: **November 23, 2026, 11:59 p.m. ET**. Maximum five pages,
  12-point Times New Roman, single-spaced, one-inch margins; references/appendix
  outside the limit. Overview/business/data understanding together should use no
  more than one page. Include preliminary recommendations and the appendix ZIP.
- Final presentation: **December 2 or 7, 2026**. Plan to December 2 until assigned;
  10 minutes plus 5 minutes Q&A. Submit PowerPoint two hours before the session.
  Lead with the business conclusion, explain regimes, compare KPIs and costs, and
  state recommendations and limits. Typically 12–15 core slides plus 8–10 backup.
- CRISP-DM deployment here means report delivery, operating recommendations,
  monitoring/maintenance proposals, and project review; no live trading integration.

The supplied presentation rubric says COMM 4522; this repository follows the
COMM 4259 course instructions and proposal. Do not make the repository public,
change target/split definitions, or add paid sources without explicit approval.

## Team

- Zackary Holt — zackholt05-tech — data pipeline and modeling
- Antranig Kasbarian — ak47kasba — business & data understanding
- Armen Boghosian -- armen-boghosian -- Dashboard & Presentation
- Vishal Sreedevi — VishalVS23 — regime clustering
- Patrick Wuensch - patrickwuenschuva -  Evaluation & recommendation
