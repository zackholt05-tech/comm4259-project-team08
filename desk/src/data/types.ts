/**
 * The staged snapshot that KARG Alpha reads: one JSON file written by
 * `npm run stage` from the manifest-backed exports in dashboard/results/.
 *
 * Every field here is whitelisted from a contract-authorized export
 * (docs/dashboard_data_contract.md). Units are part of the field name or the
 * comment: probabilities are 0–1, VIX is index points, P&L is modeled USD per
 * trading day, dates are calendar dates (YYYY-MM-DD, one NYSE session each).
 * Missing values are null, never 0. Nothing from the test period except its
 * dates is staged, and no test-period performance exists in the exports.
 */

export const SCENARIOS = ["low", "medium", "high"] as const;
export type Scenario = (typeof SCENARIOS)[number];

export const POLICIES = ["logistic", "vix_rule", "always_normal", "always_defensive", "random_forest", "decision_tree", "mlp"] as const;
export type Policy = (typeof POLICIES)[number];

/** The two policies the desk compares every session: the governing rule and the shadow signal. */
export const PAIR = ["vix_rule", "logistic"] as const;
export type PairPolicy = (typeof PAIR)[number];

/** The three tested classifiers that do not govern or shadow the desk: candidates, never adopted. */
export const CHALLENGERS = ["random_forest", "decision_tree", "mlp"] as const;
export type Challenger = (typeof CHALLENGERS)[number];

/** Policies with a per-session score (VIX points or a probability); the two always-policies have none. */
export const SCORED = ["vix_rule", "logistic", "random_forest", "decision_tree", "mlp"] as const;
export type ScoredPolicy = (typeof SCORED)[number];

/** The fitted classifiers, in the order the pipeline tuned them. */
export const MODELS = ["logistic", "decision_tree", "random_forest", "mlp"] as const;
export type Model = (typeof MODELS)[number];

/** Benchmark policies whose per-session P&L follows from the label alone. */
export const FIXED = ["always_normal", "always_defensive"] as const;

/** 1 = quote defensively (wider spreads, less inventory), 0 = quote normally. */
export type Flag = 0 | 1;

export type Window = { start: string; end: string };
export type CountedWindow = Window & { rows: number };

/** Daily modeled P&L for each outcome cell (USD per day), from pnl_scenarios.csv. */
export type Payoff = { TN: number; FP: number; FN: number; TP: number };

export type ScenarioCosts = {
  dailyVolumeUsd: number;
  halfSpreadBps: number;
  defensiveSpreadMultiplier: number;
  flowRetainedCalm: number;
  flowRetainedTurbulent: number;
  inventoryUsd: number;
  defensiveInventoryFraction: number;
  calmAdverseMovePct: number;
  turbulentAdverseMovePct: number;
  payoff: Payoff;
  breakEvenProbability: number;
};

/** One policy's validation result in one cost case (model_comparison.csv). */
export type PolicyResult = {
  policy: Policy;
  /** Training-fit cutoff; null for always-normal/always-defensive, whose exported 0.5 is a placeholder. */
  threshold: number | null;
  rocAuc: number | null;
  averagePrecision: number | null;
  precision: number;
  recall: number;
  defensiveRate: number;
  tn: number;
  fp: number;
  fn: number;
  tp: number;
  expectedDailyProfit: number;
};

/** Paired circular block bootstrap of logistic minus a benchmark, validation P&L (pnl_bootstrap.csv). */
export type PnlInterval = {
  scenario: Scenario;
  benchmark: Policy;
  blockLength: number;
  point: number;
  lower: number;
  upper: number;
  confidence: number;
  includesZero: boolean;
  bootstrapMean: number;
  replicates: number;
  seed: number;
  pairedSessions: number;
  /** Resampling method as exported, e.g. paired circular block bootstrap, percentile interval. */
  method: string;
};

/** ROC AUC difference, logistic minus a benchmark (auc_bootstrap.csv). */
export type AucInterval = {
  benchmark: Policy;
  blockLength: number;
  modelAuc: number;
  benchmarkAuc: number;
  point: number;
  lower: number;
  upper: number;
  confidence: number;
  includesZero: boolean;
  sessions: number;
  highVolSessions: number;
  method: string;
};

/** The 10,000 resampled mean gaps behind one pnl_bootstrap.csv row, binned for a histogram. */
export type Distribution = {
  scenario: Scenario;
  benchmark: Policy;
  blockLength: number;
  seed: number;
  replicates: number;
  binWidth: number;
  /** Left edge of the first bin, USD per day. */
  binStart: number;
  counts: number[];
  mean: number;
  min: number;
  max: number;
  /** Share of resamples below zero (logistic behind the benchmark). */
  shareBelowZero: number;
};

