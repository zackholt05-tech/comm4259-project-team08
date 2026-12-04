/**
 * Adapter tests: the staged snapshot matches the committed exports in
 * ../dashboard/results/, and the stage refuses tampered, unlisted,
 * out-of-window or test-scored input. Reads local files only (no network).
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { beforeAll, describe, expect, it } from "vitest";

import { readFolder } from "../scripts/stage-data.ts";
import { cells, ExportError, parseCsv } from "../src/data/csv.ts";
import { briefAt, intervalFor, latestBrief, resultFor, whatIf } from "../src/data/derive.ts";
import { driverRows, otherTerms } from "../src/data/drivers.ts";
import { postureMatrix, replayRows } from "../src/data/replay.ts";
import { parseDeskData } from "../src/data/load.ts";
import { buildDeskData, type ExportFolder } from "../src/data/stage.ts";
import { SCENARIOS, type DeskData } from "../src/data/types.ts";
import { formatPercent, formatVix } from "../src/lib/format.ts";

const RESULTS = resolve(dirname(fileURLToPath(import.meta.url)), "../../dashboard/results");
const sha = (text: string) => createHash("sha256").update(text).digest("hex");

/** Rows of a simple export CSV (no quoted commas in the columns read here). */
function csv(name: string): Record<string, string>[] {
  const [header, ...rows] = readFileSync(resolve(RESULTS, name), "utf8").trim().split(/\r?\n/);
  const columns = (header as string).split(",");
  return rows.map((line) => Object.fromEntries(line.split(",").map((value, i) => [columns[i], value])));
}

let folder: ExportFolder;
let data: DeskData;

beforeAll(() => {
  folder = readFolder(RESULTS);
  data = buildDeskData(folder).data;
});

function copy(): ExportFolder {
  return { manifest: folder.manifest, files: { ...folder.files }, raw: folder.raw };
}

/** Replaces a file and re-records its hash in manifest.json, so later checks (not integrity) are what fail. */
function rewrite(target: ExportFolder, name: string, text: string) {
  const digest = sha(text);
  target.files[name] = { text, sha256: digest };
  const manifest = JSON.parse(target.manifest) as { files: Record<string, string> };
  manifest.files[name] = digest;
  target.manifest = JSON.stringify(manifest);
}

function withManifest(change: (manifest: Record<string, unknown>) => void): ExportFolder {
  const target = copy();
  const manifest = JSON.parse(target.manifest) as Record<string, unknown>;
  change(manifest);
  target.manifest = JSON.stringify(manifest);
  return target;
}

