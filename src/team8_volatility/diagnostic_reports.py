"""Verified saved-evidence reports. Never fit models or select on validation."""

import json
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd

from team8_volatility.commands import load_modeling, validate_report_inputs
from team8_volatility.config import write_json
from team8_volatility.costs import select_threshold
from team8_volatility.data.cache import sha256
from team8_volatility.diagnostics import (
    calibration_bins,
    checked_predictions,
    cost_sensitivity,
    prefix_stability,
    probability_summary,
    threshold_curve,
)
from team8_volatility.evaluation import classification_metrics
from team8_volatility.splits import purged_folds
from team8_volatility.targets import fit_target_threshold, label_events

PREFIX = "baseline_diagnostics"


def _same(actual, expected, name: str) -> None:
    try:
        np.testing.assert_allclose(actual, expected, rtol=1e-12, atol=1e-14)
    except (AssertionError, TypeError, ValueError) as exc:
        raise ValueError(f"Inconsistent {name}; regenerate unchanged features/baseline and investigate") from exc


def verify_evidence(root: Path, config: dict) -> dict:
    """Reconstruct folds and labels independently of saved predictions; no scoring."""
    run = validate_report_inputs(root, config)
    modeling, audit = load_modeling(root, config)
    train = audit.index[audit.Split == "train"]
    valid = audit.index[audit.Split == "validation"]
    # No test rows are passed to probability, calibration, cost or metric functions.
    for dates, boundary in ((train, config["splits"]["validation_start"]),
                            (valid, config["splits"]["test_start"])):
        outcomes = audit.loc[dates]
        if (outcomes[["Label_Start", "Label_End"]].isna().any().any()
                or (outcomes.Label_Start <= dates).any()
                or (outcomes.Label_End < outcomes.Label_Start).any()
                or (outcomes.Label_End >= pd.Timestamp(boundary)).any()):
            raise ValueError("Saved training/validation label windows must be complete, ordered and contained")
    if (train >= pd.Timestamp(config["splits"]["validation_start"])).any() or (valid < pd.Timestamp(config["splits"]["validation_start"])).any():
        raise ValueError("Saved training/validation dates cross a boundary")
    oof = pd.read_parquet(root / "artifacts/logistic_oof_train.parquet")
    validation = pd.read_csv(root / "reports/tables/logistic_validation_predictions.csv",
                             index_col=0, parse_dates=True, float_precision="round_trip")
    for frame in (oof, validation):
        if not frame.index.is_unique or not frame.index.is_monotonic_increasing:
            raise ValueError("OOF/validation dates must be unique and chronological")
    checked_predictions(oof.y_true, oof.probability)
    checked_predictions(validation.High_Vol_Event, validation.probability)
    if not validation.index.equals(valid):
        raise ValueError("Saved validation dates differ from the split audit")
    full_cutoff = fit_target_threshold(audit, train, config["target"]["quantile"])
    for dates in (train, valid):
        _same(modeling.loc[dates, "High_Vol_Event"].astype(int),
              label_events(audit.loc[dates, "Forward_Vol"], full_cutoff).astype(int), "validation/training labels")
    _same(validation.High_Vol_Event, modeling.loc[valid, "High_Vol_Event"].astype(int), "validation labels")
    expected_dates, folds, references = [], [], []
    for number, (fit, heldout) in enumerate(purged_folds(train, audit.loc[train, "Label_End"], **config["cv"])):
        dates, fit_dates = train[heldout], train[fit]
        expected_dates.extend(dates)
        if number >= len(run["cv_folds"]):
            raise ValueError("Missing saved OOF fold audit")
        recorded = run["cv_folds"][number]
        cutoff = fit_target_threshold(audit, fit_dates, config["target"]["quantile"])
        subset = oof.loc[oof.fold == number]
        if not subset.index.equals(dates):
            raise ValueError("Saved OOF dates/fold membership differ from purged CV")
        expected = {
            "fold": number, "train_rows": len(fit), "heldout_rows": len(heldout),
            "fit_start": str(fit_dates.min().date()), "fit_end": str(fit_dates.max().date()),
            "threshold_fit_end": str(fit_dates.max().date()),
            "latest_training_label_end": str(audit.loc[fit_dates, "Label_End"].max().date()),
            "heldout_start": str(dates.min().date()), "heldout_end": str(dates.max().date()),
        }
        if any(recorded.get(key) != value for key, value in expected.items()):
            raise ValueError("Saved OOF fold audit dates/counts are inconsistent")
        _same(recorded["target_cutoff"], cutoff, "OOF target cutoff")
        _same(subset.target_cutoff, cutoff, "OOF target cutoff")
        _same(subset.y_true, label_events(audit.loc[dates, "Forward_Vol"], cutoff).astype(int), "OOF labels")
        _same(subset.vix, modeling.loc[dates, "VIX_Level"], "OOF VIX inputs")
        training_rate = float(label_events(audit.loc[fit_dates, "Forward_Vol"], cutoff).mean())
        folds.append({**recorded, "train_event_rate": training_rate})
        references.append(pd.Series(training_rate, index=dates))
    if len(run["cv_folds"]) != len(folds) or not oof.index.equals(pd.DatetimeIndex(expected_dates)):
        raise ValueError("Saved OOF dates/folds include missing or unexpected rows")
    threshold, oof_cost = select_threshold(oof.y_true, oof.probability, config["costs"])
    _same(run["threshold"], threshold, "OOF selected threshold")
    vix_threshold, vix_cost = select_threshold(oof.y_true, oof.vix, config["costs"])
    _same(run["vix_threshold"], vix_threshold, "OOF VIX threshold")
    _same(validation.defensive, (validation.probability >= threshold).astype(int), "validation actions")
    metrics = json.loads((root / "reports/metrics/validation_metrics.json").read_text())
    if metrics.get("evaluation_split") != "validation" or metrics.get("test_scored") is not False:
        raise ValueError("Saved metrics must evaluate validation only")
    scores = {"logistic": (validation.probability, threshold),
              "vix_rule": ((modeling.loc[valid, "VIX_Level"] >= vix_threshold).astype(float), .5),
              "always_normal": (np.zeros(len(valid)), .5), "always_defensive": (np.ones(len(valid)), .5)}
    for name, (p, t) in scores.items():
        expected = classification_metrics(validation.High_Vol_Event, p, t, config["costs"])
        for key, value in expected.items():
            actual = metrics[name].get(key)
            if value is None or isinstance(value, list) and key == "undefined_metrics":
                if actual != value:
                    raise ValueError(f"Inconsistent validation metrics: {name}/{key}")
            else:
                _same(actual, value, f"validation metrics: {name}/{key}")
    for key, value in {"oof_rows": len(oof), "oof_mean_cost": oof_cost,
                       "vix_threshold": vix_threshold, "vix_oof_mean_cost": vix_cost}.items():
        _same(metrics.get(key), value, f"OOF metrics: {key}")
    return {"run": run, "oof": oof, "validation": validation.rename(columns={"High_Vol_Event": "y_true"}),
            "outcomes": audit.loc[train], "folds": pd.DataFrame(folds),
            "oof_reference": pd.concat(references).reindex(oof.index),
            "validation_reference": float(modeling.loc[train, "High_Vol_Event"].mean()),
            "full_cutoff": full_cutoff, "metrics": metrics}


