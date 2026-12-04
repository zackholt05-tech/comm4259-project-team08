/**
 * Methods: the split timeline and table agree with manifest.json (the
 * holdout as dates only, never its session count), pointing links the two,
 * and each period opens where it is used; the drivers table shows every
 * input's coefficient and importance as exported, sorts on every head and
 * shows the selected input's training scale; the reference tables sit
 * behind disclosures while the limits (data vintage, holdout boundary) stay
 * visible. Expected values come from manifest.json,
 * logistic_coefficients.csv and permutation_importance.csv.
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { expect, test, type Page } from "@playwright/test";

import { csv, longDate, open, watch } from "./helpers.ts";

test.use({ viewport: { width: 1440, height: 900 } });

const RESULTS = resolve(dirname(fileURLToPath(import.meta.url)), "../../dashboard/results");
const manifest = JSON.parse(readFileSync(resolve(RESULTS, "manifest.json"), "utf8")) as { splits: Record<string, { start: string; end: string; rows: number }> };

/** CSV rows with quoted fields (logistic_coefficients.csv quotes its unit column). */
function quotedCsv(name: string): Record<string, string>[] {
  const split = (line: string) => {
    const out: string[] = [];
    let cell = "";
    let quoted = false;
    for (const ch of line) {
      if (ch === '"') quoted = !quoted;
      else if (ch === "," && !quoted) { out.push(cell); cell = ""; }
      else cell += ch;
    }
    return [...out, cell];
  };
  const [header, ...rows] = readFileSync(resolve(RESULTS, name), "utf8").trim().split(/\r?\n/);
  const columns = split(header as string);
  return rows.map((line) => Object.fromEntries(split(line).map((value, i) => [columns[i], value])));
}

