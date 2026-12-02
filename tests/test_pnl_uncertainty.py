"""Paired circular block bootstrap of the validation P&L gap: date alignment, reproducibility, constant case."""

import numpy as np
import pandas as pd
import pytest

CONFIG = {
    "project": {"seed": 42},
    "pnl": {"selection_scenario": "medium", "scenarios": {"low": {}, "medium": {}}},
    "splits": {"validation_start": "2015-01-01", "test_start": "2020-01-01", "purge": 20},
}


def daily_frame(dates, model_pnl, vix_pnl, seed=0) -> pd.DataFrame:
    """daily_pnl.csv-shaped rows for two scenarios and three policies, shuffled out of date order."""
    n = len(dates)
    labels = np.random.default_rng(seed).integers(0, 2, n)
    frames = []
    for scenario, offset in (("low", 1_000.0), ("medium", 0.0)):
        for policy, pnl in (("logistic", model_pnl), ("vix_rule", vix_pnl), ("always_normal", np.zeros(n))):
            frames.append(pd.DataFrame({
                "Date": dates.strftime("%Y-%m-%d"), "scenario": scenario, "policy": policy,
                "High_Vol_Event": labels, "defensive": 0, "pnl": np.asarray(pnl, dtype=float) + offset}))
    return pd.concat(frames, ignore_index=True).sample(frac=1, random_state=seed).reset_index(drop=True)


def random_frame(n=120, seed=1):
    rng = np.random.default_rng(seed)
    dates = pd.bdate_range("2015-01-02", periods=n)
    model, vix = rng.normal(500, 2_000, n), rng.normal(0, 2_000, n)
    return dates, model, vix, daily_frame(dates, model, vix, seed)


def test_paired_differences_align_by_date_not_row_order():
    from team8_volatility.pnl_uncertainty import paired_differences

    dates, model, vix, daily = random_frame()
    paired = paired_differences(daily, CONFIG, "medium", "logistic", "vix_rule")
    assert list(paired.columns) == ["Date", "model_pnl", "benchmark_pnl", "difference"]
    assert paired["Date"].tolist() == list(dates)  # sorted chronologically, one row per session
    np.testing.assert_allclose(paired["difference"], model - vix)  # other scenario/policies excluded


@pytest.mark.parametrize("damage, message", [
    (lambda d: d.drop(d.index[(d.policy == "vix_rule") & (d.scenario == "medium")][:1]), "not present for both"),
    (lambda d: pd.concat([d, d[(d.policy == "logistic") & (d.scenario == "medium")].iloc[:1]]), "duplicate dates"),
    (lambda d: d.assign(pnl=d.pnl.where(~((d.policy == "logistic") & (d.Date == "2015-01-05")), np.inf)),
     "nonfinite"),
    (lambda d: d.assign(pnl=d.pnl.where(~((d.policy == "vix_rule") & (d.Date == "2015-01-05")), np.nan)),
     "nonfinite"),
    (lambda d: d.assign(High_Vol_Event=d.High_Vol_Event.where(
        ~((d.policy == "vix_rule") & (d.Date == "2015-01-05")), 1 - d.High_Vol_Event)), "disagree"),
])
def test_paired_differences_reject_misaligned_or_bad_rows(damage, message):
    from team8_volatility.pnl_uncertainty import paired_differences

    *_, daily = random_frame()
    with pytest.raises(ValueError, match=message):
        paired_differences(damage(daily), CONFIG, "medium", "logistic", "vix_rule")


def test_paired_differences_reject_test_period_rows():
    from team8_volatility.pnl_uncertainty import bootstrap_table

    dates = pd.bdate_range("2019-12-02", periods=40)  # runs past test_start
    daily = daily_frame(dates, np.ones(40), np.zeros(40))
    with pytest.raises(ValueError, match="validation rows only"):
        bootstrap_table(daily, CONFIG, replicates=10, block_lengths=(5,))


