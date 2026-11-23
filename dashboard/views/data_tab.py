"""Data tab: what data do we have, and how good is it?"""

import altair as alt
import pandas as pd
import streamlit as st

from views.common import load_csv, load_json, load_prepared_preview


def render() -> None:
    overview = load_json("data_overview.json")
    raw, prepared = overview["raw"], overview["prepared"]
    st.subheader("What data do we have, and how good is it?")
    st.caption("Sources: Yahoo Finance via yfinance (S&P 500, VIX, U.S. Dollar Index) and FRED "
               "(10-year Treasury, 10y-2y spread, Baa credit spread, fed funds, WTI oil). "
               "Committed snapshot retrieved 2026-10-17.")
    c1, c2, c3, c4 = st.columns(4)
    c1.metric("Raw source files", raw["files"])
    c2.metric("Aligned trading days", f"{raw['aligned_rows']:,}", help=f"{raw['aligned_columns']} raw variables")
    c3.metric("Prepared rows", f"{prepared['rows']:,}", help="After warm-up, purge and incomplete-label removal")
    c4.metric("Prepared columns", prepared["columns_including_date"],
              help=f"Date + {prepared['predictors']} predictors + regime + target")
    st.write(f"Prepared period: **{prepared['start']} to {prepared['end']}**. "
             f"Target `High_Vol_Event` = 1 when the next 20 sessions' realized volatility exceeds "
             f"**{overview['training_volatility_cutoff']:.1%}** (training-only 75th percentile).")

    st.markdown("#### Target distribution by period")
    splits = pd.DataFrame(overview["splits"]).T.rename_axis("period").reset_index()
    splits["period"] = splits["period"].map({"train": "Train 1990-2014", "validation": "Validation 2015-2019",
                                             "test": "Test 2020-2026 (frozen)"})
    splits["calm"] = splits["rows"] - splits["positives"]
    long = splits.melt(id_vars="period", value_vars=["calm", "positives"], var_name="class", value_name="days")
    long["class"] = long["class"].map({"calm": "Calm (0)", "positives": "High volatility (1)"})
    chart = alt.Chart(long).mark_bar().encode(
        x=alt.X("days:Q", stack="normalize", title="Share of days", axis=alt.Axis(format="%")),
        y=alt.Y("period:N", title=None, sort=None, axis=alt.Axis(labelLimit=260)),
        color=alt.Color("class:N", title=None, scale=alt.Scale(range=["#4c78a8", "#c2463e"])),
        tooltip=["period", "class", "days"],
    ).properties(height=160)
    st.altair_chart(chart, width="stretch")
    table = splits[["period", "rows", "positives", "positive_rate", "start", "end"]].copy()
    table["positive_rate"] = table["positive_rate"].map("{:.1%}".format)
    st.dataframe(table, hide_index=True, width="stretch")
    st.caption(overview["test_note"])

    st.markdown("#### Missing values before and after preparation")
    missing = load_csv("missing_values.csv").rename(columns={
        "raw_rows": "Raw rows", "raw_missing": "Missing in raw file",
        "missing_on_spx_calendar": "Missing on SPX calendar", "forward_filled_max_5": "Forward-filled (max 5)",
        "missing_after_fill_and_lag": "Missing after fill + lag", "lag_sessions": "Lag (sessions)"})
    st.dataframe(missing, hide_index=True, width="stretch")
    predictors = pd.Series(overview["predictor_missing_before_imputation"], name="Missing before imputation")
    predictors = predictors[predictors > 0].rename_axis("Predictor").reset_index()
    predictors["Missing after training-median imputation"] = 0
    st.write("Predictors with gaps in the prepared data (filled inside each model with training medians):")
    st.dataframe(predictors, hide_index=True)
    excluded = overview["excluded"]
    st.write(f"Rows removed on purpose: {excluded['warmup']} warm-up, {excluded['purge']} purged at period "
             f"boundaries, {excluded['incomplete_label']} without a complete 20-day label.")

    preview = load_prepared_preview()
    if preview is not None:
        with st.expander("Preview of the prepared data (data/prepared/modeling.csv)"):
            st.dataframe(preview, hide_index=True, width="stretch")