const MINUS = "−";
const signed = (value: number, digits: number) => `${Number(value.toFixed(digits)) > 0 ? "+" : Number(value.toFixed(digits)) < 0 ? MINUS : ""}${Math.abs(value).toFixed(digits)}`;
/** Three significant digits, as the detail panel prints training scales. */
const significant = (value: number) => {
  const rounded = Number(value.toPrecision(3));
  const decimals = Math.max(0, 2 - Math.floor(Math.log10(Math.abs(rounded))));
  return `${rounded < 0 ? MINUS : ""}${Math.abs(rounded).toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;
};
const firstColumn = (page: Page) => page.locator("[data-testid=driver-table] tbody th[data-col=feature]").allInnerTexts();

test("the split timeline and table follow manifest.json; the holdout is dates only; each period opens where it is used", async ({ page }) => {
  const problems = watch(page);
  const json: string[] = [];
  page.on("request", (request) => { const path = new URL(request.url()).pathname; if (path.endsWith(".json")) json.push(path); });
  await open(page, "#/methods", "methods");
  const { train, validation, test: holdout } = manifest.splits as Record<string, { start: string; end: string; rows: number }>;
  for (const [key, split] of [["train", train], ["validation", validation]] as const) {
    const row = page.getByTestId(`split-${key}`);
    await expect(row).toContainText(longDate(split?.end as string));
    await expect(row.locator("td.cd-num")).toHaveText((split?.rows as number).toLocaleString("en-US"));
  }
  const holdoutRow = page.getByTestId("split-test");
  await expect(holdoutRow).toContainText(longDate(holdout?.start as string));
  await expect(holdoutRow).toContainText(longDate(holdout?.end as string));
  await expect(holdoutRow).toContainText("not shown");
  expect(await page.getByTestId("methods-splits").innerText()).not.toContain((holdout?.rows as number).toLocaleString("en-US"));
  await expect(page.getByTestId("split-timeline").locator("svg")).toHaveAttribute("aria-label", /Holdout test.*dates only/);

  // Pointing at a period marks its row, and pointing at a row marks its period.
  await page.locator("[data-testid=split-timeline] g[data-period=validation]").hover();
  await expect(page.getByTestId("split-validation")).toHaveAttribute("data-active", "true");
  await page.getByTestId("split-test").hover();
  await expect(page.locator("[data-testid=split-timeline] g[data-period=test]")).toHaveAttribute("data-active", "true");

  await page.getByTestId("split-validation").getByRole("link", { name: "Replay" }).click();
  await expect(page.getByTestId("view-replay")).toBeVisible();
  expect(page.url()).toContain("years=all");
  await page.goBack();
  await page.getByTestId("split-signal").getByRole("link", { name: "Desk" }).click();
  await expect(page.getByTestId("view-desk")).toBeVisible();
  expect(json).toEqual(["/data/desk.json"]);
  await page.goBack();
  await page.getByTestId("split-test").getByRole("link", { name: "Launch page" }).click();
  await expect(page.getByTestId("view-launch")).toBeVisible();
  expect(problems).toEqual([]);
});

test("drivers: every input's coefficient and importance as exported; every head sorts; a row shows its training scale", async ({ page }) => {
  const problems = watch(page);
  const coefs = quotedCsv("logistic_coefficients.csv").filter((r) => r.term_type === "standardized_numeric");
  const imps = csv("permutation_importance.csv");
  await open(page, "#/methods", "methods");

  const rows = page.locator("[data-testid=driver-table] tbody tr");
  await expect(rows).toHaveCount(coefs.length);
  for (const c of coefs) {
    const row = page.locator(`[data-testid=driver-table] tbody tr[data-feature="${c.feature}"]`);
    const imp = imps.find((i) => i.feature === c.feature) as Record<string, string>;
    await expect(row.locator("td[data-col=coefficient]")).toContainText(signed(Number(c.coefficient), 3));
    await expect(row.locator("td[data-col=odds]")).toHaveText(Number(c.odds_ratio_per_unit).toFixed(2));
    await expect(row.locator("td[data-col=importance]")).toContainText(signed(Number(imp.mean_ap_decrease), 4));
    await expect(row.locator("td[data-col=sd]")).toHaveText(Number(imp.std_ap_decrease).toFixed(4));
  }

  // Importance, largest first, is the default; each head sorts, numbers first descending.
  const byImportance = [...imps].sort((a, b) => Number(b.mean_ap_decrease) - Number(a.mean_ap_decrease)).map((i) => i.feature);
  await expect(page.locator("[data-testid=driver-table] thead th[data-col=importance]")).toHaveAttribute("aria-sort", "descending");
  expect(await firstColumn(page)).toEqual(byImportance);
  const head = (key: string) => page.locator(`[data-testid=driver-table] thead th[data-col=${key}] button`);
  await head("coefficient").click();
  await expect(page.locator("[data-testid=driver-table] thead th[data-col=coefficient]")).toHaveAttribute("aria-sort", "descending");
  expect(await firstColumn(page)).toEqual([...coefs].sort((a, b) => Number(b.coefficient) - Number(a.coefficient)).map((c) => c.feature));
  await head("coefficient").click();
  expect(await firstColumn(page)).toEqual([...coefs].sort((a, b) => Number(a.coefficient) - Number(b.coefficient)).map((c) => c.feature));
  await head("feature").click();
  await expect(page.locator("[data-testid=driver-table] thead th[data-col=feature]")).toHaveAttribute("aria-sort", "ascending");
  expect(await firstColumn(page)).toEqual(coefs.map((c) => c.feature as string).sort((a, b) => a.localeCompare(b)));

  // The detail starts on the most relied-upon input and follows the selected row.
  await expect(page.getByTestId("driver-detail")).toContainText(byImportance[0] as string);
  const pick = coefs.find((c) => c.feature === "Yield_Spread") as Record<string, string>;
  await page.locator('[data-testid=driver-table] tbody tr[data-feature="Yield_Spread"] .cd-row-link').click();
  const detail = page.getByTestId("driver-detail");
  await expect(detail).toContainText("Yield_Spread");
  await expect(detail).toContainText(pick.input_unit as string);
  for (const key of ["training_sd", "training_mean", "training_median_imputation"]) await expect(detail).toContainText(significant(Number(pick[key])));
  await expect(detail).toContainText(signed(Number(pick.coefficient), 3));

  // The intercept and regime terms sit behind a disclosure.
  await expect(page.getByTestId("term-table")).toBeHidden();
  await page.getByTestId("methods-coefficients").locator("details > summary").click();
  await expect(page.getByTestId("term-table").locator("tbody tr")).toHaveCount(quotedCsv("logistic_coefficients.csv").length - coefs.length);
  expect(problems).toEqual([]);
});

test("reference tables sit behind disclosures; the limits stay visible, data vintage and holdout boundary included", async ({ page }) => {
  const problems = watch(page);
  await open(page, "#/methods", "methods");
  for (const [box, table] of [["methods-timing", "timing-table"], ["methods-sources", "source-table"], ["methods-checks", "build-checks"]]) {
    await expect(page.getByTestId(table as string)).toBeHidden();
    await page.getByTestId(box as string).locator("summary").click();
    await expect(page.getByTestId(table as string)).toBeVisible();
  }
  await expect(page.getByTestId("limit-vintage")).toBeVisible();
  await expect(page.getByTestId("limit-vintage")).toContainText("not the values published on each date");
  const holdout = page.getByTestId("limit-holdout");
  await expect(holdout).toContainText("scored once");
  await expect(holdout).toContainText(longDate(manifest.splits.test?.start as string));
  await expect(holdout.getByRole("link", { name: "launch page" })).toBeVisible();
  expect(problems).toEqual([]);
});
