/**
 * ReplayChart: validation sessions on one session axis. Above the heavy
 * rule is what the desk knew at 4 p.m.: the VIX input and the comparison
 * policy's probability (logistic unless Replay's vs= picks a candidate), each
 * against its own cutoff, and a tick wherever exactly one policy quoted
 * defensively. Below the rule, kept apart, is what happened
 * afterward: sessions whose next 20 sessions were high-volatility.
 *
 * The selected session carries the red place mark. Click to select; on the
 * focused plot the arrow keys step through the sessions the current filter
 * shows (Page Up and Page Down about 20 at a time). A readout follows the
 * pointer and the keys (scrub.tsx).
 */
import { useMemo, useRef } from "react";

import { posture } from "../../data/derive.ts";
import type { ReplayRow } from "../../data/replay.ts";
import { formatDate, formatPercent, formatVix } from "../../lib/format.ts";
import { niceTicks, scale } from "../../lib/ticks.ts";
import { PlaceMark, STROKE, Swatch, useArrival, useChartMetrics, useWidth } from "./frame.tsx";
import { ScrubReadout, useScrub } from "./scrub.tsx";

type Props = {
  rows: ReplayRow[];
  selected: number;
  steps: number[];
  vixCutoff: number;
  /** The comparison policy: its label and frozen cutoff. */
  cmpLabel: string;
  cmpCutoff: number;
  onSelect: (index: number) => void;
  identity: string;
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const PANE = 108;

export function ReplayChart({ rows, selected, steps, vixCutoff, cmpLabel, cmpCutoff, onSelect, identity }: Props) {
  const [box, measured] = useWidth<HTMLDivElement>();
  const { zoom } = useChartMetrics();
  const width = measured / zoom;
  const svg = useRef<SVGSVGElement>(null);
  useArrival(identity, svg);

  const m = { left: 46, right: 14, top: 22 };
  const plotW = width - m.left - m.right;
  const top1 = m.top;
  const top2 = top1 + PANE + 32;
  const disagreeTop = top2 + PANE + 14;
  const ruleY = disagreeTop + 22;
  const outcomeTop = ruleY + 26;
  const height = outcomeTop + 12 + 26;
  const first = rows[0]?.index ?? 0;

  const g = useMemo(() => {
    const n = rows.length;
    const x = (local: number) => m.left + ((local + 0.5) / Math.max(1, n)) * plotW;
    const vTicks = niceTicks(Math.min(vixCutoff, ...rows.map((r) => r.vix)), Math.max(vixCutoff, ...rows.map((r) => r.vix)), 3);
    const pTicks = niceTicks(0, Math.max(cmpCutoff, ...rows.map((r) => r.score)), 4);
    const y1 = scale(vTicks.low, vTicks.high, top1 + PANE, top1);
    const y2 = scale(pTicks.low, pTicks.high, top2 + PANE, top2);
    const line = (value: (r: ReplayRow) => number, y: (v: number) => number) => rows.map((r, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(value(r)).toFixed(1)}`).join("");
    const years = new Set(rows.map((r) => r.date.slice(0, 4)));
    const ticks: { local: number; label: string }[] = [];
    rows.forEach((r, i) => {
      const prev = rows[i - 1];
      const month = Number(r.date.slice(5, 7));
      if (years.size > 1) { if (!prev || prev.date.slice(0, 4) !== r.date.slice(0, 4)) ticks.push({ local: i, label: r.date.slice(0, 4) }); }
      else if ((!prev || prev.date.slice(5, 7) !== r.date.slice(5, 7)) && (month - 1) % 3 === 0) ticks.push({ local: i, label: `${MONTHS[month - 1]}${i === 0 ? ` ${r.date.slice(0, 4)}` : ""}` });
    });
    const tickPath = (keep: (r: ReplayRow) => boolean, top: number, h: number) => rows.map((r, i) => (keep(r) ? `M${x(i).toFixed(1)},${top}v${h}` : "")).join("");
    return {
      x, vTicks, pTicks, y1, y2, ticks,
      vixPath: line((r) => r.vix, y1), cmpPath: line((r) => r.score, y2),
      disagreePath: tickPath((r) => !r.agree, disagreeTop, 10), outcomePath: tickPath((r) => r.label === 1, outcomeTop, 12),
      tickWidth: Math.max(1, Math.min(3, plotW / Math.max(1, n) - 0.2)),
    };
  }, [rows, vixCutoff, cmpCutoff, plotW, m.left, top1, top2, disagreeTop, outcomeTop]);

  const local = selected - first;
  const inRange = local >= 0 && local < rows.length;
  const selectedRow = inRange ? rows[local] : undefined;
  const stops = useMemo(() => steps.map((i) => i - first).filter((p) => p >= 0 && p < rows.length), [steps, first, rows.length]);
  const scrub = useScrub({
    count: rows.length, width, stops, selected: inRange ? local : null,
    positionAt: (px) => Math.floor(((px - m.left) / plotW) * rows.length),
    onCommit: (position) => { const at = rows[position]; if (at) onSelect(at.index); },
  });
  const hover = scrub.position;
  const hoverRow = hover === null ? undefined : rows[hover];

  const { x, y1, y2, vTicks, pTicks } = g;
  const sx = inRange ? x(local) : null;
  const label = `Validation sessions ${formatDate(rows[0]?.date)} to ${formatDate(rows.at(-1)?.date)}: VIX input and ${cmpLabel} probability against their cutoffs, disagreement sessions, and, below the rule, sessions followed by high volatility.`;
  return (
    <figure className="cd-chart" data-testid="replay-chart">
      <ul className="cd-chart__legend">
        <li><Swatch style="ink" /> Score at 4 p.m.</li>
        <li><Swatch style="cutoff" /> Cutoff (defensive at or above)</li>
        <li><svg width="10" height="10" aria-hidden="true"><rect x="1.5" y="1.5" width="7" height="7" fill="rgb(var(--c-red))" /></svg> Selected session</li>
      </ul>
      <div ref={box} className="cd-chart__plot cd-plot" role="group" aria-label={`${label} Left and right arrows step through the shown sessions; Home and End jump to the ends; Page Up and Page Down move about 20 sessions.`} {...scrub.plot}>
        <svg
          ref={svg} viewBox={`0 0 ${width} ${height}`} width={width} height={height} role="img" aria-label={label}
          style={{ cursor: "crosshair", touchAction: "manipulation" }}
          {...scrub.svg}
        >
          {[{ ticks: vTicks, y: y1, top: top1, title: "VIX input (prior-session close), index points", fmt: (v: number) => formatVix(v).replace(/\.00$/, "") },
            { ticks: pTicks, y: y2, top: top2, title: `${cmpLabel} probability of a high-volatility next 20 sessions`, fmt: (v: number) => formatPercent(v, 0) }].map((pane) => (
            <g key={pane.title}>
              <text x={m.left} y={pane.top - 8} fontSize="12" fontWeight="600" fill="rgb(var(--c-ink-2))">{pane.title}</text>
              {pane.ticks.ticks.map((t) => (
                <g key={t}>
                  <line x1={m.left} x2={m.left + plotW} y1={pane.y(t)} y2={pane.y(t)} stroke={t === pane.ticks.low ? "rgb(var(--c-rule-heavy))" : "rgb(var(--c-grid))"} />
                  <text x={m.left - 6} y={pane.y(t) + 4} textAnchor="end" fontSize="11" fill="rgb(var(--c-ink-3))">{pane.fmt(t)}</text>
                </g>
              ))}
            </g>
          ))}
          <g data-ink="">
            <line x1={m.left} x2={m.left + plotW} y1={y1(vixCutoff)} y2={y1(vixCutoff)} stroke={STROKE.cutoff.stroke} strokeWidth={STROKE.cutoff.width} strokeDasharray={STROKE.cutoff.dash} />
            <line x1={m.left} x2={m.left + plotW} y1={y2(cmpCutoff)} y2={y2(cmpCutoff)} stroke={STROKE.cutoff.stroke} strokeWidth={STROKE.cutoff.width} strokeDasharray={STROKE.cutoff.dash} />
            <path d={g.vixPath} fill="none" stroke={STROKE.ink.stroke} strokeWidth="1.25" strokeLinejoin="round" />
            <path d={g.cmpPath} fill="none" stroke={STROKE.ink.stroke} strokeWidth="1.25" strokeLinejoin="round" />
            <path d={g.disagreePath} stroke="rgb(var(--c-ink))" strokeWidth={g.tickWidth} />
          </g>
          <text x={m.left} y={disagreeTop - 3} fontSize="11" fill="rgb(var(--c-ink-2))">Disagree: exactly one policy defensive</text>
          <line x1={m.left} x2={m.left + plotW} y1={ruleY} y2={ruleY} stroke="rgb(var(--c-rule-heavy))" strokeWidth="3" />
          <text x={m.left} y={outcomeTop - 5} fontSize="11" fontWeight="600" fill="rgb(var(--c-ink-2))">Observed afterward: high volatility over the next 20 sessions</text>
          <g data-ink="">
            <path d={g.outcomePath} stroke="rgb(var(--c-series-2))" strokeWidth={g.tickWidth} />
          </g>
          {hover !== null && hover !== local ? <line x1={x(hover)} x2={x(hover)} y1={top1} y2={disagreeTop + 10} stroke="rgb(var(--c-ink-3))" strokeDasharray="2 3" /> : null}
          {sx !== null && selectedRow ? (
            <g data-testid="replay-marker">
              <line x1={sx} x2={sx} y1={top1 - 2} y2={disagreeTop + 10} stroke="rgb(var(--c-red))" strokeWidth="1.5" />
              <line x1={sx} x2={sx} y1={outcomeTop - 2} y2={outcomeTop + 14} stroke="rgb(var(--c-red))" strokeWidth="1.5" />
              <PlaceMark x={sx} y={y1(selectedRow.vix)} />
              <PlaceMark x={sx} y={y2(selectedRow.score)} />
            </g>
          ) : null}
          {g.ticks.map((t) => (
            <text key={`${t.local}-${t.label}`} x={x(t.local)} y={height - 8} textAnchor="start" fontSize="11" fill="rgb(var(--c-ink-3))">{t.label}</text>
          ))}
        </svg>
        <ScrubReadout x={hover === null ? null : x(hover)} zoom={zoom} plotWidth={measured} testId="replay-readout">
          {hoverRow ? (
            <>
              <b>{formatDate(hoverRow.date, { withWeekday: true })}</b>
              <span>VIX rule {posture(hoverRow.vixDefensive)} · {formatVix(hoverRow.vix)}</span>
              <span>{cmpLabel} {posture(hoverRow.defensive)} · {formatPercent(hoverRow.score, 2)}</span>
              <span className="cd-scrub__after">Afterward: {hoverRow.label ? "high volatility" : "calm"}</span>
            </>
          ) : null}
        </ScrubReadout>
      </div>
      {inRange ? null : <p className="cd-meta" data-testid="replay-outside">The selected session is outside the years shown.</p>}
    </figure>
  );
}
