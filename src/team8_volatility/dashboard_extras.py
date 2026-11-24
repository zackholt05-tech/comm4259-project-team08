"""Tables for the dashboard extras: regime personas, today's signal and daily validation P&L.

Every value is computed from pipeline outputs (the run record, fitted model artifacts,
prepared features and validation predictions). The persona text is the team's own
writing, read from docs/regime_personas.csv. Nothing here reads test-period labels.
"""

import math
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

from team8_volatility.data.cache import sha256
from team8_volatility.features import FEATURES
from team8_volatility.pnl import daily_profit_cells, expected_daily_profit

PERSONA_COLUMNS = ("Regime_Cluster", "Persona", "Description")
CLASSIFIERS = ("logistic", "decision_tree", "random_forest", "mlp")
POLICIES = (*CLASSIFIERS, "vix_rule", "always_normal", "always_defensive")
SIGNAL_COLUMNS = ("Date", "policy", "scenario", "score", "threshold", "defensive")
PNL_COLUMNS = ("Date", "scenario", "policy", "High_Vol_Event", "defensive", "pnl")


def defensive_action(scores, threshold: float) -> np.ndarray:
    """Quote defensively when score >= threshold (the operator used by policy_row and select_threshold)."""
    return (np.asarray(scores, dtype=float) >= float(threshold)).astype(int)


def regime_personas(path: Path, profiles: pd.DataFrame) -> pd.DataFrame:
    """Read the team's persona table and check it names exactly the regimes in ``profiles``."""
    table = pd.read_csv(path, keep_default_na=False)
    if sorted(table.columns) != sorted(PERSONA_COLUMNS):
        raise ValueError(f"{Path(path).name} must have exactly the columns {', '.join(PERSONA_COLUMNS)}")
    cluster = pd.to_numeric(table["Regime_Cluster"], errors="coerce")
    if cluster.isna().any() or (cluster % 1 != 0).any():
        raise ValueError("Regime_Cluster must hold whole numbers")
    table = table.loc[:, list(PERSONA_COLUMNS)].assign(Regime_Cluster=cluster.astype(int))
    if table["Regime_Cluster"].duplicated().any():
        raise ValueError("Each regime needs exactly one persona row")
    if (table[["Persona", "Description"]].astype(str).apply(lambda col: col.str.strip()) == "").any().any():
        raise ValueError("Persona and Description must not be empty")
    expected = set(pd.Series(profiles["Regime_Cluster"]).astype(int))
    found = set(table["Regime_Cluster"])
    if found != expected:
        raise ValueError(f"Persona regimes {sorted(found)} do not match profile regimes {sorted(expected)}")
    return table.sort_values("Regime_Cluster").reset_index(drop=True)


def _threshold(table: dict, scenario: str, label: str) -> float:
    """Look up one scenario's OOF-selected threshold, with a clear error if it is missing."""
    if scenario not in table:
        raise ValueError(f"The run record has no {scenario!r} threshold for {label}; rerun make models")
    return float(table[scenario]["threshold"])


def latest_signal(root: Path, config: dict, run: dict) -> pd.DataFrame:
    """Score the latest unlabeled sessions with the best model and the VIX rule.

    These sessions fall inside the frozen 2020-present test window but have no labels.
    This function only scores features from data/prepared/latest_features.parquet; it
    never reads labels, forward outcomes or the modeling target (it does not open
    modeling.parquet or audit.parquet), so it is not a test-period evaluation.
    The model file's sha256 is checked against the run record before it is unpickled.
    """
    best = run["best_model"]
    record = run["models"][best]
    model_path = root / record["model_path"]
    if not model_path.is_file():
        raise ValueError(f"Missing model artifact {record['model_path']}; rerun make models")
    if sha256(model_path) != record["sha256"]:
        raise ValueError(f"Checksum mismatch for {record['model_path']}; rerun make models")
    features_path = root / "data/prepared/latest_features.parquet"
    if not features_path.is_file():
        raise ValueError("Missing latest_features.parquet; rerun make features")
    features = pd.read_parquet(features_path)
    missing = [name for name in FEATURES if name not in features.columns]
    if missing:
        raise ValueError(f"latest_features.parquet is missing: {', '.join(missing)}")
    if features.empty:
        raise ValueError("latest_features.parquet has no rows to score")
    if not isinstance(features.index, pd.DatetimeIndex):
        raise ValueError("latest_features.parquet must have a Date index")
    X = features.loc[:, list(FEATURES)]  # position matters: the pipeline selects columns by index
    vix = X["VIX_Level"].to_numpy(dtype=float)
    if not np.isfinite(vix).all():
        raise ValueError("VIX_Level is missing on a latest session; the VIX rule cannot be applied")
    # Safe to unpickle: the project's own artifact, already matched to the run record's sha256.
    probability = joblib.load(model_path).predict_proba(X)[:, 1]
    dates = X.index.strftime("%Y-%m-%d")
    frames = []
    for scenario in config["pnl"]["scenarios"]:
        for policy, score, threshold in (
            (best, probability, _threshold(record["thresholds"], scenario, best)),
            ("vix_rule", vix, _threshold(run["vix_thresholds"], scenario, "vix_rule")),
        ):
            frames.append(pd.DataFrame({
                "Date": dates, "policy": policy, "scenario": scenario, "score": score,
                "threshold": threshold, "defensive": defensive_action(score, threshold),
            }))
    signal = pd.concat(frames, ignore_index=True)
    return signal.sort_values(["Date", "scenario", "policy"], kind="stable").reset_index(drop=True)


