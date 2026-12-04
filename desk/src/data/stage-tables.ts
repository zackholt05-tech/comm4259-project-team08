/**
 * Stage, part two: the validation tables. Reads the per-session exports
 * (validation_predictions.csv, daily_pnl.csv) and the summaries built from
 * them (model_comparison.csv, pnl_bootstrap*.csv, auc_bootstrap.csv), and
 * checks each against the others before anything is staged. Only the fields
 * KARG Alpha shows are kept; per-session P&L and the candidates' actions are
 * not copied because every exported value is verified to equal its payoff
 * cell and its score-versus-cutoff rule, which the app applies.
 */
import { cells, parseCsv } from "./csv.ts";
import { check, close } from "./guard.ts";
import { isDefensive, payoffFor, percentile } from "./rules.ts";
import {
  CHALLENGERS, PAIR, POLICIES, SCENARIOS,
  type AucInterval, type Challenger, type Coefficient, type DeskData, type Flag, type PnlInterval, type Policy, type PolicyResult, type Scenario, type ScenarioCosts,
} from "./types.ts";

export type ExportFile = { text: string; sha256: string };
type Thresholds = Record<Scenario, Record<Policy, number | null>>;

function readScenarios(text: string): Record<Scenario, ScenarioCosts> {
  const table = parseCsv("pnl_scenarios.csv", text, [
    "scenario", "daily_volume_usd", "half_spread_bps", "defensive_spread_multiplier", "defensive_flow_retained_calm", "defensive_flow_retained_turbulent",
    "inventory_usd", "defensive_inventory_fraction", "calm_adverse_move_pct", "turbulent_adverse_move_pct", "profit_TN", "profit_FP", "profit_FN", "profit_TP", "break_even_probability",
  ]);
  const out: Partial<Record<Scenario, ScenarioCosts>> = {};
  table.rows.forEach((row, index) => {
    const c = cells(table, row, index);
    const scenario = c.oneOf("scenario", SCENARIOS);
    check(!out[scenario], `pnl_scenarios.csv: duplicate ${scenario}`);
    out[scenario] = {
      dailyVolumeUsd: c.number("daily_volume_usd"), halfSpreadBps: c.number("half_spread_bps"), defensiveSpreadMultiplier: c.number("defensive_spread_multiplier"),
      flowRetainedCalm: c.number("defensive_flow_retained_calm"), flowRetainedTurbulent: c.number("defensive_flow_retained_turbulent"),
      inventoryUsd: c.number("inventory_usd"), defensiveInventoryFraction: c.number("defensive_inventory_fraction"),
      calmAdverseMovePct: c.number("calm_adverse_move_pct"), turbulentAdverseMovePct: c.number("turbulent_adverse_move_pct"),
      payoff: { TN: c.number("profit_TN"), FP: c.number("profit_FP"), FN: c.number("profit_FN"), TP: c.number("profit_TP") },
      breakEvenProbability: c.number("break_even_probability"),
    };
  });
  for (const scenario of SCENARIOS) check(out[scenario], `pnl_scenarios.csv: no ${scenario} row`);
  return out as Record<Scenario, ScenarioCosts>;
}

function readComparison(text: string, thresholds: Thresholds): Record<Scenario, PolicyResult[]> {
  const table = parseCsv("model_comparison.csv", text, [
    "model", "scenario", "threshold", "roc_auc", "average_precision", "precision", "recall", "defensive_rate", "tn", "fp", "fn", "tp", "expected_daily_profit", "break_even_probability",
  ]);
  const out = Object.fromEntries(SCENARIOS.map((s) => [s, [] as PolicyResult[]])) as Record<Scenario, PolicyResult[]>;
  table.rows.forEach((row, index) => {
    const c = cells(table, row, index);
    const policy = c.oneOf("model", POLICIES);
    const scenario = c.oneOf("scenario", SCENARIOS);
    const exported = c.number("threshold");
    const frozen = thresholds[scenario][policy] ?? null;
    if (frozen === null) check(exported === 0.5, `model_comparison.csv row ${index + 2}: ${policy} placeholder threshold is not 0.5`);
    else check(close(exported, frozen), `model_comparison.csv row ${index + 2}: ${policy} ${scenario} cutoff differs from model_run.json`);
    out[scenario].push({
      policy, threshold: frozen, rocAuc: c.optionalNumber("roc_auc"), averagePrecision: c.optionalNumber("average_precision"),
      precision: c.number("precision"), recall: c.number("recall"), defensiveRate: c.number("defensive_rate"),
      tn: c.integer("tn"), fp: c.integer("fp"), fn: c.integer("fn"), tp: c.integer("tp"), expectedDailyProfit: c.number("expected_daily_profit"),
    });
  });
  for (const scenario of SCENARIOS) {
    for (const policy of POLICIES) check(out[scenario].filter((r) => r.policy === policy).length === 1, `model_comparison.csv: expected one ${policy} row in the ${scenario} case`);
  }
  return out;
}

