/**
 * Replay: the comparison policy follows vs= everywhere; the posture matrix
 * counts and sums the export's sessions and filters the chart and table
 * (cell=); the step buttons move between disagreements across years; the
 * jump field selects a session, or the nearest one; and every scored
 * policy's call at the close is one click away, with no outcome beside it.
 * Expected values come from daily_pnl.csv and model_comparison.csv.
 */
import { expect, test, type Page } from "@playwright/test";

import { comparison, csv, longDate, open, percent, signedUsd, watch } from "./helpers.ts";

test.use({ viewport: { width: 1440, height: 900 } });

type Day = { date: string; high: number; vix: number; cmp: number; gap: number };

/** Validation sessions in date order for a case, pairing the VIX rule with a comparison policy. */
function days(scenario: string, vs: string): Day[] {
  const rows = csv("daily_pnl.csv").filter((r) => r.scenario === scenario);
  const vix = new Map(rows.filter((r) => r.policy === "vix_rule").map((r) => [r.Date, r]));
  return rows
    .filter((r) => r.policy === vs)
    .map((r) => {
      const v = vix.get(r.Date) as Record<string, string>;
      return { date: r.Date as string, high: Number(r.High_Vol_Event), vix: Number(v.defensive), cmp: Number(r.defensive), gap: Number(r.pnl) - Number(v.pnl) };
    })
    .sort((a, b) => a.date.localeCompare(b.date));
}

const cellOf = (d: Day) => `${d.vix ? "d" : "n"}${d.cmp ? "d" : "n"}`;
const posture = (flag: number) => (flag ? "Defensive" : "Normal");
const fmt = (n: number) => n.toLocaleString("en-US");
const selectedDate = (page: Page) => page.locator("[data-testid=session-table] tr[data-selected='true']").getAttribute("data-date");

test("vs= sets the comparison in the title, chart, panel and table, and the select changes it", async ({ page }) => {
  const problems = watch(page);
  await open(page, "#/replay?case=medium&date=2019-10-09&years=2019&vs=random_forest", "replay");
  const day = days("medium", "random_forest").find((d) => d.date === "2019-10-09") as Day;
  const title = day.vix === day.cmp ? `both ${posture(day.vix)}` : `VIX rule ${posture(day.vix)}, random forest ${posture(day.cmp)}`;
  await expect(page.getByTestId("replay-headline")).toHaveText(`Oct 9, 2019: ${title}`);
  await expect(page.getByTestId("vs-control")).toHaveValue("random_forest");
  await expect(page.getByTestId("vs-note")).toContainText("not adopted");
  await expect(page.getByTestId("session-cmp")).toContainText("Random forest");
  await expect(page.getByTestId("session-cmp")).toContainText(percent(Number(comparison("medium", "random_forest").threshold)));
  await expect(page.getByTestId("session-cmp")).toContainText(posture(day.cmp));
  await expect(page.getByTestId("replay-chart")).toContainText("Random forest probability");
  await expect(page.locator("[data-testid=session-table] thead th[data-col=score]")).toContainText("Random forest");

  await page.getByTestId("vs-control").selectOption("mlp");
  await expect(page).toHaveURL(/vs=mlp/);
  await expect(page.getByTestId("session-cmp")).toContainText("Neural net (MLP)");
  await page.getByTestId("vs-control").selectOption("logistic");
  await expect(page).not.toHaveURL(/vs=/);
  await expect(page.getByTestId("vs-note")).toHaveCount(0);
  await expect(page.getByTestId("session-cmp")).toContainText("Logistic");
  expect(problems).toEqual([]);
});

