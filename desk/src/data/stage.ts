/**
 * Stage: turns the manifest-backed exports in dashboard/results/ into the
 * whitelisted DeskData snapshot the browser reads. Runs at build time (via
 * scripts/stage-data.ts) and in the adapter tests; it has no Node imports.
 *
 * It stops with an ExportError, never a partial snapshot, when:
 * - the folder fails the manifest integrity rule (a listed file missing or
 *   changed, or an unlisted file present: the same rule as Python's
 *   verify_results);
 * - the export is not validation-only (evaluation_split, test_scored);
 * - a CSV's columns change, a value is not the documented type, or a row falls
 *   outside its date window (validation rows inside splits.validation, signal
 *   rows after snapshot.labeled_end and on or before snapshot.data_end);
 * - exported actions, P&L or summaries disagree with each other (each
 *   frozen action equals score >= training-fit cutoff, each daily P&L equals
 *   its payoff cell, means and counts equal model_comparison.csv, and the
 *   bootstrap distribution reproduces its interval);
 * - the cost-sensitivity grid, the model settings or the neural net's gate
 *   disagree with the other exports or the selection rule (stage-models.ts).
 */
import { cells, parseCsv, type Table } from "./csv.ts";
import { check, close, date, finite, has, integer, literal, record, sha256, text, timestamp } from "./guard.ts";
import { isDefensive } from "./rules.ts";
import { readMlpGate, readSensitivity, readSettings } from "./stage-models.ts";
import { readTables, type ExportFile } from "./stage-tables.ts";
import { PAIR, POLICIES, SCENARIOS, type DeskData, type Flag, type Policy, type RawSnapshot, type Scenario } from "./types.ts";

export type { ExportFile };
/**
 * The folder as read from disk: manifest.json text plus every other file with its SHA-256,
 * and the committed raw-data manifest that the export names (null when it could not be read).
 */
export type ExportFolder = { manifest: string; files: Record<string, ExportFile>; raw: ExportFile | null };

/** Where an export says its raw-data manifest lives, relative to the repository root. */
export const RAW_MANIFEST_PATH = /^data\/raw\/[A-Za-z0-9_.-]+\/manifest\.json$/;

export const REQUIRED_FILES = [
  "model_run.json", "data_overview.json", "pnl_scenarios.csv", "model_comparison.csv", "validation_predictions.csv",
  "daily_pnl.csv", "latest_signal.csv", "pnl_bootstrap.csv", "pnl_bootstrap_distribution.csv", "auc_bootstrap.csv",
  "permutation_importance.csv", "decision_table.csv", "missing_values.csv", "pnl_sensitivity.csv", "model_tuning.csv",
] as const;
/** Newer exports only; an older export hides the section with a message instead of failing. */
export const OPTIONAL_FILES = ["logistic_coefficients.csv"] as const;

function verifyFolder(folder: ExportFolder) {
  const manifest = record(JSON.parse(folder.manifest), "manifest.json");
  const listed = record(manifest.files, "manifest.json files");
  for (const [name, digest] of Object.entries(listed)) {
    const expected = sha256(digest, `manifest.json files.${name}`);
    const file = folder.files[name];
    check(file, `${name} is listed in manifest.json but missing from the folder; rerun make export-dashboard`);
    check(file.sha256 === expected, `${name} changed after export (SHA-256 ${file.sha256.slice(0, 12)}… versus manifest ${expected.slice(0, 12)}…); rerun make export-dashboard`);
  }
  const unlisted = Object.keys(folder.files).filter((name) => !has(listed, name)).sort();
  check(unlisted.length === 0, `Results not listed in manifest.json: ${unlisted.join(", ")}; rerun make export-dashboard`);
  for (const name of REQUIRED_FILES) check(has(listed, name), `${name} is not in this export; rerun make export-dashboard`);
  check(manifest.evaluation_split === "validation", 'manifest.json evaluation_split is not "validation"; refusing to show performance');
  check(manifest.test_scored === false, "manifest.json test_scored is not false; refusing to show performance");
  check(has(manifest, "snapshot") && has(manifest, "splits"), "manifest.json has no snapshot or splits (an export older than 2026-12-02); rerun make export-dashboard");
  const snap = record(manifest.snapshot, "manifest.json snapshot");
  const splits = record(manifest.splits, "manifest.json splits");
  const window = (key: string) => {
    const value = record(splits[key], `manifest.json splits.${key}`);
    return { start: date(value.start, `splits.${key}.start`), end: date(value.end, `splits.${key}.end`), rows: integer(value.rows, `splits.${key}.rows`) };
  };
  const test = window("test");
  return {
    listed: Object.keys(listed).sort(),
    source: {
      exportGeneratedAt: timestamp(manifest.generated_at, "manifest.json generated_at"),
      configSha256: sha256(manifest.config_sha256, "manifest.json config_sha256"),
      modelsRunSha256: sha256(manifest.models_run_sha256, "manifest.json models_run_sha256"),
      rawManifest: rawPath(snap.raw_manifest),
      rawManifestSha256: sha256(snap.raw_manifest_sha256, "snapshot.raw_manifest_sha256"),
    },
    snapshot: {
      dataStart: date(snap.data_start, "snapshot.data_start"),
      dataEnd: date(snap.data_end, "snapshot.data_end"),
      labeledStart: date(snap.labeled_start, "snapshot.labeled_start"),
      labeledEnd: date(snap.labeled_end, "snapshot.labeled_end"),
    },
    // The test period contributes its dates only: no test rows, labels or results are staged.
    splits: { train: window("train"), validation: window("validation"), test: { start: test.start, end: test.end } },
  };
}

