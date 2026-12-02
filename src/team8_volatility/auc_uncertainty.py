"""Uncertainty of a validation ROC AUC gap between two scorers: the paired circular block bootstrap.

The input is ``dashboard/results/validation_predictions.csv`` as written by ``export_dashboard``:
one row per validation session with its label, the VIX level and each classifier's probability.
The VIX rule's ranking score is the VIX level, as in ``model_comparison.csv``. Nothing is refit;
only sessions are resampled. Rows outside the validation window are rejected, so the 2020-present
test period is never read.

Each replicate resamples sessions with ``pnl_uncertainty.block_starts`` (same seed, block lengths
and replicates as the P&L intervals, so the same sessions) and scores both rankers on that one
resample, which keeps the comparison paired. A resampled session drawn k times counts k times.
The AUC counts tied scores as half a correct ordering, as ``sklearn.metrics.roc_auc_score`` does;
the VIX level has many ties. The interval is the 2.5th and 97.5th percentiles of the resampled
differences (percentile method, linear interpolation).
"""

import numpy as np
import pandas as pd

from team8_volatility.pnl_uncertainty import (
    _CHUNK,
    BLOCK_LENGTHS,
    CONFIDENCE,
    REPLICATES,
    block_indices,
    block_starts,
)

SCORES = {"logistic": "prob_logistic", "decision_tree": "prob_decision_tree",
          "random_forest": "prob_random_forest", "mlp": "prob_mlp", "vix_rule": "VIX_Level"}
BENCHMARKS = ("random_forest", "vix_rule")  # the better-ranking model, and today's rule
METHOD = "paired circular block bootstrap, percentile interval, ties count half"
COLUMNS = (
    "validation_start", "validation_end", "sessions", "high_vol_sessions", "model", "benchmark",
    "model_auc", "benchmark_auc", "point_estimate_auc_difference", "ci_lower_auc_difference",
    "ci_upper_auc_difference", "confidence_level", "interval_includes_zero", "bootstrap_mean_auc_difference",
    "block_length", "seed", "replicates", "method",
)


def validation_scores(predictions: pd.DataFrame, config: dict, names) -> tuple[pd.DataFrame, np.ndarray]:
    """Date-sorted validation rows and their 0/1 labels, after checking dates, labels and the named scores.

    Fails on a missing column, duplicate dates, a date outside the validation window, labels other
    than 0/1, or a missing or nonfinite score.
    """
    columns = ["Date", "High_Vol_Event", *(SCORES[name] for name in names)]
    missing = set(columns) - set(predictions.columns)
    if missing:
        raise ValueError(f"validation predictions are missing columns: {', '.join(sorted(missing))}")
    rows = predictions.loc[:, columns].copy()
    rows["Date"] = pd.to_datetime(rows["Date"])
    if rows["Date"].duplicated().any():
        raise ValueError("validation predictions have duplicate dates")
    start, end = pd.Timestamp(config["splits"]["validation_start"]), pd.Timestamp(config["splits"]["test_start"])
    if rows["Date"].min() < start or rows["Date"].max() >= end:
        raise ValueError("Bootstrap uses validation rows only (validation_start <= Date < test_start)")
    if not rows["High_Vol_Event"].isin([0, 1]).all():
        raise ValueError("High_Vol_Event must be 0 or 1 on every validation row")
    for name in names:
        if not np.isfinite(pd.to_numeric(rows[SCORES[name]], errors="coerce").to_numpy(dtype=float)).all():
            raise ValueError(f"{name} has missing or nonfinite scores")
    rows = rows.sort_values("Date").reset_index(drop=True)
    return rows, rows["High_Vol_Event"].to_numpy(dtype=int)


