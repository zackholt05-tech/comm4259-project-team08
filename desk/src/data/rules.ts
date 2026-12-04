/**
 * Policy arithmetic shared by the stage and the browser: the quoting rule
 * (defensive at or above the cutoff), the payoff for one session's outcome
 * cell, and numpy's default percentile. Pure functions, no I/O.
 */
import type { Flag, Payoff } from "./types.ts";

/** Defensive when the score is at or above the training-fit cutoff (the pipeline's `score >= threshold`). */
export function isDefensive(score: number, threshold: number): Flag {
  return score >= threshold ? 1 : 0;
}

/** Modeled P&L (USD per day) for one session: the payoff cell of its outcome and action. */
export function payoffFor(payoff: Payoff, label: Flag, defensive: Flag): number {
  if (label === 1) return defensive ? payoff.TP : payoff.FN;
  return defensive ? payoff.FP : payoff.TN;
}

/** numpy.percentile's default (linear) interpolation on ascending values. */
export function percentile(sorted: readonly number[], q: number): number {
  const position = (sorted.length - 1) * q;
  const low = Math.floor(position);
  const high = Math.ceil(position);
  const a = sorted[low] as number;
  const b = sorted[high] as number;
  return a + (b - a) * (position - low);
}
