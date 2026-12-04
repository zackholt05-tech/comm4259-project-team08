/**
 * Runtime half of the data adapter: fetches the staged snapshot
 * (public/data/desk.json, written by `npm run stage`) and checks its schema
 * before any view sees it. Every field is typed, units are kept, calendar
 * dates stay YYYY-MM-DD strings, and missing values stay null. A malformed
 * file raises an ExportError naming the exact path, which the app shows as
 * an error instead of drawing partial numbers.
 */
import { ExportError } from "./csv.ts";
import {
  ascending, boolean, check, date, fail, finite, flag, integer, list, literal, nullableFinite, record, sha256, text, timestamp,
} from "./guard.ts";
import {
  CHALLENGERS, MODELS, PAIR, POLICIES, SCENARIOS,
  type AucInterval, type Challenger, type Coefficient, type CountedWindow, type DeskData, type Distribution, type MissingRow, type MlpGate, type ModelSettings, type PairSeries,
  type PnlInterval, type Policy, type PolicyResult, type RawSnapshot, type Scenario, type ScenarioCosts, type Sensitivity,
} from "./types.ts";

function counted(value: unknown, path: string): CountedWindow {
  const v = record(value, path);
  return { start: date(v.start, `${path}.start`), end: date(v.end, `${path}.end`), rows: integer(v.rows, `${path}.rows`) };
}

function byScenario<T>(value: unknown, path: string, read: (entry: unknown, path: string) => T): Record<Scenario, T> {
  const v = record(value, path);
  return Object.fromEntries(SCENARIOS.map((s) => [s, read(v[s], `${path}.${s}`)])) as Record<Scenario, T>;
}

function costs(value: unknown, path: string): ScenarioCosts {
  const v = record(value, path);
  const n = (key: string) => finite(v[key], `${path}.${key}`);
  const payoff = record(v.payoff, `${path}.payoff`);
  return {
    dailyVolumeUsd: n("dailyVolumeUsd"), halfSpreadBps: n("halfSpreadBps"), defensiveSpreadMultiplier: n("defensiveSpreadMultiplier"),
    flowRetainedCalm: n("flowRetainedCalm"), flowRetainedTurbulent: n("flowRetainedTurbulent"), inventoryUsd: n("inventoryUsd"),
    defensiveInventoryFraction: n("defensiveInventoryFraction"), calmAdverseMovePct: n("calmAdverseMovePct"), turbulentAdverseMovePct: n("turbulentAdverseMovePct"),
    payoff: { TN: finite(payoff.TN, `${path}.payoff.TN`), FP: finite(payoff.FP, `${path}.payoff.FP`), FN: finite(payoff.FN, `${path}.payoff.FN`), TP: finite(payoff.TP, `${path}.payoff.TP`) },
    breakEvenProbability: n("breakEvenProbability"),
  };
}

function series(value: unknown, path: string, window: { after?: string; from?: string; through: string }): PairSeries {
  const v = record(value, path);
  const dates = list(v.dates, `${path}.dates`, date);
  ascending(dates, `${path}.dates`);
  for (const day of dates) {
    if (window.after !== undefined) check(day > window.after, `${path}: ${day} is not after ${window.after}`);
    if (window.from !== undefined) check(day >= window.from, `${path}: ${day} is before ${window.from}`);
    check(day <= window.through, `${path}: ${day} is after ${window.through}`);
  }
  const vix = list(v.vix, `${path}.vix`, finite);
  const logistic = list(v.logistic, `${path}.logistic`, finite);
  check(vix.length === dates.length && logistic.length === dates.length, `${path}: score lists do not match the dates`);
  check(logistic.every((p) => p >= 0 && p <= 1), `${path}.logistic: probabilities must lie in 0 to 1`);
  const defensive = byScenario(v.defensive, `${path}.defensive`, (entry, p) => {
    const e = record(entry, p);
    const out = Object.fromEntries(PAIR.map((policy) => [policy, list(e[policy], `${p}.${policy}`, flag)])) as PairSeries["defensive"][Scenario];
    for (const policy of PAIR) check(out[policy].length === dates.length, `${p}.${policy}: length does not match the dates`);
    return out;
  });
  return { dates, vix, logistic, defensive };
}

