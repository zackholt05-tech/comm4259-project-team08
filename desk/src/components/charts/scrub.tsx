/**
 * Scrubbing a session axis: the pointer, and the arrow keys, Home, End,
 * Page Up and Page Down on the focused plot (lib/steps.ts), move a position
 * that a floating readout follows. Escape or leaving the plot clears it.
 *
 * Two modes. Without onCommit the position is only a readout. With onCommit
 * (a chart that selects), a click or a key selects: keys step from the
 * selection through the given stops and the readout follows the keys.
 * Positions are 0 … count − 1 along the chart's axis.
 */
import { useMemo, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";

import { allStops, stepWithin } from "../../lib/steps.ts";

type Options = {
  count: number;
  /** The chart's viewBox width, to turn pointer px into chart units. */
  width: number;
  /** The position under a pointer at `x` chart units. */
  positionAt: (x: number) => number;
  /** Positions the keys stop on, ascending; every position when omitted. */
  stops?: readonly number[];
  /** The selected position, if a chart selects; null when the selection is off this axis. */
  selected?: number | null;
  onCommit?: (position: number) => void;
};

export function useScrub({ count, width, positionAt, stops, selected = null, onCommit }: Options) {
  const [position, setPosition] = useState<number | null>(null);
  const keyStops = useMemo(() => stops ?? allStops(count), [stops, count]);
  const at = (event: MouseEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(count - 1, positionAt(((event.clientX - rect.left) / rect.width) * width)));
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === "Escape") { setPosition(null); return; }
    const from = onCommit ? selected ?? position : position ?? count - 1;
    const next = stepWithin(keyStops, from, event.key);
    if (next === undefined) return;
    event.preventDefault();
    setPosition(next);
    if (onCommit && next !== selected) onCommit(next);
  };
  return {
    /** The scrubbed position, or null. */
    position,
    plot: { tabIndex: 0, onKeyDown, onBlur: () => setPosition(null) },
    svg: {
      onPointerMove: (event: MouseEvent<SVGSVGElement>) => setPosition(at(event)),
      onPointerLeave: () => setPosition(null),
      onClick: onCommit ? (event: MouseEvent<SVGSVGElement>) => onCommit(at(event)) : undefined,
    },
  };
}

/**
 * The readout beside the scrubbed position: right of it in the left half of
 * the plot, left of it in the right half, so it never leaves the plot.
 * `x` is in chart units; `zoom` turns them into px (Density).
 */
export function ScrubReadout({ x, zoom, plotWidth, testId, children }: { x: number | null; zoom: number; plotWidth: number; testId: string; children: ReactNode }) {
  if (x === null) return null;
  const px = x * zoom;
  const style: CSSProperties = px > plotWidth / 2 ? { right: plotWidth - px + 10 } : { left: px + 10 };
  return <div className="cd-scrub" style={style} data-testid={testId} aria-hidden="true">{children}</div>;
}
