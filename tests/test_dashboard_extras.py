"""Dashboard extras: persona validation, latest-signal integrity and daily P&L consistency."""

import joblib
import numpy as np
import pandas as pd
import pytest
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

from team8_volatility.data.cache import sha256
from team8_volatility.features import FEATURES

MEDIUM = {
    "daily_volume_usd": 50_000_000, "half_spread_bps": 0.5, "defensive_spread_multiplier": 1.5,
    "defensive_flow_retained_calm": 0.4, "defensive_flow_retained_turbulent": 0.4,
    "inventory_usd": 2_000_000, "defensive_inventory_fraction": 0.5,
    "calm_adverse_move_pct": 0.05, "turbulent_adverse_move_pct": 0.5,
}
CONFIG = {
    "pnl": {"scenarios": {"low": {**MEDIUM, "turbulent_adverse_move_pct": 0.3}, "medium": MEDIUM,
                          "high": {**MEDIUM, "turbulent_adverse_move_pct": 0.9}}},
    "splits": {"validation_start": "2015-01-01", "test_start": "2020-01-01", "purge": 20},
}


def feature_frame(dates, seed=0) -> pd.DataFrame:
    """Synthetic 15-feature frame with a Date index and a VIX-like VIX_Level."""
    rng = np.random.default_rng(seed)
    frame = pd.DataFrame(rng.normal(size=(len(dates), len(FEATURES))), index=dates, columns=list(FEATURES))
    frame["VIX_Level"] = 18 + 4 * rng.standard_normal(len(dates))
    return frame.rename_axis("Date")


def signal_fixture(tmp_path):
    """A tiny fitted pipeline, its run record and 12 unlabeled latest sessions under tmp_path."""
    train = feature_frame(pd.bdate_range("2010-01-04", periods=200), seed=1)
    y = (train["VIX_Level"] + train["SPX_Ret_1d"] > 19).astype(int)
    model = make_pipeline(StandardScaler(), LogisticRegression()).fit(train, y)
    model_path = tmp_path / "artifacts/models/logistic.joblib"
    model_path.parent.mkdir(parents=True)
    joblib.dump(model, model_path)
    latest = feature_frame(pd.bdate_range("2026-09-21", periods=12), seed=2)
    (tmp_path / "data/prepared").mkdir(parents=True)
    latest.to_parquet(tmp_path / "data/prepared/latest_features.parquet")
    scenarios = CONFIG["pnl"]["scenarios"]
    run = {"best_model": "logistic", "selection_scenario": "medium",
           "models": {"logistic": {"model_path": "artifacts/models/logistic.joblib", "sha256": sha256(model_path),
                                   "thresholds": {s: {"threshold": 0.5} for s in scenarios}}},
           "vix_thresholds": {s: {"threshold": 19.0} for s in scenarios}}
    return run, model, latest


def write_personas(path, clusters):
    """Write a persona CSV whose descriptions contain commas, like the real one."""
    pd.DataFrame({"Regime_Cluster": clusters, "Persona": [f"Persona {c}" for c in clusters],
                  "Description": [f"VIX {c}.5, credit spread 2.1; quote normally" for c in clusters]}
                 ).to_csv(path, index=False)


def test_regime_personas_sorted_and_must_match_profile_regimes(tmp_path):
    from team8_volatility.dashboard_extras import regime_personas

    path = tmp_path / "personas.csv"
    profiles = pd.DataFrame({"Regime_Cluster": [0, 1, 2], "count": [5, 6, 7]})
    write_personas(path, [2, 0, 1])
    table = regime_personas(path, profiles)
    assert list(table.columns) == ["Regime_Cluster", "Persona", "Description"]
    assert table["Regime_Cluster"].tolist() == [0, 1, 2] and table["Regime_Cluster"].dtype.kind == "i"
    assert table.loc[0, "Description"] == "VIX 0.5, credit spread 2.1; quote normally"

    write_personas(path, [0, 1])
    with pytest.raises(ValueError, match="do not match"):
        regime_personas(path, profiles)
    write_personas(path, [0, 1, 2, 3])
    with pytest.raises(ValueError, match="do not match"):
        regime_personas(path, profiles)
    write_personas(path, [0, 1, 1, 2])
    with pytest.raises(ValueError, match="exactly one"):
        regime_personas(path, profiles)
    pd.DataFrame({"Regime_Cluster": [0, 1, 2], "Persona": ["a", "b", "c"]}).to_csv(path, index=False)
    with pytest.raises(ValueError, match="exactly the columns"):
        regime_personas(path, profiles)


def test_latest_signal_rejects_checksum_mismatch_missing_model_and_empty_features(tmp_path):
    from team8_volatility.dashboard_extras import latest_signal

    run, _, latest = signal_fixture(tmp_path)
    tampered = {**run, "models": {"logistic": {**run["models"]["logistic"], "sha256": "0" * 64}}}
    with pytest.raises(ValueError, match="Checksum mismatch"):
        latest_signal(tmp_path, CONFIG, tampered)
    moved = {**run, "models": {"logistic": {**run["models"]["logistic"], "model_path": "artifacts/none.joblib"}}}
    with pytest.raises(ValueError, match="Missing model artifact"):
        latest_signal(tmp_path, CONFIG, moved)
    latest.iloc[:0].to_parquet(tmp_path / "data/prepared/latest_features.parquet")
    with pytest.raises(ValueError, match="no rows"):
        latest_signal(tmp_path, CONFIG, run)


