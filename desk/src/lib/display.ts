/**
 * Display preferences, stored per browser:
 * - Theme: "system" (follow the OS), "dark" (Night) or "light" (Day). The
 *   resolved theme is written to <html data-theme> before first paint by the
 *   inline script in index.html; this module keeps it in sync afterwards.
 * - Background: "moving" (WebGL dither), "still" (drawn once) or "off".
 *   Reduced motion or missing WebGL always yield a still ground.
 * - Density: "compact" (the default), "comfortable" or "spacious": larger
 *   type, looser spacing and line height in the workspace only (.cd-main;
 *   tokens.css holds the same multipliers as DENSITY_SCALE). The masthead,
 *   status line, bottom bar and launch page stay compact, and at 700 px or
 *   narrower Spacious is capped at Comfortable.
 * If storage is unavailable, a choice holds for the page. The launch page
 * forces Night without touching the stored choice (useDisplay's `forced`);
 * applyDocument writes the result onto <html>.
 */
import { useCallback, useSyncExternalStore } from "react";

export type ThemePreference = "system" | "dark" | "light";
export type Theme = "dark" | "light";
export type Ground = "moving" | "still" | "off";
export type Density = "compact" | "comfortable" | "spacious";
export type DensityScale = { text: number; space: number; lead: number };

export const THEME_KEY = "closing-desk-theme";
export const GROUND_KEY = "closing-desk-ground";
export const DENSITY_KEY = "closing-desk-density";
const CHANGE = "closing-desk-display";
const LIGHT_QUERY = "(prefers-color-scheme: light)";
const REDUCE_QUERY = "(prefers-reduced-motion: reduce)";
/** At this width and below, Spacious is capped at Comfortable (also in tokens.css). */
export const NARROW_QUERY = "(max-width: 700px)";

/** Multipliers for type size, spacing and line height in the workspace; tokens.css must match. */
export const DENSITY_SCALE: Record<Density, DensityScale> = {
  compact: { text: 1, space: 1, lead: 1 },
  comfortable: { text: 1.07, space: 1.25, lead: 1.05 },
  spacious: { text: 1.14, space: 1.5, lead: 1.1 },
};

const memory: { theme: ThemePreference; ground: Ground; density: Density } = { theme: "system", ground: "moving", density: "compact" };

function read(key: string): string | null {
  try { return window.localStorage.getItem(key); } catch { return null; }
}

function write(key: string, value: string | null) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch { /* storage unavailable: memory carries the choice for this page */ }
  window.dispatchEvent(new Event(CHANGE));
}

export function parseTheme(value: string | null): ThemePreference {
  return value === "dark" || value === "light" ? value : "system";
}

export function parseGround(value: string | null): Ground {
  return value === "still" || value === "off" ? value : "moving";
}

export function parseDensity(value: string | null): Density {
  return value === "comfortable" || value === "spacious" ? value : "compact";
}

/** The multipliers in effect: Spacious is capped at Comfortable on narrow screens. */
export function densityScale(density: Density, narrow: boolean): DensityScale {
  return DENSITY_SCALE[narrow && density === "spacious" ? "comfortable" : density];
}

function subscribe(onChange: () => void) {
  const light = window.matchMedia(LIGHT_QUERY);
  const reduce = window.matchMedia(REDUCE_QUERY);
  window.addEventListener(CHANGE, onChange);
  window.addEventListener("storage", onChange);
  light.addEventListener("change", onChange);
  reduce.addEventListener("change", onChange);
  return () => {
    window.removeEventListener(CHANGE, onChange);
    window.removeEventListener("storage", onChange);
    light.removeEventListener("change", onChange);
    reduce.removeEventListener("change", onChange);
  };
}

const readThemePreference = () => (read(THEME_KEY) === null ? memory.theme : parseTheme(read(THEME_KEY)));
const readGround = () => (read(GROUND_KEY) === null ? memory.ground : parseGround(read(GROUND_KEY)));
const readDensity = () => (read(DENSITY_KEY) === null ? memory.density : parseDensity(read(DENSITY_KEY)));
const readNarrow = () => window.matchMedia(NARROW_QUERY).matches;

function subscribeNarrow(onChange: () => void) {
  const narrow = window.matchMedia(NARROW_QUERY);
  narrow.addEventListener("change", onChange);
  return () => narrow.removeEventListener("change", onChange);
}
const readLight = () => window.matchMedia(LIGHT_QUERY).matches;
const readReduce = () => window.matchMedia(REDUCE_QUERY).matches;

function applyTheme(theme: Theme, preference: ThemePreference) {
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.dataset.themePreference = preference;
  root.style.colorScheme = theme;
}

/** Writes the resolved theme, the density and the launch flag onto <html> (shell/document-theme.tsx calls it in a layout effect). */
export function applyDocument(theme: Theme, preference: ThemePreference, density: Density, launch: boolean) {
  const root = document.documentElement;
  if (root.dataset.theme !== theme || root.dataset.themePreference !== preference) applyTheme(theme, preference);
  if (root.dataset.density !== density) root.dataset.density = density;
  root.toggleAttribute("data-launch", launch);
}

/** Display state; `forced` overrides the theme (the launch page is always Night) without changing what is stored. */
export function useDisplay({ forced = null }: { forced?: Theme | null } = {}) {
  const preference = useSyncExternalStore(subscribe, readThemePreference, () => "system" as ThemePreference);
  const systemLight = useSyncExternalStore(subscribe, readLight, () => false);
  const ground = useSyncExternalStore(subscribe, readGround, () => "moving" as Ground);
  const density = useSyncExternalStore(subscribe, readDensity, () => "compact" as Density);
  const reduced = useSyncExternalStore(subscribe, readReduce, () => false);
  const theme: Theme = forced ?? (preference === "system" ? (systemLight ? "light" : "dark") : preference);

  const setPreference = useCallback((next: ThemePreference) => {
    memory.theme = next;
    const resolved: Theme = next === "system" ? (readLight() ? "light" : "dark") : next;
    applyTheme(resolved, next);
    write(THEME_KEY, next === "system" ? null : next);
  }, []);
  const setGround = useCallback((next: Ground) => {
    memory.ground = next;
    write(GROUND_KEY, next === "moving" ? null : next);
  }, []);
  const setDensity = useCallback((next: Density) => {
    memory.density = next;
    document.documentElement.dataset.density = next;
    write(DENSITY_KEY, next === "compact" ? null : next);
  }, []);
  return { preference, theme, setPreference, ground, setGround, density, setDensity, reduced };
}

/** The density multipliers in effect, for charts that size text and space in script (charts/frame.tsx). */
export function useDensityScale(): DensityScale {
  const density = useSyncExternalStore(subscribe, readDensity, () => "compact" as Density);
  const narrow = useSyncExternalStore(subscribeNarrow, readNarrow, () => false);
  return densityScale(density, narrow);
}
