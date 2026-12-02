"""P&L robustness check: grid size, direction of r_calm effects, flags, and real-run reproduction."""

import copy
import json
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

CLASSIFIERS = ("logistic", "decision_tree", "random_forest", "mlp")
BASE = {
    "daily_volume_usd": 500_000_000, "half_spread_bps": 3.6, "defensive_spread_multiplier": 1.6,
    "defensive_flow_retained_calm": 0.0, "defensive_flow_retained_turbulent": 0.75,
    "inventory_usd": 25_000_000, "defensive_inventory_fraction": 0.71,
    "calm_adverse_move_pct": 0.48, "turbulent_adverse_move_pct": 1.3,
}


def synthetic_config(gate_override="not_met"):
    """Minimal config with three scenarios; team inputs r_calm=0.0 and f=0.71."""
    scenarios = {
        "low": {**BASE, "defensive_spread_multiplier": 1.4, "turbulent_adverse_move_pct": 1.0},
        "medium": dict(BASE),
        "high": {**BASE, "defensive_spread_multiplier": 2.3, "turbulent_adverse_move_pct": 1.7},
    }
    models = {} if gate_override is None else {"mlp_gate_override": gate_override}
    return {"pnl": {"selection_scenario": "medium", "scenarios": scenarios}, "models": models,
            "splits": {"validation_start": "2015-01-01", "test_start": "2020-01-01", "purge": 20}}


def scores_for(y, rng, quality):
    """Synthetic scores: perfect separation, separation with a few misses, or pure noise."""
    if quality == "noise":
        return rng.uniform(0, 1, len(y))
    score = np.where(y == 1, rng.uniform(0.85, 0.95, len(y)), rng.uniform(0.05, 0.2, len(y)))
    if quality == "good":
        positives = np.flatnonzero(y == 1)
        score[positives[::4]] = rng.uniform(0.05, 0.2, len(positives[::4]))  # a quarter missed
    return score


QUALITY = {"logistic": "noise", "decision_tree": "noise", "random_forest": "good", "mlp": "perfect"}


