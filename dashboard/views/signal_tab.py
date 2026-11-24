"""Latest signal tab: what do the training-fit model and the VIX rule say about the newest sessions?

Reads latest_signal.csv (unlabeled sessions only). These dates sit inside the frozen 2020-present
test window but have no outcomes yet, so the tab shows scores and actions, never performance.
"""

import altair as alt
import pandas as pd
import streamlit as st

from views.common import MODEL_LABELS, as_bool, load_json, optional_csv, scenario_order

SCENARIO_COLORS = ("#2a9d8f", "#c0620b", "#c2463e")  # each reaches 3:1 on white; rules are also text-labelled


def unlabeled_only(signal: pd.DataFrame) -> pd.DataFrame:
    """Keep only sessions after the last labeled day in data_overview.json; warn if any were dropped."""
    last_labeled = load_json("data_overview.json")["prepared"]["end"]
    signal = signal.assign(Date=pd.to_datetime(signal["Date"]), defensive=as_bool(signal["defensive"]))
    fresh = signal["Date"] > pd.Timestamp(last_labeled)
    if not fresh.all():
        st.warning(f"{int((~fresh).sum())} rows of `latest_signal.csv` are on or before {last_labeled}, the last "
                   "day with a known outcome. They are not shown, because this tab is for unlabeled sessions only.")
    return signal[fresh].sort_values("Date")


def ordered_scenarios(signal: pd.DataFrame) -> list[str]:
    """Scenarios in the file, in pnl_scenarios.csv order (low, medium, high)."""
    present = list(dict.fromkeys(signal["scenario"]))
    return [s for s in scenario_order() if s in present] + [s for s in present if s not in scenario_order()]


def action(flag: bool) -> str:
    """Quoting action for a defensive flag."""
    return "Defensive" if flag else "Normal"


def headline(latest: pd.DataFrame, best: str, scenarios: list[str]) -> None:
    """One bordered card per scenario: best-model probability, threshold and action, plus the VIX rule."""
    columns = st.columns(len(scenarios))
    for column, scenario in zip(columns, scenarios, strict=True):
        rows = latest[latest["scenario"] == scenario].drop_duplicates("policy").set_index("policy")
        with column.container(border=True):
            st.markdown(f"**{scenario.capitalize()} scenario**")
            if best in rows.index:
                model = rows.loc[best]
                st.metric(MODEL_LABELS.get(best, best), action(model["defensive"]))
                st.caption(f"P(high volatility) = {model['score']:.3f}; defend at {model['threshold']:.3f} or above.")
            else:
                st.metric(MODEL_LABELS.get(best, best), "n/a")
            if "vix_rule" in rows.index:
                vix = rows.loc["vix_rule"]
                st.metric("VIX rule (today's practice)", action(vix["defensive"]))
                st.caption(f"VIX = {vix['score']:.2f}; defend at {vix['threshold']:.2f} or above.")
            else:
                st.metric("VIX rule (today's practice)", "n/a")


def probability_chart(model_rows: pd.DataFrame, scenarios: list[str]):
    """Best-model probability over the latest sessions, with one threshold rule per scenario."""
    daily = model_rows.drop_duplicates("Date")[["Date", "score"]]
    rules = model_rows.groupby("scenario", sort=False)["threshold"].first().reset_index()
    rules["label"] = rules["scenario"].str.capitalize() + " threshold"
    labels = [f"{s.capitalize()} threshold" for s in scenarios]
    line = alt.Chart(daily).mark_line(point=True, color="#4c78a8").encode(
        x=alt.X("Date:T", title=None, axis=alt.Axis(format="%b %d")),
        y=alt.Y("score:Q", title="P(high volatility)", scale=alt.Scale(domain=[0, 1])),
        tooltip=[alt.Tooltip("Date:T"), alt.Tooltip("score:Q", title="Probability", format=".3f")])
    rule = alt.Chart(rules).mark_rule(strokeDash=[5, 3], strokeWidth=2).encode(
        y="threshold:Q",
        color=alt.Color("label:N", sort=labels, title=None,
                        scale=alt.Scale(domain=labels, range=list(SCENARIO_COLORS[:len(labels)]))),
        tooltip=["label:N", alt.Tooltip("threshold:Q", format=".3f")])
    names = alt.Chart(rules.assign(Date=daily["Date"].min())).mark_text(
        align="left", dy=-7, fontSize=11, color="#333333").encode(x="Date:T", y="threshold:Q", text="label:N")
    return (line + rule + names).properties(
        height=260, description="Line chart of the best model's probability of high volatility over the latest "
                                "sessions, with one labelled dashed threshold line per P&L scenario.")