function readValidation(text: string, window: { start: string; end: string; rows: number }) {
  const table = parseCsv("validation_predictions.csv", text, ["Date", "High_Vol_Event", "VIX_Level", "prob_logistic", "prob_decision_tree", "prob_random_forest", "prob_mlp"]);
  check(table.rows.length === window.rows, `validation_predictions.csv has ${table.rows.length} rows; manifest.json splits.validation has ${window.rows}`);
  const dates: string[] = [];
  const label: Flag[] = [];
  const vix: number[] = [];
  const logistic: number[] = [];
  const challengers = Object.fromEntries(CHALLENGERS.map((model) => [model, [] as number[]])) as Record<Challenger, number[]>;
  table.rows.forEach((row, index) => {
    const c = cells(table, row, index);
    const day = c.date("Date");
    check(day >= window.start && day <= window.end, `validation_predictions.csv: ${day} is outside the validation period ${window.start} to ${window.end}`);
    check(!dates.length || (dates.at(-1) as string) < day, `validation_predictions.csv: dates must rise without repeats at ${day}`);
    const probability = (model: string) => {
      const value = c.number(`prob_${model}`);
      check(value >= 0 && value <= 1, `validation_predictions.csv: ${model} probability ${value} on ${day} is outside 0 to 1`);
      return value;
    };
    dates.push(day);
    label.push(c.flag("High_Vol_Event"));
    vix.push(c.number("VIX_Level"));
    logistic.push(probability("logistic"));
    for (const model of CHALLENGERS) challengers[model].push(probability(model));
  });
  return { dates, label, vix, logistic, challengers };
}

/** The exported score behind a policy's action on one validation session; null for the always-policies. */
function scoreOf(base: ReturnType<typeof readValidation>, policy: Policy, at: number): number | null {
  if (policy === "vix_rule") return base.vix[at] as number;
  if (policy === "logistic") return base.logistic[at] as number;
  if (policy === "always_normal" || policy === "always_defensive") return null;
  return base.challengers[policy][at] as number;
}

