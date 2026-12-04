/**
 * Hash routing with all state in the URL, so every area, case, date and
 * filter can be bookmarked and shared: #/replay?case=high&date=2019-10-09.
 * Hash URLs need no server rewrites on a static host.
 *
 * The root (#/ or no hash) is the launch page; deep links to an area skip
 * it. Five dashboard areas (AREAS, shortcut keys 1–5 in that order); the old
 * paths #/brief and #/model still resolve to Desk and Models, and any other
 * unknown path shows the Desk with a note. Area changes push a history entry
 * and settle the workspace in a view transition; parameter changes (date,
 * filter, case) replace the entry.
 */
import { useMemo, useSyncExternalStore } from "react";

import { SCENARIOS, type Scenario } from "../data/types.ts";
import { withViewTransition } from "./motion.ts";

export const AREAS = ["desk", "replay", "models", "pnl", "methods"] as const;
export type Area = (typeof AREAS)[number];
export const VIEWS = ["launch", ...AREAS] as const;
export type View = (typeof VIEWS)[number];

export const VIEW_LABEL: Record<View, string> = { launch: "KARG Alpha", desk: "Desk", replay: "Replay", models: "Models", pnl: "P&L", methods: "Methods" };
const PATH: Record<View, string> = { launch: "/", desk: "/desk", replay: "/replay", models: "/models", pnl: "/pnl", methods: "/methods" };
/** Paths that resolve without being canonical: the first build's area names. */
const ALIASES: Record<string, View> = { "/brief": "desk", "/model": "models" };

/** Whether a hash is the launch page (the same test runs before first paint in index.html). */
export const isLaunchHash = (hash: string) => hashPath(hash) === "/";

export type Route = { view: View; known: boolean; params: URLSearchParams; scenario: Scenario };

const listeners = new Set<() => void>();
function notify() { for (const listener of listeners) listener(); }

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("hashchange", listener);
  window.addEventListener("popstate", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("hashchange", listener);
    window.removeEventListener("popstate", listener);
  };
}

const snapshot = () => window.location.hash;

/** The path part of a hash ("#/replay?date=…" → "/replay"); an empty hash is the root. */
export function hashPath(hash: string): string {
  return (hash.replace(/^#/, "") || "/").split("?")[0] || "/";
}

export function parseHash(hash: string): Route {
  const path = hashPath(hash);
  const query = (hash.replace(/^#/, "").split("?")[1]) ?? "";
  const view = ALIASES[path] ?? (Object.entries(PATH) as [View, string][]).find(([, p]) => p === path)?.[0];
  const params = new URLSearchParams(query);
  const requested = params.get("case");
  const scenario = (SCENARIOS as readonly string[]).includes(requested ?? "") ? (requested as Scenario) : "medium";
  return { view: view ?? "desk", known: Boolean(view), params, scenario };
}

export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, snapshot, () => "");
  return useMemo(() => parseHash(hash), [hash]);
}

/** Builds a hash URL; undefined values and the default case are left out. */
export function hrefFor(view: View, params: Record<string, string | undefined> = {}): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === "" || (key === "case" && value === "medium")) continue;
    query.set(key, value);
  }
  const text = query.toString();
  return `#${PATH[view]}${text ? `?${text}` : ""}`;
}

/** Moves to `href`: a new area pushes and settles the workspace; a parameter change replaces. */
export function navigate(href: string, { replace = false, settle = false }: { replace?: boolean; settle?: boolean } = {}) {
  if (href === window.location.hash) return;
  const apply = () => {
    if (replace) window.history.replaceState(null, "", href);
    else window.history.pushState(null, "", href);
    notify();
  };
  if (settle) withViewTransition(apply, { type: "cd-area", settle: true });
  else apply();
}

/** Updates some parameters of the current route in place. */
export function setParams(route: Route, changes: Record<string, string | undefined>) {
  const merged: Record<string, string | undefined> = Object.fromEntries(route.params.entries());
  Object.assign(merged, changes);
  navigate(hrefFor(route.view, merged), { replace: true });
}
