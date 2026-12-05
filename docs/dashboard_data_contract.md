# Dashboard data contract

This file describes what `make export-dashboard` writes to `dashboard/results/` and how a reader checks
that it is complete and current. The exports feed both [KARG Alpha](https://karg-alpha.vercel.app/),
the final dashboard, and the original Milestone 2 Streamlit app. See the
[dashboard guide](../dashboard/README.md) for local access.

[KARG Alpha’s build](../desk/README.md) verifies the exports and the referenced raw-data manifest,
then stages the data it needs to `data/desk.json` in the built site. It does not ship the prepared
modeling CSV. The launch page’s separate `data/launch.json` contains the aggregate result from the
[final memo](../README.md#44-check-the-selected-policy-on-the-holdout), not the holdout artifacts
or session-level results. Building either app does not score the holdout.

## Where the files come from

- Writer: `team8_volatility.dashboard_export.export_dashboard` (`make export-dashboard`, the last step of
  `make all`; `notebooks/Project_Analysis.ipynb` also calls it).
- Inputs: the committed raw snapshot (`data/raw/latest.json`), the prepared data, `config.yaml`, the model
  run `reports/metrics/models_run.json` and its artifacts. The export stops if any of these fail their
  checksum, source or runtime checks, so a successful export is internally consistent.
- Performance in these exports is from validation (2015–2019). Training diagnostics and recent
  unlabeled signals are included separately. **No test-period performance is exported.** The completed
  [one-time holdout](reproduce.md#final-test-protocol) wrote to Git-ignored `artifacts/final_test/`;
  those files are not part of this contract.
- CSVs use comma separators, a header row, no index column, and floats written with 10 significant digits
  (`%.10g`). Dates are `YYYY-MM-DD`. A "session" is one NYSE trading day on the SPX calendar.

## `manifest.json`

| Key | Meaning |
| --- | --- |
| `generated_at` | UTC time of the export (ISO 8601) |
| `config_sha256` | Hash of the parsed `config.yaml` (`team8_volatility.config.config_hash`) |
| `models_run_sha256` | SHA-256 of the local `reports/metrics/models_run.json` the export read (that file is Git-ignored) |
| `snapshot.raw_manifest`, `snapshot.raw_manifest_sha256` | The raw data snapshot used, as a repository path, and its SHA-256 |
| `snapshot.data_start`, `snapshot.data_end` | First and last SPX session in the raw snapshot (currently 1990-01-02 to 2026-10-16) |
| `snapshot.labeled_start`, `snapshot.labeled_end` | First and last session with a complete 20-session label (currently 1990-10-15 to 2026-09-18) |
| `splits.{train,validation,test}.{start,end,rows}` | Eligible labeled sessions per period after warm-up and purging (currently 6,082 / 1,238 / 1,687) |
| `evaluation_split` | `"validation"`: the period every performance number comes from |
| `test_scored` | `false`: this export comes from the validation run, not the separate, completed holdout run |
| `files` | Every other file in the folder, mapped to its SHA-256 |

Older exports (before 2026-12-02) have only `generated_at`, `config_sha256`, `models_run_sha256` and
`files`. KARG Alpha requires the current manifest fields to verify data windows.

## Detecting missing, changed or stale files

1. **Integrity.** `team8_volatility.dashboard_export.verify_results(Path("dashboard/results"))` raises if a
   listed file is missing, a file in the folder is not listed, or a file's SHA-256 differs from the
   manifest. A front end without Python can do the same: hash each file and compare it with `files`.
2. **Validation only.** Refuse to show performance if `evaluation_split` is not `"validation"` or
   `test_scored` is not `false`.
3. **Date windows.** Rows of `daily_pnl.csv` and `validation_predictions.csv` must fall inside
   `splits.validation`; rows of `latest_signal.csv` must fall after `snapshot.labeled_end` and on or before
   `snapshot.data_end`. KARG Alpha stops staging on invalid dates. The original Streamlit
   app drops and warns on out-of-window rows in these views.
4. **Staleness.** The export is a snapshot. Show `snapshot.data_end` (and `generated_at`) next to any
   "latest" number. After `make refresh-data`, a rerun of `make all` changes `snapshot` and the hashes;
   until then the files describe the October 16, 2026 snapshot. Within the repository,
   `config_sha256` differing from the current `config.yaml` hash, or `models_run_sha256` differing from the
   local `reports/metrics/models_run.json`, means the export is out of date: rerun `make all`.
5. **Optional files.** For an older export with the required manifest fields but no
   `logistic_coefficients.csv`, KARG Alpha hides the model-driver section with an explanation.
   A missing or changed file listed in the manifest still fails the integrity check.

## Files

Units: P&L is modeled **USD per trading day** from the team's assumed inputs (`config.yaml → pnl`,
sources in `docs/assumptions_and_deviations.md`), not observed desk P&L. Probabilities are 0 to 1. VIX is in
index points. Scenarios are `low`, `medium` (the selection scenario) and `high`. Policies are the four
models (`logistic`, `decision_tree`, `random_forest`, `mlp`) and three benchmarks (`vix_rule`,
`always_normal`, `always_defensive`); the selected model is `model_run.json → best_model` (currently
`logistic`).

| File | Contents | Units and notes |
| --- | --- | --- |
| `data_overview.json` | Raw and prepared row counts and date ranges, split sizes and positives, exclusions, training volatility cutoff, predictor missingness | Cutoff is annualized decimal volatility; test rows and positive share are a data description, not performance |
| `missing_values.csv` | Missing counts per source before and after alignment, forward fill (at most 5 sessions, FRED only) and lag | Counts of sessions; `lag_sessions` in sessions |
| `preparation_steps.csv` | Row and column counts through each preparation step | Counts |
| `oil_example.csv` | WTI around the April 2020 negative price (2020-03-20 to 2020-05-20): lagged price, 5-session log change (missing where undefined) and the symmetric change used | Price in USD per barrel; changes are unitless |
| `decision_table.csv` | The team's decision table, copied from `docs/decision_table.csv` | Team writing; do not edit in the export |
| `pnl_scenarios.csv` | P&L inputs and the resulting daily P&L per outcome cell (`profit_TN`/`FP`/`FN`/`TP`) and break-even probability | Volume and inventory in USD, half-spread in bps, flow and inventory kept as fractions (0 to 1), adverse moves in percent; `profit_*` in USD per day |
| `model_tuning.csv` | Each grid point with its training fold-mean and pooled OOF average precision; `selected` marks the kept point | AP is 0 to 1; training CV only |
| `model_run.json` | Selected model, selection scenario and rule, MLP gate, fit window, per-model parameters and training-OOF thresholds per scenario, VIX thresholds, P&L status and evidence | Model thresholds are probabilities; VIX thresholds are VIX points; `test_scored` is `false` |
| `model_comparison.csv` | Validation result per model and benchmark per scenario: threshold, ROC AUC, AP, precision, recall, defensive rate, confusion counts, expected daily P&L, break-even probability | Counts are sessions; `expected_daily_profit` in USD per day; AUC/AP empty for always-normal/always-defensive, whose 0.5 threshold is a placeholder |
| `validation_predictions.csv` | Per validation session: label, VIX level and each model's probability | One row per session (1,238) |
| `daily_pnl.csv` | Per validation session, scenario and policy: label, defensive action (0/1) and modeled P&L | USD per day; 1,238 × 3 × 7 rows |
| `permutation_importance.csv` | Mean and SD drop in validation AP when each predictor is shuffled through the selected pipeline | AP units; describes the model, not causes |
| `pnl_sensitivity.csv` | Robustness grid over calm-day flow kept (`r_calm`) and inventory kept (`f`): thresholds re-chosen on training data and validation P&L per policy | USD per day; `is_team_choice` marks the configured pair, `selected` the winning classifier |
| `pnl_bootstrap.csv` | Selected model minus each benchmark (VIX rule, always normal, random forest): validation daily P&L gap, 95% interval, per scenario and block length (20, 40, 60 sessions) | USD per day; paired circular block bootstrap, 10,000 resamples, seed 42; 20-session rows are primary |
| `pnl_bootstrap_distribution.csv` | The 10,000 resampled mean gaps behind the medium-scenario, VIX-rule, 20-session row | USD per day |
| `auc_bootstrap.csv` | Selected model's validation ROC AUC minus the random forest's and the VIX level's, 95% interval per block length | AUC difference (unitless); ties count half |
| `logistic_coefficients.csv` | Intercept and coefficients of the tuned, training-fitted logistic pipeline, in model input order (see below) | Log-odds |
| `kmeans_selection.csv`, `gmm_selection.csv` | Training silhouette/inertia per KMeans k and BIC per GMM k | Training only |
| `gmm_profiles_train.csv` | Per GMM regime: training session count, high-volatility share and predictor medians | Medians in each predictor's original units (`data/DATA_DICTIONARY.md`) |
| `regime_personas.csv` | Team persona name and description for each GMM regime, from `docs/regime_personas.csv` | Team writing |
| `latest_signal.csv` | Selected model and VIX rule on the newest sessions that have no label yet: score, threshold and defensive action per scenario | After `snapshot.labeled_end`; no outcomes, so no performance; the model was fit on 1990-2014 only |

## `logistic_coefficients.csv`

Rows: one `intercept`, then the 15 predictors (`term_type = standardized_numeric`), then one row per KMeans
regime of this pipeline (`term_type = regime_indicator`, currently 2).

- **Numeric rows.** `coefficient` is the change in the log-odds of a high-volatility event for a one training
  standard deviation increase in the predictor, with the other inputs fixed. The SD is the population SD
  (ddof = 0) of the training values after median imputation (`training_sd`, with `training_mean` and
  `training_median_imputation`, all in the predictor's original units). `odds_ratio_per_unit` is
  exp(coefficient): the factor on the odds for that one-SD increase. Because every input is on the same
  standardized scale, the size of these coefficients can be compared, subject to the limits below.
- **Regime rows.** Indicator coefficients for the KMeans regime that the pipeline fits on the training data
  (k chosen by silhouette); `training_sessions` counts training sessions in each. These are **not** the six
  GMM persona regimes. Every session has exactly one indicator and the model has an intercept, so only the
  difference between two regime coefficients is identified: exp(c_1 - c_0) is the odds factor for regime 1
  versus regime 0. `odds_ratio_per_unit` is left empty.
- **Reconstruction.** For a session, the model's log-odds is the intercept + the sum over predictors of
  coefficient × (x - training_mean) / training_sd, with a missing x replaced by the training median, + the
  coefficient of the session's KMeans regime. The export checks this against the pipeline's own decision
  scores on the training and validation sessions (tolerance 1e-8) and stops on any mismatch. The KMeans
  regime of a new session needs the fitted pipeline; it cannot be rebuilt from this file. Values are written
  to 10 significant digits.
- **Limits.** The coefficients come from L2-regularized logistic regression (C chosen by training CV), so
  they are shrunk toward zero and have no standard errors or p-values. Correlated predictors (for example
  VIX level, realized volatility and credit spread) share weight, so one coefficient's size or sign is not
  the predictor's effect on its own. They describe the fitted model, not causes. Interpretation for the
  dashboard and report is the team's to write.

## Prepared data (original Streamlit app)

`data/prepared/modeling.csv` is the modeling view (Date, the 15 predictors, the descriptive training-fit
`Regime_Cluster` and the `High_Vol_Event` label) joined to its audit columns (`Forward_Vol`, `Stress_Event`,
`Label_Start`, `Label_End`, `Split`): 9,007 rows × 23 columns, one per labeled session, 1990-10-15 to
2026-09-18. Column definitions: `data/DATA_DICTIONARY.md`. `Split` is `train`, `validation` or `test`.
Showing test-period predictors or labels is a data description; no model score for those rows is exported.
