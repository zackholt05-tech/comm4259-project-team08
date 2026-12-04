/**
 * Smoke test of the five areas at 1440 px against the production build:
 * Desk values, both Replay examples with the disagreement filter, cost-case
 * changes across areas, Models, P&L, the old paths, and the
 * validation/holdout boundary. Expected values are read from
 * ../dashboard/results/.
 */
import { expect, test } from "@playwright/test";

import { comparison, count, csv, expectedBrief, gap, longDate, open, percent, signedUsd, usd, watch } from "./helpers.ts";

test.use({ viewport: { width: 1440, height: 900 } });

test("Desk: postures, cutoffs, agreement and freshness in the first viewport", async ({ page }) => {
  const problems = watch(page);
  const brief = expectedBrief("medium");
  await open(page, "#/desk", "desk");

  const agree = brief.vixPosture === brief.logisticPosture;
  const action = brief.vixPosture === "Defensive" ? "Quote defensively" : "Quote normally";
  await expect(page.getByTestId("brief-headline")).toHaveText(`${action}. Logistic ${agree ? "agrees" : "disagrees"}.`);
  const kicker = page.getByTestId("view-desk").locator(".cd-kicker").first();
  await expect(kicker).toContainText("Historical snapshot");
  await expect(kicker).toContainText(longDate(brief.last));

  const vix = page.getByTestId("posture-vix_rule");
  for (const text of [brief.vixScore, brief.vixCutoff, brief.vixPosture, "Governs quotes", "VIX index points"]) await expect(vix).toContainText(text);
  const logistic = page.getByTestId("posture-logistic");
  for (const text of [brief.logisticScore, brief.logisticCutoff, brief.logisticPosture, "Shadow signal"]) await expect(logistic).toContainText(text);
  await expect(page.getByTestId("agreement")).toHaveText(agree ? `Agree: both ${brief.vixPosture}` : `Disagree: VIX rule ${brief.vixPosture}, logistic ${brief.logisticPosture}`);

  const box = await page.getByTestId("agreement").boundingBox();
  expect((box?.y ?? 900) + (box?.height ?? 0)).toBeLessThan(900);
  await expect(page.getByTestId("brief-chart")).toContainText("Training-fit cutoff");
  expect(await page.locator("body").innerText()).not.toMatch(/\b(today|live|real-time)\b/i);
  expect(problems).toEqual([]);
});

test("Replay: both examples, the disagreement filter, chart, date and table stay in sync", async ({ page }) => {
  const problems = watch(page);
  await open(page, "#/desk", "desk");
  await page.locator(".cd-areas-nav").getByRole("link", { name: "Replay" }).click();
  await expect(page.getByTestId("view-replay")).toBeVisible();
  const examples = page.getByRole("navigation", { name: "Replay examples" });

  await examples.getByRole("link", { name: /Oct 9, 2019/ }).click();
  await expect(page).toHaveURL(/date=2019-10-09/);
  await expect(page.getByTestId("replay-headline")).toHaveText("Oct 9, 2019: VIX rule Defensive, logistic Normal");
  await expect(page.getByTestId("session-outcome")).toContainText("Calm");
  // The outcome sits in its own column, apart from what the desk knew at 4 p.m.
  await expect(page.locator(".cd-session__col--after")).toContainText("Observed over the next 20 sessions");
  await expect(page.locator(".cd-session__col").first()).not.toContainText("Observed");

  await examples.getByRole("link", { name: /Nov 26, 2018/ }).click();
  await expect(page.getByTestId("replay-headline")).toHaveText("Nov 26, 2018: VIX rule Defensive, logistic Normal");
  await expect(page.getByTestId("session-outcome")).toContainText("High volatility");
  await expect(examples.locator("a[aria-current='true']")).toContainText("Nov 26, 2018");

  const disagree = page.getByTestId("filter-control").getByRole("button", { name: /^Disagree/ });
  const shown = Number((await disagree.innerText()).replace(/\D/g, ""));
  await disagree.click();
  await expect(page).toHaveURL(/filter=disagree/);
  const rows = page.locator("[data-testid=session-table] tbody tr");
  await expect(rows).toHaveCount(shown);
  expect(new Set(await rows.locator("td:nth-of-type(5)").allInnerTexts())).toEqual(new Set(["Disagree"]));

  const dates = await rows.evaluateAll((list) => list.map((row) => row.getAttribute("data-date") ?? ""));
  const at = dates.indexOf("2018-11-26");
  expect(at).toBeGreaterThanOrEqual(0);
  const [key, target] = at < dates.length - 1 ? ["ArrowRight", dates[at + 1]] : ["ArrowLeft", dates[at - 1]];
  await page.locator("[data-testid=replay-chart] .cd-plot").focus();
  await page.keyboard.press(key as string);
  await expect(page).toHaveURL(new RegExp(`date=${target}`));
  await expect(page.locator("[data-testid=session-table] tr[data-selected='true']")).toHaveAttribute("data-date", target as string);
  await expect(page.getByTestId("replay-headline")).toContainText(longDate(target as string));
  await expect(page.getByTestId("replay-marker")).toBeVisible();

  await rows.first().getByRole("button").click();
  await expect(page).toHaveURL(new RegExp(`date=${dates[0]}`));
  await expect(page.getByTestId("replay-headline")).toContainText(longDate(dates[0] as string));
  expect(problems).toEqual([]);
});

