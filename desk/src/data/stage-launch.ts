/**
 * Stage, launch report: the launch page's three statements, read from the
 * team's memo (the repository README, which the app never edits) and checked
 * against the export before public/data/launch.json is written.
 *
 * - Business problem and modeling use case: §2's first paragraph, verbatim
 *   (sentence 1, then sentences 2–3; exactly three sentences required).
 * - Holdout result: §1's bold figures (gain per day over the VIX rule and its
 *   interval), the cost case named beside them, and the holdout years.
 * - Cross-checks, each stopping the build with a named error: §4.4's table
 *   (logistic minus VIX rule equals the gain, to the dollar); §4.4's session
 *   count and dates equal the manifest's test split; §1's years equal that
 *   window; the interval contains the gain; the case is the selection case
 *   and logistic the selected model in model_run.json.
 * §4.4's table values are only compared, never staged. If the memo's wording
 * changes, the patterns below must be updated on purpose; there is no fallback.
 */
import { check, fail, record, text } from "./guard.ts";
import { LAUNCH_SCHEMA, type LaunchData } from "./launch.ts";
import { SCENARIOS, type Scenario } from "./types.ts";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** Abbreviations whose full stop does not end a sentence. */
const ABBREVIATIONS = ["a.m.", "p.m.", "e.g.", "i.e.", "U.S.", "vs.", "etc."];

export type MemoFile = { text: string; sha256: string };

