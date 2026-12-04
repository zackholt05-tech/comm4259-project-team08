/**
 * Shared pieces in the Late Edition grammar: ruled section heads, notes
 * with bold leads (never alert boxes), the hatched "n.a." for missing
 * values, ink-underlined segment choices, postures as words, signed USD
 * with red only for a loss, and figures that set into place.
 */
import { useId, type ReactNode } from "react";

import { formatUsd } from "../lib/format.ts";
import type { Flag } from "../data/types.ts";

export function SectionHead({ id, title, unit, actions, level = 2 }: { id?: string; title: ReactNode; unit?: ReactNode; actions?: ReactNode; level?: 2 | 3 }) {
  const Heading = level === 2 ? "h2" : "h3";
  return (
    <div className={`cd-section-head${level === 3 ? " cd-section-head--minor" : ""}`}>
      <div className="cd-section-head__title">
        <Heading id={id}>{title}</Heading>
        {unit ? <span className="cd-unit">{unit}</span> : null}
      </div>
      {actions ? <div className="cd-section-head__actions">{actions}</div> : null}
    </div>
  );
}

/** A ruled section labelled by its head. */
export function Section({ title, unit, actions, children, className = "", level = 2, testId }: { title: ReactNode; unit?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; level?: 2 | 3; testId?: string }) {
  const id = useId();
  return (
    <section className={`cd-section ${className}`} aria-labelledby={id} data-testid={testId}>
      <SectionHead id={id} title={title} unit={unit} actions={actions} level={level} />
      <div className="cd-section__body">{children}</div>
    </section>
  );
}

export function Note({ lead, children, error = false, detail, role }: { lead: ReactNode; children?: ReactNode; error?: boolean; detail?: ReactNode; role?: "alert" | "status" }) {
  return (
    <p className={`cd-note${error ? " cd-note--error" : ""}`} role={role}>
      <span className="cd-note__lead">{lead}</span>
      {children}
      {detail ? <span className="cd-note__detail">{detail}</span> : null}
    </p>
  );
}

/** Missing is marked unavailable with its reason, never printed as zero. */
export function Unavailable({ reason, block = false }: { reason: ReactNode; block?: boolean }) {
  return (
    <span className={`cd-unavailable${block ? " cd-unavailable--block" : ""}`}>
      <span className="cd-unavailable__mark">n.a.</span>
      <span>{reason}</span>
    </span>
  );
}

export type Option<T extends string> = { value: T; label: ReactNode; disabled?: boolean; title?: string };

export function Segment<T extends string>({ label, options, value, onChange, hideLabel = false, testId }: { label: string; options: readonly Option<T>[]; value: T; onChange: (next: T) => void; hideLabel?: boolean; testId?: string }) {
  return (
    <div className="cd-segment" role="group" aria-label={label} data-testid={testId}>
      {hideLabel ? null : <span className="cd-segment__label" aria-hidden="true">{label}</span>}
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          disabled={option.disabled}
          title={option.title}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** Normal or Defensive, as text; Defensive is set heavier, never colored. */
export function Posture({ flag }: { flag: Flag }) {
  return <span className="cd-posture" data-posture={flag ? "defensive" : "normal"}>{flag ? "Defensive" : "Normal"}</span>;
}

/** Signed modeled USD; red only for a loss. */
/**
 * A USD figure. Red marks a modeled loss; pass `plain` for differences and
 * intervals, where a negative value is a gap between policies, not a loss.
 */
export function Usd({ value, signed = false, plain = false }: { value: number | null; signed?: boolean; plain?: boolean }) {
  const loss = !plain && value !== null && Number(value.toFixed(0)) < 0;
  return <span className={`cd-num${loss ? " cd-loss" : ""}`}>{formatUsd(value, { signed })}</span>;
}

/** A headline figure that sets into place when its value changes. */
export function SetFigure({ value, className = "" }: { value: string; className?: string }) {
  return <span key={value} className={`cd-set ${className}`}>{value}</span>;
}
