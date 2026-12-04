/**
 * Desk: the chart (click and keys), the session table and the [ and ] keys
 * select any of the signal sessions, and the headline, both postures and
 * the agreement follow latest_signal.csv for that close; an older session
 * says it is not the newest; a date outside the sessions falls back to the
 * newest with a note; the validation evidence shows the exported figures,
 * states the data-vintage limit and links onward.
 */
import { expect, test, type Page } from "@playwright/test";

import { comparison, count, csv, gap, longDate, open, percent, signedUsd, usd, watch } from "./helpers.ts";

test.use({ viewport: { width: 1440, height: 900 } });

/** Signal sessions for a case, in date order. */
function sessionsFor(scenario: string): string[] {
  return [...new Set(csv("latest_signal.csv").filter((r) => r.scenario === scenario).map((r) => r.Date as string))].sort();
}

/** Checks the call for one session against latest_signal.csv. */
async function expectCall(page: Page, scenario: string, date: string) {
  const rows = csv("latest_signal.csv").filter((r) => r.scenario === scenario && r.Date === date);
  const pick = (policy: string) => rows.find((r) => r.policy === policy) as Record<string, string>;
  const vix = pick("vix_rule");
  const logistic = pick("logistic");
  const posture = (row: Record<string, string>) => (row.defensive === "1" ? "Defensive" : "Normal");
  const agree = vix.defensive === logistic.defensive;
  await expect(page.locator("[data-testid=brief-marker]")).toHaveAttribute("data-date", date);
  await expect(page.getByTestId("view-desk").locator(".cd-kicker").first()).toContainText(longDate(date));
  await expect(page.getByTestId("brief-headline")).toHaveText(`${posture(vix) === "Defensive" ? "Quote defensively" : "Quote normally"}. Logistic ${agree ? "agrees" : "disagrees"}.`);
  for (const text of [Number(vix.score).toFixed(2), Number(vix.threshold).toFixed(2), posture(vix)]) await expect(page.getByTestId("posture-vix_rule")).toContainText(text);
  for (const text of [percent(Number(logistic.score)), percent(Number(logistic.threshold)), posture(logistic)]) await expect(page.getByTestId("posture-logistic")).toContainText(text);
  await expect(page.getByTestId("agreement")).toHaveText(agree ? `Agree: both ${posture(vix)}` : `Disagree: VIX rule ${posture(vix)}, logistic ${posture(logistic)}`);
}

test("the chart, the [ and ] keys and the table select a signal session; the call follows latest_signal.csv", async ({ page }) => {
  const problems = watch(page);
  const dates = sessionsFor("medium");
  const last = dates.length - 1;
  await open(page, "#/desk", "desk");
  await expectCall(page, "medium", dates[last] as string);
  await expect(page.getByText("Not the newest session.")).toHaveCount(0);

  // Keys on the focused chart select sessions; Home is the first, End the newest (no date in the URL).
  const marker = page.locator("[data-testid=brief-marker] line");
  await page.locator("[data-testid=brief-chart] .cd-plot").focus();
  await page.keyboard.press("Home");
  await expect(page).toHaveURL(new RegExp(`date=${dates[0]}`));
  await expectCall(page, "medium", dates[0] as string);
  await expect(page.getByText("Not the newest session.")).toBeVisible();
  const x0 = Number(await marker.getAttribute("x1"));
  await page.keyboard.press("ArrowRight");
  await expectCall(page, "medium", dates[1] as string);
  await page.keyboard.press("End");
  await expect(page).not.toHaveURL(/date=/);
  await expect(page.getByText("Not the newest session.")).toHaveCount(0);
  const x1 = Number(await marker.getAttribute("x1"));

  // A click selects the session under the pointer.
  const k = Math.floor(last / 2);
  const svg = page.locator("[data-testid=brief-chart] .cd-plot > svg");
  const box = await svg.boundingBox();
  const viewWidth = Number(((await svg.getAttribute("viewBox")) as string).split(" ")[2]);
  const scale = (box?.width ?? viewWidth) / viewWidth;
  await svg.click({ position: { x: (x0 + (k / last) * (x1 - x0)) * scale, y: (box?.height ?? 300) / 2 } });
  await expect(page).toHaveURL(new RegExp(`date=${dates[k]}`));
  await expectCall(page, "medium", dates[k] as string);

  // [ and ] step one session, anywhere on the page.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("[");
  await expectCall(page, "medium", dates[k - 1] as string);
  await page.keyboard.press("]");
  await page.keyboard.press("]");
  await expectCall(page, "medium", dates[k + 1] as string);

  // A table row selects its session; "Show the newest" returns to the newest.
  await page.getByTestId("brief-signals").locator("details > summary").click();
  const row = page.locator(`[data-testid=signal-table] tbody tr[data-date='${dates[2]}']`);
  await row.locator(".cd-row-link").click();
  await expect(row).toHaveAttribute("data-selected", "true");
  await expectCall(page, "medium", dates[2] as string);
  await page.getByTestId("show-newest").click();
  await expect(page).not.toHaveURL(/date=/);
  await expectCall(page, "medium", dates[last] as string);
  expect(problems).toEqual([]);
});

