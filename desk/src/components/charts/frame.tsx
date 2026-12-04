/**
 * Chart plumbing shared by the hand-drawn SVG charts: measured width
 * (ResizeObserver), the Density zoom, the one-time ink arrival per data
 * identity, and the series legend swatches (ink solid, grey solid, ink
 * dashed, grey dotted).
 */
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

import { useDensityScale, type DensityScale } from "../../lib/display.ts";
import { createArrivalGate, playArrival } from "../../lib/motion.ts";

/**
 * Density for charts sized in script (Display › Density). A chart lays out in
 * `width / zoom` units and its SVG is drawn at full width, so type, margins
 * and panes grow together by the text multiplier while pointer math in
 * viewBox units is unchanged; strokes keep their width (primitives.css).
 * Compact is 1.
 */
export function useChartMetrics(): DensityScale & { zoom: number } {
  const scale = useDensityScale();
  return { ...scale, zoom: scale.text };
}

/** Width of an element in CSS px, updated on resize. */
export function useWidth<T extends HTMLElement>(fallback = 720): [RefObject<T | null>, number] {
  const ref = useRef<T | null>(null);
  const [width, setWidth] = useState(fallback);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => setWidth(Math.max(240, Math.round(element.getBoundingClientRect().width)));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

/** Inks the chart's [data-ink] layers in once per data identity (never on resize, theme or hover). */
export function useArrival(identity: string, root: RefObject<Element | null>) {
  const gate = useRef(createArrivalGate());
  useEffect(() => {
    playArrival(gate.current(identity), root.current);
  }, [identity, root]);
}

export type SeriesStyle = "ink" | "grey" | "ink-dash" | "grey-dot" | "cutoff";

export const STROKE: Record<SeriesStyle, { stroke: string; width: number; dash?: string }> = {
  ink: { stroke: "rgb(var(--c-ink))", width: 2 },
  grey: { stroke: "rgb(var(--c-series-2))", width: 1.75 },
  "ink-dash": { stroke: "rgb(var(--c-ink))", width: 1.5, dash: "5 3" },
  "grey-dot": { stroke: "rgb(var(--c-series-2))", width: 1.75, dash: "1.5 2.5" },
  cutoff: { stroke: "rgb(var(--c-series-2))", width: 1.5, dash: "5 3" },
};

export function Swatch({ style }: { style: SeriesStyle }) {
  const s = STROKE[style];
  return (
    <svg width="22" height="8" aria-hidden="true" focusable="false">
      <line x1="1" x2="21" y1="4" y2="4" stroke={s.stroke} strokeWidth={s.width} strokeDasharray={s.dash} />
    </svg>
  );
}

/** A red square marking the current location (the as-of or selected session). */
export function PlaceMark({ x, y }: { x: number; y: number }) {
  return <rect x={x - 3.5} y={y - 3.5} width="7" height="7" fill="rgb(var(--c-red))" stroke="rgb(var(--c-ground))" strokeWidth="1" />;
}
