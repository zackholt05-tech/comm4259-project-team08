"""Simplified daily market-maker P&L turned into the four cost-matrix cells.

Prof. Li's Milestone 2 feedback asked for a daily P&L in which spread revenue is
volume x spread and the turbulent-day loss is inventory x price move. Every input
is a team assumption stored in config.yaml (``pnl.scenarios``); none is observed.
"""

import numpy as np

CELLS = ("TP", "FP", "FN", "TN")
REQUIRED = (
    "daily_volume_usd", "half_spread_bps", "defensive_spread_multiplier",
    "defensive_flow_retained", "inventory_usd", "defensive_inventory_fraction",
    "calm_adverse_move_pct", "turbulent_adverse_move_pct",
)


def daily_profit_cells(params: dict) -> dict:
    """Return the daily profit (USD) of each prediction outcome.

    Normal quoting earns ``V * s`` and carries inventory ``I``. Defensive quoting
    keeps a share ``r`` of the flow at a spread ``m`` times wider and cuts inventory
    to ``f * I``. The day's inventory loss is inventory times the adverse move of the
    true market state (calm or turbulent).
    """
    missing = [key for key in REQUIRED if key not in params]
    if missing:
        raise ValueError(f"P&L scenario is missing: {', '.join(missing)}")
    spread = params["half_spread_bps"] / 10_000
    normal_revenue = params["daily_volume_usd"] * spread
    defensive_revenue = (params["defensive_flow_retained"] * params["daily_volume_usd"]
                         * params["defensive_spread_multiplier"] * spread)
    inventory = params["inventory_usd"]
    defensive_inventory = params["defensive_inventory_fraction"] * inventory
    calm = params["calm_adverse_move_pct"] / 100
    turbulent = params["turbulent_adverse_move_pct"] / 100
    return {
        "TN": normal_revenue - inventory * calm,
        "FP": defensive_revenue - defensive_inventory * calm,
        "FN": normal_revenue - inventory * turbulent,
        "TP": defensive_revenue - defensive_inventory * turbulent,
    }


def cost_matrix(params: dict) -> dict:
    """Costs for threshold search: the negative of each cell's daily profit."""
    return {cell: -value for cell, value in daily_profit_cells(params).items()}


def break_even_probability(params: dict) -> float | None:
    """Probability of turbulence above which defensive quoting has higher expected profit.

    p* = (TN - FP) / ((TN - FP) + (TP - FN)). Returns 0.0 when defending also pays on
    calm days, and None when defending never pays (no positive threshold exists).
    """
    cells = daily_profit_cells(params)
    calm_gain, turbulent_gain = cells["TN"] - cells["FP"], cells["TP"] - cells["FN"]
    if calm_gain <= 0:
        return 0.0
    if turbulent_gain <= 0:
        return None
    return float(calm_gain / (calm_gain + turbulent_gain))


def expected_daily_profit(y_true, defensive, params: dict) -> float:
    """Mean daily profit (USD) of a sequence of actions given the true states."""
    y, action = np.asarray(y_true), np.asarray(defensive)
    if y.size == 0 or y.shape != action.shape:
        raise ValueError("P&L inputs must be nonempty and have matching shapes")
    if not np.isin(y, [0, 1]).all() or not np.isin(action, [0, 1]).all():
        raise ValueError("Outcomes and actions must be binary")
    cells = daily_profit_cells(params)
    profit = np.where(y == 1, np.where(action == 1, cells["TP"], cells["FN"]),
                      np.where(action == 1, cells["FP"], cells["TN"]))
    return float(profit.mean())


def credit_spread_multipliers(frame, quantiles=(0.5, 0.75, 0.9)) -> dict:
    """Training-only evidence for the stress spread multiplier (team decision, 2026-11-23).

    Ratio of the Baa credit spread (``Credit_Spread``) on training event days at each
    quantile to its median on training calm days. Validation/test rows and unlabeled rows
    are ignored. Evidence for the config values only; it is not a model input.
    """
    train = frame[(frame["Split"] == "train") & frame["High_Vol_Event"].notna()]
    calm = train.loc[train["High_Vol_Event"] == 0, "Credit_Spread"].dropna()
    event = train.loc[train["High_Vol_Event"] == 1, "Credit_Spread"].dropna()
    if calm.empty or event.empty:
        raise ValueError("Training data needs both calm and event days with a credit spread")
    base = float(calm.median())
    return {float(q): float(event.quantile(q)) / base for q in quantiles}


def scenario_table(config: dict) -> list[dict]:
    """One row per scenario with its inputs, four cells and break-even probability."""
    rows = []
    for name, params in config["pnl"]["scenarios"].items():
        rows.append({"scenario": name, **params, **{f"profit_{k}": v for k, v in daily_profit_cells(params).items()},
                     "break_even_probability": break_even_probability(params)})
    return rows
