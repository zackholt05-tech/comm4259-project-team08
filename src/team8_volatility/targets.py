"""Forward outcomes are isolated from causal predictors."""

import numpy as np
import pandas as pd


def forward_outcomes(
    close: pd.Series,
    horizon: int = 20,
    annualization: int = 252,
    ddof: int = 1,
    stress_fraction: float = 0.95,
) -> pd.DataFrame:
    if horizon <= ddof:
        raise ValueError("Target horizon must exceed ddof")
    returns = np.log(close / close.shift(1))
    future_returns = pd.concat([returns.shift(-i) for i in range(1, horizon + 1)], axis=1)
    future_close = pd.concat([close.shift(-i) for i in range(1, horizon + 1)], axis=1)
    complete = future_returns.notna().all(axis=1) & future_close.notna().all(axis=1)
    out = pd.DataFrame(index=close.index)
    out["Forward_Vol"] = (future_returns.std(axis=1, ddof=ddof) * np.sqrt(annualization)).where(complete)
    out["Stress_Event"] = (future_close.min(axis=1) <= stress_fraction * close).astype("Int8").where(complete)
    dates = pd.Series(close.index, index=close.index)
    out["Label_Start"] = dates.shift(-1)
    out["Label_End"] = dates.shift(-horizon)
    return out


def fit_target_threshold(
    outcomes: pd.DataFrame, train_index: pd.Index, quantile: float = 0.75
) -> float:
    values = outcomes.loc[train_index, "Forward_Vol"].dropna()
    if values.empty or not np.isfinite(values).all():
        raise ValueError("Training forward volatility must be nonempty and finite")
    return float(values.quantile(quantile, interpolation="linear"))


def label_events(forward_vol: pd.Series, threshold: float) -> pd.Series:
    if not np.isfinite(threshold):
        raise ValueError("Target threshold must be finite")
    return (forward_vol > threshold).astype("Int8").where(forward_vol.notna())
