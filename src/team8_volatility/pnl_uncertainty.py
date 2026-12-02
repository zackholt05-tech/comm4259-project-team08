"""Uncertainty of a validation P&L gap between two policies: a paired circular block bootstrap.

The input is ``dashboard/results/daily_pnl.csv`` as written by ``export_dashboard``: one modeled
P&L value per validation session, scenario and policy. The fitted models, their training-OOF
thresholds and the P&L inputs in ``config.yaml`` stay fixed. Nothing is refit or re-thresholded;
only the daily differences between the two policies are resampled. Rows outside the validation
window are rejected, so the 2020-present test period is never read.

Why blocks: each origin's label covers the next 20 sessions, so neighbouring outcomes, and the
P&L differences built from them, are correlated. Resampling single days would treat them as
independent and understate the spread. The circular block bootstrap (Politis and Romano 1992)
draws contiguous runs of ``block_length`` sessions with replacement from the date-sorted paired
series, read as a loop: block starts are uniform on 0..n-1 and a block that runs past the last
session continues at the first. Blocks are concatenated and the result is cut to the original
length n. The interval is the 2.5th and 97.5th percentiles of the resampled means (percentile
method, linear interpolation). Pairing is kept because each resampled session carries both
policies' P&L for that same date.

Why circular: every session falls in exactly ``block_length`` of the n possible blocks, so each
session is equally likely to be drawn and the resampled means centre on the sample mean. Blocks
that do not wrap (the moving-block bootstrap) underweight the first and last
``block_length - 1`` sessions, which shifts the interval when the differences are concentrated
near an end. The cost is that a block crossing the wrap joins the last validation session to the
first. ``bootstrap_mean_usd_per_day`` reports the centre of the resampled means next to the
point estimate; they differ only by simulation noise.

``bootstrap_comparisons`` repeats the table for the selected model against each benchmark in
``BENCHMARKS`` in every P&L scenario, and ``bootstrap_distribution`` returns the resampled means
behind one row so the distribution can be plotted. All use the same seed, so for a given block
length every comparison resamples the same sessions.
"""

import numpy as np
import pandas as pd

BLOCK_LENGTHS = (20, 40, 60)  # 20 = label horizon (primary); 40 and 60 are sensitivity checks
BENCHMARKS = ("vix_rule", "always_normal", "random_forest")  # today's rule, doing nothing, runner-up model
REPLICATES = 10_000
CONFIDENCE = 0.95
METHOD = "paired circular block bootstrap, percentile interval"
COLUMNS = (
    "validation_start", "validation_end", "paired_sessions", "scenario", "model", "benchmark",
    "point_estimate_usd_per_day", "ci_lower_usd_per_day", "ci_upper_usd_per_day", "confidence_level",
    "interval_includes_zero", "bootstrap_mean_usd_per_day", "block_length", "seed", "replicates", "method",
)
_CHUNK = 500  # replicates per vectorised batch; caps memory, does not change results