def _tables(evidence: dict, costs: dict) -> dict[str, pd.DataFrame]:
    oof, validation, run = evidence["oof"], evidence["validation"], evidence["run"]
    groups = [("oof_pooled", oof, evidence["oof_reference"], None),
              ("validation", validation, evidence["validation_reference"], evidence["full_cutoff"])]
    for fold in evidence["folds"].to_dict("records"):
        frame = oof.loc[oof.fold == fold["fold"]]
        groups.append((f"oof_fold_{fold['fold']}", frame, fold["train_event_rate"], fold["target_cutoff"]))
    for year in sorted(validation.index.year.unique()):
        groups.append((f"validation_{year}", validation.loc[validation.index.year == year],
                       evidence["validation_reference"], evidence["full_cutoff"]))
    summaries, bins, curves, policies = [], [], [], []
    training_grid = threshold_curve(oof.y_true, oof.probability, costs).threshold.to_numpy()
    display_grid = np.unique(np.r_[training_grid, .1, .5])
    references = {"stored_training_threshold": run["threshold"], "fixed_0.1": .1, "fixed_0.5": .5,
                  "always_defensive": np.nextafter(0., -np.inf), "always_normal": np.nextafter(1., np.inf)}
    for name, frame, reference, cutoff in groups:
        summaries.append({"group": name, "target_cutoff": cutoff,
                          "start": str(frame.index.min().date()), "end": str(frame.index.max().date()),
                          **probability_summary(frame.y_true, frame.probability, reference)})
        bins.append(calibration_bins(frame.y_true, frame.probability).assign(group=name))
        if not name.startswith("validation_"):
            curves.append(threshold_curve(frame.y_true, frame.probability, costs, display_grid).assign(group=name))
        for policy, threshold in references.items():
            decision = threshold_curve(frame.y_true, frame.probability, costs, [threshold]).iloc[0].to_dict()
            policies.append({"group": name, "policy": policy, **decision})
    return {"summaries": pd.DataFrame(summaries), "calibration": pd.concat(bins, ignore_index=True),
            "curves": pd.concat(curves, ignore_index=True), "policies": pd.DataFrame(policies),
            "folds": evidence["folds"],
            "stability": prefix_stability(oof, evidence["outcomes"].Label_End, costs),
            "scenarios": cost_sensitivity(oof, validation)}


