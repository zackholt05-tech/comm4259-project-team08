/**
 * Launch page (#/): the KARG Alpha title, then the business problem, the
 * modeling use case and the holdout result, then Continue to the dashboard.
 *
 * - Always Night over the moving ground; app.tsx forces both without touching
 *   the saved Display choices (reduced motion or no WebGL keep it still).
 * - Every statement and figure comes from launch.json, staged from the team's
 *   memo; only this page fetches it. The dashboard behind Continue stays
 *   validation-only.
 * - Continue is a link: Enter anywhere on the page also follows it. It opens
 *   the Desk (keeping the cost case) with a circle reveal from the button;
 *   Back returns here. If launch.json is missing or fails its checks, an alert
 *   replaces the three statements and Continue still works.
 */
import { useCallback, useEffect, useRef, useState, type CSSProperties, type MouseEvent } from "react";

import { KargWordmark } from "../components/brand/karg-wordmark.tsx";
import { loadLaunch, type LaunchData } from "../data/launch.ts";
import { formatDate, formatDateRange, formatNumber, formatUsd } from "../lib/format.ts";
import { revealFrom } from "../lib/motion.ts";
import { hrefFor, navigate, type Route } from "../lib/route.ts";

type LaunchState = { status: "loading" } | { status: "ready"; data: LaunchData } | { status: "error"; message: string };

const MODEL = { logistic: "logistic regression" } as const;
const BENCHMARK = { vix_rule: "the VIX rule" } as const;

let report: Promise<LaunchData> | null = null;
/** One request per page load; a failed request is retried the next time the page opens. */
function launchReport(): Promise<LaunchData> {
  report ??= loadLaunch().catch((error: unknown) => { report = null; throw error; });
  return report;
}

/** Zero-anchored bar: the interval as a bracket around the point, with $0 marked for reference. */
function IntervalBar({ holdout }: { holdout: LaunchData["holdout"] }) {
  const { ciLower: lower, ciUpper: upper, gainUsdPerDay: point } = holdout;
  const low = Math.min(0, lower);
  const high = Math.max(0, upper);
  const pad = (high - low) * 0.08;
  const at = (value: number) => `${(((value - (low - pad)) / (high - low + 2 * pad)) * 100).toFixed(2)}%`;
  const label = `${Math.round(holdout.confidence * 100)}% confidence interval: ${formatUsd(lower, { signed: true })} to ${formatUsd(upper, { signed: true })} per day, around ${formatUsd(point, { signed: true })}; $0 marked for reference.`;
  const span = { left: at(lower), right: `calc(100% - ${at(upper)})`, "--from": `${(((point - lower) / (upper - lower)) * 100).toFixed(2)}%` } as CSSProperties;
  return (
    <div className="cd-launch__ci" role="img" aria-label={label} data-testid="launch-interval">
      <span className="cd-launch__zero" style={{ left: at(0) }}><span>$0</span></span>
      <span className="cd-launch__span" style={span} />
      <span className="cd-launch__point" style={{ left: at(point) }} />
      <span className="cd-launch__tick cd-launch__tick--low" style={{ left: at(lower) }}>{formatUsd(lower, { signed: true })}</span>
      <span className="cd-launch__tick cd-launch__tick--mid" style={{ left: at(point) }}>{formatUsd(point, { signed: true })}</span>
      <span className="cd-launch__tick cd-launch__tick--high" style={{ left: at(upper) }}>{formatUsd(upper, { signed: true })}</span>
    </div>
  );
}

