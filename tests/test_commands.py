import json
from pathlib import Path

import pandas as pd
import pytest


def test_cached_acquisition_is_offline_and_checks_usd_start(tmp_path):
    from team8_volatility.commands import acquire_data
    from team8_volatility.config import load_config
    from team8_volatility.data.cache import save_snapshot

    config = load_config(Path("config.yaml"))
    dates = pd.bdate_range("1990-01-02", "1990-01-05", name="Date")
    sources = {"SPX": pd.DataFrame({"Close": [100., 101., 102., 103.], "Volume": 10.}, index=dates)}
    for name in ["VIX", "USD"]:
        sources[name] = pd.DataFrame({"Close": 20.}, index=dates)
    for name in config["data"]["fred"]:
        sources[name] = pd.DataFrame({"Value": 2.}, index=dates)
    metadata = {name: {"source": "fixture", "ticker": config["data"]["yahoo"].get(name), "series": name}
                for name in sources}
    save_snapshot(tmp_path / "data/raw", sources, metadata, "1990-01-02", "1990-01-05")
    frame, summary = acquire_data(tmp_path, config)
    assert len(frame) == 4
    assert summary["cache_reused"] is True
    assert pd.isna(frame.iloc[0]["USD"])
    changed = json.loads(json.dumps(config))
    changed["data"]["yahoo"]["USD"] = "DIFFERENT-TICKER"
    with pytest.raises(ValueError, match="identity"):
        acquire_data(tmp_path, changed)
    sources["USD"] = sources["USD"].iloc[1:]
    save_snapshot(tmp_path / "data/raw", sources, metadata, "1990-01-02", "1990-01-05")
    with pytest.raises(ValueError, match="shorten.*drop.*alternative"):
        acquire_data(tmp_path, config)


def test_loaded_features_reject_stale_configuration_and_modified_data(aligned_fixture, tmp_path):
    from team8_volatility.commands import load_modeling
    from team8_volatility.config import load_config
    from team8_volatility.workflow import prepare_dataset

    config = load_config(Path("config.yaml"))
    config["regimes"].update(candidates=[2], n_init=2, gmm_n_init=1, silhouette_sample=100)
    # The production loader must refuse mixing outputs from different configurations.
    frame = aligned_fixture.copy()
    frame.index = pd.DatetimeIndex(
        list(pd.bdate_range("2013-01-02", periods=400))
        + list(pd.bdate_range("2015-01-02", periods=200))
        + list(pd.bdate_range("2020-01-02", periods=200)), name="Date"
    )
    prepare_dataset(frame, config, tmp_path)
    modeling, _ = load_modeling(tmp_path, config)
    assert len(modeling) > 0
    changed = json.loads(json.dumps(config))
    changed["data"]["lags"]["USD"] = 3
    with pytest.raises(ValueError, match="configuration"):
        load_modeling(tmp_path, changed)
    modeling.iloc[:1].to_parquet(tmp_path / "data/prepared/modeling.parquet")
    with pytest.raises(ValueError, match="checksum"):
        load_modeling(tmp_path, config)


def test_project_root_discovery_supports_notebook_working_directory(tmp_path):
    from team8_volatility.config import find_project_root

    (tmp_path / "config.yaml").write_text("{}")
    (tmp_path / "pyproject.toml").write_text("")
    nested = tmp_path / "notebooks"
    nested.mkdir()
    assert find_project_root(nested) == tmp_path
    with pytest.raises(ValueError):
        find_project_root(tmp_path.parent / "unrelated")


def test_fixture_baseline_produces_validation_and_keeps_real_test_locked(aligned_fixture, tmp_path):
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
    result = run_baseline(tmp_path, config)
    assert result["evaluation_split"] == "validation"
    assert result["test_scored"] is False
    assert result["logistic"]["rows"] == 180
    assert set(result) >= {"vix_rule", "always_normal", "always_defensive"}
    assert (tmp_path / "artifacts/baseline_run.json").exists()
    assert not (tmp_path / "artifacts/final_test/test_scoring_ledger.json").exists()




def test_reports_reject_refreshed_features_until_baseline_is_rerun(analyzed_fixture):
    from team8_volatility.commands import validate_report_inputs
    from team8_volatility.workflow import prepare_dataset

    root, config, frame = analyzed_fixture
    validate_report_inputs(root, config)
    changed = json.loads(json.dumps(config))
    changed["models"]["logistic"]["C"] = 2
    prepare_dataset(frame, changed, root)
    with pytest.raises(ValueError, match="baseline"):
        validate_report_inputs(root, changed)


def test_reports_reject_modified_metrics_and_regime_tables(analyzed_fixture):
    from team8_volatility.commands import validate_report_inputs

    root, config, _ = analyzed_fixture
    table = root / "reports/tables/kmeans_selection.csv"
    original = table.read_bytes()
    table.write_text("k,inertia,silhouette\n2,0,1\n")
    with pytest.raises(ValueError, match="checksum"):
        validate_report_inputs(root, config)
    table.write_bytes(original)
    (root / "reports/metrics/validation_metrics.json").write_text("{}")
    with pytest.raises(ValueError, match="checksum"):
        validate_report_inputs(root, config)


def test_freeze_and_scoring_reject_source_runtime_changes_before_ledger(analyzed_fixture, monkeypatch):
    from team8_volatility import commands

    root, config, _ = analyzed_fixture
    run_path = root / "artifacts/baseline_run.json"
    original_source = commands.source_fingerprint()
    monkeypatch.setattr(commands, "source_fingerprint", lambda: "modified-source")
    with pytest.raises(ValueError, match="source"):
        commands.freeze_evaluation(root, config, [run_path])
    monkeypatch.setattr(commands, "source_fingerprint", lambda: original_source)
    commands.freeze_evaluation(root, config, [run_path])
    monkeypatch.setattr(commands, "source_fingerprint", lambda: "modified-after-freeze")
    with pytest.raises(ValueError, match="source"):
        commands.score_test(root, config, root / "artifacts/frozen_evaluation.json")
    monkeypatch.setattr(commands, "source_fingerprint", lambda: original_source)
    monkeypatch.setattr(commands, "runtime_fingerprint", lambda: {"python": "changed-runtime"})
    with pytest.raises(ValueError, match="runtime"):
        commands.score_test(root, config, root / "artifacts/frozen_evaluation.json")
    assert not (root / "artifacts/final_test/test_scoring_ledger.json").exists()
