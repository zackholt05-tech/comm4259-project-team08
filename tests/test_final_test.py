"""Tuned-run freeze and once-only P&L test scoring, end to end on synthetic fixtures only."""

import json

import joblib
import numpy as np
import pandas as pd
import pytest


@pytest.fixture
def tuned_fixture(analyzed_fixture):
    """The analyzed fixture plus a tuned model run and a stand-in raw snapshot, all under tmp_path."""
    from team8_volatility.config import write_json
    from team8_volatility.data.cache import sha256
    from team8_volatility.model_selection import run_models
    from team8_volatility.workflow import prepare_dataset

    root, config, frame = analyzed_fixture
    config["models"]["tuning"] = {"logistic": {"C": [0.1, 1.0]}, "decision_tree": {"max_depth": [3]},
                                  "random_forest": {"max_depth": [3]}, "mlp": {"alpha": [0.01]}}
    config["models"]["random_forest"].update(n_estimators=10, n_jobs=1)
    config["models"]["mlp"].update(max_iter=50)
    prepare_dataset(frame, config, root)
    run_models(root, config)
    snapshot = root / "data/raw/fixture/manifest.json"
    snapshot.parent.mkdir(parents=True)
    snapshot.write_text('{"fixture": true}\n')
    (root / "data/raw/latest.json").write_text(json.dumps({"manifest": "fixture/manifest.json"}))
    write_json(root / "reports/metrics/data_summary.json",
               {"manifest": "data/raw/fixture/manifest.json", "manifest_sha256": sha256(snapshot)})
    return root, config


def test_freeze_then_score_once_reports_pnl_and_interval(tuned_fixture):
    from team8_volatility.commands import load_modeling
    from team8_volatility.features import FEATURES
    from team8_volatility.final_test import (
        FROZEN,
        LEDGER,
        RESULTS,
        freeze_tuned_run,
        score_tuned_test,
    )
    from team8_volatility.pnl import expected_daily_profit

    root, config = tuned_fixture
    frozen = freeze_tuned_run(root, config)
    run = json.loads((root / "reports/metrics/models_run.json").read_text())
    best = run["best_model"]
    assert frozen["scenarios"] == ["medium", "low", "high"]
    assert frozen["models"][best]["thresholds"]["medium"] == run["models"][best]["thresholds"]["medium"]["threshold"]
    assert frozen["vix_thresholds"]["high"] == run["vix_thresholds"]["high"]["threshold"]
    with pytest.raises(FileExistsError):  # one freeze only
        freeze_tuned_run(root, config)
    with pytest.raises(ValueError, match="confirm-final"):
        score_tuned_test(root, config, root / FROZEN)
    assert not (root / LEDGER).exists()

    result = score_tuned_test(root, config, root / FROZEN, confirm_final=True)
    ledger = json.loads((root / LEDGER).read_text())
    assert ledger["status"] == "complete"
    assert json.loads((root / "artifacts/final_test" / RESULTS).read_text()) == result

    modeling, audit = load_modeling(root, config)
    test = audit.index[audit["Split"] == "test"]
    y = modeling.loc[test, "High_Vol_Event"].astype(int).to_numpy()
    assert result["evaluation_split"] == "test" and result["sessions"] == len(test)
    assert result["high_vol_sessions"] == int(y.sum())
    probability = joblib.load(root / run["models"][best]["model_path"]).predict_proba(modeling.loc[test, list(FEATURES)])[:, 1]
    for scenario, params in config["pnl"]["scenarios"].items():
        policies = result["scenarios"][scenario]["policies"]
        action = (probability >= frozen["models"][best]["thresholds"][scenario]).astype(int)
        assert policies[best]["expected_daily_profit_usd"] == pytest.approx(expected_daily_profit(y, action, params))
        assert policies[best]["missed_warnings"] == int(((action == 0) & (y == 1)).sum())
        assert policies[best]["false_alarms"] == int(((action == 1) & (y == 0)).sum())
        for policy in policies.values():
            assert policy["missed_warnings"] + policy["warnings_caught"] == result["high_vol_sessions"]
        assert policies["always_defensive"]["missed_warnings"] == 0
    intervals = pd.DataFrame(result["pnl_gap_bootstrap"])
    assert list(intervals["scenario"].unique()) == ["medium", "low", "high"]
    assert sorted(intervals["block_length"].unique()) == [20, 40, 60]
    assert (intervals["ci_lower_usd_per_day"] <= intervals["ci_upper_usd_per_day"]).all()
    medium = result["scenarios"]["medium"]["policies"]
    gap = medium[best]["expected_daily_profit_usd"] - medium["vix_rule"]["expected_daily_profit_usd"]
    assert np.allclose(intervals.loc[intervals["scenario"] == "medium", "point_estimate_usd_per_day"], gap)

    with pytest.raises(ValueError, match="already been scored"):  # second attempt refused
        score_tuned_test(root, config, root / FROZEN, confirm_final=True)
    with pytest.raises(ValueError, match="already been scored"):
        freeze_tuned_run(root, config)