def test_latest_signal_threshold_equality_uses_policy_row_operator(tmp_path):
    from team8_volatility.dashboard_extras import latest_signal
    from team8_volatility.model_selection import policy_row

    run, _, latest = signal_fixture(tmp_path)
    # Score with the loaded artifact on the full frame, exactly as latest_signal does.
    loaded = joblib.load(tmp_path / run["models"]["logistic"]["model_path"])
    probability = loaded.predict_proba(latest.loc[:, list(FEATURES)])[:, 1]
    run["models"]["logistic"]["thresholds"]["medium"]["threshold"] = float(probability[4])
    run["vix_thresholds"]["medium"]["threshold"] = float(latest["VIX_Level"].iloc[7])

    signal = latest_signal(tmp_path, CONFIG, run)
    assert list(signal.columns) == ["Date", "policy", "scenario", "score", "threshold", "defensive"]
    assert len(signal) == len(latest) * 3 * 2
    assert signal.equals(signal.sort_values(["Date", "scenario", "policy"]).reset_index(drop=True))
    assert signal["Date"].iloc[0] == "2026-09-21" and set(signal["policy"]) == {"logistic", "vix_rule"}

    medium = signal[signal["scenario"] == "medium"]
    model = medium[medium["policy"] == "logistic"].set_index("Date")
    vix = medium[medium["policy"] == "vix_rule"].set_index("Date")
    day_model, day_vix = latest.index[4].strftime("%Y-%m-%d"), latest.index[7].strftime("%Y-%m-%d")
    assert model.loc[day_model, "score"] == model.loc[day_model, "threshold"]
    assert model.loc[day_model, "defensive"] == 1 and vix.loc[day_vix, "defensive"] == 1
    np.testing.assert_allclose(model["score"].to_numpy(), probability)

    y = np.tile([0, 1], len(latest) // 2)  # policy_row needs both classes for its AUC
    for frame, scores in ((model, probability), (vix, latest["VIX_Level"].to_numpy())):
        reference = policy_row("x", "medium", y, scores, frame["threshold"].iloc[0], MEDIUM)
        assert frame["defensive"].sum() == reference["tp"] + reference["fp"]
        assert frame["defensive"].mean() == pytest.approx(reference["defensive_rate"])


def prediction_frame(dates, seed=3) -> pd.DataFrame:
    """Synthetic validation predictions with both classes and four model probabilities."""
    rng = np.random.default_rng(seed)
    frame = pd.DataFrame({"Date": dates.strftime("%Y-%m-%d"), "High_Vol_Event": rng.integers(0, 2, len(dates)),
                          "VIX_Level": 18 + 5 * rng.standard_normal(len(dates))})
    for name in ("logistic", "decision_tree", "random_forest", "mlp"):
        frame[f"prob_{name}"] = rng.uniform(size=len(dates))
    return frame


def pnl_run(predictions) -> dict:
    """Run record whose medium thresholds equal one observed probability per model."""
    scenarios = CONFIG["pnl"]["scenarios"]
    models = {name: {"thresholds": {s: {"threshold": float(predictions[f"prob_{name}"].iloc[3]) if s == "medium"
                                        else 0.2 + 0.2 * i} for i, s in enumerate(scenarios)}}
              for name in ("logistic", "decision_tree", "random_forest", "mlp")}
    return {"models": models, "vix_thresholds": {s: {"threshold": 17.0 + i} for i, s in enumerate(scenarios)}}


def test_daily_pnl_means_match_expected_daily_profit(tmp_path):
    from team8_volatility.dashboard_extras import POLICIES, daily_pnl
    from team8_volatility.pnl import daily_profit_cells, expected_daily_profit

    predictions = prediction_frame(pd.bdate_range("2015-01-02", periods=60))
    run = pnl_run(predictions)
    table = daily_pnl(predictions, run, CONFIG)
    assert list(table.columns) == ["Date", "scenario", "policy", "High_Vol_Event", "defensive", "pnl"]
    assert len(table) == len(predictions) * len(CONFIG["pnl"]["scenarios"]) * len(POLICIES)
    for (scenario, policy), group in table.groupby(["scenario", "policy"]):
        params = CONFIG["pnl"]["scenarios"][scenario]
        assert group["pnl"].mean() == pytest.approx(
            expected_daily_profit(group["High_Vol_Event"], group["defensive"], params), rel=1e-12)
        if policy in ("always_normal", "always_defensive"):
            assert group["defensive"].eq(int(policy == "always_defensive")).all()
        else:
            column = "VIX_Level" if policy == "vix_rule" else f"prob_{policy}"
            threshold = (run["vix_thresholds"] if policy == "vix_rule" else run["models"][policy]["thresholds"])
            expected = (predictions[column] >= threshold[scenario]["threshold"]).astype(int)
            assert group["defensive"].tolist() == expected.tolist()
    medium = table[(table["scenario"] == "medium") & (table["policy"] == "logistic")].reset_index(drop=True)
    assert medium.loc[3, "defensive"] == 1  # score equal to threshold is defensive
    cells = daily_profit_cells(MEDIUM)
    row = medium.loc[3]
    assert row["pnl"] == (cells["TP"] if row["High_Vol_Event"] == 1 else cells["FP"])


def test_daily_pnl_rejects_test_period_and_missing_labels():
    from team8_volatility.dashboard_extras import daily_pnl

    test_rows = prediction_frame(pd.bdate_range("2019-12-20", periods=20))
    with pytest.raises(ValueError, match="validation rows only"):
        daily_pnl(test_rows, pnl_run(test_rows), CONFIG)
    unlabeled = prediction_frame(pd.bdate_range("2016-01-04", periods=20)).astype({"High_Vol_Event": float})
    unlabeled.loc[2, "High_Vol_Event"] = np.nan
    with pytest.raises(ValueError, match="no missing"):
        daily_pnl(unlabeled, pnl_run(unlabeled), CONFIG)
