/**
 * Replay parts: the selected session laid out in two columns divided by a
 * heavy rule (what the desk knew at 4 p.m. | what happened afterward), with
 * every scored policy's call at that close one click away, and the session
 * table (a sortable DataTable) that stays in step with the chart and the
 * selected date. The comparison policy is logistic unless vs= picks another.
 */
import { useMemo } from "react";

import { DataTable, type Column } from "../components/data-table.tsx";
import { Posture, Usd } from "../components/ui.tsx";
import { flagsFor, POLICY_LABEL, scoresFor } from "../data/derive.ts";
import { formatScore, ROLE } from "../data/lab.ts";
import type { Comparable, ReplayRow } from "../data/replay.ts";
import { SCORED, type DeskData, type Flag, type Scenario } from "../data/types.ts";
import { formatDate, formatPercent, formatVix } from "../lib/format.ts";

/** Every scored policy at one close: score against its frozen cutoff, and the posture that gives. Nothing after the close. */
function AllPolicies({ data, scenario, index }: { data: DeskData; scenario: Scenario; index: number }) {
  const flags = useMemo(() => Object.fromEntries(SCORED.map((p) => [p, flagsFor(data, scenario, p)])), [data, scenario]);
  return (
    <details className="cd-disclosure" data-testid="session-all-policies">
      <summary>All five scored policies at this close</summary>
      <div className="cd-disclosure__body cd-table-wrap">
        <table className="cd-table cd-table--compact">
          <thead><tr><th scope="col">Policy</th><th scope="col" className="cd-num">Score</th><th scope="col" className="cd-num">Cutoff</th><th scope="col">Posture</th></tr></thead>
          <tbody>
            {SCORED.map((p) => (
              <tr key={p} data-policy={p}>
                <th scope="row">{POLICY_LABEL[p]}<span className="cd-posture-table__role">{ROLE[p]}</span></th>
                <td className="cd-num">{formatScore(p, (scoresFor(data, p) as number[])[index] as number)}</td>
                <td className="cd-num">{formatScore(p, data.thresholds[scenario][p] as number)}</td>
                <td><Posture flag={(flags[p] as Flag[])[index] as Flag} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

export function SessionPanel({ row, data, scenario, vs }: { row: ReplayRow; data: DeskData; scenario: Scenario; vs: Comparable }) {
  const name = POLICY_LABEL[vs];
  return (
    <div className="cd-session" data-testid="session-panel">
      <section className="cd-session__col" aria-labelledby="cd-session-at">
        <h3 id="cd-session-at" className="cd-session__head">At 4 p.m. on {formatDate(row.date, { withWeekday: true })}</h3>
        <table className="cd-table cd-table--compact">
          <thead><tr><th scope="col">Policy</th><th scope="col" className="cd-num">Score</th><th scope="col" className="cd-num">Cutoff</th><th scope="col">Posture</th></tr></thead>
          <tbody>
            <tr data-testid="session-vix"><th scope="row">{POLICY_LABEL.vix_rule}</th><td className="cd-num">{formatVix(row.vix)}</td><td className="cd-num">{formatVix(data.thresholds[scenario].vix_rule)}</td><td><Posture flag={row.vixDefensive} /></td></tr>
            <tr data-testid="session-cmp"><th scope="row">{name}</th><td className="cd-num">{formatScore(vs, row.score)}</td><td className="cd-num">{formatScore(vs, data.thresholds[scenario][vs] as number)}</td><td><Posture flag={row.defensive} /></td></tr>
          </tbody>
          <tfoot><tr><th scope="row" colSpan={3}>Agreement</th><td data-testid="session-agreement">{row.agree ? "Agree" : "Disagree"}</td></tr></tfoot>
        </table>
        <p className="cd-meta">VIX input is the prior session&rsquo;s close. Scores and cutoffs are what the desk had at the close.</p>
        <AllPolicies data={data} scenario={scenario} index={row.index} />
      </section>
      <section className="cd-session__col cd-session__col--after" aria-labelledby="cd-session-after">
        <h3 id="cd-session-after" className="cd-session__head">Observed over the next 20 sessions</h3>
        <p className="cd-session__outcome" data-testid="session-outcome">
          <b>{row.label ? "High volatility" : "Calm"}</b>
          <span className="cd-meta"> · realized volatility {row.label ? "above" : "at or below"} the {formatPercent(data.target.cutoffAnnualized, 2)} training cutoff</span>
        </p>
        <table className="cd-table cd-table--compact">
          <thead><tr><th scope="col">Policy</th><th scope="col" className="cd-num">Modeled P&amp;L, this session</th></tr></thead>
          <tbody>
            <tr data-testid="session-pnl-vix"><th scope="row">{POLICY_LABEL.vix_rule}</th><td className="cd-num"><Usd value={row.pnl.vix} signed /></td></tr>
            <tr data-testid="session-pnl-cmp"><th scope="row">{name}</th><td className="cd-num"><Usd value={row.pnl.cmp} signed /></td></tr>
          </tbody>
          <tfoot><tr><th scope="row">{name} − VIX rule</th><td className="cd-num" data-testid="session-gap"><Usd value={row.pnl.cmp - row.pnl.vix} signed plain /></td></tr></tfoot>
        </table>
        <p className="cd-meta">USD for this session under the {scenario} cost case&rsquo;s payoff for this outcome: team assumptions, not observed P&amp;L. One session is an example, not an average.</p>
      </section>
    </div>
  );
}

function columnsFor(vs: Comparable): Column<ReplayRow>[] {
  const name = POLICY_LABEL[vs];
  return [
    { key: "date", header: "Session", value: (r) => r.date, cell: (r) => formatDate(r.date), firstDir: "asc" },
    { key: "vix", header: "VIX input", value: (r) => r.vix, cell: (r) => formatVix(r.vix), numeric: true },
    { key: "vixPosture", header: "VIX rule", value: (r) => r.vixDefensive, cell: (r) => <Posture flag={r.vixDefensive} /> },
    { key: "score", header: name, value: (r) => r.score, cell: (r) => formatPercent(r.score, 1), numeric: true },
    { key: "posture", header: name, value: (r) => r.defensive, cell: (r) => <Posture flag={r.defensive} /> },
    { key: "calls", header: "Calls", value: (r) => (r.agree ? 0 : 1), cell: (r) => (r.agree ? "Agree" : <b>Disagree</b>) },
    { key: "outcome", header: "Outcome", value: (r) => r.label, cell: (r) => (r.label ? "High vol." : "Calm"), className: "cd-after cd-after--start" },
    { key: "pnlVix", header: "VIX rule P&L", value: (r) => r.pnl.vix, cell: (r) => <Usd value={r.pnl.vix} signed />, numeric: true, className: "cd-after" },
    { key: "pnlCmp", header: `${name} P&L`, value: (r) => r.pnl.cmp, cell: (r) => <Usd value={r.pnl.cmp} signed />, numeric: true, className: "cd-after" },
    { key: "gap", header: `${name} − VIX`, value: (r) => r.pnl.cmp - r.pnl.vix, cell: (r) => <Usd value={r.pnl.cmp - r.pnl.vix} signed plain />, numeric: true, className: "cd-after" },
  ];
}
const GROUPS = [
  { label: "At 4 p.m.", span: 6 },
  { label: "Observed afterward (next 20 sessions)", span: 4, className: "cd-after cd-after--start" },
];
const rowKey = (r: ReplayRow) => r.index;
const rowAttrs = (r: ReplayRow) => ({ "data-date": r.date });

/** The sessions shown, in step with the chart: click a date or use the arrow keys and Enter to select; heads sort. */
export function SessionTable({ rows, selected, onSelect, caption, vs }: { rows: ReplayRow[]; selected: number; onSelect: (index: number) => void; caption: string; vs: Comparable }) {
  const columns = useMemo(() => columnsFor(vs), [vs]);
  return (
    <DataTable
      rows={rows} columns={columns} rowKey={rowKey} rowAttrs={rowAttrs} caption={caption} groups={GROUPS}
      selected={selected} onSelect={(row) => onSelect(row.index)}
      tableClass="cd-table--compact cd-table--sticky cd-replay-table" scroll regionLabel="Validation sessions" testId="session-table"
    />
  );
}
