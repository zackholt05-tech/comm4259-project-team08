"""Observation-date alignment, causal fill limits, then publication delays."""

import pandas as pd


def align_sources(
    sources: dict[str, pd.DataFrame], lags: dict[str, int], fill_limit: int = 5
) -> tuple[pd.DataFrame, dict]:
    calendar = sources["SPX"].index
    aligned = sources["SPX"][["Close", "Volume"]].rename(
        columns={"Close": "SPX_Close", "Volume": "SPX_Volume"}
    ).copy()
    report = {}
    for name, source in sources.items():
        if name == "SPX":
            continue
        values = source["Close" if "Close" in source else "Value"].reindex(calendar)
        missing_before = int(values.isna().sum())
        filled = values.ffill(limit=fill_limit) if "Value" in source and fill_limit else values
        delayed = filled.shift(int(lags.get(name, 0)))
        aligned[name] = delayed
        report[name] = {
            "missing_before_fill": missing_before,
            "filled": int((values.isna() & filled.notna()).sum()),
            "missing_after_fill": int(filled.isna().sum()),
            "lag_sessions": int(lags.get(name, 0)),
            "missing_after_lag": int(delayed.isna().sum()),
            "observed_start": str(source.index.min().date()),
            "observed_end": str(source.index.max().date()),
        }
    aligned.index.name = "Date"
    return aligned, report
