"""Robustness check of model selection against the two weakest P&L inputs.

The weakest inputs in ``config.yaml -> pnl.scenarios`` are ``defensive_flow_retained_calm``
(r_calm; team value with no published source) and ``defensive_inventory_fraction`` (f; an
indirect estimate). This module recomputes the selection procedure of
:func:`team8_volatility.model_selection.run_models` on a small grid of alternative values
so readers can see how the ranking and the selected model would change if those inputs
differed.

This is a robustness check that is reported to readers, never a way to choose P&L inputs.
The team fixed the inputs before any results were seen, and CLAUDE.md forbids tuning them to
make a model look better.

Every threshold is re-chosen on purged TRAINING out-of-fold predictions (the saved
``artifacts/models/{name}_oof_train.parquet`` files). The 2015-2019 validation predictions
are only scored and reported, exactly as in ``run_models``. The test period is never loaded,
scored or touched. No model is refit.
"""

import copy
import math
from pathlib import Path

import numpy as np
import pandas as pd

from team8_volatility.model_selection import (
    CANDIDATES,
    GATED,
    choose_best,
    oof_thresholds,
    policy_row,
)

R_CALM_KEY = "defensive_flow_retained_calm"
F_KEY = "defensive_inventory_fraction"
CLASSIFIERS = (*CANDIDATES, *GATED)
POLICIES = (*CLASSIFIERS, "vix_rule", "always_normal", "always_defensive")
COLUMNS = ("r_calm", "f", "scenario", "policy", "threshold", "expected_daily_profit",
           "break_even_probability", "is_team_choice", "selected")
TOLERANCE = 1e-9


def load_training_oof(root: Path, config: dict | None = None) -> dict[str, pd.DataFrame]:
    """Read each classifier's saved purged-training OOF predictions.

    Returns ``{model: frame}`` with columns y_true, probability and vix, in the order of
    ``CANDIDATES + GATED`` (the order ``run_models`` uses). When ``config`` has ``splits``,
    the check fails if any OOF date falls on or after the validation start.
    """
    frames = {}
    for name in CLASSIFIERS:
        path = Path(root) / "artifacts/models" / f"{name}_oof_train.parquet"
        if not path.is_file():
            raise FileNotFoundError(f"Missing training OOF predictions: {path}; run `make models` first")
        frame = pd.read_parquet(path)
        missing = {"y_true", "probability", "vix"} - set(frame.columns)
        if missing:
            raise ValueError(f"{path.name} is missing columns: {', '.join(sorted(missing))}")
        splits = (config or {}).get("splits")
        if splits and isinstance(frame.index, pd.DatetimeIndex) and len(frame) and (
                frame.index.max() >= pd.Timestamp(splits["validation_start"])):
            raise ValueError(f"{path.name} contains rows on or after the validation start")
        frames[name] = frame
    return frames


def _validation_arrays(predictions: pd.DataFrame, config: dict) -> dict[str, np.ndarray]:
    """Validation outcomes, VIX levels and classifier probabilities as arrays.

    When ``config`` has ``splits`` and the frame carries dates (a ``Date`` column or a
    DatetimeIndex), the check fails unless every date is inside the validation period. The
    check also fails on missing labels, so test rows cannot be scored by accident.
    """
    required = ["High_Vol_Event", "VIX_Level", *(f"prob_{name}" for name in CLASSIFIERS)]
    missing = [column for column in required if column not in predictions.columns]
    if missing:
        raise ValueError(f"Validation predictions are missing columns: {', '.join(missing)}")
    splits = config.get("splits")
    if "Date" in predictions.columns:
        dates = pd.to_datetime(predictions["Date"])
    elif isinstance(predictions.index, pd.DatetimeIndex):
        dates = pd.Series(predictions.index)
    else:
        dates = None
    if splits and dates is not None and (
            (dates < pd.Timestamp(splits["validation_start"])).any()
            or (dates >= pd.Timestamp(splits["test_start"])).any()):
        raise ValueError("Predictions must come from the validation period only; the test is never scored")
    if predictions[required].isna().any().any():
        raise ValueError("Validation predictions contain missing values")
    arrays = {column: predictions[column].to_numpy(dtype=float) for column in required}
    arrays["High_Vol_Event"] = predictions["High_Vol_Event"].to_numpy(dtype=int)
    return arrays


def with_inputs(config: dict, r_calm: float, f: float) -> dict:
    """Deep copy of ``config`` with r_calm and f set in every P&L scenario.

    No other input changes, and the caller's config is never modified.
    """
    varied = copy.deepcopy(config)
    for params in varied["pnl"]["scenarios"].values():
        params[R_CALM_KEY] = float(r_calm)
        params[F_KEY] = float(f)
    return varied


