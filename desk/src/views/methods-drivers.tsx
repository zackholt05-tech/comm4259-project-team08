/**
 * What the logistic shadow model leans on: one row per allowlisted input,
 * its training-fit coefficient (log-odds per +1 training SD) beside its
 * permutation importance on validation (drop in average precision when the
 * input is shuffled). Every column sorts; inline bars share one zero line
 * per column. Selecting a row shows that input's training scale. The
 * intercept and regime terms sit behind a disclosure. Coefficients are
 * conditional associations, not causes, and explain no single session.
 */
import { useMemo, useState } from "react";

import { DataTable, type Column } from "../components/data-table.tsx";
import { Section, Unavailable } from "../components/ui.tsx";
import { driverRows, otherTerms, type Driver } from "../data/drivers.ts";
import type { DeskData } from "../data/types.ts";
import { formatNumber, formatSignificant } from "../lib/format.ts";

type Range = [number, number];

/** Domain of a column, always including zero. */
function rangeOf(values: (number | null | undefined)[]): Range {
  const finite = values.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  return [Math.min(0, ...finite), Math.max(0, ...finite)];
}

/** A bar from zero to the value on the column's shared scale. */
function Bar({ value, range }: { value: number; range: Range }) {
  const W = 84;
  const span = range[1] - range[0] || 1;
  const at = (v: number) => ((v - range[0]) / span) * W;
  const zero = at(0);
  const end = at(value);
  return (
    <svg className="cd-drivers__bar" width={W} height="10" viewBox={`0 0 ${W} 10`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <rect x={Math.min(zero, end)} y="2" width={Math.max(1, Math.abs(end - zero))} height="6" fill="rgb(var(--c-ink))" />
      <line x1={zero} x2={zero} y1="0" y2="10" stroke="rgb(var(--c-rule-heavy))" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function columnsFor(rows: Driver[]): Column<Driver>[] {
  const coef = rangeOf(rows.map((r) => r.coef?.coefficient));
  const imp = rangeOf(rows.map((r) => r.imp?.meanDrop));
  return [
    { key: "feature", header: "Input", value: (r) => r.feature, firstDir: "asc" },
    {
      key: "coefficient", header: "Log-odds per +1 SD", numeric: true, missing: "no coefficient in this export",
      value: (r) => r.coef?.coefficient ?? null,
      cell: (r) => <span className="cd-drivers__fig">{formatNumber(r.coef?.coefficient, 3, { signed: true })}<Bar value={r.coef?.coefficient as number} range={coef} /></span>,
    },
    { key: "odds", header: "Odds ratio", numeric: true, className: "cd-hide-narrow", missing: "no coefficient in this export", value: (r) => r.coef?.oddsRatio ?? null, cell: (r) => formatNumber(r.coef?.oddsRatio, 2) },
    {
      key: "importance", header: "Importance, AP drop", numeric: true, missing: "no importance in this export",
      value: (r) => r.imp?.meanDrop ?? null,
      cell: (r) => <span className="cd-drivers__fig">{formatNumber(r.imp?.meanDrop, 4, { signed: true })}<Bar value={r.imp?.meanDrop as number} range={imp} /></span>,
    },
    { key: "sd", header: "Importance SD", numeric: true, className: "cd-hide-narrow", missing: "no importance in this export", value: (r) => r.imp?.sdDrop ?? null, cell: (r) => formatNumber(r.imp?.sdDrop, 4) },
  ];
}

const driverKey = (r: Driver) => r.feature;
const driverAttrs = (r: Driver) => ({ "data-feature": r.feature });

/** A training-scale value, or n.a. when the export leaves it blank. */
const scale = (value: number | null | undefined) => (value === null || value === undefined ? <Unavailable reason="not in this export" /> : formatSignificant(value));

function DriverDetail({ row }: { row: Driver }) {
  const c = row.coef;
  return (
    <aside className="cd-drivers__detail" aria-live="polite" data-testid="driver-detail">
      <p className="cd-drivers__name"><b>{row.feature}</b></p>
      <dl className="cd-dl">
        {c ? (
          <>
            <div><dt>One step</dt><dd>{c.inputUnit}</dd></div>
            <div><dt>Training SD</dt><dd>{scale(c.trainingSd)}</dd></div>
            <div><dt>Training mean</dt><dd>{scale(c.trainingMean)}</dd></div>
            <div><dt>Training median (fills gaps)</dt><dd>{scale(c.trainingMedian)}</dd></div>
            <div><dt>Log-odds per +1 SD</dt><dd>{formatNumber(c.coefficient, 3, { signed: true })}</dd></div>
            <div><dt>Odds ratio per +1 SD</dt><dd>{c.oddsRatio === null ? <Unavailable reason="not in this export" /> : formatNumber(c.oddsRatio, 2)}</dd></div>
          </>
        ) : (
          <div><dt>Coefficient and training scale</dt><dd><Unavailable reason="no coefficient in this export" /></dd></div>
        )}
        <div><dt>Importance, mean ± SD</dt><dd>{row.imp ? `${formatNumber(row.imp.meanDrop, 4, { signed: true })} ± ${formatNumber(row.imp.sdDrop, 4)}` : <Unavailable reason="no importance in this export" />}</dd></div>
      </dl>
    </aside>
  );
}

export function Drivers({ data }: { data: DeskData }) {
  const rows = useMemo(() => driverRows(data), [data]);
  const columns = useMemo(() => columnsFor(rows), [rows]);
  const terms = otherTerms(data);
  const [picked, setPicked] = useState<string | null>(null);
  const shown = rows.find((r) => r.feature === picked) ?? rows[0] ?? null;
  return (
    <Section title="What the logistic model leans on" unit="Training-fit coefficients beside validation permutation importance" testId="methods-coefficients">
      {data.coefficients === null ? <Unavailable block reason="logistic_coefficients.csv is not in this export; rerun make export-dashboard to include it." /> : null}
      {data.importance === null ? <Unavailable block reason="permutation_importance.csv could not be read." /> : null}
      {rows.length ? (
        <div className="cd-drivers">
          <DataTable
            rows={rows} columns={columns} rowKey={driverKey} rowAttrs={driverAttrs} selected={shown?.feature ?? null} onSelect={(r) => setPicked(r.feature)}
            defaultSort={{ key: "importance", dir: "desc" }} tableClass="cd-table--compact cd-drivers__table" testId="driver-table"
            caption={`Change in log-odds of a high-volatility next ${data.target.horizonSessions} sessions per +1 training SD of one input, other inputs held fixed; and the drop in validation average precision when that input is shuffled. Select an input for its training scale.`}
          />
          {shown ? <DriverDetail row={shown} /> : null}
        </div>
      ) : null}
      <p className="cd-meta">Coefficients are associations from the training fit, not causes: several inputs move together, so a coefficient is not that input&rsquo;s separate effect, and none explains why one session scored as it did. Importance shows how much the fitted pipeline relies on an input.</p>
      {terms.length ? (
        <details className="cd-disclosure">
          <summary>Intercept and regime terms ({terms.length})</summary>
          <div className="cd-disclosure__body cd-table-wrap">
            <table className="cd-table cd-table--compact cd-term-table" data-testid="term-table">
              <thead><tr><th scope="col">Term</th><th scope="col" className="cd-num">Log-odds</th><th scope="col">Unit</th><th scope="col" className="cd-num">Training sessions</th></tr></thead>
              <tbody>
                {terms.map((t) => (
                  <tr key={t.term}>
                    <th scope="row">{t.term}</th>
                    <td className="cd-num">{formatNumber(t.coefficient, 3, { signed: true })}</td>
                    <td className="cd-meta">{t.inputUnit}</td>
                    <td className="cd-num">{t.trainingSessions === null ? <Unavailable reason="not a regime term" /> : formatNumber(t.trainingSessions)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      ) : null}
    </Section>
  );
}
