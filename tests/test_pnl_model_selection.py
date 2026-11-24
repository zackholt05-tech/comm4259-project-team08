"""P&L cost cells, break-even probability, and training-only model selection."""

import json

import numpy as np
import pandas as pd
import pytest

MEDIUM = {
    "daily_volume_usd": 50_000_000, "half_spread_bps": 0.5, "defensive_spread_multiplier": 1.5,
    "defensive_flow_retained_calm": 0.4, "defensive_flow_retained_turbulent": 0.4,
    "inventory_usd": 2_000_000, "defensive_inventory_fraction": 0.5,
    "calm_adverse_move_pct": 0.05, "turbulent_adverse_move_pct": 0.5,
}


def test_profit_cells_and_break_even_match_hand_calculation():
    from team8_volatility.pnl import break_even_probability, cost_matrix, daily_profit_cells

    # Revenue 50M * 0.5bp = 2,500; defensive 0.4 * 1.5 * 2,500 = 1,500.
    # Inventory loss: calm 2M * 0.05% = 1,000; turbulent 2M * 0.5% = 10,000; defensive half.
    cells = daily_profit_cells(MEDIUM)
    assert cells == pytest.approx({"TN": 1500, "FP": 1000, "FN": -7500, "TP": -3500})
    assert cost_matrix(MEDIUM) == pytest.approx({"TN": -1500, "FP": -1000, "FN": 7500, "TP": 3500})
    assert break_even_probability(MEDIUM) == pytest.approx(500 / 4500)


def test_flow_retained_differs_by_market_state():
    from team8_volatility.pnl import break_even_probability, daily_profit_cells, spread_revenue

    # Calm-day defensive flow 0: FP = 0 - 1M * 0.05% = -500; TP keeps 0.4 * 1.5 * 2,500 - 5,000.
    params = {**MEDIUM, "defensive_flow_retained_calm": 0.0}
    assert spread_revenue(params) == pytest.approx(
        {"normal": 2500, "defensive_calm": 0, "defensive_turbulent": 1500})
    cells = daily_profit_cells(params)
    assert cells == pytest.approx({"TN": 1500, "FP": -500, "FN": -7500, "TP": -3500})
    assert break_even_probability(params) == pytest.approx(2000 / 6000)


def test_adverse_move_ratios_use_training_labels_only():
    from team8_volatility.pnl import adverse_move_ratios

    frame = pd.DataFrame({
        "Split": ["train"] * 6 + ["validation", "test"],
        "High_Vol_Event": [0, 0, 0, 1, 1, np.nan, 1, 1],
        "Forward_Vol": [0.1, 0.2, 0.3, 0.4, 0.6, 9.0, 9.0, 9.0],
    })
    # Calm median 0.2; training event vols 0.4 and 0.6 (unlabeled, validation, test ignored).
    assert adverse_move_ratios(frame, (0.0, 1.0)) == pytest.approx({0.0: 2.0, 1.0: 3.0})


def test_break_even_edge_cases_and_missing_inputs():
    from team8_volatility.pnl import break_even_probability, daily_profit_cells

    always_defend = {**MEDIUM, "defensive_spread_multiplier": 10.0}
    assert break_even_probability(always_defend) == 0.0
    never_defend = {**MEDIUM, "defensive_inventory_fraction": 1.0, "turbulent_adverse_move_pct": 0.05}
    assert break_even_probability(never_defend) is None
    with pytest.raises(ValueError, match="missing"):
        daily_profit_cells({k: v for k, v in MEDIUM.items() if k != "inventory_usd"})


def test_credit_spread_multipliers_use_training_labels_only():
    from team8_volatility.pnl import credit_spread_multipliers

    frame = pd.DataFrame({
        "Split": ["train"] * 6 + ["validation", "test"],
        "High_Vol_Event": [0, 0, 0, 1, 1, np.nan, 1, 1],
        "Credit_Spread": [1.0, 2.0, 3.0, 3.0, 5.0, 99.0, 99.0, 99.0],
    })
    # Calm median 2.0; training event spreads 3.0 and 5.0 (unlabeled, validation, test ignored).
    assert credit_spread_multipliers(frame, (0.5, 1.0)) == pytest.approx({0.5: 2.0, 1.0: 2.5})
    with pytest.raises(ValueError, match="calm and event"):
        credit_spread_multipliers(frame[frame["High_Vol_Event"] != 1])


def test_expected_daily_profit_averages_the_four_cells():
    from team8_volatility.pnl import expected_daily_profit

    y = np.array([0, 0, 1, 1])
    action = np.array([0, 1, 0, 1])  # TN, FP, FN, TP
    assert expected_daily_profit(y, action, MEDIUM) == pytest.approx((1500 + 1000 - 7500 - 3500) / 4)
    with pytest.raises(ValueError):
        expected_daily_profit(y, action[:3], MEDIUM)