def test_stale_or_wrong_inputs_are_refused_before_the_ledger(tuned_fixture, monkeypatch):
    from team8_volatility import final_test
    from team8_volatility.final_test import FROZEN, LEDGER, RUN, freeze_tuned_run, score_tuned_test

    root, config = tuned_fixture
    run_path = root / RUN
    original = run_path.read_bytes()
    run_path.unlink()  # the legacy baseline_run.json still exists; it must not be used instead
    assert (root / "artifacts/baseline_run.json").exists()
    with pytest.raises(ValueError, match="make models"):
        freeze_tuned_run(root, config)
    run_path.write_bytes(original)

    table = root / "reports/tables/model_comparison_validation.csv"
    kept = table.read_bytes()
    table.write_text("changed\n")
    with pytest.raises(ValueError, match="changed"):
        freeze_tuned_run(root, config)
    table.write_bytes(kept)
    assert not (root / FROZEN).exists()

    freeze_tuned_run(root, config)
    monkeypatch.setattr(final_test, "source_fingerprint", lambda: "edited-after-freeze")
    with pytest.raises(ValueError, match="source_sha256 mismatch"):
        score_tuned_test(root, config, root / FROZEN, confirm_final=True)
    monkeypatch.undo()

    requirements = root / "requirements.txt"
    lock = requirements.read_bytes()
    requirements.write_text("different lock\n")
    with pytest.raises(ValueError, match="dependencies_sha256 mismatch"):
        score_tuned_test(root, config, root / FROZEN, confirm_final=True)
    requirements.write_bytes(lock)

    (root / "data/raw/latest.json").write_text(json.dumps({"manifest": "other/manifest.json"}))
    with pytest.raises(ValueError, match="different raw snapshots"):
        score_tuned_test(root, config, root / FROZEN, confirm_final=True)
    (root / "data/raw/latest.json").write_text(json.dumps({"manifest": "fixture/manifest.json"}))

    changed = json.loads(json.dumps(config))
    changed["pnl"]["scenarios"]["medium"]["inventory_usd"] *= 2
    with pytest.raises(ValueError, match="config_sha256 mismatch"):
        score_tuned_test(root, changed, root / FROZEN, confirm_final=True)

    legacy = root / "artifacts/frozen_evaluation.json"
    legacy.write_text(json.dumps({"models": {"logistic": {}}, "dataset_sha256": "x"}))
    with pytest.raises(ValueError, match="legacy baseline"):
        score_tuned_test(root, config, legacy, confirm_final=True)
    assert not (root / LEDGER).exists()


def test_one_ledger_blocks_the_other_path_in_both_orders(tuned_fixture):
    from team8_volatility import commands
    from team8_volatility.final_test import FROZEN, LEDGER, freeze_tuned_run, score_tuned_test

    root, config = tuned_fixture
    commands.run_baseline(root, config)  # the fixture changed model settings after its baseline run
    legacy = root / "artifacts/frozen_evaluation.json"
    commands.freeze_evaluation(root, config, [root / "artifacts/baseline_run.json"])
    freeze_tuned_run(root, config)
    score_tuned_test(root, config, root / FROZEN, confirm_final=True)
    with pytest.raises(FileExistsError):  # the legacy path cannot score after the tuned path
        commands.score_test(root, config, legacy)
    assert not (root / "artifacts/final_test/test_metrics.json").exists()

    (root / LEDGER).unlink()  # fixture only: reset to check the other order
    (root / FROZEN).unlink()
    commands.score_test(root, config, legacy)
    with pytest.raises(ValueError, match="already been scored"):
        freeze_tuned_run(root, config)
    with pytest.raises(FileNotFoundError):
        (root / FROZEN).read_text()
