/**
 * Shared interactions: keyboard shortcuts (1–5, [ ], ?) and where they are
 * off; sortable heads with aria-sort and missing values last; row selection
 * from the keyboard; the chart readout that follows the pointer.
 */
import { expect, test, type Page } from "@playwright/test";

import { open, watch } from "./helpers.ts";

const selectedDate = (page: Page) => page.locator("[data-testid=session-table] tr[data-selected='true']").getAttribute("data-date");

test.use({ viewport: { width: 1440, height: 900 } });

test("number keys open areas, ? opens the sheet, and keys are off in fields", async ({ page }) => {
  const problems = watch(page);
  await open(page, "#/desk?case=high", "desk");
  await page.keyboard.press("3");
  await expect(page.getByTestId("view-models")).toBeVisible();
  expect(page.url()).toContain("#/models?case=high");
  await page.keyboard.press("5");
  await expect(page.getByTestId("view-methods")).toBeVisible();
  await page.keyboard.press("Shift+Slash");
  await expect(page.getByTestId("shortcut-help")).toBeVisible();
  await expect(page.getByTestId("shortcut-help")).toContainText("Keyboard shortcuts");
  await page.keyboard.press("2");
  await expect(page.getByTestId("view-methods")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("shortcut-help")).toBeHidden();

  // From the Display menu too.
  await page.getByRole("button", { name: "Display" }).click();
  await page.getByTestId("open-shortcuts").click();
  await expect(page.getByTestId("shortcut-help")).toBeVisible();
  await page.getByTestId("shortcut-help").getByRole("button", { name: "Close" }).click();
  await expect(page.getByTestId("shortcut-help")).toBeHidden();

  // A focused slider keeps its keys.
  await page.keyboard.press("3");
  await expect(page.getByTestId("view-models")).toBeVisible();
  const slider = page.locator("input[type=range]").first();
  await slider.focus();
  await page.keyboard.press("1");
  await expect(page.getByTestId("view-models")).toBeVisible();
  expect(problems).toEqual([]);
});

test("[ and ] step through the sessions the Replay filter shows", async ({ page }) => {
  await open(page, "#/replay?date=2019-10-09&years=2019&filter=disagree", "replay");
  const dates = await page.locator("[data-testid=session-table] tbody tr").evaluateAll((list) => list.map((row) => row.getAttribute("data-date") ?? ""));
  const at = dates.indexOf("2019-10-09");
  expect(at).toBeGreaterThanOrEqual(0);
  // Each key moves one shown session, stopping at the ends.
  let position = at;
  for (const key of ["]", "[", "[", "]"]) {
    position = key === "]" ? Math.min(dates.length - 1, position + 1) : Math.max(0, position - 1);
    await page.keyboard.press(key);
    await expect.poll(() => selectedDate(page)).toBe(dates[position]);
  }
});

test("table heads sort with aria-sort; arrow keys and Enter select rows", async ({ page }) => {
  await open(page, "#/replay?date=2019-10-09&years=2019", "replay");
  const table = page.getByTestId("session-table");
  const head = table.locator("thead th[data-col=vix]");
  await head.getByRole("button").click();
  await expect(head).toHaveAttribute("aria-sort", "descending");
  const values = await table.locator("tbody td[data-col=vix]").allInnerTexts();
  const numbers = values.map(Number);
  expect(numbers.length).toBeGreaterThan(100);
  expect(numbers).toEqual([...numbers].sort((a, b) => b - a));
  await head.getByRole("button").click();
  await expect(head).toHaveAttribute("aria-sort", "ascending");
  await table.locator("thead th[data-col=date]").getByRole("button").click();
  await expect(head).not.toHaveAttribute("aria-sort", /./);

  // The selected row is the one in the Tab order; ↓ moves focus, Enter selects.
  const selected = table.locator("tr[data-selected='true'] .cd-row-link");
  await expect(selected).toHaveAttribute("tabindex", "0");
  await selected.focus();
  const before = await selectedDate(page);
  await page.keyboard.press("ArrowDown");
  const focusedDate = await page.evaluate(() => document.activeElement?.closest("tr")?.getAttribute("data-date"));
  expect(focusedDate).not.toBe(before);
  expect(await selectedDate(page)).toBe(before);
  await page.keyboard.press("Enter");
  await expect.poll(() => selectedDate(page)).toBe(focusedDate);
  expect(page.url()).toContain(`date=${focusedDate}`);
});

test("the readout follows the pointer and the keys, and clears", async ({ page }) => {
  await open(page, "#/replay?date=2019-10-09&years=2019", "replay");
  const plot = page.locator("[data-testid=replay-chart] .cd-plot");
  const box = await plot.boundingBox();
  if (!box) throw new Error("no plot");
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3);
  await expect(page.getByTestId("replay-readout")).toBeVisible();
  await page.mouse.move(box.x + box.width * 0.3, box.y - 40);
  await expect(page.getByTestId("replay-readout")).toBeHidden();
  await plot.focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByTestId("replay-readout")).toBeVisible();
  const date = await selectedDate(page);
  await expect(page.getByTestId("replay-readout")).toContainText(new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }));
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("replay-readout")).toBeHidden();
});
