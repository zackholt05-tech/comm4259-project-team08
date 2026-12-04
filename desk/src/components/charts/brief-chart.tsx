/**
 * BriefChart: the signal sessions after the last complete label, as two
 * stacked panes on one session axis: the VIX input against the VIX rule's
 * cutoff, and the logistic probability against its cutoff. One y-axis per
 * pane, each in its own unit. The selected session (the Desk's as-of
 * close) carries the red place mark and its values. Click a session to select it; on the focused plot the
 * arrow keys, Home and End select sessions, and a readout follows the
 * pointer and the keys (scrub.tsx).
 */
import { useMemo, useRef } from "react";

import { formatDate, formatPercent, formatVix } from "../../lib/format.ts";
import { niceTicks, scale } from "../../lib/ticks.ts";
import { PlaceMark, STROKE, Swatch, useArrival, useChartMetrics, useWidth } from "./frame.tsx";
import { ScrubReadout, useScrub } from "./scrub.tsx";

type Props = {
  dates: string[];
  vix: number[];
  logistic: number[];
  vixCutoff: number;
  logisticCutoff: number;
  /** Index of the selected session (the as-of close). */
  selected: number;
  onSelect: (index: number) => void;
  identity: string;
};

const PANE = 112;
const GAP = 34;

function path(xs: number[], ys: number[]) {
  return xs.map((x, i) => `${i ? "L" : "M"}${x.toFixed(1)},${(ys[i] as number).toFixed(1)}`).join("");
}

