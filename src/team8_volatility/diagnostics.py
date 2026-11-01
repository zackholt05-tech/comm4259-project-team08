"""Read-only probability and decision diagnostics; no estimator fitting."""

import numpy as np
import pandas as pd
from sklearn.metrics import average_precision_score, log_loss, roc_auc_score

from team8_volatility.costs import select_threshold


def checked_predictions(y_true, probabilities) -> tuple[np.ndarray, np.ndarray]:
    y, p = np.asarray(y_true), np.asarray(probabilities, dtype=float)
    if (y.ndim != 1 or p.ndim != 1 or y.size == 0 or y.shape != p.shape
            or not np.isin(y, [0, 1]).all() or not np.isfinite(p).all()
            or ((p < 0) | (p > 1)).any()):
        raise ValueError("Invalid predictions: require aligned binary labels and finite probabilities in [0, 1]")
    return y.astype(int), p


def probability_summary(y_true, probabilities, reference) -> dict:
    """Brier/log loss assess discrimination and uncertainty as well as calibration."""
    y, p = checked_predictions(y_true, probabilities)
    ref = np.broadcast_to(np.asarray(reference, dtype=float), p.shape)
    checked_predictions(y, ref)
    two_classes = len(np.unique(y)) == 2
    return {
        "rows": len(y), "event_rate": float(y.mean()), "probability_mean": float(p.mean()),
        **{f"p_{name}": float(np.quantile(p, q)) for name, q in (
            ("min", 0), ("01", .01), ("05", .05), ("10", .1), ("25", .25),
            ("50", .5), ("75", .75), ("90", .9), ("95", .95), ("99", .99), ("max", 1),
        )},
        "roc_auc": float(roc_auc_score(y, p)) if two_classes else None,
        "average_precision": float(average_precision_score(y, p)) if two_classes else None,
        "brier": float(np.mean((p - y) ** 2)),
        "log_loss": float(log_loss(y, p, labels=[0, 1])),
        "reference_probability_mean": float(ref.mean()),
        "reference_brier": float(np.mean((ref - y) ** 2)),
        "reference_log_loss": float(log_loss(y, ref, labels=[0, 1])),
    }


def calibration_bins(y_true, probabilities) -> pd.DataFrame:
    """Ten fixed [left, right) bins; the final bin includes 1. Empty rates are NA."""
    y, p = checked_predictions(y_true, probabilities)
    edges = np.linspace(0, 1, 11)
    membership = np.minimum(np.searchsorted(edges, p, side="right") - 1, 9)
    rows = []
    for i in range(10):
        selected = membership == i
        rows.append({
            "bin": i, "left": edges[i], "right": edges[i + 1], "count": int(selected.sum()),
            "mean_probability": float(p[selected].mean()) if selected.any() else np.nan,
            "observed_rate": float(y[selected].mean()) if selected.any() else np.nan,
        })
    return pd.DataFrame(rows)


def threshold_curve(y_true, probabilities, costs: dict, thresholds=None) -> pd.DataFrame:
    """Exact >= decisions via sorted cumulative counts, including constant policies."""
    y, p = checked_predictions(y_true, probabilities)
    if thresholds is None:
        thresholds = np.r_[np.nextafter(p.min(), -np.inf), np.unique(p),
                           np.nextafter(p.max(), np.inf)]
    thresholds = np.unique(np.asarray(thresholds, dtype=float))
    if thresholds.ndim != 1 or not len(thresholds) or not np.isfinite(thresholds).all():
        raise ValueError("Threshold grid must be nonempty and finite")
    order = np.argsort(p)
    normal = np.searchsorted(p[order], thresholds, side="left")
    positives = np.r_[0, np.cumsum(y[order])]
    fn = positives[normal]
    tn = normal - fn
    tp = y.sum() - fn
    fp = len(y) - y.sum() - tn
    out = pd.DataFrame({"threshold": thresholds, "TN": tn, "FP": fp, "FN": fn, "TP": tp})
    for outcome in ("TP", "FP", "FN", "TN"):
        out[f"{outcome}_cost"] = out[outcome] * costs[outcome]
    out["total_cost"] = out[[f"{key}_cost" for key in ("TP", "FP", "FN", "TN")]].sum(axis=1)
    out["mean_cost"] = out.total_cost / len(y)
    out["defensive_rate"] = (out.TP + out.FP) / len(y)
    always_defensive = y.sum() * costs["TP"] + (len(y) - y.sum()) * costs["FP"]
    out["delta_total_vs_defensive"] = out.total_cost - always_defensive
    return out


def prefix_stability(oof: pd.DataFrame, label_end: pd.Series, costs: dict) -> pd.DataFrame:
    """Fit decision thresholds on completed earlier OOF folds; transfer forward only."""
    rows = []
    for fold in sorted(oof.fold.unique())[1:]:
        previous, current = oof.loc[oof.fold < fold], oof.loc[oof.fold == fold]
        ends = label_end.reindex(previous.index)
        if ends.isna().any() or ends.max() >= current.index.min():
            raise ValueError("Threshold calibration label window reaches the next fold")
        threshold, training_cost = select_threshold(previous.y_true, previous.probability, costs)
        decision = threshold_curve(current.y_true, current.probability, costs, [threshold]).iloc[0].to_dict()
        rows.append({
            "next_fold": int(fold), "calibration_rows": len(previous),
            "calibration_end": str(previous.index.max().date()),
            "latest_calibration_label_end": str(ends.max().date()),
            "evaluation_start": str(current.index.min().date()),
            "evaluation_end": str(current.index.max().date()),
            "evaluation_target_cutoff": float(current.target_cutoff.iloc[0]),
            "training_selection_cost": training_cost, **decision,
        })
    return pd.DataFrame(rows)


def cost_sensitivity(oof: pd.DataFrame, validation: pd.DataFrame) -> pd.DataFrame:
    """Predeclared hypothetical scenarios, always selected using training OOF labels."""
    rows = []
    for fn_cost in (2, 5, 10, 20):
        costs = {"TP": 1, "FP": 1, "FN": fn_cost, "TN": 0}
        threshold, training_cost = select_threshold(oof.y_true, oof.probability, costs)
        decision = threshold_curve(validation.y_true, validation.probability, costs, [threshold]).iloc[0]
        rows.append({
            "FN_cost": fn_cost, "threshold": threshold, "training_selection_cost": training_cost,
            "validation_cost": float(decision.mean_cost), "defensive_rate": float(decision.defensive_rate),
            "recall": float(decision.TP / (decision.TP + decision.FN)) if decision.TP + decision.FN else None,
            "precision": float(decision.TP / (decision.TP + decision.FP)) if decision.TP + decision.FP else None,
            "TN": int(decision.TN), "FP": int(decision.FP), "FN": int(decision.FN), "TP": int(decision.TP),
            "status": "hypothetical diagnostic; threshold selected on training OOF",
        })
    return pd.DataFrame(rows)
