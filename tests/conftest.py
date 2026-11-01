from pathlib import Path

import numpy as np
import pandas as pd
import pytest


@pytest.fixture
def aligned_fixture():
    dates = pd.bdate_range("2013-01-02", periods=800, name="Date")
    x = np.arange(len(dates))
    returns = 0.0002 + (0.004 + 0.015 * ((x // 45) % 2)) * np.sin(x * 1.7)
    close = 100 * np.exp(np.cumsum(returns))
    return pd.DataFrame(
        {
            "SPX_Close": close,
            "SPX_Volume": 1_000_000 + 30_000 * np.cos(x / 11),
            "VIX": 17 + 5 * np.sin(x / 18),
            "USD": 90 * np.exp(0.01 * np.sin(x / 40)),
            "DGS10": 3 + 0.5 * np.sin(x / 50),
            "T10Y2Y": 1 + np.cos(x / 120),
            "BAA10Y": 2 + 0.2 * np.cos(x / 30),
            "DFF": 0.5 + x / 1000,
            "DCOILWTICO": 55 + 10 * np.sin(x / 25),
        },
        index=dates,
    )


@pytest.fixture
def analyzed_fixture(aligned_fixture, tmp_path):
    from team8_volatility.commands import run_baseline
    from team8_volatility.config import load_config
    from team8_volatility.workflow import prepare_dataset

    config = load_config(Path("config.yaml"))
    config["regimes"].update(candidates=[2], n_init=2, gmm_n_init=1, silhouette_sample=100)
    config["cv"]["n_splits"] = 3
    config["evaluation"]["permutation_repeats"] = 1
    frame = aligned_fixture.copy()
    frame.index = pd.DatetimeIndex(
        list(pd.bdate_range("2013-01-02", periods=400))
        + list(pd.bdate_range("2015-01-02", periods=200))
        + list(pd.bdate_range("2020-01-02", periods=200)), name="Date"
    )
    (tmp_path / "requirements.txt").write_text("fixture dependencies")
    prepare_dataset(frame, config, tmp_path)
    run_baseline(tmp_path, config)
    return tmp_path, config, frame
