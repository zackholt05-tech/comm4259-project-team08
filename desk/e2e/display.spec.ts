/**
 * Display › Density: Compact is the default; Comfortable and Spacious enlarge
 * the workspace only (never the masthead, status line or launch page),
 * persist across reloads and apply before first paint; Spacious holds at
 * Comfortable at 390 px; no area overflows horizontally at 1440 or 390 px in
 * any density. Screenshots go to e2e/screenshots/ (git-ignored).
 */
import { expect, test, type Page } from "@playwright/test";

import { open, watch } from "./helpers.ts";

const AREAS: [string, string][] = [["desk", "#/desk"], ["replay", "#/replay?date=2019-10-09&years=2019"], ["models", "#/models"], ["pnl", "#/pnl"], ["methods", "#/methods"]];
const px = (page: Page, selector: string, property = "fontSize") =>
  page.locator(selector).first().evaluate((element, name) => parseFloat(getComputedStyle(element)[name as "fontSize"]), property);

test.describe("density", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("Spacious enlarges the workspace only, persists and applies before first paint", async ({ page }) => {
    const problems = watch(page);
    await open(page, "#/desk", "desk");
    await expect(page.locator("html")).toHaveAttribute("data-density", "compact");
    const before = { main: await px(page, ".cd-main"), table: await px(page, ".cd-table td"), area: await px(page, ".cd-areas a"), status: await px(page, ".cd-statusline") };
    expect(before.main).toBe(14);

    await page.getByRole("button", { name: "Display" }).click();
    await page.getByTestId("density-control").getByRole("button", { name: "Spacious" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-density", "spacious");
    expect(await px(page, ".cd-main")).toBeCloseTo(14 * 1.14, 2);
    expect(await px(page, ".cd-table td")).toBeCloseTo(before.table * 1.14, 2);
    expect(await px(page, ".cd-main", "paddingTop")).toBeCloseTo(18 * 1.5, 2);
    expect(await px(page, ".cd-areas a")).toBe(before.area);
    expect(await px(page, ".cd-statusline")).toBe(before.status);
    await page.keyboard.press("Escape");

    // A new document: the stored density is on <html> before the app renders.
    await page.addInitScript(() => {
      const seen: string[] = [];
      (window as unknown as { cdDensity: string[] }).cdDensity = seen;
      new MutationObserver((records) => { for (const r of records) seen.push((r.target as Element).getAttribute("data-density") ?? ""); })
        .observe(document, { subtree: true, attributes: true, attributeFilter: ["data-density"] });
    });
    await page.goto("about:blank");
    await open(page, "#/replay?date=2019-10-09", "replay");
    expect(await page.evaluate(() => (window as unknown as { cdDensity: string[] }).cdDensity[0])).toBe("spacious");
    expect(await px(page, ".cd-main")).toBeCloseTo(14 * 1.14, 2);
    expect(problems).toEqual([]);
  });

  test("the launch page ignores density", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("launch-gain")).toBeVisible();
    const compact = { gain: await px(page, ".cd-launch__gain"), text: await px(page, ".cd-launch__text") };
    await page.evaluate(() => localStorage.setItem("closing-desk-density", "spacious"));
    await page.goto("about:blank");
    await page.goto("/");
    await expect(page.getByTestId("launch-gain")).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-density", "spacious");
    expect({ gain: await px(page, ".cd-launch__gain"), text: await px(page, ".cd-launch__text") }).toEqual(compact);
  });
});

test.describe("density at 390 px", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("Spacious holds at Comfortable", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("closing-desk-density", "spacious"));
    await open(page, "#/desk", "desk");
    expect(await px(page, ".cd-main")).toBeCloseTo(14 * 1.07, 2);
  });
});

for (const density of ["compact", "comfortable", "spacious"] as const) {
  for (const [width, height] of [[1440, 900], [390, 844]] as const) {
    test.describe(`${density} at ${width} px`, () => {
      test.use({ viewport: { width, height } });

      test("no area overflows horizontally", async ({ page }) => {
        const problems = watch(page);
        await page.addInitScript((value) => { if (location.protocol.startsWith("http")) localStorage.setItem("closing-desk-density", value); }, density);
        for (const [view, hash] of AREAS) {
          await page.goto("about:blank");
          await open(page, hash, view);
          await page.waitForTimeout(300);
          const { scroll, inner } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, inner: window.innerWidth }));
          expect(scroll, `${view} at ${width} px, ${density}`).toBeLessThanOrEqual(inner);
          if (density === "spacious") await page.screenshot({ path: `e2e/screenshots/${view}-${width}-spacious.png`, fullPage: true });
        }
        expect(problems).toEqual([]);
      });
    });
  }
}