function result(value: unknown, path: string): PolicyResult {
  const v = record(value, path);
  const n = (key: string) => finite(v[key], `${path}.${key}`);
  const i = (key: string) => integer(v[key], `${path}.${key}`);
  return {
    policy: literal(v.policy, `${path}.policy`, POLICIES), threshold: nullableFinite(v.threshold, `${path}.threshold`),
    rocAuc: nullableFinite(v.rocAuc, `${path}.rocAuc`), averagePrecision: nullableFinite(v.averagePrecision, `${path}.averagePrecision`),
    precision: n("precision"), recall: n("recall"), defensiveRate: n("defensiveRate"), tn: i("tn"), fp: i("fp"), fn: i("fn"), tp: i("tp"),
    expectedDailyProfit: n("expectedDailyProfit"),
  };
}

function rawSnapshot(value: unknown, path: string): RawSnapshot {
  const v = record(value, path);
  return {
    retrievedAt: timestamp(v.retrievedAt, `${path}.retrievedAt`), requestedStart: date(v.requestedStart, `${path}.requestedStart`), requestedEnd: date(v.requestedEnd, `${path}.requestedEnd`),
    series: list(v.series, `${path}.series`, (entry, p) => {
      const e = record(entry, p);
      return { name: text(e.name, `${p}.name`), source: text(e.source, `${p}.source`), identifier: text(e.identifier, `${p}.identifier`), firstDate: date(e.firstDate, `${p}.firstDate`), lastDate: date(e.lastDate, `${p}.lastDate`), rows: integer(e.rows, `${p}.rows`) };
    }),
  };
}

function pnlInterval(value: unknown, path: string): PnlInterval {
  const v = record(value, path);
  const n = (key: string) => finite(v[key], `${path}.${key}`);
  return {
    scenario: literal(v.scenario, `${path}.scenario`, SCENARIOS), benchmark: literal(v.benchmark, `${path}.benchmark`, POLICIES),
    blockLength: integer(v.blockLength, `${path}.blockLength`), point: n("point"), lower: n("lower"), upper: n("upper"), confidence: n("confidence"),
    includesZero: boolean(v.includesZero, `${path}.includesZero`), bootstrapMean: n("bootstrapMean"), replicates: integer(v.replicates, `${path}.replicates`),
    seed: integer(v.seed, `${path}.seed`), pairedSessions: integer(v.pairedSessions, `${path}.pairedSessions`), method: text(v.method, `${path}.method`),
  };
}

function aucInterval(value: unknown, path: string): AucInterval {
  const v = record(value, path);
  const n = (key: string) => finite(v[key], `${path}.${key}`);
  return {
    benchmark: literal(v.benchmark, `${path}.benchmark`, POLICIES), blockLength: integer(v.blockLength, `${path}.blockLength`),
    modelAuc: n("modelAuc"), benchmarkAuc: n("benchmarkAuc"), point: n("point"), lower: n("lower"), upper: n("upper"), confidence: n("confidence"),
    includesZero: boolean(v.includesZero, `${path}.includesZero`), sessions: integer(v.sessions, `${path}.sessions`), highVolSessions: integer(v.highVolSessions, `${path}.highVolSessions`),
    method: text(v.method, `${path}.method`),
  };
}

function distribution(value: unknown, path: string): Distribution {
  const v = record(value, path);
  const counts = list(v.counts, `${path}.counts`, integer);
  const replicates = integer(v.replicates, `${path}.replicates`);
  check(counts.reduce((a, b) => a + b, 0) === replicates, `${path}: bin counts do not add up to the replicates`);
  return {
    scenario: literal(v.scenario, `${path}.scenario`, SCENARIOS), benchmark: literal(v.benchmark, `${path}.benchmark`, POLICIES),
    blockLength: integer(v.blockLength, `${path}.blockLength`), seed: integer(v.seed, `${path}.seed`), replicates,
    binWidth: finite(v.binWidth, `${path}.binWidth`), binStart: finite(v.binStart, `${path}.binStart`), counts,
    mean: finite(v.mean, `${path}.mean`), min: finite(v.min, `${path}.min`), max: finite(v.max, `${path}.max`), shareBelowZero: finite(v.shareBelowZero, `${path}.shareBelowZero`),
  };
}

