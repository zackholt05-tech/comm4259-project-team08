"""Public Yahoo Finance and FRED adapters, with explicit validation."""

import io
import time
from urllib.parse import urlencode
from urllib.request import Request, urlopen

import exchange_calendars as xcals
import numpy as np
import pandas as pd
import yfinance as yf


def validate_market_frame(frame: pd.DataFrame, symbol: str) -> pd.DataFrame:
    required = ["Close", "Volume"] if symbol == "SPX" else ["Close"]
    if frame.empty or not set(required).issubset(frame.columns):
        raise ValueError(f"Empty or malformed Yahoo response for {symbol}")
    frame = frame[required].copy().astype(float)
    frame.index = pd.DatetimeIndex(frame.index).tz_localize(None).normalize()
    frame.index.name = "Date"
    if frame.index.has_duplicates or not frame.index.is_monotonic_increasing:
        raise ValueError(f"Duplicate or unordered dates for {symbol}")
    if frame["Close"].dropna().empty or (frame["Close"].dropna() <= 0).any():
        raise ValueError(f"Missing or nonpositive prices for {symbol}")
    if np.isinf(frame.to_numpy()).any():
        raise ValueError(f"Nonfinite Yahoo data for {symbol}")
    if symbol == "SPX" and frame["Close"].isna().any():
        raise ValueError("Missing SPX closes cannot be filled")
    return frame


def fetch_yahoo(symbol: str, ticker: str, start: str, end_exclusive: str):
    error = None
    for attempt in range(3):
        try:
            frame = yf.Ticker(ticker).history(
                start=start, end=end_exclusive, interval="1d", auto_adjust=False,
                actions=False, raise_errors=True, timeout=30,
            )
            frame = validate_market_frame(frame, symbol)
            return frame, {
                "source": "Yahoo Finance via yfinance", "ticker": ticker,
                "url": f"https://finance.yahoo.com/quote/{ticker}/history/",
                "interval": "1d", "auto_adjust": False,
            }
        except Exception as exc:
            error = exc
            if attempt < 2:
                time.sleep(attempt + 1)
    raise RuntimeError(f"Yahoo acquisition failed for {ticker}: {error}") from error


def parse_fred_csv(body: str, series: str) -> pd.DataFrame:
    try:
        frame = pd.read_csv(io.StringIO(body), na_values=["."])
        date_column = "observation_date" if "observation_date" in frame else "DATE"
        frame = frame[[date_column, series]].rename(columns={date_column: "Date", series: "Value"})
        frame["Date"] = pd.to_datetime(frame["Date"], errors="raise")
        frame["Value"] = pd.to_numeric(frame["Value"], errors="raise").astype(float)
        frame = frame.set_index("Date")
        if frame.empty or frame["Value"].notna().sum() == 0 or frame.index.has_duplicates:
            raise ValueError("No unique nonmissing observations")
        if not frame.index.is_monotonic_increasing or np.isinf(frame["Value"]).any():
            raise ValueError("Invalid ordering or nonfinite values")
        return frame
    except (ValueError, KeyError, pd.errors.ParserError) as exc:
        raise ValueError(f"Malformed FRED CSV for {series}: {exc}") from exc


def fetch_fred(series: str, start: str, end_inclusive: str):
    url = "https://fred.stlouisfed.org/graph/fredgraph.csv?" + urlencode(
        {"id": series, "cosd": start, "coed": end_inclusive}
    )
    error = None
    for attempt in range(3):
        try:
            request = Request(url, headers={"User-Agent": "COMM4259-Team8-Research/0.1"})
            with urlopen(request, timeout=40) as response:
                frame = parse_fred_csv(response.read().decode("utf-8-sig"), series)
            frame = frame.loc[start:end_inclusive]
            if frame.empty:
                raise ValueError(f"FRED {series} has no observations in requested range")
            return frame, {"source": "FRED public fredgraph CSV", "series": series, "url": url}
        except Exception as exc:
            error = exc
            if attempt < 2:
                time.sleep(attempt + 1)
    raise RuntimeError(f"FRED acquisition failed for {series}: {error}") from error


def audit_spx_calendar(frame: pd.DataFrame, start: str, end_inclusive: str) -> None:
    calendar = xcals.get_calendar("XNYS", start=start, end=end_inclusive)
    expected = calendar.sessions_in_range(start, end_inclusive).tz_localize(None)
    missing = expected.difference(frame.index)
    unexpected = frame.index.difference(expected)
    if len(missing) or len(unexpected):
        raise ValueError(
            f"Calendar audit: missing SPX sessions {missing.strftime('%Y-%m-%d').tolist()}; "
            f"unexpected sessions {unexpected.strftime('%Y-%m-%d').tolist()}. Stop and investigate."
        )
