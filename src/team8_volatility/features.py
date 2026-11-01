"""Causal predictors. Inputs have already been aligned and publication-lagged."""

import numpy as np
import pandas as pd

FEATURES = (
    "SPX_Ret_1d", "SPX_Ret_5d", "SPX_Ret_20d", "Realized_Vol_20d",
    "Dist_MA50", "Dist_MA200", "VIX_Level", "VIX_Chg_5d", "Treasury_10Y",
    "Yield_Spread", "Credit_Spread", "Fed_Funds", "Oil_Ret_5d", "USD_Ret_5d",
    "SPX_Volume_Chg",
)


def build_features(aligned: pd.DataFrame) -> pd.DataFrame:
    """Return the 15 predictors without imputing structural rolling warm-up."""
    close = aligned["SPX_Close"]
    returns = np.log(close / close.shift(1))
    out = pd.DataFrame(index=aligned.index)
    for lag in (1, 5, 20):
        out[f"SPX_Ret_{lag}d"] = np.log(close / close.shift(lag))
    out["Realized_Vol_20d"] = returns.rolling(20, min_periods=20).std(ddof=1) * np.sqrt(252)
    for window in (50, 200):
        out[f"Dist_MA{window}"] = 100 * (close / close.rolling(window).mean() - 1)
    out["VIX_Level"] = aligned["VIX"]
    out["VIX_Chg_5d"] = aligned["VIX"] - aligned["VIX"].shift(5)
    for name, source in {"Treasury_10Y": "DGS10", "Yield_Spread": "T10Y2Y",
                         "Credit_Spread": "BAA10Y", "Fed_Funds": "DFF"}.items():
        out[name] = aligned[source]
    oil = aligned["DCOILWTICO"]
    oil_base = oil.shift(5)
    denominator = (oil.abs() + oil_base.abs()).replace(0, np.nan)
    out["Oil_Ret_5d"] = 2 * (oil - oil_base) / denominator
    usd = aligned["USD"].where(aligned["USD"] > 0)
    out["USD_Ret_5d"] = np.log(usd / usd.shift(5))
    volume_mean = aligned["SPX_Volume"].rolling(20).mean().replace(0, np.nan)
    out["SPX_Volume_Chg"] = aligned["SPX_Volume"] / volume_mean - 1
    return out.loc[:, FEATURES].replace([np.inf, -np.inf], np.nan)
