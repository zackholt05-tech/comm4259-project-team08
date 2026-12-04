/**
 * Methods detail: the reference tables behind one disclosure each (4 p.m.
 * timing, source series and their cutoffs, the P&L formula, the team's
 * decision table, the build checks), then the limits, always visible,
 * including the data vintage and the holdout boundary, and the documents.
 */
import type { ReactNode } from "react";

import { launchClick } from "../components/shell/masthead.tsx";
import { Section } from "../components/ui.tsx";
import { SCENARIOS, type DeskData, type ScenarioCosts } from "../data/types.ts";
import { formatDate, formatDateRange, formatNumber, formatUtc } from "../lib/format.ts";
import { docLink, DOCS } from "../lib/links.ts";
import { hrefFor } from "../lib/route.ts";

/** Plain names of the cost inputs, used to say which inputs differ between cost cases. */
const INPUT_NAME: Partial<Record<keyof ScenarioCosts, string>> = {
  dailyVolumeUsd: "daily volume", halfSpreadBps: "half-spread", defensiveSpreadMultiplier: "defensive spread multiplier",
  flowRetainedCalm: "flow kept when defensive (calm)", flowRetainedTurbulent: "flow kept when defensive (turbulent)",
  inventoryUsd: "inventory", defensiveInventoryFraction: "inventory kept when defensive",
  calmAdverseMovePct: "calm adverse move", turbulentAdverseMovePct: "turbulent adverse move",
};

function Disclosure({ summary, testId, children }: { summary: ReactNode; testId: string; children: ReactNode }) {
  return (
    <details className="cd-disclosure" data-testid={testId}>
      <summary>{summary}</summary>
      <div className="cd-disclosure__body">{children}</div>
    </details>
  );
}

