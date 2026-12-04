/**
 * GapChart: the paired validation P&L gap, logistic minus a benchmark, in
 * modeled USD per day on a zero-centred axis. Grey bars are the exported
 * bootstrap resamples (when the export has them for this case); the heavy
 * ink bracket is the 95% interval and the square the point estimate.
 * Left of zero the benchmark is ahead, right of zero logistic is ahead.
 */
import { useMemo, useRef } from "react";

import type { Distribution, PnlInterval } from "../../data/types.ts";
import { formatUsd } from "../../lib/format.ts";
import { niceTicks, scale } from "../../lib/ticks.ts";
import { useArrival, useChartMetrics, useWidth } from "./frame.tsx";

type Props = { interval: PnlInterval; distribution: Distribution | null; benchmarkLabel: string; identity: string };

export function GapChart({ interval, distribution, benchmarkLabel, identity }: Props) {
  const [box, measured] = useWidth<HTMLDivElement>();
  const { zoom } = useChartMetrics();
  const width = measured / zoom;
  const svg = useRef<SVGSVGElement>(null);
  useArrival(identity, svg);

  const m = { left: 16, right: 16, top: 26 };
  const plotW = width - m.left - m.right;
  const histTop = m.top;
  const histH = distribution ? 130 : 0;
  const bracketY = histTop + histH + (distribution ? 22 : 30);
  const axisY = bracketY + 30;
  const height = axisY + 24;

  const g = useMemo(() => {
    const reach = Math.max(Math.abs(interval.lower), Math.abs(interval.upper), Math.abs(interval.point), distribution ? Math.max(Math.abs(distribution.min), Math.abs(distribution.max)) : 0);
    const ticks = niceTicks(-reach, reach, 6);
    const half = Math.max(Math.abs(ticks.low), Math.abs(ticks.high));
    const x = scale(-half, half, m.left, m.left + plotW);
    const peak = distribution ? Math.max(...distribution.counts) : 1;
    const bars = distribution
      ? distribution.counts.map((count, k) => {
          const left = distribution.binStart + k * distribution.binWidth;
          const h = (count / peak) * histH;
          return { key: k, x: x(left), w: Math.max(0.5, x(left + distribution.binWidth) - x(left) - 0.6), y: histTop + histH - h, h };
        })
      : [];
    const tickValues = ticks.ticks.filter((t) => Math.abs(t) <= half + 1e-9);
    return { x, bars, tickValues };
  }, [interval, distribution, plotW, histH, histTop, m.left]);

  const { x } = g;
  const zero = x(0);
  const label = `${interval.confidence * 100}% interval for logistic minus ${benchmarkLabel}: ${formatUsd(interval.lower, { signed: true })} to ${formatUsd(interval.upper, { signed: true })} per day; point estimate ${formatUsd(interval.point, { signed: true })}.`;
  return (
    <figure className="cd-chart" data-testid="gap-chart">
      <div ref={box} className="cd-chart__plot">
        <svg ref={svg} viewBox={`0 0 ${width} ${height}`} width={width} height={height} role="img" aria-label={label}>
          <text x={zero - 8} y={14} textAnchor="end" fontSize="12" fill="rgb(var(--c-ink-2))">← {benchmarkLabel} ahead</text>
          <text x={zero + 8} y={14} textAnchor="start" fontSize="12" fill="rgb(var(--c-ink-2))">Logistic ahead →</text>
          {g.tickValues.map((t) => (
            <line key={t} x1={x(t)} x2={x(t)} y1={histTop} y2={axisY} stroke={t === 0 ? "rgb(var(--c-rule-strong))" : "rgb(var(--c-grid))"} strokeWidth={t === 0 ? 1.5 : 1} />
          ))}
          {distribution ? (
            <g data-ink="">
              {g.bars.map((bar) => <rect key={bar.key} x={bar.x} y={bar.y} width={bar.w} height={bar.h} fill="rgb(var(--c-series-2))" fillOpacity="0.55" />)}
              <line x1={x(distribution.binStart)} x2={x(distribution.binStart + distribution.counts.length * distribution.binWidth)} y1={histTop + histH} y2={histTop + histH} stroke="rgb(var(--c-rule-heavy))" />
            </g>
          ) : null}
          <g data-ink="" data-testid="gap-interval">
            <line x1={x(interval.lower)} x2={x(interval.upper)} y1={bracketY} y2={bracketY} stroke="rgb(var(--c-ink))" strokeWidth="3" />
            <line x1={x(interval.lower)} x2={x(interval.lower)} y1={bracketY - 7} y2={bracketY + 7} stroke="rgb(var(--c-ink))" strokeWidth="2" />
            <line x1={x(interval.upper)} x2={x(interval.upper)} y1={bracketY - 7} y2={bracketY + 7} stroke="rgb(var(--c-ink))" strokeWidth="2" />
            <rect x={x(interval.point) - 5} y={bracketY - 5} width="10" height="10" fill="rgb(var(--c-ink))" stroke="rgb(var(--c-ground))" strokeWidth="1.5" />
          </g>
          <g data-settle="" fontSize="12">
            <text x={x(interval.lower)} y={bracketY + 22} textAnchor="middle" fill="rgb(var(--c-ink-2))">{formatUsd(interval.lower, { signed: true })}</text>
            <text x={x(interval.upper)} y={bracketY + 22} textAnchor="middle" fill="rgb(var(--c-ink-2))">{formatUsd(interval.upper, { signed: true })}</text>
            <text x={x(interval.point)} y={bracketY - 12} textAnchor="middle" fontWeight="700" fill="rgb(var(--c-ink))">{formatUsd(interval.point, { signed: true })}</text>
          </g>
          {g.tickValues.map((t) => (
            <text key={`l${t}`} x={x(t)} y={height - 6} textAnchor="middle" fontSize="11" fill="rgb(var(--c-ink-3))">{t === 0 ? "$0" : formatUsd(t, { signed: true })}</text>
          ))}
        </svg>
      </div>
    </figure>
  );
}
