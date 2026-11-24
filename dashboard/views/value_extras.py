"""Extra views for the Model and Value tab: P&L by scenario, warning timeline, cumulative P&L, robustness.

Called from model_tab.render(). Every number comes from dashboard/results/ (validation 2015-2019
and training only); nothing from the frozen 2020-present test period is shown.
"""

import altair as alt
import pandas as pd
import streamlit as st

from views.common import (
    CLASSIFIERS,
    MODEL_LABELS,
    as_bool,
    escape_md,
    load_csv,
    load_json,
    money,
    optional_csv,
    scenario_order,
)

POLICY_ORDER = (*CLASSIFIERS, "vix_rule", "always_normal", "always_defensive")
# Every colour reaches 3:1 against white (WCAG non-text); policies are also told apart by position or dash.
POLICY_COLORS = ("#4c78a8", "#2a9d8f", "#3d8b37", "#9a5b8f", "#c0620b", "#767676", "#c2463e")
POLICY_DASHES = {"vix_rule": [6, 3], "always_normal": [2, 2], "always_defensive": [8, 3, 2, 3]}
TIMELINE_POLICIES = ("vix_rule", "always_normal", "always_defensive")


def policy_label(model: str, best: str) -> str:
    """Display name of a policy, marking the selected best model."""
    label = MODEL_LABELS.get(model, model)
    return f"{label} (best model)" if model == best else label


def validation_window(frame: pd.DataFrame, name: str) -> pd.DataFrame:
    """Keep only rows inside the validation period from data_overview.json; warn if any were dropped."""
    split = load_json("data_overview.json")["splits"]["validation"]
    frame = frame.assign(Date=pd.to_datetime(frame["Date"]))
    inside = frame["Date"].between(pd.Timestamp(split["start"]), pd.Timestamp(split["end"]))
    if not inside.all():
        st.warning(f"{int((~inside).sum())} rows of `{name}` fall outside the validation period "
                   f"({split['start']} to {split['end']}) and are not shown.")
    return frame[inside].sort_values("Date")


def scenario_chart(comparison: pd.DataFrame, best: str):
    """(a) Grouped bars: expected daily P&L per scenario and policy, best model highlighted."""
    order = scenario_order()
    data = comparison[comparison["model"].isin(POLICY_ORDER)].copy()
    data["Policy"] = data["model"].map(lambda m: policy_label(m, best))
    labels = [policy_label(m, best) for m in POLICY_ORDER]
    is_best = alt.datum.model == best
    return alt.Chart(data).mark_bar().encode(
        x=alt.X("scenario:N", sort=order, title="P&L scenario", axis=alt.Axis(labelAngle=0)),
        xOffset=alt.XOffset("Policy:N", sort=labels),
        y=alt.Y("expected_daily_profit:Q", title="Daily P&L (USD)"),
        color=alt.Color("Policy:N", sort=labels, title=None,
                        scale=alt.Scale(domain=labels, range=list(POLICY_COLORS)),
                        legend=alt.Legend(orient="right", labelLimit=260)),
        fillOpacity=alt.condition(is_best, alt.value(1.0), alt.value(0.55)),
        stroke=alt.condition(is_best, alt.value("black"), alt.value("#4a4a4a")),
        strokeWidth=alt.condition(is_best, alt.value(2.5), alt.value(0.75)),
        tooltip=["scenario", "Policy", alt.Tooltip("expected_daily_profit:Q", title="Daily P&L", format=",.0f"),
                 alt.Tooltip("threshold:Q", format=".4f")],
    ).properties(height=420, description="Grouped bar chart of expected daily validation P&L for each "
                 "quoting policy in the low, medium and high P&L scenarios; the best model is outlined.")


