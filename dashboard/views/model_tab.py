"""Model and Value tab: how well does the model work, and what is it worth?"""

import altair as alt
import numpy as np
import pandas as pd
import streamlit as st

from views import value_extras
from views.common import (
    CLASSIFIERS,
    MODEL_LABELS,
    confusion_frame,
    load_csv,
    load_json,
    money,
    policy_outcome,
    scenario_cells,
)


def comparison_table(rows: pd.DataFrame, best: str, gate: dict) -> pd.DataFrame:
    table = rows.reset_index()
    table["Policy"] = table["model"].map(MODEL_LABELS)
    table.loc[table["model"] == best, "Policy"] += " (best model)"
    if not gate.get("mlp", {}).get("adopted", True):
        table.loc[table["model"] == "mlp", "Policy"] += " (not adopted: team decision)"
    shown = pd.DataFrame({
        "Policy": table["Policy"],
        "Threshold (training OOF)": table["threshold"].map(lambda v: f"{v:.4f}" if v < 1 else f"{v:.2f}"),
        "ROC AUC": table["roc_auc"].map(lambda v: "" if pd.isna(v) else f"{v:.3f}"),
        "Avg precision": table["average_precision"].map(lambda v: "" if pd.isna(v) else f"{v:.3f}"),
        "Precision": table["precision"].map("{:.2f}".format), "Recall": table["recall"].map("{:.2f}".format),
        "Defensive days": table["defensive_rate"].map("{:.0%}".format),
        "TN": table["tn"], "FP": table["fp"], "FN": table["fn"], "TP": table["tp"],
        "Expected daily P&L": table["expected_daily_profit"].map(money),
    })
    return shown


def profit_curve(y, scores, cells: dict, chosen: float, oof_threshold: float, break_even: float | None):
    grid = np.round(np.linspace(0, 1, 201), 3)
    curve = pd.DataFrame({"threshold": grid,
                          "profit": [policy_outcome(y, scores, t, cells)["expected_daily_profit"] for t in grid]})
    line = alt.Chart(curve).mark_line(color="#4c78a8").encode(
        x=alt.X("threshold:Q", title="Probability threshold (defend when probability >= threshold)"),
        y=alt.Y("profit:Q", title="Daily P&L (USD)"),
        tooltip=[alt.Tooltip("threshold:Q", format=".3f"), alt.Tooltip("profit:Q", format=",.0f")])
    marks = [{"threshold": oof_threshold, "label": "Chosen on training OOF"}]
    if break_even is not None:
        marks.append({"threshold": break_even, "label": "Break-even probability p*"})
    reference = alt.Chart(pd.DataFrame(marks)).mark_rule(strokeDash=[4, 3], strokeWidth=2).encode(
        x="threshold:Q", color=alt.Color("label:N", title=None,
                                         scale=alt.Scale(range=["#c2463e", "#2a9d8f"])),
        tooltip=["label", alt.Tooltip("threshold:Q", format=".3f")])
    slider = alt.Chart(pd.DataFrame([{"threshold": chosen}])).mark_rule(color="black", strokeWidth=2).encode(
        x="threshold:Q", tooltip=[alt.Tooltip("threshold:Q", title="Slider", format=".3f")])
    return (line + reference + slider).properties(height=260)


