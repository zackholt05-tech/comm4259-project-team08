/**
 * PostureMatrix: the sessions in view split by the two postures at 4 p.m.
 * (VIX rule rows, comparison columns). Each cell counts its sessions and what
 * followed them and, where the postures differ, the summed modeled P&L
 * difference (where they agree, the payoff is the same). Selecting a cell
 * filters the chart and the table (cell= in the URL); selecting it again
 * clears the filter.
 */
import { Usd } from "../components/ui.tsx";
import { POLICY_LABEL, POLICY_NOUN } from "../data/derive.ts";
import type { CellKey, Comparable, MatrixCell } from "../data/replay.ts";
import { formatNumber } from "../lib/format.ts";

type Props = { matrix: Record<CellKey, MatrixCell>; vs: Comparable; cell: CellKey | null; onCell: (key: CellKey) => void; scope: string };

export function cellName(key: CellKey, vs: Comparable): string {
  if (key === "dd") return "Both defensive";
  if (key === "nn") return "Both normal";
  return key === "dn" ? "Only the VIX rule defensive" : `Only ${POLICY_NOUN[vs]} defensive`;
}

export function PostureMatrix({ matrix, vs, cell, onCell, scope }: Props) {
  const name = POLICY_LABEL[vs];
  const cellAt = (key: CellKey) => {
    const c = matrix[key];
    const on = cell === key;
    return (
      <td>
        <button
          type="button" className="cd-matrix__cell" aria-pressed={on} disabled={!c.sessions && !on}
          onClick={() => onCell(key)} data-cell={key} data-testid={`matrix-${key}`}
        >
          <span className="cd-matrix__name">{cellName(key, vs)}</span>
          <b className="cd-matrix__count">{formatNumber(c.sessions)}</b>
          <span className="cd-matrix__line">{formatNumber(c.high)} high vol. · {formatNumber(c.calm)} calm</span>
          <span className="cd-matrix__line">
            {key === "dn" || key === "nd" ? <><Usd value={c.gap} signed plain /> vs VIX rule</> : "Same posture, same P&L"}
          </span>
        </button>
      </td>
    );
  };
  return (
    <table className="cd-matrix" data-testid="posture-matrix">
      <caption>Postures at 4 p.m., {scope}. Select a cell to show only those sessions. Sums are {name}&rsquo;s modeled P&amp;L minus the VIX rule&rsquo;s, USD.</caption>
      <thead>
        <tr><td /><th scope="col">{name} defensive</th><th scope="col">{name} normal</th></tr>
      </thead>
      <tbody>
        <tr><th scope="row">VIX rule defensive</th>{cellAt("dd")}{cellAt("dn")}</tr>
        <tr><th scope="row">VIX rule normal</th>{cellAt("nd")}{cellAt("nn")}</tr>
      </tbody>
    </table>
  );
}
