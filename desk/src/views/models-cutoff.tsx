/**
 * Models › cutoff lab: a validation-only what-if for one scored policy. The
 * slider steps through every distinct validation score (and the frozen
 * cutoff), so each step changes at least one session; dragging on the
 * histogram moves the same cutoff. The confusion matrix, P&L, precision and
 * recall follow. Nothing here changes the shadow policy, the Desk or the
 * signal sessions, and a moved cutoff has no interval: the exported interval
 * belongs to the frozen cutoff alone. No point is singled out.
 */
import { useId, useMemo, useState } from "react";

import { ConfusionMatrix } from "../components/charts/confusion.tsx";
import { ScoreHistogram } from "../components/charts/score-histogram.tsx";
import { ShareChart } from "../components/charts/share-chart.tsx";
import { Note, Unavailable, Usd } from "../components/ui.tsx";
import { POLICY_LABEL, scoresFor } from "../data/derive.ts";
import { formatScore } from "../data/lab.ts";
import { cutoffSteps, sweep, type CutoffResult } from "../data/metrics.ts";
import type { DeskData, Scenario, ScoredPolicy } from "../data/types.ts";
import { formatDate, formatPercent } from "../lib/format.ts";

export function CutoffLab({ data, scenario, policy }: { data: DeskData; scenario: Scenario; policy: ScoredPolicy }) {
  const scores = scoresFor(data, policy) as number[];
  const labels = data.validation.label;
  const payoff = data.scenarios[scenario].payoff;
  const frozen = data.thresholds[scenario][policy] as number;
  const steps = useMemo(() => cutoffSteps(scores, frozen), [scores, frozen]);
  const results = useMemo(() => sweep(scores, labels, payoff, steps), [scores, labels, payoff, steps]);
  const frozenIndex = steps.indexOf(frozen);
  const [index, setIndex] = useState<number | null>(null);
  const id = useId();

  const at = index ?? frozenIndex;
  const cutoff = steps[at] as number;
  const current = results[at] as CutoffResult;
  const base = results[frozenIndex] as CutoffResult;
  const moved = at !== frozenIndex;
  const vix = policy === "vix_rule";
  const name = POLICY_LABEL[policy];
  // A cutoff anywhere between two scores acts like the next score up, so a drag lands on that step.
  const toIndex = (value: number) => { const i = steps.findIndex((s) => s >= value); return i < 0 ? steps.length - 1 : i; };

  return (
    <div className="cd-lab-cutoff" data-testid="whatif">
      <p className="cd-lab__flag">Validation-only what-if · does not change the shadow policy · no interval for a moved cutoff</p>
      <div className="cd-lab-cutoff__grid">
        <div className="cd-lab-cutoff__side">
          <div className="cd-field">
            <label className="cd-field__label" htmlFor={id}>
              {name} cutoff: <b data-testid="whatif-cutoff" data-value={String(cutoff)}>{formatScore(policy, cutoff)}</b>{moved ? null : " (frozen, fit on training data)"}
            </label>
            <input
              id={id} className="cd-range" type="range" min={0} max={steps.length - 1} step={1} value={at} data-testid="whatif-range"
              aria-valuetext={`${formatScore(policy, cutoff)}; ${formatPercent(current.defensiveShare, 1)} of sessions defensive`}
              onChange={(event) => setIndex(Number(event.currentTarget.value))}
            />
            <span className="cd-field__help">Each step is the next distinct validation score. Defensive at or above the cutoff.</span>
          </div>
          <button type="button" className="cd-btn cd-btn--sm" disabled={!moved} onClick={() => setIndex(null)} data-testid="whatif-reset">Reset to frozen cutoff</button>
          <dl className="cd-figures" data-testid="whatif-figures">
            <div>
              <dt>Modeled P&amp;L per day</dt>
              <dd className="cd-figures__lead" data-testid="whatif-meanPnl"><Usd value={current.meanPnl} /></dd>
              {moved ? <dd className="cd-figures__delta"><Usd value={current.meanPnl - base.meanPnl} signed plain /> vs frozen</dd> : null}
            </div>
            <div><dt>Defensive</dt><dd>{formatPercent(current.defensiveShare, 1)}</dd></div>
            <div><dt>Precision</dt><dd>{current.precision === null ? <Unavailable reason="never defensive" /> : formatPercent(current.precision, 1)}</dd></div>
            <div><dt>Recall</dt><dd>{formatPercent(current.recall, 1)}</dd></div>
          </dl>
          <ConfusionMatrix counts={current} frozen={base} payoff={payoff} moved={moved} />
        </div>
        <div className="cd-lab-cutoff__charts">
          <ScoreHistogram
            scores={scores} labels={labels} cutoff={cutoff} frozen={frozen} vix={vix} identity={`hist-${policy}`} onCutoff={(value) => setIndex(toIndex(value))}
            label={`${name} validation scores: calm sessions above the axis and high-volatility sessions below, each as a share of its outcome. Cutoff ${formatScore(policy, cutoff)}, frozen ${formatScore(policy, frozen)}; the hatched side is defensive.`}
          />
          <ShareChart
            results={results} frozenIndex={frozenIndex} currentIndex={at} identity={`share-${policy}-${scenario}`}
            label={`${name}: modeled P&L per day against the share of sessions quoted defensively, for every cutoff; the frozen cutoff is marked.`}
          />
        </div>
      </div>
      {moved ? (
        <div className="cd-lab__notes">
          <Note lead="No interval for an edited cutoff.">A cutoff picked by looking at validation would also overstate validation results; the frozen cutoff was fit on training data before validation.</Note>
          <Note lead="The shadow policy stays frozen.">The Desk, Replay and the signal sessions after {formatDate(data.snapshot.labeledEnd)} keep {formatScore(policy, frozen)} whatever is set here.</Note>
        </div>
      ) : null}
    </div>
  );
}
