/**
 * Desk: the 4 p.m. call for one signal session in the snapshot (the newest,
 * unless date= picks another of the sessions since the last complete
 * label): what the governing VIX rule recommends, whether the logistic
 * shadow signal agrees, and each score beside its own cutoff and unit. The
 * chart, the session table and the [ and ] keys all select the session.
 * Beside it, the validation evidence: figures only, with links onward.
 */
import { BriefChart } from "../components/charts/brief-chart.tsx";
import { PostureGauge } from "../components/charts/gauge.tsx";
import { DataTable, type Column } from "../components/data-table.tsx";
import { PageHead } from "../components/page-head.tsx";
import { areaClick } from "../components/shell/masthead.tsx";
import { Note, Posture, Section, SetFigure, Usd } from "../components/ui.tsx";
import { briefAt, intervalFor, POLICY_LABEL, posture, resultFor, SCENARIO_LABEL, type Brief, type Signal } from "../data/derive.ts";
import type { DeskData, Flag, Scenario } from "../data/types.ts";
import { formatDate, formatDateRange, formatNumber, formatPercent, formatPoints, formatUtc, formatVix, sessions } from "../lib/format.ts";
import { hrefFor, setParams, type Route } from "../lib/route.ts";
import { useStepKeys } from "../lib/shortcuts.ts";

function headline(vix: Signal, logistic: Signal): string {
  const action = vix.defensive ? "Quote defensively" : "Quote normally";
  return vix.defensive === logistic.defensive ? `${action}. Logistic agrees.` : `${action}. Logistic disagrees.`;
}

function PostureTable({ brief, scenario }: { brief: Brief; scenario: Scenario }) {
  const rows = [
    { signal: brief.vix, role: "Governs quotes", score: formatVix(brief.vix.score), cutoff: formatVix(brief.vix.threshold), unit: "VIX index points, prior-session close", margin: `${formatVix(brief.vix.margin, { signed: true })} pts`, max: brief.vix.threshold * 2 },
    { signal: brief.logistic, role: "Shadow signal, no execution", score: formatPercent(brief.logistic.score, 2), cutoff: formatPercent(brief.logistic.threshold, 2), unit: "Probability of a high-volatility next 20 sessions", margin: formatPoints(brief.logistic.margin, 2), max: 1 },
  ];
  return (
    <div className="cd-table-wrap cd-brief__postures">
      <table className="cd-table cd-posture-table" data-testid="posture-table">
        <caption>Recommendations for the {formatDate(brief.date)} close, {SCENARIO_LABEL[scenario].toLowerCase()} cost case. Defensive means wider spreads and less inventory.</caption>
        <thead>
          <tr>
            <th scope="col">Policy</th>
            <th scope="col">Posture</th>
            <th scope="col" className="cd-num">Score</th>
            <th scope="col" className="cd-num">Cutoff</th>
            <th scope="col" className="cd-num cd-hide-xs">Score − cutoff</th>
            <th scope="col" className="cd-hide-narrow">Score against cutoff, own scale</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.signal.policy} data-testid={`posture-${row.signal.policy}`}>
              <th scope="row">
                {POLICY_LABEL[row.signal.policy]}
                <span className="cd-posture-table__role">{row.role}</span>
                <span className="cd-posture-table__unit">{row.unit}</span>
              </th>
              <td className="cd-posture-table__posture"><Posture flag={row.signal.defensive} /></td>
              <td className="cd-num cd-posture-table__score"><SetFigure value={row.score} /></td>
              <td className="cd-num">{row.cutoff}</td>
              <td className="cd-num cd-hide-xs">{row.margin}</td>
              <td className="cd-hide-narrow">
                <PostureGauge score={row.signal.score} cutoff={row.signal.threshold} max={row.max} label={`${POLICY_LABEL[row.signal.policy]} score ${row.score} against cutoff ${row.cutoff}; hatched side is defensive`} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="cd-agreement">
        <span className="cd-label">Agreement</span>
        <b data-testid="agreement">{brief.agree ? `Agree: both ${posture(brief.vix.defensive)}` : `Disagree: VIX rule ${posture(brief.vix.defensive)}, logistic ${posture(brief.logistic.defensive)}`}</b>
      </p>
    </div>
  );
}