/** daily_pnl.csv: checks every row (each action follows score >= cutoff), then keeps only the two compared policies' actions. */
function readDaily(text: string, base: ReturnType<typeof readValidation>, scenarios: Record<Scenario, ScenarioCosts>, thresholds: Thresholds, comparison: Record<Scenario, PolicyResult[]>) {
  const table = parseCsv("daily_pnl.csv", text, ["Date", "scenario", "policy", "High_Vol_Event", "defensive", "pnl"]);
  const expected = base.dates.length * SCENARIOS.length * POLICIES.length;
  check(table.rows.length === expected, `daily_pnl.csv has ${table.rows.length} rows; expected ${expected} (${base.dates.length} sessions x 3 cases x 7 policies)`);
  const position = new Map(base.dates.map((day, i) => [day, i]));
  const actions = new Map<string, Flag[]>();
  const sums = new Map<string, { pnl: number; tn: number; fp: number; fn: number; tp: number; n: number }>();
  table.rows.forEach((row, index) => {
    const c = cells(table, row, index);
    const day = c.date("Date");
    const at = position.get(day);
    check(at !== undefined, `daily_pnl.csv: ${day} is not a validation session`);
    const scenario = c.oneOf("scenario", SCENARIOS);
    const policy = c.oneOf("policy", POLICIES);
    const label = c.flag("High_Vol_Event");
    const defensive = c.flag("defensive");
    const pnl = c.number("pnl");
    check(label === base.label[at], `daily_pnl.csv: label on ${day} differs from validation_predictions.csv`);
    check(close(pnl, payoffFor(scenarios[scenario].payoff, label, defensive), 1e-8), `daily_pnl.csv: ${policy} ${scenario} P&L on ${day} is not its pnl_scenarios.csv outcome cell`);
    if (policy === "always_normal") check(defensive === 0, `daily_pnl.csv: always_normal is defensive on ${day}`);
    if (policy === "always_defensive") check(defensive === 1, `daily_pnl.csv: always_defensive is normal on ${day}`);
    const score = scoreOf(base, policy, at);
    if (score !== null) check(defensive === isDefensive(score, thresholds[scenario][policy] as number), `daily_pnl.csv: ${policy} ${scenario} action on ${day} does not follow score >= cutoff`);
    if (policy === "logistic" || policy === "vix_rule") {
      const key = `${scenario}/${policy}`;
      const list = actions.get(key) ?? new Array<Flag>(base.dates.length);
      check(list[at] === undefined, `daily_pnl.csv: duplicate ${policy} ${scenario} row on ${day}`);
      list[at] = defensive;
      actions.set(key, list);
    }
    const key = `${scenario}/${policy}`;
    const sum = sums.get(key) ?? { pnl: 0, tn: 0, fp: 0, fn: 0, tp: 0, n: 0 };
    sum.pnl += pnl;
    sum.n += 1;
    if (label === 1) { if (defensive) sum.tp += 1; else sum.fn += 1; } else if (defensive) sum.fp += 1; else sum.tn += 1;
    sums.set(key, sum);
  });
  for (const scenario of SCENARIOS) {
    for (const result of comparison[scenario]) {
      const sum = sums.get(`${scenario}/${result.policy}`);
      check(sum && sum.n === base.dates.length, `daily_pnl.csv: ${result.policy} ${scenario} does not cover every validation session`);
      check(close(sum.pnl / sum.n, result.expectedDailyProfit, 1e-8), `daily_pnl.csv: ${result.policy} ${scenario} mean P&L differs from model_comparison.csv`);
      check(sum.tn === result.tn && sum.fp === result.fp && sum.fn === result.fn && sum.tp === result.tp, `daily_pnl.csv: ${result.policy} ${scenario} confusion counts differ from model_comparison.csv`);
    }
  }
  const defensive = Object.fromEntries(SCENARIOS.map((scenario) => [scenario, Object.fromEntries(PAIR.map((policy) => {
    const list = actions.get(`${scenario}/${policy}`);
    check(list && list.every((value) => value === 0 || value === 1), `daily_pnl.csv: ${policy} ${scenario} lacks some sessions`);
    return [policy, list];
  }))])) as DeskData["validation"]["defensive"];
  return { ...base, defensive };
}

function readIntervals(text: string, window: { start: string; end: string; rows: number }, selected: Policy): PnlInterval[] {
  const table = parseCsv("pnl_bootstrap.csv", text, [
    "validation_start", "validation_end", "paired_sessions", "scenario", "model", "benchmark", "point_estimate_usd_per_day", "ci_lower_usd_per_day", "ci_upper_usd_per_day",
    "confidence_level", "interval_includes_zero", "bootstrap_mean_usd_per_day", "block_length", "seed", "replicates", "method",
  ]);
  return table.rows.map((row, index) => {
    const c = cells(table, row, index);
    check(c.date("validation_start") === window.start && c.date("validation_end") === window.end, `pnl_bootstrap.csv row ${index + 2}: not the validation period`);
    check(c.integer("paired_sessions") === window.rows, `pnl_bootstrap.csv row ${index + 2}: paired sessions differ from the validation rows`);
    check(c.oneOf("model", POLICIES) === selected, `pnl_bootstrap.csv row ${index + 2}: model is not the selected model`);
    const lower = c.number("ci_lower_usd_per_day");
    const upper = c.number("ci_upper_usd_per_day");
    const includesZero = c.bool("interval_includes_zero");
    check(includesZero === (lower <= 0 && upper >= 0), `pnl_bootstrap.csv row ${index + 2}: interval_includes_zero contradicts its bounds`);
    return {
      scenario: c.oneOf("scenario", SCENARIOS), benchmark: c.oneOf("benchmark", POLICIES), blockLength: c.integer("block_length"),
      point: c.number("point_estimate_usd_per_day"), lower, upper, confidence: c.number("confidence_level"), includesZero,
      bootstrapMean: c.number("bootstrap_mean_usd_per_day"), replicates: c.integer("replicates"), seed: c.integer("seed"), pairedSessions: window.rows,
      method: c.text("method"),
    };
  });
}

