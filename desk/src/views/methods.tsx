/**
 * Methods: how the snapshot was made, compact. The split timeline and its
 * table (the holdout as dates only), what the logistic model leans on
 * (methods-drivers.tsx), the target and model settings and the provenance
 * up front; the reference tables behind disclosures and the limits, always
 * visible (methods-detail.tsx).
 */
import { useState, type MouseEvent } from "react";

import { PeriodSwatch, SplitTimeline, type Period } from "../components/charts/split-timeline.tsx";
import { PageHead } from "../components/page-head.tsx";
import { areaClick, launchClick } from "../components/shell/masthead.tsx";
import { Section } from "../components/ui.tsx";
import { POLICY_LABEL } from "../data/derive.ts";
import type { DeskData } from "../data/types.ts";
import { formatDate, formatDateRange, formatNumber, formatPercent, formatUtc, sessions } from "../lib/format.ts";
import { hrefFor } from "../lib/route.ts";
import { MethodsDetail } from "./methods-detail.tsx";
import { Drivers } from "./methods-drivers.tsx";

const short = (hash: string) => `${hash.slice(0, 12)}…`;

/** A date range that breaks only after its dash on narrow screens. */
function DateRange({ start, end }: { start: string; end: string }) {
  const [from, to] = formatDateRange(start, end).split(" – ");
  return to === undefined ? <span className="cd-nowrap">{from}</span> : <><span className="cd-nowrap">{from} –</span> <span className="cd-nowrap">{to}</span></>;
}

type SplitRow = Period & { sessions: string | null; use: string; open?: { label: string; href: string; click: (event: MouseEvent<HTMLAnchorElement>, href: string) => void } };

function Splits({ data }: { data: DeskData }) {
  const [active, setActive] = useState<string | null>(null);
  const { train, validation, test } = data.splits;
  const { latest } = data;
  const horizon = data.target.horizonSessions;
  const rows: SplitRow[] = [
    { key: "train", name: "Training", start: train.start, end: train.end, tone: "grey", sessions: formatNumber(train.rows), use: "Fitting models, preprocessing, regimes and every cutoff" },
    { key: "validation", name: "Validation", start: validation.start, end: validation.end, tone: "ink", sessions: formatNumber(validation.rows), use: "Every performance figure on these pages", open: { label: "Replay", href: hrefFor("replay", { years: "all" }), click: areaClick } },
    { key: "test", name: "Holdout test", start: test.start, end: test.end, tone: "hatch", sessions: null, use: "Scored once; its result is on the launch page only", open: { label: "Launch page", href: hrefFor("launch"), click: launchClick } },
    { key: "signal", name: "Signal sessions", start: latest.dates[0] as string, end: latest.dates[latest.dates.length - 1] as string, tone: "ink", sessions: formatNumber(latest.dates.length), use: `Postures only; their ${horizon}-session outcomes are not yet known`, open: { label: "Desk", href: hrefFor("desk"), click: areaClick } },
  ];
  return (
    <Section title="Time splits" unit="By date, never shuffled" testId="methods-splits">
      <SplitTimeline periods={rows} active={active} onActive={setActive} />
      <div className="cd-table-wrap">
        <table className="cd-table cd-table--compact cd-split-table" data-testid="split-table" onPointerLeave={() => setActive(null)}>
          <thead><tr><th scope="col">Period</th><th scope="col">Dates</th><th scope="col" className="cd-num">Sessions</th><th scope="col" className="cd-hide-narrow">Used for</th><th scope="col"><span className="sr-only">Open</span></th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} data-testid={`split-${r.key}`} data-active={active === r.key ? "true" : undefined} onPointerEnter={() => setActive(r.key)}>
                <th scope="row"><span className="cd-split-table__name"><PeriodSwatch tone={r.tone} />{r.name}</span><span className="cd-split-table__use">{r.use}</span></th>
                <td><DateRange start={r.start} end={r.end} /></td>
                <td className="cd-num">{r.sessions ?? <span className="cd-meta">not shown</span>}</td>
                <td className="cd-hide-narrow">{r.use}</td>
                <td>{r.open ? <a href={r.open.href} onClick={(event) => r.open?.click(event, r.open.href)}>{r.open.label}</a> : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="cd-meta">The last {horizon} origin sessions of training and validation are removed (the gaps on the axis), so no {horizon}-session label crosses into the next period.</p>
    </Section>
  );
}

