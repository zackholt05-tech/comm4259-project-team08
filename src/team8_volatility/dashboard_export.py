"""Write the small, committed result snapshot that the dashboards read.

Every number the dashboard shows comes from these files, and every file is produced
here from pipeline outputs. Nothing is typed by hand. The test split is described
only by its size and high-volatility share (Prof. Li's request); no model is scored on it.
``manifest.json`` lists each file's sha256 and labels the data snapshot and splits, and
:func:`verify_results` checks a results folder against it (contract: docs/dashboard_data_contract.md).
"""

import json
from datetime import UTC, datetime
from pathlib import Path

import numpy as np
import pandas as pd

from team8_volatility.auc_uncertainty import auc_bootstrap_table
from team8_volatility.commands import load_modeling
from team8_volatility.config import config_hash, write_json
from team8_volatility.dashboard_extras import daily_pnl, latest_signal, regime_personas
from team8_volatility.data.cache import sha256
from team8_volatility.features import FEATURES
from team8_volatility.logistic_coefficients import logistic_coefficients
from team8_volatility.pnl import scenario_table
from team8_volatility.pnl_sensitivity import sensitivity_table
from team8_volatility.pnl_uncertainty import bootstrap_comparisons, bootstrap_distribution

RAW_TO_ALIGNED = {"SPX": "SPX_Close", "VIX": "VIX", "USD": "USD", "DGS10": "DGS10", "T10Y2Y": "T10Y2Y",
                  "BAA10Y": "BAA10Y", "DFF": "DFF", "DCOILWTICO": "DCOILWTICO"}


def _load_json(path: Path) -> dict:
    if not path.is_file():
        raise ValueError(f"Missing {path.name}; run make all first")
    return json.loads(path.read_text(encoding="utf-8"))


def _check_models_run(root: Path, config: dict) -> dict:
    run = _load_json(root / "reports/metrics/models_run.json")
    if run["config_sha256"] != config_hash(config):
        raise ValueError("Model run is stale for this config.yaml; rerun make models")
    if run["dataset_sha256"] != sha256(root / "data/prepared/modeling.parquet"):
        raise ValueError("Model run is stale for the prepared data; rerun make models")
    for relative, checksum in run["artifacts"].items():
        if sha256(root / relative) != checksum:
            raise ValueError(f"Model output changed after the run: {relative}; rerun make models")
    return run


def missing_table(data_summary: dict) -> pd.DataFrame:
    """Missing values per raw variable at each preparation stage."""
    rows = []
    for name, aligned_name in RAW_TO_ALIGNED.items():
        source = data_summary["sources"][name]
        fill = data_summary["filling_and_lags"].get(aligned_name, {})
        rows.append({
            "variable": name, "raw_rows": source["rows"],
            "raw_missing": int(sum(source["missing"].values())),
            "missing_on_spx_calendar": fill.get("missing_before_fill", 0),
            "forward_filled_max_5": fill.get("filled", 0),
            "missing_after_fill_and_lag": data_summary["missing"][aligned_name],
            "lag_sessions": fill.get("lag_sessions", 0),
        })
    return pd.DataFrame(rows)


def preparation_steps(data_summary: dict, features_summary: dict, selected_k: int) -> pd.DataFrame:
    """Before/after effect of each decision-table step, computed from pipeline summaries."""
    fills = data_summary["filling_and_lags"]
    aligned_rows = data_summary["rows"]
    excluded = features_summary["excluded"]
    after_warmup = aligned_rows - excluded["warmup"]
    after_purge = after_warmup - excluded["purge"]
    predictor_missing = sum(features_summary["predictor_missing"].values())
    return pd.DataFrame([
        {"step_id": "S1", "step": "Align all sources to the SPX trading calendar",
         "metric": "rows (DFF raw file incl. weekends -> SPX sessions)",
         "before": data_summary["sources"]["DFF"]["rows"], "after": aligned_rows},
        {"step_id": "S2", "step": "Forward-fill FRED gaps up to 5 sessions (no back-fill)",
         "metric": "missing FRED values on the SPX calendar",
         "before": sum(fills[s]["missing_before_fill"] for s in ("DGS10", "T10Y2Y", "BAA10Y", "DFF", "DCOILWTICO")),
         "after": sum(fills[s]["missing_after_fill"] for s in ("DGS10", "T10Y2Y", "BAA10Y", "DFF", "DCOILWTICO"))},
        {"step_id": "S3", "step": "Publication lags (VIX/USD 1 session, FRED 2 sessions)",
         "metric": "sessions of delay applied to VIX / FRED",
         "before": 0, "after": f"{fills['VIX']['lag_sessions']} / {fills['DGS10']['lag_sessions']}"},
        {"step_id": "S4", "step": "Engineer 15 causal predictors (symmetric oil change keeps negative WTI)",
         "metric": "columns", "before": data_summary["columns"], "after": len(FEATURES)},
        {"step_id": "S5", "step": "Drop the 199-session rolling-window warm-up",
         "metric": "rows", "before": aligned_rows, "after": after_warmup},
        {"step_id": "S6", "step": "Purge the last 20 sessions of train and validation",
         "metric": "rows", "before": after_warmup, "after": after_purge},
        {"step_id": "S7", "step": "Hold out rows whose 20-day label is incomplete",
         "metric": "rows", "before": after_purge, "after": features_summary["rows"]},
        {"step_id": "S8", "step": "Label High_Vol_Event with the training-only 75th percentile",
         "metric": "training cutoff (annualized forward vol) / training positive share",
         "before": "none", "after": f"{features_summary['training_volatility_cutoff']:.4f} / "
                                     f"{features_summary['splits']['train']['positive_rate']:.1%}"},
        {"step_id": "S9", "step": "Median-impute remaining predictor gaps inside each fitted pipeline",
         "metric": "missing predictor values", "before": predictor_missing, "after": 0},
        {"step_id": "S10", "step": "Standardize, add KMeans regime, one-hot encode (training-only fit)",
         "metric": "model input columns", "before": len(FEATURES),
         "after": len(FEATURES) + int(selected_k)},
    ])