describe("staged snapshot matches the exports", () => {
  it("round-trips through the browser schema check unchanged", () => {
    expect(parseDeskData(JSON.parse(JSON.stringify(data)))).toEqual(data);
  });

  it("shows the medium-case brief for the last signal session as exported", () => {
    const rows = csv("latest_signal.csv").filter((r) => r.scenario === "medium");
    const last = rows.map((r) => r.Date as string).sort().at(-1) as string;
    const vix = rows.find((r) => r.Date === last && r.policy === "vix_rule") as Record<string, string>;
    const logistic = rows.find((r) => r.Date === last && r.policy === "logistic") as Record<string, string>;
    const brief = latestBrief(data, "medium");

    expect(brief.date).toBe(last);
    expect(brief.date).toBe("2026-10-16");
    expect(brief.vix.score).toBe(Number(vix.score));
    // Cutoffs come from model_run.json; the CSV repeats them at lower precision.
    expect(brief.vix.threshold).toBeCloseTo(Number(vix.threshold), 6);
    expect(brief.logistic.score).toBe(Number(logistic.score));
    expect(brief.logistic.threshold).toBeCloseTo(Number(logistic.threshold), 6);
    expect([brief.vix.defensive, brief.logistic.defensive]).toEqual([Number(vix.defensive), Number(logistic.defensive)]);
    // As displayed in the Desk Brief (spec acceptance case).
    expect([formatVix(brief.vix.score), formatVix(brief.vix.threshold)]).toEqual(["16.46", "20.05"]);
    expect([formatPercent(brief.logistic.score, 2), formatPercent(brief.logistic.threshold, 2)]).toEqual(["6.69%", "44.11%"]);
    expect([brief.vix.defensive, brief.logistic.defensive, brief.agree, brief.stale]).toEqual([0, 0, true, false]);
  });

  it("gives every signal session's brief in every case as exported; only the last is the newest", () => {
    const rows = csv("latest_signal.csv");
    for (const scenario of SCENARIOS) {
      const dates = [...new Set(rows.filter((r) => r.scenario === scenario).map((r) => r.Date as string))].sort();
      expect(data.latest.dates).toEqual(dates);
      dates.forEach((date, index) => {
        const pick = (policy: string) => rows.find((r) => r.scenario === scenario && r.Date === date && r.policy === policy) as Record<string, string>;
        const brief = briefAt(data, scenario, index);
        expect(brief.date).toBe(date);
        expect([brief.vix.score, brief.logistic.score]).toEqual([Number(pick("vix_rule").score), Number(pick("logistic").score)]);
        expect([brief.vix.defensive, brief.logistic.defensive]).toEqual([Number(pick("vix_rule").defensive), Number(pick("logistic").defensive)]);
        expect(brief.agree).toBe(brief.vix.defensive === brief.logistic.defensive);
        expect(brief.newest).toBe(index === dates.length - 1);
        expect(brief.vix.margin).toBeCloseTo(brief.vix.score - brief.vix.threshold, 12);
      });
    }
    expect(latestBrief(data, "high")).toEqual(briefAt(data, "high", data.latest.dates.length - 1));
  });

  it("joins every input's coefficient and importance as exported; the other terms stay apart", () => {
    const rows = driverRows(data);
    const importance = csv("permutation_importance.csv");
    expect(rows.map((r) => r.feature)).toEqual(importance.map((r) => r.feature));
    for (const row of rows) {
      const imp = importance.find((r) => r.feature === row.feature) as Record<string, string>;
      expect(row.imp?.meanDrop).toBe(Number(imp.mean_ap_decrease));
      expect(row.coef?.termType).toBe("standardized_numeric");
      expect(row.coef?.feature).toBe(row.feature);
    }
    expect(otherTerms(data).map((t) => t.termType)).toEqual(["intercept", "regime_indicator", "regime_indicator"]);
    const withoutCoefficients = driverRows({ ...data, coefficients: null });
    expect(withoutCoefficients.length).toBe(rows.length);
    expect(withoutCoefficients.every((r) => r.coef === null && r.imp !== null)).toBe(true);
  });

  it("keeps the two curated replay examples: same calls, opposite outcomes", () => {
    const rows = replayRows(data, "medium");
    const calm = rows.find((r) => r.date === "2019-10-09");
    const high = rows.find((r) => r.date === "2018-11-26");
    expect(calm && [calm.vixDefensive, calm.defensive, calm.label]).toEqual([1, 0, 0]);
    expect(high && [high.vixDefensive, high.defensive, high.label]).toEqual([1, 0, 1]);
  });

  it("counts 60 medium-case disagreements on validation", () => {
    const m = postureMatrix(replayRows(data, "medium"));
    expect([m.dn.calm, m.dn.high, m.nd.calm, m.nd.high]).toEqual([21, 10, 16, 13]);
    expect(m.dn.sessions + m.nd.sessions).toBe(60);
    expect(m.dd.gap).toBe(0);
    expect(m.nn.gap).toBe(0);
  });

  it("replays every comparison policy at its frozen action: counts and P&L match model_comparison.csv", () => {
    for (const scenario of SCENARIOS) {
      for (const vs of ["logistic", "random_forest", "decision_tree", "mlp"] as const) {
        const exported = csv("model_comparison.csv").find((r) => r.model === vs && r.scenario === scenario) as Record<string, string>;
        const rows = replayRows(data, scenario, vs);
        const m = postureMatrix(rows);
        expect(m.dd.high + m.nd.high).toBe(Number(exported.tp));
        expect(m.dd.calm + m.nd.calm).toBe(Number(exported.fp));
        expect(m.dn.high + m.nn.high).toBe(Number(exported.fn));
        const mean = rows.reduce((total, r) => total + r.pnl.cmp, 0) / rows.length;
        expect(Math.abs(mean - Number(exported.expected_daily_profit))).toBeLessThan(1e-6 * Math.max(1, Math.abs(mean)));
        const gap = Object.values(m).reduce((total, cell) => total + cell.gap, 0) / rows.length;
        expect(Math.abs(gap - (mean - rows.reduce((total, r) => total + r.pnl.vix, 0) / rows.length))).toBeLessThan(1e-6);
      }
    }
  });

  it("reads every policy's validation P&L and confusion counts from model_comparison.csv", () => {
    for (const row of csv("model_comparison.csv")) {
      const scenario = row.scenario as DeskData["scenarios"] extends Record<infer S, unknown> ? S : never;
      const result = resultFor(data, scenario, row.model as never);
      expect(result.expectedDailyProfit).toBeCloseTo(Number(row.expected_daily_profit), 6);
      expect([result.tn, result.fp, result.fn, result.tp]).toEqual([row.tn, row.fp, row.fn, row.tp].map(Number));
    }
    const logistic = resultFor(data, "medium", "logistic");
    expect(logistic.expectedDailyProfit).toBeCloseTo(23517.99, 2);
    expect([logistic.fn, logistic.fp]).toEqual([140, 69]);
  });

  it("reproduces the frozen logistic result when the what-if sits at the frozen cutoff", () => {
    const frozen = data.thresholds.medium.logistic as number;
    const result = whatIf(data, "medium", frozen);
    const exported = resultFor(data, "medium", "logistic");
    // model_comparison.csv rounds the mean to 4 decimals.
    expect(result.meanPnl).toBeCloseTo(exported.expectedDailyProfit, 3);
    expect([result.missed, result.falseAlarms, result.caught]).toEqual([exported.fn, exported.fp, exported.tp]);
  });

  it("keeps the paired-gap interval and its resample histogram as exported", () => {
    const gap = intervalFor(data, "medium", "vix_rule", 20);
    const row = csv("pnl_bootstrap.csv").find((r) => r.scenario === "medium" && r.benchmark === "vix_rule" && r.block_length === "20");
    expect(gap && row).toBeTruthy();
    expect(gap?.point).toBe(Number(row?.point_estimate_usd_per_day));
    expect([gap?.lower, gap?.upper]).toEqual([Number(row?.ci_lower_usd_per_day), Number(row?.ci_upper_usd_per_day)]);
    expect(gap?.includesZero).toBe(true);
    expect(data.distribution.mean).toBeCloseTo(918.87, 1);
    expect(data.distribution.counts.reduce((a, b) => a + b, 0)).toBe(data.distribution.replicates);
  });

  it("payoffs follow the P&L formula stated in Methods, in every cost case", () => {
    for (const scenario of SCENARIOS) {
      const c = data.scenarios[scenario];
      const revenue = (c.dailyVolumeUsd * c.halfSpreadBps) / 1e4;
      const calm = (c.inventoryUsd * c.calmAdverseMovePct) / 100;
      const turbulent = (c.inventoryUsd * c.turbulentAdverseMovePct) / 100;
      expect(c.payoff.TN).toBeCloseTo(revenue - calm, 2);
      expect(c.payoff.FN).toBeCloseTo(revenue - turbulent, 2);
      expect(c.payoff.FP).toBeCloseTo(c.flowRetainedCalm * c.defensiveSpreadMultiplier * revenue - c.defensiveInventoryFraction * calm, 2);
      expect(c.payoff.TP).toBeCloseTo(c.flowRetainedTurbulent * c.defensiveSpreadMultiplier * revenue - c.defensiveInventoryFraction * turbulent, 2);
    }
  });

  it("stages validation performance only: no date inside the test period apart from the split bounds", () => {
    const { start, end } = data.splits.test;
    const inTest = [...data.validation.dates, ...data.latest.dates].filter((d) => d >= start && d <= end);
    expect(inTest).toEqual([]);
    expect(data.source.evaluationSplit).toBe("validation");
    expect(Object.keys(data.splits.test).sort()).toEqual(["end", "start"]);
  });
});

