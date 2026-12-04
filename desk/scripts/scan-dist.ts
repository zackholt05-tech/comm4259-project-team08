/**
 * npm run scan: the last step of `npm run build`. Fails the build when the
 * production output could leak something it must not carry:
 * - a holdout (test-period) figure from the project memo, or any staged date
 *   inside the test period other than the split boundaries themselves;
 * - a local path, a private-session identifier or the reference project's name;
 * - "today", "live" or "real-time" wording (the snapshot is historical);
 * - source maps, or data files other than the whitelisted desk.json and
 *   launch.json.
 * launch.json is the launch page's report, the one file allowed to carry
 * holdout figures: its keys must match a fixed whitelist (nothing from the
 * memo's §4.4 table), and its figures, formatted, may not appear anywhere
 * else in the build, so they can only reach the screen from that file.
 * Run it after `vite build`; it reads dist/ only.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
// DESK_DIST_DIR points the scan at another folder (used only to prove the scan fails on planted leaks).
const dist = resolve(root, process.env.DESK_DIST_DIR ?? "dist");

/** Text files we read; fonts and images are binary and skipped. */
const TEXT = new Set([".html", ".js", ".css", ".json", ".svg", ".txt", ".webmanifest", ".xml"]);
/** Allowed file types in dist/: anything else (csv, parquet, ipynb, map, jsonl…) fails the scan. */
const ALLOWED = new Set([...TEXT, ".woff2", ".woff", ".png", ".ico"]);

/**
 * Completed holdout figures from the project memo, written as they would be
 * shown. None of them may appear in the app's code, styles or desk.json: the
 * dashboard shows validation results only, and the launch page reads its
 * figures from launch.json at runtime. The scan adds launch.json's own
 * figures to this list.
 */
const HOLDOUT = [
  "9,574", "9574", "16,597", "16597", "3,129", "13,775", "13775", "4,201", "66,939", "66939", "1,687", "1687",
  "472 events", "472 high-volatility",
];

