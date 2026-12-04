/**
 * ShareChart: modeled P&L per day against the share of sessions quoted
 * defensively, one point per cutoff that changes an outcome, from never
 * defensive (left) to always defensive (right). It marks the frozen cutoff
 * and the cutoff in use; it marks no other point.
 */
import { useMemo, useRef } from "react";

import type { CutoffResult } from "../../data/metrics.ts";
import { formatPercent, formatUsdCompact } from "../../lib/format.ts";
import { niceTicks, scale } from "../../lib/ticks.ts";
import { STROKE, useArrival, useChartMetrics, useWidth } from "./frame.tsx";

export function ShareChart({ results, frozenIndex, currentIndex, label, identity }: { results: readonly CutoffResult[]; frozenIndex: number; currentIndex: number; label: string; identity: string }) {
  const [box, measured] = useWidth<HTMLDivElement>();
  const { zoom } = useChartMetrics();
  const width = measured / zoom;
  const svg = useRef<SVGSVGElement>(null);
  useArrival(identity, svg);

  const m = { left: 52, right: 14, top: 22, bottom: 34 };
  const plotW = width - m.left - m.right;
  const plotH = 150;
  const height = m.top + plotH + m.bottom;

  const g = useMemo(() => {
    const values = results.map((r) => r.meanPnl);
    const ticks = niceTicks(Math.min(0, ...values), Math.max(0, ...values), 4);
    const y = scale(ticks.low, ticks.high, m.top + plotH, m.top);
    const x = (share: number) => m.left + share * plotW;
    const sorted = [...results].sort((a, b) => a.defensiveShare - b.defensiveShare);
    const d = sorted.map((r, i) => `${i ? "L" : "M"}${x(r.defensiveShare).toFixed(1)},${y(r.meanPnl).toFixed(1)}`).join("");
    return { ticks, y, x, d };
  }, [results, m.left, m.top, plotW]);

  const frozen = results[frozenIndex];
  const current = results[currentIndex];
  return (
    <figure className="cd-chart" data-testid="share-chart">
      <div ref={box} className="cd-chart__plot">
        <svg ref={svg} viewBox={`0 0 ${width} ${height}`} width={width} height={height} role="img" aria-label={label}>
          <text x={m.left} y={m.top - 8} fontSize="11.5" fontWeight="600" fill="rgb(var(--c-ink-2))">Modeled P&amp;L per day, USD</text>
          {g.ticks.ticks.map((t) => (
            <g key={t}>
              <line x1={m.left} x2={m.left + plotW} y1={g.y(t)} y2={g.y(t)} stroke={t === 0 ? "rgb(var(--c-rule-heavy))" : "rgb(var(--c-grid))"} />
              <text x={m.left - 6} y={g.y(t) + 4} textAnchor="end" fontSize="11" fill="rgb(var(--c-ink-3))">{formatUsdCompact(t)}</text>
            </g>
          ))}
          {[0, 0.25, 0.5, 0.75, 1].map((t) => (
            <text key={t} x={g.x(t)} y={m.top + plotH + 16} textAnchor={t === 0 ? "start" : t === 1 ? "end" : "middle"} fontSize="11" fill="rgb(var(--c-ink-3))">{formatPercent(t, 0)}</text>
          ))}
          <text x={m.left + plotW} y={height - 2} textAnchor="end" fontSize="11" fill="rgb(var(--c-ink-3))">Share of sessions quoted defensively →</text>
          <g data-ink="">
            <path d={g.d} fill="none" stroke={STROKE.ink.stroke} strokeWidth="1.5" strokeLinejoin="round" />
          </g>
          {frozen ? (
            <g data-testid="share-frozen">
              <line x1={g.x(frozen.defensiveShare)} x2={g.x(frozen.defensiveShare)} y1={m.top} y2={m.top + plotH} stroke={STROKE.cutoff.stroke} strokeWidth={STROKE.cutoff.width} strokeDasharray={STROKE.cutoff.dash} />
              <rect x={g.x(frozen.defensiveShare) - 4} y={g.y(frozen.meanPnl) - 4} width="8" height="8" fill="rgb(var(--c-ground))" stroke="rgb(var(--c-ink))" strokeWidth="1.5" />
              <text x={g.x(frozen.defensiveShare) + 7} y={m.top + 10} fontSize="11" fill="rgb(var(--c-ink-2))">frozen</text>
            </g>
          ) : null}
          {current && currentIndex !== frozenIndex ? <circle cx={g.x(current.defensiveShare)} cy={g.y(current.meanPnl)} r="4.5" fill="rgb(var(--c-ink))" stroke="rgb(var(--c-ground))" strokeWidth="1.5" data-testid="share-current" /> : null}
        </svg>
      </div>
    </figure>
  );
}