test("cost case: costs and training-fit cutoffs change together, across areas", async ({ page }) => {
  const problems = watch(page);
  const high = expectedBrief("high");
  await open(page, "#/desk", "desk");
  await page.getByTestId("case-info").click();
  await expect(page.locator(".cd-tip:popover-open")).toContainText("each policy’s training-fit cutoff together");
  await page.keyboard.press("Escape");
  await expect(page.locator(".cd-tip:popover-open")).toHaveCount(0);

  await page.getByTestId("case-control").getByRole("button", { name: "High" }).click();
  await expect(page).toHaveURL(/case=high/);
  await expect(page.getByTestId("posture-vix_rule")).toContainText(high.vixCutoff);
  await expect(page.getByTestId("posture-logistic")).toContainText(high.logisticCutoff);

  await page.locator(".cd-areas-nav").getByRole("link", { name: "Models" }).click();
  await expect(page.getByTestId("view-models")).toBeVisible();
  await expect(page.getByTestId("case-control").getByRole("button", { name: "High" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("policy-logistic")).toContainText(usd(Number(comparison("high", "logistic").expected_daily_profit)));

  await page.locator(".cd-areas-nav").getByRole("link", { name: "P&L" }).click();
  await expect(page.getByTestId("view-pnl")).toBeVisible();
  await page.getByTestId("case-control").getByRole("button", { name: "Medium" }).click();
  await expect(page).not.toHaveURL(/case=/);
  await expect(page.getByTestId("pnl-headline")).toContainText(`by ${usd(Number(gap("medium", "vix_rule").point_estimate_usd_per_day))} a day`);
  expect(problems).toEqual([]);
});

test("P&L: paired gap, interval and every block length, medium case", async ({ page }) => {
  const problems = watch(page);
  await open(page, "#/pnl", "pnl");
  const vixGap = gap("medium", "vix_rule");

  await expect(page.getByTestId("pnl-headline")).toHaveText(
    `Logistic leads the VIX rule by ${usd(Number(vixGap.point_estimate_usd_per_day))} a day in modeled P&L; the 95% interval includes zero.`,
  );
  const facts = page.getByTestId("gap-facts");
  await expect(facts).toContainText(signedUsd(Number(vixGap.ci_lower_usd_per_day)));
  await expect(facts).toContainText(signedUsd(Number(vixGap.ci_upper_usd_per_day)));
  await expect(page.getByTestId("gap-chart")).toBeVisible();
  await expect(page.getByTestId("view-pnl")).toContainText("Modeled USD per day");

  const blocks = csv("pnl_bootstrap.csv").filter((r) => r.scenario === "medium" && ["vix_rule", "always_normal", "random_forest"].includes(r.benchmark as string));
  await expect(page.getByTestId("interval-grid").locator("tbody button")).toHaveCount(blocks.length);
  await expect(page.getByTestId("interval-grid")).toContainText("60-session blocks");
  expect(problems).toEqual([]);
});

test("Models: every policy at its frozen cutoff, and the validation-only cutoff lab", async ({ page }) => {
  const problems = watch(page);
  await open(page, "#/models", "models");

  for (const policy of ["vix_rule", "logistic", "random_forest", "decision_tree", "mlp", "always_normal", "always_defensive"]) {
    const exported = comparison("medium", policy);
    const row = page.getByTestId(`policy-${policy}`);
    await expect(row.locator('td[data-col="profit"]')).toHaveText(usd(Number(exported.expected_daily_profit)));
    await expect(row.locator('td[data-col="missed"]')).toHaveText(count(exported.fn as string));
    await expect(row.locator('td[data-col="falseAlarms"]')).toHaveText(count(exported.fp as string));
  }

  const logistic = comparison("medium", "logistic");
  const frozen = percent(Number(logistic.threshold));
  await expect(page.getByTestId("lab-title")).toHaveText("Logistic");
  await expect(page.getByTestId("whatif-meanPnl")).toHaveText(usd(Number(logistic.expected_daily_profit)));
  await expect(page.getByTestId("whatif-cutoff")).toHaveText(frozen);
  await expect(page.getByTestId("confusion-fn")).toHaveText(count(logistic.fn as string));
  await expect(page.getByTestId("confusion-tp")).toHaveText(count(logistic.tp as string));
  await page.getByTestId("whatif-range").focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByTestId("whatif-cutoff")).not.toHaveText(frozen);
  await expect(page.getByTestId("whatif-reset")).toBeEnabled();
  await expect(page.getByTestId("whatif")).toContainText("No interval for an edited cutoff.");
  await expect(page.getByTestId("whatif")).toContainText("The shadow policy stays frozen.");
  await page.getByTestId("whatif-reset").click();
  await expect(page.getByTestId("whatif-cutoff")).toHaveText(frozen);
  expect(problems).toEqual([]);
});

test("the first build's paths still open their areas", async ({ page }) => {
  const problems = watch(page);
  await open(page, "#/brief", "desk");
  await open(page, "#/model?case=high", "models");
  await expect(page.getByTestId("case-control").getByRole("button", { name: "High" })).toHaveAttribute("aria-pressed", "true");
  await page.goto("/#/no-such-area");
  await expect(page.getByText("No such area.")).toBeVisible();
  await expect(page.getByTestId("view-desk")).toBeVisible();
  expect(problems).toEqual([]);
});

test("validation/holdout boundary: a test-period date shows no outcome; the holdout appears as dates only", async ({ page }) => {
  const problems = watch(page);
  const json: string[] = [];
  page.on("request", (request) => { const path = new URL(request.url()).pathname; if (path.endsWith(".json")) json.push(path); });

  await open(page, "#/replay?date=2021-03-01", "replay");
  await expect(page.getByText("Not a validation session.")).toBeVisible();
  await expect(page.getByTestId("replay-headline")).toContainText("Dec 2, 2019");
  const dates = await page.locator("[data-testid=session-table] tbody tr").evaluateAll((list) => list.map((row) => row.getAttribute("data-date") ?? ""));
  expect(dates.length).toBeGreaterThan(0);
  expect(dates.every((date) => date >= "2015-01-02" && date <= "2019-12-02")).toBe(true);

  await page.locator(".cd-areas-nav").getByRole("link", { name: "Methods" }).click();
  await expect(page.getByTestId("split-test")).toContainText("not shown");
  await expect(page.locator(".cd-statusline")).toContainText("validation 2015–2019 only");
  expect(json).toEqual(["/data/desk.json"]);
  expect(problems).toEqual([]);
});
