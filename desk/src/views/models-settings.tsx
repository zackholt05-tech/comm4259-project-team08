/**
 * Models › settings: what was fitted. For the four classifiers, the chosen
 * settings and the grid searched on training folds (scores left out: they
 * are training performance). For the neural net, the adoption gate. The
 * VIX rule's one setting is its cutoff; the baselines have none.
 */
import { POLICY_LABEL, SCENARIO_LABEL } from "../data/derive.ts";
import { formatScore } from "../data/lab.ts";
import type { DeskData, Policy, Scenario } from "../data/types.ts";
import { formatUsd } from "../lib/format.ts";

export function Settings({ data, policy, scenario }: { data: DeskData; policy: Policy; scenario: Scenario }) {
  const settings = data.settings.find((s) => s.model === policy);
  const threshold = data.thresholds[scenario][policy];
  const cutoff = threshold === null || threshold === undefined ? null : `${formatScore(policy, threshold)} in the ${SCENARIO_LABEL[scenario].toLowerCase()} cost case, fit on training data`;
  return (
    <details className="cd-disclosure" data-testid="model-settings">
      <summary>Settings{settings ? " and the grid searched" : ""}</summary>
      <div className="cd-disclosure__body">
        {cutoff ? <p className="cd-meta">Cutoff: {cutoff}.</p> : <p className="cd-meta">{POLICY_LABEL[policy]} is a fixed policy: no score, no cutoff, no settings.</p>}
        {settings ? (
          <>
            <dl className="cd-dl">
              {Object.entries(settings.params).map(([name, value]) => (
                <div key={name}><dt>{name}{settings.tuned.includes(name) ? " (tuned)" : ""}</dt><dd className="cd-code">{value}</dd></div>
              ))}
            </dl>
            <div className="cd-table-wrap">
              <table className="cd-table cd-table--compact cd-table--fit" data-testid="settings-grid">
                <caption>Grid searched on training folds; the selected point is marked. Fold scores are training performance and are not shown.</caption>
                <thead><tr>{settings.tuned.map((name) => <th key={name} scope="col">{name}</th>)}<th scope="col">Selected</th></tr></thead>
                <tbody>
                  {settings.grid.map((point, i) => (
                    <tr key={i} data-emphasis={point.selected ? "true" : undefined}>
                      {settings.tuned.map((name) => <td key={name} className="cd-code">{point.params[name] ?? "—"}</td>)}
                      <td>{point.selected ? <b>Selected</b> : ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : null}
        {policy === "mlp" ? (
          <p className="cd-meta" data-testid="mlp-gate">
            Adoption gate: the rule {data.mlpGate.rulePassed ? "passed" : "did not pass"}; the neural net was {data.mlpGate.adopted ? "adopted" : "not adopted"}.
            Validation P&amp;L {formatUsd(data.mlpGate.mlpProfit)} a day against {formatUsd(data.mlpGate.bestProfit)} for the leading candidate.
            {data.mlpGate.override ? <> Team override, as exported: <code className="cd-code">{data.mlpGate.override}</code>.</> : null}
          </p>
        ) : null}
      </div>
    </details>
  );
}
