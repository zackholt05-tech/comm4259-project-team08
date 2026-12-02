"""Freeze the tuned model run and score it once on the 2020-present test period, in P&L terms.

This is the final-evaluation path for the run that ``make models`` writes to
``reports/metrics/models_run.json``: the selected model (logistic regression) and the VIX rule at
their training-OOF thresholds for every P&L scenario, plus the always-normal and always-defensive
policies. It is separate from the legacy baseline path (``commands.freeze_evaluation`` and
``commands.score_test``, normalized FN=10 costs); nothing here reads ``baseline_run.json`` or
``config["costs"]``, and a missing tuned run is an error, not a reason to fall back.

Both paths share one ledger, ``artifacts/final_test/test_scoring_ledger.json``, created exclusively
when scoring starts, so the test period can be scored once in total. Every provenance and input
check runs before the ledger is created; a failure after that point still uses up the attempt.

Steps (``docs/reproduce.md``): ``freeze-tuned`` writes ``artifacts/frozen_tuned_evaluation.json``
after checking that the run, its artifacts, the raw snapshot, prepared data, config, dependency lock,
source and runtime all match. ``score-tuned-test --frozen ... --confirm-final`` re-checks everything
against the freeze, then writes ``artifacts/final_test/tuned_test_metrics.json``: missed warnings,
false alarms and modeled daily P&L for every policy and scenario (medium first), ranking metrics, and
a paired circular block-bootstrap 95% interval for the model-minus-VIX daily P&L gap (the validation
method, :func:`pnl_uncertainty.percentile_interval`, on the matched test dates).
"""

import json
import math
from datetime import UTC, datetime
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.metrics import average_precision_score, confusion_matrix, roc_auc_score

from team8_volatility.commands import load_modeling
from team8_volatility.config import config_hash
from team8_volatility.data.cache import sha256
from team8_volatility.evaluation import score_frozen_once
from team8_volatility.features import FEATURES
from team8_volatility.pnl import break_even_probability, daily_profit_cells, expected_daily_profit
from team8_volatility.pnl_uncertainty import (
    BLOCK_LENGTHS,
    CONFIDENCE,
    METHOD,
    REPLICATES,
    percentile_interval,
)
from team8_volatility.provenance import runtime_fingerprint, source_fingerprint

RUN = "reports/metrics/models_run.json"
FROZEN = "artifacts/frozen_tuned_evaluation.json"
LEDGER_DIR = "artifacts/final_test"
LEDGER = f"{LEDGER_DIR}/test_scoring_ledger.json"
RESULTS = "tuned_test_metrics.json"
KIND = "tuned_run_pnl"
BENCHMARK = "vix_rule"
PROVENANCE = ("raw_manifest", "raw_manifest_sha256", "data_summary_sha256", "feature_provenance_sha256",
              "dataset_sha256", "audit_sha256", "config_sha256", "dependencies_sha256", "source_sha256",
              "runtime", "models_run_sha256")
RUN_KEYS = ("dataset_sha256", "audit_sha256", "config_sha256", "dependencies_sha256", "source_sha256", "runtime")


def _read_json(path: Path, missing: str) -> dict:
    if not path.is_file():
        raise ValueError(missing)
    return json.loads(path.read_text(encoding="utf-8"))


def current_provenance(root: Path, config: dict) -> dict:
    """Hashes of everything the frozen evaluation depends on, read from the working tree now."""
    summary_path = root / "reports/metrics/data_summary.json"
    summary = _read_json(summary_path, "Missing data_summary.json; run make all")
    pointer = _read_json(root / "data/raw/latest.json", "Missing data/raw/latest.json")
    manifest = root / summary["manifest"]
    if (root / "data/raw" / pointer["manifest"]).resolve() != manifest.resolve():
        raise ValueError("data/raw/latest.json and data_summary.json name different raw snapshots; rerun make all")
    if not manifest.is_file() or sha256(manifest) != summary["manifest_sha256"]:
        raise ValueError("Raw snapshot manifest is missing or changed; rerun make all")
    if not (root / RUN).is_file():
        raise ValueError(f"Missing {RUN}; run make models (the legacy baseline run is not used here)")
    return {
        "raw_manifest": summary["manifest"], "raw_manifest_sha256": sha256(manifest),
        "data_summary_sha256": sha256(summary_path),
        "feature_provenance_sha256": sha256(root / "data/prepared/feature_provenance.json"),
        "dataset_sha256": sha256(root / "data/prepared/modeling.parquet"),
        "audit_sha256": sha256(root / "data/prepared/audit.parquet"),
        "config_sha256": config_hash(config), "dependencies_sha256": sha256(root / "requirements.txt"),
        "source_sha256": source_fingerprint(), "runtime": runtime_fingerprint(),
        "models_run_sha256": sha256(root / RUN),
    }


