/**
 * DataTable sorting and chart stepping, as pure functions: missing values
 * sort last in both directions and ties keep their order; keys step through
 * the stops a filter shows and never leave them.
 */
import { describe, expect, it } from "vitest";

import { sortRows } from "../src/lib/sort.ts";
import { allStops, stepWithin } from "../src/lib/steps.ts";

type Row = { id: string; v: number | null; t: string };
const rows: Row[] = [
  { id: "a", v: 3, t: "pear" },
  { id: "b", v: null, t: "apple" },
  { id: "c", v: 1, t: "fig" },
  { id: "d", v: 3, t: "apple" },
  { id: "e", v: null, t: "kiwi" },
];

describe("sortRows", () => {
  it("puts missing values last ascending and descending, keeping ties in order", () => {
    expect(sortRows(rows, (r) => r.v, "asc").map((r) => r.id)).toEqual(["c", "a", "d", "b", "e"]);
    expect(sortRows(rows, (r) => r.v, "desc").map((r) => r.id)).toEqual(["a", "d", "c", "b", "e"]);
  });
  it("compares text by locale", () => {
    expect(sortRows(rows, (r) => r.t, "asc").map((r) => r.id)).toEqual(["b", "d", "c", "e", "a"]);
  });
  it("does not change its input", () => {
    const copy = [...rows];
    sortRows(rows, (r) => r.v, "desc");
    expect(rows).toEqual(copy);
  });
});

describe("stepWithin", () => {
  const stops = [2, 5, 9, 30, 31];
  it("moves to the neighbouring stop, also from a position that is not a stop", () => {
    expect(stepWithin(stops, 5, "ArrowRight")).toBe(9);
    expect(stepWithin(stops, 5, "ArrowLeft")).toBe(2);
    expect(stepWithin(stops, 6, "ArrowRight")).toBe(9);
    expect(stepWithin(stops, 6, "ArrowLeft")).toBe(5);
  });
  it("stays at the ends", () => {
    expect(stepWithin(stops, 31, "ArrowRight")).toBe(31);
    expect(stepWithin(stops, 2, "ArrowLeft")).toBe(2);
    expect(stepWithin(stops, 0, "ArrowLeft")).toBe(2);
    expect(stepWithin(stops, 40, "ArrowRight")).toBe(31);
  });
  it("jumps to the ends and pages onto stops", () => {
    expect(stepWithin(stops, 9, "Home")).toBe(2);
    expect(stepWithin(stops, 9, "End")).toBe(31);
    expect(stepWithin(stops, 2, "PageDown")).toBe(30);
    expect(stepWithin(stops, 31, "PageUp")).toBe(9);
    expect(stepWithin(stops, 9, "PageUp")).toBe(2);
    expect(stepWithin(stops, 30, "PageDown")).toBe(31);
  });
  it("starts from the matching end with no position, and ignores other keys", () => {
    expect(stepWithin(stops, null, "ArrowRight")).toBe(2);
    expect(stepWithin(stops, null, "ArrowLeft")).toBe(31);
    expect(stepWithin(stops, 5, "Enter")).toBeUndefined();
    expect(stepWithin([], 5, "ArrowRight")).toBeUndefined();
  });
  it("covers every position without a filter", () => {
    expect(allStops(4)).toEqual([0, 1, 2, 3]);
    expect(stepWithin(allStops(20), 19, "ArrowRight")).toBe(19);
  });
});