function readModelRun(json: string) {
  const run = record(JSON.parse(json), "model_run.json");
  check(run.test_scored === false, "model_run.json test_scored is not false; refusing to show performance");
  check(run.pnl_units === "usd_per_trading_day", "model_run.json pnl_units is not usd_per_trading_day");
  const models = record(run.models, "model_run.json models");
  const vix = record(run.vix_thresholds, "model_run.json vix_thresholds");
  const logistic = record(models.logistic, "models.logistic");
  const thresholds = Object.fromEntries(SCENARIOS.map((scenario) => {
    const row: Partial<Record<Policy, number | null>> = { vix_rule: finite(record(vix[scenario], `vix_thresholds.${scenario}`).threshold, `vix_thresholds.${scenario}.threshold`), always_normal: null, always_defensive: null };
    for (const model of ["logistic", "random_forest", "decision_tree", "mlp"] as const) {
      const entry = record(record(record(models[model], `models.${model}`).thresholds, `models.${model}.thresholds`)[scenario], `models.${model}.thresholds.${scenario}`);
      row[model] = finite(entry.threshold, `models.${model}.thresholds.${scenario}.threshold`);
    }
    return [scenario, row as Record<Policy, number | null>];
  })) as Record<Scenario, Record<Policy, number | null>>;
  return {
    run,
    thresholds,
    model: {
      selected: literal(run.best_model, "model_run.json best_model", POLICIES),
      selectionScenario: literal(run.selection_scenario, "model_run.json selection_scenario", SCENARIOS),
      selectionRule: text(run.rule, "model_run.json rule"),
      thresholdSource: text(run.threshold_source, "model_run.json threshold_source"),
      tuningMetric: text(run.tuning_metric, "model_run.json tuning_metric"),
      fitStart: date(run.fit_start, "model_run.json fit_start"),
      fitEnd: date(run.fit_end, "model_run.json fit_end"),
      regularizationC: finite(record(logistic.params, "models.logistic.params").C, "models.logistic.params.C"),
      regimeK: integer(logistic.selected_k, "models.logistic.selected_k"),
    },
  };
}

function readOverview(json: string, splits: ReturnType<typeof verifyFolder>["splits"]) {
  const overview = record(JSON.parse(json), "data_overview.json");
  const parts = record(overview.splits, "data_overview.json splits");
  for (const key of ["train", "validation"] as const) {
    const part = record(parts[key], `data_overview.json splits.${key}`);
    check(part.start === splits[key].start && part.end === splits[key].end && part.rows === splits[key].rows, `data_overview.json splits.${key} disagrees with manifest.json`);
  }
  return {
    horizonSessions: 20,
    cutoffAnnualized: finite(overview.training_volatility_cutoff, "data_overview.json training_volatility_cutoff"),
    trainingPositiveRate: finite(record(parts.train, "splits.train").positive_rate, "splits.train.positive_rate"),
    validationPositives: integer(record(parts.validation, "splits.validation").positives, "splits.validation.positives"),
  };
}

type Pair = { vix: number; logistic: number };

