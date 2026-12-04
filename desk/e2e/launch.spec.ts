/**
 * Launch page: always Night over the moving ground whatever Display says;
 * the three statements and the holdout result exactly as the stage builds
 * them from the memo; Continue (click or Enter) restores the saved theme on
 * the Desk and keeps the cost case; Back and the nameplate return here; deep
 * links never fetch launch.json; a missing report leaves Continue working;
 * repeated round trips stay clean; reduced motion, no WebGL and 390 px.
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { expect, test, type Page } from "@playwright/test";

import { count, expectedLaunch, longDate, open, signedUsd, usd, watch } from "./helpers.ts";

const launch = expectedLaunch();
const h = launch.holdout;
/** README §1's bold dollar phrases, read straight from the memo (independent of the stage's parser). */
const MEMO_BOLD = (() => {
  const memo = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "../../README.md"), "utf8");
  const s1 = memo.split(/^## 1\. /m)[1]?.split(/^## 2\. /m)[0] ?? "";
  return [...s1.matchAll(/\*\*([^*]*\$[^*]*)\*\*/g)].map((m) => m[1] as string);
})();

async function openLaunch(page: Page, hash = "") {
  await page.goto(`/${hash}`);
  await expect(page.getByTestId("view-launch")).toBeVisible();
  await expect(page.getByTestId("launch-gain")).toBeVisible();
  await page.evaluate(async () => { await document.fonts.ready; });
}

/** JSON paths the page requests. */
function jsonRequests(page: Page): string[] {
  const json: string[] = [];
  page.on("request", (request) => { const path = new URL(request.url()).pathname; if (path.endsWith(".json")) json.push(path); });
  return json;
}