function Statements({ data }: { data: LaunchData }) {
  const h = data.holdout;
  const percent = Math.round(h.confidence * 100);
  return (
    <div className="cd-launch__grid">
      <section className="cd-launch__col" aria-labelledby="launch-problem">
        <h2 id="launch-problem" className="cd-launch__label">Business problem</h2>
        <p className="cd-launch__text" data-testid="launch-problem">{data.problem}</p>
      </section>
      <section className="cd-launch__col" aria-labelledby="launch-use">
        <h2 id="launch-use" className="cd-launch__label">Modeling use case</h2>
        <p className="cd-launch__text" data-testid="launch-use-case">{data.useCase}</p>
      </section>
      <section className="cd-launch__col cd-launch__col--result" aria-labelledby="launch-result" data-testid="launch-result">
        <h2 id="launch-result" className="cd-launch__label">Result · holdout test, scored once</h2>
        <p className="cd-launch__figure">
          <span className="cd-launch__gain" data-testid="launch-gain">{formatUsd(h.gainUsdPerDay, { signed: true })}</span>
          <span className="cd-launch__unit">per day in modeled P&amp;L over {BENCHMARK[h.benchmark]}</span>
        </p>
        <IntervalBar holdout={h} />
        <p className="cd-launch__text cd-launch__text--result" data-testid="launch-sentence">
          On a test of {formatNumber(h.sessions)} trading sessions ({formatDateRange(h.start, h.end)}), {MODEL[h.model]} added{" "}
          <strong>{formatUsd(h.gainUsdPerDay)} per day in modeled profit and loss (P&amp;L)</strong> over {BENCHMARK[h.benchmark]} under our {h.scenario} cost
          assumptions. The {percent}% confidence interval was{" "}
          <strong>{formatUsd(h.ciLower, { signed: true })} to {formatUsd(h.ciUpper, { signed: true })} per day</strong>.
        </p>
      </section>
    </div>
  );
}

export function LaunchView({ route }: { route: Route }) {
  const [state, setState] = useState<LaunchState>({ status: "loading" });
  const link = useRef<HTMLAnchorElement>(null);
  const leaving = useRef(false);
  const href = hrefFor("desk", { case: route.scenario });

  useEffect(() => {
    let current = true;
    launchReport().then(
      (data) => { if (current) setState({ status: "ready", data }); },
      (error: unknown) => { if (current) setState({ status: "error", message: error instanceof Error ? error.message : String(error) }); },
    );
    return () => { current = false; };
  }, []);

  const go = useCallback(() => {
    if (leaving.current) return;
    leaving.current = true;
    const update = () => navigate(href);
    if (link.current) revealFrom(link.current, update, "cd-launch");
    else update();
  }, [href]);

  // Enter anywhere on the page continues, unless a control has focus (it handles its own Enter).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Enter" || event.defaultPrevented || event.repeat || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest("a, button, input, select, textarea, summary, [contenteditable='true']")) return;
      event.preventDefault();
      go();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go]);

  const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    go();
  };

  const data = state.status === "ready" ? state.data : null;
  const years = data ? `, ${data.validation.start.slice(0, 4)}–${data.validation.end.slice(0, 4)}` : "";
  return (
    <div className="cd-launch" data-testid="view-launch">
      <header className="cd-launch__top">
        <p>S&amp;P 500 ETF · 4 p.m. ET quote posture</p>
        {data ? <p data-testid="launch-snapshot">Historical snapshot · data through {formatDate(data.snapshot.dataEnd)}</p> : null}
      </header>
      <main id="main" className="cd-launch__main">
        <h1 className="cd-launch__title">
          <span className="sr-only">KARG </span>
          <KargWordmark className="cd-launch__mark" />
          <i className="cd-launch__alpha">Alpha</i>
        </h1>
        <div className="cd-launch__rule" aria-hidden="true" />
        {state.status === "ready" ? <Statements data={state.data} />
          : state.status === "error" ? (
            <div className="cd-launch__error" role="alert" data-testid="launch-error">
              <p><b>The launch report is unavailable.</b> {state.message}</p>
              <p>The dashboard does not depend on it.</p>
            </div>
          )
          : <p className="cd-launch__loading" role="status">Loading the launch report…</p>}
      </main>
      <footer className="cd-launch__foot">
        <a ref={link} className="cd-launch__go" href={href} onClick={onClick} data-testid="launch-continue">
          Continue to dashboard <span aria-hidden="true">→</span>
        </a>
        <p className="cd-launch__note">Inside the dashboard, every performance figure is validation{years}.</p>
      </footer>
    </div>
  );
}
