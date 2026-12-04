/**
 * Cost sensitivity: logistic minus the VIX rule in modeled USD per day on
 * validation, across calm-day flow kept when defensive (r calm, rows) and
 * inventory kept when defensive (f, columns), with every cutoff re-fit on
 * training data at each pair (pnl_sensitivity.csv). The team's inputs are
 * outlined; in the selection case each cell names the model the selection
 * rule picked there. The readout lists every policy at one pair: the cell
 * under the pointer, else the one selected (click, focus or arrow keys).
 */
import { useId, useMemo, useRef, useState, type KeyboardEvent } from "react";

import { Usd } from "../components/ui.tsx";
import { POLICY_LABEL, SCENARIO_LABEL } from "../data/derive.ts";
import { formatScore, LAB_ORDER } from "../data/lab.ts";
import { gapOf, sensitivityRows, type GridRow } from "../data/pnl.ts";
import type { DeskData, Scenario, SensitivityCell } from "../data/types.ts";
import { formatPercent } from "../lib/format.ts";

type At = [number, number];
const STEP: Record<string, At> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
const share = (value: number) => formatPercent(value, 0);

function Readout({ cell, id, selection }: { cell: SensitivityCell; id: string; selection: boolean }) {
  return (
    <aside className="cd-sens__readout" id={id} aria-live="polite" data-testid="sensitivity-readout">
      <p className="cd-sens__where"><b>r calm {share(cell.rCalm)} · f {share(cell.f)}</b>{cell.team ? <span className="cd-sens__tag">Team inputs</span> : null}</p>
      <p className="cd-meta">Break-even probability for a defensive quote: {formatPercent(cell.breakEven, 1)}. Cutoffs re-fit on training data at these inputs.</p>
      <table className="cd-table cd-table--compact">
        <thead><tr><th scope="col">Policy</th><th scope="col" className="cd-num">P&amp;L per day</th><th scope="col" className="cd-num">Cutoff</th></tr></thead>
        <tbody>
          {LAB_ORDER.map((p) => {
            const threshold = cell.threshold[p];
            return (
              <tr key={p} data-policy={p}>
                <th scope="row">{POLICY_LABEL[p]}{selection && cell.pick === p ? <span className="cd-posture-table__role">Selection rule&rsquo;s pick here</span> : null}</th>
                <td className="cd-num"><Usd value={cell.profit[p]} signed /></td>
                <td className="cd-num">{threshold === null ? "fixed" : formatScore(p, threshold)}</td>
              </tr>
            );
          })}
        </tbody>
        <tfoot><tr><th scope="row">Logistic − VIX rule</th><td className="cd-num" data-testid="sensitivity-gap"><Usd value={gapOf(cell)} signed plain /></td><td /></tr></tfoot>
      </table>
    </aside>
  );
}

/** Where the team's inputs sit in the grid (the first cell if the export marks none). */
function teamAt(rows: GridRow[]): At {
  const r = rows.findIndex((row) => row.cells.some((cell) => cell.team));
  return r < 0 ? [0, 0] : [r, (rows[r] as GridRow).cells.findIndex((cell) => cell.team)];
}

export function SensitivityGrid({ data, scenario }: { data: DeskData; scenario: Scenario }) {
  const rows = useMemo(() => sensitivityRows(data, scenario), [data, scenario]);
  const [pinned, setPinned] = useState<At>(() => teamAt(rows));
  const [hover, setHover] = useState<At | null>(null);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const readoutId = useId();
  const cols = data.sensitivity.f.length;
  const selection = scenario === data.model.selectionScenario;
  const [r, c] = hover ?? pinned;
  const shown = (rows[r] ?? rows[0])?.cells[c] as SensitivityCell;

  const move = (event: KeyboardEvent, at: At) => {
    let next: At | null = null;
    if (event.key in STEP) { const [dr, dc] = STEP[event.key] as At; next = [Math.min(rows.length - 1, Math.max(0, at[0] + dr)), Math.min(cols - 1, Math.max(0, at[1] + dc))]; }
    else if (event.key === "Home") next = [at[0], 0];
    else if (event.key === "End") next = [at[0], cols - 1];
    if (!next) return;
    event.preventDefault();
    setPinned(next);
    buttons.current[next[0] * cols + next[1]]?.focus();
  };

  return (
    <div className="cd-sens">
      <div className="cd-table-wrap cd-sens__wrap">
        <table className="cd-sens__grid" data-testid="sensitivity-grid" onPointerLeave={() => setHover(null)}>
          <caption>
            Logistic − VIX rule, {SCENARIO_LABEL[scenario].toLowerCase()} case, modeled USD per day on validation. Outlined: the team&rsquo;s inputs.
            {selection ? " Each cell names the model the selection rule picked at those inputs." : ""}
          </caption>
          <thead>
            <tr><td /><th scope="colgroup" colSpan={cols}>Inventory kept when defensive (f)</th></tr>
            <tr><th scope="col">Calm flow kept when defensive (r calm)</th>{data.sensitivity.f.map((fv) => <th key={fv} scope="col">{share(fv)}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((row, ri) => (
              <tr key={row.rCalm}>
                <th scope="row">{share(row.rCalm)}</th>
                {row.cells.map((cell, ci) => {
                  const on = pinned[0] === ri && pinned[1] === ci;
                  return (
                    <td key={cell.f} data-team={cell.team ? "true" : undefined}>
                      <button
                        ref={(el) => { buttons.current[ri * cols + ci] = el; }}
                        type="button" className="cd-sens__cell" aria-pressed={on} tabIndex={on ? 0 : -1} aria-describedby={readoutId}
                        aria-label={`r calm ${share(cell.rCalm)}, f ${share(cell.f)}${cell.team ? ", team inputs" : ""}`}
                        onClick={() => setPinned([ri, ci])} onFocus={() => setPinned([ri, ci])} onPointerEnter={() => setHover([ri, ci])} onKeyDown={(event) => move(event, [ri, ci])}
                        data-testid={`sens-${cell.rCalm}-${cell.f}`}
                      >
                        <span className="cd-sens__gap"><Usd value={gapOf(cell)} signed plain /></span>
                        {cell.team ? <span className="cd-sens__tag">Team inputs</span> : null}
                        {selection && cell.pick ? <span className="cd-sens__pick">Picks {POLICY_LABEL[cell.pick]}</span> : null}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {shown ? <Readout cell={shown} id={readoutId} selection={selection} /> : null}
    </div>
  );
}