function coefficient(value: unknown, path: string): Coefficient {
  const v = record(value, path);
  const optional = (key: string) => nullableFinite(v[key], `${path}.${key}`);
  return {
    term: text(v.term, `${path}.term`), termType: literal(v.termType, `${path}.termType`, ["intercept", "standardized_numeric", "regime_indicator"] as const),
    feature: v.feature === null ? null : text(v.feature, `${path}.feature`), regimeCluster: optional("regimeCluster"), coefficient: finite(v.coefficient, `${path}.coefficient`),
    oddsRatio: optional("oddsRatio"), inputUnit: typeof v.inputUnit === "string" ? v.inputUnit : fail(`${path}.inputUnit: expected text`),
    trainingMedian: optional("trainingMedian"), trainingMean: optional("trainingMean"), trainingSd: optional("trainingSd"), trainingSessions: optional("trainingSessions"),
  };
}

function missingRow(value: unknown, path: string): MissingRow {
  const v = record(value, path);
  const i = (key: string) => integer(v[key], `${path}.${key}`);
  return {
    variable: text(v.variable, `${path}.variable`), rawRows: i("rawRows"), rawMissing: i("rawMissing"), missingOnCalendar: i("missingOnCalendar"),
    forwardFilled: i("forwardFilled"), missingAfterFillAndLag: i("missingAfterFillAndLag"), lagSessions: i("lagSessions"),
  };
}

function probabilities(value: unknown, path: string, length: number): number[] {
  const out = list(value, path, finite);
  check(out.length === length, `${path}: length does not match the dates`);
  check(out.every((p) => p >= 0 && p <= 1), `${path}: probabilities must lie in 0 to 1`);
  return out;
}

function sensitivity(value: unknown, path: string): Sensitivity {
  const v = record(value, path);
  const rCalm = list(v.rCalm, `${path}.rCalm`, finite);
  const f = list(v.f, `${path}.f`, finite);
  const cells = list(v.cells, `${path}.cells`, (entry, p) => {
    const e = record(entry, p);
    const perPolicy = <T>(key: string, read: (x: unknown, at: string) => T) => {
      const m = record(e[key], `${p}.${key}`);
      return Object.fromEntries(POLICIES.map((policy) => [policy, read(m[policy], `${p}.${key}.${policy}`)])) as Record<Policy, T>;
    };
    return {
      rCalm: finite(e.rCalm, `${p}.rCalm`), f: finite(e.f, `${p}.f`), scenario: literal(e.scenario, `${p}.scenario`, SCENARIOS),
      breakEven: finite(e.breakEven, `${p}.breakEven`), team: boolean(e.team, `${p}.team`),
      pick: e.pick === null ? null : literal(e.pick, `${p}.pick`, POLICIES),
      threshold: perPolicy("threshold", nullableFinite), profit: perPolicy("profit", finite),
    };
  });
  const keys = new Set(cells.map((c) => `${c.rCalm}/${c.f}/${c.scenario}`));
  check(cells.length === rCalm.length * f.length * SCENARIOS.length && keys.size === cells.length, `${path}: the grid is not one cell per r_calm, f and cost case`);
  check(cells.every((c) => rCalm.includes(c.rCalm) && f.includes(c.f)), `${path}: a cell lies outside the grid's axes`);
  check(cells.filter((c) => c.team).length === SCENARIOS.length, `${path}: expected one team cell per cost case`);
  return { rCalm, f, cells };
}

