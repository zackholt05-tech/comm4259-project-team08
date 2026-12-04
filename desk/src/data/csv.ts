/**
 * Minimal CSV reader for the dashboard exports (comma separated, header row,
 * double-quoted fields with "" escapes, LF or CRLF line ends). Typed cell
 * readers name the file, row and column in every error, so a schema change in
 * an export stops the stage with a message that says exactly what moved.
 */

export class ExportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ExportError";
  }
}

export type Table = { file: string; header: string[]; rows: string[][] };

function splitRecords(text: string): string[][] {
  const records: string[][] = [];
  let field = "";
  let record: string[] = [];
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { field += '"'; i += 1; }
      else if (char === '"') quoted = false;
      else field += char;
      continue;
    }
    if (char === '"') quoted = true;
    else if (char === ",") { record.push(field); field = ""; }
    else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i += 1;
      record.push(field);
      records.push(record);
      record = [];
      field = "";
    } else field += char;
  }
  if (quoted) throw new ExportError("CSV ends inside a quoted field");
  if (field !== "" || record.length) { record.push(field); records.push(record); }
  return records;
}

/** Parses a CSV and checks its header against the expected columns, in order. */
export function parseCsv(file: string, text: string, expected: readonly string[]): Table {
  const [header, ...rows] = splitRecords(text);
  if (!header) throw new ExportError(`${file}: empty file`);
  if (header.join(",") !== expected.join(",")) {
    throw new ExportError(`${file}: columns changed. Expected ${expected.join(", ")}; found ${header.join(", ")}`);
  }
  rows.forEach((row, index) => {
    if (row.length !== header.length) throw new ExportError(`${file}: row ${index + 2} has ${row.length} fields, expected ${header.length}`);
  });
  return { file, header, rows };
}

/** Cell access by column name with typed conversion and a precise error on bad input. */
export function cells(table: Table, row: string[], index: number) {
  const at = (column: string) => {
    const position = table.header.indexOf(column);
    if (position < 0) throw new ExportError(`${table.file}: no column ${column}`);
    return row[position] ?? "";
  };
  const fail = (column: string, why: string): never => {
    throw new ExportError(`${table.file}: row ${index + 2}, ${column}: ${why} (found "${at(column)}")`);
  };
  return {
    text(column: string): string {
      return at(column);
    },
    /** A finite number; an empty cell is an error. */
    number(column: string): number {
      const raw = at(column).trim();
      const value = raw === "" ? NaN : Number(raw);
      return Number.isFinite(value) ? value : fail(column, "not a finite number");
    },
    /** A finite number or null for an empty cell (missing stays missing, never 0). */
    optionalNumber(column: string): number | null {
      const raw = at(column).trim();
      if (raw === "") return null;
      const value = Number(raw);
      return Number.isFinite(value) ? value : fail(column, "not a finite number");
    },
    integer(column: string): number {
      const raw = at(column).trim();
      return /^-?\d+$/.test(raw) ? Number(raw) : fail(column, "not an integer");
    },
    flag(column: string): 0 | 1 {
      const raw = at(column).trim();
      return raw === "0" ? 0 : raw === "1" ? 1 : fail(column, "not 0 or 1");
    },
    bool(column: string): boolean {
      const raw = at(column).trim();
      return raw === "True" ? true : raw === "False" ? false : fail(column, "not True or False");
    },
    date(column: string): string {
      const raw = at(column).trim();
      return isCalendarDate(raw) ? raw : fail(column, "not a YYYY-MM-DD date");
    },
    oneOf<T extends string>(column: string, allowed: readonly T[]): T {
      const raw = at(column).trim();
      return (allowed as readonly string[]).includes(raw) ? (raw as T) : fail(column, `not one of ${allowed.join(", ")}`);
    },
  };
}

/** True for a real calendar date written YYYY-MM-DD. */
export function isCalendarDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number) as [number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}