def high_vol_spans(predictions: pd.DataFrame) -> pd.DataFrame:
    """Contiguous runs of labeled high-volatility days, as start/end dates for shading."""
    frame = predictions[["Date", "High_Vol_Event"]].reset_index(drop=True)
    next_date = frame["Date"].shift(-1).fillna(frame["Date"].iloc[-1] + pd.Timedelta(days=1))
    flag = frame["High_Vol_Event"].fillna(0).astype(int)
    run_id = (flag != flag.shift()).cumsum()
    spans = pd.DataFrame({"start": frame["Date"], "end": next_date, "flag": flag, "run": run_id})
    spans = spans[spans["flag"] == 1].groupby("run").agg(start=("start", "min"), end=("end", "max"))
    return spans.reset_index(drop=True).assign(label="Actual high-volatility day (label)")


def timeline_chart(predictions: pd.DataFrame, best: str, threshold: float, scenario: str):
    """(b) Best model probability over validation, threshold rule, shaded actual high-vol days."""
    prob = predictions[["Date", f"prob_{best}"]].rename(columns={f"prob_{best}": "probability"})
    shade = alt.Chart(high_vol_spans(predictions)).mark_rect(color="#c2463e", opacity=0.18).encode(
        x=alt.X("start:T", title=None), x2="end:T",
        tooltip=[alt.Tooltip("start:T", title="From"), alt.Tooltip("end:T", title="To"), "label:N"])
    line = alt.Chart(prob).mark_line(color="#4c78a8", strokeWidth=1).encode(
        x=alt.X("Date:T", title=None),
        y=alt.Y("probability:Q", title=f"{MODEL_LABELS[best]}: P(high volatility)",
                scale=alt.Scale(domain=[0, 1])),
        tooltip=[alt.Tooltip("Date:T"), alt.Tooltip("probability:Q", format=".3f")])
    rule = alt.Chart(pd.DataFrame([{"threshold": threshold, "label": f"Threshold ({scenario} scenario)"}])).mark_rule(
        color="black", strokeDash=[5, 3], strokeWidth=2).encode(
        y="threshold:Q", tooltip=["label:N", alt.Tooltip("threshold:Q", format=".4f")])
    return (shade + line + rule).properties(height=280, description=(
        f"Line chart of the {MODEL_LABELS[best]} probability of high volatility over 2015-2019, with a dashed "
        "threshold line and shaded periods that were actually followed by high volatility."))


def cumulative_chart(daily: pd.DataFrame, best: str, scenario: str):
    """(c) Cumulative validation P&L for the best model and the three reference policies."""
    keep = [best, *TIMELINE_POLICIES]
    data = daily[(daily["scenario"] == scenario) & daily["policy"].isin(keep)].copy()
    if data.empty:
        return None
    data = data.sort_values(["policy", "Date"])
    data["cumulative"] = data.groupby("policy")["pnl"].cumsum()
    data["Policy"] = data["policy"].map(lambda m: policy_label(m, best))
    labels = [policy_label(m, best) for m in keep]
    colors = [POLICY_COLORS[POLICY_ORDER.index(m)] for m in keep]
    dashes = [POLICY_DASHES.get(m, [1, 0]) for m in keep]
    return alt.Chart(data).mark_line().encode(
        x=alt.X("Date:T", title=None),
        y=alt.Y("cumulative:Q", title="Cumulative P&L (USD)"),
        color=alt.Color("Policy:N", sort=labels, title=None, scale=alt.Scale(domain=labels, range=colors),
                        legend=alt.Legend(orient="bottom", labelLimit=260, symbolStrokeWidth=3)),
        strokeDash=alt.StrokeDash("Policy:N", sort=labels, title=None, scale=alt.Scale(domain=labels, range=dashes)),
        strokeWidth=alt.condition(alt.datum.policy == best, alt.value(3), alt.value(2)),
        tooltip=[alt.Tooltip("Date:T"), "Policy", alt.Tooltip("pnl:Q", title="Day P&L", format=",.0f"),
                 alt.Tooltip("cumulative:Q", title="Cumulative", format=",.0f")],
    ).properties(height=300, description="Line chart of cumulative validation P&L over 2015-2019 for the best "
                 "model, the VIX rule, always-normal quoting and always-defensive quoting.")


