/**
 * Motion helpers (Late Edition: ink arrives).
 *
 * - inkIn: a chart's plotted series are revealed left to right with a
 *   clip-path wipe; settleIn fades labels in as the line reaches them.
 * - Runs once per data identity (createArrivalGate), never on resize, theme
 *   change or hover. Web Animations with no fill, so the resting state is the
 *   fully drawn chart even if an animation never runs.
 * - withViewTransition applies a state change inside the View Transitions
 *   API (motion.css animates the workspace and the area rule).
 * - Everything is skipped under prefers-reduced-motion.
 */
import { flushSync } from "react-dom";

const INK_EASE = "cubic-bezier(0.16, 1, 0.3, 1)";
export const FULL_DRAW_MS = 760;
export const SHORT_DRAW_MS = 300;

export function prefersReducedMotion(): boolean {
  return typeof window === "undefined" || typeof window.matchMedia !== "function" || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Wipe plot layers in from the left. */
export function inkIn(targets: Iterable<Element>, duration: number): void {
  if (prefersReducedMotion()) return;
  for (const target of targets) {
    if (typeof (target as HTMLElement).animate !== "function") continue;
    (target as HTMLElement).animate([{ clipPath: "inset(-4px 100% -4px -4px)" }, { clipPath: "inset(-4px -4px -4px -4px)" }], { duration, easing: INK_EASE });
  }
}

/** Fade labels in (opacity only: SVG labels position themselves with attributes a CSS transform would override). */
export function settleIn(targets: Iterable<Element>, delay: number): void {
  if (prefersReducedMotion()) return;
  for (const target of targets) {
    if (typeof (target as HTMLElement).animate !== "function") continue;
    (target as HTMLElement).animate([{ opacity: 0 }, { opacity: 1 }], { duration: 240, delay, easing: INK_EASE, fill: "backwards" });
  }
}

export type Arrival = "full" | "short" | null;

/** Remembers which data identity last arrived: "full" the first time, "short" on a later change, null otherwise. */
export function createArrivalGate() {
  let last: string | null = null;
  return (identity: string): Arrival => {
    if (identity === last) return null;
    const first = last === null;
    last = identity;
    return first ? "full" : "short";
  };
}

/** Ink a chart's series layers and settle its labels for one arrival. */
export function playArrival(arrival: Arrival, root: Element | null): void {
  if (!arrival || !root) return;
  const duration = arrival === "full" ? FULL_DRAW_MS : SHORT_DRAW_MS;
  inkIn(root.querySelectorAll("[data-ink]"), duration);
  settleIn(root.querySelectorAll("[data-settle]"), Math.round(duration * 0.7));
}

let applying = false;
let settleToken = 0;

/**
 * Apply `update` inside a view transition (null when it simply ran). `settle`
 * names the workspace for this transition only, so it fades and rises in.
 */
export function withViewTransition(update: () => void, { type, settle = false }: { type: string; settle?: boolean }): ViewTransition | null {
  if (applying || typeof document === "undefined" || typeof document.startViewTransition !== "function" || prefersReducedMotion()) {
    update();
    return null;
  }
  const root = document.documentElement;
  const run = () => {
    applying = true;
    try { flushSync(update); } finally { applying = false; }
  };
  const token = settle ? ++settleToken : 0;
  if (settle) root.dataset.cdSettle = "true";
  let transition: ViewTransition;
  try { transition = document.startViewTransition({ update: run, types: [type] }); }
  catch { transition = document.startViewTransition(run); }
  transition.finished.catch(() => {}).finally(() => { if (settle && token === settleToken) delete root.dataset.cdSettle; });
  return transition;
}

const REVEAL_MS = 520;
const REVEAL_EASE = "cubic-bezier(0.16, 1, 0.3, 1)";
let revealOrigin: { x: number; y: number; at: number } | null = null;

/** Where the latest circle reveal started, if within `within` ms (the ground's ring rides out from the same point). */
export function recentRevealOrigin(within = 600): { x: number; y: number } | null {
  return revealOrigin && performance.now() - revealOrigin.at < within ? revealOrigin : null;
}

/**
 * Applies `update` with the new state revealed by a circle growing from the
 * centre of `origin` (View Transitions). Used by the Night/Day toggle and by
 * the launch page's Continue. Without view-transition types, or under reduced
 * motion, the change simply applies.
 */
export function revealFrom(origin: Element, update: () => void, type: "cd-theme" | "cd-launch"): void {
  const box = origin.getBoundingClientRect();
  const x = box.left + box.width / 2;
  const y = box.top + box.height / 2;
  revealOrigin = { x, y, at: performance.now() };
  if (!supportsTransitionTypes()) { update(); return; }
  const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
  withViewTransition(update, { type })?.ready
    .then(() => {
      document.documentElement.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${Math.ceil(radius)}px at ${x}px ${y}px)`] },
        { duration: REVEAL_MS, easing: REVEAL_EASE, pseudoElement: "::view-transition-new(root)" },
      );
    })
    .catch(() => {});
}

/** Whether this browser scopes view-transition CSS by type (needed for the theme reveal). */
export function supportsTransitionTypes(): boolean {
  return typeof CSS !== "undefined" && typeof CSS.supports === "function" && CSS.supports("selector(:active-view-transition-type(cd-theme))");
}