test("the posture matrix counts and sums the export's sessions, and a cell filters the chart and table", async ({ page }) => {
  const problems = watch(page);
  const all = days("high", "decision_tree");
  await open(page, "#/replay?case=high&years=all&date=2019-10-09&vs=decision_tree", "replay");
  for (const key of ["dd", "dn", "nd", "nn"]) {
    const inCell = all.filter((d) => cellOf(d) === key);
    const high = inCell.filter((d) => d.high).length;
    const cell = page.getByTestId(`matrix-${key}`);
    await expect(cell.locator(".cd-matrix__count")).toHaveText(fmt(inCell.length));
    await expect(cell).toContainText(`${fmt(high)} high vol. · ${fmt(inCell.length - high)} calm`);
    if (key === "dn" || key === "nd") await expect(cell).toContainText(`${signedUsd(inCell.reduce((t, d) => t + d.gap, 0))} vs VIX rule`);
    else await expect(cell).toContainText("Same posture, same P&L");
  }
  const disagree = all.filter((d) => d.vix !== d.cmp).length;
  await expect(page.getByTestId("filter-control").getByRole("button", { name: /^Disagree/ })).toHaveText(`Disagree ${fmt(disagree)}`);

  // A cell filters the table and the chart's steps; selecting it again clears the filter.
  const nd = all.filter((d) => cellOf(d) === "nd").map((d) => d.date);
  await page.getByTestId("matrix-nd").click();
  await expect(page).toHaveURL(/cell=nd/);
  await expect(page.getByTestId("matrix-nd")).toHaveAttribute("aria-pressed", "true");
  const rows = page.locator("[data-testid=session-table] tbody tr");
  await expect(rows).toHaveCount(nd.length);
  expect(await rows.evaluateAll((list) => list.map((r) => r.getAttribute("data-date")))).toEqual(nd);
  expect(new Set(await page.locator("[data-testid=session-table] tbody td[data-col=vixPosture]").allInnerTexts())).toEqual(new Set(["Normal"]));
  expect(new Set(await page.locator("[data-testid=session-table] tbody td[data-col=posture]").allInnerTexts())).toEqual(new Set(["Defensive"]));
  await page.locator("[data-testid=replay-chart] .cd-plot").focus();
  await page.keyboard.press("Home");
  await expect.poll(() => selectedDate(page)).toBe(nd[0]);
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => selectedDate(page)).toBe(nd[1]);

  await page.getByTestId("matrix-nd").click();
  await expect(page).not.toHaveURL(/cell=/);
  await expect(rows).toHaveCount(all.length);

  // The quick filter replaces a cell filter.
  await page.getByTestId("matrix-dd").click();
  await expect(page).toHaveURL(/cell=dd/);
  await page.getByTestId("filter-control").getByRole("button", { name: /^Agree/ }).click();
  await expect(page).toHaveURL(/filter=agree/);
  await expect(page).not.toHaveURL(/cell=/);
  await expect(page.getByTestId("matrix-dd")).toHaveAttribute("aria-pressed", "false");
  expect(problems).toEqual([]);
});

test("previous and next step between disagreements across years; the jump field selects a session or the nearest one", async ({ page }) => {
  const problems = watch(page);
  const all = days("medium", "logistic");
  const dis = all.filter((d) => d.vix !== d.cmp).map((d) => d.date);
  const first2019 = dis.findIndex((d) => d.startsWith("2019"));
  expect(first2019).toBeGreaterThan(0);

  await open(page, `#/replay?date=${dis[first2019]}&years=2019`, "replay");
  await page.getByTestId("prev-disagreement").click();
  const before = dis[first2019 - 1] as string;
  await expect(page).toHaveURL(new RegExp(`date=${before}`));
  await expect(page).toHaveURL(new RegExp(`years=${before.slice(0, 4)}`));
  await expect(page.getByTestId("replay-headline")).toContainText(longDate(before));
  await page.getByTestId("next-disagreement").click();
  await expect(page).toHaveURL(new RegExp(`date=${dis[first2019]}`));

  await open(page, `#/replay?date=${dis.at(-1)}`, "replay");
  await expect(page.getByTestId("next-disagreement")).toBeDisabled();
  await expect(page.getByTestId("prev-disagreement")).toBeEnabled();
  await open(page, `#/replay?date=${dis[0]}`, "replay");
  await expect(page.getByTestId("prev-disagreement")).toBeDisabled();

  // A Saturday: the nearest validation session is selected and the note says so.
  const target = "2016-07-02";
  const dates = all.map((d) => d.date);
  const nearest = dates.reduce((best, d) => (Math.abs(Date.parse(d) - Date.parse(target)) < Math.abs(Date.parse(best) - Date.parse(target)) ? d : best));
  await page.getByTestId("jump-date").fill(target);
  await page.getByTestId("jump-form").getByRole("button", { name: "Go" }).click();
  await expect(page).toHaveURL(new RegExp(`date=${target}`));
  await expect(page.getByText("Not a validation session.")).toBeVisible();
  await expect.poll(() => selectedDate(page)).toBe(nearest);

  const exact = dates.find((d) => d.startsWith("2017-03")) as string;
  await page.getByTestId("jump-date").fill(exact);
  await page.getByTestId("jump-date").press("Enter");
  await expect.poll(() => selectedDate(page)).toBe(exact);
  await expect(page.getByText("Not a validation session.")).toHaveCount(0);
  expect(problems).toEqual([]);
});

test("every scored policy's call at the close is one click away, with no outcome beside it", async ({ page }) => {
  const problems = watch(page);
  await open(page, "#/replay?case=high&date=2018-11-26&years=2018", "replay");
  const box = page.getByTestId("session-all-policies");
  await box.locator("summary").click();
  const rows = box.locator("tbody tr");
  await expect(rows).toHaveCount(5);
  const flags = csv("daily_pnl.csv").filter((r) => r.scenario === "high" && r.Date === "2018-11-26");
  for (const policy of ["vix_rule", "logistic", "random_forest", "decision_tree", "mlp"]) {
    const flag = Number((flags.find((r) => r.policy === policy) as Record<string, string>).defensive);
    await expect(box.locator(`tr[data-policy=${policy}] td`).last()).toHaveText(posture(flag));
  }
  await expect(box.locator("tr[data-policy=logistic]")).toContainText(percent(Number(comparison("high", "logistic").threshold)));
  await expect(box.locator("tr[data-policy=mlp]")).toContainText("× 10⁻");
  await expect(box).not.toContainText(/calm|high vol/i);
  expect(problems).toEqual([]);
});