@pytest.fixture
def synthetic_run(tmp_path):
    """Training OOF parquets under tmp_path/artifacts/models and a validation predictions frame."""
    rng = np.random.default_rng(7)
    train_dates = pd.bdate_range("2008-01-02", periods=400, name="Date")
    y_train = (rng.uniform(size=len(train_dates)) < 0.25).astype(int)
    models = tmp_path / "artifacts/models"
    models.mkdir(parents=True)
    vix = np.where(y_train == 1, 25.0, 15.0) + rng.normal(0, 4, len(y_train))
    for name in CLASSIFIERS:
        pd.DataFrame({"y_true": y_train, "probability": scores_for(y_train, rng, QUALITY[name]),
                      "vix": vix, "fold": np.arange(len(y_train)) // 100, "target_cutoff": 0.2},
                     index=train_dates).to_parquet(models / f"{name}_oof_train.parquet")
    valid_dates = pd.bdate_range("2015-01-02", periods=300)
    y_valid = (rng.uniform(size=len(valid_dates)) < 0.2).astype(int)
    predictions = pd.DataFrame({"Date": valid_dates.strftime("%Y-%m-%d"), "High_Vol_Event": y_valid,
                                "VIX_Level": np.where(y_valid == 1, 24.0, 16.0) + rng.normal(0, 4, len(y_valid))})
    for name in CLASSIFIERS:
        predictions[f"prob_{name}"] = scores_for(y_valid, rng, QUALITY[name])
    return tmp_path, predictions


def test_grid_has_one_row_per_point_scenario_and_policy(synthetic_run):
    """The long table has one row per (r_calm, f, scenario, policy) and the nine columns."""
    from team8_volatility.pnl_sensitivity import COLUMNS, POLICIES, sensitivity_table

    root, predictions = synthetic_run
    table = sensitivity_table(root, synthetic_config(), predictions)
    assert list(table.columns) == list(COLUMNS)
    assert len(table) == 5 * 3 * 3 * len(POLICIES) == 315
    assert not table.duplicated(["r_calm", "f", "scenario", "policy"]).any()
    assert set(table["policy"]) == set(POLICIES) and set(table["scenario"]) == {"low", "medium", "high"}
    small = sensitivity_table(root, synthetic_config(), predictions, r_calm_values=(0.1, 0.3), f_values=(0.9,))
    assert len(small) == 2 * 1 * 3 * len(POLICIES)


def test_higher_calm_flow_raises_false_positive_profit(synthetic_run):
    """Raising r_calm raises always-defend profit by the calm-day revenue and never raises p*."""
    from team8_volatility.pnl_sensitivity import sensitivity_table

    root, predictions = synthetic_run
    config = synthetic_config()
    table = sensitivity_table(root, config, predictions)
    calm_share = 1 - predictions["High_Vol_Event"].mean()
    for (scenario, _), part in table.groupby(["scenario", "f"]):
        defend = part[part["policy"] == "always_defensive"].sort_values("r_calm")
        normal = part[part["policy"] == "always_normal"].sort_values("r_calm")
        # Always defending earns r_calm * V * m * s more on each calm day; normal quoting is unaffected.
        params = config["pnl"]["scenarios"][scenario]
        wide = params["daily_volume_usd"] * params["half_spread_bps"] / 10_000 * params["defensive_spread_multiplier"]
        slope = np.diff(defend["expected_daily_profit"]) / np.diff(defend["r_calm"])
        assert slope == pytest.approx(calm_share * wide, rel=1e-9)
        assert normal["expected_daily_profit"].nunique() == 1
        # Cheaper false alarms never raise the break-even probability of defending.
        assert (np.diff(defend["break_even_probability"]) <= 1e-12).all()


def test_team_choice_and_selected_flags(synthetic_run):
    """Team-point rows are flagged, one selected row per grid point, and the MLP gate is respected."""
    from team8_volatility.model_selection import CANDIDATES
    from team8_volatility.pnl_sensitivity import POLICIES, sensitivity_table

    root, predictions = synthetic_run
    config = synthetic_config()
    before = copy.deepcopy(config)
    table = sensitivity_table(root, config, predictions)
    assert config == before  # the caller's config is never modified
    team = table[np.isclose(table["r_calm"], 0.0) & np.isclose(table["f"], 0.71)]
    assert team["is_team_choice"].all() and len(team) == 3 * len(POLICIES)
    assert table["is_team_choice"].sum() == len(team)
    for _, part in table.groupby(["r_calm", "f"]):
        selected = part[part["selected"]]
        assert len(selected) == 1 and selected["scenario"].iloc[0] == "medium"
        medium = part[(part["scenario"] == "medium") & part["policy"].isin(CANDIDATES)]
        assert selected["expected_daily_profit"].iloc[0] == medium["expected_daily_profit"].max()
    # The perfect MLP beats every candidate, but the documented gate override keeps it out.
    assert "mlp" not in set(table.loc[table["selected"], "policy"])
    assert team.loc[team["selected"], "policy"].tolist() == ["random_forest"]
    ungated = sensitivity_table(root, synthetic_config(gate_override=None), predictions)
    assert set(ungated.loc[ungated["selected"], "policy"]) == {"mlp"}
    off_grid = sensitivity_table(root, config, predictions, r_calm_values=(0.2,), f_values=(0.5,))
    assert not off_grid["is_team_choice"].any()


def test_refuses_test_period_predictions_and_missing_oof(synthetic_run):
    """Test-period predictions and missing training OOF files are refused."""
    from team8_volatility.pnl_sensitivity import sensitivity_table

    root, predictions = synthetic_run
    leaked = predictions.copy()
    leaked.loc[leaked.index[-1], "Date"] = "2020-01-02"
    with pytest.raises(ValueError, match="validation period"):
        sensitivity_table(root, synthetic_config(), leaked, r_calm_values=(0.0,), f_values=(0.71,))
    (root / "artifacts/models/mlp_oof_train.parquet").unlink()
    with pytest.raises(FileNotFoundError, match="mlp_oof_train"):
        sensitivity_table(root, synthetic_config(), predictions, r_calm_values=(0.0,), f_values=(0.71,))


def test_team_point_reproduces_saved_validation_comparison():
    """At the team inputs the saved validation comparison and best model are reproduced exactly."""
    from team8_volatility.config import config_hash, find_project_root, load_config
    from team8_volatility.pnl_sensitivity import sensitivity_table

    root = find_project_root(Path(__file__).resolve().parent)
    run_path = root / "reports/metrics/models_run.json"
    if not (root / "artifacts/models").is_dir() or not (root / "reports/tables").is_dir() or not run_path.is_file():
        pytest.skip("artifacts/models or reports/ are absent; run `make models` to enable this check")
    config = load_config(root / "config.yaml")
    run = json.loads(run_path.read_text())
    if run.get("config_sha256") != config_hash(config):
        pytest.skip("reports/ were produced from a different config.yaml; rerun `make models`")
    predictions = pd.read_csv(root / "reports/tables/validation_predictions.csv")
    team = {(p["defensive_flow_retained_calm"], p["defensive_inventory_fraction"])
            for p in config["pnl"]["scenarios"].values()}
    assert len(team) == 1
    (r_calm, f), = team
    table = sensitivity_table(root, config, predictions, r_calm_values=(r_calm,), f_values=(f,))
    assert table["is_team_choice"].all()
    saved = pd.read_csv(root / "reports/tables/model_comparison_validation.csv")
    merged = saved.merge(table, left_on=["model", "scenario"], right_on=["policy", "scenario"],
                         suffixes=("_saved", "_new"), validate="one_to_one")
    assert len(saved) == len(table) == len(merged) == 21
    np.testing.assert_allclose(merged["threshold_new"], merged["threshold_saved"], rtol=0, atol=1e-9)
    np.testing.assert_allclose(merged["expected_daily_profit_new"], merged["expected_daily_profit_saved"],
                               rtol=0, atol=1e-9)
    selected = table.loc[table["selected"], "policy"].tolist()
    assert selected == [run["best_model"]]
