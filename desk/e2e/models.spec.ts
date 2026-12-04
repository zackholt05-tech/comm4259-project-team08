/**
 * Models lab: the leaderboard holds every policy's frozen results and sorts
 * on any column; the selected row opens in the lab (model=, tab=). The cutoff
 * lab is a validation-only what-if: labelled, no interval, and the URL never
 * changes while the cutoff moves. Over time opens Replay at a session with
 * the policy as the comparison. Expected values come from the export files.
 */
import { expect, test, type Page } from "@playwright/test";

import { comparison, csv, open, signedUsd, usd, watch } from "./helpers.ts";

test.use({ viewport: { width: 1440, height: 900 } });

const order = (page: Page) => page.getByTestId("policy-table").locator("tbody tr").evaluateAll((rows) => rows.map((r) => (r as HTMLElement).dataset.row));
const head = (page: Page, col: string) => page.getByTestId("policy-table").locator(`thead th[data-col="${col}"]`);
/** The cutoff in use; the export CSV rounds to 10 significant digits, so compare within that. */
const cutoffValue = async (page: Page) => Number(await page.getByTestId("whatif-cutoff").getAttribute("data-value"));
const expectCutoff = async (page: Page, exported: string) => {
  await expect(page.getByTestId("whatif-cutoff")).toHaveAttribute("data-value", /\d/);
  const value = await cutoffValue(page);
  expect(Math.abs(value - Number(exported))).toBeLessThanOrEqual(1e-9 * Math.abs(Number(exported)));
};

test("the leaderboard sorts on any column, nulls last, and the selected row opens in the lab", async ({ page }) => {
  const problems = watch(page);
  await open(page, "#/models", "models");
  const rows = csv("model_comparison.csv").filter((r) => r.scenario === "medium");
  expect(await order(page)).toHaveLength(7);

  const byProfit = [...rows].sort((a, b) => Number(b.expected_daily_profit) - Number(a.expected_daily_profit)).map((r) => r.model);
  await expect(head(page, "profit")).not.toHaveAttribute("aria-sort", /.*/);
  await head(page, "profit").getByRole("button").click();
  await expect(head(page, "profit")).toHaveAttribute("aria-sort", "descending");
  expect(await order(page)).toEqual(byProfit);
  await head(page, "profit").getByRole("button").click();
  await expect(head(page, "profit")).toHaveAttribute("aria-sort", "ascending");
  expect(await order(page)).toEqual([...byProfit].reverse());

  // The two fixed baselines have no score, so no ROC AUC: they sort last both ways.
  for (const dir of ["descending", "ascending"]) {
    await head(page, "auc").getByRole("button").click();
    await expect(head(page, "auc")).toHaveAttribute("aria-sort", dir);
    expect((await order(page)).slice(-2).sort()).toEqual(["always_defensive", "always_normal"]);
  }

  const rf = comparison("medium", "random_forest");
  await page.getByTestId("policy-random_forest").locator(".cd-row-link").click();
  await expect(page).toHaveURL(/model=random_forest/);
  await expect(page.getByTestId("policy-random_forest")).toHaveAttribute("data-selected", "true");
  await expect(page.getByTestId("lab-title")).toHaveText("Random forest");
  await expectCutoff(page, rf.threshold as string);
  await expect(page.getByTestId("whatif-meanPnl")).toHaveText(usd(Number(rf.expected_daily_profit)));
  expect(problems).toEqual([]);
});

test("frozen cutoffs match the export, including the neural net's tiny high-case cutoff", async ({ page }) => {
  const problems = watch(page);
  for (const [scenario, policy] of [["medium", "logistic"], ["high", "mlp"], ["low", "mlp"], ["high", "vix_rule"]] as const) {
    const exported = comparison(scenario, policy);
    await open(page, `#/models?case=${scenario}&model=${policy}`, "models");
    await expectCutoff(page, exported.threshold as string);
    await expect(page.getByTestId("whatif-meanPnl")).toHaveText(usd(Number(exported.expected_daily_profit)));
    await expect(page.getByTestId(`policy-${policy}`).locator('td[data-col="profit"]')).toHaveText(usd(Number(exported.expected_daily_profit)));
  }
  await expect(page.getByTestId("whatif-cutoff")).toContainText("pts");
  await open(page, "#/models?case=high&model=mlp", "models");
  await expect(page.getByTestId("policy-mlp").locator('td[data-col="cutoff"]')).toContainText("× 10⁻");
  expect(problems).toEqual([]);
});