def oil_example(aligned: pd.DataFrame) -> pd.DataFrame:
    """WTI around April 2020: a log change is undefined at the negative price; the symmetric change is not."""
    window = aligned.loc["2020-03-20":"2020-05-20", ["DCOILWTICO"]].copy()
    oil, base = aligned["DCOILWTICO"], aligned["DCOILWTICO"].shift(5)
    with np.errstate(invalid="ignore", divide="ignore"):
        log_change = np.log(oil / base)
    window["log_change_5d"] = log_change.reindex(window.index).replace([np.inf, -np.inf], np.nan)
    window["symmetric_change_5d"] = (2 * (oil - base) / (oil.abs() + base.abs())).reindex(window.index)
    return window.rename(columns={"DCOILWTICO": "WTI_lagged"}).rename_axis("Date").reset_index()


def pnl_evidence(modeling: pd.DataFrame, audit: pd.DataFrame) -> dict:
    """Typical next-20-day daily move on calm vs high-volatility training days (for P&L inputs)."""
    train = audit.index[audit["Split"] == "train"]
    daily_move = audit.loc[train, "Forward_Vol"] / np.sqrt(252) * 100
    label = modeling.loc[train, "High_Vol_Event"].astype(int)
    return {"basis": "training days only; daily std of SPX log returns over t+1..t+20, percent",
            "median_daily_move_pct_calm": float(daily_move[label == 0].median()),
            "median_daily_move_pct_high_vol": float(daily_move[label == 1].median())}


