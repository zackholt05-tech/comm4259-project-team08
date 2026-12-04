/**
 * Stage tests for the model lab's inputs: the cost-sensitivity grid, the
 * tuning grid and the neural net's gate are staged as exported, and the stage
 * refuses a grid, a selection or a gate that disagrees with the other exports.
 * Local files only.
 */
import { createHash } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { beforeAll, describe, expect, it } from "vitest";

import { readFolder } from "../scripts/stage-data.ts";
import { buildDeskData, type ExportFolder } from "../src/data/stage.ts";
import type { DeskData } from "../src/data/types.ts";

const RESULTS = resolve(dirname(fileURLToPath(import.meta.url)), "../../dashboard/results");
let folder: ExportFolder;
let data: DeskData;

beforeAll(() => {
  folder = readFolder(RESULTS);
  data = buildDeskData(folder).data;
});

/** A copy of the folder with one file's lines changed and its hash re-recorded, so the content checks are what fail. */
function edit(name: string, change: (lines: string[]) => string[]): ExportFolder {
  const text = `${change((folder.files[name]?.text ?? "").trimEnd().split("\n")).join("\n")}\n`;
  const digest = createHash("sha256").update(text).digest("hex");
  const manifest = JSON.parse(folder.manifest) as { files: Record<string, string> };
  manifest.files[name] = digest;
  return { manifest: JSON.stringify(manifest), files: { ...folder.files, [name]: { text, sha256: digest } }, raw: folder.raw };
}

/** Rewrites the grid rows for one r_calm, f and case with `change(policy, fields)`. */
const grid = (r: string, f: string, scenario: string, change: (policy: string, fields: string[]) => void) =>
  edit("pnl_sensitivity.csv", (lines) => lines.map((line) => {
    const fields = line.split(",");
    if (fields[0] === r && fields[1] === f && fields[2] === scenario) change(fields[3] as string, fields);
    return fields.join(",");
  }));

describe("the model lab's inputs as staged", () => {
  it("stages the full grid with one pick per selection-case cell and the team pair marked", () => {
    expect(data.sensitivity.rCalm).toEqual([0, 0.1, 0.2, 0.3, 0.4]);
    expect(data.sensitivity.f).toEqual([0.5, 0.71, 0.9]);
    expect(data.sensitivity.cells).toHaveLength(45);
    expect(data.sensitivity.cells.filter((c) => c.pick !== null).every((c) => c.scenario === "medium")).toBe(true);
    const team = data.sensitivity.cells.find((c) => c.team && c.scenario === "medium");
    expect(team && [team.rCalm, team.f, team.pick]).toEqual([0, 0.71, "logistic"]);
    // Tied P&L (every session defensive) goes to the higher average precision.
    expect(data.sensitivity.cells.find((c) => c.rCalm === 0.4 && c.f === 0.5 && c.scenario === "medium")?.pick).toBe("random_forest");
  });

  it("stages settings and the searched grid without training-fold scores, and the gate as exported", () => {
    const logistic = data.settings.find((s) => s.model === "logistic");
    expect(logistic?.tuned).toEqual(["C"]);
    expect(logistic?.grid.map((g) => [g.params.C, g.selected])).toEqual([["0.1", true], ["1", false], ["10", false]]);
    expect(JSON.stringify(data.settings)).not.toMatch(/oof|average|precision/i);
    expect(data.mlpGate).toMatchObject({ rulePassed: false, adopted: false, override: "not_met" });
  });
});

describe("the stage refuses an inconsistent grid, selection or gate", () => {
  it("refuses a grid cell missing a policy", () => {
    expect(() => buildDeskData(edit("pnl_sensitivity.csv", (lines) => lines.filter((l) => !l.startsWith("0.2,0.9,high,mlp,"))))).toThrow(/r_calm 0.2, f 0.9, high: expected one row per policy/);
  });

  it("refuses a break-even that varies inside a cell", () => {
    expect(() => buildDeskData(grid("0.1", "0.5", "low", (p, f) => { if (p === "mlp") f[6] = "0.5"; }))).toThrow(/break-even or team flag differs/);
  });

  it("refuses a second selected model, a pick off the rule, or a pick outside the selection case", () => {
    expect(() => buildDeskData(grid("0", "0.5", "medium", (p, f) => { if (p === "decision_tree") f[8] = "True"; }))).toThrow(/expected exactly one selected model/);
    expect(() => buildDeskData(grid("0", "0.5", "medium", (p, f) => { f[8] = p === "decision_tree" ? "True" : "False"; }))).toThrow(/does not follow the selection rule/);
    expect(() => buildDeskData(grid("0", "0.5", "low", (p, f) => { if (p === "logistic") f[8] = "True"; }))).toThrow(/selected is marked outside the selection case/);
  });

  it("refuses a team cell whose P&L differs from model_comparison.csv", () => {
    expect(() => buildDeskData(grid("0", "0.71", "high", (p, f) => { if (p === "vix_rule") f[5] = "1"; }))).toThrow(/vix_rule P&L differs from model_comparison\.csv/);
  });

  it("refuses a tuning grid whose selected setting is not the fitted one", () => {
    const changed = edit("model_tuning.csv", (lines) => lines.map((l) => l.startsWith('logistic,"{""C"": 0.1}"') ? l.replace(/True$/, "False") : l.startsWith('logistic,"{""C"": 1.0}"') ? l.replace(/False$/, "True") : l));
    expect(() => buildDeskData(changed)).toThrow(/selected logistic setting differs from model_run\.json tuned/);
  });

  it("refuses a gate that contradicts the selection rule", () => {
    const changed = edit("model_run.json", (lines) => lines.map((l) => l.replace('"adopted": false', '"adopted": true')));
    expect(() => buildDeskData(changed)).toThrow(/adopted does not follow/);
  });
});