type SignalRow = { index: number; date: string; vix: number; vixFlag: Flag; logistic: number; logisticFlag: Flag };
const SIGNAL_COLUMNS: Column<SignalRow>[] = [
  { key: "date", header: "Session", value: (r) => r.date, cell: (r) => formatDate(r.date, { withWeekday: true }), firstDir: "asc" },
  { key: "vix", header: "VIX input", value: (r) => r.vix, cell: (r) => formatVix(r.vix), numeric: true },
  { key: "vixPosture", header: "VIX rule", value: (r) => r.vixFlag, cell: (r) => <Posture flag={r.vixFlag} /> },
  { key: "logistic", header: "Logistic", value: (r) => r.logistic, cell: (r) => formatPercent(r.logistic, 2), numeric: true },
  { key: "logisticPosture", header: "Logistic", value: (r) => r.logisticFlag, cell: (r) => <Posture flag={r.logisticFlag} /> },
  { key: "calls", header: "Calls", value: (r) => (r.vixFlag === r.logisticFlag ? 0 : 1), cell: (r) => (r.vixFlag === r.logisticFlag ? "Agree" : <b>Disagree</b>) },
];
const signalKey = (r: SignalRow) => r.index;
const signalAttrs = (r: SignalRow) => ({ "data-date": r.date });

function Evidence({ data, scenario }: { data: DeskData; scenario: Scenario }) {
  const logistic = resultFor(data, scenario, "logistic");
  const vix = resultFor(data, scenario, "vix_rule");
  const gap = intervalFor(data, scenario, "vix_rule", 20);
  const { validation } = data.splits;
  const pnl = hrefFor("pnl", { case: scenario });
  const models = hrefFor("models", { case: scenario });
  return (
    <Section title={`Validation evidence, ${validation.start.slice(0, 4)}–${validation.end.slice(0, 4)}`} unit={`${formatDateRange(validation.start, validation.end)} · ${sessions(validation.rows)}`} testId="evidence">
      <table className="cd-table cd-table--compact" data-testid="evidence-table">
        <caption>Frozen policies, {SCENARIO_LABEL[scenario].toLowerCase()} cost case. Modeled USD per trading day.</caption>
        <thead>
          <tr><th scope="col">Measure</th><th scope="col" className="cd-num">Logistic</th><th scope="col" className="cd-num">VIX rule</th></tr>
        </thead>
        <tbody>
          <tr><th scope="row">Modeled P&amp;L per day</th><td className="cd-num"><Usd value={logistic.expectedDailyProfit} /></td><td className="cd-num"><Usd value={vix.expectedDailyProfit} /></td></tr>
          <tr><th scope="row">Missed warnings</th><td className="cd-num">{formatNumber(logistic.fn)}</td><td className="cd-num">{formatNumber(vix.fn)}</td></tr>
          <tr><th scope="row">False alarms</th><td className="cd-num">{formatNumber(logistic.fp)}</td><td className="cd-num">{formatNumber(vix.fp)}</td></tr>
          <tr><th scope="row">Defensive sessions</th><td className="cd-num">{formatNumber(logistic.fp + logistic.tp)}</td><td className="cd-num">{formatNumber(vix.fp + vix.tp)}</td></tr>
        </tbody>
      </table>
      {gap ? (
        <div className="cd-evidence__gap" data-testid="evidence-gap">
          <span className="cd-label">Paired gap, logistic − VIX rule, modeled USD per day</span>
          <b><Usd value={gap.point} signed plain /></b>
          <span>{gap.confidence * 100}% interval <Usd value={gap.lower} signed plain /> to <Usd value={gap.upper} signed plain /></span>
          <span className="cd-meta">{gap.blockLength}-session blocks, {formatNumber(gap.replicates)} resamples</span>
        </div>
      ) : null}
      <p className="cd-meta" data-testid="evidence-limits">
        Modeled P&amp;L applies the team&rsquo;s assumed costs, not observed desk P&amp;L. Models fit on {formatDateRange(data.model.fitStart, data.model.fitEnd)}; cutoffs fit on training data only. Logistic is a shadow signal: no trades are simulated or placed on it. Rate, credit and oil inputs use current FRED histories with assumed publication delays, not point-in-time vintages.
      </p>
      <p className="cd-evidence__links">
        <a className="cd-btn cd-btn--sm" href={pnl} onClick={(event) => areaClick(event, pnl)}>Open P&amp;L</a>
        <a className="cd-btn cd-btn--sm" href={models} onClick={(event) => areaClick(event, models)}>Every tested model</a>
      </p>
    </Section>
  );
}