def export_dashboard(root: Path, config: dict) -> dict:
    """Write dashboard/results/* and data/prepared/modeling.csv; return the manifest."""
    run = _check_models_run(root, config)
    modeling, audit = load_modeling(root, config)
    data_summary = _load_json(root / "reports/metrics/data_summary.json")
    features_summary = _load_json(root / "reports/metrics/features_summary.json")
    aligned = pd.read_parquet(root / "data/prepared/aligned.parquet")
    out = root / "dashboard/results"
    out.mkdir(parents=True, exist_ok=True)
    tables = root / "reports/tables"

    overview = {
        "raw": {"files": len(data_summary["sources"]), "aligned_rows": data_summary["rows"],
                "aligned_columns": data_summary["columns"], "start": data_summary["start"], "end": data_summary["end"]},
        "prepared": {"rows": features_summary["rows"], "columns_including_date": features_summary["columns_including_date"],
                     "start": features_summary["date_start"], "end": features_summary["date_end"],
                     "predictors": len(FEATURES)},
        "splits": features_summary["splits"], "excluded": features_summary["excluded"],
        "training_volatility_cutoff": features_summary["training_volatility_cutoff"],
        "predictor_missing_before_imputation": features_summary["predictor_missing"],
        "test_note": "Test rows and high-volatility share only; no model has been scored on 2020-present.",
    }
    files = {
        "data_overview.json": overview,
        "model_run.json": {key: run[key] for key in (
            "best_model", "selection_scenario", "mlp_gate", "rule", "threshold_source", "tuning_metric",
            "fit_start", "fit_end", "pnl_status", "pnl_units", "test_scored", "vix_thresholds")}
        | {"models": {name: {k: rec[k] for k in ("params", "tuned", "thresholds", "selected_k")}
                      for name, rec in run["models"].items()},
           "pnl_evidence": pnl_evidence(modeling, audit)},
    }
    for name, value in files.items():
        write_json(out / name, value)
    frames = {
        "missing_values.csv": missing_table(data_summary),
        "preparation_steps.csv": preparation_steps(
            data_summary, features_summary, run["models"][run["best_model"]]["selected_k"]),
        "oil_example.csv": oil_example(aligned),
        "pnl_scenarios.csv": pd.DataFrame(scenario_table(config)),
        "model_comparison.csv": pd.read_csv(tables / "model_comparison_validation.csv"),
        "model_tuning.csv": pd.read_csv(tables / "model_tuning.csv").drop(columns="seconds"),
        "validation_predictions.csv": pd.read_csv(tables / "validation_predictions.csv"),
        "permutation_importance.csv": pd.read_csv(tables / "best_model_permutation_importance_validation.csv"),
        "gmm_profiles_train.csv": pd.read_csv(tables / "gmm_profiles_train.csv"),
        "kmeans_selection.csv": pd.read_csv(tables / "kmeans_selection.csv"),
        "gmm_selection.csv": pd.read_csv(tables / "gmm_selection.csv"),
    }
    # Dashboard extras: team personas, latest unlabeled sessions, daily validation P&L, robustness grid.
    predictions = pd.read_csv(tables / "validation_predictions.csv")
    train = audit.index[audit["Split"] == "train"]
    valid = audit.index[audit["Split"] == "validation"]
    frames |= {
        "regime_personas.csv": regime_personas(root / "docs/regime_personas.csv", frames["gmm_profiles_train.csv"]),
        "latest_signal.csv": latest_signal(root, config, run),
        "daily_pnl.csv": daily_pnl(predictions, run, config),
        "pnl_sensitivity.csv": sensitivity_table(root, config, predictions),
        # Predictors only (no labels); validation rows are used only to check the rebuilt scores.
        "logistic_coefficients.csv": logistic_coefficients(
            root, run, modeling.loc[train, list(FEATURES)], modeling.loc[valid, list(FEATURES)]),
    }
    for name, frame in frames.items():
        frame.to_csv(out / name, index=False, float_format="%.10g")  # drop thread-order float noise
    # Uncertainty of the selected model's validation P&L and AUC gaps, from the files just written.
    daily, best = pd.read_csv(out / "daily_pnl.csv"), run["best_model"]
    uncertainty = {
        "pnl_bootstrap.csv": bootstrap_comparisons(daily, config, best),
        "pnl_bootstrap_distribution.csv": bootstrap_distribution(daily, config, best),
        "auc_bootstrap.csv": auc_bootstrap_table(pd.read_csv(out / "validation_predictions.csv"), config, best),
    }
    for name, frame in uncertainty.items():
        frame.to_csv(out / name, index=False, float_format="%.10g")
    modeling.join(audit).to_csv(root / "data/prepared/modeling.csv")
    decision_table = root / "docs/decision_table.csv"
    if decision_table.is_file():
        pd.read_csv(decision_table).to_csv(out / "decision_table.csv", index=False)
    manifest = {
        "generated_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "config_sha256": config_hash(config), "models_run_sha256": sha256(root / "reports/metrics/models_run.json"),
        "snapshot": {"raw_manifest": data_summary["manifest"], "raw_manifest_sha256": data_summary["manifest_sha256"],
                     "data_start": data_summary["start"], "data_end": data_summary["end"],
                     "labeled_start": features_summary["date_start"], "labeled_end": features_summary["date_end"]},
        "splits": {name: {key: split[key] for key in ("start", "end", "rows")}
                   for name, split in features_summary["splits"].items()},
        "evaluation_split": run["evaluation_split"], "test_scored": run["test_scored"],
        "files": {path.name: sha256(path) for path in sorted(out.iterdir()) if path.name != "manifest.json"},
    }
    write_json(out / "manifest.json", manifest)
    return manifest


def verify_results(out: Path) -> dict:
    """Check a results folder against its manifest: no listed file missing or changed, none unlisted.

    Returns the manifest. A consumer (Streamlit or a later web dashboard) can apply the same rule.
    """
    manifest = _load_json(Path(out) / "manifest.json")
    listed = manifest.get("files") or {}
    present = {path.name for path in Path(out).iterdir() if path.is_file() and path.name != "manifest.json"}
    missing = sorted(set(listed) - present)
    if missing:
        raise ValueError(f"Results listed in manifest.json are missing: {', '.join(missing)}")
    unlisted = sorted(present - set(listed))
    if unlisted:
        raise ValueError(f"Results not listed in manifest.json: {', '.join(unlisted)}; rerun make export-dashboard")
    changed = sorted(name for name, checksum in listed.items() if sha256(Path(out) / name) != checksum)
    if changed:
        raise ValueError(f"Results changed after export: {', '.join(changed)}; rerun make export-dashboard")
    return manifest
