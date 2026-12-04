/**
 * Gap explorer: logistic minus a benchmark (the VIX rule, always normal or
 * the random forest) on the same validation sessions, with the export's
 * percentile interval for each block length. The resample histogram exists
 * only for the combination the export binned; other combinations show the
 * bracket alone. The interval grid lists every combination for the case,
 * and selecting one shows it in the chart.
 */
import { GapChart } from "../components/charts/gap-chart.tsx";
import { areaClick } from "../components/shell/masthead.tsx";
import { Section, Segment, Unavailable, Usd } from "../components/ui.tsx";
import { intervalFor, POLICY_LABEL, POLICY_NOUN, SCENARIO_LABEL } from "../data/derive.ts";
import { BENCHMARKS, type Benchmark } from "../data/pnl.ts";
import type { DeskData, PnlInterval, Scenario } from "../data/types.ts";
import { formatDateRange, formatNumber, formatPercent, formatUsd } from "../lib/format.ts";
import { hrefFor } from "../lib/route.ts";

type Props = { data: DeskData; scenario: Scenario; benchmark: Benchmark; block: number; blocks: number[]; onPick: (benchmark: Benchmark, block: number) => void };

const pct = (gap: PnlInterval) => `${Math.round(gap.confidence * 100)}%`;

function Interval({ gap }: { gap: PnlInterval }) {
  return <><Usd value={gap.lower} signed plain /> to <Usd value={gap.upper} signed plain /></>;
}

function IntervalGrid({ data, scenario, benchmark, block, blocks, onPick }: Props) {
  return (
    <div className="cd-table-wrap">
      <table className="cd-table cd-table--compact cd-pnl-grid" data-testid="interval-grid">
        <caption>Every exported interval, {SCENARIO_LABEL[scenario].toLowerCase()} case. The point estimate does not depend on block length. Select an interval to chart it.</caption>
        <thead>
          <tr>
            <th scope="col">Logistic minus</th>
            <th scope="col" className="cd-num">Point estimate</th>
            {blocks.map((b) => <th key={b} scope="col">{b}-session blocks</th>)}
          </tr>
        </thead>
        <tbody>
          {BENCHMARKS.map((bm) => {
            const point = blocks.map((b) => intervalFor(data, scenario, bm, b)).find(Boolean)?.point ?? null;
            return (
              <tr key={bm} data-benchmark={bm}>
                <th scope="row">{POLICY_LABEL[bm]}</th>
                <td className="cd-num">{point === null ? <Unavailable reason="not in the export" /> : <Usd value={point} signed plain />}</td>
                {blocks.map((b) => {
                  const row = intervalFor(data, scenario, bm, b);
                  return (
                    <td key={b}>
                      {row ? (
                        <button type="button" className="cd-pnl-grid__cell" aria-pressed={bm === benchmark && b === block} onClick={() => onPick(bm, b)} data-testid={`interval-${bm}-${b}`}>
                          <span className="cd-num"><Interval gap={row} /></span>
                          <span className="cd-pnl-grid__zero">{row.includesZero ? "Includes zero" : "Excludes zero"}</span>
                        </button>
                      ) : <Unavailable reason="not in the export" />}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function GapExplorer(props: Props) {
  const { data, scenario, benchmark, block, blocks, onPick } = props;
  const gap = intervalFor(data, scenario, benchmark, block);
  const { distribution } = data;
  const histogram = gap && distribution.scenario === scenario && distribution.benchmark === benchmark && distribution.blockLength === block ? distribution : null;
  const binned = `${SCENARIO_LABEL[distribution.scenario].toLowerCase()} case, ${POLICY_LABEL[distribution.benchmark]}, ${distribution.blockLength}-session blocks`;
  const name = POLICY_LABEL[benchmark];
  const { validation } = data.splits;
  const overTime = hrefFor("models", { case: scenario, tab: "time" });
  return (
    <Section
      title={`Paired gap, logistic − ${POLICY_NOUN[benchmark]}`}
      unit={`Modeled USD per day · ${formatDateRange(validation.start, validation.end)}${gap ? ` · ${formatNumber(gap.pairedSessions)} paired sessions` : ""}`}
      testId="gap"
    >
      <div className="cd-chart__controls cd-pnl__controls">
        <Segment<Benchmark> label="Logistic minus" testId="benchmark-control" value={benchmark} onChange={(next) => onPick(next, block)} options={BENCHMARKS.map((b) => ({ value: b, label: POLICY_LABEL[b] }))} />
        <Segment<string> label="Block length" testId="block-control" value={String(block)} onChange={(next) => onPick(benchmark, Number(next))} options={blocks.map((b) => ({ value: String(b), label: `${b} sessions` }))} />
      </div>
      {gap ? (
        <div className="cd-pnl__lead">
          <div>
            <GapChart interval={gap} distribution={histogram} benchmarkLabel={name} identity={`gap-${scenario}-${benchmark}-${block}`} />
            <p className="cd-chart__caption" data-testid="gap-caption">
              {histogram
                ? `Grey bars: the ${formatNumber(histogram.replicates)} resampled gaps in ${formatUsd(histogram.binWidth)} bins. Bracket: ${pct(gap)} percentile interval. Square: the gap on the actual validation sessions.`
                : `Bracket: ${pct(gap)} percentile interval. Square: the gap on the actual validation sessions. The export bins the resamples for one combination only (${binned}).`}
            </p>
          </div>
          <div>
            <dl className="cd-dl cd-pnl__facts" data-testid="gap-facts">
              <div><dt>Point estimate</dt><dd><b className="cd-pnl__point"><Usd value={gap.point} signed plain /></b></dd></div>
              <div><dt>{pct(gap)} interval</dt><dd><Interval gap={gap} /></dd></div>
              <div><dt>Interval includes zero</dt><dd>{gap.includesZero ? "Yes" : "No"}</dd></div>
              <div><dt>Resampled gaps below zero</dt><dd>{histogram ? formatPercent(histogram.shareBelowZero, 1) : <Unavailable reason="not binned" />}</dd></div>
              <div><dt>Resample mean</dt><dd><Usd value={gap.bootstrapMean} signed plain /></dd></div>
            </dl>
            <p className="cd-meta cd-pnl__method">Method: {gap.method}; {gap.blockLength}-session blocks; {formatNumber(gap.replicates)} resamples; seed {gap.seed}.</p>
          </div>
        </div>
      ) : (
        <Unavailable block reason={`pnl_bootstrap.csv has no ${block}-session row for logistic − ${name} in the ${SCENARIO_LABEL[scenario].toLowerCase()} case.`} />
      )}
      <IntervalGrid {...props} />
      <p className="cd-pnl__more">
        <a href={overTime} onClick={(event) => areaClick(event, overTime)} data-testid="pnl-over-time">How logistic&rsquo;s gap over the VIX rule built up, session by session: Models › Over time</a>
      </p>
    </Section>
  );
}
