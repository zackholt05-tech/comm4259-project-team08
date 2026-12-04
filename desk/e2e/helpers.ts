/**
 * Shared smoke-test helpers: expected values read straight from the committed
 * exports (so the browser is checked against the files, not against numbers
 * typed into the test), a watcher for console errors and off-origin
 * requests, and a page opener that waits for the view and its fonts.
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { expect, type Page } from "@playwright/test";

import { readFolder, readMemo } from "../scripts/stage-data.ts";
import { buildLaunch } from "../src/data/stage-launch.ts";

const RESULTS = resolve(dirname(fileURLToPath(import.meta.url)), "../../dashboard/results");

/** Rows of an export CSV. Only columns before any quoted field are reliable (the quoted ones come last). */
export function csv(name: string): Record<string, string>[] {
  const [header, ...rows] = readFileSync(resolve(RESULTS, name), "utf8").trim().split(/\r?\n/);
  const columns = (header as string).split(",");
  return rows.map((line) => Object.fromEntries(line.split(",").map((value, i) => [columns[i], value])));
}

const MINUS = "−";
/** Whole dollars as the app rounds them (toFixed: halves away from zero). */
const whole = (value: number) => Number(value.toFixed(0));
export const usd = (value: number) => `${whole(value) < 0 ? MINUS : ""}$${Math.abs(whole(value)).toLocaleString("en-US")}`;
export const signedUsd = (value: number) => (whole(value) > 0 ? `+${usd(value)}` : usd(value));
export const percent = (value: number) => `${(value * 100).toFixed(2)}%`;
export const count = (value: string) => Number(value).toLocaleString("en-US");
export const longDate = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/** The Desk Brief for one cost case, as latest_signal.csv records it. */
export function expectedBrief(scenario: string) {
  const rows = csv("latest_signal.csv").filter((r) => r.scenario === scenario);
  const dates = rows.map((r) => r.Date as string).sort();
  const last = dates.at(-1) as string;
  const pick = (policy: string) => rows.find((r) => r.Date === last && r.policy === policy) as Record<string, string>;
  const vix = pick("vix_rule");
  const logistic = pick("logistic");
  const posture = (row: Record<string, string>) => (row.defensive === "1" ? "Defensive" : "Normal");
  return {
    first: dates[0] as string,
    last,
    vixScore: Number(vix.score).toFixed(2),
    vixCutoff: Number(vix.threshold).toFixed(2),
    logisticScore: percent(Number(logistic.score)),
    logisticCutoff: percent(Number(logistic.threshold)),
    vixPosture: posture(vix),
    logisticPosture: posture(logistic),
  };
}

export function comparison(scenario: string, model: string): Record<string, string> {
  return csv("model_comparison.csv").find((r) => r.scenario === scenario && r.model === model) as Record<string, string>;
}

export function gap(scenario: string, benchmark: string, block = "20"): Record<string, string> {
  return csv("pnl_bootstrap.csv").find((r) => r.scenario === scenario && r.benchmark === benchmark && r.block_length === block) as Record<string, string>;
}

/** The launch report as the stage builds it from the team's memo and the export (the page must show exactly this). */
export function expectedLaunch() {
  const folder = readFolder(RESULTS);
  return buildLaunch(readMemo(resolve(RESULTS, "..", "..")), folder.manifest, folder.files["model_run.json"]?.text ?? "");
}

/** Collects console errors, uncaught errors and any request that leaves 127.0.0.1. */
export function watch(page: Page): string[] {
  const problems: string[] = [];
  page.on("console", (message) => { if (message.type() === "error") problems.push(`console: ${message.text()}`); });
  page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (!["data:", "blob:"].includes(url.protocol) && url.hostname !== "127.0.0.1") problems.push(`off-origin request: ${request.url()}`);
  });
  return problems;
}

export async function open(page: Page, hash: string, view: string) {
  await page.goto(`/${hash}`);
  await expect(page.getByTestId(`view-${view}`)).toBeVisible();
  await page.evaluate(async () => { await document.fonts.ready; });
}

/** Serves desk.json with one change, to show states the committed export does not have. */
export async function patchSnapshot(page: Page, change: (snapshot: Record<string, any>) => void) { // eslint-disable-line @typescript-eslint/no-explicit-any
  await page.route("**/data/desk.json", async (route) => {
    const response = await route.fetch();
    const json = (await response.json()) as Record<string, unknown>;
    change(json);
    await route.fulfill({ response, json });
  });
}
