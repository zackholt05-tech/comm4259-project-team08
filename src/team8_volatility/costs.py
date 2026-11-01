"""Daily decision costs in explicitly hypothetical normalized units."""

import numpy as np


def mean_cost(y_true, defensive, costs: dict) -> float:
    y, action = np.asarray(y_true), np.asarray(defensive)
    if y.size == 0 or y.shape != action.shape:
        raise ValueError("Cost inputs must be nonempty and have matching shapes")
    if not np.isin(y, [0, 1]).all() or not np.isin(action, [0, 1]).all():
        raise ValueError("Outcomes and actions must be binary")
    return float(np.where(y == 1, np.where(action == 1, costs["TP"], costs["FN"]),
                          np.where(action == 1, costs["FP"], costs["TN"])).mean())


def select_threshold(y_true, scores, costs: dict) -> tuple[float, float]:
    """Search observed scores and constant policies; highest threshold wins ties."""
    y, scores = np.asarray(y_true), np.asarray(scores, dtype=float)
    if scores.size == 0 or scores.shape != y.shape or not np.isfinite(scores).all():
        raise ValueError("Threshold inputs must be aligned, nonempty, finite scores")
    candidates = np.r_[np.nextafter(scores.min(), -np.inf), np.unique(scores),
                       np.nextafter(scores.max(), np.inf)]
    best_threshold, best_cost = None, np.inf
    for threshold in candidates:
        cost = mean_cost(y, (scores >= threshold).astype(int), costs)
        if cost <= best_cost:
            best_threshold, best_cost = float(threshold), cost
    return best_threshold, best_cost
