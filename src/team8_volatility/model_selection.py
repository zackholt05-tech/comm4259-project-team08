"""Model comparison: tuned LR, decision tree, random forest and a gated MLP.

Hyperparameters are chosen by purged, expanding TimeSeriesSplit OOF average precision
inside the training period. Decision thresholds are chosen on the same training OOF
predictions, separately for each P&L scenario. Validation (2015-2019) is used only to
compare the already-tuned models; the test period is never touched here.
"""

import itertools
import json
import time
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.inspection import permutation_importance
from sklearn.metrics import average_precision_score, confusion_matrix, roc_auc_score

from team8_volatility.commands import load_modeling
from team8_volatility.config import config_hash, write_json
from team8_volatility.costs import select_threshold
from team8_volatility.data.cache import sha256
from team8_volatility.features import FEATURES
from team8_volatility.models import generate_oof, make_pipeline
from team8_volatility.pnl import break_even_probability, cost_matrix, expected_daily_profit
from team8_volatility.provenance import runtime_fingerprint, source_fingerprint

CANDIDATES = ("logistic", "decision_tree", "random_forest")
GATED = ("mlp",)
BENCHMARKS = ("vix_rule", "always_normal", "always_defensive")


def parameter_grid(config: dict, name: str) -> list[dict]:
    """Expand ``config.models.tuning[name]`` into a list of override dictionaries."""
    grid = config["models"]["tuning"].get(name, {})
    keys = list(grid)
    return [dict(zip(keys, values, strict=True)) for values in itertools.product(*grid.values())] or [{}]


def fold_mean_ap(oof: pd.DataFrame) -> float:
    """Average of per-fold average precision; folds with one class are skipped."""
    scores = [average_precision_score(part["y_true"], part["probability"])
              for _, part in oof.groupby("fold") if part["y_true"].nunique() == 2]
    if not scores:
        raise ValueError("No CV fold has both classes")
    return float(np.mean(scores))


def tune_model(X: pd.DataFrame, outcomes: pd.DataFrame, config: dict, name: str):
    """Try every grid point on training-only purged CV; keep the best fold-mean AP.

    Ties keep the earlier grid point. Returns (best overrides, tuning rows, best OOF, folds).
    """
    rows, best = [], None
    for overrides in parameter_grid(config, name):
        started = time.perf_counter()
        oof, folds = generate_oof(X, outcomes, config, name=name, overrides=overrides)
        score = fold_mean_ap(oof)
        rows.append({"model": name, "params": json.dumps(overrides, sort_keys=True),
                     "oof_fold_mean_ap": score,
                     "oof_pooled_ap": float(average_precision_score(oof["y_true"], oof["probability"])),
                     "seconds": round(time.perf_counter() - started, 2)})
        if best is None or score > best[0]:
            best = (score, overrides, oof, folds)
    for row in rows:
        row["selected"] = row["params"] == json.dumps(best[1], sort_keys=True)
    return best[1], rows, best[2], best[3]


def oof_thresholds(y_true, scores, config: dict) -> dict:
    """Threshold per P&L scenario, chosen on training OOF scores (highest wins ties)."""
    result = {}
    for scenario, params in config["pnl"]["scenarios"].items():
        threshold, cost = select_threshold(y_true, scores, cost_matrix(params))
        result[scenario] = {"threshold": threshold, "oof_expected_daily_profit": -cost}
    return result


def policy_row(model: str, scenario: str, y, scores, threshold: float, params: dict) -> dict:
    """Validation outcome of one model under one scenario's OOF-selected threshold."""
    y = np.asarray(y, dtype=int)
    scores = np.asarray(scores, dtype=float)
    action = (scores >= threshold).astype(int)
    tn, fp, fn, tp = confusion_matrix(y, action, labels=[0, 1]).ravel()
    ranked = model not in ("always_normal", "always_defensive")
    return {
        "model": model, "scenario": scenario, "threshold": float(threshold),
        "roc_auc": float(roc_auc_score(y, scores)) if ranked else None,
        "average_precision": float(average_precision_score(y, scores)) if ranked else None,
        "precision": float(tp / (tp + fp)) if tp + fp else 0.0,
        "recall": float(tp / (tp + fn)) if tp + fn else 0.0,
        "defensive_rate": float(action.mean()),
        "tn": int(tn), "fp": int(fp), "fn": int(fn), "tp": int(tp),
        "expected_daily_profit": expected_daily_profit(y, action, params),
        "break_even_probability": break_even_probability(params),
    }


def choose_best(comparison: pd.DataFrame, scenario: str, gate_override: str | None = None) -> dict:
    """Best candidate by validation expected profit, ties by AP; MLP only if it beats them.

    ``gate_override="not_met"`` records a documented team judgement that overrides the
    mechanical gate; the mechanical result is still reported.
    """
    if gate_override not in (None, "not_met"):
        raise ValueError("mlp_gate_override must be omitted or 'not_met'")
    rows = comparison[comparison["scenario"] == scenario].set_index("model")
    ranked = rows.loc[list(CANDIDATES)].sort_values(
        ["expected_daily_profit", "average_precision"], ascending=False)
    best = ranked.index[0]
    gate = {}
    for name in GATED:
        beats = bool(rows.loc[name, "expected_daily_profit"] > rows.loc[best, "expected_daily_profit"])
        adopted = beats and gate_override != "not_met"
        gate[name] = {"rule_passed": beats, "adopted": adopted, "team_override": gate_override,
                      "validation_expected_daily_profit": float(rows.loc[name, "expected_daily_profit"]),
                      "best_candidate_profit": float(rows.loc[best, "expected_daily_profit"])}
        if adopted:
            best = name
    return {"best_model": best, "selection_scenario": scenario, "mlp_gate": gate,
            "rule": "highest validation expected daily profit; ties by average precision"}


