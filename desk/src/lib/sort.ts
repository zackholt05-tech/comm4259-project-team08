/**
 * Table sorting: a stable sort on one column's value where missing values
 * (null) always sort last, whichever the direction, and ties keep their
 * original order. Numbers compare numerically, text by locale.
 */
export type SortValue = number | string | null;
export type SortDir = "asc" | "desc";
export type SortState = { key: string; dir: SortDir } | null;

export function sortRows<R>(rows: readonly R[], value: (row: R) => SortValue, dir: SortDir): R[] {
  return rows
    .map((row, i) => ({ row, i, v: value(row) }))
    .sort((a, b) => {
      if (a.v === null || b.v === null) return a.v === b.v ? a.i - b.i : a.v === null ? 1 : -1;
      const c = typeof a.v === "number" && typeof b.v === "number" ? a.v - b.v : String(a.v).localeCompare(String(b.v));
      return (dir === "asc" ? c : -c) || a.i - b.i;
    })
    .map((entry) => entry.row);
}
