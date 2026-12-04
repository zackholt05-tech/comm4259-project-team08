/**
 * DocumentTheme: writes the resolved theme, the density and the launch flag
 * onto <html> in a layout effect. The app renders it before the ground, so the ground's
 * own layout effect, which runs after it in the same commit, reads the new
 * ink (including inside a view transition's update). Renders nothing.
 */
import { useLayoutEffect } from "react";

import { applyDocument, type Density, type Theme, type ThemePreference } from "../../lib/display.ts";

export function DocumentTheme({ theme, preference, density, launch }: { theme: Theme; preference: ThemePreference; density: Density; launch: boolean }) {
  useLayoutEffect(() => applyDocument(theme, preference, density, launch), [theme, preference, density, launch]);
  return null;
}