function TargetAndModel({ data }: { data: DeskData }) {
  const { target, model } = data;
  const inputs = data.importance?.length ?? data.coefficients?.filter((c) => c.termType === "standardized_numeric").length ?? null;
  return (
    <Section title="Target and model" unit="Fixed before validation" testId="methods-model">
      <dl className="cd-dl cd-methods__dl">
        <div><dt>High-volatility outcome</dt><dd>Next {target.horizonSessions} sessions&rsquo; annualized realized volatility above {formatPercent(target.cutoffAnnualized, 2)}</dd></div>
        <div><dt>Where that cutoff comes from</dt><dd>75th percentile of training outcomes; {formatPercent(target.trainingPositiveRate, 1)} of training sessions are above it</dd></div>
        <div><dt>Validation sessions above it</dt><dd>{formatNumber(target.validationPositives)} of {formatNumber(data.splits.validation.rows)}</dd></div>
        <div><dt>Shadow model</dt><dd>{POLICY_LABEL[model.selected]} regression, C = {formatNumber(model.regularizationC, 2)}, {inputs === null ? "allowlisted inputs" : `${inputs} allowlisted inputs`} plus a {model.regimeK}-cluster regime indicator fit inside the pipeline</dd></div>
        <div><dt>Fit period</dt><dd>{formatDateRange(model.fitStart, model.fitEnd)}</dd></div>
        <div><dt>Tuning</dt><dd>{model.tuningMetric}</dd></div>
        <div><dt>Cutoffs</dt><dd>{model.thresholdSource}</dd></div>
        <div><dt>Selection</dt><dd>{model.selectionRule}, {model.selectionScenario} case</dd></div>
        <div><dt>Governing rule</dt><dd>{POLICY_LABEL.vix_rule}: defensive when the prior session&rsquo;s VIX close is at or above its training-fit cutoff</dd></div>
      </dl>
    </Section>
  );
}

function Provenance({ data }: { data: DeskData }) {
  const { snapshot, source } = data;
  return (
    <Section title="Snapshot and sources" unit="Market-data cutoff and export time are separate facts" testId="methods-provenance">
      <dl className="cd-dl cd-methods__dl">
        <div><dt>Market data</dt><dd>{formatDate(snapshot.dataStart)} to {formatDate(snapshot.dataEnd)}</dd></div>
        <div><dt>Last complete {data.target.horizonSessions}-session label</dt><dd>{formatDate(snapshot.labeledEnd)}</dd></div>
        <div><dt>Results exported</dt><dd>{formatUtc(source.exportGeneratedAt)}</dd></div>
        <div><dt>Raw data manifest</dt><dd><span className="cd-code">{source.rawManifest}</span></dd></div>
        <div><dt>Manifest SHA-256</dt><dd><span className="cd-code" title={source.rawManifestSha256}>{short(source.rawManifestSha256)}</span></dd></div>
        <div><dt>Config SHA-256</dt><dd><span className="cd-code" title={source.configSha256}>{short(source.configSha256)}</span></dd></div>
        <div><dt>Models run SHA-256</dt><dd><span className="cd-code" title={source.modelsRunSha256}>{short(source.modelsRunSha256)}</span></dd></div>
        <div><dt>Sources</dt><dd>{[...new Set(source.raw.series.map((s) => s.source))].join("; ")}</dd></div>
      </dl>
    </Section>
  );
}

export function MethodsView({ data }: { data: DeskData }) {
  return (
    <article className="cd-view cd-methods" data-testid="view-methods">
      <PageHead
        kicker={<><b>Methods and provenance</b> · {sessions(data.splits.validation.rows)} of validation · signals through {formatDate(data.snapshot.dataEnd)}</>}
        title="How this snapshot was made"
        lede="Every figure is read from the committed exports and checked when the app is built. Nothing is refit or rescored in the browser, and no market data is fetched."
      />
      <Splits data={data} />
      <Drivers data={data} />
      <div className="cd-columns">
        <TargetAndModel data={data} />
        <Provenance data={data} />
      </div>
      <MethodsDetail data={data} />
    </article>
  );
}
