"""User workflows. Real test scoring is only reachable through explicit finalization."""

import json
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

import exchange_calendars as xcals
import joblib
import numpy as np
import pandas as pd
from sklearn.inspection import permutation_importance

from team8_volatility.config import config_hash, load_config, write_json
from team8_volatility.costs import select_threshold
from team8_volatility.data.alignment import align_sources
from team8_volatility.data.cache import load_snapshot, save_snapshot, sha256
from team8_volatility.data.providers import audit_spx_calendar, fetch_fred, fetch_yahoo
from team8_volatility.evaluation import classification_metrics, score_frozen_once
from team8_volatility.features import FEATURES
from team8_volatility.models import generate_oof, make_pipeline
from team8_volatility.provenance import runtime_fingerprint, source_fingerprint
from team8_volatility.workflow import prepare_dataset


def latest_completed_session(start: str) -> str:
    now = pd.Timestamp(datetime.now(ZoneInfo("America/New_York")))
    calendar = xcals.get_calendar("XNYS", start=start, end=now.date().isoformat())
    completed = calendar.schedule.loc[calendar.schedule["close"] <= now.tz_convert("UTC")]
    return str(completed.index[-1].date())


def acquire_data(root: Path, config: dict, refresh: bool = False):
    raw = root / "data/raw"
    pointer = raw / "latest.json"
    reused = pointer.exists() and not refresh
    start = config["data"]["start"]
    if reused:
        relative = json.loads(pointer.read_text(encoding="utf-8"))["manifest"]
        manifest_path = raw / relative
        if not manifest_path.resolve().is_relative_to(raw.resolve()):
            raise ValueError("Invalid raw snapshot pointer")
        sources, manifest = load_snapshot(manifest_path)
        if manifest["requested_start"] != start:
            raise ValueError("Cached start date differs; explicitly refresh the snapshot")
        end = manifest["requested_end_inclusive"]
        if config["data"]["end"] != "latest" and config["data"]["end"] != end:
            raise ValueError("Cached end date differs; explicitly refresh the snapshot")
    else:
        end = latest_completed_session(start) if config["data"]["end"] == "latest" else config["data"]["end"]
        exclusive = str((pd.Timestamp(end) + pd.Timedelta(days=1)).date())
        sources, metadata = {}, {}
        for name, ticker in config["data"]["yahoo"].items():
            print(f"Fetching Yahoo {ticker}: {start} through {end}", flush=True)
            sources[name], metadata[name] = fetch_yahoo(name, ticker, start, exclusive)
        for name in config["data"]["fred"]:
            print(f"Fetching FRED {name}", flush=True)
            sources[name], metadata[name] = fetch_fred(name, start, end)
        manifest_path = save_snapshot(raw, sources, metadata, start, end)
        sources, manifest = load_snapshot(manifest_path)
    expected = {"SPX", "VIX", "USD", *config["data"]["fred"]}
    if set(sources) != expected:
        raise ValueError("Snapshot does not contain exactly the configured data sources")
    for name, ticker in config["data"]["yahoo"].items():
        if manifest["files"][name].get("ticker") != ticker:
            raise ValueError(f"Cached instrument identity differs for {name}; explicitly refresh data")
    for name in config["data"]["fred"]:
        if manifest["files"][name].get("series") != name:
            raise ValueError(f"Cached series identity differs for {name}; explicitly refresh data")
    first_usd = sources["USD"]["Close"].first_valid_index()
    if first_usd is None or first_usd > pd.Timestamp(start):
        raise ValueError(
            f"USD history starts {first_usd}, after {start}. Stop for user decision: "
            "shorten the window, drop the feature, or choose a free alternative."
        )
    audit_spx_calendar(sources["SPX"], start, end)
    aligned, filling = align_sources(
        sources, lags=config["data"]["lags"], fill_limit=config["data"]["fred_fill_limit"]
    )
    processed = root / "data/prepared"
    processed.mkdir(parents=True, exist_ok=True)
    aligned.to_parquet(processed / "aligned.parquet")
    summary = {
        "cache_reused": reused, "manifest": manifest_path.relative_to(root).as_posix(),
        "manifest_sha256": sha256(manifest_path), "config_sha256": config_hash(config),
        "rows": len(aligned), "columns": len(aligned.columns),
        "start": str(aligned.index.min().date()), "end": str(aligned.index.max().date()),
        "missing": aligned.isna().sum().astype(int).to_dict(), "filling_and_lags": filling,
        "sources": {name: {key: entry[key] for key in ("rows", "first_date", "last_date", "missing")}
                    for name, entry in manifest["files"].items()},
        "aligned_sha256": sha256(processed / "aligned.parquet"),
        "assumptions": ["FRED two-session delays are conservative assumptions, not historical release evidence.",
                        "Current-vintage source histories may include revisions.",
                        "VIX and USD daily bars are delayed one SPX session for the 4 p.m. cutoff."],
        "proposal_row_count_reference": 9200, "difference_from_approximate_proposal_rows": len(aligned) - 9200,
    }
    write_json(root / "reports/metrics/data_summary.json", summary)
    return aligned, summary


