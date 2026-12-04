/**
 * Replay rows: one per validation session in a cost case, pairing the VIX
 * rule with a comparison policy (logistic, the shadow signal, unless vs=
 * picks one of the candidates that were not adopted), each at its frozen
 * action, with the outcome that followed and each one's modeled payoff. The
 * posture matrix counts sessions by the two postures. Pure functions over
 * DeskData; nothing here fits or rescores.
 */
import { flagsFor, scoresFor } from "./derive.ts";
import { payoffFor } from "./rules.ts";
import type { DeskData, Flag, Scenario } from "./types.ts";

/** Policies Replay can set beside the VIX rule; logistic is the default. */
export const COMPARABLE = ["logistic", "random_forest", "decision_tree", "mlp"] as const;
export type Comparable = (typeof COMPARABLE)[number];

export function parseComparable(value: string | null): Comparable {
  return (COMPARABLE as readonly string[]).includes(value ?? "") ? (value as Comparable) : "logistic";
}

export type ReplayRow = {
  index: number;
  date: string;
  /** VIX input at the close and the VIX rule's frozen action. */
  vix: number;
  vixDefensive: Flag;
  /** The comparison policy's score (a probability) and frozen action. */
  score: number;
  defensive: Flag;
  agree: boolean;
  /** Observed: 1 when the next 20 sessions were high-volatility (validation labels only). */
  label: Flag;
  /** Modeled P&L for the session, USD: the payoff cell of each action and the outcome. */
  pnl: { vix: number; cmp: number };
};

/** One row per validation session for a cost case and a comparison policy. */
export function replayRows(data: DeskData, scenario: Scenario, vs: Comparable = "logistic"): ReplayRow[] {
  const { validation } = data;
  const payoff = data.scenarios[scenario].payoff;
  const vixFlags = flagsFor(data, scenario, "vix_rule");
  const flags = flagsFor(data, scenario, vs);
  const scores = scoresFor(data, vs) as number[];
  return validation.dates.map((date, index) => {
    const label = validation.label[index] as Flag;
    const vixDefensive = vixFlags[index] as Flag;
    const defensive = flags[index] as Flag;
    return {
      index, date, label, vixDefensive, defensive,
      vix: validation.vix[index] as number,
      score: scores[index] as number,
      agree: vixDefensive === defensive,
      pnl: { vix: payoffFor(payoff, label, vixDefensive), cmp: payoffFor(payoff, label, defensive) },
    };
  });
}

/** Posture cells: the VIX rule's posture first, the comparison's second (d defensive, n normal). */
export const CELLS = ["dd", "dn", "nd", "nn"] as const;
export type CellKey = (typeof CELLS)[number];

export function parseCell(value: string | null): CellKey | null {
  return (CELLS as readonly string[]).includes(value ?? "") ? (value as CellKey) : null;
}

export const cellOf = (row: ReplayRow): CellKey => `${row.vixDefensive ? "d" : "n"}${row.defensive ? "d" : "n"}` as CellKey;

export type MatrixCell = { sessions: number; high: number; calm: number; /** Sum of comparison − VIX rule modeled P&L, USD. */ gap: number };

/** Sessions in each posture cell, split by what followed, with the summed P&L difference (zero where the postures agree). */
export function postureMatrix(rows: readonly ReplayRow[]): Record<CellKey, MatrixCell> {
  const out = Object.fromEntries(CELLS.map((key) => [key, { sessions: 0, high: 0, calm: 0, gap: 0 }])) as Record<CellKey, MatrixCell>;
  for (const row of rows) {
    const cell = out[cellOf(row)];
    cell.sessions += 1;
    if (row.label) cell.high += 1;
    else cell.calm += 1;
    cell.gap += row.pnl.cmp - row.pnl.vix;
  }
  return out;
}
