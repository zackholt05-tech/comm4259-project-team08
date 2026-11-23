"""Shared loaders and policy arithmetic for the Team 8 dashboard.

The app only reads files written by ``make export-dashboard`` (dashboard/results/) and
the committed prepared data. No number is typed into the app by hand.
"""

import json
from pathlib import Path

import numpy as np
import pandas as pd
import streamlit as st

APP_DIR = Path(__file__).resolve().parents[1]
RESULTS = APP_DIR / "results"
PREPARED = APP_DIR.parent / "data" / "prepared" / "modeling.csv"
MODEL_LABELS = {"logistic": "Logistic regression", "decision_tree": "Decision tree",
                "random_forest": "Random forest", "mlp": "MLP (gated)", "vix_rule": "VIX rule (today's practice)",
                "always_normal": "Always normal quoting", "always_defensive": "Always defensive quoting"}
CLASSIFIERS = ("logistic", "decision_tree", "random_forest", "mlp")


@st.cache_data
def load_json(name: str) -> dict:
    return json.loads((RESULTS / name).read_text(encoding="utf-8"))


@st.cache_data
def load_csv(name: str) -> pd.DataFrame:
    return pd.read_csv(RESULTS / name)


@st.cache_data
def load_prepared_preview(rows: int = 10) -> pd.DataFrame | None:
    if not PREPARED.is_file():
        return None
    return pd.read_csv(PREPARED, nrows=rows)


def results_available() -> bool:
    return (RESULTS / "manifest.json").is_file()


def scenario_cells(scenario: str) -> dict:
    """Daily profit of each outcome (TP/FP/FN/TN) for one P&L scenario, from pnl_scenarios.csv."""
    row = load_csv("pnl_scenarios.csv").set_index("scenario").loc[scenario]
    return {cell: float(row[f"profit_{cell}"]) for cell in ("TP", "FP", "FN", "TN")}


def policy_outcome(y_true, scores, threshold: float, cells: dict) -> dict:
    """Confusion counts and mean daily profit when defending on days with score >= threshold."""
    y = np.asarray(y_true, dtype=int)
    action = (np.asarray(scores, dtype=float) >= threshold).astype(int)
    tp = int(((y == 1) & (action == 1)).sum())
    fp = int(((y == 0) & (action == 1)).sum())
    fn = int(((y == 1) & (action == 0)).sum())
    tn = int(((y == 0) & (action == 0)).sum())
    profit = (tp * cells["TP"] + fp * cells["FP"] + fn * cells["FN"] + tn * cells["TN"]) / len(y)
    return {"tp": tp, "fp": fp, "fn": fn, "tn": tn, "expected_daily_profit": profit,
            "defensive_rate": float(action.mean()),
            "precision": tp / (tp + fp) if tp + fp else 0.0, "recall": tp / (tp + fn) if tp + fn else 0.0}


def money(value: float) -> str:
    return f"-${abs(value):,.0f}" if value < 0 else f"${value:,.0f}"


def confusion_frame(outcome: dict) -> pd.DataFrame:
    """2x2 table in the course's layout: rows = actual, columns = predicted."""
    return pd.DataFrame(
        [[outcome["tn"], outcome["fp"]], [outcome["fn"], outcome["tp"]]],
        index=["Actual: calm (0)", "Actual: high volatility (1)"],
        columns=["Predicted: normal quoting (0)", "Predicted: defensive (1)"],
    )
