/**
 * Density: the multipliers in tokens.css match lib/display.ts DENSITY_SCALE,
 * the narrow-screen cap equals Comfortable, and every type and space token
 * has a workspace copy scaled from the same base size (so Compact is exact).
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { DENSITY_SCALE, densityScale, parseDensity } from "../src/lib/display.ts";

const tokens = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "../src/styles/tokens.css"), "utf8");
/** Every rule whose selector is exactly `selector` (at a line start, possibly indented), with its body and offset. */
const blocks = (selector: string) =>
  [...tokens.matchAll(new RegExp(`^ *${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{([^}]*)\\}`, "gm"))].map((m) => ({ body: m[1] ?? "", at: m.index ?? 0 }));
const block = (selector: string) => {
  const found = blocks(selector);
  expect(found.length, selector).toBeGreaterThan(0);
  return found[0] as { body: string; at: number };
};
const multipliers = (body: string) => ({
  text: Number(body.match(/--d-text: ([\d.]+)/)?.[1]),
  space: Number(body.match(/--d-space: ([\d.]+)/)?.[1]),
  lead: Number(body.match(/--d-lead: ([\d.]+)/)?.[1]),
});

describe("density", () => {
  it("tokens.css and DENSITY_SCALE agree", () => {
    const root = blocks(":root").find((b) => b.body.includes("--d-text"));
    expect(multipliers(root?.body ?? "")).toEqual(DENSITY_SCALE.compact);
    expect(multipliers(block('html[data-density="comfortable"] .cd-main').body)).toEqual(DENSITY_SCALE.comfortable);
    const [spacious, capped] = blocks('html[data-density="spacious"] .cd-main') as [{ body: string; at: number }, { body: string; at: number }];
    expect(multipliers(spacious.body)).toEqual(DENSITY_SCALE.spacious);
    // The narrow-screen cap: the second Spacious rule, inside the 700 px query, uses Comfortable's numbers.
    expect(tokens.slice(0, capped.at)).toMatch(/@media \(max-width: 700px\) \{\s*$/);
    expect(multipliers(capped.body)).toEqual(DENSITY_SCALE.comfortable);
    expect(densityScale("spacious", true)).toBe(DENSITY_SCALE.comfortable);
    expect(densityScale("spacious", false)).toBe(DENSITY_SCALE.spacious);
  });

  it("every type and space token has a workspace copy scaled from the same size", () => {
    const main = block(".cd-main");
    const root = tokens.slice(0, main.at);
    const base = [...root.matchAll(/^ {2}(--(?:text|space)-[a-z0-9]+): ([\d.]+)px;/gm)];
    expect(base.length).toBe(19);
    for (const [, name, px] of base) {
      const kind = name?.startsWith("--text") ? "text" : "space";
      expect(main.body, name).toContain(`${name}: calc(${px}px * var(--d-${kind}));`);
    }
  });

  it("unknown stored values read as Compact", () => {
    expect(parseDensity(null)).toBe("compact");
    expect(parseDensity("huge")).toBe("compact");
    expect(parseDensity("spacious")).toBe("spacious");
  });
});
