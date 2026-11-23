"""Regimes tab (descriptive analytics): Gaussian-mixture market regimes on training data."""

import altair as alt
import streamlit as st

from views.common import load_csv

PROFILE_COLUMNS = {"median_VIX_Level": "Median VIX", "median_Realized_Vol_20d": "Median realized vol (20d)",
                   "median_SPX_Ret_20d": "Median 20-day return", "median_Credit_Spread": "Median credit spread",
                   "median_Yield_Spread": "Median 10y-2y spread", "median_Fed_Funds": "Median fed funds"}


def render() -> None:
    st.subheader("Which market regimes do we see? (training period 1990-2014)")
    profiles = load_csv("gmm_profiles_train.csv")
    profiles["Regime"] = "Regime " + profiles["Regime_Cluster"].astype(str)
    profiles["Persona (team to name)"] = "TEAM TO NAME"
    chart = alt.Chart(profiles).mark_bar(color="#c2463e").encode(
        x=alt.X("high_vol_rate:Q", title="Share of days followed by high volatility", axis=alt.Axis(format="%")),
        y=alt.Y("Regime:N", sort="-x", title=None),
        tooltip=["Regime", "count", alt.Tooltip("high_vol_rate:Q", format=".1%")]).properties(height=220)
    st.altair_chart(chart, width="stretch")
    table = profiles[["Regime", "Persona (team to name)", "count", "high_vol_rate", *PROFILE_COLUMNS]].rename(
        columns={"count": "Days", "high_vol_rate": "High-vol share", **PROFILE_COLUMNS})
    table["High-vol share"] = table["High-vol share"].map("{:.1%}".format)
    st.dataframe(table.round(3), hide_index=True, width="stretch")
    st.caption("Gaussian mixture (diagonal covariance) on standardized training features; k chosen by "
               "lowest BIC. Profiles use training rows only. The classifiers use a separate KMeans regime "
               "refit inside every model.")
    with st.expander("How many regimes? (selection on training data)"):
        left, right = st.columns(2)
        gmm = load_csv("gmm_selection.csv")
        left.altair_chart(alt.Chart(gmm).mark_line(point=True).encode(
            x=alt.X("k:O"), y=alt.Y("bic:Q", title="GMM BIC (lower is better)", scale=alt.Scale(zero=False))),
            width="stretch")
        kmeans = load_csv("kmeans_selection.csv")
        right.altair_chart(alt.Chart(kmeans).mark_line(point=True).encode(
            x=alt.X("k:O"), y=alt.Y("silhouette:Q", title="KMeans silhouette (higher is better)")),
            width="stretch")
