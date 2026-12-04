/**
 * Split timeline: the training, validation, holdout and signal periods on
 * one calendar axis, so their order, their lengths and the purge gaps
 * between them read at a glance. The holdout is hatched and dated only: no
 * holdout result is loaded on these pages. The red mark is the newest
 * signal session, the snapshot's current location. Pointing at a period
 * highlights it here and in the split table beside it (the table is the
 * accessible version; the graphic is one labelled image).
 */
import { useId } from "react";

import { formatDateRange } from "../../lib/format.ts";
import { PlaceMark, useChartMetrics, useWidth } from "./frame.tsx";

export type PeriodTone = "grey" | "ink" | "hatch";
export type Period = { key: string; name: string; start: string; end: string; tone: PeriodTone };

type Props = { periods: readonly Period[]; active: string | null; onActive: (key: string | null) => void };

const time = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const TRACK = 26;
/** Outline per tone: the light training fill alone is under 3:1 against the ground, so it carries a series-2 edge (3.8:1 Day, 5.7:1 Night). */
const EDGE: Record<PeriodTone, string> = { grey: "rgb(var(--c-series-2))", ink: "none", hatch: "rgb(var(--c-rule-heavy))" };

const FILL: Record<Exclude<PeriodTone, "hatch">, { fill: string; opacity: number; text: string }> = {
  grey: { fill: "rgb(var(--c-series-2))", opacity: 0.45, text: "rgb(var(--c-ink))" },
  ink: { fill: "rgb(var(--c-ink))", opacity: 1, text: "rgb(var(--c-ground))" },
};

/** Fill for a period's tone; the hatch needs its pattern id. */
function fillOf(tone: PeriodTone, hatch: string) {
  return tone === "hatch" ? { fill: `url(#${hatch})`, opacity: 1, text: "rgb(var(--c-ink))" } : FILL[tone];
}

/** The small key beside a period's name in the split table. */
export function PeriodSwatch({ tone }: { tone: PeriodTone }) {
  const hatch = useId();
  const f = fillOf(tone, hatch);
  return (
    <svg className="cd-timeline__swatch" width="14" height="10" aria-hidden="true" focusable="false">
      {tone === "hatch" ? <HatchPattern id={hatch} /> : null}
      <rect x="0.5" y="0.5" width="13" height="9" fill={f.fill} fillOpacity={f.opacity} stroke={EDGE[tone]} />
    </svg>
  );
}

function HatchPattern({ id }: { id: string }) {
  return (
    <defs>
      <pattern id={id} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <line x1="0" y1="0" x2="0" y2="6" stroke="rgb(var(--c-rule-strong))" strokeWidth="1.5" />
      </pattern>
    </defs>
  );
}

export function SplitTimeline({ periods, active, onActive }: Props) {
  const [box, measured] = useWidth<HTMLDivElement>();
  const { zoom } = useChartMetrics();
  const width = measured / zoom;
  const hatch = useId();
  const first = periods[0];
  const last = periods[periods.length - 1];
  if (!first || !last) return null;

  const m = { left: 2, right: 8, top: 20, bottom: 22 };
  const plotW = width - m.left - m.right;
  const t0 = time(first.start);
  const span = Math.max(1, time(last.end) - t0);
  const x = (iso: string) => m.left + ((time(iso) - t0) / span) * plotW;
  const height = m.top + TRACK + m.bottom;
  const step = width < 520 ? 10 : 5;
  const years: number[] = [];
  for (let y = Math.ceil(Number(first.start.slice(0, 4)) / step) * step; y <= Number(last.end.slice(0, 4)); y += step) {
    if (`${y}-01-01` >= first.start) years.push(y);
  }
  const label = `Time splits on one calendar axis: ${periods.map((p) => `${p.name}, ${formatDateRange(p.start, p.end)}`).join("; ")}. The holdout appears as dates only.`;

  return (
    <div ref={box} className="cd-chart__plot cd-timeline" data-testid="split-timeline" onPointerLeave={() => onActive(null)}>
      <svg viewBox={`0 0 ${width} ${height}`} width={width} height={height} role="img" aria-label={label}>
        <HatchPattern id={hatch} />
        {periods.map((p) => {
          const x0 = x(p.start);
          const w = Math.max(3, x(p.end) - x0);
          const f = fillOf(p.tone, hatch);
          const full = `${p.name} · ${p.start.slice(0, 4)}–${p.end.slice(0, 4)}`;
          const text = w - 14 >= full.length * 6.4 ? full : w - 14 >= p.name.length * 6.6 ? p.name : null;
          return (
            <g key={p.key} data-period={p.key} data-active={active === p.key ? "true" : undefined} onPointerEnter={() => onActive(p.key)}>
              <rect x={x0 + 0.5} y={m.top + 0.5} width={w - 1} height={TRACK - 1} fill={f.fill} fillOpacity={f.opacity} stroke={EDGE[p.tone]} />
              {active === p.key ? <rect x={x0 - 2.5} y={m.top - 2.5} width={w + 5} height={TRACK + 5} fill="none" stroke="rgb(var(--c-ink))" strokeWidth="2" /> : null}
              {text ? (
                <text x={x0 + 7} y={m.top + TRACK / 2 + 4} fontSize="11.5" fontWeight="600" fill={f.text} pointerEvents="none"
                  {...(p.tone === "hatch" ? { stroke: "rgb(var(--c-ground))", strokeWidth: 3, paintOrder: "stroke", strokeLinejoin: "round" as const } : {})}>{text}</text>
              ) : null}
            </g>
          );
        })}
        <text x={x(last.end) + 3.5} y={m.top - 7} textAnchor="end" fontSize="11.5" fontWeight="600" fill="rgb(var(--c-ink))">{last.name}</text>
        <PlaceMark x={x(last.end)} y={m.top + TRACK / 2} />
        <line x1={m.left} x2={m.left + plotW} y1={m.top + TRACK + 0.5} y2={m.top + TRACK + 0.5} stroke="rgb(var(--c-rule-heavy))" />
        {years.map((y) => (
          <g key={y}>
            <line x1={x(`${y}-01-01`)} x2={x(`${y}-01-01`)} y1={m.top + TRACK} y2={m.top + TRACK + 4} stroke="rgb(var(--c-rule-heavy))" />
            <text x={x(`${y}-01-01`)} y={height - 4} textAnchor="middle" fontSize="11" fill="rgb(var(--c-ink-3))">{y}</text>
          </g>
        ))}
      </svg>
    </div>
  );
}
