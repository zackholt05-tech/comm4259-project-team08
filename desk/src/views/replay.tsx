/**
 * Replay: pick a real validation session and line up the VIX rule with a
 * comparison policy (logistic, the shadow signal, by default; vs= picks a
 * candidate that was not adopted), each against its own frozen cutoff, with
 * the outcome that followed. Outcomes sit apart from the 4 p.m. view
 * everywhere (chart, panel, table). Chart, date and table share one
 * selection held in the URL; the posture matrix (cell=) or the quick filter
 * (filter=) narrows the chart's steps and the table, and the step buttons
 * move between disagreements across years.
 */
import { useCallback, useId, useMemo } from "react";

import { ReplayChart } from "../components/charts/replay-chart.tsx";
import { PageHead } from "../components/page-head.tsx";
import { Note, Section, Segment } from "../components/ui.tsx";
import { POLICY_LABEL, POLICY_NOUN, posture, SCENARIO_LABEL, validationYears } from "../data/derive.ts";
import { cellOf, COMPARABLE, parseCell, parseComparable, postureMatrix, replayRows, type ReplayRow } from "../data/replay.ts";
import type { DeskData } from "../data/types.ts";
import { formatDate, formatDateRange, formatNumber, sessions } from "../lib/format.ts";
import { hrefFor, navigate, setParams, type Route } from "../lib/route.ts";
import { useStepKeys } from "../lib/shortcuts.ts";
import { stepWithin } from "../lib/steps.ts";
import { EXAMPLE_CASE, EXAMPLES, exampleSummary } from "./replay-examples.ts";
import { cellName, PostureMatrix } from "./replay-matrix.tsx";
import { SessionPanel, SessionTable } from "./replay-parts.tsx";

type Filter = "all" | "agree" | "disagree";
const FILTERS: Record<Filter, (r: ReplayRow) => boolean> = { all: () => true, agree: (r) => r.agree, disagree: (r) => !r.agree };
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function nearest(rows: ReplayRow[], date: string): number {
  let best = 0;
  rows.forEach((r, i) => { if (Math.abs(Date.parse(r.date) - Date.parse(date)) < Math.abs(Date.parse((rows[best] as ReplayRow).date) - Date.parse(date))) best = i; });
  return best;
}