def render() -> None:
    run = load_json("model_run.json")
    overview = load_json("data_overview.json")
    comparison = load_csv("model_comparison.csv")
    predictions = load_csv("validation_predictions.csv")
    scenarios = load_csv("pnl_scenarios.csv").set_index("scenario")
    best = run["best_model"]

    st.subheader("How well does the model work, and what is it worth?")
    st.info("All results are on the **2015-2019 validation period**. The 2020-present test period is frozen "
            "and has not been scored. Thresholds are chosen on purged training predictions (1990-2014), "
            "never on validation.")
    names = list(scenarios.index)
    scenario = st.radio("P&L scenario (team assumptions; sources and limits in docs)", names, horizontal=True,
                        index=names.index(run["selection_scenario"]))
    cells = scenario_cells(scenario)
    break_even = scenarios.loc[scenario, "break_even_probability"]
    break_even = None if pd.isna(break_even) else float(break_even)
    rows = comparison[comparison["scenario"] == scenario].set_index("model")

    c1, c2, c3, c4 = st.columns(4)
    best_profit = rows.loc[best, "expected_daily_profit"]
    c1.metric(f"{MODEL_LABELS[best]}: daily P&L", money(best_profit))
    c2.metric("VIX rule: daily P&L", money(rows.loc["vix_rule", "expected_daily_profit"]),
              delta=f"{money(rows.loc['vix_rule', 'expected_daily_profit'] - best_profit)} vs best model")
    c3.metric("Always normal / always defensive", f"{money(rows.loc['always_normal', 'expected_daily_profit'])} / "
              f"{money(rows.loc['always_defensive', 'expected_daily_profit'])}")
    splits = overview["splits"]
    c4.metric("High-volatility share", f"{splits['validation']['positive_rate']:.1%} validation",
              help="Share of days labeled high volatility.")
    st.caption(f"High-volatility share in the frozen test period (2020-present): "
               f"**{splits['test']['positive_rate']:.1%}** of {splits['test']['rows']:,} days, versus "
               f"{splits['train']['positive_rate']:.1%} in training. Break-even probability for this scenario: "
               f"**{'n/a' if break_even is None else f'{break_even:.3f}'}** (defend when P(high vol) exceeds it).")

    st.markdown("#### Model comparison (validation)")
    st.dataframe(comparison_table(rows, best, run["mlp_gate"]), hide_index=True, width="stretch")
    st.caption("For the VIX rule, ROC AUC and average precision use the VIX level itself as the score. "
               "Best model rule: " + run["rule"] + ". "
               f"Selection scenario: {run['selection_scenario']}.")

    left, right = st.columns([1, 1])
    with left:
        st.markdown(f"#### Confusion matrix: {MODEL_LABELS[best]}")
        row = rows.loc[best]
        st.dataframe(confusion_frame({"tn": row["tn"], "fp": row["fp"], "fn": row["fn"], "tp": row["tp"]}))
        st.caption(f"At its training-OOF threshold {row['threshold']:.4f} for the {scenario} scenario.")
    with right:
        st.markdown("#### P&L per day for each outcome")
        cell_table = pd.DataFrame([[money(cells["TN"]), money(cells["FP"])], [money(cells["FN"]), money(cells["TP"])]],
                                  index=["Actual: calm", "Actual: high volatility"],
                                  columns=["Normal quoting", "Defensive quoting"])
        st.dataframe(cell_table)
        st.caption("Spread revenue = volume x spread; loss = inventory x adverse move. "
                   "Inputs are team assumptions in config.yaml (pnl.scenarios), mostly from published studies "
                   "and training data (sources and limits in docs/assumptions_and_deviations.md); "
                   "not observed P&L.")

    st.markdown("#### Threshold explorer")
    model = st.selectbox("Model", CLASSIFIERS, index=CLASSIFIERS.index(best), format_func=MODEL_LABELS.get)
    oof_threshold = float(run["models"][model]["thresholds"][scenario]["threshold"])
    chosen = st.slider("Probability threshold", 0.0, 1.0, value=float(np.clip(round(oof_threshold, 3), 0, 1)),
                       step=0.005, key=f"threshold_{model}_{scenario}")
    y, scores = predictions["High_Vol_Event"], predictions[f"prob_{model}"]
    outcome = policy_outcome(y, scores, chosen, cells)
    vix = rows.loc["vix_rule", "expected_daily_profit"]
    m1, m2, m3, m4 = st.columns(4)
    m1.metric("Expected daily P&L", money(outcome["expected_daily_profit"]),
              delta=f"{money(outcome['expected_daily_profit'] - vix)} vs VIX rule")
    m2.metric("Per year (x252 sessions)", money(outcome["expected_daily_profit"] * 252))
    m3.metric("Defensive days", f"{outcome['defensive_rate']:.0%}")
    m4.metric("Precision / recall", f"{outcome['precision']:.2f} / {outcome['recall']:.2f}")
    a, b = st.columns([2, 3])
    with a:
        st.dataframe(confusion_frame(outcome))
        st.caption("Solid black line on the chart = slider position.")
    with b:
        st.altair_chart(profit_curve(y, scores, cells, chosen, oof_threshold, break_even), width="stretch")
    st.caption("The slider explores validation outcomes only. The deployed threshold is the one chosen on "
               "training out-of-fold predictions; picking a threshold here would tune on validation.")

    value_extras.render(scenario, run, best)

    with st.expander("P&L assumptions for every scenario"):
        inputs = scenarios.drop(columns=[c for c in scenarios.columns if c.startswith("profit_")])
        st.dataframe(inputs.T, width="stretch")
        evidence = run["pnl_evidence"]
        st.caption(f"Reference from the data ({evidence['basis']}): median daily move "
                   f"{evidence['median_daily_move_pct_calm']:.2f}% on calm days vs "
                   f"{evidence['median_daily_move_pct_high_vol']:.2f}% on high-volatility days.")
    with st.expander("Parameter settings tried (purged TimeSeriesSplit inside 1990-2014)"):
        tuning = load_csv("model_tuning.csv")
        tuning["model"] = tuning["model"].map(MODEL_LABELS)
        st.dataframe(tuning, hide_index=True, width="stretch")
        st.caption(f"Tuning metric: {run['tuning_metric']}. MLP gate: {run['mlp_gate']['mlp']}.")
    with st.expander(f"Which inputs drive the {MODEL_LABELS[best]}? (permutation importance on validation)"):
        importance = load_csv("permutation_importance.csv")
        chart = alt.Chart(importance).mark_bar(color="#4c78a8").encode(
            x=alt.X("mean_ap_decrease:Q", title="Drop in average precision when shuffled"),
            y=alt.Y("feature:N", sort="-x", title=None),
            tooltip=["feature", alt.Tooltip("mean_ap_decrease:Q", format=".4f")]).properties(height=360)
        st.altair_chart(chart, width="stretch")
