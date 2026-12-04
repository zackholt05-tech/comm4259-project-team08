/**
 * npm run stage: reads the committed exports in ../dashboard/results/, runs
 * the adapter's checks (manifest integrity, validation-only, schemas, date
 * windows, cross-file agreement) and writes the whitelisted snapshot to
 * public/data/desk.json. It then reads the team's memo (README.md at the
 * repository root, read only) and writes the launch page's report to
 * public/data/launch.json (stage-launch.ts). Any failed check stops the
 * build with its reason; nothing is written in that case. The results folder
 * can be overridden with DESK_RESULTS_DIR (tests and fixtures only), resolved
 * relative to desk/. The raw-data manifest the export names and the memo are
 * read from the repository root (two levels above the results folder).
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { ExportError } from "../src/data/csv.ts";
import { buildLaunch, type MemoFile } from "../src/data/stage-launch.ts";
import { buildDeskData, RAW_MANIFEST_PATH, type ExportFile, type ExportFolder } from "../src/data/stage.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** Reads a results folder: manifest.json text plus every other regular file with its SHA-256. */
export function readFolder(folder: string, repository = resolve(folder, "..", "..")): ExportFolder {
  const files: ExportFolder["files"] = {};
  for (const name of readdirSync(folder)) {
    const path = join(folder, name);
    if (!statSync(path).isFile() || name === "manifest.json") continue;
    const bytes = readFileSync(path);
    files[name] = { text: bytes.toString("utf8"), sha256: createHash("sha256").update(bytes).digest("hex") };
  }
  const manifest = readFileSync(join(folder, "manifest.json"), "utf8");
  return { manifest, files, raw: readRaw(manifest, repository) };
}

/** The committed raw-data manifest the export names, read only from data/raw/<run>/manifest.json inside the repository. */
function readRaw(manifest: string, repository: string): ExportFile | null {
  let path: unknown;
  try { path = (JSON.parse(manifest) as { snapshot?: { raw_manifest?: unknown } }).snapshot?.raw_manifest; } catch { return null; }
  if (typeof path !== "string" || !RAW_MANIFEST_PATH.test(path)) return null;
  const full = resolve(repository, path);
  if (relative(repository, full).startsWith("..") || !existsSync(full)) return null;
  const bytes = readFileSync(full);
  return { text: bytes.toString("utf8"), sha256: createHash("sha256").update(bytes).digest("hex") };
}

/** The team's memo, README.md at the repository root, with its SHA-256. */
export function readMemo(repository: string): MemoFile {
  const bytes = readFileSync(join(repository, "README.md"));
  return { text: bytes.toString("utf8"), sha256: createHash("sha256").update(bytes).digest("hex") };
}

function main() {
  const folder = resolve(root, process.env.DESK_RESULTS_DIR ?? "../dashboard/results");
  const shown = process.env.DESK_RESULTS_DIR ?? "../dashboard/results";
  try {
    const exportFolder = readFolder(folder);
    const { data, summary } = buildDeskData(exportFolder);
    const launch = buildLaunch(readMemo(resolve(folder, "..", "..")), exportFolder.manifest, exportFolder.files["model_run.json"]?.text ?? "{}");
    const outDir = join(root, "public", "data");
    mkdirSync(outDir, { recursive: true });
    const out = join(outDir, "desk.json");
    writeFileSync(out, `${JSON.stringify(data)}\n`);
    writeFileSync(join(outDir, "launch.json"), `${JSON.stringify(launch)}\n`);
    console.log(`Staged ${shown} -> public/data/desk.json (${(statSync(out).size / 1024).toFixed(1)} KB) and launch.json`);
    for (const line of summary) console.log(`  ok  ${line}`);
    console.log(`  ok  Launch report: README.md §1, §2 and §4.4 agree with each other, with manifest.json's test split (${launch.holdout.start} to ${launch.holdout.end}) and with the selection case.`);
  } catch (error) {
    const reason = error instanceof ExportError ? error.message : error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    console.error(`Stage failed for ${shown}: ${reason}`);
    process.exit(1);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
