/**
 * Axis ticks for the hand-drawn SVG charts: round y steps (1, 2, 2.5 or 5 ×
 * 10^n) that bracket the data. Pure functions.
 */

/** Round ticks covering [min, max] in about `target` intervals. */
export function niceTicks(min: number, max: number, target = 4): { ticks: number[]; low: number; high: number; step: number } {
  if (!(max > min)) {
    const pad = Math.abs(min) * 0.01 || 1;
    return niceTicks(min - pad, max + pad, target);
  }
  const raw = (max - min) / target;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 2.5, 5, 10].find((m) => m * power >= raw) ?? 10) * power;
  const low = Math.floor(min / step + 1e-9) * step;
  const high = Math.ceil(max / step - 1e-9) * step;
  const ticks: number[] = [];
  for (let v = low; v <= high + step / 2; v += step) ticks.push(Math.round(v / step) * step);
  return { ticks, low, high, step };
}

/** Linear scale from a domain to a pixel range. */
export function scale(d0: number, d1: number, r0: number, r1: number) {
  const span = d1 - d0 || 1;
  return (value: number) => r0 + ((value - d0) / span) * (r1 - r0);
}
