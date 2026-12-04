/**
 * P&L: every case × benchmark × block length shows the exported interval
 * (the resample histogram only where the export binned it); the interval
 * grid charts the selected combination and the URL keeps it; the cost
 * sensitivity grid outlines the team's inputs, names the selection rule's
 * picks only in the selection case, and its readout follows the pointer and
 * the arrow keys; the payoff matrix follows the case. Expected values come
 * from pnl_bootstrap.csv, pnl_sensitivity.csv and pnl_scenarios.csv.
 */
import { expect, test } from "@playwright/test";

import { csv, open, signedUsd, usd, watch } from "./helpers.ts";

test.use({ viewport: { width: 1440, height: 900 } });

const LABEL: Record<string, string> = {
  vix_rule: "VIX rule", always_normal: "Always normal", random_forest: "Random forest", logistic: "Logistic",
  decision_tree: "Decision tree", mlp: "Neural net (MLP)", always_defensive: "Always defensive",
};
const NOUN: Record<string, string> = { vix_rule: "the VIX rule", always_normal: "the always-normal baseline", random_forest: "the random forest" };

test("every case, benchmark and block length shows its exported interval; the histogram only where it was binned", async ({ page }) => {
  const problems = watch(page);
  const rows = csv("pnl_bootstrap.csv");
  for (const scenario of ["low", "medium", "high"]) {
    await open(page, `#/pnl?case=${scenario}`, "pnl");
    for (const benchmark of ["vix_rule", "always_normal", "random_forest"]) {
      await page.getByTestId("benchmark-control").getByRole("button", { name: LABEL[benchmark] }).click();
      for (const block of ["20", "40", "60"]) {
        await page.getByTestId("block-control").getByRole("button", { name: `${block} sessions` }).click();
        const row = rows.find((r) => r.scenario === scenario && r.benchmark === benchmark && r.block_length === block) as Record<string, string>;
        const point = Number(row.point_estimate_usd_per_day);
        const facts = page.getByTestId("gap-facts");
        await expect(facts).toContainText(signedUsd(point));
        await expect(facts).toContainText(`${signedUsd(Number(row.ci_lower_usd_per_day))} to ${signedUsd(Number(row.ci_upper_usd_per_day))}`);
        await expect(facts).toContainText(row.interval_includes_zero === "True" ? "Yes" : "No");
        const side = point >= 0 ? "leads" : "trails";
        const blocks = block === "20" ? "" : ` with ${block}-session blocks`;
        await expect(page.getByTestId("pnl-headline")).toHaveText(
          `Logistic ${side} ${NOUN[benchmark]} by ${usd(Math.abs(point))} a day in modeled P&L; the 95% interval${blocks} ${row.interval_includes_zero === "True" ? "includes" : "excludes"} zero.`,
        );
        await expect(page.getByTestId(`interval-${benchmark}-${block}`)).toHaveAttribute("aria-pressed", "true");
        const binned = scenario === "medium" && benchmark === "vix_rule" && block === "20";
        if (binned) await expect(page.getByTestId("gap-caption")).toContainText("Grey bars: the 10,000 resampled gaps");
        else await expect(page.getByTestId("gap-caption")).toContainText("The export bins the resamples for one combination only");
      }
    }
  }
  expect(problems).toEqual([]);
});

test("the interval grid charts a combination, and the URL keeps it", async ({ page }) => {
  const problems = watch(page);
  await open(page, "#/pnl", "pnl");
  await page.getByTestId("interval-always_normal-40").click();
  await expect(page).toHaveURL(/benchmark=always_normal/);
  await expect(page).toHaveURL(/block=40/);
  await expect(page.getByTestId("pnl-headline")).toContainText("the always-normal baseline");
  await expect(page.getByTestId("pnl-headline")).toContainText("with 40-session blocks");
  await expect(page.getByTestId("benchmark-control").getByRole("button", { name: "Always normal" })).toHaveAttribute("aria-pressed", "true");

  await page.reload();
  await expect(page.getByTestId("interval-always_normal-40")).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("interval-vix_rule-20").click();
  await expect(page).not.toHaveURL(/benchmark=|block=/);

  await page.getByTestId("pnl-over-time").click();
  await expect(page.getByTestId("view-models")).toBeVisible();
  await expect(page).toHaveURL(/tab=time/);
  expect(problems).toEqual([]);
});

