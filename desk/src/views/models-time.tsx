/**
 * Models › over time: when a policy's modeled P&L gap to the VIX rule built
 * up across the validation sessions. A session opens in Replay with this
 * policy as the comparison (vs=) when it is one Replay can compare.
 */
import { useMemo } from "react";

import { RunningGapChart } from "../components/charts/running-gap-chart.tsx";
import { Note } from "../components/ui.tsx";
import { POLICY_LABEL } from "../data/derive.ts";
import { gapOverTime } from "../data/lab.ts";
import type { DeskData, Policy, Scenario } from "../data/types.ts";
import { formatUsd, sessions } from "../lib/format.ts";
import { hrefFor, navigate } from "../lib/route.ts";

const COMPARABLE: readonly Policy[] = ["logistic", "random_forest", "decision_tree", "mlp"];

export function OverTime({ data, scenario, policy }: { data: DeskData; scenario: Scenario; policy: Policy }) {
  const series = useMemo(() => gapOverTime(data, scenario, policy), [data, scenario, policy]);
  if (policy === "vix_rule") {
    return <Note lead="The VIX rule is the benchmark here.">Select another policy in the table to see how its gap to the VIX rule built up.</Note>;
  }
  const n = series.dates.length;
  const total = series.cumulative[n - 1] ?? 0;
  const open = (date: string) => navigate(hrefFor("replay", { case: scenario, date, vs: COMPARABLE.includes(policy) && policy !== "logistic" ? policy : undefined }), { settle: true });
  return (
    <div className="cd-lab-time" data-testid="over-time">
      <RunningGapChart series={series} policyLabel={POLICY_LABEL[policy]} benchmarkLabel="VIX rule" onOpen={open} identity={`gap-time-${policy}-${scenario}`} />
      <p className="cd-meta" data-testid="over-time-total">
        Over {sessions(n)} the running total ends at {formatUsd(total, { signed: true })}, {formatUsd(total / n, { signed: true })} a day on average: the &ldquo;vs VIX rule&rdquo; figure in the table above.
        The total moves only on sessions where the two policies quote differently.
      </p>
    </div>
  );
}