export function BriefChart({ dates, vix, logistic, vixCutoff, logisticCutoff, selected, onSelect, identity }: Props) {
  const [box, measured] = useWidth<HTMLDivElement>();
  const { zoom } = useChartMetrics();
  const width = measured / zoom;
  const svg = useRef<SVGSVGElement>(null);
  useArrival(identity, svg);

  const n = dates.length;
  const last = n - 1;
  const ends = width >= 560;
  const m = { left: 46, right: ends ? 96 : 14, top: 22, bottom: 26 };
  const plotW = width - m.left - m.right;
  const top1 = m.top;
  const top2 = m.top + PANE + GAP;
  const height = top2 + PANE + m.bottom;

  const geometry = useMemo(() => {
    const x = (i: number) => m.left + (n === 1 ? plotW / 2 : (i / (n - 1)) * plotW);
    const vTicks = niceTicks(Math.min(...vix, vixCutoff), Math.max(...vix, vixCutoff), 3);
    const pTicks = niceTicks(0, Math.max(...logistic, logisticCutoff), 4);
    const y1 = scale(vTicks.low, vTicks.high, top1 + PANE, top1);
    const y2 = scale(pTicks.low, pTicks.high, top2 + PANE, top2);
    const xs = dates.map((_, i) => x(i));
    const xTicks = dates.map((date, i) => ({ i, date })).filter(({ i }) => i % 5 === 0 || i === last).filter(({ i }) => i === last || last - i >= 3);
    return { x, xs, vTicks, pTicks, y1, y2, xTicks, vixPath: path(xs, vix.map(y1)), logisticPath: path(xs, logistic.map(y2)) };
  }, [dates, vix, logistic, vixCutoff, logisticCutoff, m.left, plotW, n, last, top1, top2]);

  const { x, xs, vTicks, pTicks, y1, y2, xTicks } = geometry;
  const sel = Math.max(0, Math.min(last, selected));
  const scrub = useScrub({ count: n, width, positionAt: (px) => Math.round(((px - m.left) / plotW) * last), selected: sel, onCommit: onSelect });
  const focus = scrub.position;
  const sx = xs[sel] as number;
  const vy = y1(vix[sel] as number);
  const py = y2(logistic[sel] as number);
  // Value labels sit beside the selected point, away from the cutoff line and inside the plot.
  const rightSide = sx > m.left + plotW * 0.7;
  const valueX = rightSide ? sx - 9 : sx + 9;
  const anchor = rightSide ? "end" : "start";
  // Below the point when it sits under its cutoff line (above otherwise), unless that leaves the pane.
  const labelY = (y: number, cut: number, top: number) => {
    const below = y > cut ? y + 15 <= top + PANE - 2 : y - 18 < top;
    return below ? y + 15 : y - 7;
  };

  const label = `VIX input and logistic probability for the ${n} sessions from ${formatDate(dates[0])} to ${formatDate(dates[last])}, each against its own cutoff.`;
  return (
    <figure className="cd-chart" data-testid="brief-chart">
      <ul className="cd-chart__legend">
        <li><Swatch style="ink" /> Score at the 4 p.m. close</li>
        <li><Swatch style="cutoff" /> Training-fit cutoff (defensive at or above)</li>
        <li><svg width="10" height="10" aria-hidden="true"><rect x="1.5" y="1.5" width="7" height="7" fill="rgb(var(--c-red))" /></svg> Selected session</li>
      </ul>
      <div ref={box} className="cd-chart__plot cd-plot" role="group" aria-label={`${label} Click a session to select it; arrow keys select each session; Home and End go to the first and last.`} {...scrub.plot}>
        <svg ref={svg} viewBox={`0 0 ${width} ${height}`} width={width} height={height} role="img" aria-label={label} style={{ cursor: "crosshair", touchAction: "manipulation" }} {...scrub.svg}>
          {[{ ticks: vTicks, y: y1, top: top1, title: ends ? "VIX input (prior-session close), index points" : "VIX input, index points", fmt: (v: number) => formatVix(v).replace(/\.00$/, "") },
            { ticks: pTicks, y: y2, top: top2, title: ends ? "Logistic: probability of a high-volatility next 20 sessions" : "Logistic probability, next 20 sessions", fmt: (v: number) => formatPercent(v, 0) }].map((pane) => (
            <g key={pane.title}>
              <text x={m.left} y={pane.top - 8} fontSize="12" fontWeight="600" fill="rgb(var(--c-ink-2))">{pane.title}</text>
              {pane.ticks.ticks.map((t) => (
                <g key={t}>
                  <line x1={m.left} x2={m.left + plotW} y1={pane.y(t)} y2={pane.y(t)} stroke={t === pane.ticks.low ? "rgb(var(--c-rule-heavy))" : "rgb(var(--c-grid))"} strokeWidth="1" />
                  <text x={m.left - 6} y={pane.y(t) + 4} textAnchor="end" fontSize="11" fill="rgb(var(--c-ink-3))">{pane.fmt(t)}</text>
                </g>
              ))}
            </g>
          ))}
          <g data-ink="">
            <line x1={m.left} x2={m.left + plotW} y1={y1(vixCutoff)} y2={y1(vixCutoff)} stroke={STROKE.cutoff.stroke} strokeWidth={STROKE.cutoff.width} strokeDasharray={STROKE.cutoff.dash} />
            <line x1={m.left} x2={m.left + plotW} y1={y2(logisticCutoff)} y2={y2(logisticCutoff)} stroke={STROKE.cutoff.stroke} strokeWidth={STROKE.cutoff.width} strokeDasharray={STROKE.cutoff.dash} />
            <path d={geometry.vixPath} fill="none" stroke={STROKE.ink.stroke} strokeWidth={STROKE.ink.width} strokeLinejoin="round" />
            <path d={geometry.logisticPath} fill="none" stroke={STROKE.ink.stroke} strokeWidth={STROKE.ink.width} strokeLinejoin="round" />
          </g>
          {focus !== null && focus !== sel ? <line x1={x(focus)} x2={x(focus)} y1={top1} y2={top2 + PANE} stroke="rgb(var(--c-ink-3))" strokeDasharray="2 3" /> : null}
          <g data-testid="brief-marker" data-date={dates[sel]}>
            <line x1={sx} x2={sx} y1={top1 - 2} y2={top2 + PANE} stroke="rgb(var(--c-red))" strokeWidth="1" strokeOpacity="0.55" />
            <PlaceMark x={sx} y={vy} />
            <PlaceMark x={sx} y={py} />
          </g>
          <g data-settle="" fontSize={ends ? 12 : 11.5} stroke="rgb(var(--c-ground))" strokeWidth="3" paintOrder="stroke" strokeLinejoin="round">
            {ends ? (
              <>
                <text x={m.left + plotW + 8} y={y1(vixCutoff) + 4} fill="rgb(var(--c-ink-2))">cutoff {formatVix(vixCutoff)}</text>
                <text x={m.left + plotW + 8} y={y2(logisticCutoff) + 4} fill="rgb(var(--c-ink-2))">cutoff {formatPercent(logisticCutoff, 2)}</text>
              </>
            ) : (
              <>
                <text x={m.left + 4} y={y1(vixCutoff) + (y1(vixCutoff) > vy ? 14 : -5)} fill="rgb(var(--c-ink-2))">cutoff {formatVix(vixCutoff)}</text>
                <text x={m.left + 4} y={y2(logisticCutoff) + (y2(logisticCutoff) > py ? 14 : -5)} fill="rgb(var(--c-ink-2))">cutoff {formatPercent(logisticCutoff, 2)}</text>
              </>
            )}
            <text x={valueX} y={labelY(vy, y1(vixCutoff), top1)} textAnchor={anchor} fontWeight="700" fill="rgb(var(--c-ink))">{formatVix(vix[sel])}</text>
            <text x={valueX} y={labelY(py, y2(logisticCutoff), top2)} textAnchor={anchor} fontWeight="700" fill="rgb(var(--c-ink))">{formatPercent(logistic[sel], 2)}</text>
          </g>
          {xTicks.map(({ i, date }) => (
            <text key={date} x={x(i)} y={height - 8} textAnchor={i === 0 ? "start" : i === last ? "end" : "middle"} fontSize="11" fill="rgb(var(--c-ink-3))">{formatDate(date, { withYear: false })}</text>
          ))}
        </svg>
        <ScrubReadout x={focus === null ? null : x(focus)} zoom={zoom} plotWidth={measured} testId="brief-readout">
          {focus === null ? null : (
            <>
              <b>{formatDate(dates[focus], { withWeekday: true })}</b>
              <span>VIX input {formatVix(vix[focus])} against {formatVix(vixCutoff)}</span>
              <span>Logistic {formatPercent(logistic[focus], 2)} against {formatPercent(logisticCutoff, 2)}</span>
            </>
          )}
        </ScrubReadout>
      </div>
      <p className="sr-only" aria-live="polite">
        {focus === null ? "" : `${formatDate(dates[focus], { withWeekday: true })}: VIX input ${formatVix(vix[focus])} against ${formatVix(vixCutoff)}; logistic ${formatPercent(logistic[focus], 2)} against ${formatPercent(logisticCutoff, 2)}.`}
      </p>
    </figure>
  );
}
