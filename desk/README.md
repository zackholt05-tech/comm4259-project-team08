# KARG Alpha

**[Open KARG Alpha on Vercel](https://karg-alpha.vercel.app/)**

A static TypeScript frontend for the 4 p.m. ET quote and inventory posture on the
S&P 500 ETF. It reads the validated exports in `../dashboard/results/` and shows one
historical snapshot: the VIX rule that governs quotes, the logistic shadow signal
(no simulated or real trades), every model the team tested, and the validation
evidence behind them. The Streamlit app in `../dashboard/` is unchanged and still
runs on its own.

## Areas and URLs

Everything is hash-routed, so each view, case, session, model, tab and filter is a
shareable URL. `case=` (`low`, `medium`, `high`) works on every area except Methods;
`medium` is the default and is left out of URLs.

| Area | URL | What an analyst does there | Other URL parameters |
| --- | --- | --- | --- |
| Launch | `/`, `#`, `#/` | Reads the business problem, the use case and the one-time holdout result, then continues | none |
| Desk | `#/desk` (old `#/brief` still works) | Picks any of the signal sessions since the last complete label and reads both postures, each against its own cutoff, and whether they agree | `date` |
| Replay | `#/replay` | Filters 2015–2019 by what the VIX rule and a chosen model said, steps between disagreements, jumps to a date | `date`, `years`, `vs`, `cell`, `filter` |
| Models | `#/models` (old `#/model` still works) | Sorts all seven policies on any metric; moves a model's cutoff in the validation-only lab; reads ROC and precision–recall curves and cumulative P&L | `model`, `tab` |
| P&L | `#/pnl` | Switches the benchmark and block length of the paired gap; reads the cost-sensitivity grid and the payoff matrix | `benchmark`, `block` |
| Methods | `#/methods` | Reads the split timeline, sorts the logistic model's drivers, opens the reference tables; the limits stay visible | none |

Deep links open their area directly; only `/`, `#` and `#/` show the launch page, and
the KARG Alpha nameplate returns to it.

**Launch page.** Always Night, with the dither ground moving (a still frame under
reduced motion or without WebGL); the saved theme is untouched and returns on
Continue. It is the only place a holdout figure appears. It reads
`data/launch.json`, which the other routes do not request. Historical performance
in the dashboard uses 2015–2019 validation data. Desk also shows the latest unlabeled
signal sessions through the snapshot cutoff, without reporting outcomes for them.

**Display menu.** Theme (System, Night, Day), Background (Moving, Still, Off) and
Density (Compact, Comfortable, Spacious). Choices are kept in `localStorage`
(`closing-desk-theme`, `closing-desk-ground`, `closing-desk-density`) and applied
before first paint. Compact is the default; on screens 700 px wide or less, Spacious
holds at Comfortable.

**Keyboard.** `1`–`5` open Desk, Replay, Models, P&L and Methods; `[` and `]` step to
the previous or next session (the signal sessions on Desk, the sessions shown on
Replay); `?` opens the list of shortcuts. On a focused chart, ← → step one session,
Home and End go to the ends, Page Up and Page Down move about 20 sessions. In a table
with selectable rows, ↑ ↓ move and Enter selects. Shortcuts are off while typing in a
field, with a modifier key held, or while a menu or sheet is open.

## Run it

Needs Node 24.x (`package.json` `engines`) and npm; tested with Node 24.18 and npm 11.19. Start from the repository root, not a standalone copy of `desk/`. No Python environment, Vercel account, or environment variables are needed to run locally. Google Chrome is needed only for the browser tests.

```sh
cd desk
npm ci
npm run dev        # stages the snapshot, then serves http://localhost:5173
```

Open [http://localhost:5173](http://localhost:5173) or the URL printed by Vite. Select **Continue to dashboard**. Stop the server with `Ctrl+C`.

Production build and local preview:

```sh
npm run build      # stage → typecheck → vite build → scan of dist/
npm run preview    # serves dist/ at http://localhost:4173
```

## Checks

| Command | What it does |
| --- | --- |
| `npm run lint` | ESLint (recommended, typescript-eslint, React hooks and compiler rules) |
| `npm run typecheck` | `tsc -b` over the app, scripts, tests and browser specs |
| `npm test` | Vitest: adapter, metrics (AUC, AP, curves, cutoff sweeps), cost sensitivity, launch report, density, table sorting and formatting, against `../dashboard/results/` (local files only) |
| `npm run build` | Stage, typecheck, build, then `npm run scan` |
| `npm run smoke` | Playwright in Chrome against the built `dist/` (run `npm run build` first) |
| `npm run check` | All of the above in order |

`npm run scan` fails the build if `dist/` carries a data file other than
`data/desk.json` and `data/launch.json`, a holdout figure anywhere outside
`launch.json`'s whitelisted keys (in any formatting: plain, grouped, `$` or signed), a
staged date inside the test period in `desk.json` (other than the split boundaries),
a local path, a private identifier, "today"/"live"/"real-time" wording, or a source
map. ESLint also stops any module from importing either JSON file.

## Where the numbers come from

`npm run stage` (part of `dev` and `build`) reads `../dashboard/results/`, checks
every file against `manifest.json` (SHA-256, nothing missing, nothing unlisted),
refuses an export that is not validation-only, checks schemas, date windows and
cross-file agreement (for example, every policy's daily postures and P&L against
`model_comparison.csv`, and the cost-sensitivity grid against the frozen costs),
checks the committed raw-data manifest in `../data/raw/` against the hash the export
recorded, and writes the whitelisted snapshot to `public/data/desk.json`.

The repository's root `README.md` (the team's memo, which this app never edits) is
one more staged input, read only for the launch page: section 2's first paragraph
(business problem and use case, verbatim) and section 1's bold holdout figures.
These are cross-checked against section 4.4's table, the test split in
`manifest.json` and `model_run.json`, then written to `public/data/launch.json`. If
the memo's wording changes, the build stops with an error naming the section and
the expected phrase; update `src/data/stage-launch.ts` to match.

Both JSON files are git-ignored and must never be edited by hand; the browser
validates them again before showing anything. Any failed check stops the build with
its reason. No number is typed into the app. To change what it shows, change the
Python export and rerun `make export-dashboard` from the repository root, then
rebuild. Nothing in `artifacts/`, no test-period labels or predictions,
`data/prepared/modeling.csv` or logs are read or shipped. The raw-data cutoff (last
market session) and the export timestamp are kept as separate facts throughout.

## Vercel deployment

The final dashboard is hosted at [https://karg-alpha.vercel.app/](https://karg-alpha.vercel.app/).
These settings describe how to build the app on Vercel. They are not needed to run it locally.

| Setting | Value |
| --- | --- |
| Root Directory | `desk` |
| Include files outside the root directory in the Build Step | **On** for remote builds: staging reads `../dashboard/results/`, the referenced manifest under `../data/raw/`, and `../README.md` |
| Framework Preset | Vite (also set in `vercel.json`) |
| Install Command | `npm ci` |
| Build Command | `npm run build` |
| Output Directory | `dist` |
| Node.js version | 24.x (from `package.json` `engines`) |
| Environment variables | None required. Optional `VITE_DOCS_REF`: the branch or tag the Methods document links open (default `main`) |

[`vercel.json`](vercel.json) sets the framework, build commands, output directory,
and response headers. The browser revalidates snapshots under `data/`; hashed
assets can be cached long-term. The headers also include `nosniff`, `no-referrer`,
`DENY` framing and `noindex`. `noindex` does not restrict access. The deployment
serves static files, with no Python runtime, database, API route, secret or live
data call. The GitHub documents linked from Methods still require repository access.

## Layout

```
desk/
  index.html             theme, density and launch mode set before first paint
  scripts/               stage-data.ts (build-time staging), scan-dist.ts (dist/ leak scan)
  src/data/              typed adapter: csv, guard, stage, stage-tables, stage-models, stage-launch,
                         load and launch (browser checks), derive, rules, metrics, lab, replay, pnl, drivers
  src/lib/               formatting, ticks, sorting, steps, motion, hash routing, display preferences,
                         keyboard shortcuts, document links
  src/components/        shell (masthead, status line, dither ground, theme toggle, shortcut help),
                         brand (wordmark), charts, data table, page head, info tips, tabs, ui primitives
  src/views/             launch; desk; replay (+ parts, matrix, examples); models (+ leaderboard, cutoff,
                         curves, time, settings); pnl (+ gap, sensitivity, costs); methods (+ drivers, detail)
  src/styles/            tokens (Night #121211, Day #f5f5f2), base, primitives, shell, views, models,
                         replay, pnl, methods, launch, motion
  tests/                 Vitest unit and adapter tests
  e2e/                   Playwright specs; screenshots go to e2e/screenshots/ (git-ignored)
```

Document links in Methods point at the private GitHub repository on `main` unless
`VITE_DOCS_REF` says otherwise. The README holdout section (section 4.4) is linked by
its anchor, which exists on `main` only after the branch carrying it is merged.
