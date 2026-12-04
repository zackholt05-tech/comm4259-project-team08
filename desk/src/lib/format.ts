/**
 * Number and date formatting for KARG Alpha.
 *
 * - Minus is U+2212 and sits before the currency sign: −$1,500.
 * - Missing values print "—" (MISSING) and are never formatted as 0.
 * - Dates are calendar dates (YYYY-MM-DD, one market session each), parsed
 *   without a time zone so a session never shifts a day.
 * - The export time is an instant (UTC) and is printed as UTC.
 */

export const MINUS = "−";
export const MISSING = "—";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

type Num = number | null | undefined;

function grouped(value: number, digits: number): string {
  return value.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/** Signed text with a real minus; `signed` adds "+" to positives. Rounds before choosing the sign, so −0.00 never prints. */
function sign(value: number, digits: number, signed: boolean): { prefix: string; magnitude: number } {
  const rounded = Number(value.toFixed(digits));
  if (rounded < 0) return { prefix: MINUS, magnitude: -rounded };
  return { prefix: signed && rounded > 0 ? "+" : "", magnitude: rounded };
}

export function formatNumber(value: Num, digits = 0, { signed = false } = {}): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return MISSING;
  const { prefix, magnitude } = sign(value, digits, signed);
  return `${prefix}${grouped(magnitude, digits)}`;
}

/** USD: −$1,500 or +$917. */
export function formatUsd(value: Num, { signed = false, digits = 0 } = {}): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return MISSING;
  const { prefix, magnitude } = sign(value, digits, signed);
  return `${prefix}$${grouped(magnitude, digits)}`;
}

/** USD for chart axes: −$1.2M, $350K, $900. */
export function formatUsdCompact(value: Num, { signed = false } = {}): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return MISSING;
  const abs = Math.abs(value);
  if (abs >= 1e6) return `${formatUsd(value / 1e6, { signed, digits: abs >= 1e7 ? 0 : 1 })}M`;
  if (abs >= 1e3) return `${formatUsd(value / 1e3, { signed })}K`;
  return formatUsd(value, { signed });
}

/** A 0–1 share as a percent: 0.0669 -> 6.69%. */
export function formatPercent(value: Num, digits = 1, { signed = false } = {}): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return MISSING;
  return `${formatNumber(value * 100, digits, { signed })}%`;
}

/** A 0–1 probability difference in percentage points. */
export function formatPoints(value: Num, digits = 1, { signed = true } = {}): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return MISSING;
  return `${formatNumber(value * 100, digits, { signed })} pts`;
}

/** Significant digits for values of any size (training means and SDs): 0.000317, 19.9, −0.0144. */
export function formatSignificant(value: Num, digits = 3): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return MISSING;
  if (value === 0) return "0";
  const rounded = Number(value.toPrecision(digits));
  const decimals = Math.max(0, digits - 1 - Math.floor(Math.log10(Math.abs(rounded))));
  return formatNumber(rounded, decimals);
}

/** VIX index points, two decimals as quoted. */
export function formatVix(value: Num, { signed = false } = {}): string {
  return formatNumber(value, 2, { signed });
}

/** A probability cutoff or score; tiny values (the MLP high-case cutoff) switch to scientific notation. */
export function formatProbability(value: Num): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return MISSING;
  if (value !== 0 && Math.abs(value) < 0.0005) {
    const [mantissa, exponent] = value.toExponential(1).split("e");
    return `${mantissa} × 10${superscript(Number(exponent))}`;
  }
  return formatPercent(value, 2);
}

function superscript(exponent: number): string {
  const map: Record<string, string> = { "-": "⁻", "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹" };
  return String(exponent).split("").map((c) => map[c] ?? c).join("");
}

export function parts(day: string): { year: number; month: number; date: number } {
  const [year, month, date] = day.split("-").map(Number) as [number, number, number];
  return { year, month, date };
}

/** Day of week for a calendar date (0 = Sunday), computed without a local time zone. */
export function weekday(day: string): number {
  const { year, month, date } = parts(day);
  return new Date(Date.UTC(year, month - 1, date)).getUTCDay();
}

/** "Oct 16, 2026"; with weekday: "Fri, Oct 16, 2026". */
export function formatDate(day: string | null | undefined, { withWeekday = false, withYear = true } = {}): string {
  if (!day) return MISSING;
  const { year, month, date } = parts(day);
  const core = `${MONTHS[month - 1]} ${date}${withYear ? `, ${year}` : ""}`;
  return withWeekday ? `${WEEKDAYS[weekday(day)]}, ${core}` : core;
}

/** "Sep 21 – Oct 16, 2026" (the year once when shared). */
export function formatDateRange(start: string, end: string): string {
  const a = parts(start);
  const b = parts(end);
  if (a.year === b.year) return `${formatDate(start, { withYear: false })} – ${formatDate(end)}`;
  return `${formatDate(start)} – ${formatDate(end)}`;
}

/** An instant printed in UTC: "Dec 4, 2026, 08:21 UTC". */
export function formatUtc(iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return MISSING;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${MONTHS[at.getUTCMonth()]} ${at.getUTCDate()}, ${at.getUTCFullYear()}, ${pad(at.getUTCHours())}:${pad(at.getUTCMinutes())} UTC`;
}

/** Sessions as words: "1 session", "20 sessions". */
export function sessions(count: number): string {
  return `${formatNumber(count)} ${count === 1 ? "session" : "sessions"}`;
}
