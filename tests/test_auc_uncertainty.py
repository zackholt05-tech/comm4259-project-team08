"""Paired circular block bootstrap of a validation ROC AUC gap: tie handling, pairing, validation window."""

import numpy as np
import pandas as pd
import pytest
from sklearn.metrics import roc_auc_score

CONFIG = {"project": {"seed": 42}, "splits": {"validation_start": "2015-01-01", "test_start": "2020-01-01"}}


def predictions_frame(n=150, seed=3, start="2015-01-02") -> pd.DataFrame:
    """validation_predictions.csv-shaped rows, shuffled out of date order; VIX levels rounded to force ties."""
    rng = np.random.default_rng(seed)
    labels = (rng.random(n) < 0.25).astype(int)
    frame = pd.DataFrame({
        "Date": pd.bdate_range(start, periods=n).strftime("%Y-%m-%d"), "High_Vol_Event": labels,
        "VIX_Level": np.round(15 + 6 * labels + rng.normal(0, 4, n)),
        "prob_logistic": 1 / (1 + np.exp(-(labels + rng.normal(0, 1, n)))),
        "prob_random_forest": 1 / (1 + np.exp(-(labels + rng.normal(0, 1, n)))),
    })
    return frame.sample(frac=1, random_state=seed).reset_index(drop=True)


def test_weighted_auc_matches_sklearn_with_ties_and_repeated_sessions():
    from team8_volatility.auc_uncertainty import weighted_auc

    frame = predictions_frame()
    y, vix = frame["High_Vol_Event"].to_numpy(), frame["VIX_Level"].to_numpy()
    assert frame["VIX_Level"].duplicated().any()
    np.testing.assert_allclose(weighted_auc(vix, y, np.ones(len(y))), [roc_auc_score(y, vix)])
    counts = np.random.default_rng(0).integers(0, 4, size=(3, len(y)))  # a session drawn k times counts k times
    expected = [roc_auc_score(np.repeat(y, c), np.repeat(vix, c)) for c in counts]
    np.testing.assert_allclose(weighted_auc(vix, y, counts), expected)
    with pytest.raises(ValueError, match="only one class"):
        weighted_auc(vix, y, np.where(y == 1, 0, 1))


def test_auc_table_point_estimates_match_sklearn_and_are_reproducible():
    from team8_volatility.auc_uncertainty import COLUMNS, auc_bootstrap_table

    frame = predictions_frame()
    table = auc_bootstrap_table(frame, CONFIG, "logistic", block_lengths=(10, 20), replicates=300)
    assert list(table.columns) == list(COLUMNS)
    assert list(zip(table["benchmark"], table["block_length"], strict=True)) == [
        ("random_forest", 10), ("random_forest", 20), ("vix_rule", 10), ("vix_rule", 20)]
    y = frame["High_Vol_Event"]
    np.testing.assert_allclose(table["model_auc"], roc_auc_score(y, frame["prob_logistic"]))
    for benchmark, column in (("random_forest", "prob_random_forest"), ("vix_rule", "VIX_Level")):
        rows = table[table["benchmark"] == benchmark]
        np.testing.assert_allclose(rows["benchmark_auc"], roc_auc_score(y, frame[column]))
    np.testing.assert_allclose(table["point_estimate_auc_difference"], table["model_auc"] - table["benchmark_auc"])
    assert (table["ci_lower_auc_difference"] < table["ci_upper_auc_difference"]).all()
    assert table["sessions"].eq(150).all() and table["high_vol_sessions"].eq(int(y.sum())).all()
    shuffled = auc_bootstrap_table(frame.sample(frac=1, random_state=5), CONFIG, "logistic",
                                   block_lengths=(10, 20), replicates=300)
    pd.testing.assert_frame_equal(table, shuffled)


def test_identical_scorers_have_a_zero_width_interval():
    from team8_volatility.auc_uncertainty import auc_bootstrap_table

    frame = predictions_frame().assign(prob_random_forest=lambda d: d["prob_logistic"])
    table = auc_bootstrap_table(frame, CONFIG, "logistic", benchmarks=("random_forest", "logistic"),
                                block_lengths=(10,), replicates=100)
    assert table["benchmark"].tolist() == ["random_forest"]  # the model is never its own benchmark
    for column in ("point_estimate_auc_difference", "ci_lower_auc_difference", "ci_upper_auc_difference"):
        assert table[column].iloc[0] == 0
    assert table["interval_includes_zero"].iloc[0]


@pytest.mark.parametrize("damage, message", [
    (lambda d: predictions_frame(start="2019-11-01"), "validation rows only"),  # runs past test_start
    (lambda d: pd.concat([d, d.iloc[:1]]), "duplicate dates"),
    (lambda d: d.assign(VIX_Level=d["VIX_Level"].where(d.index != 3, np.nan)), "nonfinite"),
    (lambda d: d.assign(High_Vol_Event=d["High_Vol_Event"].where(d.index != 3, 2)), "0 or 1"),
    (lambda d: d.drop(columns="prob_random_forest"), "missing columns"),
])
def test_auc_bootstrap_rejects_bad_or_out_of_window_rows(damage, message):
    from team8_volatility.auc_uncertainty import auc_bootstrap_table

    with pytest.raises(ValueError, match=message):
        auc_bootstrap_table(damage(predictions_frame()), CONFIG, "logistic", block_lengths=(10,), replicates=20)
