import json
from pathlib import Path

import pandas as pd
import pytest


def test_processing_keeps_18_column_view_and_audits_separate(aligned_fixture, tmp_path):
    from team8_volatility.config import load_config
    from team8_volatility.features import FEATURES
    from team8_volatility.workflow import prepare_dataset

    config = load_config(Path("config.yaml"))
    config["regimes"].update(candidates=[2], n_init=2, gmm_n_init=1, silhouette_sample=100)
    # This integration fixture covers all three fixed chronological splits.
    frame = aligned_fixture.copy()
    frame.index = pd.DatetimeIndex(
        list(pd.bdate_range("2013-01-02", periods=400))
        + list(pd.bdate_range("2015-01-02", periods=200))
        + list(pd.bdate_range("2020-01-02", periods=200)), name="Date"
    )
    modeling, audit, summary = prepare_dataset(frame, config, tmp_path)
    assert len(modeling.reset_index().columns) == 18
    assert list(modeling.columns) == [*FEATURES, "Regime_Cluster", "High_Vol_Event"]
    assert set(audit["Split"]) == {"train", "validation", "test"}
    assert "Forward_Vol" not in modeling
    assert modeling.index.max() == frame.index[-21]
    assert summary["excluded"]["warmup"] == 199
    assert summary["excluded"]["purge"] == 40
    assert summary["excluded"]["incomplete_label"] == 20


def test_final_test_lock_requires_a_frozen_manifest_and_refuses_second_scoring(tmp_path):
    from team8_volatility.evaluation import score_frozen_once

    with pytest.raises(ValueError, match="frozen"):
        score_frozen_once(tmp_path, {}, lambda: {"result": 1})
    frozen = {"dataset_sha256": "abc", "config_sha256": "def", "dependencies_sha256": "ghi",
              "models": {"logistic": {"sha256": "jkl", "threshold": 0.3}}}
    report = score_frozen_once(tmp_path, frozen, lambda: {"result": 1})
    assert report["result"] == 1
    with pytest.raises(FileExistsError):
        score_frozen_once(tmp_path, frozen, lambda: pytest.fail("test scored twice"))
    assert json.loads((tmp_path / "test_scoring_ledger.json").read_text())["status"] == "complete"
