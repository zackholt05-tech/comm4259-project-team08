import json

import numpy as np
import pandas as pd
import pytest


def test_cost_curve_counts_equality_endpoints_and_highest_tie():
    from team8_volatility.diagnostics import threshold_curve

    curve = threshold_curve([0, 0, 1, 1], [.1, .2, .3, .3],
                            {"TP": 1, "FP": 1, "FN": 10, "TN": 0})
    row = curve.loc[curve.threshold == .3].iloc[0]
    assert [row.TN, row.FP, row.FN, row.TP] == [2, 0, 0, 2]
    assert row.mean_cost == .5
    assert row.delta_total_vs_defensive == -2
    assert curve.iloc[0].defensive_rate == 1
    assert curve.iloc[-1].defensive_rate == 0
    assert curve.iloc[-1].mean_cost == 5
    tied = threshold_curve([0, 1], [.2, .2], dict.fromkeys(["TP", "FP", "FN", "TN"], 0))
    assert tied.loc[tied.mean_cost == tied.mean_cost.min()].iloc[-1].threshold > .2


def test_reliability_preserves_empty_bins_and_probability_endpoints():
    from team8_volatility.diagnostics import calibration_bins, probability_summary

    bins = calibration_bins([0, 1, 0, 1], [0, .05, .95, 1])
    assert len(bins) == 10
    assert bins["count"].tolist() == [2, 0, 0, 0, 0, 0, 0, 0, 0, 2]
    assert bins.iloc[0].observed_rate == .5
    assert pd.isna(bins.iloc[1].observed_rate)
    assert bins.iloc[-1].mean_probability == .975
    stats = probability_summary([0, 1], [0, 1], .25)
    assert stats["brier"] == 0
    assert stats["reference_brier"] == .3125
    assert np.isfinite(stats["log_loss"])
    single = probability_summary([0, 0], [.1, .2], .25)
    assert single["roc_auc"] is None
    assert single["average_precision"] is None


@pytest.mark.parametrize("y,p", [([0, 1], [0, 1.1]), ([0], [np.nan]),
                                    ([2], [.1]), ([0], [.1, .2]), ([], [])])
def test_invalid_predictions_are_rejected(y, p):
    from team8_volatility.diagnostics import calibration_bins

    with pytest.raises(ValueError, match="prediction"):
        calibration_bins(y, p)


def test_prefix_transfer_is_chronological_and_uses_previous_labels_only():
    from team8_volatility.diagnostics import prefix_stability

    dates = pd.to_datetime(["2000-01-03", "2000-01-04", "2000-03-01", "2000-03-02"])
    oof = pd.DataFrame({"y_true": [0, 1, 0, 1], "probability": [.1, .8, .4, .7],
                        "fold": [0, 0, 1, 1], "target_cutoff": [.1, .1, .2, .2]}, index=dates)
    ends = pd.Series(dates + pd.Timedelta(days=25), index=dates)
    costs = {"TP": 1, "FP": 1, "FN": 10, "TN": 0}
    result = prefix_stability(oof, ends, costs)
    assert result.iloc[0].threshold == .8
    assert result.iloc[0].mean_cost == 5
    assert result.iloc[0].defensive_rate == 0
    changed = oof.copy()
    changed.loc[changed.fold == 1, "y_true"] = [1, 0]
    assert prefix_stability(changed, ends, costs).iloc[0].threshold == .8
    ends.iloc[0] = dates[-1]
    with pytest.raises(ValueError, match="window"):
        prefix_stability(oof, ends, costs)


def test_cost_scenarios_do_not_select_on_validation_or_change_costs():
    from team8_volatility.diagnostics import cost_sensitivity

    oof = pd.DataFrame({"y_true": [0, 0, 1, 1], "probability": [.1, .2, .3, .4]})
    validation = pd.DataFrame({"y_true": [0, 1], "probability": [.15, .35]})
    first = cost_sensitivity(oof, validation)
    changed = validation.assign(y_true=[1, 0])
    second = cost_sensitivity(oof, changed)
    assert first.FN_cost.tolist() == [2, 5, 10, 20]
    assert first.threshold.tolist() == [.3, .3, .3, .3]
    assert first.threshold.equals(second.threshold)
    assert first.validation_cost.tolist() == [.5, .5, .5, .5]


def test_diagnostic_report_preserves_baseline_and_verifies_display(analyzed_fixture, monkeypatch):
    from sklearn.linear_model import LogisticRegression

    from team8_volatility.data.cache import sha256
    from team8_volatility.diagnostic_reports import (
        load_baseline_diagnostics,
        run_baseline_diagnostics,
    )

    root, config, _ = analyzed_fixture
    before = {p: sha256(p) for folder in ("artifacts", "data/prepared", "reports/metrics", "reports/tables")
              for p in (root / folder).glob("*") if p.is_file()}

    def forbidden(*args, **kwargs):
        raise AssertionError("Diagnostic execution must not fit or score test")

    monkeypatch.setattr(LogisticRegression, "fit", forbidden)
    monkeypatch.setattr("team8_volatility.commands.score_test", forbidden)
    result = run_baseline_diagnostics(root, config)
    assert result["test_scored"] is False
    assert result["baseline_evidence_verified"] is True
    assert "baseline_reproduction_verified" not in result
    assert result["validation_rows"] == 180
    assert result["oof_rows"] > 0
    assert all(sha256(path) == original for path, original in before.items())
    assert not (root / "artifacts/final_test/test_scoring_ledger.json").exists()
    report = load_baseline_diagnostics(root, config)
    assert len(report["figures"]) == 4
    assert all((root / p).is_file() for p in report["figures"])
    (root / "reports/tables/baseline_diagnostics_calibration.csv").write_text("modified")
    with pytest.raises(ValueError, match="checksum"):
        load_baseline_diagnostics(root, config)


