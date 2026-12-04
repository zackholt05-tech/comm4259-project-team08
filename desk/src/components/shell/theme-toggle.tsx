/**
 * ThemeToggle: the masthead's Night/Day button. The new theme is revealed by
 * a circle growing from the button (View Transitions); the icon turns
 * between a crescent and a sun. The button names the action; the Display
 * menu keeps the full System / Night / Day choice. Without view-transition
 * types, or under reduced motion, the theme simply switches.
 */
import { useId } from "react";

import type { Theme, ThemePreference } from "../../lib/display.ts";
import { revealFrom } from "../../lib/motion.ts";

export function ThemeToggle({ theme, setPreference }: { theme: Theme; setPreference: (next: ThemePreference) => void }) {
  const mask = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const next: Theme = theme === "dark" ? "light" : "dark";
  const label = next === "light" ? "Switch to day theme" : "Switch to night theme";

  const toggle = (button: HTMLButtonElement) => revealFrom(button, () => setPreference(next), "cd-theme");

  return (
    <button type="button" className="cd-theme-toggle" aria-label={label} title={label} data-showing={theme} onClick={(event) => toggle(event.currentTarget)}>
      <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <mask id={`${mask}-bite`}>
          <rect width="24" height="24" fill="white" />
          <circle className="cd-theme-toggle__bite" cx="17" cy="7" r="7" fill="black" />
        </mask>
        <circle className="cd-theme-toggle__body" cx="12" cy="12" r="7.5" fill="currentColor" mask={`url(#${mask}-bite)`} />
        <g className="cd-theme-toggle__rays" stroke="currentColor" strokeWidth="1.5" strokeLinecap="square">
          <path d="M12 1.5v2.5M12 20v2.5M1.5 12H4M20 12h2.5M4.6 4.6l1.8 1.8M17.6 17.6l1.8 1.8M4.6 19.4l1.8-1.8M17.6 6.4l1.8-1.8" />
        </g>
      </svg>
    </button>
  );
}
