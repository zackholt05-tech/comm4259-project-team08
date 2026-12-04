/**
 * ConfusionMatrix: the four outcome cells at one cutoff, what followed
 * (rows) against the posture taken (columns). Each cell gives its sessions
 * and the modeled payoff of one such session; after a cutoff move, the
 * change in sessions against the frozen cutoff. A table, so it reads in
 * order without the grid.
 */
import type { Confusion } from "../../data/metrics.ts";
import type { Payoff } from "../../data/types.ts";
import { formatNumber } from "../../lib/format.ts";
import { Usd } from "../ui.tsx";

type Cell = { key: keyof Confusion; payoff: keyof Payoff; name: string };
const ROWS: { label: string; cells: [Cell, Cell] }[] = [
  { label: "High volatility followed", cells: [{ key: "tp", payoff: "TP", name: "Warning caught" }, { key: "fn", payoff: "FN", name: "Missed warning" }] },
  { label: "Calm followed", cells: [{ key: "fp", payoff: "FP", name: "False alarm" }, { key: "tn", payoff: "TN", name: "Calm, quoted normally" }] },
];

export function ConfusionMatrix({ counts, frozen, payoff, moved }: { counts: Confusion; frozen: Confusion; payoff: Payoff; moved: boolean }) {
  return (
    <table className="cd-confusion" data-testid="confusion">
      <caption>Validation sessions by what followed and the posture taken; payoff is modeled USD for one such session.</caption>
      <thead>
        <tr><td /><th scope="col">Defensive</th><th scope="col">Normal</th></tr>
      </thead>
      <tbody>
        {ROWS.map((row) => (
          <tr key={row.label}>
            <th scope="row">{row.label}</th>
            {row.cells.map((cell) => {
              const delta = counts[cell.key] - frozen[cell.key];
              return (
                <td key={cell.key} data-cell={cell.key}>
                  <span className="cd-confusion__name">{cell.name}</span>
                  <b className="cd-confusion__count" data-testid={`confusion-${cell.key}`}>{formatNumber(counts[cell.key])}</b>
                  <span className="cd-confusion__payoff"><Usd value={payoff[cell.payoff]} signed /> each</span>
                  {moved ? <span className="cd-confusion__delta">{delta ? `${formatNumber(delta, 0, { signed: true })} vs frozen` : "same as frozen"}</span> : null}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
