/**
 * Tabs (ARIA tab pattern): the selected tab is in the Tab order, the arrow
 * keys, Home and End move between tabs and select them. The caller renders
 * one panel with tabPanelProps.
 */
import type { KeyboardEvent, ReactNode } from "react";

export type TabOption<T extends string> = { value: T; label: ReactNode };

export const tabId = (base: string, value: string) => `${base}-tab-${value}`;
export const panelId = (base: string) => `${base}-panel`;

export function Tabs<T extends string>({ base, label, tabs, value, onChange }: { base: string; label: string; tabs: readonly TabOption<T>[]; value: T; onChange: (next: T) => void }) {
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const at = tabs.findIndex((t) => t.value === value);
    const moves: Record<string, number> = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: tabs.length - 1 };
    if (!(event.key in moves)) return;
    event.preventDefault();
    const next = tabs[((moves[event.key] as number) + tabs.length) % tabs.length];
    if (!next) return;
    onChange(next.value);
    document.getElementById(tabId(base, next.value))?.focus();
  };
  return (
    <div className="cd-segment cd-tabs" role="tablist" aria-label={label} onKeyDown={onKeyDown}>
      {tabs.map((tab) => (
        <button
          key={tab.value} type="button" role="tab" id={tabId(base, tab.value)} aria-selected={tab.value === value} aria-controls={panelId(base)}
          tabIndex={tab.value === value ? 0 : -1} onClick={() => onChange(tab.value)} data-testid={`tab-${tab.value}`}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

export function tabPanelProps(base: string, value: string) {
  return { role: "tabpanel", id: panelId(base), "aria-labelledby": tabId(base, value), tabIndex: 0 } as const;
}