def _figures(root: Path, evidence: dict, tables: dict) -> list[Path]:
    """All labels identify temporal coverage and hypothetical cost units."""
    folder = root / "reports/figures"
    folder.mkdir(parents=True, exist_ok=True)
    paths = []

    def save(figure, name):
        path = folder / f"{PREFIX}_{name}.png"
        figure.savefig(path, dpi=180)
        plt.close(figure)
        paths.append(path)

    fig, axes = plt.subplots(2, 3, figsize=(13, 7), constrained_layout=True)
    frames = [(f"OOF fold {i}", evidence["oof"].loc[evidence["oof"].fold == i])
              for i in sorted(evidence["oof"].fold.unique())]
    frames.append(("Validation 2015–2019", evidence["validation"]))
    for ax, (name, frame) in zip(axes.flat, frames, strict=False):
        for label, color in ((0, "#28556e"), (1, "#b65738")):
            ax.hist(frame.loc[frame.y_true == label, "probability"], bins=np.linspace(0, 1, 21),
                    histtype="step", label=f"Event={label}", color=color)
        ax.axvline(evidence["run"]["threshold"], color="black", linestyle="--", label="Stored threshold")
        ax.set(title=name, xlabel="Predicted probability", ylabel="Daily origins")
        ax.legend(fontsize=7)
    for ax in list(axes.flat)[len(frames):]:
        ax.set_visible(False)
    save(fig, "probabilities")

    fig, axes = plt.subplots(1, 2, figsize=(12, 5), constrained_layout=True)
    for name in ["oof_pooled", *[f"oof_fold_{i}" for i in sorted(evidence["oof"].fold.unique())], "validation"]:
        frame = tables["calibration"].loc[tables["calibration"].group == name]
        axes[0].plot(frame.mean_probability, frame.observed_rate, marker="o", label=name)
        axes[1].plot((frame.left + frame.right) / 2, frame["count"], marker="o", label=name)
    axes[0].plot([0, 1], [0, 1], color="gray", linestyle="--")
    axes[0].set(title="Reliability; OOF uses fold-local events", xlabel="Mean predicted probability", ylabel="Observed event share", xlim=(0, 1), ylim=(0, 1))
    axes[0].legend(fontsize=7)
    axes[1].set(title="Counts in ten fixed bins; empty rates stay missing", xlabel="Probability bin midpoint", ylabel="Daily origins")
    save(fig, "calibration")

    fig, axes = plt.subplots(1, 2, figsize=(12, 5), constrained_layout=True)
    for name, ax in zip(("oof_pooled", "validation"), axes, strict=True):
        frame = tables["curves"].loc[tables["curves"].group == name]
        ax.plot(frame.threshold, frame.mean_cost, color="#28556e")
        for threshold, label, color in ((evidence["run"]["threshold"], "Stored train selection", "#b65738"),
                                        (.1, "Fixed 0.1", "#46825b"), (.5, "Fixed 0.5", "gray")):
            ax.axvline(threshold, linestyle="--", color=color, label=label)
        ax.axhline(1, color="black", linestyle=":", label="Always defensive (default costs)")
        ax.set(title=f"{name}: training-derived grid", xlabel="Probability threshold", ylabel="Hypothetical cost / daily decision")
        ax.legend(fontsize=7)
    save(fig, "costs")

    fig, axes = plt.subplots(1, 2, figsize=(12, 5), constrained_layout=True)
    summary = tables["summaries"].set_index("group")
    fold_rows = summary.loc[[f"oof_fold_{i}" for i in sorted(evidence["oof"].fold.unique())]]
    axes[0].plot(evidence["folds"].fold, fold_rows.event_rate, marker="o", label="Held-out event share")
    axes[0].plot(evidence["folds"].fold, fold_rows.probability_mean, marker="o", label="Mean predicted probability")
    axes[0].plot(evidence["folds"].fold, evidence["folds"].target_cutoff, marker="o", label="Volatility cutoff (annualized decimal)")
    axes[0].set(title="Changing event definitions and probabilities", xlabel="OOF fold", ylabel="Share / annualized volatility")
    axes[0].legend(fontsize=7)
    stability = tables["stability"]
    axes[1].plot(stability.next_fold, stability.threshold, marker="o", label="Threshold from previous OOF folds")
    axes[1].axhline(evidence["run"]["threshold"], linestyle="--", color="gray", label="Final pooled OOF threshold")
    axes[1].set(title="Chronological threshold transfer", xlabel="Next held-out fold", ylabel="Probability threshold")
    axes[1].legend(fontsize=7)
    save(fig, "stability")
    return paths


