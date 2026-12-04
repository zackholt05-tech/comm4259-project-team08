/**
 * CurveChart: a ROC or precision–recall curve on 0–100% axes. The selected
 * policy is solid ink, the comparison dashed, others faint grey context; a
 * square marks each solid or dashed policy's frozen operating point. The
 * reference is chance (ROC diagonal) or the share of sessions followed by
 * high volatility (PR).
 */
import { useMemo, useRef } from "react";

import type { CurvePoint } from "../../data/metrics.ts";
import { formatPercent } from "../../lib/format.ts";
import { STROKE, useArrival, useChartMetrics, useWidth } from "./frame.tsx";

export type CurveSeries = { key: string; label: string; points: readonly CurvePoint[]; style: "ink" | "dash" | "faint"; operating?: { x: number; y: number } | null };

const AXES = {
  roc: { x: "False-alarm rate: calm sessions quoted defensively", y: "Warnings caught: high-volatility sessions" },
  pr: { x: "Recall: high-volatility sessions caught", y: "Precision: defensive calls followed by high volatility" },
} as const;

export function CurveChart({ kind, series, baseline, label, identity, testId }: { kind: "roc" | "pr"; series: readonly CurveSeries[]; baseline: number | null; label: string; identity: string; testId: string }) {
  const [box, measured] = useWidth<HTMLDivElement>();
  const { zoom } = useChartMetrics();
  const width = measured / zoom;
  const svg = useRef<SVGSVGElement>(null);
  useArrival(identity, svg);

  const m = { left: 42, right: 12, top: 26, bottom: 36 };
  const plotW = width - m.left - m.right;
  const plotH = Math.max(170, Math.min(300, plotW * 0.72));
  const height = m.top + plotH + m.bottom;
  const x = (v: number) => m.left + v * plotW;
  const y = (v: number) => m.top + (1 - v) * plotH;

  const paths = useMemo(
    () => series.map((s) => ({ ...s, d: s.points.map((p, i) => `${i ? "L" : "M"}${x(p.x).toFixed(1)},${y(p.y).toFixed(1)}`).join("") })),
    // x and y depend only on the plot size.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [series, plotW, plotH],
  );
  const order = { faint: 0, dash: 1, ink: 2 } as const;
  const ticks = [0, 0.25, 0.5, 0.75, 1];

  return (
    <figure className="cd-chart" data-testid={testId}>
      <div ref={box} className="cd-chart__plot">
        <svg ref={svg} viewBox={`0 0 ${width} ${height}`} width={width} height={height} role="img" aria-label={label}>
          <text x={m.left} y={m.top - 10} fontSize="11.5" fontWeight="600" fill="rgb(var(--c-ink-2))">{AXES[kind].y}</text>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={m.left} x2={m.left + plotW} y1={y(t)} y2={y(t)} stroke={t === 0 ? "rgb(var(--c-rule-heavy))" : "rgb(var(--c-grid))"} />
              <line x1={x(t)} x2={x(t)} y1={m.top} y2={m.top + plotH} stroke="rgb(var(--c-grid))" />
              <text x={m.left - 6} y={y(t) + 4} textAnchor="end" fontSize="11" fill="rgb(var(--c-ink-3))">{formatPercent(t, 0)}</text>
              <text x={x(t)} y={m.top + plotH + 15} textAnchor={t === 0 ? "start" : t === 1 ? "end" : "middle"} fontSize="11" fill="rgb(var(--c-ink-3))">{formatPercent(t, 0)}</text>
            </g>
          ))}
          <text x={m.left + plotW} y={height - 3} textAnchor="end" fontSize="11" fill="rgb(var(--c-ink-3))">{AXES[kind].x} →</text>
          {kind === "roc" ? (
            <line x1={x(0)} y1={y(0)} x2={x(1)} y2={y(1)} stroke={STROKE["grey-dot"].stroke} strokeWidth="1.25" strokeDasharray={STROKE["grey-dot"].dash} />
          ) : baseline !== null ? (
            <g>
              <line x1={x(0)} x2={x(1)} y1={y(baseline)} y2={y(baseline)} stroke={STROKE["grey-dot"].stroke} strokeWidth="1.25" strokeDasharray={STROKE["grey-dot"].dash} />
              <text x={x(0) + 4} y={y(baseline) - 5} fontSize="11" fill="rgb(var(--c-ink-3))">High-volatility share {formatPercent(baseline, 1)}</text>
            </g>
          ) : null}
          <g data-ink="">
            {[...paths].sort((a, b) => order[a.style] - order[b.style]).map((s) => (
              <path
                key={s.key} d={s.d} fill="none" strokeLinejoin="round"
                stroke={s.style === "faint" ? "rgb(var(--c-series-2))" : "rgb(var(--c-ink))"}
                strokeOpacity={s.style === "faint" ? 0.6 : 1}
                strokeWidth={s.style === "ink" ? 2 : s.style === "dash" ? 1.5 : 1}
                strokeDasharray={s.style === "dash" ? STROKE["ink-dash"].dash : undefined}
                data-series={s.key}
              />
            ))}
          </g>
          {paths.filter((s) => s.operating && s.style !== "faint").map((s) => (
            <rect
              key={`op-${s.key}`} x={x((s.operating as { x: number }).x) - 4} y={y((s.operating as { y: number }).y) - 4} width="8" height="8"
              fill={s.style === "ink" ? "rgb(var(--c-ink))" : "rgb(var(--c-ground))"} stroke="rgb(var(--c-ink))" strokeWidth="1.5"
            />
          ))}
        </svg>
      </div>
    </figure>
  );
}
