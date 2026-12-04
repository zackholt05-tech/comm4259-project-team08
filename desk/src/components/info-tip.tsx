/**
 * InfoTip: an ⓘ button that opens a short explanation in a native popover.
 * Light dismiss and Escape close it; it sits under its button (above it when
 * there is no room below) and stays inside the viewport while open. Used for
 * the one-line-per-section rule: the explanation moves here, out of the page.
 */
import { useEffect, useId, useRef, type ReactNode } from "react";

const GAP = 6;
const EDGE = 8;

export function InfoTip({ label, children, testId }: { label: string; children: ReactNode; testId?: string }) {
  const id = `cd-tip-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const trigger = useRef<HTMLButtonElement>(null);
  const tip = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const box = tip.current;
    const button = trigger.current;
    if (!box || !button) return;
    const place = (measured: boolean) => {
      const at = button.getBoundingClientRect();
      const width = measured ? box.offsetWidth : Math.min(300, window.innerWidth - 2 * EDGE);
      const left = Math.min(Math.max(EDGE, at.left + at.width / 2 - width / 2), window.innerWidth - width - EDGE);
      const below = at.bottom + GAP;
      const top = measured && below + box.offsetHeight > window.innerHeight - EDGE ? Math.max(EDGE, at.top - box.offsetHeight - GAP) : below;
      box.style.left = `${left}px`;
      box.style.top = `${top}px`;
    };
    const follow = () => place(true);
    const before = (event: Event) => { if ((event as ToggleEvent).newState === "open") place(false); };
    const toggled = (event: Event) => {
      if ((event as ToggleEvent).newState === "open") {
        place(true);
        window.addEventListener("scroll", follow, true);
        window.addEventListener("resize", follow);
      } else {
        window.removeEventListener("scroll", follow, true);
        window.removeEventListener("resize", follow);
      }
    };
    box.addEventListener("beforetoggle", before);
    box.addEventListener("toggle", toggled);
    return () => {
      box.removeEventListener("beforetoggle", before);
      box.removeEventListener("toggle", toggled);
      window.removeEventListener("scroll", follow, true);
      window.removeEventListener("resize", follow);
    };
  }, []);

  return (
    <>
      <button ref={trigger} type="button" className="cd-info" popoverTarget={id} aria-label={label} title={label} data-testid={testId}>
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
          <circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.25" />
          <path d="M8 7v4.5M8 4.6v.1" stroke="currentColor" strokeWidth="1.5" strokeLinecap="square" />
        </svg>
      </button>
      <div ref={tip} id={id} popover="auto" className="cd-tip">{children}</div>
    </>
  );
}