describe("the stage refuses bad input", () => {
  it("refuses a file changed after export", () => {
    const target = copy();
    const file = target.files["latest_signal.csv"];
    target.files["latest_signal.csv"] = { text: `${file?.text} `, sha256: sha(`${file?.text} `) };
    expect(() => buildDeskData(target)).toThrow(/latest_signal\.csv changed after export/);
  });

  it("refuses a file not listed in manifest.json", () => {
    const target = copy();
    target.files["test_predictions.csv"] = { text: "Date\n", sha256: sha("Date\n") };
    expect(() => buildDeskData(target)).toThrow(/not listed in manifest\.json: test_predictions\.csv/);
  });

  it("refuses a signal row inside the labeled period", () => {
    const target = copy();
    rewrite(target, "latest_signal.csv", (target.files["latest_signal.csv"]?.text ?? "").replaceAll("2026-09-21", "2026-09-18"));
    expect(() => buildDeskData(target)).toThrow(/latest_signal\.csv: 2026-09-18 is outside the unlabeled window/);
  });

  it("refuses a validation row inside the test period", () => {
    const target = copy();
    rewrite(target, "validation_predictions.csv", (target.files["validation_predictions.csv"]?.text ?? "").replace("\n2015-01-02,", "\n2020-01-02,"));
    expect(() => buildDeskData(target)).toThrow(/validation_predictions\.csv: 2020-01-02 is outside the validation period/);
  });

  it("refuses an export that scored the test period", () => {
    expect(() => buildDeskData(withManifest((m) => { m.test_scored = true; }))).toThrow(/test_scored is not false/);
    expect(() => buildDeskData(withManifest((m) => { m.evaluation_split = "test"; }))).toThrow(/evaluation_split is not "validation"/);
  });

  it("refuses a raw-data manifest that changed or is missing", () => {
    const changed = copy();
    changed.raw = { text: folder.raw?.text ?? "", sha256: "0".repeat(64) };
    expect(() => buildDeskData(changed)).toThrow(/changed since the export/);
    const missing = copy();
    missing.raw = null;
    expect(() => buildDeskData(missing)).toThrow(/could not be read/);
  });
});

describe("cells and the browser schema check", () => {
  it("reads an empty cell as missing, never zero", () => {
    const table = parseCsv("t.csv", "a,b\n1,\n", ["a", "b"]);
    const row = cells(table, table.rows[0] as string[], 0);
    expect(row.optionalNumber("b")).toBeNull();
    expect(row.optionalNumber("a")).toBe(1);
    expect(() => row.number("b")).toThrow(ExportError);
  });

  it("rejects malformed snapshots", () => {
    const good = JSON.parse(JSON.stringify(data)) as Record<string, unknown>;
    expect(() => parseDeskData({})).toThrow();
    expect(() => parseDeskData({ ...good, schema: "closing-desk/1" })).toThrow(/schema/);
    expect(() => parseDeskData({ ...good, source: { ...(good.source as object), evaluationSplit: "test" } })).toThrow(/evaluationSplit/);
    const latest = good.latest as { vix: unknown[] };
    expect(() => parseDeskData({ ...good, latest: { ...latest, vix: ["16.46", ...latest.vix.slice(1)] } })).toThrow();
  });
});
