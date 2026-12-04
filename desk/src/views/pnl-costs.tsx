/**
 * Cost case inputs: the team's P&L assumptions for all three cases side by
 * side, the payoff each outcome earns, and each policy's training-fit
 * cutoff, so it is visible that a case changes costs and cutoffs together.
 * Values come from the export (pnl_scenarios.csv, model_run.json).
 */
import type { ReactNode } from "react";

import { SCENARIO_LABEL } from "../data/derive.ts";
import { SCENARIOS, type DeskData, type Scenario, type ScenarioCosts } from "../data/types.ts";
import { formatNumber, formatPercent, formatUsd, formatVix } from "../lib/format.ts";
import { Usd } from "../components/ui.tsx";

type Line = { label: string; note?: string; value: (c: ScenarioCosts, s: Scenario) => ReactNode };

const PAYOFF: Line[] = [
  { label: "Normal quote, calm next 20 sessions", value: (c) => <Usd value={c.payoff.TN} signed /> },
  { label: "Defensive quote, calm (false alarm)", value: (c) => <Usd value={c.payoff.FP} signed /> },
  { label: "Normal quote, high volatility (missed warning)", value: (c) => <Usd value={c.payoff.FN} signed /> },
  { label: "Defensive quote, high volatility", value: (c) => <Usd value={c.payoff.TP} signed /> },
  { label: "Break-even probability for a defensive quote", value: (c) => formatPercent(c.breakEvenProbability, 1) },
];

const INPUTS: Line[] = [
  { label: "Daily volume", note: "V", value: (c) => formatUsd(c.dailyVolumeUsd) },
  { label: "Effective half-spread", note: "s", value: (c) => `${formatNumber(c.halfSpreadBps, 2)} bps` },
  { label: "Defensive spread multiplier", note: "m", value: (c) => `${formatNumber(c.defensiveSpreadMultiplier, 1)}×` },
  { label: "Flow kept when defensive, calm", note: "r calm", value: (c) => formatPercent(c.flowRetainedCalm, 0) },
  { label: "Flow kept when defensive, turbulent", note: "r turb", value: (c) => formatPercent(c.flowRetainedTurbulent, 0) },
  { label: "Inventory", note: "I", value: (c) => formatUsd(c.inventoryUsd) },
  { label: "Inventory kept when defensive", note: "f", value: (c) => formatPercent(c.defensiveInventoryFraction, 0) },
  { label: "Adverse move, calm", value: (c) => `${formatNumber(c.calmAdverseMovePct, 3)}%` },
  { label: "Adverse move, turbulent", value: (c) => `${formatNumber(c.turbulentAdverseMovePct, 3)}%` },
];

/** The case's payoff per session as a matrix: the quote at 4 p.m. by what followed. */
export function PayoffMatrix({ data, scenario }: { data: DeskData; scenario: Scenario }) {
  const costs = data.scenarios[scenario];
  const cell = (name: string, value: number, key: string) => (
    <td data-testid={`payoff-${key}`}>
      <span className="cd-confusion__name">{name}</span>
      <span className="cd-confusion__count"><Usd value={value} signed /></span>
    </td>
  );
  return (
    <div className="cd-payoff">
      <table className="cd-confusion" data-testid="payoff-matrix">
        <caption>Payoff per session, {SCENARIO_LABEL[scenario].toLowerCase()} case: modeled USD by the quote at 4 p.m. and what followed over the next 20 sessions.</caption>
        <thead><tr><td /><th scope="col">Normal quote</th><th scope="col">Defensive quote</th></tr></thead>
        <tbody>
          <tr><th scope="row">Calm followed</th>{cell("Quoted normally, calm", costs.payoff.TN, "tn")}{cell("False alarm", costs.payoff.FP, "fp")}</tr>
          <tr><th scope="row">High volatility followed</th>{cell("Missed warning", costs.payoff.FN, "fn")}{cell("Warning caught", costs.payoff.TP, "tp")}</tr>
        </tbody>
      </table>
      <p className="cd-meta">Break-even probability for a defensive quote: {formatPercent(costs.breakEvenProbability, 1)}. Team assumptions sourced in docs/assumptions_and_deviations.md, not observed desk P&amp;L.</p>
    </div>
  );
}

export function CostTable({ data, scenario }: { data: DeskData; scenario: Scenario }) {
  const cutoffs: Line[] = [
    { label: "VIX rule cutoff (index points)", value: (_c, s) => formatVix(data.thresholds[s].vix_rule) },
    { label: "Logistic cutoff (probability)", value: (_c, s) => formatPercent(data.thresholds[s].logistic, 2) },
  ];
  const block = (title: string, lines: Line[]) => (
    <>
      <tr className="cd-table__group"><th scope="rowgroup" colSpan={4}>{title}</th></tr>
      {lines.map((line) => (
        <tr key={line.label}>
          <th scope="row">{line.label}{line.note ? <span className="cd-meta"> ({line.note})</span> : null}</th>
          {SCENARIOS.map((s) => <td key={s} className="cd-num" data-current={s === scenario ? "true" : undefined}>{line.value(data.scenarios[s], s)}</td>)}
        </tr>
      ))}
    </>
  );
  return (
    <div className="cd-table-wrap">
      <table className="cd-table cd-table--compact cd-cost-table" data-testid="cost-table">
        <caption>Team assumptions sourced in docs/assumptions_and_deviations.md, not observed desk P&amp;L. Payoffs are modeled USD for one session.</caption>
        <thead>
          <tr>
            <th scope="col">Input</th>
            {SCENARIOS.map((s) => <th key={s} scope="col" className="cd-num" data-current={s === scenario ? "true" : undefined}>{SCENARIO_LABEL[s]}{s === data.model.selectionScenario ? " (selection)" : ""}</th>)}
          </tr>
        </thead>
        <tbody>
          {block("Payoff per session", PAYOFF)}
          {block("Training-fit cutoffs, fit separately for each case", cutoffs)}
          {block("Inputs", INPUTS)}
        </tbody>
      </table>
    </div>
  );
}
