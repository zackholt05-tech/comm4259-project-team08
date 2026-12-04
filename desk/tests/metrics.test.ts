/**
 * Metric tests: ROC AUC and average precision on a hand-checked fixture with
 * ties, parity with model_comparison.csv for every scored policy (computed
 * from the staged validation scores), confusion counts and P&L at the frozen
 * cutoffs, and the cutoff sweep's endpoints. Local files only.
 */
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { beforeAll, describe, expect, it } from "vitest";

import { readFolder } from "../scripts/stage-data.ts";
import { flagsFor, resultFor, scoresFor } from "../src/data/derive.ts";
import { atCutoff, averagePrecision, cutoffSteps, prCurve, rocAuc, rocCurve, sweep } from "../src/data/metrics.ts";
import { buildDeskData } from "../src/data/stage.ts";
import { SCENARIOS, SCORED, type DeskData, type Flag } from "../src/data/types.ts";

const RESULTS = resolve(dirname(fileURLToPath(import.meta.url)), "../../dashboard/results");
let data: DeskData;

beforeAll(() => {
  data = buildDeskData(readFolder(RESULTS)).data;
});

describe("metrics on a fixture with tied scores", () => {
  const scores = [0.9, 0.8, 0.8, 0.3, 0.3, 0.1];
  const labels: Flag[] = [1, 1, 0, 1, 0, 0];

  it("counts a tied positive-negative pair as one half in ROC AUC", () => {
    // Pairs won: 3 + 2.5 + 1.5 of 9.
    expect(rocAuc(scores, labels)).toBeCloseTo(7 / 9, 12);
  });

  it("computes step-wise average precision over distinct cutoffs", () => {
    // (1/3)(1) + (1/3)(2/3) + (1/3)(3/5)
    expect(averagePrecision(scores, labels)).toBeCloseTo(34 / 45, 12);
  });

  it("draws one curve point per distinct cutoff", () => {
    expect(rocCurve(scores, labels).map((p) => [p.x, p.y])).toEqual([[0, 0], [0, 1 / 3], [1 / 3, 2 / 3], [2 / 3, 1], [1, 1]]);
    expect(prCurve(scores, labels).map((p) => p.y)).toEqual([1, 2 / 3, 3 / 5, 1 / 2]);
  });

  it("treats a score equal to the cutoff as defensive", () => {
    const payoff = { TN: 1, FP: -1, FN: -10, TP: 2 };
    const result = atCutoff(scores, labels, payoff, 0.8);
    expect([result.tp, result.fp, result.fn, result.tn]).toEqual([2, 1, 1, 2]);
    expect(result.meanPnl).toBeCloseTo((2 * 2 - 1 - 10 + 2 * 1) / 6, 12);
  });
});

describe("parity with model_comparison.csv", () => {
  it("reproduces the exported ROC AUC and AP for logistic, decision tree, random forest and VIX", () => {
    for (const policy of ["logistic", "decision_tree", "random_forest", "vix_rule"] as const) {
      const scores = scoresFor(data, policy) as number[];
      const exported = resultFor(data, "medium", policy);
      expect(rocAuc(scores, data.validation.label)).toBeCloseTo(exported.rocAuc as number, 9);
      expect(averagePrecision(scores, data.validation.label)).toBeCloseTo(exported.averagePrecision as number, 9);
    }
  });

  it("pins the neural net's known gap: two exported probabilities round to 1 and tie", () => {
    // validation_predictions.csv writes 10 significant digits, so a high-volatility session
    // and a calm one both read 1.0; recomputed from the file, that one pair counts one half.
    const scores = data.validation.challengers.mlp;
    const exported = resultFor(data, "medium", "mlp");
    const positives = data.validation.label.filter((l) => l === 1).length;
    const negatives = data.validation.label.length - positives;
    expect(scores.filter((s) => s === 1).length).toBe(2);
    expect((exported.rocAuc as number) - rocAuc(scores, data.validation.label)).toBeCloseTo(0.5 / (positives * negatives), 9);
    expect((exported.averagePrecision as number) - averagePrecision(scores, data.validation.label)).toBeCloseTo(0.5 / positives, 9);
  });

  it("gives each scored policy's exported counts and P&L at its frozen cutoff, in every case", () => {
    for (const scenario of SCENARIOS) {
      for (const policy of SCORED) {
        const exported = resultFor(data, scenario, policy);
        const result = atCutoff(scoresFor(data, policy) as number[], data.validation.label, data.scenarios[scenario].payoff, data.thresholds[scenario][policy] as number);
        expect([result.tn, result.fp, result.fn, result.tp], `${scenario} ${policy}`).toEqual([exported.tn, exported.fp, exported.fn, exported.tp]);
        expect(result.meanPnl).toBeCloseTo(exported.expectedDailyProfit, 3);
        const flags = flagsFor(data, scenario, policy);
        expect(flags.filter((f) => f === 1).length).toBe(exported.tp + exported.fp);
      }
    }
  });

  it("sweeps from always defensive to always normal, passing through the frozen cutoff", () => {
    for (const policy of SCORED) {
      const scores = scoresFor(data, policy) as number[];
      const frozen = data.thresholds.high[policy] as number;
      const cutoffs = cutoffSteps(scores, frozen);
      const results = sweep(scores, data.validation.label, data.scenarios.high.payoff, cutoffs);
      expect(results[0]?.meanPnl).toBeCloseTo(resultFor(data, "high", "always_defensive").expectedDailyProfit, 3);
      expect(results.at(-1)?.meanPnl).toBeCloseTo(resultFor(data, "high", "always_normal").expectedDailyProfit, 3);
      const at = results[cutoffs.indexOf(frozen)];
      const direct = atCutoff(scores, data.validation.label, data.scenarios.high.payoff, frozen);
      expect(at && [at.tp, at.fp]).toEqual([direct.tp, direct.fp]);
      expect(at?.meanPnl).toBeCloseTo(direct.meanPnl, 9);
    }
  });
});
