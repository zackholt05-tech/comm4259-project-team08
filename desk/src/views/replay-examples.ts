/**
 * The two curated Replay examples: medium-case validation sessions where the
 * VIX rule and logistic disagreed, one followed by calm and one by high
 * volatility (see README). Their descriptions are read from the data, so a
 * re-export that changes either session changes what is said about it.
 */
import { posture, POLICY_LABEL } from "../data/derive.ts";
import type { DeskData, Flag, Scenario } from "../data/types.ts";

export const EXAMPLES = ["2019-10-09", "2018-11-26"] as const;
export const EXAMPLE_CASE: Scenario = "medium";

/** "Calm followed; VIX rule Defensive, Logistic Normal", or null when the date is not a validation session. */
export function exampleSummary(data: DeskData, date: string): string | null {
  const index = data.validation.dates.indexOf(date);
  if (index < 0) return null;
  const vix = data.validation.defensive[EXAMPLE_CASE].vix_rule[index] as Flag;
  const logistic = data.validation.defensive[EXAMPLE_CASE].logistic[index] as Flag;
  const outcome = data.validation.label[index] ? "High volatility followed" : "Calm followed";
  return `${outcome}; ${POLICY_LABEL.vix_rule} ${posture(vix)}, ${POLICY_LABEL.logistic} ${posture(logistic)}`;
}