test("cost sensitivity: team inputs outlined, picks only in the selection case, readout follows the pointer and the keys", async ({ page }) => {
  const problems = watch(page);
  const grid = csv("pnl_sensitivity.csv");
  const at = (scenario: string, r: string, f: string) => grid.filter((x) => x.scenario === scenario && x.r_calm === r && x.f === f);
  await open(page, "#/pnl", "pnl");

  const team = page.getByTestId("sens-0-0.71");
  await expect(team.locator("xpath=..")).toHaveAttribute("data-team", "true");
  await expect(team).toHaveAttribute("aria-pressed", "true");
  const readout = page.getByTestId("sensitivity-readout");
  await expect(readout).toContainText("r calm 0% · f 71%");
  await expect(readout).toContainText("Team inputs");
  const teamRows = at("medium", "0", "0.71");
  for (const row of teamRows) await expect(readout.locator(`tr[data-policy=${row.policy}]`)).toContainText(signedUsd(Number(row.expected_daily_profit)));
  const profit = (rows: Record<string, string>[], policy: string) => Number((rows.find((x) => x.policy === policy) as Record<string, string>).expected_daily_profit);
  await expect(page.getByTestId("sensitivity-gap")).toHaveText(signedUsd(profit(teamRows, "logistic") - profit(teamRows, "vix_rule")));

  // Every medium cell names its pick and shows logistic − VIX rule.
  for (const r of ["0", "0.1", "0.2", "0.3", "0.4"]) {
    for (const f of ["0.5", "0.71", "0.9"]) {
      const rows = at("medium", r, f);
      const pick = (rows.find((x) => x.selected === "True") as Record<string, string>).policy as string;
      const cell = page.getByTestId(`sens-${r}-${f}`);
      await expect(cell).toContainText(`Picks ${LABEL[pick]}`);
      await expect(cell.locator(".cd-sens__gap")).toHaveText(signedUsd(profit(rows, "logistic") - profit(rows, "vix_rule")));
    }
  }

  // The pointer previews a cell; leaving the grid returns to the selected one.
  await page.getByTestId("sens-0.3-0.5").hover();
  await expect(readout).toContainText("r calm 30% · f 50%");
  await page.getByTestId("pnl-headline").hover();
  await expect(readout).toContainText("r calm 0% · f 71%");

  // Arrow keys move the selection and focus; End jumps to the row's last cell.
  await team.focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByTestId("sens-0.1-0.71")).toBeFocused();
  await expect(page.getByTestId("sens-0.1-0.71")).toHaveAttribute("aria-pressed", "true");
  await expect(readout).toContainText("r calm 10% · f 71%");
  await page.keyboard.press("End");
  await expect(page.getByTestId("sens-0.1-0.9")).toBeFocused();
  await expect(readout).toContainText("r calm 10% · f 90%");

  // Outside the selection case there are no picks, and the readout starts at the team's inputs.
  await page.getByTestId("case-control").getByRole("button", { name: "High" }).click();
  await expect(page.getByTestId("sensitivity-grid")).not.toContainText("Picks");
  await expect(readout).toContainText("r calm 0% · f 71%");
  await expect(readout).not.toContainText("pick");
  expect(problems).toEqual([]);
});

test("the payoff matrix follows the case; every case's inputs sit behind one disclosure", async ({ page }) => {
  const problems = watch(page);
  for (const row of csv("pnl_scenarios.csv")) {
    await open(page, `#/pnl?case=${row.scenario}`, "pnl");
    for (const key of ["TN", "FP", "FN", "TP"]) await expect(page.getByTestId(`payoff-${key.toLowerCase()}`)).toContainText(signedUsd(Number(row[`profit_${key}`])));
  }
  const inputs = page.getByTestId("cost-inputs");
  await expect(page.getByTestId("cost-table")).toBeHidden();
  await inputs.locator("summary").click();
  await expect(page.getByTestId("cost-table")).toBeVisible();
  expect(problems).toEqual([]);
});