export function DeskView({ data, route }: { data: DeskData; route: Route }) {
  const scenario = route.scenario;
  const { latest } = data;
  const last = latest.dates.length - 1;
  const requested = route.params.get("date");
  const found = requested ? latest.dates.indexOf(requested) : -1;
  const brief = briefAt(data, scenario, found >= 0 ? found : last);
  const newest = latest.dates[last] as string;
  const select = (index: number) => {
    const date = latest.dates[index];
    if (date) setParams(route, { date: index === last ? undefined : date });
  };
  useStepKeys((direction) => select(Math.max(0, Math.min(last, brief.index + direction))));
  const signalRows: SignalRow[] = latest.dates.map((date, index) => ({
    index, date, vix: latest.vix[index] as number, logistic: latest.logistic[index] as number,
    vixFlag: latest.defensive[scenario].vix_rule[index] as Flag, logisticFlag: latest.defensive[scenario].logistic[index] as Flag,
  }));
  return (
    <article className="cd-view cd-brief" data-testid="view-desk">
      <PageHead
        className="cd-brief__head"
        kicker={<><b>Historical snapshot</b> · Signal for the {formatDate(brief.date, { withWeekday: true })} close, 4 p.m. ET · {SCENARIO_LABEL[scenario]} cost case</>}
        title={headline(brief.vix, brief.logistic)}
        titleTestId="brief-headline"
        lede={<>The VIX rule governs quotes; logistic is a shadow signal under evaluation. Market data through {formatDate(data.snapshot.dataEnd)}; results exported {formatUtc(data.source.exportGeneratedAt)}.</>}
        caseFor={{ route, data }}
      />
      {requested && found < 0 ? (
        <Note lead="Not a signal session." role="status">No signal session on {requested} in this snapshot; showing the newest, {formatDate(newest)}.</Note>
      ) : null}
      {brief.stale ? (
        <Note lead="Signal older than the market data." role="status">
          The newest signal session is {formatDate(newest)}, but market data run through {formatDate(data.snapshot.dataEnd)}. Each posture holds as of its own session&rsquo;s close.
        </Note>
      ) : null}
      {!brief.newest ? (
        <Note lead="Not the newest session." role="status">
          This is the {formatDate(brief.date)} close; the newest signal session in this snapshot is {formatDate(newest)}.{" "}
          <button type="button" className="cd-btn cd-btn--link" onClick={() => select(last)} data-testid="show-newest">Show the newest</button>
        </Note>
      ) : null}
      <PostureTable brief={brief} scenario={scenario} />
      <div className="cd-split cd-brief__body">
        <Section title="Signals since the last complete label" unit={`${formatDateRange(latest.dates[0] as string, newest)} · ${sessions(latest.dates.length)}`} testId="brief-signals">
          <BriefChart
            dates={latest.dates} vix={latest.vix} logistic={latest.logistic}
            vixCutoff={data.thresholds[scenario].vix_rule as number} logisticCutoff={data.thresholds[scenario].logistic as number}
            selected={brief.index} onSelect={select} identity={`brief-${scenario}`}
          />
          <p className="cd-meta">
            Select a session to see its call. The last session with a complete 20-session outcome is {formatDate(data.snapshot.labeledEnd)}; outcomes for these {sessions(latest.dates.length)} are not yet known in this snapshot, so none are shown.
          </p>
          <details className="cd-disclosure">
            <summary>The {sessions(latest.dates.length)} as a table</summary>
            <div className="cd-disclosure__body">
              <DataTable
                rows={signalRows} columns={SIGNAL_COLUMNS} rowKey={signalKey} rowAttrs={signalAttrs} selected={brief.index} onSelect={(row) => select(row.index)}
                caption={`Signal sessions, ${SCENARIO_LABEL[scenario].toLowerCase()} cost case. Select a row to see its call.`}
                tableClass="cd-table--compact" testId="signal-table"
              />
            </div>
          </details>
        </Section>
        <Evidence data={data} scenario={scenario} />
      </div>
    </article>
  );
}
