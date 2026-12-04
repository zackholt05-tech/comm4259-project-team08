/**
 * Launch report tests: the launch page's statements are read verbatim from
 * the team's memo (README.md §2), its result from §1, and the stage refuses a
 * memo whose §1, §4.4, test window or cost case disagree. Expected values come
 * from the memo, the manifest and model_run.json, never typed here.
 */
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { beforeAll, describe, expect, it } from "vitest";

import { readFolder, readMemo } from "../scripts/stage-data.ts";
import { parseLaunch, type LaunchData } from "../src/data/launch.ts";
import { buildLaunch, sentences, type MemoFile } from "../src/data/stage-launch.ts";

const RESULTS = resolve(dirname(fileURLToPath(import.meta.url)), "../../dashboard/results");

let memo: MemoFile;
let manifest: string;
let modelRun: string;
let launch: LaunchData;

beforeAll(() => {
  memo = readMemo(resolve(RESULTS, "..", ".."));
  const folder = readFolder(RESULTS);
  manifest = folder.manifest;
  modelRun = folder.files["model_run.json"]?.text ?? "";
  launch = buildLaunch(memo, manifest, modelRun);
});

const flat = (text: string) => text.replace(/\s+/g, " ");
const withMemo = (change: (text: string) => string) => () => buildLaunch({ ...memo, text: change(memo.text) }, manifest, modelRun);
const amount = (text: string) => Number(text.replace(/,/g, ""));

describe("launch report", () => {
  it("takes the problem and use case verbatim from §2's first paragraph", () => {
    expect(launch.problem).toMatch(/^At 4 p\.m\. ET, .+\.$/);
    expect(launch.useCase).toMatch(/^Defensive quoting .+ unusually volatile\.$/);
    expect(flat(memo.text)).toContain(launch.problem);
    expect(flat(memo.text)).toContain(launch.useCase);
  });

  it("takes the result from §1 and agrees with §4.4, the manifest and model_run.json", () => {
    const m = JSON.parse(manifest) as { splits: { test: { rows: number; start: string; end: string }; validation: { start: string; end: string } }; snapshot: { data_end: string } };
    const run = JSON.parse(modelRun) as { selection_scenario: string };
    const h = launch.holdout;
    expect([h.sessions, h.start, h.end]).toEqual([m.splits.test.rows, m.splits.test.start, m.splits.test.end]);
    expect(launch.validation).toEqual({ start: m.splits.validation.start, end: m.splits.validation.end });
    expect(launch.snapshot.dataEnd).toBe(m.snapshot.data_end);
    expect(h.scenario).toBe(run.selection_scenario);
    const logistic = amount(memo.text.match(/^\| Logistic regression \| \$([\d,]+) \|/m)?.[1] ?? "");
    const vix = amount(memo.text.match(/^\| VIX rule \| \$([\d,]+) \|/m)?.[1] ?? "");
    expect(Math.abs(logistic - vix - h.gainUsdPerDay)).toBeLessThanOrEqual(1);
    expect(h.ciLower).toBeLessThan(h.gainUsdPerDay);
    expect(h.gainUsdPerDay).toBeLessThan(h.ciUpper);
    // §4.4's table values are compared, never staged.
    expect(Object.values(h)).not.toContain(logistic);
    expect(Object.values(h)).not.toContain(vix);
    expect(launch.source).toEqual({ file: "README.md", sha256: memo.sha256, sections: ["1", "2", "4.4"] });
  });

  it("survives a JSON round trip through the browser check", () => {
    expect(parseLaunch(JSON.parse(JSON.stringify(launch)))).toEqual(launch);
  });

  it("splits sentences without breaking at abbreviations", () => {
    expect(sentences("At 4 p.m. ET, a desk decides. It can cost trades,\n e.g. on calm days. We want a warning.")).toEqual([
      "At 4 p.m. ET, a desk decides.", "It can cost trades, e.g. on calm days.", "We want a warning.",
    ]);
  });
});

describe("the stage refuses a memo that disagrees with itself or the export", () => {
  it("§1's gain must equal §4.4's table", () => {
    expect(withMemo((t) => t.replace(/\*\*\$([\d,]+) per day in modeled/, () => "**$1 per day in modeled"))).toThrow(/§4\.4's table gives/);
  });
  it("§1's wording must be found", () => {
    expect(withMemo((t) => t.replace("per day in modeled profit and loss (P&L)**", "a day in modeled P&L**"))).toThrow(
      /README\.md §1: expected "\*\*\$<n> per day in modeled profit and loss \(P&L\)\*\*" — not found; update stage-launch\.ts/,
    );
  });
  it("§2's first paragraph must have exactly three sentences", () => {
    expect(withMemo((t) => t.replace(/(## 2\. Business problem[^\n]*\n+)/, "$1An extra opening sentence. "))).toThrow(/exactly 3 sentences/);
  });
  it("§4.4's session count must equal the manifest's test split", () => {
    expect(withMemo((t) => t.replace(/The test covered ([\d,]+) labeled/, (_m, n: string) => `The test covered ${amount(n) + 1} labeled`))).toThrow(
      /test sessions, but manifest\.json splits\.test has/,
    );
  });
  it("§1's holdout years must equal the test window", () => {
    expect(withMemo((t) => t.replace(/On the (\d{4})–(\d{4}) holdout/, (_m, a: string, b: string) => `On the ${Number(a) - 1}–${b} holdout`))).toThrow(
      /holdout does not match the test window/,
    );
  });
  it("the interval must contain the gain", () => {
    expect(withMemo((t) => t.replace(/was \*\*([+−-])\$([\d,]+) to/, () => "was **+$999,999 to"))).toThrow(/does not contain the gain/);
  });
  it("the cost case must be the selection case", () => {
    expect(withMemo((t) => t.replace(/under our (low|medium|high) cost assumptions/, (_m, c: string) => `under our ${c === "high" ? "low" : "high"} cost assumptions`))).toThrow(
      /is not model_run\.json's selection case/,
    );
  });
  it("each section must exist", () => {
    expect(withMemo((t) => t.replace(/^### 4\.4 /m, "### 4.9 "))).toThrow(/section "§4\.4" not found/);
  });
  it("the manifest's test window must match §4.4's dates", () => {
    const m = JSON.parse(manifest) as { splits: { test: { end: string } } };
    m.splits.test.end = "2026-09-17";
    expect(() => buildLaunch(memo, JSON.stringify(m), modelRun)).toThrow(/but manifest\.json splits\.test runs/);
  });
});

describe("the browser check refuses a malformed launch report", () => {
  const variant = (change: (copy: Record<string, unknown> & { holdout: Record<string, unknown> }) => void) => () => {
    const copy = JSON.parse(JSON.stringify(launch)) as Record<string, unknown> & { holdout: Record<string, unknown> };
    change(copy);
    return parseLaunch(copy);
  };
  it("wrong schema", () => expect(variant((c) => { c.schema = "karg-launch/0"; })).toThrow(/schema: expected one of karg-launch\/1/));
  it("an interval that misses the estimate", () => expect(variant((c) => { c.holdout.ciLower = c.holdout.ciUpper; })).toThrow(/interval does not contain/));
  it("a holdout that overlaps validation", () => expect(variant((c) => { c.holdout.start = "2019-06-03"; })).toThrow(/overlap validation/));
  it("a missing statement", () => expect(variant((c) => { c.problem = ""; })).toThrow(/problem: expected text/));
});