def paired_differences(daily: pd.DataFrame, config: dict, scenario: str, model: str,
                       benchmark: str) -> pd.DataFrame:
    """Pair ``model`` and ``benchmark`` daily P&L by date, sorted, with ``difference = model - benchmark``.

    Fails on duplicate dates within a policy, dates present for only one policy, missing or
    nonfinite P&L, different labels on the same date, or any date outside the validation window.
    """
    required = {"Date", "scenario", "policy", "High_Vol_Event", "pnl"}
    missing = required - set(daily.columns)
    if missing:
        raise ValueError(f"daily P&L is missing columns: {', '.join(sorted(missing))}")
    rows = daily[daily["scenario"] == scenario]
    sides = {}
    for role, policy in (("model", model), ("benchmark", benchmark)):
        side = rows.loc[rows["policy"] == policy, ["Date", "High_Vol_Event", "pnl"]].copy()
        if side.empty:
            raise ValueError(f"No {scenario!r} rows for policy {policy!r}")
        side["Date"] = pd.to_datetime(side["Date"])
        duplicated = side["Date"].duplicated()
        if duplicated.any():
            raise ValueError(f"{policy} has duplicate dates: {side.loc[duplicated, 'Date'].dt.date.tolist()[:5]}")
        side["pnl"] = pd.to_numeric(side["pnl"], errors="coerce")
        if not np.isfinite(side["pnl"].to_numpy(dtype=float)).all():
            raise ValueError(f"{policy} has missing or nonfinite P&L")
        sides[role] = side.rename(columns={"pnl": f"{role}_pnl", "High_Vol_Event": f"{role}_label"})
    paired = sides["model"].merge(sides["benchmark"], on="Date", how="outer", indicator=True)
    unmatched = paired["_merge"] != "both"
    if unmatched.any():
        raise ValueError(f"{int(unmatched.sum())} dates are not present for both policies, "
                         f"e.g. {paired.loc[unmatched, 'Date'].dt.date.tolist()[:5]}")
    if (paired["model_label"] != paired["benchmark_label"]).any():
        raise ValueError("The two policies disagree on High_Vol_Event for the same date")
    start, end = pd.Timestamp(config["splits"]["validation_start"]), pd.Timestamp(config["splits"]["test_start"])
    if paired["Date"].min() < start or paired["Date"].max() >= end:
        raise ValueError("Bootstrap uses validation rows only (validation_start <= Date < test_start)")
    paired = paired.sort_values("Date").reset_index(drop=True)
    paired["difference"] = paired["model_pnl"] - paired["benchmark_pnl"]
    return paired.loc[:, ["Date", "model_pnl", "benchmark_pnl", "difference"]]


def block_indices(starts: np.ndarray, block_length: int, n: int) -> np.ndarray:
    """Session indices of each replicate: the blocks at ``starts`` (one row per replicate), wrapped
    around the end of the n-session series, concatenated and cut to n."""
    starts = np.asarray(starts)
    runs = (starts[:, :, None] + np.arange(block_length)) % n
    return runs.reshape(len(starts), -1)[:, :n]