/** The body of the section whose heading matches, up to the next heading of the same or higher level. */
function section(readme: string, heading: RegExp, name: string): string {
  const lines = readme.split(/\r?\n/);
  const start = lines.findIndex((line) => heading.test(line));
  if (start < 0) fail(`README.md: section "${name}" not found; update stage-launch.ts if the memo's headings changed.`);
  const level = (lines[start] as string).match(/^#+/)?.[0].length ?? 2;
  const next = lines.findIndex((line, i) => i > start && (line.match(/^(#+) /)?.[1]?.length ?? 99) <= level);
  return lines.slice(start + 1, next < 0 ? undefined : next).join("\n");
}

function find(body: string, pattern: RegExp, where: string, expected: string): RegExpMatchArray {
  const found = body.match(pattern);
  if (!found) fail(`README.md ${where}: expected "${expected}" — not found; update stage-launch.ts if the memo wording changed.`);
  return found;
}

/** "9,574" → 9574; a leading minus (− or -) makes it negative. */
function amount(sign: string | undefined, digits: string | undefined): number {
  const value = Number((digits ?? "").replace(/,/g, ""));
  check(Number.isFinite(value), `README.md: "${digits}" is not a number`);
  return sign === "−" || sign === "-" ? -value : value;
}

/** "January 2, 2020" → "2020-01-02". */
function isoDate(written: string | undefined, where: string): string {
  const parts = (written ?? "").match(/^(\w+) (\d{1,2}), (\d{4})$/);
  const month = parts ? MONTHS.indexOf(parts[1] as string) : -1;
  if (!parts || month < 0) fail(`README.md ${where}: "${written}" is not a date like "January 2, 2020"`);
  return `${parts[3]}-${String(month + 1).padStart(2, "0")}-${(parts[2] as string).padStart(2, "0")}`;
}

/** Splits a paragraph into sentences without breaking at "p.m." and the like. */
export function sentences(paragraph: string): string[] {
  let guarded = paragraph.replace(/\s+/g, " ").trim();
  ABBREVIATIONS.forEach((abbreviation, i) => { guarded = guarded.split(abbreviation).join(`\uE000${i}\uE000`); });
  return guarded
    .split(/(?<=[.!?])\s+(?=[A-Z0-9“"])/)
    .map((sentence) => sentence.replace(/\uE000(\d+)\uE000/g, (_m, i: string) => ABBREVIATIONS[Number(i)] as string));
}

export function buildLaunch(readme: MemoFile, manifestText: string, modelRunText: string): LaunchData {
  const manifest = record(JSON.parse(manifestText), "manifest.json");
  const splits = record(manifest.splits, "manifest.json splits");
  const test = record(splits.test, "manifest.json splits.test");
  const validation = record(splits.validation, "manifest.json splits.validation");
  const snapshot = record(manifest.snapshot, "manifest.json snapshot");
  const run = record(JSON.parse(modelRunText), "model_run.json");

  // §2: the business problem and the modeling use case, verbatim.
  const s2 = section(readme.text, /^## 2\. Business problem/, "§2 Business problem");
  const paragraph = s2.split(/\n\s*\n/).map((p) => p.trim()).find((p) => p && !p.startsWith("|") && !p.startsWith("#"));
  if (!paragraph) fail("README.md §2: expected a first paragraph — not found; update stage-launch.ts if the memo wording changed.");
  const parts = sentences(paragraph);
  check(parts.length === 3, `README.md §2: expected the first paragraph to have exactly 3 sentences (problem; use case in two) — found ${parts.length}; update stage-launch.ts if the memo wording changed.`);

  // §1: the holdout result.
  const s1 = section(readme.text, /^## 1\. Bottom line up front/, "§1 Bottom line up front");
  const gain = find(s1, /\*\*\$([\d,]+) per day in modeled profit and loss \(P&L\)\*\*/, "§1", "**$<n> per day in modeled profit and loss (P&L)**");
  const wording = find(s1, /logistic regression added \*\*\$[\d,]+ per day in modeled profit and loss \(P&L\)\*\* over the VIX rule under our (low|medium|high) cost assumptions/, "§1", "logistic regression added **$<n> per day …** over the VIX rule under our <low|medium|high> cost assumptions");
  const ci = find(s1, /The (\d+)% confidence interval was \*\*([+−-])\$([\d,]+) to ([+−-])\$([\d,]+) per day\*\*/, "§1", "The <n>% confidence interval was **+$<n> to +$<n> per day**");
  const years = find(s1, /On the (\d{4})–(\d{4}) holdout/, "§1", "On the <year>–<year> holdout");

  // §4.4: the holdout table and window, compared only.
  const s44 = section(readme.text, /^### 4\.4 /, "§4.4");
  const covered = find(s44, /The test covered ([\d,]+) labeled decision sessions from (\w+ \d{1,2}, \d{4}) through (\w+ \d{1,2}, \d{4})/, "§4.4", "The test covered <n> labeled decision sessions from <Month d, yyyy> through <Month d, yyyy>");
  const logisticRow = find(s44, /^\| Logistic regression \| ([−-]?)\$([\d,]+) \|/m, "§4.4", "| Logistic regression | $<n> |");
  const vixRow = find(s44, /^\| VIX rule \| ([−-]?)\$([\d,]+) \|/m, "§4.4", "| VIX rule | $<n> |");

  const gainUsdPerDay = amount("+", gain[1]);
  const ciLower = amount(ci[2], ci[3]);
  const ciUpper = amount(ci[4], ci[5]);
  const scenario = wording[1] as Scenario;
  const sessions = amount("+", covered[1]);
  const start = isoDate(covered[2], "§4.4");
  const end = isoDate(covered[3], "§4.4");
  const tableGap = amount(logisticRow[1], logisticRow[2]) - amount(vixRow[1], vixRow[2]);

  check(Math.abs(tableGap - gainUsdPerDay) <= 1, `README.md: §1 says logistic gained $${gainUsdPerDay} a day over the VIX rule, but §4.4's table gives $${tableGap}`);
  check(sessions === test.rows, `README.md §4.4: ${sessions} test sessions, but manifest.json splits.test has ${String(test.rows)}`);
  check(start === test.start && end === test.end, `README.md §4.4: the test ran ${start} to ${end}, but manifest.json splits.test runs ${String(test.start)} to ${String(test.end)}`);
  check(years[1] === start.slice(0, 4) && years[2] === end.slice(0, 4), `README.md §1: the ${years[1]}–${years[2]} holdout does not match the test window ${start} to ${end}`);
  check(ciLower < gainUsdPerDay && gainUsdPerDay < ciUpper, "README.md §1: the confidence interval does not contain the gain");
  check((SCENARIOS as readonly string[]).includes(scenario) && scenario === run.selection_scenario, `README.md §1: the ${scenario} cost case is not model_run.json's selection case (${String(run.selection_scenario)})`);
  check(run.best_model === "logistic", `model_run.json: best_model is ${String(run.best_model)}, but §1 reports logistic regression`);

  return {
    schema: LAUNCH_SCHEMA,
    source: { file: "README.md", sha256: readme.sha256, sections: ["1", "2", "4.4"] },
    snapshot: { dataEnd: text(snapshot.data_end, "manifest.json snapshot.data_end") },
    validation: { start: text(validation.start, "manifest.json splits.validation.start"), end: text(validation.end, "manifest.json splits.validation.end") },
    problem: parts[0] as string,
    useCase: `${parts[1]} ${parts[2]}`,
    holdout: {
      model: "logistic", benchmark: "vix_rule", scenario,
      gainUsdPerDay, ciLower, ciUpper, confidence: Number(ci[1]) / 100,
      sessions, start, end,
    },
  };
}
