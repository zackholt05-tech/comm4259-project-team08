/**
 * Model lab views of the checked snapshot: the leaderboard of every tested
 * policy in one cost case (frozen, exported values; differences between
 * them are the only arithmetic), each policy's role, its score formatted in
 * its own unit, and how its modeled P&L gap to a benchmark built up over
 * the validation sessions. Pure functions over DeskData.
 */
import { flagsFor, resultFor } from "./derive.ts";
import { payoffFor } from "./rules.ts";
import type { DeskData, Flag, Policy, Scenario } from "./types.ts";
import { formatProbability, formatVix } from "../lib/format.ts";

export const ROLE: Record<Policy, string> = {
  vix_rule: "Governs quotes",
  logistic: "Shadow signal",
  random_forest: "Candidate, not adopted",
  decision_tree: "Candidate, not adopted",
  mlp: "Candidate, not adopted",
  always_normal: "Baseline: never defensive",
  always_defensive: "Baseline: always defensive",
};

/** Leaderboard order before any sort: the governing rule, the shadow signal, the candidates, the baselines. */
export const LAB_ORDER: readonly Policy[] = ["vix_rule", "logistic", "random_forest", "decision_tree", "mlp", "always_normal", "always_defensive"];

export type BoardRow = {
  policy: Policy;
  role: string;
  /** Modeled P&L, USD per day. */
  profit: number;
  /** Modeled P&L minus the VIX rule's, USD per day. */
  vsVix: number;
  missed: number;
  falseAlarms: number;
  caught: number;
  defensiveShare: number;
  /** null when the policy is never defensive (no defensive call to be right about). */
  precision: number | null;
  recall: number;
  auc: number | null;
  ap: number | null;
  threshold: number | null;
};

export function leaderboard(data: DeskData, scenario: Scenario): BoardRow[] {
  const vix = resultFor(data, scenario, "vix_rule").expectedDailyProfit;
  return LAB_ORDER.map((policy) => {
    const r = resultFor(data, scenario, policy);
    return {
      policy, role: ROLE[policy], profit: r.expectedDailyProfit, vsVix: r.expectedDailyProfit - vix,
      missed: r.fn, falseAlarms: r.fp, caught: r.tp, defensiveShare: r.defensiveRate,
      precision: r.tp + r.fp ? r.precision : null, recall: r.recall, auc: r.rocAuc, ap: r.averagePrecision, threshold: r.threshold,
    };
  });
}

/** A score or cutoff in its policy's unit: VIX points, or a probability; Infinity is "above every score". */
export function formatScore(policy: Policy, value: number): string {
  if (value === Infinity) return "above every score";
  return policy === "vix_rule" ? `${formatVix(value)} pts` : formatProbability(value);
}

export type GapSeries = {
  dates: string[];
  /** Modeled P&L per session, USD, for the policy and the benchmark. */
  policy: number[];
  benchmark: number[];
  /** Running total of policy − benchmark, USD. */
  cumulative: number[];
};

/** Session-by-session modeled P&L of a policy and a benchmark at their frozen actions, and the running gap. */
export function gapOverTime(data: DeskData, scenario: Scenario, policy: Policy, benchmark: Policy = "vix_rule"): GapSeries {
  const payoff = data.scenarios[scenario].payoff;
  const labels = data.validation.label;
  const pnl = (flags: Flag[]) => flags.map((flag, i) => payoffFor(payoff, labels[i] as Flag, flag));
  const a = pnl(flagsFor(data, scenario, policy));
  const b = pnl(flagsFor(data, scenario, benchmark));
  let total = 0;
  const cumulative = a.map((value, i) => (total += value - (b[i] as number)));
  return { dates: data.validation.dates, policy: a, benchmark: b, cumulative };
}