@pytest.mark.parametrize("corruption", ["label", "fold", "date", "cutoff", "probability", "validation_date", "metrics"])
def test_evidence_rejects_inconsistent_artifacts_even_with_rebound_checksums(analyzed_fixture, corruption):
    from team8_volatility.data.cache import sha256
    from team8_volatility.diagnostic_reports import verify_evidence

    root, config, _ = analyzed_fixture
    run_path = root / "artifacts/baseline_run.json"
    run = json.loads(run_path.read_text())
    relative = "artifacts/logistic_oof_train.parquet"
    frame = pd.read_parquet(root / relative)
    if corruption == "label":
        frame.iloc[0, frame.columns.get_loc("y_true")] = 1 - frame.y_true.iloc[0]
    elif corruption == "fold":
        frame.iloc[0, frame.columns.get_loc("fold")] = 99
    elif corruption == "date":
        frame.index = pd.DatetimeIndex([frame.index[0] - pd.Timedelta(days=50), *frame.index[1:]])
    elif corruption == "cutoff":
        frame.iloc[0, frame.columns.get_loc("target_cutoff")] = 999
    elif corruption == "probability":
        frame.iloc[0, frame.columns.get_loc("probability")] = 1.2
    elif corruption == "validation_date":
        relative = "reports/tables/logistic_validation_predictions.csv"
        frame = pd.read_csv(root / relative, index_col=0, parse_dates=True)
        frame.iloc[1:].to_csv(root / relative)
    else:
        relative = "reports/metrics/validation_metrics.json"
        metrics = json.loads((root / relative).read_text())
        metrics["logistic"]["mean_cost"] = 999
        (root / relative).write_text(json.dumps(metrics))
    if relative.endswith("parquet"):
        frame.to_parquet(root / relative)
    run["artifacts"][relative] = sha256(root / relative)
    run_path.write_text(json.dumps(run))
    with pytest.raises(ValueError, match="predictions|OOF|validation|cutoff|metrics"):
        verify_evidence(root, config)


def test_diagnostics_rejects_stale_source_and_missing_manifest(analyzed_fixture, monkeypatch):
    from team8_volatility.diagnostic_reports import (
        load_baseline_diagnostics,
        run_baseline_diagnostics,
    )

    root, config, _ = analyzed_fixture
    with pytest.raises(ValueError, match="diagnose-baseline"):
        load_baseline_diagnostics(root, config)
    monkeypatch.setattr("team8_volatility.commands.source_fingerprint", lambda: "stale")
    with pytest.raises(ValueError, match="source"):
        run_baseline_diagnostics(root, config)


def test_portable_diagnostic_command_uses_cached_evidence(analyzed_fixture, capsys):
    import yaml

    from team8_volatility.cli import main

    root, config, _ = analyzed_fixture
    path = root / "config.yaml"
    path.write_text(yaml.safe_dump(config))
    main(["--config", str(path), "diagnose-baseline"])
    printed = json.loads(capsys.readouterr().out)
    assert printed["validation_rows"] == 180
    assert printed["test_scored"] is False


@pytest.mark.parametrize("corruption", ["missing_start", "missing_end", "reversed_end", "end_before_start"])
def test_window_verifier_rejects_incomplete_or_reversed_validation_windows(analyzed_fixture, corruption):
    from team8_volatility.data.cache import sha256
    from team8_volatility.diagnostic_reports import verify_evidence

    root, config, _ = analyzed_fixture
    audit_path = root / "data/prepared/audit.parquet"
    audit = pd.read_parquet(audit_path)
    day = audit.index[audit.Split == "validation"][0]
    if corruption == "missing_start":
        audit.loc[day, "Label_Start"] = pd.NaT
    elif corruption == "missing_end":
        audit.loc[day, "Label_End"] = pd.NaT
    elif corruption == "reversed_end":
        audit.loc[day, "Label_End"] = day - pd.Timedelta(days=1)
    else:
        audit.loc[day, "Label_End"] = audit.loc[day, "Label_Start"] - pd.Timedelta(hours=1)
    audit.to_parquet(audit_path)
    provenance_path = root / "data/prepared/feature_provenance.json"
    provenance = json.loads(provenance_path.read_text())
    provenance["audit_sha256"] = sha256(audit_path)
    provenance_path.write_text(json.dumps(provenance))
    run_path = root / "artifacts/baseline_run.json"
    run = json.loads(run_path.read_text())
    run["audit_sha256"] = sha256(audit_path)
    run["artifacts"]["data/prepared/feature_provenance.json"] = sha256(provenance_path)
    run_path.write_text(json.dumps(run))
    with pytest.raises(ValueError, match="window"):
        verify_evidence(root, config)
