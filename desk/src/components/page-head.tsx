/**
 * Page head, one per area: a kicker (what and which period), the area's one
 * h1, an optional one-line lede, anything the area puts beside them, and the
 * cost-case control. A case sets the payoff inputs and every policy's
 * training-fit cutoff together; the ⓘ beside the control says so. Methods
 * passes no route, so it shows no case control.
 */
import type { ReactNode } from "react";

import { SCENARIO_LABEL } from "../data/derive.ts";
import { SCENARIOS, type DeskData, type Scenario } from "../data/types.ts";
import { setParams, type Route } from "../lib/route.ts";
import { InfoTip } from "./info-tip.tsx";
import { Segment } from "./ui.tsx";

export function CaseControl({ route, data }: { route: Route; data: DeskData }) {
  return (
    <div className="cd-case">
      <Segment<Scenario>
        label="Cost case"
        testId="case-control"
        value={route.scenario}
        onChange={(next) => setParams(route, { case: next })}
        options={SCENARIOS.map((s) => ({ value: s, label: SCENARIO_LABEL[s] }))}
      />
      <InfoTip label="About cost cases" testId="case-info">
        A cost case sets the payoff inputs and each policy&rsquo;s training-fit cutoff together; the export computed each case, and this app only reads it.
        {` ${SCENARIO_LABEL[data.model.selectionScenario]} is the team’s selection case.`}
      </InfoTip>
    </div>
  );
}

type Props = {
  kicker: ReactNode;
  title: ReactNode;
  titleTestId?: string;
  lede?: ReactNode;
  /** Shown beside the title, before the case control (a lead figure, for example). */
  aside?: ReactNode;
  /** An ⓘ (InfoTip) after the kicker. */
  info?: ReactNode;
  /** The current route and data; leave out to show no case control. */
  caseFor?: { route: Route; data: DeskData };
  className?: string;
};

export function PageHead({ kicker, title, titleTestId, lede, aside, info, caseFor, className = "" }: Props) {
  return (
    <header className={`cd-page-head ${className}`}>
      <div className="cd-page-head__main">
        {info ? <div className="cd-kicker-row"><p className="cd-kicker">{kicker}</p>{info}</div> : <p className="cd-kicker">{kicker}</p>}
        <h1 data-testid={titleTestId}>{title}</h1>
        {lede ? <p className="cd-page-head__lede">{lede}</p> : null}
      </div>
      {aside}
      {caseFor ? <CaseControl route={caseFor.route} data={caseFor.data} /> : null}
    </header>
  );
}
