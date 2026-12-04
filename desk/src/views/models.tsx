/**
 * Models: every tested policy on validation in one cost case, and a lab for
 * the one selected (model= in the URL, logistic by default). The leaderboard
 * gives frozen, exported results and sorts on any column. The lab has three
 * tabs (tab=): the cutoff what-if, ROC and precision–recall curves, and the
 * running P&L gap to the VIX rule over time; settings sit below. Validation
 * only: the holdout is reported on the launch page, never here.
 */
import { useMemo } from "react";

import { InfoTip } from "../components/info-tip.tsx";
import { PageHead } from "../components/page-head.tsx";
import { Tabs, tabPanelProps, type TabOption } from "../components/tabs.tsx";
import { Note } from "../components/ui.tsx";
import { POLICY_LABEL, SCENARIO_LABEL } from "../data/derive.ts";
import { leaderboard, ROLE } from "../data/lab.ts";
import { POLICIES, SCORED, type DeskData, type Policy, type ScoredPolicy } from "../data/types.ts";
import { formatDateRange, formatNumber, sessions } from "../lib/format.ts";
import { setParams, type Route } from "../lib/route.ts";
import { CutoffLab } from "./models-cutoff.tsx";
import { Curves } from "./models-curves.tsx";
import { Leaderboard } from "./models-leaderboard.tsx";
import { Settings } from "./models-settings.tsx";
import { OverTime } from "./models-time.tsx";

type Tab = "cutoff" | "curves" | "time";
const TABS: readonly TabOption<Tab>[] = [{ value: "cutoff", label: "Cutoff lab" }, { value: "curves", label: "Curves" }, { value: "time", label: "Over time" }];

export function ModelsView({ data, route }: { data: DeskData; route: Route }) {
  const scenario = route.scenario;
  const requested = route.params.get("model") ?? "";
  const policy: Policy = (POLICIES as readonly string[]).includes(requested) ? (requested as Policy) : "logistic";
  const tabParam = route.params.get("tab");
  const tab: Tab = tabParam === "curves" || tabParam === "time" ? tabParam : "cutoff";
  const rows = useMemo(() => leaderboard(data, scenario), [data, scenario]);
  const scored = (SCORED as readonly string[]).includes(policy);
  const { validation } = data.splits;
  const years = `${validation.start.slice(0, 4)}–${validation.end.slice(0, 4)}`;

  return (
    <article className="cd-view cd-models" data-testid="view-models">
      <PageHead
        kicker={<><b>Validation {years}</b> · {formatDateRange(validation.start, validation.end)} · {sessions(validation.rows)} · {SCENARIO_LABEL[scenario]} cost case</>}
        info={
          <InfoTip label="Validation and the holdout" testId="models-info">
            Validation chose the model: each policy&rsquo;s cutoff was fit on training data, and the team compared the frozen policies on these validation
            sessions. The holdout test was scored once, after that choice, and is reported on the launch page only.
          </InfoTip>
        }
        title="Every tested policy on validation"
        titleTestId="models-headline"
        lede="Sort the table, select a policy, then move its cutoff, read its curves or see when its gap to the VIX rule built up."
        caseFor={{ route, data }}
      />
      <Leaderboard
        rows={rows} scenario={scenario} selected={policy}
        sessionsText={`${sessions(validation.rows)}, ${formatNumber(data.target.validationPositives)} followed by high volatility`}
        onSelect={(next) => setParams(route, { model: next === "logistic" ? undefined : next })}
      />
      <section className="cd-section cd-lab" aria-labelledby="cd-lab-title" data-testid="model-lab">
        <div className="cd-section-head">
          <div className="cd-section-head__title">
            <h2 id="cd-lab-title" data-testid="lab-title">{POLICY_LABEL[policy]}</h2>
            <span className="cd-unit">{ROLE[policy]} · {SCENARIO_LABEL[scenario]} cost case</span>
          </div>
          <div className="cd-section-head__actions">
            <Tabs base="cd-lab" label={`Examine ${POLICY_LABEL[policy]}`} tabs={TABS} value={tab} onChange={(next) => setParams(route, { tab: next === "cutoff" ? undefined : next })} />
          </div>
        </div>
        <div className="cd-section__body cd-lab__panel" {...tabPanelProps("cd-lab", tab)}>
          {tab === "time" ? <OverTime data={data} scenario={scenario} policy={policy} />
            : !scored ? (
              <Note lead="No score to examine." role="status">
                {POLICY_LABEL[policy]} is a fixed policy: it has no score, so there is no cutoff to move and no curve to draw. Over time still shows its gap to the VIX rule.
              </Note>
            )
            : tab === "cutoff" ? <CutoffLab key={`${scenario}-${policy}`} data={data} scenario={scenario} policy={policy as ScoredPolicy} />
            : <Curves data={data} scenario={scenario} policy={policy as ScoredPolicy} />}
        </div>
        <Settings data={data} policy={policy} scenario={scenario} />
      </section>
    </article>
  );
}