def action_table(signal: pd.DataFrame, best: str, scenarios: list[str]) -> pd.DataFrame:
    """Date-by-date actions of the best model and the VIX rule in every scenario."""
    scores = signal[signal["policy"].isin([best, "vix_rule"])].drop_duplicates(["Date", "policy"])
    table = scores.pivot(index="Date", columns="policy", values="score")
    table = table.rename(columns={best: f"{MODEL_LABELS.get(best, best)}: probability", "vix_rule": "VIX level"})
    for scenario in scenarios:
        for policy, name in ((best, "model"), ("vix_rule", "VIX rule")):
            rows = signal[(signal["scenario"] == scenario) & (signal["policy"] == policy)]
            rows = rows.drop_duplicates("Date").set_index("Date")
            table[f"{scenario.capitalize()}: {name}"] = rows["defensive"].map(action)
    table.index = table.index.strftime("%Y-%m-%d")
    return table.sort_index(ascending=False).round(3)


def caveats(run: dict, latest_date: str | None) -> None:
    """State plainly what this signal is and is not."""
    snapshot = (f"- The data snapshot ends on **{latest_date}**, the latest date shown. The signal is not live."
                if latest_date else "- The data snapshot date is unknown until `latest_signal.csv` is exported.")
    st.info(
        f"- The model was fit on **training data only** ({run['fit_start']} to {run['fit_end']}, the 1990-2014 "
        "training period). Its thresholds were also chosen on training data.\n"
        "- These dates fall inside the **frozen 2020-present test window**, but their next 20 sessions have not "
        "happened yet, so they have **no outcomes**. Nothing about test performance is shown.\n"
        f"{snapshot}\n"
        "- FRED inputs come from the current data vintage with an assumed two-session delay; they are not "
        "verified point-in-time records and may be revised.\n"
        "- This is a **classroom illustration, not trading advice**.")


def render() -> None:
    """Draw tab 5: headline card, probability chart, caveats and a date-by-date table."""
    st.subheader("What does the model say about the latest sessions?")
    run = load_json("model_run.json")
    best = run["best_model"]
    signal = optional_csv("latest_signal.csv")
    if signal is None:
        caveats(run, None)
        return
    signal = unlabeled_only(signal)
    if signal.empty:
        st.warning("`latest_signal.csv` has no unlabeled sessions to show. Run `make export-dashboard`.")
        caveats(run, None)
        return
    scenarios = ordered_scenarios(signal)
    latest_date = signal["Date"].max()
    latest_text = latest_date.strftime("%Y-%m-%d")
    st.write(f"Latest session: **{latest_text}**. Quoting action of the {MODEL_LABELS.get(best, best).lower()} "
             "(the best model on validation) and of the VIX rule, for each P&L scenario.")
    headline(signal[signal["Date"] == latest_date], best, scenarios)
    caveats(run, latest_text)

    model_rows = signal[signal["policy"] == best]
    if model_rows.empty:
        st.warning(f"`latest_signal.csv` has no rows for the best model ({best}).")
    else:
        start = model_rows["Date"].min().strftime("%Y-%m-%d")
        st.markdown(f"#### {MODEL_LABELS.get(best, best)}: probability over the latest "
                    f"{model_rows['Date'].nunique()} sessions ({start} to {latest_text})")
        st.altair_chart(probability_chart(model_rows, scenarios), width="stretch")
        st.caption("The market maker quotes defensively in a scenario when the probability is at or above "
                   "that scenario's dashed line. Thresholds were chosen on training out-of-fold predictions.")
    with st.expander("Every latest session, by scenario"):
        st.dataframe(action_table(signal, best, scenarios), width="stretch")
        st.caption("VIX level is the value the VIX rule compares with its threshold.")