test("the cutoff lab is a labelled what-if: no interval, one marked point, and the URL never moves", async ({ page }) => {
  const problems = watch(page);
  await open(page, "#/models", "models");
  const url = page.url();
  const lab = page.getByTestId("whatif");
  await expect(lab).toContainText("Validation-only what-if · does not change the shadow policy · no interval for a moved cutoff");
  const frozen = await cutoffValue(page);

  await page.getByTestId("whatif-range").focus();
  for (let i = 0; i < 5; i += 1) await page.keyboard.press("ArrowLeft");
  expect(await cutoffValue(page)).toBeLessThan(frozen);
  expect(page.url()).toBe(url);

  // Hovering through the locator scrolls the chart into view and waits for it to be still.
  const svg = page.getByTestId("score-histogram").locator("svg");
  const size = (await svg.boundingBox()) as { width: number; height: number };
  await svg.hover({ position: { x: size.width * 0.7, y: size.height * 0.5 } });
  const box = (await svg.boundingBox()) as { x: number; y: number; width: number; height: number };
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.5, { steps: 5 });
  await page.mouse.up();
  expect(await cutoffValue(page)).toBeGreaterThan(0.6);
  expect(page.url()).toBe(url);

  await expect(lab).toContainText("No interval for an edited cutoff.");
  await expect(lab).toContainText("The shadow policy stays frozen.");
  await expect(lab).not.toContainText("95%");
  await expect(page.getByTestId("share-frozen")).toHaveCount(1);
  await expect(page.getByTestId("share-current")).toHaveCount(1);
  await page.getByTestId("whatif-reset").click();
  expect(await cutoffValue(page)).toBe(frozen);
  await expect(page.getByTestId("share-current")).toHaveCount(0);
  expect(problems).toEqual([]);
});

test("no 'best' or 'optimal' anywhere in the lab", async ({ page }) => {
  const problems = watch(page);
  for (const hash of ["#/models", "#/models?tab=curves", "#/models?tab=time", "#/models?model=mlp", "#/models?model=mlp&tab=curves", "#/models?model=always_normal", "#/models?model=vix_rule&tab=time"]) {
    await open(page, hash, "models");
    await page.getByTestId("model-settings").locator("summary").click();
    expect(await page.getByTestId("view-models").textContent()).not.toMatch(/\bbest\b|optimal/i);
  }
  await expect(page.getByTestId("view-models")).toContainText("The VIX rule is the benchmark here.");
  expect(problems).toEqual([]);
});

test("tabs follow the arrow keys, curves add context on request, and the case keeps the selection", async ({ page }) => {
  const problems = watch(page);
  await open(page, "#/models?model=mlp", "models");
  await page.getByTestId("tab-cutoff").focus();
  await page.keyboard.press("ArrowRight");
  await expect(page).toHaveURL(/tab=curves/);
  await expect(page.getByTestId("tab-curves")).toBeFocused();
  await expect(page.getByTestId("tab-curves")).toHaveAttribute("aria-selected", "true");
  const roc = page.getByTestId("roc-chart");
  await expect(roc.locator("path[data-series]")).toHaveCount(2);
  await page.getByTestId("curves-all").check();
  await expect(roc.locator("path[data-series]")).toHaveCount(5);
  await page.getByTestId("model-settings").locator("summary").click();
  await expect(page.getByTestId("mlp-gate")).toBeVisible();

  await page.getByTestId("case-control").getByRole("button", { name: "High" }).click();
  await expect(page).toHaveURL(/case=high/);
  await expect(page).toHaveURL(/model=mlp/);
  await expect(page).toHaveURL(/tab=curves/);

  await open(page, "#/models?model=always_defensive", "models");
  await expect(page.getByTestId("model-lab")).toContainText("No score to examine.");
  await expect(page.getByTestId("whatif")).toHaveCount(0);
  expect(problems).toEqual([]);
});

test("Over time: the running gap ends at the table's figure, and a session opens in Replay", async ({ page }) => {
  const problems = watch(page);
  await open(page, "#/models?model=random_forest&tab=time", "models");
  const rf = comparison("medium", "random_forest");
  const vix = comparison("medium", "vix_rule");
  await expect(page.getByTestId("over-time-total")).toContainText(`${signedUsd(Number(rf.expected_daily_profit) - Number(vix.expected_daily_profit))} a day`);

  const dates = csv("daily_pnl.csv").filter((r) => r.scenario === "medium" && r.policy === "random_forest").map((r) => r.Date as string).sort();
  const last = dates.at(-1) as string;
  const plot = page.getByTestId("running-gap").locator(".cd-plot");
  await plot.focus();
  await page.keyboard.press("End");
  await expect(page.getByTestId("running-gap-readout")).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("view-replay")).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`#/replay\\?.*date=${last}`));
  await expect(page).toHaveURL(/vs=random_forest/);
  await expect(page.getByTestId("vs-control")).toHaveValue("random_forest");
  await expect(page.getByTestId("session-cmp")).toContainText("Random forest");

  await page.goBack();
  await expect(page.getByTestId("view-models")).toBeVisible();
  const svg = page.getByTestId("running-gap").locator("svg");
  const box = (await svg.boundingBox()) as { width: number; height: number };
  await svg.click({ position: { x: box.width * 0.5, y: box.height * 0.5 } });
  await expect(page.getByTestId("view-replay")).toBeVisible();
  await expect(page).toHaveURL(/date=\d{4}-\d{2}-\d{2}/);
  expect(problems).toEqual([]);
});