/** latest_signal.csv: the unlabeled sessions after the last complete label, both policies, every cost case. */
function readLatest(table: Table, thresholds: Record<Scenario, Record<Policy, number | null>>, snapshot: { labeledEnd: string; dataEnd: string }): DeskData["latest"] {
  const byDate = new Map<string, { score: Partial<Pair>; defensive: Partial<Record<Scenario, Partial<Record<(typeof PAIR)[number], Flag>>>> }>();
  table.rows.forEach((row, index) => {
    const cell = cells(table, row, index);
    const day = cell.date("Date");
    check(day > snapshot.labeledEnd && day <= snapshot.dataEnd, `latest_signal.csv: ${day} is outside the unlabeled window (after ${snapshot.labeledEnd}, through ${snapshot.dataEnd})`);
    const policy = cell.oneOf("policy", PAIR);
    const scenario = cell.oneOf("scenario", SCENARIOS);
    const score = cell.number("score");
    const threshold = cell.number("threshold");
    const defensive = cell.flag("defensive");
    const frozen = thresholds[scenario][policy] as number;
    check(close(threshold, frozen), `latest_signal.csv row ${index + 2}: ${policy} ${scenario} cutoff ${threshold} differs from model_run.json ${frozen}`);
    check(defensive === isDefensive(score, frozen), `latest_signal.csv row ${index + 2}: action does not follow score >= cutoff`);
    const entry = byDate.get(day) ?? { score: {}, defensive: {} };
    const key = policy === "vix_rule" ? "vix" : "logistic";
    check(entry.score[key] === undefined || entry.score[key] === score, `latest_signal.csv: ${policy} score on ${day} differs between cost cases`);
    entry.score[key] = score;
    const cases = (entry.defensive[scenario] ??= {});
    check(cases[policy] === undefined, `latest_signal.csv: duplicate ${policy} ${scenario} row on ${day}`);
    cases[policy] = defensive;
    byDate.set(day, entry);
  });
  const dates = [...byDate.keys()].sort();
  check(dates.length > 0, "latest_signal.csv has no unlabeled sessions");
  const series: DeskData["latest"] = { dates, vix: [], logistic: [], defensive: Object.fromEntries(SCENARIOS.map((s) => [s, { vix_rule: [] as Flag[], logistic: [] as Flag[] }])) as DeskData["latest"]["defensive"] };
  for (const day of dates) {
    const entry = byDate.get(day)!;
    check(entry.score.vix !== undefined && entry.score.logistic !== undefined, `latest_signal.csv: ${day} lacks a VIX or logistic row`);
    series.vix.push(entry.score.vix);
    series.logistic.push(entry.score.logistic);
    for (const scenario of SCENARIOS) {
      for (const policy of PAIR) {
        const value = entry.defensive[scenario]?.[policy];
        check(value !== undefined, `latest_signal.csv: ${day} lacks ${policy} in the ${scenario} case`);
        series.defensive[scenario][policy].push(value);
      }
    }
  }
  return series;
}

function rawPath(value: unknown): string {
  const path = text(value, "snapshot.raw_manifest");
  check(RAW_MANIFEST_PATH.test(path), `snapshot.raw_manifest is not a data/raw/<run>/manifest.json path: ${path}`);
  return path;
}

/** Reads the whitelisted fields of the raw-data manifest after checking its SHA-256 against the export's record. */
function readRaw(raw: ExportFile | null, path: string, digest: string, dataEnd: string): RawSnapshot {
  check(raw, `${path} could not be read; the build needs the committed data/raw folder`);
  check(raw.sha256 === digest, `${path} changed since the export (SHA-256 ${raw.sha256.slice(0, 12)}… versus ${digest.slice(0, 12)}…)`);
  const manifest = record(JSON.parse(raw.text), path);
  const files = record(manifest.files, `${path} files`);
  const series = Object.entries(files).map(([name, value]) => {
    const f = record(value, `${path} files.${name}`);
    const identifier = has(f, "ticker") ? f.ticker : f.series;
    return {
      name, source: text(f.source, `${path} files.${name}.source`), identifier: text(identifier, `${path} files.${name} ticker/series`),
      firstDate: date(f.first_date, `${path} files.${name}.first_date`), lastDate: date(f.last_date, `${path} files.${name}.last_date`),
      rows: integer(f.rows, `${path} files.${name}.rows`),
    };
  });
  const requestedEnd = date(manifest.requested_end_inclusive, `${path} requested_end_inclusive`);
  check(series.length > 0, `${path} lists no series`);
  check(series.every((s) => s.lastDate <= requestedEnd), `${path}: a series ends after the requested end`);
  check(series.some((s) => s.lastDate === dataEnd), `${path}: no series ends on the snapshot's last session ${dataEnd}`);
  return { retrievedAt: timestamp(manifest.retrieved_at, `${path} retrieved_at`), requestedStart: date(manifest.requested_start, `${path} requested_start`), requestedEnd, series };
}