def weighted_auc(scores, labels, weights) -> np.ndarray:
    """ROC AUC of one score vector under each row of session ``weights`` (replicates x sessions).

    A positive-negative pair counts as correct when the positive scores higher, half when tied.
    With all weights 1 this equals ``sklearn.metrics.roc_auc_score``.
    """
    s = np.asarray(scores, dtype=float)
    y = np.asarray(labels).astype(bool)
    w = np.atleast_2d(np.asarray(weights, dtype=float))
    order = np.argsort(s, kind="mergesort")
    group_starts = np.r_[0, np.flatnonzero(np.diff(s[order])) + 1]  # one group per distinct score
    w, y = w[:, order], y[order]
    positives = np.add.reduceat(w * y, group_starts, axis=1)
    negatives = np.add.reduceat(w * ~y, group_starts, axis=1)
    negatives_below = np.cumsum(negatives, axis=1) - negatives  # strictly lower scores
    pairs = positives.sum(axis=1) * negatives.sum(axis=1)
    if (pairs == 0).any():
        raise ValueError("A resample has only one class, so its AUC is undefined")
    return (positives * (negatives_below + 0.5 * negatives)).sum(axis=1) / pairs


def auc_differences(model_scores, benchmark_scores, labels, block_length: int, replicates: int,
                    seed: int) -> np.ndarray:
    """AUC(model) - AUC(benchmark) on each circular block resample, both scored on the same sessions."""
    n = len(labels)
    starts = block_starts(n, block_length, replicates, seed)
    differences = np.empty(replicates)
    for first in range(0, replicates, _CHUNK):
        batch = block_indices(starts[first:first + _CHUNK], block_length, n)
        offsets = n * np.arange(len(batch))[:, None]
        counts = np.bincount((batch + offsets).ravel(), minlength=len(batch) * n).reshape(len(batch), n)
        differences[first:first + len(batch)] = (weighted_auc(model_scores, labels, counts)
                                                 - weighted_auc(benchmark_scores, labels, counts))
    return differences


def auc_bootstrap_table(predictions: pd.DataFrame, config: dict, model: str, benchmarks=BENCHMARKS,
                        block_lengths=BLOCK_LENGTHS, replicates: int = REPLICATES,
                        seed: int | None = None) -> pd.DataFrame:
    """One row per benchmark (skipping ``model`` itself) and block length: the validation AUC gap and its interval."""
    seed = int(config["project"]["seed"] if seed is None else seed)
    benchmarks = [name for name in benchmarks if name != model]
    rows, labels = validation_scores(predictions, config, [model, *benchmarks])
    model_scores = rows[SCORES[model]].to_numpy(dtype=float)
    model_auc = float(weighted_auc(model_scores, labels, np.ones(len(labels)))[0])
    tail = (1 - CONFIDENCE) / 2 * 100
    records = []
    for benchmark in benchmarks:
        benchmark_scores = rows[SCORES[benchmark]].to_numpy(dtype=float)
        benchmark_auc = float(weighted_auc(benchmark_scores, labels, np.ones(len(labels)))[0])
        for block_length in block_lengths:
            differences = auc_differences(model_scores, benchmark_scores, labels, int(block_length),
                                          int(replicates), seed)
            lower, upper = np.percentile(differences, [tail, 100 - tail], method="linear")
            records.append({
                "validation_start": rows["Date"].iloc[0].strftime("%Y-%m-%d"),
                "validation_end": rows["Date"].iloc[-1].strftime("%Y-%m-%d"),
                "sessions": len(rows), "high_vol_sessions": int(labels.sum()), "model": model,
                "benchmark": benchmark, "model_auc": model_auc, "benchmark_auc": benchmark_auc,
                "point_estimate_auc_difference": model_auc - benchmark_auc,
                "ci_lower_auc_difference": float(lower), "ci_upper_auc_difference": float(upper),
                "confidence_level": CONFIDENCE, "interval_includes_zero": bool(lower <= 0 <= upper),
                "bootstrap_mean_auc_difference": float(differences.mean()), "block_length": int(block_length),
                "seed": seed, "replicates": int(replicates), "method": METHOD,
            })
    return pd.DataFrame(records, columns=list(COLUMNS))