test("each cost case recomputes the selected session's call; a date outside the sessions shows the newest and says so", async ({ page }) => {
  const problems = watch(page);
  const dates = sessionsFor("high");
  await open(page, `#/desk?case=high&date=${dates[3]}`, "desk");
  await expectCall(page, "high", dates[3] as string);
  await page.getByTestId("case-control").getByRole("button", { name: "Low" }).click();
  await expect(page).toHaveURL(new RegExp(`date=${dates[3]}`));
  await expectCall(page, "low", dates[3] as string);

  await open(page, "#/desk?date=2019-06-03", "desk");
  await expect(page.getByText("Not a signal session.")).toBeVisible();
  await expect(page.getByText("Not the newest session.")).toHaveCount(0);
  await expectCall(page, "medium", sessionsFor("medium").at(-1) as string);
  expect(problems).toEqual([]);
});

test("validation evidence: exported figures only, the data-vintage limit stated, links onward", async ({ page }) => {
  const problems = watch(page);
  await open(page, "#/desk?case=high", "desk");
  const evidence = page.getByTestId("evidence");
  await expect(evidence).toContainText("Validation evidence, 2015–2019");
  const logistic = comparison("high", "logistic");
  const vix = comparison("high", "vix_rule");
  const cells = (name: string) => page.getByTestId("evidence-table").locator("tr", { hasText: name }).locator("td");
  const expectRow = async (name: string, a: string, b: string) => {
    await expect(cells(name).nth(0)).toHaveText(a);
    await expect(cells(name).nth(1)).toHaveText(b);
  };
  await expectRow("Modeled P&L per day", usd(Number(logistic.expected_daily_profit)), usd(Number(vix.expected_daily_profit)));
  await expectRow("Missed warnings", count(logistic.fn as string), count(vix.fn as string));
  await expectRow("False alarms", count(logistic.fp as string), count(vix.fp as string));
  const defensive = (row: Record<string, string>) => (Number(row.tp) + Number(row.fp)).toLocaleString("en-US");
  await expectRow("Defensive sessions", defensive(logistic), defensive(vix));
  const g = gap("high", "vix_rule");
  await expect(page.getByTestId("evidence-gap")).toContainText(signedUsd(Number(g.point_estimate_usd_per_day)));
  await expect(page.getByTestId("evidence-gap")).toContainText(`${signedUsd(Number(g.ci_lower_usd_per_day))} to ${signedUsd(Number(g.ci_upper_usd_per_day))}`);
  await expect(page.getByTestId("evidence-limits")).toContainText("not point-in-time vintages");
  await expect(page.getByTestId("view-desk")).not.toContainText(/has not switched|why the desk/i);

  await evidence.getByRole("link", { name: "Open P&L" }).click();
  await expect(page.getByTestId("view-pnl")).toBeVisible();
  expect(page.url()).toContain("case=high");
  await page.goBack();
  await expect(page.getByTestId("view-desk")).toBeVisible();
  await page.getByTestId("evidence").getByRole("link", { name: "Every tested model" }).click();
  await expect(page.getByTestId("view-models")).toBeVisible();
  expect(page.url()).toContain("case=high");
  expect(problems).toEqual([]);
});