def block_starts(n: int, block_length: int, replicates: int, seed: int) -> np.ndarray:
    """Block start positions, one row per replicate, from a fresh ``numpy.random.default_rng(seed)``.

    Depends only on (n, block_length, replicates, seed), so any two series of the same length
    resampled with the same arguments use the same sessions.
    """
    if not 1 <= block_length <= n:
        raise ValueError(f"block_length must be between 1 and the series length ({n})")
    if replicates < 1:
        raise ValueError("replicates must be at least 1")
    return np.random.default_rng(seed).integers(0, n, size=(replicates, -(-n // block_length)))


def circular_block_means(values, block_length: int, replicates: int, seed: int) -> np.ndarray:
    """Mean of each of ``replicates`` circular block resamples of the 1-D series ``values``.

    Every block start is drawn up front by ``block_starts``, so the result depends only on
    (values, block_length, replicates, seed).
    """
    x = np.asarray(values, dtype=float)
    if x.ndim != 1 or x.size == 0 or not np.isfinite(x).all():
        raise ValueError("Values must be a nonempty 1-D series of finite numbers")
    n = x.size
    starts = block_starts(n, block_length, replicates, seed)
    means = np.empty(replicates)
    for first in range(0, replicates, _CHUNK):
        batch = starts[first:first + _CHUNK]
        means[first:first + len(batch)] = x[block_indices(batch, block_length, n)].mean(axis=1)
    return means


def percentile_interval(values, block_length: int, replicates: int, seed: int) -> tuple[float, float, np.ndarray]:
    """95% percentile interval (linear interpolation) of the circular block-bootstrap means of ``values``.

    Returns (lower, upper, resampled means). Shared by the validation tables and the frozen test
    scoring (``final_test``); callers check which period their series comes from.
    """
    means = circular_block_means(values, block_length, replicates, seed)
    tail = (1 - CONFIDENCE) / 2 * 100
    lower, upper = np.percentile(means, [tail, 100 - tail], method="linear")
    return float(lower), float(upper), means


def bootstrap_table(daily: pd.DataFrame, config: dict, scenario: str | None = None,
                    model: str = "logistic", benchmark: str = "vix_rule",
                    block_lengths=BLOCK_LENGTHS, replicates: int = REPLICATES,
                    seed: int | None = None) -> pd.DataFrame:
    """One row per block length: validation point estimate of mean(model - benchmark) and its interval.

    ``scenario`` defaults to ``config["pnl"]["selection_scenario"]`` and ``seed`` to
    ``config["project"]["seed"]``. Each block length uses its own generator seeded with ``seed``.
    """
    scenario = config["pnl"]["selection_scenario"] if scenario is None else scenario
    seed = int(config["project"]["seed"] if seed is None else seed)
    paired = paired_differences(daily, config, scenario, model, benchmark)
    difference = paired["difference"].to_numpy()
    rows = []
    for block_length in block_lengths:
        lower, upper, means = percentile_interval(difference, int(block_length), int(replicates), seed)
        rows.append({
            "validation_start": paired["Date"].iloc[0].strftime("%Y-%m-%d"),
            "validation_end": paired["Date"].iloc[-1].strftime("%Y-%m-%d"),
            "paired_sessions": len(paired), "scenario": scenario, "model": model, "benchmark": benchmark,
            "point_estimate_usd_per_day": float(difference.mean()),
            "ci_lower_usd_per_day": float(lower), "ci_upper_usd_per_day": float(upper),
            "confidence_level": CONFIDENCE, "interval_includes_zero": bool(lower <= 0 <= upper),
            "bootstrap_mean_usd_per_day": float(means.mean()), "block_length": int(block_length),
            "seed": seed, "replicates": int(replicates), "method": METHOD,
        })
    return pd.DataFrame(rows, columns=list(COLUMNS))


def scenario_order(config: dict) -> list[str]:
    """P&L scenarios with the selection scenario first, then the rest in ``config.yaml`` order."""
    selection = config["pnl"]["selection_scenario"]
    return [selection, *(name for name in config["pnl"]["scenarios"] if name != selection)]


def bootstrap_comparisons(daily: pd.DataFrame, config: dict, model: str, benchmarks=BENCHMARKS,
                          block_lengths=BLOCK_LENGTHS, replicates: int = REPLICATES,
                          seed: int | None = None) -> pd.DataFrame:
    """``bootstrap_table`` for ``model`` against each benchmark (skipping itself) in every scenario.

    Rows run scenario (selection scenario first), then benchmark, then block length.
    """
    tables = [bootstrap_table(daily, config, scenario, model, benchmark, block_lengths, replicates, seed)
              for scenario in scenario_order(config) for benchmark in benchmarks if benchmark != model]
    return pd.concat(tables, ignore_index=True)


def bootstrap_distribution(daily: pd.DataFrame, config: dict, model: str, benchmark: str = "vix_rule",
                           scenario: str | None = None, block_length: int = BLOCK_LENGTHS[0],
                           replicates: int = REPLICATES, seed: int | None = None) -> pd.DataFrame:
    """The resampled means behind one ``bootstrap_table`` row, one row per replicate, for plotting."""
    scenario = config["pnl"]["selection_scenario"] if scenario is None else scenario
    seed = int(config["project"]["seed"] if seed is None else seed)
    difference = paired_differences(daily, config, scenario, model, benchmark)["difference"].to_numpy()
    means = circular_block_means(difference, int(block_length), int(replicates), seed)
    return pd.DataFrame({"scenario": scenario, "model": model, "benchmark": benchmark,
                         "block_length": int(block_length), "seed": seed, "replicate": np.arange(1, replicates + 1),
                         "mean_difference_usd_per_day": means})