def test_blocks_are_contiguous_wrap_around_and_cover_every_session_equally():
    from team8_volatility.pnl_uncertainty import block_indices, circular_block_means

    n, length = 23, 5
    starts = np.random.default_rng(0).integers(0, n, size=(50, -(-n // length)))
    assert (starts > n - length).any()  # some blocks run past the last session
    indices = block_indices(starts, length, n)
    assert indices.shape == (50, n) and indices.min() >= 0 and indices.max() <= n - 1
    for row, row_starts in zip(indices, starts, strict=True):
        for block, start in enumerate(row_starts):
            run = row[block * length:(block + 1) * length]
            np.testing.assert_array_equal(run, (start + np.arange(len(run))) % n)
    # Over all n possible starts, every session, the first and last included, is covered exactly `length` times.
    every_start = block_indices(np.arange(n)[:, None], length, n)  # one block per row
    assert np.bincount(every_start.ravel(), minlength=n).tolist() == [length] * n
    # A block as long as the series is a rotation of it, so every replicate has the original mean.
    values = np.arange(n, dtype=float)
    np.testing.assert_allclose(circular_block_means(values, n, 30, seed=7), values.mean())


def test_bootstrap_is_reproducible_for_a_fixed_seed(monkeypatch):
    import team8_volatility.pnl_uncertainty as module

    *_, daily = random_frame()
    first = module.bootstrap_table(daily, CONFIG, replicates=400)
    pd.testing.assert_frame_equal(first, module.bootstrap_table(daily.sample(frac=1, random_state=9), CONFIG,
                                                                 replicates=400))
    monkeypatch.setattr(module, "_CHUNK", 7)  # batching only limits memory; it must not change results
    pd.testing.assert_frame_equal(first, module.bootstrap_table(daily, CONFIG, replicates=400))
    other = module.bootstrap_table(daily, CONFIG, replicates=400, seed=43)
    assert not np.allclose(first["ci_lower_usd_per_day"], other["ci_lower_usd_per_day"])
    assert first["seed"].eq(42).all() and other["seed"].eq(43).all()
    assert (first["ci_lower_usd_per_day"] < first["ci_upper_usd_per_day"]).all()


def test_constant_difference_has_a_zero_width_interval_at_that_constant():
    from team8_volatility.pnl_uncertainty import COLUMNS, bootstrap_table

    n, gap = 120, 916.83
    dates = pd.bdate_range("2015-01-02", periods=n)
    vix = np.random.default_rng(2).normal(20_000, 50_000, n)
    table = bootstrap_table(daily_frame(dates, vix + gap, vix), CONFIG)
    assert list(table.columns) == list(COLUMNS)
    assert table["block_length"].tolist() == [20, 40, 60]
    assert table["replicates"].eq(10_000).all() and table["paired_sessions"].eq(n).all()
    assert (table["validation_start"].iloc[0], table["validation_end"].iloc[0]) == ("2015-01-02",
                                                                                    dates[-1].strftime("%Y-%m-%d"))
    for column in ("point_estimate_usd_per_day", "ci_lower_usd_per_day", "ci_upper_usd_per_day",
                   "bootstrap_mean_usd_per_day"):
        np.testing.assert_allclose(table[column], gap, rtol=1e-9)
    assert not table["interval_includes_zero"].any()
    zero = bootstrap_table(daily_frame(dates, vix, vix), CONFIG, replicates=50)
    assert zero["ci_lower_usd_per_day"].eq(0).all() and zero["ci_upper_usd_per_day"].eq(0).all()
    assert zero["interval_includes_zero"].all()


def test_comparisons_cover_each_scenario_and_benchmark_and_skip_the_model_itself():
    from team8_volatility.pnl_uncertainty import bootstrap_comparisons, bootstrap_table

    *_, daily = random_frame()
    table = bootstrap_comparisons(daily, CONFIG, "logistic", benchmarks=("vix_rule", "logistic", "always_normal"),
                                  block_lengths=(5, 10), replicates=200)
    keys = list(zip(table["scenario"], table["benchmark"], table["block_length"], strict=True))
    assert keys == [(s, b, length) for s in ("medium", "low") for b in ("vix_rule", "always_normal")
                    for length in (5, 10)]  # selection scenario first, then config order
    for scenario in ("medium", "low"):
        expected = bootstrap_table(daily, CONFIG, scenario, "logistic", "always_normal", (5, 10), 200)
        got = table[(table["scenario"] == scenario) & (table["benchmark"] == "always_normal")]
        pd.testing.assert_frame_equal(got.reset_index(drop=True), expected)


def test_distribution_is_the_resampled_means_behind_the_table_row():
    from team8_volatility.pnl_uncertainty import bootstrap_distribution, bootstrap_table

    *_, daily = random_frame()
    row = bootstrap_table(daily, CONFIG, block_lengths=(10,), replicates=500).iloc[0]
    dist = bootstrap_distribution(daily, CONFIG, "logistic", block_length=10, replicates=500)
    assert len(dist) == 500 and dist["replicate"].tolist() == list(range(1, 501))
    means = dist["mean_difference_usd_per_day"]
    np.testing.assert_allclose(np.percentile(means, [2.5, 97.5]),
                               [row["ci_lower_usd_per_day"], row["ci_upper_usd_per_day"]])
    np.testing.assert_allclose(means.mean(), row["bootstrap_mean_usd_per_day"])
