/**
 * Models › curves: ROC and precision–recall for one scored policy (ink)
 * against a comparison (dashed: the VIX rule, or logistic when the VIX rule
 * is selected), with each frozen operating point; "Show all models" adds the
 * rest as faint context. Below, the exported paired AUC differences.
 */
import { useMemo, useState } from "react";

import { CurveChart, type CurveSeries } from "../components/charts/curve-chart.tsx";
import { Swatch } from "../components/charts/frame.tsx";
import { Section } from "../components/ui.tsx";
import { POLICY_LABEL, scoresFor } from "../data/derive.ts";
import { atCutoff, prCurve, rocCurve } from "../data/metrics.ts";
import { SCORED, type DeskData, type Scenario, type ScoredPolicy } from "../data/types.ts";
import { formatNumber, formatPercent } from "../lib/format.ts";

export function Curves({ data, scenario, policy }: { data: DeskData; scenario: Scenario; policy: ScoredPolicy }) {
  const [all, setAll] = useState(false);
  const labels = data.validation.label;
  const comparison: ScoredPolicy = policy === "vix_rule" ? "logistic" : "vix_rule";
  const curves = useMemo(() => SCORED.map((p) => {
    const scores = scoresFor(data, p) as number[];
    const at = atCutoff(scores, labels, data.scenarios[scenario].payoff, data.thresholds[scenario][p] as number);
    return { policy: p, roc: rocCurve(scores, labels), pr: prCurve(scores, labels), at };
  }), [data, labels, scenario]);
  const prevalence = labels.reduce<number>((a, b) => a + b, 0) / labels.length;

  const series = (kind: "roc" | "pr"): CurveSeries[] => curves
    .filter((c) => all || c.policy === policy || c.policy === comparison)
    .map((c) => ({
      key: c.policy, label: POLICY_LABEL[c.policy], points: c[kind],
      style: c.policy === policy ? "ink" : c.policy === comparison ? "dash" : "faint",
      operating: kind === "roc" ? { x: c.at.fp / (c.at.fp + c.at.tn), y: c.at.recall } : c.at.precision === null ? null : { x: c.at.recall, y: c.at.precision },
    }));
  const auc = data.aucIntervals.filter((r) => r.blockLength === 20);
  const others = SCORED.filter((p) => p !== policy && p !== comparison);

  return (
    <div className="cd-lab-curves" data-testid="curves">
      <div className="cd-chart__controls">
        <ul className="cd-chart__legend">
          <li><Swatch style="ink" /> {POLICY_LABEL[policy]}</li>
          <li><Swatch style="ink-dash" /> {POLICY_LABEL[comparison]}</li>
          {all ? <li><Swatch style="grey" /> {others.map((p) => POLICY_LABEL[p]).join(", ")}</li> : null}
          <li><svg width="10" height="10" aria-hidden="true"><rect x="1.5" y="1.5" width="7" height="7" fill="rgb(var(--c-ink))" /></svg> Frozen cutoff</li>
        </ul>
        <label className="cd-check"><input type="checkbox" checked={all} onChange={(event) => setAll(event.currentTarget.checked)} data-testid="curves-all" /> Show all models</label>
      </div>
      <div className="cd-columns">
        <CurveChart kind="roc" series={series("roc")} baseline={null} identity={`roc-${policy}-${all}`} testId="roc-chart"
          label={`ROC curves: share of high-volatility sessions caught against share of calm sessions quoted defensively, for ${POLICY_LABEL[policy]} and ${POLICY_LABEL[comparison]}${all ? " and the other models" : ""}.`} />
        <CurveChart kind="pr" series={series("pr")} baseline={prevalence} identity={`pr-${policy}-${all}`} testId="pr-chart"
          label={`Precision–recall curves for ${POLICY_LABEL[policy]} and ${POLICY_LABEL[comparison]}${all ? " and the other models" : ""}; the reference line is the ${formatPercent(prevalence, 1)} share of sessions followed by high volatility.`} />
      </div>
      <p className="cd-meta">Curves rank sessions by score and ignore costs; the squares are where each frozen cutoff sits in this cost case. ROC AUC and average precision are in the table above, as exported.</p>
      <Section level={3} title="Paired ROC AUC difference" unit="Logistic minus each benchmark · 20-session blocks" testId="auc-gap">
        <div className="cd-table-wrap">
          <table className="cd-table cd-table--compact cd-table--fit" data-testid="auc-gap-table">
            <caption>{auc[0] ? `Method: ${auc[0].method}; ${Math.round(auc[0].confidence * 100)}% interval.` : "Paired AUC differences."}</caption>
            <thead><tr><th scope="col">Benchmark</th><th scope="col" className="cd-num">Difference</th><th scope="col" className="cd-num">Interval</th><th scope="col">Includes zero</th></tr></thead>
            <tbody>
              {auc.map((r) => (
                <tr key={r.benchmark}>
                  <th scope="row">{POLICY_LABEL[r.benchmark]}</th>
                  <td className="cd-num">{formatNumber(r.point, 3, { signed: true })}</td>
                  <td className="cd-num">{formatNumber(r.lower, 3, { signed: true })} to {formatNumber(r.upper, 3, { signed: true })}</td>
                  <td>{r.includesZero ? "Yes" : "No"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
    </div>
  );
}