export function ReplayView({ data, route }: { data: DeskData; route: Route }) {
  const scenario = route.scenario;
  const vs = parseComparable(route.params.get("vs"));
  const name = POLICY_LABEL[vs];
  const rows = useMemo(() => replayRows(data, scenario, vs), [data, scenario, vs]);
  const years = useMemo(() => validationYears(data), [data]);
  const cell = parseCell(route.params.get("cell"));
  const filterParam = route.params.get("filter");
  const filter: Filter = !cell && (filterParam === "agree" || filterParam === "disagree") ? filterParam : "all";
  const shows = useCallback((r: ReplayRow) => (cell ? cellOf(r) === cell : FILTERS[filter](r)), [cell, filter]);
  const compareId = useId();
  const jumpId = useId();

  const requested = route.params.get("date");
  const exact = requested ? rows.findIndex((r) => r.date === requested) : -1;
  const fallback = rows.findIndex((r) => r.date === EXAMPLES[0]);
  const selected = exact >= 0 ? exact : requested && ISO_DATE.test(requested) ? nearest(rows, requested) : fallback >= 0 ? fallback : rows.length - 1;
  const row = rows[selected] as ReplayRow;
  const yearParam = route.params.get("years");
  const scope = yearParam === "all" ? "all" : yearParam && years.includes(yearParam) ? yearParam : row.date.slice(0, 4);

  const domain = useMemo(() => (scope === "all" ? rows : rows.filter((r) => r.date.startsWith(scope))), [rows, scope]);
  const visible = useMemo(() => domain.filter(shows), [domain, shows]);
  const matrix = useMemo(() => postureMatrix(domain), [domain]);
  const steps = useMemo(() => visible.map((r) => r.index), [visible]);
  const hidden = !visible.some((r) => r.index === selected);
  const counts = { all: domain.length, agree: domain.filter(FILTERS.agree).length, disagree: domain.filter(FILTERS.disagree).length };
  const scopeLabel = scope === "all" ? formatDateRange(data.splits.validation.start, data.splits.validation.end) : scope;
  // Disagreements the filter shows, before and after the selected session, in any year.
  const previous = rows.findLast((r) => r.index < selected && !r.agree && shows(r));
  const next = rows.find((r) => r.index > selected && !r.agree && shows(r));

  const select = (index: number) => {
    const target = rows[index];
    if (target) setParams(route, { date: target.date, years: scope === "all" ? "all" : target.date.slice(0, 4) });
  };
  const changeScope = (nextScope: string) => {
    const inScope = nextScope === "all" || row.date.startsWith(nextScope);
    const candidates = nextScope === "all" ? rows : rows.filter((r) => r.date.startsWith(nextScope));
    const target = inScope ? row : candidates.find(shows) ?? candidates[0];
    setParams(route, { years: nextScope, date: target?.date });
  };
  // [ and ] step through the sessions the filter shows, like the arrow keys on the chart.
  useStepKeys((direction) => {
    const step = stepWithin(steps, selected, direction < 0 ? "ArrowLeft" : "ArrowRight");
    if (step !== undefined && step !== selected) select(step);
  });
  const nearestShown = () => {
    const pick = visible.reduce<ReplayRow | undefined>((best, r) => (!best || Math.abs(r.index - selected) < Math.abs(best.index - selected) ? r : best), undefined);
    if (pick) select(pick.index);
  };
  const filterText = cell ? `${cellName(cell, vs)} sessions` : filter === "all" ? "All sessions" : filter === "agree" ? "Agreement sessions" : "Disagreement sessions";

  return (
    <article className="cd-view cd-replay" data-testid="view-replay">
      <PageHead
        kicker={<><b>Validation replay</b> · {formatDateRange(data.splits.validation.start, data.splits.validation.end)} · {SCENARIO_LABEL[scenario]} cost case</>}
        title={<>{formatDate(row.date)}: {row.agree ? `both ${posture(row.vixDefensive)}` : `VIX rule ${posture(row.vixDefensive)}, ${POLICY_NOUN[vs]} ${posture(row.defensive)}`}</>}
        titleTestId="replay-headline"
        lede="Scores and cutoffs as they stood at each 4 p.m. close. Outcomes are the following 20 sessions, which the desk could not see at the time."
        caseFor={{ route, data }}
      />
      {requested && exact < 0 ? (
        <Note lead="Not a validation session." role="status">{ISO_DATE.test(requested) ? `No validation session on ${requested}; showing the nearest, ${formatDate(row.date)}.` : `“${requested}” is not a date; showing ${formatDate(row.date)}.`}</Note>
      ) : null}
      <nav className="cd-replay__examples" aria-label="Replay examples">
        <span className="cd-label">Examples, {SCENARIO_LABEL[EXAMPLE_CASE].toLowerCase()} case, against logistic; not evidence of average performance</span>
        {EXAMPLES.map((date) => {
          const href = hrefFor("replay", { case: EXAMPLE_CASE, date, years: date.slice(0, 4) });
          const summary = exampleSummary(data, date);
          return (
            <a key={date} href={href} aria-current={row.date === date && scenario === EXAMPLE_CASE && vs === "logistic" ? "true" : undefined} onClick={(event) => { event.preventDefault(); navigate(href, { replace: true }); }}>
              {formatDate(date)}<small>{summary ?? "Not a validation session in this export"}</small>
            </a>
          );
        })}
      </nav>
      <div className="cd-chart__controls cd-replay__controls">
        <Segment<string> label="Years" testId="year-control" value={scope} onChange={changeScope} options={[...years.map((y) => ({ value: y, label: y })), { value: "all", label: "All" }]} />
        <div className="cd-replay__compare">
          <label className="cd-field__label" htmlFor={compareId}>Compare the VIX rule with</label>
          <select
            id={compareId} className="cd-select" value={vs} data-testid="vs-control"
            onChange={(event) => setParams(route, { vs: event.currentTarget.value === "logistic" ? undefined : event.currentTarget.value })}
          >
            {COMPARABLE.map((p) => <option key={p} value={p}>{POLICY_LABEL[p]}{p === "logistic" ? " (shadow signal)" : " (not adopted)"}</option>)}
          </select>
        </div>
      </div>
      {vs === "logistic" ? null : (
        <p className="cd-meta cd-replay__vs-note" data-testid="vs-note">{name} was not adopted. It is shown at its frozen, training-fit cutoff for comparison only; the Desk never uses it.</p>
      )}
      <div className="cd-replay__filters">
        <PostureMatrix matrix={matrix} vs={vs} cell={cell} scope={scopeLabel} onCell={(key) => setParams(route, { cell: key === cell ? undefined : key, filter: undefined })} />
        <div className="cd-replay__nav">
          <Segment<string>
            label="Show" testId="filter-control" value={cell ? "cell" : filter} onChange={(next) => setParams(route, { filter: next === "all" ? undefined : next, cell: undefined })}
            options={[{ value: "all", label: `All ${formatNumber(counts.all)}` }, { value: "agree", label: `Agree ${formatNumber(counts.agree)}` }, { value: "disagree", label: `Disagree ${formatNumber(counts.disagree)}` }]}
          />
          <div className="cd-replay__step" role="group" aria-label="Step between disagreements">
            <button type="button" className="cd-btn cd-btn--sm" disabled={!previous} onClick={() => previous && select(previous.index)} title={previous ? formatDate(previous.date) : "No earlier disagreement the filter shows"} data-testid="prev-disagreement">
              <span aria-hidden="true">←</span> Previous disagreement
            </button>
            <button type="button" className="cd-btn cd-btn--sm" disabled={!next} onClick={() => next && select(next.index)} title={next ? formatDate(next.date) : "No later disagreement the filter shows"} data-testid="next-disagreement">
              Next disagreement <span aria-hidden="true">→</span>
            </button>
          </div>
          <form
            className="cd-replay__jump" data-testid="jump-form"
            onSubmit={(event) => {
              event.preventDefault();
              const value = new FormData(event.currentTarget).get("date");
              if (typeof value === "string" && ISO_DATE.test(value)) setParams(route, { date: value, years: scope === "all" ? "all" : value.slice(0, 4) });
            }}
          >
            <label className="cd-field__label" htmlFor={jumpId}>Jump to a session</label>
            <input key={row.date} id={jumpId} name="date" type="date" className="cd-input" defaultValue={row.date} min={data.splits.validation.start} max={data.splits.validation.end} required data-testid="jump-date" />
            <button type="submit" className="cd-btn cd-btn--sm">Go</button>
          </form>
        </div>
      </div>
      <ReplayChart
        rows={domain} selected={selected} steps={steps} onSelect={select}
        vixCutoff={data.thresholds[scenario].vix_rule as number} cmpLabel={name} cmpCutoff={data.thresholds[scenario][vs] as number}
        identity={`replay-${scenario}-${scope}-${vs}`}
      />
      <p className="sr-only" aria-live="polite" data-testid="replay-announcer">
        Selected {formatDate(row.date)}: VIX rule {posture(row.vixDefensive)}, {POLICY_NOUN[vs]} {posture(row.defensive)}; afterward {row.label ? "high volatility" : "calm"}.
      </p>
      <SessionPanel row={row} data={data} scenario={scenario} vs={vs} />
      <Section title="Sessions" unit={`${scopeLabel} · ${filterText.toLowerCase()} · ${sessions(visible.length)} shown`} testId="replay-sessions">
        {hidden ? (
          <Note lead="The selected session is hidden." role="status">
            The current filter leaves {formatDate(row.date)} out of the table.{" "}
            <button type="button" className="cd-btn cd-btn--link" onClick={() => setParams(route, { filter: undefined, cell: undefined })}>Show all sessions</button>
            {visible.length ? <> or <button type="button" className="cd-btn cd-btn--link" onClick={nearestShown}>select the nearest one shown</button></> : null}.
          </Note>
        ) : null}
        <SessionTable rows={visible} selected={selected} onSelect={select} vs={vs} caption={`${filterText}, ${scopeLabel}. P&L is modeled USD for the session.`} />
      </Section>
    </article>
  );
}