def comparison_rows(config: dict, oof: dict[str, pd.DataFrame], valid: dict[str, np.ndarray]) -> pd.DataFrame:
    """Rebuild the ``run_models`` validation comparison for one config, in its row order.

    Classifier thresholds come from :func:`oof_thresholds` on each model's training OOF.
    The VIX rule uses the ``vix`` column of the FIRST classifier's OOF, as ``run_models``
    does. Validation is only scored, through :func:`policy_row`, so the action rule
    ``score >= threshold`` and the average precision match the main run exactly.
    """
    scenarios = config["pnl"]["scenarios"]
    y = valid["High_Vol_Event"]
    rows = []
    for name in CLASSIFIERS:
        thresholds = oof_thresholds(oof[name]["y_true"], oof[name]["probability"], config)
        for scenario, params in scenarios.items():
            rows.append(policy_row(name, scenario, y, valid[f"prob_{name}"],
                                   thresholds[scenario]["threshold"], params))
    vix_oof = oof[CLASSIFIERS[0]]
    if vix_oof["vix"].isna().any():
        raise ValueError("VIX benchmark calibration contains missing inputs")
    vix_thresholds = oof_thresholds(vix_oof["y_true"], vix_oof["vix"], config)
    for scenario, params in scenarios.items():
        rows.append(policy_row("vix_rule", scenario, y, valid["VIX_Level"],
                               vix_thresholds[scenario]["threshold"], params))
        rows.append(policy_row("always_normal", scenario, y, np.zeros(len(y)), 0.5, params))
        rows.append(policy_row("always_defensive", scenario, y, np.ones(len(y)), 0.5, params))
    return pd.DataFrame(rows)


def _team_values(config: dict) -> dict[str, tuple[float, float]]:
    """The team's (r_calm, f) for each scenario, read from the unmodified config."""
    return {scenario: (float(params[R_CALM_KEY]), float(params[F_KEY]))
            for scenario, params in config["pnl"]["scenarios"].items()}


def _is_team(r_calm: float, f: float, team: tuple[float, float]) -> bool:
    """True when (r_calm, f) equals the team's values within ``TOLERANCE``."""
    return (math.isclose(r_calm, team[0], rel_tol=0.0, abs_tol=TOLERANCE)
            and math.isclose(f, team[1], rel_tol=0.0, abs_tol=TOLERANCE))


def sensitivity_table(root: Path, config: dict, predictions: pd.DataFrame,
                      r_calm_values=(0.0, 0.1, 0.2, 0.3, 0.4),
                      f_values=(0.5, 0.71, 0.9)) -> pd.DataFrame:
    """Robustness check: how ranking and selection respond to r_calm and f.

    This is a robustness check on training-chosen thresholds. For every grid point
    (r_calm, f), the two inputs are replaced in every scenario of a deep copy of
    ``config``, and all other inputs stay unchanged. Each classifier's threshold, and the
    VIX rule's, is then re-chosen on purged TRAINING out-of-fold predictions only. The
    2015-2019 validation ``predictions`` (``reports/tables/validation_predictions.csv``) are
    only scored and reported. The test period is never touched, and no model is refit.
    The selected model at each grid point comes from :func:`choose_best` on the selection
    scenario, with the MLP gate override from ``config["models"]``.

    The output must not be used to choose P&L inputs. The team fixed them before seeing
    any result, and the official selection remains the one in
    ``reports/metrics/models_run.json``.

    Returns one row per (r_calm, f, scenario, policy) with the columns r_calm, f,
    scenario, policy, threshold, expected_daily_profit, break_even_probability,
    is_team_choice and selected.
    - ``is_team_choice`` is True when the row's r_calm and f equal that scenario's
      config values (within 1e-9).
    - ``selected`` is True only on the selection-scenario row of the model
      that :func:`choose_best` picks at that grid point.
    - ``break_even_probability`` is NaN when defending never pays.
    """
    valid = _validation_arrays(predictions, config)
    oof = load_training_oof(root, config)
    team = _team_values(config)
    selection_scenario = config["pnl"]["selection_scenario"]
    gate_override = config["models"].get("mlp_gate_override")
    frames = []
    for r_calm in r_calm_values:
        for f in f_values:
            varied = with_inputs(config, r_calm, f)
            rows = comparison_rows(varied, oof, valid)
            best = choose_best(rows, selection_scenario, gate_override)["best_model"]
            rows = rows.rename(columns={"model": "policy"})
            rows["r_calm"], rows["f"] = float(r_calm), float(f)
            rows["is_team_choice"] = [_is_team(float(r_calm), float(f), team[s]) for s in rows["scenario"]]
            rows["selected"] = (rows["scenario"] == selection_scenario) & (rows["policy"] == best)
            frames.append(rows.loc[:, list(COLUMNS)])
    table = pd.concat(frames, ignore_index=True)
    table["break_even_probability"] = pd.to_numeric(table["break_even_probability"], errors="coerce")
    return table
