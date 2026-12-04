/**
 * DataTable: a ruled table whose column heads sort (click again to reverse;
 * aria-sort marks the sorted column) and whose rows can be selected. Missing
 * values sort last and read "n.a." with their reason. Each cell carries
 * data-col with its column key.
 *
 * Selection: the row head holds a button; one row is in the Tab order (the
 * focused or selected row), the arrow keys move between rows, Home and End
 * go to the ends, Page Up and Page Down ten rows, and Enter or Space selects.
 * In a scrolling table the selected row is kept in view.
 */
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent, type ReactNode } from "react";

import { sortRows, type SortDir, type SortState, type SortValue } from "../lib/sort.ts";
import { Unavailable } from "./ui.tsx";

export type Column<R> = {
  key: string;
  header: ReactNode;
  /** Sort value; null means missing and shows "n.a." with `missing` as its reason. */
  value?: (row: R) => SortValue;
  /** Cell content; defaults to the value as text. */
  cell?: (row: R) => ReactNode;
  numeric?: boolean;
  /** Sortable unless false; needs a value. */
  sortable?: boolean;
  /** Direction of the first click; numbers start descending, text ascending. */
  firstDir?: SortDir;
  className?: string;
  missing?: string;
};

export type ColumnGroup = { label: ReactNode; span: number; className?: string };

type Key = string | number;

type Props<R> = {
  rows: readonly R[];
  columns: readonly Column<R>[];
  rowKey: (row: R) => Key;
  caption: ReactNode;
  selected?: Key | null;
  onSelect?: (row: R) => void;
  defaultSort?: SortState;
  groups?: readonly ColumnGroup[];
  /** Extra attributes per row (data-date, data-emphasis, data-testid). */
  rowAttrs?: (row: R) => Record<string, string | undefined>;
  tableClass?: string;
  /** Scrolls inside a fixed-height region with sticky heads. */
  scroll?: boolean;
  regionLabel?: string;
  testId?: string;
};

function content<R>(column: Column<R>, row: R): ReactNode {
  const value = column.value ? column.value(row) : undefined;
  if (value === null) return <Unavailable reason={column.missing ?? "not available"} />;
  return column.cell ? column.cell(row) : value;
}

type RowProps<R> = { row: R; columns: readonly Column<R>[]; rowId: string; selected: boolean; tabbable: boolean; onSelect?: (row: R) => void; attrs?: Record<string, string | undefined> };

function RowImpl<R>({ row, columns, rowId, selected, tabbable, onSelect, attrs }: RowProps<R>) {
  return (
    <tr data-row={rowId} data-selected={selected ? "true" : undefined} {...attrs}>
      {columns.map((column, c) => {
        const className = [column.numeric ? "cd-num" : "", column.className ?? ""].join(" ").trim() || undefined;
        if (c > 0) return <td key={column.key} data-col={column.key} className={className}>{content(column, row)}</td>;
        return (
          <th key={column.key} scope="row" data-col={column.key} className={className}>
            {onSelect ? (
              <button type="button" className="cd-row-link" aria-pressed={selected} tabIndex={tabbable ? 0 : -1} onClick={() => onSelect(row)}>{content(column, row)}</button>
            ) : content(column, row)}
          </th>
        );
      })}
    </tr>
  );
}
const sameAttrs = (a?: Record<string, string | undefined>, b?: Record<string, string | undefined>) =>
  a === b || (a !== undefined && b !== undefined && Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => a[k] === b[k]));
const Row = memo(RowImpl, (a, b) =>
  a.row === b.row && a.columns === b.columns && a.rowId === b.rowId && a.selected === b.selected && a.tabbable === b.tabbable && a.onSelect === b.onSelect && sameAttrs(a.attrs, b.attrs),
) as typeof RowImpl;

const MOVES: Record<string, (at: number, last: number) => number> = {
  ArrowDown: (at, last) => Math.min(last, at + 1),
  ArrowUp: (at) => Math.max(0, at - 1),
  Home: () => 0,
  End: (_at, last) => last,
  PageDown: (at, last) => Math.min(last, at + 10),
  PageUp: (at) => Math.max(0, at - 10),
};

