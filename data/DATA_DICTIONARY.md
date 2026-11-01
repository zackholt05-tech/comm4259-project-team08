# Data dictionary

One row is one S&P 500 (SPX) trading session at the 4 p.m. ET close. Date
identifies the session and is never a predictor. All windows count SPX sessions,
including the current observation for trailing averages.

## Target variable

| Column | Type | Definition |
|---|---|---|
| High_Vol_Event | Binary class label (1 = high volatility, 0 = normal) | **Primary target.** Sample standard deviation (ddof=1) of the next 20 SPX daily log returns (t+1..t+20) × sqrt(252), strictly `>` the linear-interpolation 75th percentile of eligible purged-training forward volatility. |
| Stress_Event | Binary class label | **Backup target.** Minimum close over the next 20 sessions <= 0.95 × today's close (equality counts). |

Both labels require the complete next-20-session window; incomplete labels stay
missing (NA) and are never filled. The 75th-percentile cutoff is fitted on
training data only and refitted inside each cross-validation fold. Forward_Vol,
Stress_Event, Label_Start and Label_End are stored separately in `audit.parquet`
and are prohibited model inputs.

## Raw files (`data/raw/20261017T004636_cd3e6628/`)

Frozen snapshot retrieved 2026-10-17 (UTC), requested range 1990-01-02 to
2026-10-16. `manifest.json` records each file's source URL, row count, dtypes,
missing values and SHA-256 checksum; `data/raw/latest.json` points the pipeline
at this snapshot. Never edit these CSVs: every cache read verifies the checksums.

| File | Source | Ticker / series | Columns | Rows | Dates | Missing values |
|---|---|---|---|---|---|---|
| SPX.csv | Yahoo Finance via yfinance | ^GSPC | Date, Close, Volume | 9,266 | 1990-01-02 to 2026-10-16 | 0 |
| VIX.csv | Yahoo Finance via yfinance | ^VIX | Date, Close | 9,268 | 1990-01-02 to 2026-10-16 | 0 |
| USD.csv | Yahoo Finance via yfinance | DX-Y.NYB (U.S. dollar index) | Date, Close | 9,374 | 1990-01-02 to 2026-10-16 | 0 |
| DGS10.csv | FRED | DGS10 (10-year Treasury yield) | Date, Value | 9,598 | 1990-01-02 to 2026-10-15 | 395 |
| T10Y2Y.csv | FRED | T10Y2Y (10y minus 2y spread) | Date, Value | 9,599 | 1990-01-02 to 2026-10-16 | 395 |
| BAA10Y.csv | FRED | BAA10Y (Baa corporate minus 10y spread) | Date, Value | 9,598 | 1990-01-02 to 2026-10-15 | 401 |
| DFF.csv | FRED | DFF (effective federal funds rate) | Date, Value | 13,436 | 1990-01-02 to 2026-10-15 | 0 |
| DCOILWTICO.csv | FRED | DCOILWTICO (WTI crude oil price) | Date, Value | 9,597 | 1990-01-02 to 2026-10-14 | 1,036 |

Sources: [Yahoo Finance](https://finance.yahoo.com/), [FRED](https://fred.stlouisfed.org/).
FRED copyright/source notes are retained through manifest URLs and should be cited
in reports. No source is represented as client trading data.

## Notes on the predictors

Inputs have already received the configured publication delay: VIX and USD lag
one SPX session; all FRED series lag two sessions. The FRED delays are classroom
assumptions, and current-vintage FRED CSVs do not reconstruct historical
releases or revisions.

Oil_Ret_5d is deliberately a symmetric change rather than a conventional log or
percentage return. It preserves valid negative prices without infinite values.
No global outlier clipping is fitted to validation/test data.

`Regime_Cluster` is a nominal KMeans assignment fit on standardized training data.
It is one-hot encoded inside classifiers. `data/prepared/modeling.parquet` has 18
columns including its Date index: date + 15 raw predictors + cluster +
High_Vol_Event. Raw predictors can retain missing values for the pipeline's
training-only median imputer; the saved table is not globally imputed or
standardized. `latest_features.parquet` retains the final 20 unlabeled rows.

## Columns we plan to use

| Predictor | Definition | Unit / timing |
|---|---|---|
| SPX_Ret_1d | log(C[t]/C[t-1]) | Decimal log return; same-day SPX |
| SPX_Ret_5d | log(C[t]/C[t-5]) | Decimal log return |
| SPX_Ret_20d | log(C[t]/C[t-20]) | Decimal log return |
| Realized_Vol_20d | std of last 20 daily log returns, ddof=1, ×sqrt(252) | Annualized decimal volatility |
| Dist_MA50 | 100×(C[t]/mean(last 50 closes)−1) | Percent |
| Dist_MA200 | 100×(C[t]/mean(last 200 closes)−1) | Percent; first 199 sessions excluded |
| VIX_Level | VIX daily close delayed one SPX session | VIX points |
| VIX_Chg_5d | delayed VIX[t]−delayed VIX[t−5] | VIX point change, not percent |
| Treasury_10Y | DGS10 | FRED percent; delayed two SPX sessions |
| Yield_Spread | T10Y2Y | Percentage points; delayed two sessions |
| Credit_Spread | BAA10Y | Percentage points; delayed two sessions |
| Fed_Funds | DFF | FRED percent; delayed two sessions |
| Oil_Ret_5d | 2×(P[t]−P[t−5])/(abs(P[t])+abs(P[t−5])) | Symmetric fractional change in [−2,2]; denominator zero → NA; delayed oil |
| USD_Ret_5d | log(delayed USD[t]/delayed USD[t−5]) | Decimal log return; one-session delay |
| SPX_Volume_Chg | V[t]/mean(last 20 volumes)−1 | Fraction; zero denominator → NA |
