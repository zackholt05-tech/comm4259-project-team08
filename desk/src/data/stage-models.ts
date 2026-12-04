/**
 * Stage, part three: the model lab's inputs. Reads the cost-sensitivity grid
 * (pnl_sensitivity.csv), each fitted model's settings and the grid searched on
 * training folds (model_run.json, model_tuning.csv), and the neural net's
 * adoption gate (model_run.json mlp_gate). Training-fold scores (tuning
 * average precision, out-of-fold P&L) are read past, never staged: every
 * performance figure the app shows is validation.
 *
 * It stops with an ExportError when the grid is incomplete; when a cell's
 * break-even or team flag varies; when the team's cells disagree with
 * pnl_scenarios.csv, model_run.json or model_comparison.csv; or when a
 * `selected` mark or the gate differs from the selection rule. That rule is
 * the highest validation P&L among the candidates, ties broken by average
 * precision, with the neural net used only if its gate adopts it.
 */
import { cells, parseCsv } from "./csv.ts";
import { boolean, check, close, fail, finite, record, text } from "./guard.ts";
import {
  MODELS, POLICIES, SCENARIOS,
  type MlpGate, type ModelSettings, type Model, type Policy, type PolicyResult, type Scenario, type ScenarioCosts, type Sensitivity, type SensitivityCell,
} from "./types.ts";

/** The models the selection rule ranks directly (CANDIDATES in model_selection.py); the neural net is gated. */
export const CANDIDATES = ["logistic", "decision_tree", "random_forest"] as const satisfies readonly Policy[];

type Thresholds = Record<Scenario, Record<Policy, number | null>>;

/** The selection rule: highest P&L among the candidates, ties by average precision; the neural net only when it beats them and no override holds it back. */
export function pickModel(profit: (policy: Policy) => number, ap: (policy: Policy) => number, override: string | null): Policy {
  const [first] = [...CANDIDATES].sort((a, b) => profit(b) - profit(a) || ap(b) - ap(a));
  const best = first as Policy;
  return profit("mlp") > profit(best) && override !== "not_met" ? "mlp" : best;
}

function averagePrecisionOf(rows: readonly PolicyResult[]) {
  return (policy: Policy) => {
    const value = rows.find((r) => r.policy === policy)?.averagePrecision;
    check(typeof value === "number", `model_comparison.csv: ${policy} has no average precision for the selection rule's tie-break`);
    return value;
  };
}

/** model_run.json mlp_gate: checked against model_comparison.csv and the selection rule. */
export function readMlpGate(run: Record<string, unknown>, comparison: Record<Scenario, PolicyResult[]>, selectionScenario: Scenario, selected: Policy): MlpGate {
  const gate = record(record(run.mlp_gate, "model_run.json mlp_gate").mlp, "model_run.json mlp_gate.mlp");
  const out: MlpGate = {
    rulePassed: boolean(gate.rule_passed, "mlp_gate.mlp.rule_passed"),
    adopted: boolean(gate.adopted, "mlp_gate.mlp.adopted"),
    override: gate.team_override === null ? null : text(gate.team_override, "mlp_gate.mlp.team_override"),
    mlpProfit: finite(gate.validation_expected_daily_profit, "mlp_gate.mlp.validation_expected_daily_profit"),
    bestProfit: finite(gate.best_candidate_profit, "mlp_gate.mlp.best_candidate_profit"),
  };
  const rows = comparison[selectionScenario];
  const profit = (policy: Policy) => (rows.find((r) => r.policy === policy) as PolicyResult).expectedDailyProfit;
  const ap = averagePrecisionOf(rows);
  const [first] = [...CANDIDATES].sort((a, b) => profit(b) - profit(a) || ap(b) - ap(a));
  check(close(out.mlpProfit, profit("mlp"), 1e-8), "model_run.json mlp_gate: the neural net's P&L differs from model_comparison.csv");
  check(close(out.bestProfit, profit(first as Policy), 1e-8), "model_run.json mlp_gate: the leading candidate's P&L differs from model_comparison.csv");
  check(out.rulePassed === (out.mlpProfit > out.bestProfit), "model_run.json mlp_gate: rule_passed does not follow the P&L comparison");
  check(out.adopted === (out.rulePassed && out.override !== "not_met"), "model_run.json mlp_gate: adopted does not follow the rule and the team override");
  check(selected === pickModel(profit, ap, out.override), "model_run.json best_model does not follow the selection rule");
  return out;
}

