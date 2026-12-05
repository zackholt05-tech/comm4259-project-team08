# Reproducing Team 8's results

The [root README](../README.md) holds the December 4, 2026 memo to Prof. Li and links to the final
presentation slides, video, and dashboard.
The submitted Milestone 2 memo (November 23, 2026) is archived unchanged at
[`docs/memos/milestone2_memo.md`](memos/milestone2_memo.md); Git tag `milestone-2` marks that submission.

To view the dashboard, open [KARG Alpha on Vercel](https://karg-alpha.vercel.app/) or follow the
[local dashboard instructions](../dashboard/README.md). Neither option runs the Python pipeline
or reruns the completed holdout. The setup below is for reproducing the analysis, not viewing the app.

## Repository layout

| Folder / file | Contents |
| --- | --- |
| `README.md` | Final presentation links and the December 4 memo: validation, one-time holdout results, and the quoting recommendation |
| `docs/memos/` | Archived memos; `milestone2_memo.md` is the submitted November 23 memo (tag `milestone-2`) |
| `data/raw/` | Frozen raw CSV snapshot, `manifest.json` with checksums, `latest.json` pointer |
| `data/prepared/` | `modeling.parquet` / `modeling.csv` (committed prepared data); other pipeline tables are Git-ignored |
| `data/DATA_DICTIONARY.md` | Every column used, its meaning, type and source; target marked |
| `notebooks/Project_Analysis.ipynb` | The analysis in CRISP-DM order, committed with outputs |
| `desk/` | KARG Alpha, the static Vite frontend deployed on Vercel ([app README](../desk/README.md)) |
| `dashboard/` | Saved `results/` exports used by both apps ([data contract](dashboard_data_contract.md)), and the original Milestone 2 Streamlit app |
| `slides/`, `video/` | [Final presentation slides (PDF)](../slides/KARG%20Alpha%20-%20COMM%204259%20Final%20Presentation.pdf) and [video link](../video/video_link.md) |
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
| `make all` | the five commands above in order | Analysis outputs and saved dashboard exports; does not start either app or score the holdout |
| `make notebooks` | `python -m team8_volatility.cli notebooks` | Runs `Project_Analysis.ipynb` on a fresh kernel and saves its outputs in place |
| `make dashboard` | `cd dashboard && streamlit run app.py` | Opens the original Milestone 2 Streamlit app, not KARG Alpha |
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
  selects minimum training BIC. Regime IDs are nominal. The six GMM regimes carry the team's
  persona names (`docs/regime_personas.csv`); the KMeans regime inside each model is separate.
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
- The tuned logistic pipeline's coefficients are exported to `dashboard/results/logistic_coefficients.csv`
  (per training standard deviation; regime indicators are identified only as differences), and the export
  stops if the table does not rebuild the pipeline's decision scores.
- Metrics include trapezoidal PR AUC and average precision separately. Constant
  scores can have a misleading trapezoidal PR area; model-selection ties use AP.

See [data dictionary](../data/DATA_DICTIONARY.md) and [methodology](methodology.md).

## Final test protocol

**Completed December 4, 2026. Do not rerun.** The tuned holdout was scored once from
commit `87f076f` using raw snapshot `20261017T004636_cd3e6628`. The scorer finished at
08:35:50 UTC and the shared ledger records `complete`. It evaluated 1,687 decision sessions
(2020-01-02 through 2026-09-18), including 472 high-volatility events. The results JSON records
the SHA-256 of the freeze manifest; it matches the saved file. The [project memo](../README.md#44-check-the-selected-policy-on-the-holdout)
reports the main outcomes. The original freeze, ledger and metrics JSON are local, Git-ignored
artifacts; the normal analysis and dashboard export do not regenerate them.

Baseline, models, export, notebook and appendix commands never evaluate real test
performance. The holdout was scored **once** by an explicit command after review.
The tuned and legacy paths share one ledger,
`artifacts/final_test/test_scoring_ledger.json`, created exclusively when scoring starts:
once either path has started, neither can run again. A completed or failed attempt
blocks another attempt; do not delete the ledger to try again.

### Tuned run in P&L terms (`final_test.py`)

The sequence below documents the completed run. It is not an instruction to score again.
The run started from a clean checkout of the reviewed commit in the activated environment.
Changes to `src/`, `config.yaml`, `requirements.txt`, the prepared data or the runtime after
freezing would have caused scoring to refuse to start:

```sh
git status --short        # must print nothing
make all
make notebooks
make check
python -m team8_volatility.cli freeze-tuned
python -m team8_volatility.cli score-tuned-test --frozen artifacts/frozen_tuned_evaluation.json --confirm-final
```

- `make notebooks` reruns the models, so run `freeze-tuned` after it and nothing between the two
  commands. Rerunning `make` rewrites the model run (its tuning table records timings, and random-forest
  thresholds have been seen to change in the last floating-point digit between reruns), so its checksums
  no longer match the freeze and scoring refuses to start. The freeze holds no test
  information; if this happens before scoring, the team decides whether to remove
  `artifacts/frozen_tuned_evaluation.json` and freeze again. Never remove the ledger.
- `freeze-tuned` reads `reports/metrics/models_run.json` (never `baseline_run.json`) and
  checks the run's artifact checksums, the selected model file, the raw snapshot manifest
  (via `data/raw/latest.json` and `data_summary.json`), the feature provenance, prepared
  data and split audit, `config.yaml`, `requirements.txt`, executable source and numerical
  runtime. It writes `artifacts/frozen_tuned_evaluation.json` (exclusive create) with
  those hashes, the selected model's and the VIX rule's training-OOF thresholds for every
  P&L scenario, the P&L inputs and the bootstrap settings. It refuses if the ledger exists.
- `score-tuned-test` needs `--confirm-final`, re-checks every hash and threshold against
  the freeze and the test inputs (labels 0/1, VIX present, enough sessions for the longest
  block) before creating the ledger, then scores the labeled test sessions. It writes
  `artifacts/final_test/tuned_test_metrics.json`: for each scenario (medium first, then
  low and high) and each policy (the selected model, the VIX rule, always normal, always
  defensive), missed warnings, false alarms, warnings caught, defensive days and modeled
  daily P&L; ROC AUC and average precision of the model and the VIX level; and the paired
  circular block-bootstrap 95% interval for the model-minus-VIX daily P&L gap at 20, 40
  and 60-session blocks (10,000 resamples, seed 42), the validation method.
- Only the selected model is frozen, so the other candidates cannot be test-scored on
  this path. `artifacts/` is Git-ignored: committing the frozen manifest, ledger and
  results is a separate team decision. The dashboard export stays validation-only.
- Automated end-to-end tests use synthetic fixtures only (`tests/test_final_test.py`), including
  stale inputs and a refused second attempt.

### Legacy baseline (FN=10 costs)

```sh
python -m team8_volatility.cli freeze --runs artifacts/baseline_run.json
python -m team8_volatility.cli score-test --frozen artifacts/frozen_evaluation.json --confirm-final
```

This scores only the untuned baseline logistic model under the normalized
TP=1/FP=1/FN=10/TN=0 costs and writes `artifacts/final_test/test_metrics.json`. It is
kept for the original protocol. The completed tuned evaluation consumes the shared attempt,
so the legacy scorer must not be run on the real holdout.

## Team workflow

See [CONTRIBUTING](../CONTRIBUTING.md). Each member works on a personal branch; work reaches
`main` only through a pull request that a different teammate reviews and merges.

## Team

These are the project roles recorded by the team. Presentation and recording assignments are separate.

- Zackary Holt (`zackholt05-tech`): data pipeline, modeling, and bootstrap analysis
- Antranig Kasbarian — ak47kasba — business & data understanding
- Armen Boghosian - armen-boghosian - Dashboard & Presentation
- Vishal Sreedevi — VishalVS23 — regime clustering
- Patrick Wuensch - patrickwuenschuva - Evaluation & recommendation
