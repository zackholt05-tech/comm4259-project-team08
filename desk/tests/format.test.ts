/**
 * Number formatting: significant digits for training scales of any size,
 * with the U+2212 minus and n.a.-safe missing values.
 */
import { describe, expect, it } from "vitest";

import { formatSignificant, MISSING } from "../src/lib/format.ts";

describe("formatSignificant", () => {
  it("keeps three significant digits at any magnitude", () => {
    expect(formatSignificant(19.88308287)).toBe("19.9");
    expect(formatSignificant(8.08689847)).toBe("8.09");
    expect(formatSignificant(0.0003172892)).toBe("0.000317");
    expect(formatSignificant(4.379460632e-5)).toBe("0.0000438");
    expect(formatSignificant(1990)).toBe("1,990");
    expect(formatSignificant(0.92168)).toBe("0.922");
  });

  it("uses the true minus, prints zero plainly and never formats a missing value", () => {
    expect(formatSignificant(-0.014360407)).toBe("−0.0144");
    expect(formatSignificant(0)).toBe("0");
    expect(formatSignificant(null)).toBe(MISSING);
    expect(formatSignificant(Number.NaN)).toBe(MISSING);
  });
});
