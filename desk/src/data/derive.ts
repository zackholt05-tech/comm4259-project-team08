/**
 * Views of the checked snapshot: the latest posture pair, each policy's
 * scores and frozen actions, frozen policy results and the validation-only
 * what-if (replay rows are in replay.ts). Pure functions over DeskData; nothing here fits, scores or reads
 * anything beyond the staged exports. The pair's frozen actions are the
 * exported flags; the candidates' are score >= frozen cutoff, which the stage
 * checked against every row of daily_pnl.csv. Cutoffs move only in what-ifs.
 */
import { isDefensive, payoffFor } from "./rules.ts";
import type { DeskData, Flag, PairPolicy, PnlInterval, Policy, PolicyResult, Scenario } from "./types.ts";

export const POLICY_LABEL: Record<Policy, string> = {
  vix_rule: "VIX rule",
  logistic: "Logistic",
  always_normal: "Always normal",
  always_defensive: "Always defensive",
  random_forest: "Random forest",
  decision_tree: "Decision tree",
  mlp: "Neural net (MLP)",
};

/** Names inside a sentence ("VIX rule Defensive, random forest Normal"). */
export const POLICY_NOUN: Record<Policy, string> = {
  vix_rule: "VIX rule",
  logistic: "logistic",
  always_normal: "always normal",
  always_defensive: "always defensive",
  random_forest: "random forest",
  decision_tree: "decision tree",
  mlp: "neural net (MLP)",
};

export const SCENARIO_LABEL: Record<Scenario, string> = { low: "Low", medium: "Medium", high: "High" };

export const posture = (flagValue: Flag) => (flagValue ? "Defensive" : "Normal");

export type Signal = { policy: PairPolicy; score: number; threshold: number; defensive: Flag; margin: number };

export type Brief = {
  date: string;
  index: number;
  vix: Signal;
  logistic: Signal;
  agree: boolean;
  /** True for the last signal session in the snapshot. */
  newest: boolean;
  /** True when the last signal session is earlier than the last market session in the snapshot. */
  stale: boolean;
  sessions: number;
};

/** The pair of postures on one signal session (an index into latest.dates), in one cost case. */
export function briefAt(data: DeskData, scenario: Scenario, index: number): Brief {
  const { latest } = data;
  const last = latest.dates.length - 1;
  const signal = (policy: PairPolicy, score: number): Signal => {
    const threshold = data.thresholds[scenario][policy] as number;
    return { policy, score, threshold, defensive: latest.defensive[scenario][policy][index] as Flag, margin: score - threshold };
  };
  const vix = signal("vix_rule", latest.vix[index] as number);
  const logistic = signal("logistic", latest.logistic[index] as number);
  const date = latest.dates[index] as string;
  const newestDate = latest.dates[last] as string;
  return { date, index, vix, logistic, agree: vix.defensive === logistic.defensive, newest: index === last, stale: newestDate < data.snapshot.dataEnd, sessions: latest.dates.length };
}

/** The pair of postures on the last unlabeled session, in one cost case. */
export function latestBrief(data: DeskData, scenario: Scenario): Brief {
  return briefAt(data, scenario, data.latest.dates.length - 1);
}

/** A policy's validation scores (VIX points or a probability); null for the two always-policies. */
export function scoresFor(data: DeskData, policy: Policy): number[] | null {
  const { validation } = data;
  if (policy === "vix_rule") return validation.vix;
  if (policy === "logistic") return validation.logistic;
  if (policy === "always_normal" || policy === "always_defensive") return null;
  return validation.challengers[policy];
}

/** A policy's frozen validation actions in one cost case, one flag per session. */
export function flagsFor(data: DeskData, scenario: Scenario, policy: Policy): Flag[] {
  const { validation } = data;
  if (policy === "vix_rule" || policy === "logistic") return validation.defensive[scenario][policy];
  if (policy === "always_normal") return validation.dates.map((): Flag => 0);
  if (policy === "always_defensive") return validation.dates.map((): Flag => 1);
  const threshold = data.thresholds[scenario][policy] as number;
  return validation.challengers[policy].map((score) => isDefensive(score, threshold));
}

export function resultFor(data: DeskData, scenario: Scenario, policy: Policy): PolicyResult {
  return data.comparison[scenario].find((r) => r.policy === policy) as PolicyResult;
}

export function intervalFor(data: DeskData, scenario: Scenario, benchmark: Policy, blockLength = 20): PnlInterval | null {
  return data.pnlIntervals.find((r) => r.scenario === scenario && r.benchmark === benchmark && r.blockLength === blockLength) ?? null;
}

export type WhatIf = { threshold: number; defensiveDays: number; missed: number; falseAlarms: number; caught: number; meanPnl: number };

/** Validation-only what-if: re-applies a logistic cutoff to the validation probabilities. Never changes the shadow policy. */
export function whatIf(data: DeskData, scenario: Scenario, threshold: number): WhatIf {
  const { validation } = data;
  const payoff = data.scenarios[scenario].payoff;
  let total = 0;
  let defensiveDays = 0;
  let missed = 0;
  let falseAlarms = 0;
  let caught = 0;
  validation.logistic.forEach((probability, index) => {
    const label = validation.label[index] as Flag;
    const defensive = isDefensive(probability, threshold);
    total += payoffFor(payoff, label, defensive);
    defensiveDays += defensive;
    if (label && !defensive) missed += 1;
    if (!label && defensive) falseAlarms += 1;
    if (label && defensive) caught += 1;
  });
  return { threshold, defensiveDays, missed, falseAlarms, caught, meanPnl: total / validation.dates.length };
}

/** Year of a calendar date. */
export const yearOf = (date: string) => date.slice(0, 4);

/** Distinct years present in the validation sessions, ascending. */
export function validationYears(data: DeskData): string[] {
  return [...new Set(data.validation.dates.map(yearOf))];
}