export function DataTable<R>({ rows, columns, rowKey, caption, selected = null, onSelect, defaultSort = null, groups, rowAttrs, tableClass = "", scroll = false, regionLabel, testId }: Props<R>) {
  const [sort, setSort] = useState<SortState>(defaultSort);
  const [focused, setFocused] = useState<string | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLTableSectionElement>(null);
  // Rows get one stable select callback that always calls the latest onSelect, so they re-render only when they change.
  const latest = useRef(onSelect);
  useLayoutEffect(() => { latest.current = onSelect; });
  const select = useCallback((row: R) => latest.current?.(row), []);

  const column = sort ? columns.find((c) => c.key === sort.key && c.value) : undefined;
  const ordered = useMemo(() => (sort && column?.value ? sortRows(rows, column.value, sort.dir) : [...rows]), [rows, column, sort]);
  const ids = useMemo(() => ordered.map((row) => String(rowKey(row))), [ordered, rowKey]);
  const selectedId = selected === null ? null : String(selected);
  const tabbable = focused !== null && ids.includes(focused) ? focused : selectedId !== null && ids.includes(selectedId) ? selectedId : ids[0];

  // Keep the selected row in view inside a scrolling table, without scrolling the page.
  useEffect(() => {
    const box = wrap.current;
    if (!scroll || !box || selectedId === null) return;
    const row = box.querySelector<HTMLTableRowElement>(`tbody tr[data-row="${CSS.escape(selectedId)}"]`);
    if (!row) return;
    const head = box.querySelector("thead")?.getBoundingClientRect().height ?? 0;
    const top = row.offsetTop - head;
    if (top < box.scrollTop || row.offsetTop + row.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = Math.max(0, top - 2 * row.offsetHeight);
  }, [scroll, selectedId, ordered]);

  const toggle = (next: Column<R>) => {
    setSort((current) => (current?.key === next.key
      ? { key: next.key, dir: current.dir === "asc" ? "desc" : "asc" }
      : { key: next.key, dir: next.firstDir ?? (next.numeric ? "desc" : "asc") }));
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTableSectionElement>) => {
    const move = MOVES[event.key];
    const from = event.target instanceof HTMLElement ? event.target.closest<HTMLTableRowElement>("tr[data-row]") : null;
    if (!move || !from || !onSelect || event.altKey || event.ctrlKey || event.metaKey) return;
    const rowsEl = body.current?.rows;
    if (!rowsEl) return;
    const at = Array.prototype.indexOf.call(rowsEl, from) as number;
    const target = rowsEl[move(at, rowsEl.length - 1)];
    const button = target?.querySelector<HTMLButtonElement>(".cd-row-link");
    if (!button) return;
    event.preventDefault();
    button.focus();
  };
  const onFocus = (event: FocusEvent<HTMLTableSectionElement>) => {
    const row = event.target.closest<HTMLTableRowElement>("tr[data-row]");
    if (row?.dataset.row !== undefined) setFocused(row.dataset.row);
  };

  const table = (
    <table className={`cd-table ${tableClass}`.trim()} data-testid={testId}>
      <caption>{caption}</caption>
      <thead>
        {groups ? (
          <tr className="cd-table__group">
            {groups.map((group, i) => <th key={i} scope="colgroup" colSpan={group.span} className={group.className}>{group.label}</th>)}
          </tr>
        ) : null}
        <tr>
          {columns.map((c) => {
            const active = sort?.key === c.key;
            const className = [c.numeric ? "cd-num" : "", c.className ?? ""].join(" ").trim() || undefined;
            const sortable = c.sortable !== false && Boolean(c.value);
            return (
              <th key={c.key} scope="col" data-col={c.key} className={className} aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}>
                {sortable ? (
                  <button type="button" className="cd-sort" data-active={active ? "true" : undefined} onClick={() => toggle(c)}>
                    {c.header}
                    <span className="cd-sort__mark" aria-hidden="true">{active ? (sort.dir === "asc" ? "▲" : "▼") : "↕"}</span>
                  </button>
                ) : c.header}
              </th>
            );
          })}
        </tr>
      </thead>
      <tbody ref={body} onKeyDown={onKeyDown} onFocus={onFocus}>
        {ordered.map((row, i) => {
          const id = ids[i] as string;
          return <Row key={id} row={row} columns={columns} rowId={id} selected={id === selectedId} tabbable={id === tabbable} attrs={rowAttrs?.(row)} onSelect={onSelect ? select : undefined} />;
        })}
      </tbody>
    </table>
  );

  return scroll ? (
    <div ref={wrap} className="cd-table-wrap cd-table-wrap--scroll" tabIndex={onSelect ? undefined : 0} role="region" aria-label={regionLabel}>{table}</div>
  ) : (
    <div ref={wrap} className="cd-table-wrap">{table}</div>
  );
}