function settings(value: unknown, path: string): ModelSettings[] {
  const textRecord = (entry: unknown, p: string) => Object.fromEntries(Object.entries(record(entry, p)).map(([key, x]) => [key, text(x, `${p}.${key}`)]));
  const out = list(value, path, (entry, p) => {
    const e = record(entry, p);
    return {
      model: literal(e.model, `${p}.model`, MODELS), params: textRecord(e.params, `${p}.params`), tuned: list(e.tuned, `${p}.tuned`, text),
      grid: list(e.grid, `${p}.grid`, (g, gp) => { const r = record(g, gp); return { params: textRecord(r.params, `${gp}.params`), selected: boolean(r.selected, `${gp}.selected`) }; }),
    };
  });
  check(MODELS.every((model) => out.filter((s) => s.model === model).length === 1), `${path}: expected one entry per model`);
  return out;
}

function mlpGate(value: unknown, path: string): MlpGate {
  const v = record(value, path);
  return {
    rulePassed: boolean(v.rulePassed, `${path}.rulePassed`), adopted: boolean(v.adopted, `${path}.adopted`),
    override: v.override === null ? null : text(v.override, `${path}.override`),
    mlpProfit: finite(v.mlpProfit, `${path}.mlpProfit`), bestProfit: finite(v.bestProfit, `${path}.bestProfit`),
  };
}

