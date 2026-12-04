/**
 * Masthead: the KARG Alpha nameplate, the five areas (current in red), the
 * snapshot date, the Display menu and the Night/Day toggle, over a double
 * rule. Below 700 px the areas move to a fixed bottom bar (BottomBar).
 */
import type { MouseEvent } from "react";

import type { DeskData } from "../../data/types.ts";
import type { Density, Ground, Theme, ThemePreference } from "../../lib/display.ts";
import { formatDate } from "../../lib/format.ts";
import { revealFrom } from "../../lib/motion.ts";
import { AREAS, hrefFor, navigate, VIEW_LABEL, type Area, type Route } from "../../lib/route.ts";
import { KargWordmark } from "../brand/karg-wordmark.tsx";
import { Segment } from "../ui.tsx";
import { ThemeToggle } from "./theme-toggle.tsx";

/** Area links keep the cost case and settle the workspace; modified clicks open normally. */
export function areaClick(event: MouseEvent<HTMLAnchorElement>, href: string) {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  navigate(href, { settle: true });
}

/** The nameplate returns to the launch page, revealed in a circle from the nameplate. */
export function launchClick(event: MouseEvent<HTMLAnchorElement>, href: string) {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  revealFrom(event.currentTarget, () => navigate(href), "cd-launch");
}

function AreaLinks({ route, className, label }: { route: Route; className: string; label: string }) {
  return (
    <ul className={className} aria-label={label}>
      {AREAS.map((area: Area) => {
        const href = hrefFor(area, { case: route.scenario });
        return (
          <li key={area}>
            <a href={href} aria-current={route.view === area ? "page" : undefined} onClick={(event) => areaClick(event, href)}>
              {VIEW_LABEL[area]}
            </a>
          </li>
        );
      })}
    </ul>
  );
}

type DisplayProps = {
  preference: ThemePreference; setPreference: (next: ThemePreference) => void; ground: Ground; setGround: (next: Ground) => void;
  density: Density; setDensity: (next: Density) => void; reduced: boolean; onHelp: () => void;
};

function DisplayMenu({ preference, setPreference, ground, setGround, density, setDensity, reduced, onHelp }: DisplayProps) {
  const showHelp = () => {
    document.getElementById("cd-display")?.hidePopover();
    onHelp();
  };
  return (
    <>
      <button type="button" className="cd-btn cd-btn--sm" popoverTarget="cd-display" aria-haspopup="dialog">Display</button>
      <div id="cd-display" popover="auto" className="cd-menu" role="dialog" aria-label="Display settings">
        <Segment<ThemePreference>
          label="Theme"
          value={preference}
          onChange={setPreference}
          options={[{ value: "system", label: "System" }, { value: "dark", label: "Night" }, { value: "light", label: "Day" }]}
        />
        <Segment<Ground>
          label="Background"
          value={ground}
          onChange={setGround}
          options={[{ value: "moving", label: "Moving" }, { value: "still", label: "Still" }, { value: "off", label: "Off" }]}
        />
        <p>{reduced ? "Reduced motion is on, so the background stays still." : "The background stays still under reduced motion or without WebGL."}</p>
        <Segment<Density>
          label="Density"
          value={density}
          onChange={setDensity}
          testId="density-control"
          options={[{ value: "compact", label: "Compact" }, { value: "comfortable", label: "Comfortable" }, { value: "spacious", label: "Spacious" }]}
        />
        <p>Larger type and more room in the workspace; Spacious holds at Comfortable on narrow screens.</p>
        <button type="button" className="cd-btn cd-btn--sm cd-menu__keys" onClick={showHelp} data-testid="open-shortcuts">
          Keyboard shortcuts <kbd className="cd-kbd">?</kbd>
        </button>
      </div>
    </>
  );
}

/** The nameplate: the KARG mark (decorative) and an italic "Alpha"; the link carries the name. */
export function Nameplate({ href, onClick }: { href: string; onClick: (event: MouseEvent<HTMLAnchorElement>) => void }) {
  return (
    <a className="cd-wordmark" href={href} aria-label="KARG Alpha" onClick={onClick}>
      <KargWordmark className="cd-wordmark__mark" />
      <i aria-hidden="true">Alpha</i>
    </a>
  );
}

export function Masthead({ route, data, theme, ...display }: { route: Route; data: DeskData | null; theme: Theme } & DisplayProps) {
  const home = hrefFor("launch", { case: route.scenario });
  return (
    <header className="cd-masthead">
      <Nameplate href={home} onClick={(event) => launchClick(event, home)} />
      <nav aria-label="Areas" className="cd-areas-nav">
        <AreaLinks route={route} className="cd-areas" label="Areas" />
      </nav>
      <div className="cd-masthead__end">
        {data ? (
          <span className="cd-masthead__snapshot">
            <b>Historical snapshot</b> · market data through {formatDate(data.snapshot.dataEnd)}
          </span>
        ) : null}
        <DisplayMenu {...display} />
        <ThemeToggle theme={theme} setPreference={display.setPreference} />
      </div>
    </header>
  );
}

export function BottomBar({ route }: { route: Route }) {
  return (
    <nav aria-label="Areas (bottom bar)">
      <AreaLinks route={route} className="cd-bottombar" label="Areas" />
    </nav>
  );
}