def load_tuned_run(root: Path, config: dict, provenance: dict) -> dict:
    """The tuned run record, checked against the current files. Never falls back to the baseline run."""
    run = _read_json(root / RUN, f"Missing {RUN}; run make models (the legacy baseline run is not used here)")
    if run.get("evaluation_split") != "validation" or run.get("test_scored") is not False:
        raise ValueError("The tuned run must be a validation-only run that has not scored the test")
    for key in RUN_KEYS:
        if key not in run:
            raise ValueError(f"The tuned run has no {key}; rerun make models")
        if run[key] != provenance[key]:
            raise ValueError(f"Stale tuned run: {key} differs from the current files; rerun make all")
    for relative, checksum in run["artifacts"].items():
        path = root / relative
        if not path.is_file() or sha256(path) != checksum:
            raise ValueError(f"Tuned run output changed: {relative}; rerun make models")
    record = run["models"][run["best_model"]]
    if sha256(root / record["model_path"]) != record["sha256"]:
        raise ValueError(f"Model checksum changed: {record['model_path']}; rerun make models")
    for label, table in ((run["best_model"], record["thresholds"]), (BENCHMARK, run["vix_thresholds"])):
        missing = [name for name in config["pnl"]["scenarios"] if name not in table]
        if missing:
            raise ValueError(f"The tuned run has no {label} threshold for {', '.join(missing)}; rerun make models")
    return run


def scenario_order(config: dict) -> list[str]:
    selection = config["pnl"]["selection_scenario"]
    return [selection, *(name for name in config["pnl"]["scenarios"] if name != selection)]


def freeze_tuned_run(root: Path, config: dict) -> dict:
    """Write artifacts/frozen_tuned_evaluation.json (exclusive create). Does not read test labels."""
    if (root / LEDGER).exists():
        raise ValueError(f"{LEDGER} exists: the test period has already been scored or attempted")
    load_modeling(root, config)  # prepared data, features and their provenance
    provenance = current_provenance(root, config)
    run = load_tuned_run(root, config, provenance)
    best = run["best_model"]
    record = run["models"][best]
    frozen = {
        "kind": KIND, "frozen_at": datetime.now(UTC).isoformat(timespec="seconds"), **provenance,
        "best_model": best, "selection_scenario": config["pnl"]["selection_scenario"],
        "scenarios": scenario_order(config), "pnl_scenarios": config["pnl"]["scenarios"],
        "models": {best: {"model_path": record["model_path"], "sha256": record["sha256"],
                          "thresholds": {s: float(record["thresholds"][s]["threshold"]) for s in scenario_order(config)}}},
        "vix_thresholds": {s: float(run["vix_thresholds"][s]["threshold"]) for s in scenario_order(config)},
        "bootstrap": {"benchmark": BENCHMARK, "block_lengths": list(BLOCK_LENGTHS), "replicates": REPLICATES,
                      "seed": int(config["project"]["seed"]), "confidence_level": CONFIDENCE, "method": METHOD},
    }
    path = root / FROZEN
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("x", encoding="utf-8") as file:
        json.dump(frozen, file, indent=2, allow_nan=False)
    return frozen


def _test_rows(root: Path, config: dict, frozen: dict):
    """Eligible test rows (complete labels) and checks that must pass before the ledger exists."""
    modeling, audit = load_modeling(root, config)
    rows = audit.index[audit["Split"] == "test"]
    if len(rows) == 0:
        raise ValueError("No labeled test rows")
    if rows.min() < pd.Timestamp(config["splits"]["test_start"]):
        raise ValueError("Test rows start before test_start")
    X = modeling.loc[rows, list(FEATURES)]
    y = modeling.loc[rows, "High_Vol_Event"]
    if y.isna().any() or not y.isin([0, 1]).all():
        raise ValueError("Test labels must be 0/1 with no missing values")
    if np.isinf(X.to_numpy(dtype=float)).any():
        raise ValueError("Test predictors contain infinite values")
    if not np.isfinite(X["VIX_Level"].to_numpy(dtype=float)).all():
        raise ValueError("VIX_Level is missing on a test row; the VIX rule cannot be applied")
    if max(frozen["bootstrap"]["block_lengths"]) > len(rows):
        raise ValueError("A bootstrap block is longer than the test series")
    return X, y.to_numpy(dtype=int)


def _policy_result(y, action, params: dict) -> tuple[dict, np.ndarray]:
    tn, fp, fn, tp = (int(v) for v in confusion_matrix(y, action, labels=[0, 1]).ravel())
    cells = daily_profit_cells(params)
    daily = np.where(y == 1, np.where(action == 1, cells["TP"], cells["FN"]),
                     np.where(action == 1, cells["FP"], cells["TN"]))
    expected = expected_daily_profit(y, action, params)
    if not math.isclose(float(daily.mean()), expected, rel_tol=1e-12, abs_tol=1e-9):
        raise ValueError("Daily test P&L does not average to expected_daily_profit")
    return {"missed_warnings": fn, "false_alarms": fp, "warnings_caught": tp, "calm_days_kept_normal": tn,
            "defensive_days": int(action.sum()), "defensive_rate": float(action.mean()),
            "expected_daily_profit_usd": expected}, daily