function Timing({ data }: { data: DeskData }) {
  return (
    <div className="cd-table-wrap">
      <table className="cd-table cd-table--compact" data-testid="timing-table">
        <caption>Delays are the team&rsquo;s classroom assumptions, not verified historical release times.</caption>
        <thead><tr><th scope="col">Series</th><th scope="col" className="cd-num">Delay, sessions</th><th scope="col" className="cd-num">Gaps forward-filled</th><th scope="col" className="cd-num">Still missing after fill and delay</th></tr></thead>
        <tbody>
          {data.missing.map((m) => (
            <tr key={m.variable}>
              <th scope="row">{m.variable}</th>
              <td className="cd-num">{m.lagSessions === 0 ? "0 (current close)" : formatNumber(m.lagSessions)}</td>
              <td className="cd-num">{formatNumber(m.forwardFilled)}</td>
              <td className="cd-num">{formatNumber(m.missingAfterFillAndLag)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Sources({ data }: { data: DeskData }) {
  const { raw } = data.source;
  return (
    <div className="cd-table-wrap">
      <table className="cd-table cd-table--compact" data-testid="source-table">
        <caption>From the committed raw-data manifest, checked against its SHA-256 at build time. Requested {formatDate(raw.requestedStart)} to {formatDate(raw.requestedEnd)}; retrieved {formatUtc(raw.retrievedAt)}. Each series&rsquo; last date is its source cutoff.</caption>
        <thead><tr><th scope="col">Series</th><th scope="col">Source</th><th scope="col">Identifier</th><th scope="col">First date</th><th scope="col">Last date</th><th scope="col" className="cd-num">Rows</th></tr></thead>
        <tbody>
          {raw.series.map((s) => (
            <tr key={s.name}>
              <th scope="row">{s.name}</th><td>{s.source}</td><td className="cd-code">{s.identifier}</td>
              <td className="cd-nowrap">{formatDate(s.firstDate)}</td><td className="cd-nowrap">{formatDate(s.lastDate)}</td><td className="cd-num">{formatNumber(s.rows)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PnlAssumptions({ data }: { data: DeskData }) {
  const keys = Object.keys(INPUT_NAME) as (keyof ScenarioCosts)[];
  const varying = keys.filter((key) => new Set(SCENARIOS.map((s) => data.scenarios[s][key])).size > 1).map((key) => INPUT_NAME[key] as string);
  const changes = varying.length ? `${varying.join(", ").replace(/^./, (c) => c.toUpperCase())}, and each policy’s training-fit cutoff` : "Each policy’s training-fit cutoff only";
  return (
    <dl className="cd-dl cd-methods__dl cd-methods__pnl">
      <div><dt>Normal quote</dt><dd>Daily volume × half-spread − inventory × adverse move</dd></div>
      <div><dt>Defensive quote</dt><dd>Flow kept × daily volume × spread multiplier × half-spread − inventory kept × inventory × adverse move</dd></div>
      <div><dt>Adverse move, flow kept</dt><dd>The calm or the turbulent value, by what the next {data.target.horizonSessions} sessions turned out to be</dd></div>
      <div><dt>What a cost case changes</dt><dd>{changes}</dd></div>
      <div><dt>Values</dt><dd>Cost case inputs on P&amp;L; sources in docs/assumptions_and_deviations.md</dd></div>
    </dl>
  );
}

function Decisions({ data }: { data: DeskData }) {
  return (
    <div className="cd-table-wrap">
      <table className="cd-table cd-table--compact cd-decision-table">
        <caption>The team&rsquo;s decision table, as exported.</caption>
        <thead><tr><th scope="col">Step</th><th scope="col">Issue</th><th scope="col">Decision</th><th scope="col">Rejected</th><th scope="col">Reason</th></tr></thead>
        <tbody>
          {data.decisions.map((d) => (
            <tr key={d.stepId}><th scope="row">{d.stepId}</th><td>{d.issue}</td><td>{d.decision}</td><td>{d.rejected}</td><td>{d.reason}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Checks({ data }: { data: DeskData }) {
  return (
    <>
      <ul className="cd-plain-list" data-testid="build-checks">
        {data.source.checks.map((line) => <li key={line}>{line}</li>)}
      </ul>
      <div className="cd-table-wrap">
        <table className="cd-table cd-table--compact">
          <caption>Staged export files and their SHA-256.</caption>
          <thead><tr><th scope="col">File</th><th scope="col">SHA-256</th></tr></thead>
          <tbody>{data.source.inputs.map((f) => <tr key={f.file}><th scope="row">{f.file}</th><td className="cd-code">{f.sha256}</td></tr>)}</tbody>
        </table>
      </div>
    </>
  );
}

function Limits({ data }: { data: DeskData }) {
  const { validation, test } = data.splits;
  const launch = hrefFor("launch");
  return (
    <Section title="Limits" unit="What this snapshot cannot show" testId="methods-limits">
      <ul className="cd-plain-list cd-limits">
        <li><b>Historical snapshot.</b> Market data stop on {formatDate(data.snapshot.dataEnd)}. Nothing here updates, and no quote is placed from this app.</li>
        <li><b>Shadow signal only.</b> Logistic runs beside the VIX rule. No trades were simulated or placed on its signal; the P&amp;L figures apply assumed payoffs to each session&rsquo;s outcome.</li>
        <li><b>Modeled, not observed.</b> Spread, flow, inventory and adverse-move inputs are team assumptions from published studies and training data, not a desk&rsquo;s books.</li>
        <li data-testid="limit-vintage"><b>Data vintage.</b> Publication delays are classroom assumptions. FRED series are the histories as retrieved on {formatDate(data.source.raw.retrievedAt.slice(0, 10))}, shifted by an assumed delay; they are not the values published on each date, so later revisions are already in them.</li>
        <li data-testid="limit-holdout">
          <b>Validation only.</b> Every performance figure on these pages is from {formatDate(validation.start)} to {formatDate(validation.end)}. The holdout test ({formatDateRange(test.start, test.end)}) was scored once; its result is reported on the{" "}
          <a href={launch} onClick={(event) => launchClick(event, launch)}>launch page</a> only.
        </li>
      </ul>
    </Section>
  );
}

export function MethodsDetail({ data }: { data: DeskData }) {
  const { raw } = data.source;
  return (
    <>
      <Section title="Reference" unit="Timing, sources, P&L formula, decisions and build checks" testId="methods-reference">
        <div className="cd-methods__stack">
          <Disclosure testId="methods-timing" summary={`What the desk knows at 4 p.m. ET: delays and gaps for ${data.missing.length} series`}><Timing data={data} /></Disclosure>
          <Disclosure testId="methods-sources" summary={`Source series: ${raw.series.length}, retrieved ${formatDate(raw.retrievedAt.slice(0, 10))}`}><Sources data={data} /></Disclosure>
          <Disclosure testId="methods-pnl" summary="P&L assumptions: how each session’s modeled P&L is computed"><PnlAssumptions data={data} /></Disclosure>
          <Disclosure testId="methods-decisions" summary={`${data.decisions.length} data-handling decisions, with the options the team rejected`}><Decisions data={data} /></Disclosure>
          <Disclosure testId="methods-checks" summary={`${data.source.checks.length} checks run at build time; ${data.source.inputs.length} staged files`}><Checks data={data} /></Disclosure>
        </div>
      </Section>
      <div className="cd-columns">
        <Limits data={data} />
        <Section title="Documents" unit="Private repository; links open for people with access" testId="methods-links">
          <ul className="cd-plain-list" data-testid="doc-links">
            {Object.values(DOCS).map((doc) => (
              <li key={doc.path + ("anchor" in doc ? doc.anchor : "")}>
                <a href={docLink(doc.path, "anchor" in doc ? doc.anchor : undefined)} target="_blank" rel="noreferrer">{doc.label}</a>
                <span className="cd-meta"> · {doc.path}</span>
              </li>
            ))}
          </ul>
        </Section>
      </div>
    </>
  );
}