/** Checks an untrusted value against the DeskData schema and returns it typed. */
export function parseDeskData(raw: unknown): DeskData {
  const v = record(raw, "desk.json");
  check(v.schema === "closing-desk/2", 'desk.json: schema is not "closing-desk/2"; rerun npm run stage');
  const source = record(v.source, "source");
  check(source.evaluationSplit === "validation", 'source.evaluationSplit is not "validation"; refusing to show performance');
  const snap = record(v.snapshot, "snapshot");
  const snapshot = {
    dataStart: date(snap.dataStart, "snapshot.dataStart"), dataEnd: date(snap.dataEnd, "snapshot.dataEnd"),
    labeledStart: date(snap.labeledStart, "snapshot.labeledStart"), labeledEnd: date(snap.labeledEnd, "snapshot.labeledEnd"),
  };
  const splitValue = record(v.splits, "splits");
  const testWindow = record(splitValue.test, "splits.test");
  const splits = {
    train: counted(splitValue.train, "splits.train"), validation: counted(splitValue.validation, "splits.validation"),
    test: { start: date(testWindow.start, "splits.test.start"), end: date(testWindow.end, "splits.test.end") },
  };
  const target = record(v.target, "target");
  const model = record(v.model, "model");
  const thresholds = byScenario(v.thresholds, "thresholds", (entry, path) => {
    const e = record(entry, path);
    return Object.fromEntries(POLICIES.map((p) => [p, nullableFinite(e[p], `${path}.${p}`)])) as Record<Policy, number | null>;
  });
  for (const s of SCENARIOS) for (const p of PAIR) check(thresholds[s][p] !== null, `thresholds.${s}.${p} is missing`);
  const latest = series(v.latest, "latest", { after: snapshot.labeledEnd, through: snapshot.dataEnd });
  check(latest.dates.length > 0, "latest: no unlabeled sessions");
  const validationValue = record(v.validation, "validation");
  const pair = series(v.validation, "validation", { from: splits.validation.start, through: splits.validation.end });
  const challengerValue = record(validationValue.challengers, "validation.challengers");
  const validation = {
    ...pair,
    label: list(validationValue.label, "validation.label", flag),
    challengers: Object.fromEntries(CHALLENGERS.map((model) => [model, probabilities(challengerValue[model], `validation.challengers.${model}`, pair.dates.length)])) as Record<Challenger, number[]>,
  };
  check(validation.dates.length === splits.validation.rows && validation.label.length === validation.dates.length, "validation: session count does not match splits.validation.rows");
  const comparison = byScenario(v.comparison, "comparison", (entry, path) => list(entry, path, result));
  for (const s of SCENARIOS) for (const p of POLICIES) check(comparison[s].filter((r) => r.policy === p).length === 1, `comparison.${s}: expected one ${p} row`);
  return {
    schema: "closing-desk/2",
    source: {
      exportGeneratedAt: timestamp(source.exportGeneratedAt, "source.exportGeneratedAt"), configSha256: sha256(source.configSha256, "source.configSha256"),
      modelsRunSha256: sha256(source.modelsRunSha256, "source.modelsRunSha256"), rawManifest: text(source.rawManifest, "source.rawManifest"),
      rawManifestSha256: sha256(source.rawManifestSha256, "source.rawManifestSha256"), raw: rawSnapshot(source.raw, "source.raw"), evaluationSplit: "validation",
      inputs: list(source.inputs, "source.inputs", (entry, path) => { const e = record(entry, path); return { file: text(e.file, `${path}.file`), sha256: sha256(e.sha256, `${path}.sha256`) }; }),
      checks: list(source.checks, "source.checks", text),
    },
    snapshot,
    splits,
    target: {
      horizonSessions: integer(target.horizonSessions, "target.horizonSessions"), cutoffAnnualized: finite(target.cutoffAnnualized, "target.cutoffAnnualized"),
      trainingPositiveRate: finite(target.trainingPositiveRate, "target.trainingPositiveRate"), validationPositives: integer(target.validationPositives, "target.validationPositives"),
    },
    model: {
      selected: literal(model.selected, "model.selected", POLICIES), selectionScenario: literal(model.selectionScenario, "model.selectionScenario", SCENARIOS),
      selectionRule: text(model.selectionRule, "model.selectionRule"), thresholdSource: text(model.thresholdSource, "model.thresholdSource"),
      tuningMetric: text(model.tuningMetric, "model.tuningMetric"), fitStart: date(model.fitStart, "model.fitStart"), fitEnd: date(model.fitEnd, "model.fitEnd"),
      regularizationC: finite(model.regularizationC, "model.regularizationC"), regimeK: integer(model.regimeK, "model.regimeK"),
    },
    scenarios: byScenario(v.scenarios, "scenarios", costs),
    thresholds,
    latest,
    validation,
    comparison,
    pnlIntervals: list(v.pnlIntervals, "pnlIntervals", pnlInterval),
    distribution: distribution(v.distribution, "distribution"),
    aucIntervals: list(v.aucIntervals, "aucIntervals", aucInterval),
    coefficients: v.coefficients === null ? null : list(v.coefficients, "coefficients", coefficient),
    importance: v.importance === null ? null : list(v.importance, "importance", (entry, path) => {
      const e = record(entry, path);
      return { feature: text(e.feature, `${path}.feature`), meanDrop: finite(e.meanDrop, `${path}.meanDrop`), sdDrop: finite(e.sdDrop, `${path}.sdDrop`) };
    }),
    decisions: list(v.decisions, "decisions", (entry, path) => {
      const e = record(entry, path);
      return { stepId: text(e.stepId, `${path}.stepId`), issue: text(e.issue, `${path}.issue`), decision: text(e.decision, `${path}.decision`), rejected: text(e.rejected, `${path}.rejected`), reason: text(e.reason, `${path}.reason`) };
    }),
    missing: list(v.missing, "missing", missingRow),
    sensitivity: sensitivity(v.sensitivity, "sensitivity"),
    settings: settings(v.settings, "settings"),
    mlpGate: mlpGate(v.mlpGate, "mlpGate"),
  };
}

export type LoadState = { status: "loading" } | { status: "ready"; data: DeskData } | { status: "error"; message: string; detail: string };

/** Fetches and checks the staged snapshot. */
export async function loadDeskData(url = `${import.meta.env.BASE_URL}data/desk.json`): Promise<DeskData> {
  const response = await fetch(url, { cache: "no-cache" });
  if (!response.ok) throw new ExportError(`The snapshot file returned HTTP ${response.status}. Run npm run stage (or npm run build) to stage it.`);
  let raw: unknown;
  try { raw = await response.json(); } catch { throw new ExportError("The snapshot file is not valid JSON."); }
  return parseDeskData(raw);
}