export type StageResult = { data: DeskData; summary: string[] };

/** Builds the staged snapshot, or throws an ExportError naming the first problem. */
export function buildDeskData(folder: ExportFolder): StageResult {
  const verified = verifyFolder(folder);
  const file = (name: string) => (folder.files[name] as ExportFile).text;
  const { run, thresholds, model } = readModelRun(file("model_run.json"));
  const target = readOverview(file("data_overview.json"), verified.splits);
  const latest = readLatest(parseCsv("latest_signal.csv", file("latest_signal.csv"), ["Date", "policy", "scenario", "score", "threshold", "defensive"]), thresholds, verified.snapshot);
  const tables = readTables(file, folder.files, thresholds, verified.splits.validation, model.selected);
  const raw = readRaw(folder.raw, verified.source.rawManifest, verified.source.rawManifestSha256, verified.snapshot.dataEnd);
  const mlpGate = readMlpGate(run, tables.comparison, model.selectionScenario, model.selected);
  const sensitivity = readSensitivity(file("pnl_sensitivity.csv"), { scenarios: tables.scenarios, thresholds, comparison: tables.comparison, selectionScenario: model.selectionScenario, gate: mlpGate });
  const settings = readSettings(run, file("model_tuning.csv"));
  const primary = tables.pnlIntervals.find((r) => r.scenario === tables.distribution.scenario && r.benchmark === tables.distribution.benchmark && r.blockLength === tables.distribution.blockLength);
  const inputs = [...REQUIRED_FILES, ...OPTIONAL_FILES.filter((name) => has(folder.files, name))].map((name) => ({ file: name, sha256: (folder.files[name] as ExportFile).sha256 }));
  const checks = [
    `All ${verified.listed.length} files listed in manifest.json are present, unchanged (SHA-256) and nothing unlisted is in the folder.`,
    "The export is validation-only: evaluation_split is validation and no test-period result is staged.",
    `${tables.validation.dates.length.toLocaleString("en-US")} validation sessions fall inside ${verified.splits.validation.start} to ${verified.splits.validation.end}.`,
    `${latest.dates.length} signal sessions fall after the last complete label (${verified.snapshot.labeledEnd}) and on or before ${verified.snapshot.dataEnd}.`,
    "Every frozen action of the five scored policies equals score at or above its training-fit cutoff, in every cost case.",
    "Every daily P&L equals its outcome cell in pnl_scenarios.csv, and every policy's mean and confusion counts equal model_comparison.csv.",
    `The ${tables.distribution.replicates.toLocaleString("en-US")} bootstrap resamples reproduce their row's mean and ${Math.round((primary?.confidence ?? 0) * 100)}% percentile interval in pnl_bootstrap.csv.`,
    `The raw-data manifest ${verified.source.rawManifest} matches its recorded SHA-256; its ${raw.series.length} series end on or before ${raw.requestedEnd}.`,
    `The cost-sensitivity grid has all ${sensitivity.cells.length} cells; its team cells equal pnl_scenarios.csv, model_run.json and model_comparison.csv, and each selected model follows the selection rule.`,
    "Each model's tuned settings match its selected row in model_tuning.csv; training-fold scores are not staged.",
  ];
  const data: DeskData = {
    schema: "closing-desk/2",
    source: { ...verified.source, raw, evaluationSplit: "validation", inputs, checks },
    snapshot: verified.snapshot,
    splits: verified.splits,
    target: { ...target, validationPositives: tables.validation.label.filter((value) => value === 1).length },
    model,
    scenarios: tables.scenarios,
    thresholds,
    latest,
    validation: tables.validation,
    comparison: tables.comparison,
    pnlIntervals: tables.pnlIntervals,
    distribution: tables.distribution,
    aucIntervals: tables.aucIntervals,
    coefficients: tables.coefficients,
    importance: tables.importance,
    decisions: tables.decisions,
    missing: tables.missing,
    sensitivity,
    settings,
    mlpGate,
  };
  check(target.validationPositives === data.target.validationPositives, "data_overview.json validation positives differ from validation_predictions.csv labels");
  return { data, summary: checks };
}

