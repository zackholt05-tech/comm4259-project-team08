/**
 * Keyboard stepping through positions (sessions on a chart axis): the arrow
 * keys move to the next or previous stop, Home and End to the ends, Page Up
 * and Page Down about `page` positions, landing on a stop. Stops are the
 * positions a filter shows, ascending; a start outside them steps to the
 * nearest stop in the key's direction. Returns undefined for other keys or
 * when there is nowhere to go.
 */
export type StepKey = "ArrowLeft" | "ArrowRight" | "Home" | "End" | "PageUp" | "PageDown";
export const STEP_KEYS: readonly string[] = ["ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown"];

export function stepWithin(stops: readonly number[], from: number | null, key: string, page = 20): number | undefined {
  const first = stops[0];
  const last = stops[stops.length - 1];
  if (first === undefined || last === undefined || !STEP_KEYS.includes(key)) return undefined;
  if (key === "Home") return first;
  if (key === "End") return last;
  if (from === null) return key === "ArrowRight" || key === "PageDown" ? first : last;
  if (key === "ArrowRight") return stops.find((s) => s > from) ?? last;
  if (key === "ArrowLeft") return stops.findLast((s) => s < from) ?? first;
  if (key === "PageDown") return stops.find((s) => s >= from + page) ?? last;
  return stops.findLast((s) => s <= from - page) ?? first;
}

/** Every position 0 … count − 1, for an axis with no filter. */
export const allStops = (count: number) => Array.from({ length: count }, (_, i) => i);
