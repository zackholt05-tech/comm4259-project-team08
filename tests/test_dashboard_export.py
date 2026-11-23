"""Dashboard export: computed before/after effects and the negative-oil example."""

import numpy as np
import pandas as pd


def summaries():
    fills = {s: {"missing_before_fill": 3, "filled": 2, "missing_after_fill": 1, "lag_sessions": 2}
             for s in ("DGS10", "T10Y2Y", "BAA10Y", "DFF", "DCOILWTICO")}
    fills.update(VIX={"missing_before_fill": 0, "filled": 0, "missing_after_fill": 0, "lag_sessions": 1},
                 USD={"missing_before_fill": 0, "filled": 0, "missing_after_fill": 0, "lag_sessions": 1})
    data = {"rows": 1000, "columns": 9, "filling_and_lags": fills,
            "sources": {"DFF": {"rows": 1400, "missing": {"Value": 0}}}}
    features = {"rows": 761, "excluded": {"warmup": 199, "purge": 20, "incomplete_label": 20},
                "training_volatility_cutoff": 0.18, "splits": {"train": {"positive_rate": 0.25}},
                "predictor_missing": {"Oil_Ret_5d": 2, "USD_Ret_5d": 1}}
    run = {"best_model": "random_forest", "models": {"random_forest": {"selected_k": 2}}}
    return data, features, run


def test_preparation_steps_chain_row_counts_and_columns():
    from team8_volatility.dashboard_export import preparation_steps

    steps = preparation_steps(*summaries()).set_index("step_id")
    assert (steps.loc["S1", "before"], steps.loc["S1", "after"]) == (1400, 1000)
    assert (steps.loc["S2", "before"], steps.loc["S2", "after"]) == (15, 5)
    assert (steps.loc["S5", "after"], steps.loc["S6", "after"], steps.loc["S7", "after"]) == (801, 781, 761)
    assert (steps.loc["S9", "before"], steps.loc["S9", "after"]) == (3, 0)
    assert steps.loc["S10", "after"] == 17


def test_oil_example_keeps_symmetric_change_defined_at_negative_price():
    from team8_volatility.dashboard_export import oil_example

    dates = pd.bdate_range("2020-03-02", "2020-06-01")
    oil = pd.Series(20.0, index=dates)
    oil.loc["2020-04-20"] = -37.0
    example = oil_example(pd.DataFrame({"DCOILWTICO": oil}))
    row = example.set_index("Date").loc["2020-04-20"]
    assert np.isnan(row["log_change_5d"]) and np.isfinite(row["symmetric_change_5d"])
