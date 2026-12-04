/**
 * Models › leaderboard: every tested policy in one cost case at its frozen,
 * training-fit cutoff, with the exported validation results. Heads sort;
 * selecting a row opens that policy in the lab below (model= in the URL).
 */
import { DataTable, type Column } from "../components/data-table.tsx";
import { InfoTip } from "../components/info-tip.tsx";
import { Section, Usd } from "../components/ui.tsx";
import { POLICY_LABEL, SCENARIO_LABEL } from "../data/derive.ts";
import { formatScore, type BoardRow } from "../data/lab.ts";
import type { Policy, Scenario } from "../data/types.ts";
import { formatNumber, formatPercent } from "../lib/format.ts";

const COLUMNS: Column<BoardRow>[] = [
  {
    key: "policy", header: "Policy", value: (r) => POLICY_LABEL[r.policy], firstDir: "asc",
    cell: (r) => <>{POLICY_LABEL[r.policy]}<span className="cd-posture-table__role">{r.role}</span></>,
  },
  { key: "cutoff", header: "Cutoff", sortable: false, cell: (r) => (r.threshold === null ? <span className="cd-meta">fixed</span> : formatScore(r.policy, r.threshold)), numeric: true },
  { key: "profit", header: "P&L per day", value: (r) => r.profit, cell: (r) => <Usd value={r.profit} />, numeric: true },
  { key: "vsVix", header: "vs VIX rule", value: (r) => r.vsVix, cell: (r) => <Usd value={r.vsVix} signed plain />, numeric: true },
  { key: "missed", header: "Missed warnings", value: (r) => r.missed, cell: (r) => formatNumber(r.missed), numeric: true, firstDir: "asc" },
  { key: "falseAlarms", header: "False alarms", value: (r) => r.falseAlarms, cell: (r) => formatNumber(r.falseAlarms), numeric: true, firstDir: "asc" },
  { key: "defensive", header: "Defensive", value: (r) => r.defensiveShare, cell: (r) => formatPercent(r.defensiveShare, 1), numeric: true },
  { key: "precision", header: "Precision", value: (r) => r.precision, cell: (r) => formatPercent(r.precision, 1), numeric: true, missing: "never defensive" },
  { key: "recall", header: "Recall", value: (r) => r.recall, cell: (r) => formatPercent(r.recall, 1), numeric: true },
  { key: "auc", header: "ROC AUC", value: (r) => r.auc, cell: (r) => formatNumber(r.auc, 3), numeric: true, missing: "no score" },
  { key: "ap", header: "Avg. precision", value: (r) => r.ap, cell: (r) => formatNumber(r.ap, 3), numeric: true, missing: "no score" },
];
const rowKey = (r: BoardRow) => r.policy;
const rowAttrs = (r: BoardRow) => ({ "data-testid": `policy-${r.policy}` });

type Props = { rows: BoardRow[]; scenario: Scenario; sessionsText: string; selected: Policy; onSelect: (policy: Policy) => void };

export function Leaderboard({ rows, scenario, sessionsText, selected, onSelect }: Props) {
  return (
    <Section
      title="Every tested policy, frozen"
      unit={`${SCENARIO_LABEL[scenario]} cost case · ${sessionsText}`}
      actions={
        <InfoTip label="About these results" testId="board-info">
          Each policy keeps the cutoff fit on training data for this cost case. P&amp;L is modeled USD per trading day under the team&rsquo;s cost
          assumptions. ROC AUC and average precision are as exported and do not depend on the cost case. Select a row to examine that policy below.
        </InfoTip>
      }
      testId="policies"
    >
      <p className="cd-board-note">A missed warning is a normal quote before high volatility; a false alarm is a defensive quote before calm.</p>
      <DataTable
        rows={rows} columns={COLUMNS} rowKey={rowKey} rowAttrs={rowAttrs} selected={selected} onSelect={(row) => onSelect(row.policy)}
        caption={<span className="sr-only">Validation results for every tested policy at its frozen cutoff</span>}
        tableClass="cd-board" testId="policy-table"
      />
    </Section>
  );
}
