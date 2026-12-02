"""Regimes tab (descriptive analytics): Gaussian-mixture market regimes on training data."""

import altair as alt
import pandas as pd
import streamlit as st

from views.common import escape_md, load_csv, optional_csv

PROFILE_COLUMNS = {"median_VIX_Level": "Median VIX", "median_Realized_Vol_20d": "Median realized vol (20d)",
                   "median_SPX_Ret_20d": "Median 20-day return", "median_Credit_Spread": "Median credit spread",
                   "median_Yield_Spread": "Median 10y-2y spread", "median_Fed_Funds": "Median fed funds"}


def with_personas(profiles: pd.DataFrame) -> pd.DataFrame:
    """Attach the team's persona names and descriptions (regime_personas.csv) to the GMM profiles.

    Without the file the regimes keep plain "Regime k" labels; no persona text is written in code.
    """
    profiles = profiles.copy()
    profiles["Regime"] = "Regime " + profiles["Regime_Cluster"].astype(int).astype(str)
    personas = optional_csv("regime_personas.csv")
    if personas is None:
        profiles["Persona"], profiles["Description"] = "", ""
        profiles["Label"] = profiles["Regime"]
        return profiles
    personas = personas.assign(Regime_Cluster=personas["Regime_Cluster"].astype(int))
    personas = personas.drop_duplicates("Regime_Cluster")[["Regime_Cluster", "Persona", "Description"]]
    profiles = profiles.merge(personas, on="Regime_Cluster", how="left")
    unnamed = profiles["Persona"].isna()
    if unnamed.any():
        st.warning("`regime_personas.csv` has no persona for "
                   f"{', '.join(profiles.loc[unnamed, 'Regime'])}. Run `make export-dashboard` after the team "
                   "updates docs/regime_personas.csv.")
    profiles[["Persona", "Description"]] = profiles[["Persona", "Description"]].fillna("")
    profiles["Label"] = profiles["Regime"].where(profiles["Persona"] == "",
                                                 profiles["Regime"] + " – " + profiles["Persona"])
    return profiles


def render() -> None:
    """Draw tab 4: regime chart, persona descriptions, profile table and the k-selection plots."""
    st.subheader("Which market regimes do we see? (training period 1990-2014)")
    profiles = with_personas(load_csv("gmm_profiles_train.csv"))
    chart = alt.Chart(profiles).mark_bar(color="#c2463e").encode(
        x=alt.X("high_vol_rate:Q", title="Share of days followed by high volatility", axis=alt.Axis(format="%")),
        y=alt.Y("Label:N", sort="-x", title=None, axis=alt.Axis(labelLimit=320)),
        tooltip=[alt.Tooltip("Label:N", title="Regime"), alt.Tooltip("count:Q", title="Days"),
                 alt.Tooltip("high_vol_rate:Q", title="High-vol share", format=".1%")]).properties(
        height=240, description="Bar chart of the share of training days followed by high volatility in each "
                                "market regime.")
    st.altair_chart(chart, width="stretch")

    described = profiles[profiles["Description"] != ""].sort_values("high_vol_rate", ascending=False)
    if not described.empty:
        st.markdown("#### What each regime looks like")
        for _, row in described.iterrows():
            st.markdown(f"**{escape_md(row['Label'])}** ({int(row['count']):,} training days, "
                        f"{row['high_vol_rate']:.1%} followed by high volatility): {escape_md(row['Description'])}")
    if (profiles["Persona"] != "").any():
        st.caption("Persona names and descriptions are the team's own writing (docs/regime_personas.csv); "
                   "the counts and shares come from the training-period profiles.")

    table = profiles[["Regime", "Persona", "count", "high_vol_rate", *PROFILE_COLUMNS]].rename(
        columns={"count": "Days", "high_vol_rate": "High-vol share", **PROFILE_COLUMNS})
    if (table["Persona"] == "").all():
        table = table.drop(columns="Persona")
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
