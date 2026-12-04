/**
 * RunningGapChart: the running total of one policy's modeled P&L minus a
 * benchmark's over the validation sessions, so it shows when the gap built
 * up. Scrub with the pointer or the arrow keys for a session's readout;
 * click, or press Enter on the focused plot, to open that session in Replay.
 */
import { useMemo, useRef } from "react";

import type { GapSeries } from "../../data/lab.ts";
import { formatDate, formatUsd, formatUsdCompact } from "../../lib/format.ts";
import { niceTicks, scale } from "../../lib/ticks.ts";
import { STROKE, useArrival, useChartMetrics, useWidth } from "./frame.tsx";
import { ScrubReadout, useScrub } from "./scrub.tsx";

type Props = { series: GapSeries; policyLabel: string; benchmarkLabel: string; onOpen: (date: string) => void; identity: string };

export function RunningGapChart({ series, policyLabel, benchmarkLabel, onOpen, identity }: Props) {
  const [box, measured] = useWidth<HTMLDivElement>();
  const { zoom } = useChartMetrics();
  const width = measured / zoom;
  const svg = useRef<SVGSVGElement>(null);
  useArrival(identity, svg);

  const n = series.dates.length;
  const m = { left: 56, right: 14, top: 24, bottom: 26 };
  const plotW = width - m.left - m.right;
  const plotH = 190;
  const height = m.top + plotH + m.bottom;

  const g = useMemo(() => {
    const ticks = niceTicks(Math.min(0, ...series.cumulative), Math.max(0, ...series.cumulative), 4);
    const y = scale(ticks.low, ticks.high, m.top + plotH, m.top);
    const x = (i: number) => m.left + (n <= 1 ? plotW / 2 : (i / (n - 1)) * plotW);
    const d = series.cumulative.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
    const years = series.dates.map((date, i) => ({ i, year: date.slice(0, 4) })).filter(({ i, year }) => i === 0 || series.dates[i - 1]?.slice(0, 4) !== year);
    return { ticks, y, x, d, years };
  }, [series, n, plotW, m.left, m.top]);

  const scrub = useScrub({ count: n, width, positionAt: (px) => Math.round(((px - m.left) / plotW) * (n - 1)) });
  const at = scrub.position;
  const open = (position: number | null) => { const date = position === null ? undefined : series.dates[position]; if (date) onOpen(date); };
  const label = `Running total of ${policyLabel} minus ${benchmarkLabel}, modeled USD, over ${n} validation sessions from ${formatDate(series.dates[0])} to ${formatDate(series.dates[n - 1])}.`;

  return (
    <figure className="cd-chart" data-testid="running-gap">
      <div
        ref={box} className="cd-chart__plot cd-plot" role="group" aria-label={`${label} Arrow keys read each session; Enter opens it in Replay.`}
        {...scrub.plot}
        onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); open(at); } else scrub.plot.onKeyDown(event); }}
      >
        <svg
          ref={svg} viewBox={`0 0 ${width} ${height}`} width={width} height={height} role="img" aria-label={label}
          style={{ cursor: "pointer", touchAction: "manipulation" }} {...scrub.svg}
          onClick={(event) => { const rect = event.currentTarget.getBoundingClientRect(); open(Math.max(0, Math.min(n - 1, Math.round(((((event.clientX - rect.left) / rect.width) * width - m.left) / plotW) * (n - 1))))); }}
        >
          <text x={m.left} y={m.top - 10} fontSize="11.5" fontWeight="600" fill="rgb(var(--c-ink-2))">Running total, {policyLabel} − {benchmarkLabel}, modeled USD</text>
          {g.ticks.ticks.map((t) => (
            <g key={t}>
              <line x1={m.left} x2={m.left + plotW} y1={g.y(t)} y2={g.y(t)} stroke={t === 0 ? "rgb(var(--c-rule-heavy))" : "rgb(var(--c-grid))"} strokeWidth={t === 0 ? 1.5 : 1} />
              <text x={m.left - 6} y={g.y(t) + 4} textAnchor="end" fontSize="11" fill="rgb(var(--c-ink-3))">{formatUsdCompact(t, { signed: t !== 0 })}</text>
            </g>
          ))}
          {g.years.map(({ i, year }) => (
            <g key={year}>
              <line x1={g.x(i)} x2={g.x(i)} y1={m.top} y2={m.top + plotH} stroke="rgb(var(--c-grid))" />
              <text x={g.x(i) + 3} y={height - 8} fontSize="11" fill="rgb(var(--c-ink-3))">{year}</text>
            </g>
          ))}
          <g data-ink="">
            <path d={g.d} fill="none" stroke={STROKE.ink.stroke} strokeWidth="1.5" strokeLinejoin="round" />
          </g>
          {at !== null ? <line x1={g.x(at)} x2={g.x(at)} y1={m.top} y2={m.top + plotH} stroke="rgb(var(--c-ink-3))" strokeDasharray="2 3" /> : null}
        </svg>
        <ScrubReadout x={at === null ? null : g.x(at)} zoom={zoom} plotWidth={measured} testId="running-gap-readout">
          {at === null ? null : (
            <>
              <b>{formatDate(series.dates[at], { withWeekday: true })}</b>
              <span>Running gap {formatUsd(series.cumulative[at], { signed: true })}</span>
              <span>This session: {policyLabel} {formatUsd(series.policy[at], { signed: true })} · {benchmarkLabel} {formatUsd(series.benchmark[at], { signed: true })}</span>
              <span className="cd-scrub__hint">Click or Enter: open in Replay</span>
            </>
          )}
        </ScrubReadout>
      </div>
      <p className="sr-only" aria-live="polite">{at === null ? "" : `${formatDate(series.dates[at])}: running gap ${formatUsd(series.cumulative[at], { signed: true })}.`}</p>
    </figure>
  );
}