def prepare_features(root: Path, config: dict):
    path = root / "data/prepared/aligned.parquet"
    summary_path = root / "reports/metrics/data_summary.json"
    if not path.exists() or not summary_path.exists():
        raise ValueError("Run the data command before features")
    summary = json.loads(summary_path.read_text(encoding="utf-8"))
    if summary["config_sha256"] != config_hash(config):
        raise ValueError("Data configuration changed; rerun data to realign the cached snapshot")
    if summary["aligned_sha256"] != sha256(path):
        raise ValueError("Aligned data checksum changed; rerun data")
    return prepare_dataset(pd.read_parquet(path), config, root)


def load_modeling(root: Path, config: dict):
    processed = root / "data/prepared"
    provenance = json.loads((processed / "feature_provenance.json").read_text(encoding="utf-8"))
    if provenance["config_sha256"] != config_hash(config):
        raise ValueError("Feature configuration changed; rerun data and features")
    if provenance.get("source_sha256") != source_fingerprint():
        raise ValueError("Feature source changed; rerun features and baseline")
    if provenance.get("runtime") != runtime_fingerprint():
        raise ValueError("Feature runtime changed; rerun features and baseline")
    for filename, key in (("modeling.parquet", "modeling_sha256"), ("audit.parquet", "audit_sha256")):
        if sha256(processed / filename) != provenance[key]:
            raise ValueError(f"Processed checksum changed: {filename}; rerun features")
    if provenance["aligned_sha256"] is not None and sha256(processed / "aligned.parquet") != provenance["aligned_sha256"]:
        raise ValueError("Aligned data checksum changed; rerun features")
    for relative, expected in provenance["artifacts"].items():
        path = root / relative
        if not path.is_file() or sha256(path) != expected:
            raise ValueError(f"Feature artifact checksum changed: {relative}; rerun features")
    modeling, audit = pd.read_parquet(processed / "modeling.parquet"), pd.read_parquet(processed / "audit.parquet")
    if not modeling.index.equals(audit.index):
        raise ValueError("Modeling and split audit dates differ")
    return modeling, audit


def benchmark_metrics(y, vix, vix_threshold: float, costs: dict) -> dict:
    rule = (np.asarray(vix) >= vix_threshold).astype(float)
    return {
        "vix_rule": classification_metrics(y, rule, 0.5, costs),
        "always_normal": classification_metrics(y, np.zeros(len(y)), 0.5, costs),
        "always_defensive": classification_metrics(y, np.ones(len(y)), 0.5, costs),
    }


