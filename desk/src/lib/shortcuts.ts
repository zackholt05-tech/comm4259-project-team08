/**
 * Keyboard shortcuts in the dashboard (not on the launch page):
 * 1–5 open the five areas, [ and ] step to the previous or next session in
 * the area that registered a stepper (Desk, Replay), ? opens the shortcut
 * sheet. They are ignored with Ctrl, Alt or Meta held, while typing in a
 * field or moving a slider, and while a menu, note or dialog is open.
 * Keys are read as typed (event.key), so Shift and keyboard layout are
 * respected: ? is whatever key types "?".
 */
import { useEffect, useLayoutEffect, useRef } from "react";

import { AREAS, hrefFor, navigate, type Route } from "./route.ts";

type Stepper = { current: (direction: -1 | 1) => void };
const steppers = new Set<Stepper>();

/** Registers this area's [ and ] handler while it is mounted; the latest one wins. */
export function useStepKeys(step: (direction: -1 | 1) => void) {
  const ref = useRef(step);
  useLayoutEffect(() => { ref.current = step; });
  useEffect(() => {
    const entry: Stepper = ref;
    steppers.add(entry);
    return () => { steppers.delete(entry); };
  }, []);
}

const FIELD = "input, select, textarea, [contenteditable=''], [contenteditable='true'], [role='slider']";

function blocked(event: KeyboardEvent): boolean {
  if (event.defaultPrevented || event.repeat || event.ctrlKey || event.altKey || event.metaKey || event.isComposing) return true;
  if (event.target instanceof Element && event.target.closest(FIELD)) return true;
  try {
    return document.querySelector(":popover-open, dialog[open]") !== null;
  } catch {
    return document.querySelector("dialog[open]") !== null;
  }
}

export function useShortcuts({ route, enabled, onHelp }: { route: Route; enabled: boolean; onHelp: () => void }) {
  const state = useRef({ route, onHelp });
  useLayoutEffect(() => { state.current = { route, onHelp }; });
  useEffect(() => {
    if (!enabled) return;
    const onKey = (event: KeyboardEvent) => {
      if (blocked(event)) return;
      const area = /^[1-5]$/.test(event.key) ? AREAS[Number(event.key) - 1] : undefined;
      if (area) {
        event.preventDefault();
        navigate(hrefFor(area, { case: state.current.route.scenario }), { settle: true });
      } else if (event.key === "[" || event.key === "]") {
        const stepper = [...steppers].at(-1);
        if (!stepper) return;
        event.preventDefault();
        stepper.current(event.key === "[" ? -1 : 1);
      } else if (event.key === "?") {
        event.preventDefault();
        state.current.onHelp();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled]);
}