type GridRow = { threshold: number; profit: number; breakEven: number; team: boolean; selected: boolean };

/** pnl_sensitivity.csv: the full r_calm x f x case grid, checked cell by cell. */
export function readSensitivity(
  csvText: string,
  context: { scenarios: Record<Scenario, ScenarioCosts>; thresholds: Thresholds; comparison: Record<Scenario, PolicyResult[]>; selectionScenario: Scenario; gate: MlpGate },
): Sensitivity {
  const table = parseCsv("pnl_sensitivity.csv", csvText, ["r_calm", "f", "scenario", "policy", "threshold", "expected_daily_profit", "break_even_probability", "is_team_choice", "selected"]);
  const groups = new Map<string, Map<Policy, GridRow>>();
  const rValues = new Set<number>();
  const fValues = new Set<number>();
  table.rows.forEach((row, index) => {
    const c = cells(table, row, index);
    const rCalm = c.number("r_calm");
    const f = c.number("f");
    const scenario = c.oneOf("scenario", SCENARIOS);
    const policy = c.oneOf("policy", POLICIES);
    rValues.add(rCalm);
    fValues.add(f);
    const key = `${rCalm}/${f}/${scenario}`;
    const group = groups.get(key) ?? new Map<Policy, GridRow>();
    check(!group.has(policy), `pnl_sensitivity.csv row ${index + 2}: duplicate ${policy} at r_calm ${rCalm}, f ${f}, ${scenario}`);
    group.set(policy, {
      threshold: c.number("threshold"), profit: c.number("expected_daily_profit"), breakEven: c.number("break_even_probability"),
      team: c.bool("is_team_choice"), selected: c.bool("selected"),
    });
    groups.set(key, group);
  });
  const rCalm = [...rValues].sort((a, b) => a - b);
  const f = [...fValues].sort((a, b) => a - b);
  check(groups.size === rCalm.length * f.length * SCENARIOS.length, "pnl_sensitivity.csv: the grid is incomplete; every r_calm and f pair needs all three cost cases");
  const teamR = context.scenarios.medium.flowRetainedCalm;
  const teamF = context.scenarios.medium.defensiveInventoryFraction;
  for (const s of SCENARIOS) {
    check(context.scenarios[s].flowRetainedCalm === teamR && context.scenarios[s].defensiveInventoryFraction === teamF, "pnl_scenarios.csv: calm-day flow kept and inventory kept differ between cost cases");
  }
  const ap = averagePrecisionOf(context.comparison[context.selectionScenario]);
  const out: SensitivityCell[] = [];
  for (const r of rCalm) {
    for (const fv of f) {
      for (const scenario of SCENARIOS) {
        const where = `pnl_sensitivity.csv r_calm ${r}, f ${fv}, ${scenario}`;
        const group = groups.get(`${r}/${fv}/${scenario}`);
        check(group && group.size === POLICIES.length, `${where}: expected one row per policy`);
        const rows = POLICIES.map((policy) => group.get(policy) as GridRow);
        const [head] = rows as [GridRow];
        check(rows.every((row) => row.breakEven === head.breakEven && row.team === head.team), `${where}: break-even or team flag differs between policies`);
        check(head.team === (r === teamR && fv === teamF), `${where}: is_team_choice does not mark the pnl_scenarios.csv pair (${teamR}, ${teamF})`);
        const threshold = {} as Record<Policy, number | null>;
        const profit = {} as Record<Policy, number>;
        for (const policy of POLICIES) {
          const row = group.get(policy) as GridRow;
          const placeholder = policy === "always_normal" || policy === "always_defensive";
          if (placeholder) check(row.threshold === 0.5, `${where}: ${policy} placeholder threshold is not 0.5`);
          threshold[policy] = placeholder ? null : row.threshold;
          profit[policy] = row.profit;
        }
        const picks = POLICIES.filter((policy) => (group.get(policy) as GridRow).selected);
        let pick: Policy | null = null;
        if (scenario === context.selectionScenario) {
          check(picks.length === 1, `${where}: expected exactly one selected model`);
          pick = picks[0] as Policy;
          check(pick === pickModel((p) => profit[p], ap, context.gate.override), `${where}: selected ${pick} does not follow the selection rule`);
        } else check(picks.length === 0, `${where}: selected is marked outside the selection case`);
        if (head.team) {
          check(close(head.breakEven, context.scenarios[scenario].breakEvenProbability, 1e-8), `${where}: break-even differs from pnl_scenarios.csv`);
          for (const policy of POLICIES) {
            const frozen = context.thresholds[scenario][policy];
            if (frozen !== null) check(close(threshold[policy] as number, frozen, 1e-8), `${where}: ${policy} cutoff differs from model_run.json`);
            const exported = (context.comparison[scenario].find((row) => row.policy === policy) as PolicyResult).expectedDailyProfit;
            check(close(profit[policy], exported, 1e-8), `${where}: ${policy} P&L differs from model_comparison.csv`);
          }
        }
        out.push({ rCalm: r, f: fv, scenario, breakEven: head.breakEven, team: head.team, pick, threshold, profit });
      }
    }
  }
  return { rCalm, f, cells: out };
}

