"""Validation metrics and an explicit once-only final test gate."""

import json
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path

import numpy as np
from sklearn.metrics import (
    auc,
    average_precision_score,
    confusion_matrix,
    f1_score,
    precision_recall_curve,
    precision_score,
    recall_score,
    roc_auc_score,
)

from team8_volatility.config import write_json
from team8_volatility.costs import mean_cost


def classification_metrics(y_true, probabilities, threshold: float, costs: dict) -> dict:
    y, probability = np.asarray(y_true, dtype=int), np.asarray(probabilities, dtype=float)
    if y.size == 0 or y.shape != probability.shape or not np.isfinite(probability).all():
        raise ValueError("Metrics require aligned, nonempty and finite inputs")
    predicted = (probability >= threshold).astype(int)
    undefined = []
    if predicted.sum() == 0:
        undefined.append("precision: no predicted positives; zero_division=0 used")
    if y.sum() == 0:
        undefined.append("recall: no positive labels; zero_division=0 used")
    two_classes = len(np.unique(y)) == 2
    if two_classes:
        precision, recall, _ = precision_recall_curve(y, probability)
        roc, pr, ap = float(roc_auc_score(y, probability)), float(auc(recall, precision)), float(average_precision_score(y, probability))
    else:
        roc, pr, ap = None, None, None
        undefined.append("ROC AUC, PR AUC and average precision: only one observed class")
    return {
        "rows": len(y), "positive_rate": float(y.mean()), "threshold": float(threshold),
        "recall": float(recall_score(y, predicted, zero_division=0)),
        "precision": float(precision_score(y, predicted, zero_division=0)),
        "f1": float(f1_score(y, predicted, zero_division=0)),
        "roc_auc": roc, "pr_auc": pr, "average_precision": ap,
        "confusion_matrix": confusion_matrix(y, predicted, labels=[0, 1]).tolist(),
        "mean_cost": mean_cost(y, predicted, costs), "defensive_rate": float(predicted.mean()),
        "undefined_metrics": undefined,
    }


def score_frozen_once(directory: Path, frozen: dict, scorer: Callable[[], dict],
                      results_name: str = "test_metrics.json") -> dict:
    """Create the single ledger exclusively, run ``scorer`` and write its result to ``results_name``.

    Every final-test path (legacy baseline and tuned run) uses the same ledger in ``directory``,
    so the test period can be scored only once in total.
    """
    required = {"dataset_sha256", "config_sha256", "dependencies_sha256", "models"}
    if not required.issubset(frozen) or not frozen.get("models"):
        raise ValueError("A complete frozen manifest is required before final test scoring")
    directory.mkdir(parents=True, exist_ok=True)
    ledger = directory / "test_scoring_ledger.json"
    # Exclusive creation protects concurrent runs. Failed attempts remain locked for review.
    with ledger.open("x", encoding="utf-8") as file:
        json.dump({"status": "started", "started_at": datetime.now(UTC).isoformat(), "frozen": frozen}, file, indent=2)
    result = scorer()
    write_json(directory / results_name, result)
    write_json(ledger, {"status": "complete", "completed_at": datetime.now(UTC).isoformat(), "frozen": frozen})
    return result
