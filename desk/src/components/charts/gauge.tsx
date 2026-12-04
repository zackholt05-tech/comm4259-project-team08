/**
 * PostureGauge: where a score sits against its own cutoff, on its own unit
 * scale (VIX points or probability). The hatched zone is the defensive side
 * (score at or above the cutoff). Text beside the gauge carries the meaning;
 * the gauge only shows distance.
 */
import { scale } from "../../lib/ticks.ts";
import { useChartMetrics } from "./frame.tsx";

export function PostureGauge({ score, cutoff, max, label }: { score: number; cutoff: number; max: number; label: string }) {
  const width = 132;
  const { zoom } = useChartMetrics();
  const x = scale(0, max, 1, width - 1);
  const clamp = (value: number) => Math.min(width - 1, Math.max(1, x(value)));
  const id = `gauge-hatch-${label.replace(/\W+/g, "-")}`;
  return (
    <svg className="cd-gauge" width={width * zoom} height={22 * zoom} viewBox={`0 0 ${width} 22`} role="img" aria-label={label}>
      <defs>
        <pattern id={id} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="5" stroke="rgb(var(--c-hatch))" strokeWidth="1.5" />
        </pattern>
      </defs>
      <rect x={clamp(cutoff)} y="6" width={width - 1 - clamp(cutoff)} height="8" fill={`url(#${id})`} />
      <line x1="1" x2={width - 1} y1="14" y2="14" stroke="rgb(var(--c-rule-strong))" strokeWidth="1" />
      <rect x="1" y="8" width={Math.max(0, clamp(score) - 1)} height="6" fill="rgb(var(--c-series-2))" />
      <line x1={clamp(cutoff)} x2={clamp(cutoff)} y1="3" y2="18" stroke="rgb(var(--c-ink))" strokeWidth="2" />
      <rect x={clamp(score) - 1.5} y="5" width="3" height="12" fill="rgb(var(--c-ink))" />
    </svg>
  );
}