def _policy_actions(predictions: pd.DataFrame, run: dict, scenario: str, policy: str) -> np.ndarray:
    """Daily 0/1 actions of one policy under one scenario's training-OOF threshold."""
    if policy == "always_normal":
        return np.zeros(len(predictions), dtype=int)
    if policy == "always_defensive":
        return np.ones(len(predictions), dtype=int)
    if policy == "vix_rule":
        return defensive_action(predictions["VIX_Level"], _threshold(run["vix_thresholds"], scenario, policy))
    threshold = _threshold(run["models"][policy]["thresholds"], scenario, policy)
    return defensive_action(predictions[f"prob_{policy}"], threshold)


def daily_pnl(predictions: pd.DataFrame, run: dict, config: dict) -> pd.DataFrame:
    """Per-day validation P&L of every policy under every scenario, for a cumulative P&L chart.

    Each day's value is the daily_profit_cells cell of its outcome (TP/FN on event days,
    FP/TN on calm days). The mean per (scenario, policy) equals expected_daily_profit.
    Rows must lie in the validation window; test-period predictions are rejected.
    """
    required = ["Date", "High_Vol_Event", "VIX_Level", *(f"prob_{name}" for name in CLASSIFIERS)]
    missing = [name for name in required if name not in predictions.columns]
    if missing:
        raise ValueError(f"Validation predictions are missing: {', '.join(missing)}")
    frame = predictions.assign(Date=pd.to_datetime(predictions["Date"])).sort_values("Date")
    if frame.empty or frame["Date"].duplicated().any():
        raise ValueError("Validation predictions must be nonempty with one row per date")
    start, end = pd.Timestamp(config["splits"]["validation_start"]), pd.Timestamp(config["splits"]["test_start"])
    if frame["Date"].min() < start or frame["Date"].max() >= end:
        raise ValueError("Daily P&L uses validation rows only (validation_start <= Date < test_start)")
    y = frame["High_Vol_Event"]
    if y.isna().any() or not y.isin([0, 1]).all():
        raise ValueError("High_Vol_Event must be 0/1 with no missing values")
    y = y.to_numpy(dtype=int)
    dates = frame["Date"].dt.strftime("%Y-%m-%d").to_numpy()
    frames = []
    for scenario, params in config["pnl"]["scenarios"].items():
        cells = daily_profit_cells(params)
        for policy in POLICIES:
            action = _policy_actions(frame, run, scenario, policy)
            pnl = np.where(y == 1, np.where(action == 1, cells["TP"], cells["FN"]),
                           np.where(action == 1, cells["FP"], cells["TN"]))
            if not math.isclose(pnl.mean(), expected_daily_profit(y, action, params), rel_tol=1e-12, abs_tol=1e-9):
                raise ValueError(f"Daily P&L does not average to expected_daily_profit for {policy}/{scenario}")
            frames.append(pd.DataFrame({"Date": dates, "scenario": scenario, "policy": policy,
                                        "High_Vol_Event": y, "defensive": action, "pnl": pnl}))
    return pd.concat(frames, ignore_index=True).loc[:, list(PNL_COLUMNS)]