def run_baseline(root: Path, config: dict) -> dict:
    modeling, audit = load_modeling(root, config)
    train, valid = audit.index[audit["Split"] == "train"], audit.index[audit["Split"] == "validation"]
    X = modeling.loc[:, FEATURES]
    print("Generating purged, fold-local logistic training predictions...", flush=True)
    oof, folds = generate_oof(X.loc[train], audit.loc[train], config)
    threshold, oof_cost = select_threshold(oof["y_true"], oof["probability"], config["costs"])
    if oof["vix"].isna().any():
        raise ValueError("VIX threshold calibration contains missing inputs; investigate coverage")
    vix_threshold, vix_oof_cost = select_threshold(oof["y_true"], oof["vix"], config["costs"])
    pipeline = make_pipeline("logistic", config).fit(X.loc[train], modeling.loc[train, "High_Vol_Event"].astype(int))
    probabilities = pipeline.predict_proba(X.loc[valid])[:, 1]
    y = modeling.loc[valid, "High_Vol_Event"].astype(int)
    metrics = {
        "evaluation_split": "validation", "test_scored": False,
        "cost_status": config["costs"]["status"], "cost_units": config["costs"]["units"],
        "logistic": classification_metrics(y, probabilities, threshold, config["costs"]),
        **benchmark_metrics(y, X.loc[valid, "VIX_Level"], vix_threshold, config["costs"]),
        "vix_threshold": vix_threshold, "oof_mean_cost": oof_cost, "vix_oof_mean_cost": vix_oof_cost,
        "oof_rows": len(oof), "threshold_source": "purged training OOF; fold-local target cutoffs",
    }
    artifacts, tables = root / "artifacts", root / "reports/tables"
    artifacts.mkdir(parents=True, exist_ok=True)
    tables.mkdir(parents=True, exist_ok=True)
    model_path = artifacts / "logistic.joblib"
    joblib.dump(pipeline, model_path)
    oof.to_parquet(artifacts / "logistic_oof_train.parquet")
    pd.DataFrame({"High_Vol_Event": y, "probability": probabilities,
                  "defensive": (probabilities >= threshold).astype(int)}, index=valid).to_csv(tables / "logistic_validation_predictions.csv")
    importance = permutation_importance(
        pipeline, X.loc[valid], y, scoring="average_precision",
        n_repeats=config["evaluation"]["permutation_repeats"],
        random_state=config["project"]["seed"], n_jobs=1,
    )
    pd.DataFrame({"feature": FEATURES, "mean_ap_decrease": importance.importances_mean,
                  "std_ap_decrease": importance.importances_std}).sort_values("mean_ap_decrease", ascending=False).to_csv(tables / "logistic_permutation_importance_validation.csv", index=False)
    write_json(root / "reports/metrics/validation_metrics.json", metrics)
    run = {
        "model_name": "logistic", "model_path": model_path.relative_to(root).as_posix(),
        "sha256": sha256(model_path), "threshold": threshold, "vix_threshold": vix_threshold,
        "threshold_source": metrics["threshold_source"],
        "dataset_sha256": sha256(root / "data/prepared/modeling.parquet"),
        "audit_sha256": sha256(root / "data/prepared/audit.parquet"),
        "config_sha256": config_hash(config), "dependencies_sha256": sha256(root / "requirements.txt"),
        "fit_start": str(train.min().date()), "fit_end": str(train.max().date()), "cv_folds": folds,
        "selected_k": pipeline.named_steps["regimes"].selected_k_,
        "source_sha256": source_fingerprint(), "runtime": runtime_fingerprint(),
        "artifacts": {path.relative_to(root).as_posix(): sha256(path) for path in (
            root / "reports/metrics/validation_metrics.json", tables / "logistic_validation_predictions.csv",
            tables / "logistic_permutation_importance_validation.csv", artifacts / "logistic_oof_train.parquet",
            root / "data/prepared/feature_provenance.json",
        )},
    }
    data_summary = root / "reports/metrics/data_summary.json"
    if data_summary.exists():
        run["artifacts"][data_summary.relative_to(root).as_posix()] = sha256(data_summary)
    write_json(artifacts / "baseline_run.json", run)
    return metrics


def _validate_run(root: Path, config: dict, run: dict) -> None:
    expected = {
        "dataset_sha256": sha256(root / "data/prepared/modeling.parquet"),
        "audit_sha256": sha256(root / "data/prepared/audit.parquet"),
        "config_sha256": config_hash(config), "dependencies_sha256": sha256(root / "requirements.txt"),
        "source_sha256": source_fingerprint(), "runtime": runtime_fingerprint(),
    }
    for key, value in expected.items():
        if run.get(key) != value:
            raise ValueError(f"Stale baseline/run {key}; rerun features and baseline before reporting/freezing")
    if sha256(root / run["model_path"]) != run["sha256"]:
        raise ValueError("Baseline model checksum changed; rerun baseline")
    if not run.get("artifacts"):
        raise ValueError("Baseline report provenance is missing; rerun baseline")
    for relative, checksum in run["artifacts"].items():
        path = root / relative
        if not path.is_file() or sha256(path) != checksum:
            raise ValueError(f"Baseline report checksum changed: {relative}; rerun baseline")


