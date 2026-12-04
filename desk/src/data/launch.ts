/**
 * The launch report: the three statements on the launch page (business
 * problem, modeling use case, holdout result), staged by stage-launch.ts from
 * the team's memo into public/data/launch.json. Only the launch page fetches
 * it; the dashboard never does, so every dashboard figure stays validation.
 * This module checks the file's shape in the browser; the stage has already
 * cross-checked its figures against the memo's tables and the manifest.
 */
import { ExportError } from "./csv.ts";
import { check, date, finite, integer, list, literal, record, sha256, text } from "./guard.ts";
import { SCENARIOS, type Scenario } from "./types.ts";

export const LAUNCH_SCHEMA = "karg-launch/1";

export type LaunchData = {
  schema: typeof LAUNCH_SCHEMA;
  /** The memo the statements were read from, and which sections. */
  source: { file: "README.md"; sha256: string; sections: string[] };
  snapshot: { dataEnd: string };
  /** The validation window, which every dashboard figure comes from. */
  validation: { start: string; end: string };
  /** README §2, first sentence of the first paragraph, verbatim. */
  problem: string;
  /** README §2, second and third sentences of the first paragraph, verbatim. */
  useCase: string;
  holdout: {
    model: "logistic";
    benchmark: "vix_rule";
    scenario: Scenario;
    /** Modeled P&L gained per day over the benchmark, USD. */
    gainUsdPerDay: number;
    ciLower: number;
    ciUpper: number;
    /** 0–1, e.g. 0.95. */
    confidence: number;
    sessions: number;
    start: string;
    end: string;
  };
};

/** Checks a parsed launch.json; throws ExportError naming the first problem. */
export function parseLaunch(value: unknown): LaunchData {
  const v = record(value, "launch.json");
  const source = record(v.source, "source");
  const holdout = record(v.holdout, "holdout");
  const out: LaunchData = {
    schema: literal(v.schema, "schema", [LAUNCH_SCHEMA]),
    source: { file: literal(source.file, "source.file", ["README.md"]), sha256: sha256(source.sha256, "source.sha256"), sections: list(source.sections, "source.sections", text) },
    snapshot: { dataEnd: date(record(v.snapshot, "snapshot").dataEnd, "snapshot.dataEnd") },
    validation: { start: date(record(v.validation, "validation").start, "validation.start"), end: date(record(v.validation, "validation").end, "validation.end") },
    problem: text(v.problem, "problem"),
    useCase: text(v.useCase, "useCase"),
    holdout: {
      model: literal(holdout.model, "holdout.model", ["logistic"]),
      benchmark: literal(holdout.benchmark, "holdout.benchmark", ["vix_rule"]),
      scenario: literal(holdout.scenario, "holdout.scenario", SCENARIOS),
      gainUsdPerDay: finite(holdout.gainUsdPerDay, "holdout.gainUsdPerDay"),
      ciLower: finite(holdout.ciLower, "holdout.ciLower"),
      ciUpper: finite(holdout.ciUpper, "holdout.ciUpper"),
      confidence: finite(holdout.confidence, "holdout.confidence"),
      sessions: integer(holdout.sessions, "holdout.sessions"),
      start: date(holdout.start, "holdout.start"),
      end: date(holdout.end, "holdout.end"),
    },
  };
  const h = out.holdout;
  check(h.ciLower < h.gainUsdPerDay && h.gainUsdPerDay < h.ciUpper, "holdout: the interval does not contain the point estimate");
  check(h.confidence > 0 && h.confidence < 1, "holdout.confidence: expected a share between 0 and 1");
  check(h.start < h.end && out.validation.end < h.start, "holdout: dates are out of order or overlap validation");
  check(out.problem.length > 0 && out.useCase.length > 0, "problem and useCase must not be empty");
  return out;
}

/** Fetches and checks the launch report. */
export async function loadLaunch(url = `${import.meta.env.BASE_URL}data/launch.json`): Promise<LaunchData> {
  const response = await fetch(url, { cache: "no-cache" });
  if (!response.ok) throw new ExportError(`The launch report returned HTTP ${response.status}. Run npm run stage (or npm run build) to stage it.`);
  let raw: unknown;
  try { raw = await response.json(); } catch { throw new ExportError("The launch report is not valid JSON."); }
  return parseLaunch(raw);
}
