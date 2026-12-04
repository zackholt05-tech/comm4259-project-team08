/**
 * ScoreHistogram: where a policy's validation scores fall, calm sessions
 * above the axis and high-volatility sessions below, each as a share of its
 * own outcome and scaled to its own tallest bar (marked on the left), so the
 * smaller outcome stays readable. The hatched side of the cutoff is
 * defensive. Drag anywhere on the chart to move the cutoff (the slider beside
 * it is the keyboard path); the frozen cutoff stays marked, dashed.
 */
import { useMemo, useRef, useState, type PointerEvent } from "react";

import type { Flag } from "../../data/types.ts";
import { formatPercent, formatVix } from "../../lib/format.ts";
import { niceTicks } from "../../lib/ticks.ts";
import { STROKE, useArrival, useChartMetrics, useWidth } from "./frame.tsx";

type Props = {
  scores: readonly number[];
  labels: readonly Flag[];
  cutoff: number;
  frozen: number;
  vix: boolean;
  label: string;
  onCutoff: (value: number) => void;
  identity: string;
};

const BINS = 40;
const PANE = 74;

export function ScoreHistogram({ scores, labels, cutoff, frozen, vix, label, onCutoff, identity }: Props) {
  const [box, measured] = useWidth<HTMLDivElement>();
  const { zoom } = useChartMetrics();
  const width = measured / zoom;
  const svg = useRef<SVGSVGElement>(null);
  const [dragging, setDragging] = useState(false);
  useArrival(identity, svg);

  const m = { left: 44, right: 14, top: 30 };
  const plotW = width - m.left - m.right;
  const axisY = m.top + PANE;
  const height = axisY + PANE + 40;

  const g = useMemo(() => {
    const ticks = vix ? niceTicks(Math.min(frozen, ...scores), Math.max(frozen, ...scores), 5) : { low: 0, high: 1, ticks: [0, 0.25, 0.5, 0.75, 1] };
    const span = ticks.high - ticks.low || 1;
    const calm = new Array<number>(BINS).fill(0);
    const high = new Array<number>(BINS).fill(0);
    scores.forEach((score, i) => {
      const bin = Math.min(BINS - 1, Math.max(0, Math.floor(((score - ticks.low) / span) * BINS)));
      if (labels[i]) high[bin] = (high[bin] as number) + 1; else calm[bin] = (calm[bin] as number) + 1;
    });
    const calmTotal = calm.reduce((a, b) => a + b, 0) || 1;
    const highTotal = high.reduce((a, b) => a + b, 0) || 1;
    const calmShare = calm.map((c) => c / calmTotal);
    const highShare = high.map((c) => c / highTotal);
    const calmTop = Math.max(...calmShare) || 1;
    const highTop = Math.max(...highShare) || 1;
    return { ticks, span, calmShare, highShare, calmTop, highTop };
  }, [scores, labels, frozen, vix]);

  const x = (value: number) => m.left + Math.min(1, Math.max(0, (value - g.ticks.low) / g.span)) * plotW;
  const binW = plotW / BINS;
  const reach = PANE - 6;
  const bar = (share: number, top: number) => (share / top) * reach;
  const topLabel = (top: number) => formatPercent(top, top < 0.1 ? 1 : 0);
  const cx = cutoff === Infinity ? m.left + plotW : x(cutoff);

  const valueAt = (event: PointerEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const px = ((event.clientX - rect.left) / rect.width) * width;
    const share = (px - m.left) / plotW;
    return share >= 1 ? Infinity : g.ticks.low + Math.max(0, share) * g.span;
  };
  const fmt = (v: number) => (vix ? formatVix(v).replace(/\.00$/, "") : formatPercent(v, 0));

  return (
    <figure className="cd-chart" data-testid="score-histogram">
      <div ref={box} className="cd-chart__plot">
        <svg
          ref={svg} viewBox={`0 0 ${width} ${height}`} width={width} height={height} role="img" aria-label={label}
          style={{ cursor: "col-resize", touchAction: "pan-y" }}
          onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); setDragging(true); onCutoff(valueAt(event)); }}
          onPointerMove={(event) => { if (dragging) onCutoff(valueAt(event)); }}
          onPointerUp={() => setDragging(false)} onPointerCancel={() => setDragging(false)}
        >
          <defs>
            <pattern id="hist-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <line x1="0" y1="0" x2="0" y2="6" stroke="rgb(var(--c-hatch))" strokeWidth="1.5" />
            </pattern>
          </defs>
          <rect x={cx} y={m.top} width={Math.max(0, m.left + plotW - cx)} height={2 * PANE} fill="url(#hist-hatch)" />
          <text x={m.left} y={m.top - 14} fontSize="11.5" fontWeight="600" fill="rgb(var(--c-ink-2))">Calm followed · share of calm sessions</text>
          <text x={m.left} y={axisY + PANE + 14} fontSize="11.5" fontWeight="600" fill="rgb(var(--c-ink-2))">High volatility followed · share of those sessions</text>
          <g data-ink="">
            {g.calmShare.map((share, b) => (share ? <rect key={`c${b}`} x={m.left + b * binW + 0.5} y={axisY - bar(share, g.calmTop)} width={Math.max(0.5, binW - 1)} height={bar(share, g.calmTop)} fill="rgb(var(--c-series-2))" /> : null))}
            {g.highShare.map((share, b) => (share ? <rect key={`h${b}`} x={m.left + b * binW + 0.5} y={axisY} width={Math.max(0.5, binW - 1)} height={bar(share, g.highTop)} fill="rgb(var(--c-ink))" /> : null))}
          </g>
          {[{ y: axisY - reach, top: g.calmTop }, { y: axisY + reach, top: g.highTop }].map(({ y, top }) => (
            <g key={y}>
              <line x1={m.left} x2={m.left + plotW} y1={y} y2={y} stroke="rgb(var(--c-grid))" />
              <text x={m.left - 6} y={y + 4} textAnchor="end" fontSize="11" fill="rgb(var(--c-ink-3))">{topLabel(top)}</text>
            </g>
          ))}
          <line x1={m.left} x2={m.left + plotW} y1={axisY} y2={axisY} stroke="rgb(var(--c-rule-heavy))" />
          {g.ticks.ticks.map((t) => (
            <text key={t} x={x(t)} y={height - 4} textAnchor="middle" fontSize="11" fill="rgb(var(--c-ink-3))">{fmt(t)}</text>
          ))}
          <line x1={x(frozen)} x2={x(frozen)} y1={m.top - 2} y2={axisY + PANE} stroke={STROKE.cutoff.stroke} strokeWidth={STROKE.cutoff.width} strokeDasharray={STROKE.cutoff.dash} />
          <line x1={cx} x2={cx} y1={m.top - 4} y2={axisY + PANE} stroke="rgb(var(--c-ink))" strokeWidth="2" data-testid="histogram-cutoff" />
          <rect x={cx - 4} y={m.top - 8} width="8" height="8" fill="rgb(var(--c-ink))" />
        </svg>
      </div>
      <figcaption className="cd-chart__caption">
        Solid line: the cutoff in use here; dashed: the frozen cutoff. Hatched: the defensive side (score at or above the cutoff). Each pane is scaled to its own tallest bar. Scores in {vix ? "VIX points" : "probability"}.
      </figcaption>
    </figure>
  );
}
