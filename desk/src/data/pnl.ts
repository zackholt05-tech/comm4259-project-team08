/**
 * P&L explorer inputs: the benchmarks and block lengths the export resampled
 * for the paired gap (pnl_bootstrap.csv), URL parsing for both, and one
 * case's cost-sensitivity grid (pnl_sensitivity.csv) as rows of calm-day
 * flow kept when defensive (r calm) by columns of inventory kept (f). Pure
 * functions over DeskData; nothing is refit.
 */
import type { DeskData, Scenario, SensitivityCell } from "./types.ts";

export const BENCHMARKS = ["vix_rule", "always_normal", "random_forest"] as const;
export type Benchmark = (typeof BENCHMARKS)[number];
export const DEFAULT_BLOCK = 20;

export function parseBenchmark(value: string | null): Benchmark {
  return (BENCHMARKS as readonly string[]).includes(value ?? "") ? (value as Benchmark) : "vix_rule";
}

/** Block lengths in the export, ascending. */
export function blockLengths(data: DeskData): number[] {
  return [...new Set(data.pnlIntervals.map((r) => r.blockLength))].sort((a, b) => a - b);
}

export function parseBlock(value: string | null, blocks: readonly number[]): number {
  const n = Number(value);
  return value !== null && blocks.includes(n) ? n : DEFAULT_BLOCK;
}

/** Names inside a sentence: "Logistic leads the VIX rule by …". */
export const BENCHMARK_NOUN: Record<Benchmark, string> = {
  vix_rule: "the VIX rule",
  always_normal: "the always-normal baseline",
  random_forest: "the random forest",
};

export type GridRow = { rCalm: number; cells: SensitivityCell[] };

/** One case's grid: a row per r calm and a cell per f, both ascending. */
export function sensitivityRows(data: DeskData, scenario: Scenario): GridRow[] {
  const { rCalm, f, cells } = data.sensitivity;
  return rCalm.map((r) => ({ rCalm: r, cells: f.map((fv) => cells.find((c) => c.scenario === scenario && c.rCalm === r && c.f === fv) as SensitivityCell) }));
}

/** Logistic minus the VIX rule at one grid point, USD per day. */
export const gapOf = (cell: SensitivityCell) => cell.profit.logistic - cell.profit.vix_rule;