def validate_report_inputs(root: Path, config: dict | None = None) -> dict:
    config = config if config is not None else load_config(root / "config.yaml")
    load_modeling(root, config)
    path = root / "artifacts/baseline_run.json"
    if not path.is_file():
        raise ValueError("Run baseline before notebooks or appendix")
    run = json.loads(path.read_text(encoding="utf-8"))
    _validate_run(root, config, run)
    return run


def freeze_evaluation(root: Path, config: dict, run_paths: list[Path]) -> dict:
    """Freeze existing train-fitted runs after validation selection; does not score."""
    load_modeling(root, config)
    expected = {
        "dataset_sha256": sha256(root / "data/prepared/modeling.parquet"),
        "audit_sha256": sha256(root / "data/prepared/audit.parquet"),
        "config_sha256": config_hash(config), "dependencies_sha256": sha256(root / "requirements.txt"),
        "source_sha256": source_fingerprint(), "runtime": runtime_fingerprint(),
    }
    frozen = {**expected, "models": {}}
    for path in run_paths:
        run = json.loads(path.read_text(encoding="utf-8"))
        _validate_run(root, config, run)
        if any(run[key] != value for key, value in expected.items()):
            raise ValueError("Runs must share the frozen dataset, configuration and dependencies")
        if sha256(root / run["model_path"]) != run["sha256"]:
            raise ValueError("Model checksum changed before freezing")
        if "vix_threshold" in frozen and frozen["vix_threshold"] != run["vix_threshold"]:
            raise ValueError("Runs disagree on the training-derived VIX benchmark")
        frozen["models"][run["model_name"]] = run
        frozen["vix_threshold"] = run["vix_threshold"]
    if not frozen["models"]:
        raise ValueError("At least one fitted run is required")
    path = root / "artifacts/frozen_evaluation.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("x", encoding="utf-8") as file:
        json.dump(frozen, file, indent=2, allow_nan=False)
    return frozen


def score_test(root: Path, config: dict, frozen_path: Path) -> dict:
    frozen = json.loads(frozen_path.read_text(encoding="utf-8"))
    if source_fingerprint() != frozen.get("source_sha256"):
        raise ValueError("Frozen source mismatch; scoring was not started")
    if runtime_fingerprint() != frozen.get("runtime"):
        raise ValueError("Frozen runtime mismatch; scoring was not started")
    for path, key in ((root / "data/prepared/modeling.parquet", "dataset_sha256"),
                      (root / "data/prepared/audit.parquet", "audit_sha256"),
                      (root / "requirements.txt", "dependencies_sha256")):
        if sha256(path) != frozen[key]:
            raise ValueError(f"Frozen checksum mismatch: {path.name}")
    if config_hash(config) != frozen["config_sha256"]:
        raise ValueError("Frozen configuration mismatch")
    for run in frozen["models"].values():
        _validate_run(root, config, run)
        if sha256(root / run["model_path"]) != run["sha256"]:
            raise ValueError("Frozen model checksum mismatch")

    def scorer():
        modeling, audit = load_modeling(root, config)
        test = audit.index[audit["Split"] == "test"]
        X, y = modeling.loc[test, FEATURES], modeling.loc[test, "High_Vol_Event"].astype(int)
        result = benchmark_metrics(y, X["VIX_Level"], frozen["vix_threshold"], config["costs"])
        for name, run in frozen["models"].items():
            pipeline = joblib.load(root / run["model_path"])
            result[name] = classification_metrics(y, pipeline.predict_proba(X)[:, 1], run["threshold"], config["costs"])
        return {"evaluation_split": "test", "cost_status": config["costs"]["status"], "results": result}

    return score_frozen_once(root / "artifacts/final_test", frozen, scorer)