def run_models(root: Path, config: dict) -> dict:
    """Tune, threshold, refit and compare all models; write tables, artifacts and a run record."""
    modeling, audit = load_modeling(root, config)
    train = audit.index[audit["Split"] == "train"]
    valid = audit.index[audit["Split"] == "validation"]
    X = modeling.loc[:, FEATURES]
    y_train = modeling.loc[train, "High_Vol_Event"].astype(int)
    y_valid = modeling.loc[valid, "High_Vol_Event"].astype(int)
    scenarios = config["pnl"]["scenarios"]
    out_models, tables = root / "artifacts/models", root / "reports/tables"
    out_models.mkdir(parents=True, exist_ok=True)
    tables.mkdir(parents=True, exist_ok=True)

    tuning, rows, records, fitted = [], [], {}, {}
    predictions = pd.DataFrame({"High_Vol_Event": y_valid, "VIX_Level": X.loc[valid, "VIX_Level"]}, index=valid)
    vix_oof = None
    for name in (*CANDIDATES, *GATED):
        print(f"Tuning {name} on purged training CV...", flush=True)
        params, grid_rows, oof, folds = tune_model(X.loc[train], audit.loc[train], config, name)
        tuning.extend(grid_rows)
        thresholds = oof_thresholds(oof["y_true"], oof["probability"], config)
        pipeline = make_pipeline(name, config, params).fit(X.loc[train], y_train)
        probability = pipeline.predict_proba(X.loc[valid])[:, 1]
        predictions[f"prob_{name}"] = probability
        for scenario, params_s in scenarios.items():
            rows.append(policy_row(name, scenario, y_valid, probability, thresholds[scenario]["threshold"], params_s))
        fitted[name] = pipeline
        path = out_models / f"{name}.joblib"
        joblib.dump(pipeline, path)
        oof.to_parquet(out_models / f"{name}_oof_train.parquet")
        records[name] = {"params": {**config["models"][name], **params}, "tuned": params,
                         "thresholds": thresholds, "cv_folds": folds, "model_path": path.relative_to(root).as_posix(),
                         "sha256": sha256(path), "selected_k": pipeline.named_steps["regimes"].selected_k_}
        vix_oof = oof if vix_oof is None else vix_oof

    if vix_oof["vix"].isna().any():
        raise ValueError("VIX benchmark calibration contains missing inputs")
    vix_thresholds = oof_thresholds(vix_oof["y_true"], vix_oof["vix"], config)
    vix_valid = X.loc[valid, "VIX_Level"].to_numpy()
    for scenario, params_s in scenarios.items():
        rows.append(policy_row("vix_rule", scenario, y_valid, vix_valid, vix_thresholds[scenario]["threshold"], params_s))
        rows.append(policy_row("always_normal", scenario, y_valid, np.zeros(len(valid)), 0.5, params_s))
        rows.append(policy_row("always_defensive", scenario, y_valid, np.ones(len(valid)), 0.5, params_s))
    comparison = pd.DataFrame(rows)
    selection = choose_best(comparison, config["pnl"]["selection_scenario"],
                            config["models"].get("mlp_gate_override"))

    best = fitted[selection["best_model"]]
    importance = permutation_importance(
        best, X.loc[valid], y_valid, scoring="average_precision",
        n_repeats=config["evaluation"]["permutation_repeats"], random_state=config["project"]["seed"], n_jobs=1)
    importance_table = pd.DataFrame({"feature": FEATURES, "mean_ap_decrease": importance.importances_mean,
                                     "std_ap_decrease": importance.importances_std}
                                    ).sort_values("mean_ap_decrease", ascending=False)

    outputs = {"model_tuning": tables / "model_tuning.csv",
               "model_comparison": tables / "model_comparison_validation.csv",
               "predictions": tables / "validation_predictions.csv",
               "importance": tables / "best_model_permutation_importance_validation.csv"}
    pd.DataFrame(tuning).to_csv(outputs["model_tuning"], index=False)
    comparison.to_csv(outputs["model_comparison"], index=False)
    predictions.rename_axis("Date").to_csv(outputs["predictions"])
    importance_table.to_csv(outputs["importance"], index=False)
    run = {
        "evaluation_split": "validation", "test_scored": False,
        "pnl_status": config["pnl"]["status"], "pnl_units": config["pnl"]["units"],
        **selection, "models": records, "vix_thresholds": vix_thresholds,
        "threshold_source": "purged training OOF, separately per P&L scenario",
        "tuning_metric": "fold-mean OOF average precision (training only)",
        "fit_start": str(train.min().date()), "fit_end": str(train.max().date()),
        "dataset_sha256": sha256(root / "data/prepared/modeling.parquet"),
        "audit_sha256": sha256(root / "data/prepared/audit.parquet"),
        "config_sha256": config_hash(config), "dependencies_sha256": sha256(root / "requirements.txt"),
        "source_sha256": source_fingerprint(),
        "runtime": runtime_fingerprint(),
        "artifacts": {path.relative_to(root).as_posix(): sha256(path) for path in outputs.values()},
    }
    write_json(root / "reports/metrics/models_run.json", run)
    medium = comparison[comparison["scenario"] == config["pnl"]["selection_scenario"]]
    return {"best_model": selection["best_model"], "mlp_gate": selection["mlp_gate"],
            "validation_medium": medium[["model", "threshold", "defensive_rate", "roc_auc",
                                         "average_precision", "expected_daily_profit"]]
            .astype(object).where(medium.notna(), None).to_dict("records")}