def final_totals(daily: pd.DataFrame, best: str, scenario: str) -> str:
    """Total validation P&L of each plotted policy, as text (lines can overlap on the chart)."""
    keep = [best, *TIMELINE_POLICIES]
    data = daily[(daily["scenario"] == scenario) & daily["policy"].isin(keep)]
    totals = data.groupby("policy")["pnl"].sum()
    text = "; ".join(f"{policy_label(m, best)} {money(totals[m])}" for m in keep if m in totals.index)
    return escape_md(text)  # "$" would otherwise start LaTeX in st.caption


def robustness_cells(grid: pd.DataFrame, selection: str) -> tuple[pd.DataFrame, int]:
    """One row per (r_calm, f): the selected classifier and its selection-scenario P&L."""
    grid = grid.assign(selected=as_bool(grid["selected"]), is_team_choice=as_bool(grid["is_team_choice"]))
    picked = grid[grid["selected"] & (grid["scenario"] == selection) & grid["policy"].isin(CLASSIFIERS)]
    extra = len(picked) - len(picked.drop_duplicates(["r_calm", "f"]))
    team = grid.groupby(["r_calm", "f"])["is_team_choice"].any().rename("team").reset_index()
    cells = picked.drop_duplicates(["r_calm", "f"]).merge(team, on=["r_calm", "f"], how="left")
    cells["team"] = cells["team"].fillna(False).astype(bool)
    cells["r_calm_label"] = cells["r_calm"].map(lambda v: f"{v:g}")
    cells["f_label"] = cells["f"].map(lambda v: f"{v:g}")
    cells["Selected"] = cells["policy"].map(lambda m: MODEL_LABELS.get(m, m))
    cells["text"] = cells["Selected"].str.replace(r" \(.*\)", "", regex=True) + "\n" + \
        cells["expected_daily_profit"].map(money)
    largest = cells["expected_daily_profit"].abs().max()
    # White text only on the darkest cells, where it reaches WCAG AA (4.5:1); black text elsewhere.
    cells["dark"] = cells["expected_daily_profit"].abs() > 0.8 * largest if largest > 0 else False
    return cells, extra


def robustness_chart(cells: pd.DataFrame, selection: str):
    """(d) Heatmap of r_calm x f: colour = selection-scenario P&L, text = selected classifier."""
    r_order = [f"{v:g}" for v in sorted(cells["r_calm"].unique())]
    f_order = [f"{v:g}" for v in sorted(cells["f"].unique())]
    x = alt.X("f_label:O", sort=f_order, title="f: inventory kept when defensive (fraction of normal)",
              axis=alt.Axis(labelAngle=0))
    y = alt.Y("r_calm_label:O", sort=r_order, title="r_calm: calm-day flow kept when defensive")
    base = alt.Chart(cells)
    # Symmetric domain around 0 so a profit is never drawn in the red (loss) half of the scale.
    largest = float(cells["expected_daily_profit"].abs().max()) or 1.0
    heat = base.mark_rect().encode(
        x=x, y=y,
        color=alt.Color("expected_daily_profit:Q", title=f"Daily P&L ({selection})",
                        scale=alt.Scale(scheme="redblue", domain=[-largest, largest])),
        tooltip=[alt.Tooltip("r_calm:Q", title="r_calm"), alt.Tooltip("f:Q", title="f"),
                 alt.Tooltip("Selected:N", title="Selected classifier"),
                 alt.Tooltip("expected_daily_profit:Q", title="Daily P&L", format=",.0f"),
                 alt.Tooltip("threshold:Q", format=".4f")])
    text = base.mark_text(fontSize=12, lineBreak="\n").encode(
        x=x, y=y, text="text:N", color=alt.condition(alt.datum.dark, alt.value("white"), alt.value("black")))
    outline = base.transform_filter(alt.datum.team).mark_rect(
        fill=None, stroke="black", strokeWidth=4).encode(x=x, y=y)
    return (heat + text + outline).properties(
        height=60 * max(len(r_order), 1) + 40,
        description="Heatmap over r_calm and f showing which classifier would be selected and its daily P&L; "
                    "the team's choice is outlined.")