/** A fitted setting written for display: numbers as written, lists in parentheses, null as "none". */
function display(value: unknown, path: string): string {
  if (typeof value === "number") return String(finite(value, path));
  if (typeof value === "string") return value;
  if (typeof value === "boolean") return value ? "true" : "false";
  if (value === null) return "none";
  if (Array.isArray(value)) return `(${value.map((entry, i) => display(entry, `${path}[${i}]`)).join(", ")})`;
  return fail(`${path}: expected a number, text, true/false, null or a list`);
}

function settingsOf(value: unknown, path: string): Record<string, string> {
  return Object.fromEntries(Object.entries(record(value, path)).map(([key, entry]) => [key, display(entry, `${path}.${key}`)]));
}

const sameSettings = (a: Record<string, string>, b: Record<string, string>) =>
  Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([key, value]) => b[key] === value);

/** Settings per model (model_run.json) and the grid searched (model_tuning.csv), without its training-fold scores. */
export function readSettings(run: Record<string, unknown>, tuningText: string): ModelSettings[] {
  const models = record(run.models, "model_run.json models");
  const table = parseCsv("model_tuning.csv", tuningText, ["model", "params", "oof_fold_mean_ap", "oof_pooled_ap", "selected"]);
  const grids = new Map<Model, ModelSettings["grid"]>();
  table.rows.forEach((row, index) => {
    const c = cells(table, row, index);
    const model = c.oneOf("model", MODELS);
    let parsed: unknown;
    try { parsed = JSON.parse(c.text("params")); } catch { fail(`model_tuning.csv row ${index + 2}: params is not JSON`); }
    grids.set(model, [...(grids.get(model) ?? []), { params: settingsOf(parsed, `model_tuning.csv row ${index + 2} params`), selected: c.bool("selected") }]);
  });
  return MODELS.map((model) => {
    const entry = record(models[model], `model_run.json models.${model}`);
    const params = settingsOf(entry.params, `models.${model}.params`);
    const tuned = settingsOf(entry.tuned, `models.${model}.tuned`);
    const grid = grids.get(model) ?? [];
    const chosen = grid.filter((g) => g.selected);
    check(chosen.length === 1, `model_tuning.csv: expected exactly one selected ${model} setting`);
    check(sameSettings((chosen[0] as ModelSettings["grid"][number]).params, tuned), `model_tuning.csv: the selected ${model} setting differs from model_run.json tuned`);
    for (const [key, value] of Object.entries(tuned)) check(params[key] === value, `model_run.json models.${model}: tuned ${key} differs from its fitted params`);
    return { model, params, tuned: Object.keys(tuned), grid };
  });
}