def run_baseline_diagnostics(root: Path, config: dict) -> dict:
    evidence = verify_evidence(root, config)
    tables = _tables(evidence, config["costs"])
    folder = root / "reports/tables"
    folder.mkdir(parents=True, exist_ok=True)
    paths = []
    for name, table in tables.items():
        path = folder / f"{PREFIX}_{name}.csv"
        table.to_csv(path, index=False)
        paths.append(path)
    figures = _figures(root, evidence, tables)
    paths.extend(figures)
    summary = {
        "evaluation_split": "training_oof_and_validation", "test_scored": False,
        "baseline_evidence_verified": True, "oof_rows": len(evidence["oof"]),
        "validation_rows": len(evidence["validation"]), "stored_threshold": evidence["run"]["threshold"],
        "validation_min_probability": float(evidence["validation"].probability.min()),
        "validation_all_defensive": bool((evidence["validation"].probability >= evidence["run"]["threshold"]).all()),
        "probability_summaries": json.loads(tables["summaries"].to_json(orient="records", double_precision=15)),
        "cost_scenarios": json.loads(tables["scenarios"].to_json(orient="records", double_precision=15)),
        "notes": ["Pooled OOF mixes fold-local event definitions; selection costs are not independent evaluation.",
                  "References use the applicable training prevalence, not held-out prevalence.",
                  "Reliability bins are fixed; Brier/log loss also reflect discrimination and uncertainty.",
                  "Validation curves are descriptive; no validation optimum is selected.",
                  "Costs are hypothetical normalized daily decision units, not measured P&L.",
                  "Overlapping 20-session outcomes are dependent; no IID confidence intervals.",
                  "Default costs imply delta total cost versus always defensive = 9*FN - TN."],
    }
    summary_path = root / f"reports/metrics/{PREFIX}.json"
    write_json(summary_path, summary)
    paths.append(summary_path)
    write_json(root / f"reports/metrics/{PREFIX}_manifest.json", {
        "baseline_run_sha256": sha256(root / "artifacts/baseline_run.json"),
        "source_sha256": evidence["run"]["source_sha256"], "test_scored": False,
        "figures": [p.relative_to(root).as_posix() for p in figures],
        "outputs": {p.relative_to(root).as_posix(): sha256(p) for p in paths},
    })
    return {key: summary[key] for key in ("baseline_evidence_verified", "test_scored", "oof_rows",
                                         "validation_rows", "stored_threshold", "validation_min_probability",
                                         "validation_all_defensive")} | {"summary": summary_path.relative_to(root).as_posix()}


def load_baseline_diagnostics(root: Path, config: dict) -> dict:
    """Notebook/report reader rejects stale or modified diagnostics before display."""
    run = validate_report_inputs(root, config)
    path = root / f"reports/metrics/{PREFIX}_manifest.json"
    if not path.is_file():
        raise ValueError("Run make diagnose-baseline before displaying diagnostics")
    manifest = json.loads(path.read_text())
    if (manifest.get("baseline_run_sha256") != sha256(root / "artifacts/baseline_run.json")
            or manifest.get("source_sha256") != run["source_sha256"]):
        raise ValueError("Stale diagnostic provenance; rerun make diagnose-baseline")
    expected = {f"reports/tables/{PREFIX}_{name}.csv" for name in
                ("summaries", "calibration", "curves", "policies", "folds", "stability", "scenarios")}
    expected |= {f"reports/figures/{PREFIX}_{name}.png" for name in ("probabilities", "calibration", "costs", "stability")}
    expected.add(f"reports/metrics/{PREFIX}.json")
    if set(manifest.get("outputs", {})) != expected:
        raise ValueError("Incomplete diagnostic checksum manifest; rerun make diagnose-baseline")
    for relative, checksum in manifest["outputs"].items():
        if not (root / relative).is_file() or sha256(root / relative) != checksum:
            raise ValueError(f"Diagnostic checksum mismatch: {relative}; rerun make diagnose-baseline")
    summary = json.loads((root / f"reports/metrics/{PREFIX}.json").read_text())
    return {"summary": summary, "figures": sorted(p for p in expected if p.endswith(".png")),
            "tables": {name: pd.read_csv(root / f"reports/tables/{PREFIX}_{name}.csv") for name in
                       ("summaries", "calibration", "policies", "folds", "stability", "scenarios")}}