const BIN_WIDTH = 200;

function readDistribution(text: string, intervals: PnlInterval[]): DeskData["distribution"] {
  const table = parseCsv("pnl_bootstrap_distribution.csv", text, ["scenario", "model", "benchmark", "block_length", "seed", "replicate", "mean_difference_usd_per_day"]);
  const first = table.rows[0];
  check(first, "pnl_bootstrap_distribution.csv is empty");
  const head = cells(table, first, 0);
  const scenario = head.oneOf("scenario", SCENARIOS);
  const benchmark = head.oneOf("benchmark", POLICIES);
  const blockLength = head.integer("block_length");
  const seed = head.integer("seed");
  const values = table.rows.map((row, index) => {
    const c = cells(table, row, index);
    check(c.text("scenario") === scenario && c.text("benchmark") === benchmark && c.integer("block_length") === blockLength && c.integer("seed") === seed, `pnl_bootstrap_distribution.csv row ${index + 2}: mixes resample sets`);
    check(c.integer("replicate") === index + 1, `pnl_bootstrap_distribution.csv row ${index + 2}: replicate numbers must run 1, 2, 3, ...`);
    return c.number("mean_difference_usd_per_day");
  });
  const row = intervals.find((r) => r.scenario === scenario && r.benchmark === benchmark && r.blockLength === blockLength && r.seed === seed);
  check(row && row.replicates === values.length, "pnl_bootstrap_distribution.csv does not match a pnl_bootstrap.csv row and its replicate count");
  const sorted = [...values].sort((a, b) => a - b);
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  check(close(mean, row.bootstrapMean, 1e-7), `pnl_bootstrap_distribution.csv mean ${mean} differs from bootstrap_mean_usd_per_day ${row.bootstrapMean}`);
  const alpha = (1 - row.confidence) / 2;
  check(close(percentile(sorted, alpha), row.lower, 1e-7) && close(percentile(sorted, 1 - alpha), row.upper, 1e-7), "pnl_bootstrap_distribution.csv does not reproduce its 95% interval");
  const min = sorted[0] as number;
  const max = sorted.at(-1) as number;
  const binStart = Math.floor(min / BIN_WIDTH) * BIN_WIDTH;
  const counts = new Array<number>(Math.floor((max - binStart) / BIN_WIDTH) + 1).fill(0);
  for (const value of values) counts[Math.floor((value - binStart) / BIN_WIDTH)]! += 1;
  return { scenario, benchmark, blockLength, seed, replicates: values.length, binWidth: BIN_WIDTH, binStart, counts, mean, min, max, shareBelowZero: values.filter((v) => v < 0).length / values.length };
}

function readAuc(text: string, window: { start: string; end: string; rows: number }, positives: number): AucInterval[] {
  const table = parseCsv("auc_bootstrap.csv", text, [
    "validation_start", "validation_end", "sessions", "high_vol_sessions", "model", "benchmark", "model_auc", "benchmark_auc", "point_estimate_auc_difference",
    "ci_lower_auc_difference", "ci_upper_auc_difference", "confidence_level", "interval_includes_zero", "bootstrap_mean_auc_difference", "block_length", "seed", "replicates", "method",
  ]);
  return table.rows.map((row, index) => {
    const c = cells(table, row, index);
    check(c.date("validation_start") === window.start && c.date("validation_end") === window.end && c.integer("sessions") === window.rows, `auc_bootstrap.csv row ${index + 2}: not the validation period`);
    check(c.integer("high_vol_sessions") === positives, `auc_bootstrap.csv row ${index + 2}: high-volatility sessions differ from the validation labels`);
    return {
      benchmark: c.oneOf("benchmark", POLICIES), blockLength: c.integer("block_length"), modelAuc: c.number("model_auc"), benchmarkAuc: c.number("benchmark_auc"),
      point: c.number("point_estimate_auc_difference"), lower: c.number("ci_lower_auc_difference"), upper: c.number("ci_upper_auc_difference"),
      confidence: c.number("confidence_level"), includesZero: c.bool("interval_includes_zero"), sessions: window.rows, highVolSessions: positives,
      method: c.text("method"),
    };
  });
}