def test_parameter_grid_expands_every_combination():
    from team8_volatility.model_selection import parameter_grid

    config = {"models": {"tuning": {"decision_tree": {"max_depth": [3, 5], "min_samples_leaf": [10, 20]}}}}
    grid = parameter_grid(config, "decision_tree")
    assert len(grid) == 4 and {"max_depth": 5, "min_samples_leaf": 20} in grid
    assert parameter_grid(config, "logistic") == [{}]


def test_oof_thresholds_differ_by_scenario_break_even():
    from team8_volatility.model_selection import oof_thresholds

    y = np.array([0, 0, 0, 0, 1, 0, 1, 1])
    scores = np.array([0.05, 0.08, 0.12, 0.2, 0.3, 0.35, 0.6, 0.9])
    low = {**MEDIUM, "turbulent_adverse_move_pct": 0.25}
    config = {"pnl": {"scenarios": {"low": low, "medium": MEDIUM}}}
    result = oof_thresholds(y, scores, config)
    assert result["low"]["threshold"] >= result["medium"]["threshold"]
    for name, params in config["pnl"]["scenarios"].items():
        from team8_volatility.pnl import expected_daily_profit
        action = (scores >= result[name]["threshold"]).astype(int)
        assert result[name]["oof_expected_daily_profit"] == pytest.approx(expected_daily_profit(y, action, params))


def comparison_frame(mlp_profit):
    rows = [("logistic", 160.0, 0.48), ("decision_tree", 140.0, 0.33),
            ("random_forest", 182.0, 0.47), ("mlp", mlp_profit, 0.40)]
    return pd.DataFrame([{"model": m, "scenario": "medium", "expected_daily_profit": p,
                          "average_precision": ap} for m, p, ap in rows])


def test_mlp_gate_rule_and_documented_team_override():
    from team8_volatility.model_selection import choose_best

    assert choose_best(comparison_frame(150.0), "medium")["best_model"] == "random_forest"
    passed = choose_best(comparison_frame(193.0), "medium")
    assert passed["best_model"] == "mlp" and passed["mlp_gate"]["mlp"]["rule_passed"]
    overridden = choose_best(comparison_frame(193.0), "medium", "not_met")
    assert overridden["best_model"] == "random_forest"
    assert overridden["mlp_gate"]["mlp"] == pytest.approx({
        "rule_passed": True, "adopted": False, "team_override": "not_met",
        "validation_expected_daily_profit": 193.0, "best_candidate_profit": 182.0}, rel=1e-9)
    with pytest.raises(ValueError, match="mlp_gate_override"):
        choose_best(comparison_frame(193.0), "medium", "maybe")


def test_run_models_uses_training_only_and_never_scores_test(analyzed_fixture):
    from team8_volatility.costs import select_threshold
    from team8_volatility.model_selection import run_models
    from team8_volatility.pnl import cost_matrix
    from team8_volatility.workflow import prepare_dataset

    root, config, frame = analyzed_fixture
    config["models"]["tuning"] = {"logistic": {"C": [0.1, 1.0]}, "decision_tree": {"max_depth": [3]},
                                  "random_forest": {"max_depth": [3]}, "mlp": {"alpha": [0.01]}}
    config["models"]["random_forest"].update(n_estimators=10, n_jobs=1)
    config["models"]["mlp"].update(max_iter=50)
    prepare_dataset(frame, config, root)  # the config hash covers the shrunken grids
    result = run_models(root, config)
    run = json.loads((root / "reports/metrics/models_run.json").read_text())
    assert run["test_scored"] is False and run["fit_end"] < config["splits"]["validation_start"]
    assert result["best_model"] in ("logistic", "decision_tree", "random_forest", "mlp")
    predictions = pd.read_csv(root / "reports/tables/validation_predictions.csv", parse_dates=["Date"])
    assert predictions["Date"].min() >= pd.Timestamp(config["splits"]["validation_start"])
    assert predictions["Date"].max() < pd.Timestamp(config["splits"]["test_start"])
    tuning = pd.read_csv(root / "reports/tables/model_tuning.csv")
    assert len(tuning) == 5 and tuning.groupby("model")["selected"].sum().eq(1).all()
    oof = pd.read_parquet(root / "artifacts/models/logistic_oof_train.parquet")
    assert oof.index.max() < pd.Timestamp(config["splits"]["validation_start"])
    for scenario, params in config["pnl"]["scenarios"].items():
        expected, _ = select_threshold(oof["y_true"], oof["probability"], cost_matrix(params))
        assert run["models"]["logistic"]["thresholds"][scenario]["threshold"] == expected
