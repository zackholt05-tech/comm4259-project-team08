/**
 * Drivers of the logistic shadow model, one row per allowlisted input: its
 * coefficient (log-odds per +1 training SD, from logistic_coefficients.csv)
 * joined with its permutation importance (the drop in validation average
 * precision when the input is shuffled, from permutation_importance.csv).
 * Either side may be missing from an export; the row then carries null
 * there. The intercept and regime-indicator terms are listed separately.
 */
import type { Coefficient, DeskData, Importance } from "./types.ts";

export type Driver = { feature: string; coef: Coefficient | null; imp: Importance | null };

/** Every input named by either export, in importance order, then coefficient order. */
export function driverRows(data: DeskData): Driver[] {
  const coefs = (data.coefficients ?? []).filter((c) => c.termType === "standardized_numeric" && c.feature !== null);
  const byFeature = new Map(coefs.map((c) => [c.feature as string, c]));
  const imps = data.importance ?? [];
  const names = [...imps.map((i) => i.feature), ...coefs.map((c) => c.feature as string)];
  return [...new Set(names)].map((feature) => ({ feature, coef: byFeature.get(feature) ?? null, imp: imps.find((i) => i.feature === feature) ?? null }));
}

/** The intercept and regime-indicator terms, as exported. */
export function otherTerms(data: DeskData): Coefficient[] {
  return (data.coefficients ?? []).filter((c) => c.termType !== "standardized_numeric");
}
