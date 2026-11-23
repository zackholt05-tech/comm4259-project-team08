"""Preparation tab: what did the team do to the data, and why?"""

import altair as alt
import pandas as pd
import streamlit as st

from views.common import RESULTS, load_csv


def render() -> None:
    st.subheader("What did we do to the data, and why?")
    steps = load_csv("preparation_steps.csv")
    if (RESULTS / "decision_table.csv").is_file():
        decisions = load_csv("decision_table.csv")
        steps = decisions.merge(steps, on="step_id", how="right")
    columns = {"step_id": "Step", "issue": "Issue", "decision": "Decision",
               "alternative_rejected": "Alternative rejected", "reason_with_evidence": "Reason (evidence)",
               "metric": "Measured effect", "before": "Before", "after": "After"}
    shown = steps[[c for c in columns if c in steps.columns]].rename(columns=columns)
    st.dataframe(shown, hide_index=True, width="stretch")
    st.caption("Before/after values are computed by the pipeline (make export-dashboard). "
               "The decision table text comes from docs/decision_table.csv.")

    left, right = st.columns(2)
    with left:
        st.markdown("#### Row count through each step")
        funnel = steps[steps["metric"] == "rows"][["step_id", "step", "before", "after"]].copy()
        start = pd.DataFrame([{"label": "Aligned SPX sessions", "rows": int(funnel.iloc[0]["before"])}])
        after = pd.DataFrame({"label": funnel["step_id"] + ": " + funnel["step"].str.slice(0, 34),
                              "rows": funnel["after"].astype(int)})
        rows = pd.concat([start, after], ignore_index=True)
        chart = alt.Chart(rows).mark_bar(color="#4c78a8").encode(
            x=alt.X("rows:Q", title="Rows", scale=alt.Scale(zero=False)),
            y=alt.Y("label:N", sort=None, title=None, axis=alt.Axis(labelLimit=300)),
            tooltip=["label", "rows"],
        ).properties(height=180)
        st.altair_chart(chart, width="stretch")
    with right:
        st.markdown("#### Missing FRED values: before vs after forward fill")
        missing = load_csv("missing_values.csv")
        fred = missing[missing["variable"].isin(["DGS10", "T10Y2Y", "BAA10Y", "DFF", "DCOILWTICO"])]
        long = fred.melt(id_vars="variable", value_vars=["missing_on_spx_calendar", "missing_after_fill_and_lag"],
                         var_name="stage", value_name="missing")
        long["stage"] = long["stage"].map({"missing_on_spx_calendar": "Before fill",
                                           "missing_after_fill_and_lag": "After fill + lag"})
        chart = alt.Chart(long).mark_bar().encode(
            x=alt.X("variable:N", title=None), xOffset="stage:N",
            y=alt.Y("missing:Q", title="Missing values"),
            color=alt.Color("stage:N", title=None, scale=alt.Scale(range=["#c2463e", "#4c78a8"])),
            tooltip=["variable", "stage", "missing"],
        ).properties(height=220)
        st.altair_chart(chart, width="stretch")

    st.markdown("#### Step S4: negative oil price (April 2020)")
    oil = load_csv("oil_example.csv")
    oil["Date"] = pd.to_datetime(oil["Date"])
    long = oil.melt(id_vars="Date", value_vars=["log_change_5d", "symmetric_change_5d"],
                    var_name="method", value_name="change")
    long["method"] = long["method"].map({"log_change_5d": "Log change (undefined when price < 0)",
                                         "symmetric_change_5d": "Symmetric change (used)"})
    price = alt.Chart(oil).mark_line(color="black").encode(
        x=alt.X("Date:T", title=None), y=alt.Y("WTI_lagged:Q", title="WTI price (lagged 2 sessions)"),
        tooltip=["Date:T", "WTI_lagged:Q"]).properties(height=170)
    changes = alt.Chart(long).mark_line(point=True).encode(
        x=alt.X("Date:T", title=None), y=alt.Y("change:Q", title="5-day change"),
        color=alt.Color("method:N", title=None), tooltip=["Date:T", "method", alt.Tooltip("change:Q", format=".3f")],
    ).properties(height=200)
    st.altair_chart(alt.vconcat(price, changes).resolve_scale(x="shared"), width="stretch")
    gaps = int(oil["log_change_5d"].isna().sum())
    st.caption(f"In this window the log change is missing on {gaps} days around the negative price; "
               "the symmetric change stays defined, so no rows are lost.")
