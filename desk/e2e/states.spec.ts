/**
 * States and display: a missing snapshot, a stale signal and missing values
 * (served by patching desk.json in the browser only), keyboard focus,
 * Day/Night, reduced motion, no WebGL, and no horizontal overflow at 1440 and
 * 390 px on every area. Screenshots go to e2e/screenshots/ (git-ignored).
 */
import { expect, test } from "@playwright/test";

import { expectedBrief, longDate, open, patchSnapshot, watch } from "./helpers.ts";

test.describe("states", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("a missing snapshot shows an error, never empty figures", async ({ page }) => {
    await page.route("**/data/desk.json", (route) => route.fulfill({ status: 404, body: "missing" }));
    await page.goto("/#/desk");
    const alert = page.getByTestId("load-error");
    await expect(alert).toBeVisible();
    await expect(alert.getByRole("alert")).toContainText("HTTP 404");
    await expect(alert).toContainText("Nothing is shown from a snapshot that is missing or fails its checks.");
    await expect(page.getByTestId("view-desk")).toHaveCount(0);
  });

  test("a signal older than the market data is flagged", async ({ page }) => {
    const problems = watch(page);
    await patchSnapshot(page, (snapshot) => { snapshot.snapshot.dataEnd = "2026-10-23"; });
    await open(page, "#/desk", "desk");
    await expect(page.getByText("Signal older than the market data.")).toBeVisible();
    await expect(page.getByTestId("view-desk")).toContainText("Oct 23, 2026");
    expect(problems).toEqual([]);
  });

  test("missing values read as unavailable, never zero", async ({ page }) => {
    const problems = watch(page);
    await patchSnapshot(page, (snapshot) => {
      snapshot.coefficients = null;
      const logistic = snapshot.comparison.medium.find((row: { policy: string }) => row.policy === "logistic");
      logistic.rocAuc = null;
    });
    await open(page, "#/methods", "methods");
    await expect(page.getByTestId("methods-coefficients")).toContainText("logistic_coefficients.csv is not in this export");
    // Importance still lists every input; each coefficient reads n.a., never 0, and the term table is gone.
    const coefficient = page.locator('[data-testid=driver-table] tbody td[data-col="coefficient"]');
    await expect(coefficient).toHaveCount(15);
    expect(new Set((await coefficient.allInnerTexts()).map((t) => t.trim().slice(0, 4)))).toEqual(new Set(["n.a."]));
    await expect(page.getByTestId("driver-detail")).toContainText("n.a.");
    await expect(page.getByTestId("term-table")).toHaveCount(0);

    await page.locator(".cd-areas-nav").getByRole("link", { name: "Models" }).click();
    const auc = page.getByTestId("policy-logistic").locator('td[data-col="auc"]');
    await expect(auc).toContainText("n.a.");
    await expect(auc).not.toContainText("0.");
    expect(problems).toEqual([]);
  });
});

test.describe("keyboard and display", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("skip link, visible focus and chart keys", async ({ page }) => {
    const problems = watch(page);
    const brief = expectedBrief("medium");
    await open(page, "#/desk", "desk");
    await page.keyboard.press("Tab");
    await expect(page.locator(".cd-skip-link")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.locator("main#main")).toBeFocused();
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => Boolean(document.activeElement?.closest("main")))).toBe(true);
    expect(await page.evaluate(() => getComputedStyle(document.activeElement as Element).outlineStyle)).not.toBe("none");

    await page.locator("[data-testid=brief-chart] .cd-plot").focus();
    await page.keyboard.press("Home");
    await expect(page.getByTestId("brief-readout")).toContainText(longDate(brief.first));
    await page.keyboard.press("End");
    await expect(page.getByTestId("brief-readout")).toContainText(longDate(brief.last));
    expect(problems).toEqual([]);
  });

  test("Night and Day switch the ground", async ({ page }) => {
    const problems = watch(page);
    await open(page, "#/desk", "desk");
    const ground = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    await expect.poll(ground).toBe("rgb(18, 18, 17)");
    await page.locator(".cd-theme-toggle").click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await expect.poll(ground).toBe("rgb(245, 245, 242)");
    await page.waitForTimeout(900);
    await page.screenshot({ path: "e2e/screenshots/brief-1440-day.png" });
    await page.locator(".cd-theme-toggle").click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect.poll(ground).toBe("rgb(18, 18, 17)");
    expect(problems).toEqual([]);
  });

  test("without WebGL the ground stays still; Display can turn it off", async ({ page }) => {
    const problems = watch(page);
    await page.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, options?: unknown) {
        return /webgl/i.test(type) ? null : original.call(this, type as "2d", options as CanvasRenderingContext2DSettings);
      } as typeof original;
    });
    await open(page, "#/desk", "desk");
    await expect(page.locator("canvas.cd-dither")).toHaveAttribute("data-ground", "still");
    await page.getByRole("button", { name: "Display" }).click();
    const menu = page.locator("#cd-display");
    await expect(menu).toBeVisible();
    await menu.getByRole("button", { name: "Off" }).click();
    await expect(page.locator("canvas.cd-dither")).toHaveCount(0);
    await menu.getByRole("button", { name: "Still" }).click();
    await expect(page.locator("canvas.cd-dither")).toHaveAttribute("data-ground", "still");
    expect(problems).toEqual([]);
  });
});

test.describe("reduced motion", () => {
  test.use({ viewport: { width: 1440, height: 900 }, contextOptions: { reducedMotion: "reduce" } });

  test("the ground is still and nothing keeps animating", async ({ page }) => {
    const problems = watch(page);
    await open(page, "#/replay?date=2019-10-09", "replay");
    await expect(page.locator("canvas.cd-dither")).toHaveAttribute("data-ground", "still");
    await page.locator(".cd-theme-toggle").click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running").length)).toBe(0);
    expect(problems).toEqual([]);
  });
});

const AREAS: [string, string][] = [["desk", "#/desk"], ["replay", "#/replay?date=2019-10-09&years=2019"], ["models", "#/models"], ["pnl", "#/pnl"], ["methods", "#/methods"]];

for (const [width, height] of [[1440, 900], [390, 844]] as const) {
  test.describe(`${width} px`, () => {
    test.use({ viewport: { width, height } });
    for (const [view, hash] of AREAS) {
      test(`${view} has no horizontal overflow`, async ({ page }) => {
        const problems = watch(page);
        await open(page, hash, view);
        await page.waitForTimeout(800);
        const { scroll, inner } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, inner: window.innerWidth }));
        expect(scroll).toBeLessThanOrEqual(inner);
        expect(await page.locator("body").innerText()).not.toMatch(/\b(today|live|real-time|realtime|KTP)\b/i);
        if (view === "desk" && width === 390) {
          // Phone first viewport: posture pair and agreement sit above the bottom bar.
          const agreement = await page.getByTestId("agreement").boundingBox();
          const bar = await page.locator(".cd-bottombar").boundingBox();
          expect((agreement?.y ?? height) + (agreement?.height ?? 0)).toBeLessThanOrEqual(bar?.y ?? 0);
        }
        await page.screenshot({ path: `e2e/screenshots/${view}-${width}.png` });
        expect(problems).toEqual([]);
      });
    }
  });
}