test.describe("launch page", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("always Night and moving, whatever Display says; statements and figures exactly as staged from the memo", async ({ page }) => {
    const problems = watch(page);
    const json = jsonRequests(page);
    await page.addInitScript(() => { localStorage.setItem("closing-desk-theme", "light"); localStorage.setItem("closing-desk-ground", "off"); });
    await openLaunch(page);

    const html = page.locator("html");
    await expect(html).toHaveAttribute("data-theme", "dark");
    await expect(html).toHaveAttribute("data-launch", "");
    await expect(page.locator("canvas.cd-dither")).toHaveAttribute("data-ground", "moving");
    await expect(page.getByRole("heading", { level: 1 })).toHaveAccessibleName("KARG Alpha");
    await expect(page.locator(".cd-masthead, .cd-statusline, .cd-bottombar")).toHaveCount(0);

    await expect(page.getByTestId("launch-problem")).toHaveText(launch.problem);
    await expect(page.getByTestId("launch-use-case")).toHaveText(launch.useCase);
    await expect(page.getByTestId("launch-gain")).toHaveText(signedUsd(h.gainUsdPerDay));
    await expect(page.getByTestId("launch-sentence")).toHaveText(
      `On a test of ${count(String(h.sessions))} trading sessions (${longDate(h.start)} – ${longDate(h.end)}), logistic regression added `
      + `${usd(h.gainUsdPerDay)} per day in modeled profit and loss (P&L) over the VIX rule under our ${h.scenario} cost assumptions. `
      + `The ${Math.round(h.confidence * 100)}% confidence interval was ${signedUsd(h.ciLower)} to ${signedUsd(h.ciUpper)} per day.`,
    );
    expect(MEMO_BOLD.length).toBeGreaterThanOrEqual(2);
    for (const phrase of MEMO_BOLD) await expect(page.getByTestId("launch-sentence")).toContainText(phrase);
    await expect(page.getByRole("img", { name: /confidence interval/ })).toHaveAccessibleName(new RegExp(`${signedUsd(h.ciLower).replace(/[$+]/g, "\\$&")} to ${signedUsd(h.ciUpper).replace(/[$+]/g, "\\$&")} per day`));
    await expect(page.getByTestId("launch-snapshot")).toContainText(`data through ${longDate(launch.snapshot.dataEnd)}`);
    await expect(page.getByTestId("view-launch")).toContainText(`every performance figure is validation, ${launch.validation.start.slice(0, 4)}–${launch.validation.end.slice(0, 4)}`);
    expect(await page.locator("body").innerText()).not.toMatch(/\b(today|live|real-time|realtime|KTP)\b/i);
    // The snapshot loads behind the page, so the Desk is ready on Continue.
    await expect.poll(() => [...json].sort()).toEqual(["/data/desk.json", "/data/launch.json"]);
    await page.screenshot({ path: "e2e/screenshots/launch-1440.png" });
    expect(problems).toEqual([]);
  });

  test("Continue restores the saved theme on the Desk, keeps the case, and Back returns", async ({ page }) => {
    const problems = watch(page);
    await page.addInitScript(() => { localStorage.setItem("closing-desk-theme", "light"); });
    await openLaunch(page, "#/?case=high");
    await page.getByTestId("launch-continue").click();
    await expect(page.getByTestId("view-desk")).toBeVisible();
    await expect(page).toHaveURL(/#\/desk\?case=high$/);
    const html = page.locator("html");
    await expect(html).toHaveAttribute("data-theme", "light");
    await expect(html).not.toHaveAttribute("data-launch", /.*/);
    await expect(page.getByTestId("case-control").getByRole("button", { name: "High" })).toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe("rgb(245, 245, 242)");

    await page.goBack();
    await expect(page.getByTestId("view-launch")).toBeVisible();
    await expect(html).toHaveAttribute("data-theme", "dark");
    await expect(html).toHaveAttribute("data-launch", "");
    expect(problems).toEqual([]);
  });

  test("Enter continues from anywhere on the page", async ({ page }) => {
    const problems = watch(page);
    await openLaunch(page);
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("view-desk")).toBeVisible();
    await expect(page).toHaveURL(/#\/desk$/);
    expect(problems).toEqual([]);
  });

  test("the nameplate returns to the launch page; deep links never fetch launch.json", async ({ page }) => {
    const problems = watch(page);
    const json = jsonRequests(page);
    await open(page, "#/desk", "desk");
    for (const area of ["Replay", "Models", "P&L", "Methods"]) {
      await page.locator(".cd-areas-nav").getByRole("link", { name: area, exact: true }).click();
      await expect(page.locator(".cd-areas-nav a[aria-current='page']")).toHaveText(area);
    }
    expect(json).toEqual(["/data/desk.json"]);

    await page.getByRole("link", { name: "KARG Alpha" }).click();
    await expect(page.getByTestId("view-launch")).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-launch", "");
    await expect(page).toHaveURL(/\/#\/$/);
    expect(problems).toEqual([]);
  });

  test("a missing launch report shows an alert, and Continue still opens the Desk", async ({ page }) => {
    await page.route("**/data/launch.json", (route) => route.fulfill({ status: 404, body: "missing" }));
    await page.goto("/");
    const alert = page.getByTestId("launch-error");
    await expect(alert).toBeVisible();
    await expect(alert).toHaveRole("alert");
    await expect(alert).toContainText("HTTP 404");
    await expect(page.getByTestId("launch-gain")).toHaveCount(0);
    await page.getByTestId("launch-continue").click();
    await expect(page.getByTestId("view-desk")).toBeVisible();
  });

  test("five round trips with Background Still free each WebGL context and leave the console clean", async ({ page }) => {
    const problems = watch(page);
    page.on("console", (message) => { if (/webgl/i.test(message.text())) problems.push(`console: ${message.text()}`); });
    // Still on the Desk, forced moving here: every Continue drops the WebGL ground, every return makes a new one.
    await page.addInitScript(() => {
      localStorage.setItem("closing-desk-ground", "still");
      const contexts = new Set<WebGLRenderingContext>();
      (window as unknown as { cdContexts: Set<WebGLRenderingContext> }).cdContexts = contexts;
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, options?: unknown) {
        const context = original.call(this, type as "2d", options as CanvasRenderingContext2DSettings) as unknown;
        if (/webgl/i.test(type) && context) contexts.add(context as WebGLRenderingContext);
        return context;
      } as typeof original;
    });
    await openLaunch(page);
    for (let i = 0; i < 5; i += 1) {
      await page.getByTestId("launch-continue").click();
      await expect(page.getByTestId("view-desk")).toBeVisible();
      await expect(page.locator("canvas.cd-dither")).toHaveAttribute("data-ground", "still");
      await page.getByRole("link", { name: "KARG Alpha" }).click();
      await expect(page.getByTestId("view-launch")).toBeVisible();
      await expect(page.locator("canvas.cd-dither")).toHaveAttribute("data-ground", "moving");
    }
    const contexts = () => page.evaluate(() => {
      const all = [...(window as unknown as { cdContexts: Set<WebGLRenderingContext> }).cdContexts];
      return { created: all.length, open: all.filter((context) => !context.isContextLost()).length };
    });
    await expect.poll(contexts).toEqual({ created: 6, open: 1 });
    await expect(page.locator("canvas.cd-dither")).toHaveCount(1);
    expect(problems).toEqual([]);
  });

  test("before first paint, the launch page is Night and every other route keeps the saved theme", async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem("closing-desk-theme", "light");
      const seen: string[] = [];
      (window as unknown as { cdFirstTheme: string[] }).cdFirstTheme = seen;
      new MutationObserver((records) => {
        for (const record of records) seen.push((record.target as Element).getAttribute("data-theme") ?? "");
      }).observe(document, { subtree: true, attributes: true, attributeFilter: ["data-theme"] });
    });
    for (const [hash, theme] of [["", "dark"], ["#/", "dark"], ["#?case=high", "dark"], ["#/?case=high", "dark"], ["#/desk", "light"], ["#/replay?case=low", "light"]] as const) {
      // A fresh document each time: a hash-only goto would stay in the same page and skip the pre-paint script.
      await page.goto("about:blank");
      await page.goto(`/${hash}`);
      await expect(page.locator("[data-testid^='view-']").first()).toBeVisible();
      expect(await page.evaluate(() => (window as unknown as { cdFirstTheme: string[] }).cdFirstTheme[0]), hash || "(no hash)").toBe(theme);
    }
  });

  test("without WebGL the ground is still", async ({ page }) => {
    const problems = watch(page);
    await page.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, options?: unknown) {
        return /webgl/i.test(type) ? null : original.call(this, type as "2d", options as CanvasRenderingContext2DSettings);
      } as typeof original;
    });
    await openLaunch(page);
    await expect(page.locator("canvas.cd-dither")).toHaveAttribute("data-ground", "still");
    expect(problems).toEqual([]);
  });
});

