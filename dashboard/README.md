# Team 8 dashboard: KARG Alpha

**[Open KARG Alpha on Vercel](https://karg-alpha.vercel.app/)**

KARG Alpha is the final dashboard for the S&P 500 ETF market maker deciding at 4 p.m. ET whether to quote normally or widen spreads and carry less inventory. It uses a historical snapshot through **October 16, 2026**, not a live feed. The VIX rule governs the quoting posture in the workflow shown, and logistic regression runs alongside it as a shadow signal. The app does not place trades or change quotes.

## Run KARG Alpha locally

Use **Node.js 24.x** and npm. Start from the root of a full repository checkout containing `desk/`. Do not copy `desk/` by itself: the build needs the checked-in exports in `dashboard/results/`, the referenced raw-data manifest, and the root `README.md`.

```sh
cd desk
node --version  # must be v24.x
npm ci
npm run dev
```

Open [http://localhost:5173](http://localhost:5173) or the URL Vite prints if that port is occupied. Select **Continue to dashboard** to enter Desk. Press `Ctrl+C` in the terminal to stop the server. No Python environment, `.env` file, API key, or model training is needed.

To preview the production build locally, stop the development server and run these commands from `desk/`:

```sh
npm run build
npm run preview
```

Open [http://localhost:4173](http://localhost:4173). The build stages and validates the snapshot, type-checks the frontend, builds the site, and scans `dist/`. For the full checks, run `npm run check`; its browser tests require Google Chrome. See the [frontend README](../desk/README.md) for test and Vercel build settings.

## What to open

| View | What it shows |
| --- | --- |
| [Launch](https://karg-alpha.vercel.app/) | The business problem, 20-trading-session warning horizon, and the result from the one-time holdout test. |
| [Desk](https://karg-alpha.vercel.app/#/desk) | The VIX recommendation, the logistic shadow posture, whether they agree, and each signal’s score and cutoff. Step through the latest unlabeled signal sessions. |
| [Replay](https://karg-alpha.vercel.app/#/replay) | Filter 2015–2019 validation sessions by agreement or outcome. See what each policy would have recommended and what happened afterward, separately. |
| [Models](https://karg-alpha.vercel.app/#/models) | Compare all seven evaluated policies. Explore classifier cutoffs, confusion counts, ROC and precision–recall curves, and cumulative modeled P&L on validation. |
| [P&L](https://karg-alpha.vercel.app/#/pnl) | Compare the modeled daily P&L gap, change the benchmark and bootstrap block length, and inspect the payoff matrix and sensitivity to cost assumptions. |
| [Methods](https://karg-alpha.vercel.app/#/methods) | Inspect the data splits, preparation, logistic model drivers, and limitations. Links to the private repository require GitHub access. |

For a short walkthrough, start on **Desk**, then compare the Replay examples for [October 9, 2019](https://karg-alpha.vercel.app/#/replay?date=2019-10-09) and [November 26, 2018](https://karg-alpha.vercel.app/#/replay?date=2018-11-26). In both cases VIX was Defensive and logistic was Normal. Calm followed the first; high volatility followed the second. Use **Display** to change the theme, spacing, or background motion.

## Where the numbers come from

- **Validation:** `desk/` stages a snapshot from [`dashboard/results/`](results/), verifies export and raw-manifest checksums, and checks that the performance data are validation-only. The Models and P&L controls are exploratory. Changing a cutoff in the dashboard does not change the fitted model or the policy used in the completed holdout.
- **Historical signal sessions:** Desk shows the most recent scores through the data cutoff. These sessions do not have complete 20-session outcomes in the snapshot and are not used to report performance. The displayed data cutoff is distinct from the export timestamp.
- **Holdout:** The launch page alone reports the one-time test result from the [project memo](../README.md#44-check-the-selected-policy-on-the-holdout). Under the medium cost assumptions, logistic added **$9,574/day in modeled P&L** over VIX, with a 95% interval of **+$3,129 to +$16,597/day**. It produced fewer false alarms but more missed warnings. These are modeled results, not observed desk profits. No session-level holdout outcomes or predictions are shipped, and running the app does not rerun the analysis or score the holdout.

See the [dashboard data contract](../docs/dashboard_data_contract.md) for export schemas and the [P&L assumptions](../docs/assumptions_and_deviations.md) for the costs behind the comparisons.

## Original Streamlit dashboard (Milestone 2 reference)

The course reference app is still available in this folder. It retains the **Data**, **Preparation**, **Model and value**, **Market regimes**, and **Latest signal** tabs. Use it to revisit the milestone walkthrough or reproduce the original verification displays. It is not the Vercel app.

From the repository root, using Python 3.12 or 3.13:

```sh
cd dashboard
python -m venv .venv
source .venv/bin/activate  # macOS/Linux
python -m pip install -r requirements.txt
python -m streamlit run app.py
```

On Windows PowerShell, use `.\.venv\Scripts\Activate.ps1` instead of `source`. Open [http://localhost:8501](http://localhost:8501). Streamlit reads the committed exports and prepared CSV; no pipeline run is needed to open it. `make dashboard` also starts Streamlit, not KARG Alpha.
