/**
 * Classifier metrics over validation scores, computed in the browser for the
 * model lab: ROC AUC (ties count one half), average precision (scikit-learn's
 * step-wise definition), the ROC and precision-recall curves, confusion counts
 * and mean P&L at any cutoff, and the sweep of every distinct cutoff. The app
 * shows the exported AUC and AP for each frozen policy; these functions draw
 * the curves and answer "what if the cutoff moved". Pure, no I/O.
 *
 * A session is defensive when its score is at or above the cutoff
 * (rules.isDefensive), the same rule the pipeline froze.
 */
import { payoffFor } from "./rules.ts";
import type { Flag, Payoff } from "./types.ts";

export type Confusion = { tn: number; fp: number; fn: number; tp: number };

export type CutoffResult = Confusion & {
  threshold: number;
  /** Share of sessions quoted defensively, 0–1. */
  defensiveShare: number;
  /** Mean modeled P&L, USD per day. */
  meanPnl: number;
  /** null when no session is defensive (precision is undefined). */
  precision: number | null;
  recall: number;
};

/** Sessions sorted by score, highest first, with their labels. */
function descending(scores: readonly number[], labels: readonly Flag[]) {
  return scores.map((score, i) => ({ score, label: labels[i] as Flag })).sort((a, b) => b.score - a.score);
}

/**
 * Cumulative counts at each distinct score, highest first: taking every session at or above
 * that score as defensive gives `tp` true and `fp` false alarms.
 */
function steps(scores: readonly number[], labels: readonly Flag[]) {
  const sorted = descending(scores, labels);
  const out: { score: number; tp: number; fp: number }[] = [];
  let tp = 0;
  let fp = 0;
  sorted.forEach((s, i) => {
    if (s.label) tp += 1; else fp += 1;
    const next = sorted[i + 1];
    if (!next || next.score !== s.score) out.push({ score: s.score, tp, fp });
  });
  return out;
}

const totals = (labels: readonly Flag[]) => {
  const positives = labels.reduce<number>((sum, l) => sum + l, 0);
  return { positives, negatives: labels.length - positives };
};

/** Area under the ROC curve; tied scores count one half (the Mann-Whitney statistic). */
export function rocAuc(scores: readonly number[], labels: readonly Flag[]): number {
  const { positives, negatives } = totals(labels);
  if (!positives || !negatives) return NaN;
  let area = 0;
  let prevTp = 0;
  let prevFp = 0;
  for (const s of steps(scores, labels)) {
    area += (s.fp - prevFp) * (s.tp + prevTp) / 2;
    prevTp = s.tp;
    prevFp = s.fp;
  }
  return area / (positives * negatives);
}

/** Average precision as scikit-learn computes it: sum over distinct cutoffs of (recall gained) x precision. */
export function averagePrecision(scores: readonly number[], labels: readonly Flag[]): number {
  const { positives } = totals(labels);
  if (!positives) return NaN;
  let ap = 0;
  let prevRecall = 0;
  for (const s of steps(scores, labels)) {
    const recall = s.tp / positives;
    ap += (recall - prevRecall) * (s.tp / (s.tp + s.fp));
    prevRecall = recall;
  }
  return ap;
}

export type CurvePoint = { x: number; y: number; threshold: number };

/** ROC curve from (0, 0): false-positive rate against true-positive rate at each distinct cutoff. */
export function rocCurve(scores: readonly number[], labels: readonly Flag[]): CurvePoint[] {
  const { positives, negatives } = totals(labels);
  return [{ x: 0, y: 0, threshold: Infinity }, ...steps(scores, labels).map((s) => ({ x: s.fp / negatives, y: s.tp / positives, threshold: s.score }))];
}

/** Precision-recall curve at each distinct cutoff: recall on x, precision on y. */
export function prCurve(scores: readonly number[], labels: readonly Flag[]): CurvePoint[] {
  const { positives } = totals(labels);
  return steps(scores, labels).map((s) => ({ x: s.tp / positives, y: s.tp / (s.tp + s.fp), threshold: s.score }));
}

/** Confusion counts and mean P&L when every session scoring at or above `threshold` is defensive. */
export function atCutoff(scores: readonly number[], labels: readonly Flag[], payoff: Payoff, threshold: number): CutoffResult {
  const counts: Confusion = { tn: 0, fp: 0, fn: 0, tp: 0 };
  let total = 0;
  scores.forEach((score, i) => {
    const label = labels[i] as Flag;
    const defensive: Flag = score >= threshold ? 1 : 0;
    total += payoffFor(payoff, label, defensive);
    if (label) { if (defensive) counts.tp += 1; else counts.fn += 1; } else if (defensive) counts.fp += 1; else counts.tn += 1;
  });
  return summarize(counts, threshold, total, scores.length);
}

function summarize(counts: Confusion, threshold: number, total: number, n: number): CutoffResult {
  const defensive = counts.tp + counts.fp;
  return {
    ...counts, threshold, defensiveShare: defensive / n, meanPnl: total / n,
    precision: defensive ? counts.tp / defensive : null, recall: counts.tp / (counts.tp + counts.fn),
  };
}

/**
 * Every cutoff that changes the outcome, ascending: each distinct score, the frozen cutoff
 * if it is not one of them, and Infinity (no session defensive) last.
 */
export function cutoffSteps(scores: readonly number[], frozen: number | null): number[] {
  const values = new Set(scores);
  if (frozen !== null) values.add(frozen);
  return [...values].sort((a, b) => a - b).concat(Infinity);
}

/** The result at each of `cutoffs` (ascending) in one pass over the sorted scores. */
export function sweep(scores: readonly number[], labels: readonly Flag[], payoff: Payoff, cutoffs: readonly number[]): CutoffResult[] {
  const sorted = descending(scores, labels);
  const { positives, negatives } = totals(labels);
  const n = scores.length;
  const out: CutoffResult[] = new Array(cutoffs.length);
  let tp = 0;
  let fp = 0;
  let at = 0;
  // Walk cutoffs from the highest down, adding sessions whose score reaches each one.
  for (let c = cutoffs.length - 1; c >= 0; c -= 1) {
    const threshold = cutoffs[c] as number;
    while (at < n && (sorted[at] as { score: number }).score >= threshold) {
      if ((sorted[at] as { label: Flag }).label) tp += 1; else fp += 1;
      at += 1;
    }
    const counts = { tp, fp, fn: positives - tp, tn: negatives - fp };
    const total = counts.tn * payoff.TN + counts.fp * payoff.FP + counts.fn * payoff.FN + counts.tp * payoff.TP;
    out[c] = summarize(counts, threshold, total, n);
  }
  return out;
}