type Rule = { name: string; pattern: RegExp; allow?: (match: string, context: string) => boolean };
const RULES: Rule[] = [
  { name: "local path", pattern: /\/Users\/|\/home\/[a-z]|[A-Za-z]:\\\\Users/g },
  { name: "reference project", pattern: /ben-simmons|\bKTP\b/g },
  { name: "private session id", pattern: /efde5542|ai_sessions|\.claude\//g },
  { name: "source map reference", pattern: /sourceMappingURL/g },
  {
    name: "live wording",
    pattern: /\b(today|live|real-time|realtime)\b/gi,
    // aria-live is the accessibility attribute for the Replay announcer, not wording.
    allow: (_match, context) => /aria-live/.test(context),
  },
];

/** Every key path launch.json may hold, and must hold ([] marks a list). */
const LAUNCH_KEYS = [
  "schema", "source.file", "source.sha256", "source.sections[]", "snapshot.dataEnd", "validation.start", "validation.end",
  "problem", "useCase", "holdout.model", "holdout.benchmark", "holdout.scenario", "holdout.gainUsdPerDay", "holdout.ciLower",
  "holdout.ciUpper", "holdout.confidence", "holdout.sessions", "holdout.start", "holdout.end",
];
const LAUNCH_FIGURES = ["gainUsdPerDay", "ciLower", "ciUpper", "sessions"] as const;

/** Leaf key paths of a parsed JSON value, lists written as []. */
function keyPaths(value: unknown, path = "", out = new Set<string>()): Set<string> {
  if (Array.isArray(value)) value.forEach((entry) => keyPaths(entry, `${path}[]`, out));
  else if (value && typeof value === "object") for (const [key, entry] of Object.entries(value)) keyPaths(entry, path ? `${path}.${key}` : key, out);
  else out.add(path);
  return out;
}

/** launch.json: fixed keys and schema; returns its figures as plain and comma-grouped text. */
function checkLaunch(problems: string[]): string[] {
  const path = join(dist, "data", "launch.json");
  let launch: { schema?: unknown; holdout?: Record<string, unknown> };
  try { launch = JSON.parse(readFileSync(path, "utf8")) as typeof launch; }
  catch { problems.push("data/launch.json: missing or not valid JSON; run npm run stage"); return []; }
  if (launch.schema !== "karg-launch/1") problems.push(`data/launch.json: schema is ${String(launch.schema)}, expected karg-launch/1`);
  const found = keyPaths(launch);
  for (const key of found) if (!LAUNCH_KEYS.includes(key)) problems.push(`data/launch.json: unexpected key ${key}`);
  for (const key of LAUNCH_KEYS) if (!found.has(key)) problems.push(`data/launch.json: missing key ${key}`);
  return LAUNCH_FIGURES.flatMap((key) => {
    const value = Math.abs(Number(launch.holdout?.[key]));
    return Number.isFinite(value) && value >= 100 ? [String(value), value.toLocaleString("en-US")] : [];
  });
}

function walk(folder: string): string[] {
  return readdirSync(folder).flatMap((name) => {
    const path = join(folder, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

function holdoutHits(text: string, figures: readonly string[]): string[] {
  return figures.filter((figure) => new RegExp(`(?<![0-9.,])${figure.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![0-9])`).test(text));
}

/** Every YYYY-MM-DD string value in desk.json with its JSON path. */
function dates(value: unknown, path = "$", out: { path: string; value: string }[] = []) {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) out.push({ path, value });
  else if (Array.isArray(value)) value.forEach((entry, i) => dates(entry, `${path}[${i}]`, out));
  else if (value && typeof value === "object") for (const [key, entry] of Object.entries(value)) dates(entry, `${path}.${key}`, out);
  return out;
}

function main() {
  const problems: string[] = [];
  let files: string[];
  try {
    files = walk(dist);
  } catch {
    console.error("Scan failed: dist/ does not exist; run vite build first.");
    process.exit(1);
  }
  const figures = [...new Set([...HOLDOUT, ...checkLaunch(problems)])];
  const allowedJson = new Set([join("data", "desk.json"), join("data", "launch.json")]);
  for (const file of files) {
    const name = relative(dist, file);
    const ext = extname(file).toLowerCase();
    if (!ALLOWED.has(ext)) problems.push(`${name}: file type ${ext || "(none)"} is not allowed in the build`);
    if (ext === ".json" && !allowedJson.has(name)) problems.push(`${name}: only data/desk.json and data/launch.json may ship as JSON`);
    if (!TEXT.has(ext)) continue;
    const text = readFileSync(file, "utf8");
    // The JSON files hold raw numbers, never formatted figures; desk.json's test-period dates and launch.json's keys are checked separately.
    if (ext !== ".json") for (const figure of holdoutHits(text, figures)) problems.push(`${name}: holdout figure ${figure}`);
    for (const rule of RULES) {
      for (const match of text.matchAll(rule.pattern)) {
        const at = match.index ?? 0;
        const context = text.slice(Math.max(0, at - 20), at + match[0].length + 20);
        if (rule.allow?.(match[0], context)) continue;
        problems.push(`${name}: ${rule.name} "${context.replace(/\s+/g, " ")}"`);
      }
    }
  }

  // desk.json: no staged date inside the test period except the split boundaries.
  const deskPath = join(dist, "data", "desk.json");
  const desk = JSON.parse(readFileSync(deskPath, "utf8")) as { splits: { test: { start: string; end: string } } };
  const { start, end } = desk.splits.test;
  const boundaries = new Set(["$.splits.test.start", "$.splits.test.end", "$.snapshot.labeledEnd"]);
  const inTest = dates(desk).filter((d) => d.value >= start && d.value <= end && !boundaries.has(d.path));
  for (const d of inTest.slice(0, 10)) problems.push(`data/desk.json: ${d.path} = ${d.value} falls in the test period ${start} to ${end}`);
  if (inTest.length > 10) problems.push(`data/desk.json: ${inTest.length - 10} more test-period dates`);
  const keys = JSON.stringify(desk).match(/"(test_[a-z_]+|holdout[A-Za-z_]*)":/g) ?? [];
  for (const key of keys) problems.push(`data/desk.json: unexpected key ${key}`);

  if (problems.length) {
    console.error(`Scan failed: ${problems.length} problem(s) in dist/`);
    for (const line of problems) console.error(`  ${line}`);
    process.exit(1);
  }
  console.log(`Scan passed: ${files.length} files in dist/; holdout figures only in launch.json (whitelisted keys); no test-period dates in desk.json; no local paths, private identifiers or live wording.`);
}

main();