export type Coefficient = {
  term: string;
  termType: "intercept" | "standardized_numeric" | "regime_indicator";
  feature: string | null;
  regimeCluster: number | null;
  coefficient: number;
  oddsRatio: number | null;
  inputUnit: string;
  trainingMedian: number | null;
  trainingMean: number | null;
  trainingSd: number | null;
  trainingSessions: number | null;
};

export type Importance = { feature: string; meanDrop: number; sdDrop: number };

export type Decision = { stepId: string; issue: string; decision: string; rejected: string; reason: string };

export type MissingRow = {
  variable: string;
  rawRows: number;
  rawMissing: number;
  missingOnCalendar: number;
  forwardFilled: number;
  missingAfterFillAndLag: number;
  lagSessions: number;
};

export type PairSeries = {
  dates: string[];
  /** VIX input used by the rule: the prior session's close (one-session publication lag). */
  vix: number[];
  /** Logistic probability of a high-volatility next 20 sessions, 0–1. */
  logistic: number[];
  defensive: Record<Scenario, Record<PairPolicy, Flag[]>>;
};

/**
 * One point of the cost-sensitivity grid (pnl_sensitivity.csv): calm-day flow kept when
 * defensive (rCalm) and inventory kept when defensive (f), with each policy's cutoff
 * re-chosen on training data and its validation P&L at that cutoff.
 */
export type SensitivityCell = {
  rCalm: number;
  f: number;
  scenario: Scenario;
  breakEven: number;
  /** The team's configured pair (the values pnl_scenarios.csv uses). */
  team: boolean;
  /** The model the selection rule picked here; only in the selection case, otherwise null. */
  pick: Policy | null;
  /** Training-fit cutoff per policy; null for the two always-policies. */
  threshold: Record<Policy, number | null>;
  /** Validation modeled P&L, USD per day. */
  profit: Record<Policy, number>;
};
export type Sensitivity = { rCalm: number[]; f: number[]; cells: SensitivityCell[] };

/** A fitted model's settings (model_run.json) and the grid searched on training folds (model_tuning.csv, scores left out). */
export type ModelSettings = {
  model: Model;
  /** Every fitted setting, written for display. */
  params: Record<string, string>;
  /** The settings that were tuned. */
  tuned: string[];
  grid: { params: Record<string, string>; selected: boolean }[];
};

/** The adoption gate for the neural net (model_run.json mlp_gate), validation P&L in USD per day. */
export type MlpGate = { rulePassed: boolean; adopted: boolean; override: string | null; mlpProfit: number; bestProfit: number };

export type RawSeries = { name: string; source: string; identifier: string; firstDate: string; lastDate: string; rows: number };
export type RawSnapshot = { retrievedAt: string; requestedStart: string; requestedEnd: string; series: RawSeries[] };

export type DeskData = {
  schema: "closing-desk/2";
  source: {
    /** UTC time `make export-dashboard` wrote the files: an export time, not a market-data time. */
    exportGeneratedAt: string;
    configSha256: string;
    modelsRunSha256: string;
    rawManifest: string;
    rawManifestSha256: string;
    /** Whitelisted fields of the committed raw-data manifest (hash-checked against rawManifestSha256). */
    raw: RawSnapshot;
    evaluationSplit: "validation";
    inputs: { file: string; sha256: string }[];
    checks: string[];
  };
  snapshot: { dataStart: string; dataEnd: string; labeledStart: string; labeledEnd: string };
  splits: { train: CountedWindow; validation: CountedWindow; test: Window };
  target: { horizonSessions: number; cutoffAnnualized: number; trainingPositiveRate: number; validationPositives: number };
  model: {
    selected: Policy;
    selectionScenario: Scenario;
    selectionRule: string;
    thresholdSource: string;
    tuningMetric: string;
    fitStart: string;
    fitEnd: string;
    regularizationC: number;
    regimeK: number;
  };
  scenarios: Record<Scenario, ScenarioCosts>;
  thresholds: Record<Scenario, Record<Policy, number | null>>;
  latest: PairSeries;
  /** Validation sessions; challengers holds each candidate's probability, 0–1, aligned with dates. */
  validation: PairSeries & { label: Flag[]; challengers: Record<Challenger, number[]> };
  comparison: Record<Scenario, PolicyResult[]>;
  pnlIntervals: PnlInterval[];
  distribution: Distribution;
  aucIntervals: AucInterval[];
  /** null when the export predates logistic_coefficients.csv. */
  coefficients: Coefficient[] | null;
  importance: Importance[] | null;
  decisions: Decision[];
  missing: MissingRow[];
  sensitivity: Sensitivity;
  settings: ModelSettings[];
  mlpGate: MlpGate;
};
