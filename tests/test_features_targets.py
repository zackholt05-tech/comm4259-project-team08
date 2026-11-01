import numpy as np
import pandas as pd
import pytest
from pandas.testing import assert_frame_equal, assert_series_equal


def test_features_are_invariant_to_future_rows_and_future_shocks(aligned_fixture):
    from team8_volatility.features import FEATURES, build_features

    full = build_features(aligned_fixture)
    assert tuple(full.columns) == FEATURES
    assert len(FEATURES) == 15
    assert_frame_equal(full.iloc[:450], build_features(aligned_fixture.iloc[:450]))
    shocked = aligned_fixture.copy()
    shocked.iloc[450:] *= 7
    assert_frame_equal(full.iloc[:450], build_features(shocked).iloc[:450])
    assert full.iloc[:199]["Dist_MA200"].isna().all()
    assert np.isfinite(full.iloc[199:].to_numpy()).all()


def test_feature_definitions_have_hand_checked_values():
    from team8_volatility.features import build_features

    dates = pd.bdate_range("2020-01-01", periods=205)
    frame = pd.DataFrame(
        {"SPX_Close": np.arange(1, 206, dtype=float), "SPX_Volume": 100.0,
         "VIX": np.arange(205, dtype=float), "USD": 100.0, "DGS10": 2.0,
         "T10Y2Y": 1.0, "BAA10Y": 3.0, "DFF": 0.5, "DCOILWTICO": 10.0},
        index=dates,
    )
    last = build_features(frame).iloc[-1]
    assert last["SPX_Ret_5d"] == pytest.approx(np.log(205 / 200))
    assert last["Dist_MA200"] == pytest.approx(100 * (205 / 105.5 - 1))
    assert last["VIX_Chg_5d"] == 5
    assert last["SPX_Volume_Chg"] == 0


def test_oil_negative_and_zero_prices_do_not_create_infinities(aligned_fixture):
    from team8_volatility.features import build_features

    frame = aligned_fixture.copy()
    frame.iloc[300, frame.columns.get_loc("DCOILWTICO")] = -10
    frame.iloc[[320, 325], frame.columns.get_loc("DCOILWTICO")] = 0
    frame.iloc[400:420, frame.columns.get_loc("SPX_Volume")] = 0
    features = build_features(frame)
    assert features.iloc[300]["Oil_Ret_5d"] == -2
    assert pd.isna(features.iloc[325]["Oil_Ret_5d"])
    assert pd.isna(features.iloc[419]["SPX_Volume_Chg"])
    assert not np.isinf(features.to_numpy()).any()


def test_forward_targets_exclude_t_and_require_the_entire_horizon():
    from team8_volatility.targets import forward_outcomes

    close = pd.Series([100, 100, 90, 99, 105, 104], index=pd.bdate_range("2020-01-01", periods=6))
    out = forward_outcomes(close, horizon=3)
    expected = np.std([0, np.log(0.9), np.log(1.1)], ddof=1) * np.sqrt(252)
    assert out.iloc[0]["Forward_Vol"] == pytest.approx(expected)
    assert out.iloc[0]["Stress_Event"] == 1
    assert out.iloc[2]["Stress_Event"] == 0
    assert out.iloc[-3:]["Forward_Vol"].isna().all()
    assert out.iloc[-3:]["Stress_Event"].isna().all()
    assert out.iloc[0]["Label_Start"] == close.index[1]
    assert out.iloc[0]["Label_End"] == close.index[3]


def test_target_cutoff_ignores_validation_test_and_uses_strict_comparison():
    from team8_volatility.targets import fit_target_threshold, label_events

    index = pd.bdate_range("2014-01-01", periods=8)
    outcomes = pd.DataFrame({"Forward_Vol": [1, 2, 3, 4, 100, 101, 102, np.nan]}, index=index)
    cutoff = fit_target_threshold(outcomes, index[:4], quantile=0.75)
    assert cutoff == 3.25
    outcomes.loc[index[4:], "Forward_Vol"] = 0.00001
    assert fit_target_threshold(outcomes, index[:4]) == cutoff
    labels = label_events(pd.Series([3.25, 3.26, np.nan]), cutoff)
    assert labels.iloc[0] == 0
    assert labels.iloc[1] == 1
    assert pd.isna(labels.iloc[2])


def test_purge_keeps_all_label_windows_inside_their_period():
    from team8_volatility.splits import assign_splits
    from team8_volatility.targets import forward_outcomes

    dates = pd.bdate_range("2014-10-01", "2020-03-31")
    out = forward_outcomes(pd.Series(100.0, index=dates))
    split = assign_splits(dates)
    assert (split.loc[dates < "2015-01-01"] == "purge").sum() == 20
    assert (split.loc[(dates >= "2015-01-01") & (dates < "2020-01-01")] == "purge").sum() == 20
    assert out.loc[split == "train", "Label_End"].max() < pd.Timestamp("2015-01-01")
    assert out.loc[split == "validation", "Label_End"].max() < pd.Timestamp("2020-01-01")
    assert_series_equal(split, assign_splits(dates), check_names=False)


def test_cv_checks_label_dates_and_purges_heldout_tail():
    from team8_volatility.splits import purged_folds

    # Irregular dates catch accidental use of calendar-day offsets.
    dates = pd.bdate_range("2000-01-01", periods=180).delete([30, 31])
    end = pd.Series(dates, index=dates).shift(-20)
    for train, valid in purged_folds(dates, end, n_splits=3, gap=20):
        assert end.iloc[train].max() < dates[valid[0]]
        assert end.iloc[valid].max() <= dates[valid[-1] + 20]
        assert not end.iloc[valid].isna().any()
