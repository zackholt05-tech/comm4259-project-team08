/**
 * Typed readers for untrusted JSON (the export manifest, model_run.json and
 * the staged snapshot). Each reader returns the value with its type or throws
 * an ExportError that names the exact path, so a malformed file is reported,
 * never coerced: a missing number is not turned into 0, and a wrong date is
 * not parsed as some other day.
 */
import { ExportError, isCalendarDate } from "./csv.ts";

export function fail(message: string): never {
  throw new ExportError(message);
}

export function check(condition: unknown, message: string): asserts condition {
  if (!condition) fail(message);
}

/** Relative closeness for values written with 10 significant digits. */
export function close(a: number, b: number, tolerance = 1e-9): boolean {
  return Math.abs(a - b) <= tolerance * Math.max(1, Math.abs(a), Math.abs(b));
}

export function record(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) fail(`${path}: expected an object`);
  return value as Record<string, unknown>;
}

export function has(value: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

export function text(value: unknown, path: string): string {
  if (typeof value !== "string" || value === "") fail(`${path}: expected text`);
  return value;
}

export function finite(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) fail(`${path}: expected a finite number`);
  return value;
}

export function nullableFinite(value: unknown, path: string): number | null {
  return value === null ? null : finite(value, path);
}

export function integer(value: unknown, path: string): number {
  const number = finite(value, path);
  check(Number.isInteger(number), `${path}: expected a whole number`);
  return number;
}

export function boolean(value: unknown, path: string): boolean {
  if (typeof value !== "boolean") fail(`${path}: expected true or false`);
  return value;
}

export function date(value: unknown, path: string): string {
  if (!isCalendarDate(value)) fail(`${path}: expected a YYYY-MM-DD date`);
  return value;
}

export function timestamp(value: unknown, path: string): string {
  const raw = text(value, path);
  check(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.test(raw) && !Number.isNaN(Date.parse(raw)), `${path}: expected an ISO 8601 time with a zone`);
  return raw;
}

export function sha256(value: unknown, path: string): string {
  const raw = text(value, path);
  check(/^[0-9a-f]{64}$/.test(raw), `${path}: expected a SHA-256 hex digest`);
  return raw;
}

export function literal<T extends string>(value: unknown, path: string, allowed: readonly T[]): T {
  if (typeof value !== "string" || !(allowed as readonly string[]).includes(value)) fail(`${path}: expected one of ${allowed.join(", ")}`);
  return value as T;
}

export function list<T>(value: unknown, path: string, item: (entry: unknown, path: string) => T): T[] {
  if (!Array.isArray(value)) fail(`${path}: expected a list`);
  return value.map((entry, index) => item(entry, `${path}[${index}]`));
}

export function flag(value: unknown, path: string): 0 | 1 {
  if (value !== 0 && value !== 1) fail(`${path}: expected 0 or 1`);
  return value;
}

/** Dates strictly ascending with no repeats. */
export function ascending(dates: readonly string[], path: string): void {
  for (let i = 1; i < dates.length; i += 1) {
    check((dates[i - 1] as string) < (dates[i] as string), `${path}: dates must rise without repeats (${dates[i - 1]} then ${dates[i]})`);
  }
}