def render(scenario: str, run: dict, best: str) -> None:
    """Draw the four extra sections of tab 3 for the scenario chosen in the tab's radio."""
    st.markdown("### Where does the value come from?")
    comparison = load_csv("model_comparison.csv")
    with st.expander("P&L by scenario: every policy, all three scenarios", expanded=True):
        st.altair_chart(scenario_chart(comparison, best), width="stretch")
        st.caption(f"Validation 2015-2019. The outlined, solid bars are the selected best model "
                   f"({MODEL_LABELS[best]}), chosen in the {run['selection_scenario']} scenario. "
                   "Thresholds are chosen on training out-of-fold predictions for each scenario.")

    with st.expander(f"Warning timeline: {MODEL_LABELS[best]} probability, validation 2015-2019", expanded=True):
        predictions = validation_window(load_csv("validation_predictions.csv"), "validation_predictions.csv")
        threshold = float(run["models"][best]["thresholds"][scenario]["threshold"])
        st.altair_chart(timeline_chart(predictions, best, threshold, scenario), width="stretch")
        st.caption(f"Blue line: predicted probability that the next 20 sessions are highly volatile. Dashed line: "
                   f"the {scenario} scenario threshold ({threshold:.4f}), chosen on training data; the market "
                   "maker quotes defensively when the line is above it. Shaded: days whose next 20 sessions "
                   "actually were highly volatile.")

    with st.expander(f"Cumulative P&L over validation ({scenario} scenario)", expanded=True):
        daily = optional_csv("daily_pnl.csv")
        if daily is not None:
            daily = validation_window(daily, "daily_pnl.csv")
            chart = cumulative_chart(daily, best, scenario)
            if chart is None:
                st.warning(f"`daily_pnl.csv` has no rows for the {scenario} scenario.")
            else:
                st.altair_chart(chart, width="stretch")
                st.caption("Validation only (2015-2019); the 2020-present test period is frozen and not shown. "
                           "Each day earns the P&L of its outcome (spread revenue minus inventory x adverse "
                           "move) under the team's assumptions in config.yaml (pnl.scenarios); this is not "
                           "observed trading P&L. Lines that overlap end at nearly the same total. Totals over "
                           f"the period: {final_totals(daily, best, scenario)}.")

    with st.expander("Robustness check: would a different P&L assumption change the chosen model?"):
        grid = optional_csv("pnl_sensitivity.csv")
        if grid is not None:
            selection = run["selection_scenario"]
            cells, extra = robustness_cells(grid, selection)
            if cells.empty:
                st.warning(f"`pnl_sensitivity.csv` has no selected classifier for the {selection} scenario.")
            else:
                st.altair_chart(robustness_chart(cells, selection), width="stretch")
                team = cells[cells["team"]]
                team_text = ("" if team.empty else f" The outlined cell is the team's choice "
                             f"(r_calm = {team['r_calm'].iloc[0]:g}, f = {team['f'].iloc[0]:g}).")
                st.caption(f"Each cell re-chooses thresholds on training out-of-fold predictions and reports "
                           f"validation P&L in the {selection} scenario. Text = classifier that would be "
                           f"selected and its daily P&L; colour = that P&L.{team_text} "
                           "The team fixed the P&L inputs before any results were seen, from published sources "
                           "where they exist (r_calm is a team assumption with no published value; f is an "
                           "indirect estimate, see docs/assumptions_and_deviations.md). This grid only shows how "
                           "the ranking would change if those two inputs differed; it was not used to choose "
                           "inputs.")
                if extra:
                    st.caption(f"Note: {extra} extra selected rows for the same cell were ignored "
                               "(first one shown).")
            if st.toggle(f"Show the full grid for the {scenario} scenario (all policies)", key="full_grid"):
                shown = grid[grid["scenario"] == scenario].copy()
                shown["policy"] = shown["policy"].map(lambda m: MODEL_LABELS.get(m, m))
                st.dataframe(shown, hide_index=True, width="stretch")