test.describe("launch page, reduced motion", () => {
  test.use({ viewport: { width: 1440, height: 900 }, contextOptions: { reducedMotion: "reduce" } });

  test("the ground is still and nothing animates; Continue is instant", async ({ page }) => {
    const problems = watch(page);
    await openLaunch(page);
    await expect(page.locator("canvas.cd-dither")).toHaveAttribute("data-ground", "still");
    expect(await page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running").length)).toBe(0);
    await page.screenshot({ path: "e2e/screenshots/launch-1440-reduced.png" });
    await page.getByTestId("launch-continue").click();
    await expect(page.getByTestId("view-desk")).toBeVisible();
    expect(problems).toEqual([]);
  });
});

test.describe("launch page, 390 px", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("no horizontal overflow; Continue stays on screen", async ({ page }) => {
    const problems = watch(page);
    await openLaunch(page);
    await page.waitForTimeout(900);
    const { scroll, inner } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, inner: window.innerWidth }));
    expect(scroll).toBeLessThanOrEqual(inner);
    const go = await page.getByTestId("launch-continue").boundingBox();
    expect((go?.y ?? 844) + (go?.height ?? 0)).toBeLessThanOrEqual(844);
    await page.screenshot({ path: "e2e/screenshots/launch-390.png" });
    // Scrolled to the end, the sticky footer sits below the last statement instead of over it.
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const sentence = await page.getByTestId("launch-sentence").boundingBox();
    const foot = await page.locator(".cd-launch__foot").boundingBox();
    expect((sentence?.y ?? 0) + (sentence?.height ?? 0)).toBeLessThanOrEqual(foot?.y ?? 0);
    expect(problems).toEqual([]);
  });
});