def _ranking(y, scores) -> dict:
    if len(np.unique(y)) < 2:
        return {"roc_auc": None, "average_precision": None, "note": "only one observed class"}
    return {"roc_auc": float(roc_auc_score(y, scores)), "average_precision": float(average_precision_score(y, scores))}


def score_tuned_test(root: Path, config: dict, frozen_path: Path, confirm_final: bool = False) -> dict:
    """Score the frozen tuned run on the test period once; refuses unless every check passes first."""
    if confirm_final is not True:
        raise ValueError("Final test scoring needs the explicit --confirm-final flag")
    frozen = _read_json(Path(frozen_path), f"Missing frozen evaluation {frozen_path}; run freeze-tuned first")
    if frozen.get("kind") != KIND:
        raise ValueError("Not a tuned-run freeze; the legacy baseline freeze is scored only by score-test")
    if (root / LEDGER).exists():
        raise ValueError(f"{LEDGER} exists: the test period has already been scored or attempted")
    provenance = current_provenance(root, config)
    for key in PROVENANCE:
        if provenance[key] != frozen.get(key):
            raise ValueError(f"Frozen {key} mismatch; scoring was not started")
    if config["pnl"]["scenarios"] != frozen["pnl_scenarios"] or scenario_order(config) != frozen["scenarios"]:
        raise ValueError("P&L scenarios differ from the freeze; scoring was not started")
    run = load_tuned_run(root, config, provenance)
    best = frozen["best_model"]
    record = run["models"][best]
    if run["best_model"] != best or record["sha256"] != frozen["models"][best]["sha256"]:
        raise ValueError("The tuned run's selected model differs from the freeze")
    for scenario in frozen["scenarios"]:
        if (float(record["thresholds"][scenario]["threshold"]) != frozen["models"][best]["thresholds"][scenario]
                or float(run["vix_thresholds"][scenario]["threshold"]) != frozen["vix_thresholds"][scenario]):
            raise ValueError(f"{scenario} thresholds differ from the freeze; scoring was not started")
    X, y = _test_rows(root, config, frozen)
    # Safe to unpickle: the project's own artifact, matched to the run record and the freeze by sha256.
    pipeline = joblib.load(root / record["model_path"])
    boot = frozen["bootstrap"]

    def scorer() -> dict:
        probability = pipeline.predict_proba(X)[:, 1]
        if not np.isfinite(probability).all():
            raise ValueError("The model produced nonfinite test probabilities")
        vix = X["VIX_Level"].to_numpy(dtype=float)
        scenarios, intervals = {}, []
        for scenario in frozen["scenarios"]:
            params = frozen["pnl_scenarios"][scenario]
            actions = {best: (probability >= frozen["models"][best]["thresholds"][scenario]).astype(int),
                       BENCHMARK: (vix >= frozen["vix_thresholds"][scenario]).astype(int),
                       "always_normal": np.zeros(len(y), dtype=int), "always_defensive": np.ones(len(y), dtype=int)}
            thresholds = {best: frozen["models"][best]["thresholds"][scenario],
                          BENCHMARK: frozen["vix_thresholds"][scenario]}
            policies, daily = {}, {}
            for policy, action in actions.items():
                policies[policy], daily[policy] = _policy_result(y, action, params)
                policies[policy]["threshold"] = thresholds.get(policy)
            scenarios[scenario] = {"break_even_probability": break_even_probability(params), "policies": policies}
            difference = daily[best] - daily[BENCHMARK]
            for block_length in boot["block_lengths"]:
                lower, upper, means = percentile_interval(difference, int(block_length), int(boot["replicates"]),
                                                          int(boot["seed"]))
                intervals.append({
                    "scenario": scenario, "model": best, "benchmark": BENCHMARK,
                    "point_estimate_usd_per_day": float(difference.mean()), "ci_lower_usd_per_day": lower,
                    "ci_upper_usd_per_day": upper, "confidence_level": boot["confidence_level"],
                    "interval_includes_zero": bool(lower <= 0 <= upper), "bootstrap_mean_usd_per_day": float(means.mean()),
                    "block_length": int(block_length), "seed": int(boot["seed"]), "replicates": int(boot["replicates"]),
                    "method": boot["method"]})
        return {
            "evaluation_split": "test", "kind": KIND, "test_start": str(X.index.min().date()),
            "test_end": str(X.index.max().date()), "sessions": len(y), "high_vol_sessions": int(y.sum()),
            "positive_rate": float(y.mean()), "best_model": best, "selection_scenario": frozen["selection_scenario"],
            "pnl_status": config["pnl"]["status"], "pnl_units": config["pnl"]["units"],
            "ranking": {best: _ranking(y, probability), BENCHMARK: _ranking(y, vix)},
            "scenarios": scenarios, "pnl_gap_bootstrap": intervals,
            "frozen_sha256": sha256(Path(frozen_path)),
            "notes": ["Thresholds, models and P&L inputs were fixed by the freeze before scoring.",
                      "Modeled P&L under team assumptions, not observed desk P&L.",
                      "The interval does not account for model selection or for uncertainty in the P&L inputs."],
        }

    return score_frozen_once(root / LEDGER_DIR, frozen, scorer, results_name=RESULTS)
