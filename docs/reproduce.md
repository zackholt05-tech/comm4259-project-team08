# Reproducing Team 8's results

Repository guide (moved here from the README, which now holds the Milestone 2 memo).

## Repository layout

| Folder / file | Contents |
| --- | --- |
| `README.md` | Milestone 2 progress memo to Prof. Li |
| `data/raw/` | Frozen raw CSV snapshot, `manifest.json` with checksums, `latest.json` pointer |
| `data/prepared/` | `modeling.parquet` / `modeling.csv` (committed prepared data); other pipeline tables are Git-ignored |
| `data/DATA_DICTIONARY.md` | Every column used, its meaning, type and source; target marked |
| `notebooks/Project_Analysis.ipynb` | The analysis in CRISP-DM order, committed with outputs |
| `dashboard/` | Streamlit app (`app.py`, `views/`), its `requirements.txt`, `README.md`, and the committed `results/` snapshot it reads |
| `AI_USE_LOG.md`, `ai_sessions/` | AI use log and exported Claude Code sessions |
| `src/`, `tests/` | Reusable `team8_volatility` package and offline tests |
| `docs/` | Methodology, assumptions, decision table, diagnosis notes, this guide |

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

| Make | Portable Python command | Output |
| --- | --- | --- |
| `make data` | `python -m team8_volatility.cli data` | Raw cache check, aligned data, acquisition audit |
| `make features` | `python -m team8_volatility.cli features` | 18-column modeling view, split/target audit, regime diagnostics and profiles |
| `make baseline` | `python -m team8_volatility.cli baseline` | Logistic baseline (legacy FN=10 costs; kept for the freeze protocol) |
| `make models` | `python -m team8_volatility.cli models` | Tuned LR / tree / RF / gated MLP, OOF thresholds per P&L scenario, validation comparison |
| `make export-dashboard` | `python -m team8_volatility.cli export-dashboard` | `dashboard/results/` snapshot and `data/prepared/modeling.csv` |
| `make all` | the five commands above in order | Everything the notebook and dashboard need (about 80 s) |
| `make notebooks` | `python -m team8_volatility.cli notebooks` | Runs `Project_Analysis.ipynb` on a fresh kernel and saves its outputs in place |
| `make dashboard` | `cd dashboard && streamlit run app.py` | Opens the dashboard |
| `make check` | `python -m ruff check .` then `python -m pytest` | Lint and offline fixture tests |
| `make diagnose-baseline` | `python -m team8_volatility.cli diagnose-baseline` | Baseline calibration and cost diagnostics |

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
See [diagnosis plan](baseline_diagnosis_plan.md) and
[measured diagnosis](baseline_diagnosis.md).

Open the notebook with `jupyter lab`. It finds the project root automatically
from the root or `notebooks/` folder and rebuilds every result it shows. If needed, register this environment with:

```sh
python -m ipykernel install --user --name comm4259-team8 --display-name "Python 3.12 (Team 8)"
```

Choose that kernel in Jupyter. `Project_Analysis.ipynb` is the one notebook committed
with outputs (pre-commit exempts it from stripping). `make appendix` packages exactly the referenced raw snapshot, prepared data,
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
- Models: logistic regression, decision tree and random forest, plus an MLP that is
  adopted only if it beats them on validation (the team judged its gate not met; see
  `config.yaml` `models.mlp_gate_override`). Each grid point in `models.tuning` is scored
  by fold-mean OOF average precision on purged training CV. LSTM is out of scope for M2.
- Probability and VIX thresholds maximize expected daily P&L on training OOF, separately
  for each `pnl.scenarios` case. OOF labels use each fold's training-derived cutoff.
- The P&L inputs (volume, spread, inventory, adverse moves, flow kept) are **team
  assumptions** from published studies and training data (sources in
  `assumptions_and_deviations.md`), not measured P&L. Daily outcomes overlap, so 95% intervals
  for the validation P&L and ROC AUC gaps use a paired circular block bootstrap (blocks of 20, 40
  and 60 sessions, seed 42, 10,000 replicates), not IID resampling: `pnl_uncertainty.py`,
  `auc_uncertainty.py`; results in `dashboard/results/pnl_bootstrap.csv` and `auc_bootstrap.csv`.
- Metrics include trapezoidal PR AUC and average precision separately. Constant
  scores can have a misleading trapezoidal PR area; model-selection ties use AP.

See [data dictionary](../data/DATA_DICTIONARY.md) and [methodology](methodology.md).

## Final test protocol — deferred

Baseline, notebook, and appendix commands never evaluate real test performance.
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

## Team workflow

See [CONTRIBUTING](../CONTRIBUTING.md). Each member works on a personal branch; work reaches
`main` only through a pull request that a different teammate reviews and merges.

## Team

- Zackary Holt — zackholt05-tech — data pipeline and modeling
- Antranig Kasbarian — ak47kasba — business & data understanding
- Armen Boghosian - armen-boghosian - Dashboard & Presentation
- Vishal Sreedevi — VishalVS23 — regime clustering
- Patrick Wuensch - patrickwuenschuva - Evaluation & recommendation