function readCoefficients(text: string): Coefficient[] {
  const table = parseCsv("logistic_coefficients.csv", text, [
    "term", "term_type", "feature", "regime_cluster", "coefficient", "odds_ratio_per_unit", "input_unit", "training_median_imputation", "training_mean", "training_sd", "training_sessions",
  ]);
  return table.rows.map((row, index) => {
    const c = cells(table, row, index);
    const cluster = c.optionalNumber("regime_cluster");
    const sessions = c.optionalNumber("training_sessions");
    return {
      term: c.text("term"), termType: c.oneOf("term_type", ["intercept", "standardized_numeric", "regime_indicator"] as const), feature: c.text("feature") || null,
      regimeCluster: cluster, coefficient: c.number("coefficient"), oddsRatio: c.optionalNumber("odds_ratio_per_unit"), inputUnit: c.text("input_unit"),
      trainingMedian: c.optionalNumber("training_median_imputation"), trainingMean: c.optionalNumber("training_mean"), trainingSd: c.optionalNumber("training_sd"), trainingSessions: sessions,
    };
  });
}

/** Reads every validation table and cross-checks them; see the file header. */
export function readTables(file: (name: string) => string, files: Record<string, ExportFile>, thresholds: Thresholds, window: { start: string; end: string; rows: number }, selected: Policy) {
  const scenarios = readScenarios(file("pnl_scenarios.csv"));
  const comparison = readComparison(file("model_comparison.csv"), thresholds);
  const base = readValidation(file("validation_predictions.csv"), window);
  const validation = readDaily(file("daily_pnl.csv"), base, scenarios, thresholds, comparison);
  const pnlIntervals = readIntervals(file("pnl_bootstrap.csv"), window, selected);
  const distribution = readDistribution(file("pnl_bootstrap_distribution.csv"), pnlIntervals);
  const positives = validation.label.filter((value) => value === 1).length;
  const aucIntervals = readAuc(file("auc_bootstrap.csv"), window, positives);
  const importanceTable = parseCsv("permutation_importance.csv", file("permutation_importance.csv"), ["feature", "mean_ap_decrease", "std_ap_decrease"]);
  const decisionTable = parseCsv("decision_table.csv", file("decision_table.csv"), ["step_id", "issue", "decision", "alternative_rejected", "reason_with_evidence"]);
  const missingTable = parseCsv("missing_values.csv", file("missing_values.csv"), ["variable", "raw_rows", "raw_missing", "missing_on_spx_calendar", "forward_filled_max_5", "missing_after_fill_and_lag", "lag_sessions"]);
  return {
    scenarios, comparison, validation, pnlIntervals, distribution, aucIntervals,
    coefficients: files["logistic_coefficients.csv"] ? readCoefficients(file("logistic_coefficients.csv")) : null,
    importance: importanceTable.rows.map((row, index) => {
      const c = cells(importanceTable, row, index);
      return { feature: c.text("feature"), meanDrop: c.number("mean_ap_decrease"), sdDrop: c.number("std_ap_decrease") };
    }),
    decisions: decisionTable.rows.map((row, index) => {
      const c = cells(decisionTable, row, index);
      return { stepId: c.text("step_id").trim(), issue: c.text("issue").trim(), decision: c.text("decision").trim(), rejected: c.text("alternative_rejected").trim(), reason: c.text("reason_with_evidence").trim() };
    }),
    missing: missingTable.rows.map((row, index) => {
      const c = cells(missingTable, row, index);
      return {
        variable: c.text("variable"), rawRows: c.integer("raw_rows"), rawMissing: c.integer("raw_missing"), missingOnCalendar: c.integer("missing_on_spx_calendar"),
        forwardFilled: c.integer("forward_filled_max_5"), missingAfterFillAndLag: c.integer("missing_after_fill_and_lag"), lagSessions: c.integer("lag_sessions"),
      };
    }),
  };
}
