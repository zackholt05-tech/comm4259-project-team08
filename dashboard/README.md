# Team 8 dashboard

A Streamlit app that answers five manager questions:

1. **Data:** what data do we have, and how good is it?
2. **Preparation:** what did we do to the data, and why?
3. **Model and value:** how well does the model work, and what is it worth? This tab has a threshold slider and a P&L scenario selector. Under "Where does the value come from?" it also shows:
   - P&L by scenario for every policy, with the best model outlined;
   - a warning timeline of the best model's validation probability against the selected scenario's threshold, with actual high-volatility days shaded;
   - cumulative validation P&L of the best model, the VIX rule, always-normal and always-defensive quoting;
   - a robustness heatmap over the two weakest P&L inputs (r_calm × f) showing which classifier would be selected, with the team's choice outlined.
4. **Market regimes:** which market regimes do we see? (descriptive analytics) Each regime carries the team's persona name and description.
5. **Latest signal:** what do the training-fit best model and the VIX rule say about the newest unlabeled sessions, in each P&L scenario? The tab states its limits: the model was fit on 1990-2014 training data only; the dates sit in the frozen test window but have no outcomes, so no test performance is shown; the snapshot ends on the latest date shown; it is a classroom illustration, not trading advice.

## Run it

You need Python 3.12 or 3.13 (both tested) and Streamlit 1.64 or newer. You do not need the project's conda environment or the pipeline.

```sh
cd dashboard
python -m venv .venv
# Mac/Linux:
source .venv/bin/activate
# Windows:
.venv\Scripts\activate
pip install -r requirements.txt
streamlit run app.py
```

Streamlit opens the app in your browser at http://localhost:8501. To stop it, press Ctrl+C in the terminal.

If you are already in the `comm4259-team8` conda environment, you can skip the venv and run `pip install -r requirements.txt` and `streamlit run app.py` directly.

## Where the numbers come from

The app only reads `dashboard/results/` and the committed `data/prepared/modeling.csv`. The pipeline writes both, and no number is typed into the app by hand.

To rebuild them, run from the repository root in the conda environment:

```sh
make all            # data, features, baseline, models, export-dashboard (about 80 s)
make notebooks      # or run notebooks/Project_Analysis.ipynb, which also refreshes results/
```

The decision table text on tab 2 comes from `docs/decision_table.csv`, and the persona names and descriptions on tab 4 come from `docs/regime_personas.csv` (both are the team's own writing). The P&L inputs on tab 3 come from `config.yaml → pnl.scenarios`; they are team assumptions taken from published studies and training data (sources in `docs/assumptions_and_deviations.md`), not observed P&L.

The app contains no generative AI model and makes no decisions by itself. The threshold slider explores validation outcomes only. The threshold the model actually uses is chosen on training data. The final holdout was scored separately and is reported in the [project memo](../README.md#44-check-the-selected-policy-on-the-holdout), not in the app. Tab 3 drops any `daily_pnl.csv` row outside the validation period, and tab 5 drops any `latest_signal.csv` row on or before the last labeled day. Each drop is shown as a warning.

If one of the newer result files is missing, the affected section shows a warning to run `make export-dashboard` and the rest of the app still works.

The full export contract (every file, its units, the snapshot and split labels in `manifest.json`, and how to detect missing or stale files) is in [`docs/dashboard_data_contract.md`](../docs/dashboard_data_contract.md). It is written for any later front end as well as this app.

| Result file | Used by | Columns |
| --- | --- | --- |
| `regime_personas.csv` | tab 4 | `Regime_Cluster`, `Persona`, `Description` |
| `daily_pnl.csv` | tab 3, cumulative P&L | `Date`, `scenario`, `policy`, `High_Vol_Event`, `defensive`, `pnl` |
| `pnl_sensitivity.csv` | tab 3, robustness heatmap | `r_calm`, `f`, `scenario`, `policy`, `threshold`, `expected_daily_profit`, `break_even_probability`, `is_team_choice`, `selected` |
| `latest_signal.csv` | tab 5 | `Date`, `policy`, `scenario`, `score`, `threshold`, `defensive` |
| `pnl_bootstrap.csv` | not shown yet; 95% intervals for the selected model's validation P&L gap over the VIX rule, always normal and the random forest, per scenario and block length (`team8_volatility.pnl_uncertainty`) | `validation_start`, `validation_end`, `paired_sessions`, `scenario`, `model`, `benchmark`, `point_estimate_usd_per_day`, `ci_lower_usd_per_day`, `ci_upper_usd_per_day`, `confidence_level`, `interval_includes_zero`, `bootstrap_mean_usd_per_day`, `block_length`, `seed`, `replicates`, `method` |
| `pnl_bootstrap_distribution.csv` | not shown yet; the 10,000 resampled mean gaps behind the medium-scenario, VIX-rule, 20-session row of `pnl_bootstrap.csv`, for a distribution chart | `scenario`, `model`, `benchmark`, `block_length`, `seed`, `replicate`, `mean_difference_usd_per_day` |
| `auc_bootstrap.csv` | not shown yet; 95% intervals for the selected model's validation ROC AUC gap with the random forest and the VIX level, per block length (`team8_volatility.auc_uncertainty`) | `validation_start`, `validation_end`, `sessions`, `high_vol_sessions`, `model`, `benchmark`, `model_auc`, `benchmark_auc`, `point_estimate_auc_difference`, `ci_lower_auc_difference`, `ci_upper_auc_difference`, `confidence_level`, `interval_includes_zero`, `bootstrap_mean_auc_difference`, `block_length`, `seed`, `replicates`, `method` |
| `logistic_coefficients.csv` | not shown yet; intercept and coefficients of the tuned, training-fitted logistic pipeline in model input order. Units and limits: [`docs/dashboard_data_contract.md`](../docs/dashboard_data_contract.md) | `term`, `term_type`, `feature`, `regime_cluster`, `coefficient`, `odds_ratio_per_unit`, `input_unit`, `training_median_imputation`, `training_mean`, `training_sd`, `training_sessions` |

## Testing the app against another results folder

Set `DASHBOARD_RESULTS_DIR` to a copy of `results/` (for example one with synthetic files) and the app reads that folder instead. For example, `DASHBOARD_RESULTS_DIR=/path/to/copy streamlit run app.py`, or use `streamlit.testing.v1.AppTest` with the variable set. The variable is read once when the app starts, so use a fresh process for each folder.

## Files

| File | Purpose |
| --- | --- |
| `app.py` | Page setup and tabs |
| `views/common.py` | Data loaders and the confusion-matrix / P&L arithmetic used by the slider |
| `views/data_tab.py`, `views/prep_tab.py`, `views/model_tab.py`, `views/regimes_tab.py`, `views/signal_tab.py` | One file per tab |
| `views/value_extras.py` | The four extra charts on tab 3 (called from `model_tab.py`) |
| `results/` | The snapshot written by `make export-dashboard` (with `manifest.json` checksums) |
