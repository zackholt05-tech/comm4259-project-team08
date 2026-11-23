# Assumptions and measured findings

Snapshot acquired October 16, 2026. These are measured outputs of the initial
approved baseline, not forecasted results. Raw manifests and generated reports
contain exact file hashes and source records; they are included in the local
report appendix rather than committed data.

## Coverage and rows

| Item | Measured value |
|---|---|
| SPX calendar | 9,266 sessions, 1990-01-02 through 2026-10-16 |
| Difference from proposal's approximate 9,200 | +66 raw sessions |
| Missing SPX close / volume | 0 / 0 |
| Initial rolling warm-up excluded | 199 sessions |
| Boundary purge origins excluded | 40 sessions |
| Terminal incomplete forward labels excluded | 20 sessions |
| Modeling view | 9,007 rows × 18 columns including Date |
| Modeling date range | 1990-10-15 through 2026-09-18 |
| Training volatility cutoff | 0.18356061946029054 annualized decimal volatility |
| Cutoff origin fit range | 1990-10-15 through 2014-12-02 |
| Selected KMeans / GMM regimes | 2 / 6 |

The proposal's approximate 9,000 usable rows omitted the additional 40 purged
origin sessions. Effective model-training dates start after warm-up; the nominal
split dates have not changed. No pre-1990 warm-up observations were added.

Explicit daily Yahoo preflight found DX-Y.NYB beginning 1971-01-04 and confirmed
1990-01-02. Yahoo's range=max response returned coarse bars despite a daily
request, so production uses explicit dates and a calendar audit. The cached
requested USD window starts 1990-01-02, with no need to shorten the sample.

## Missingness and filling

| FRED series | Missing after SPX alignment | Values forward-filled | Remaining before lag |
|---|---:|---:|---:|
| DGS10 | 77 | 77 | 0 |
| T10Y2Y | 76 | 76 | 0 |
| BAA10Y | 80 | 80 | 0 |
| DFF | 1 | 1 | 0 |
| DCOILWTICO | 723 | 719 | 4 |

After configured delays, aligned missing counts are VIX=1, USD=3, DGS10=2,
T10Y2Y=2, BAA10Y=2, DFF=2, oil=6. Most initial delay gaps disappear during
warm-up. USD's two internal delayed gaps are 2016-10-11 and 2016-11-14. Oil's
four internal residual delayed gaps are 1999-04-06 and 1999-09-14 through
1999-09-16. No future values filled them. The final modeling view retains eight
missing Oil_Ret_5d values and four missing USD_Ret_5d values, imputed inside the
training-fitted pipeline. All other modeling predictors are complete.

Source end dates differ: SPX/VIX/USD/T10Y2Y through October 16; DGS10/BAA10Y/DFF
through October 15; WTI through October 14. Raw source calendars differ in size,
as expected. The manifest records each returned range and its own missingness.

## Split class balances

| Split | Eligible origins | Positive | Positive share |
|---|---:|---:|---:|
| Train | 6,082 | 1,521 | 25.0082% |
| Validation | 1,238 | 225 | 18.1745% |
| Test | 1,687 | 472 | 27.9787% |

Test class balance is the requested data diagnostic. Test predictions, performance,
costs, and model rankings have not been evaluated.

## Initial validation findings

| Policy | Recall | Precision | F1 | ROC AUC | Average precision | Assumed mean cost |
|---|---:|---:|---:|---:|---:|---:|
| Logistic at training cost threshold | 1.0000 | 0.1817 | 0.3076 | 0.7326 | 0.4802 | 1.0000 |
| Training-calibrated VIX rule | 0.6889 | 0.3468 | 0.4613 | 0.7003 | 0.2954 | 0.9265 |
| Always normal | 0.0000 | 0.0000* | 0.0000 | 0.5000 | 0.1817 | 1.8174 |
| Always defensive | 1.0000 | 0.1817 | 0.3076 | 0.5000 | 0.1817 | 1.0000 |

*No predicted positives; the documented zero_division=0 convention is used.

The training OOF cost-selected logistic threshold is 0.003779110438714189. It
produces defensive actions on every validation session, with confusion matrix
[[0, 1013], [0, 225]]. Its trapezoidal PR AUC is 0.47859581064205886 and AP is
0.48015032984426226. The VIX-level cutoff is 15.479999542236328 and its confusion
matrix is [[721, 292], [70, 155]]. Both thresholds were selected on 4,965 training
OOF origins using fold-local labels. Neither was selected on validation/test.

The baseline therefore has not demonstrated a selective quoting benefit over
always-defensive quoting, and its assumed validation cost exceeds the VIX rule.
Calibration, temporal drift, alternative classifiers and cost sensitivity are
follow-up work. Do not change costs or targets merely to improve this result.

## Explicit assumptions and unresolved items

- The 4 p.m. cutoff delays VIX/USD one SPX session and FRED two sessions. FRED
  lags are conservative classroom assumptions; current-vintage CSVs do not prove
  historical release availability or eliminate vintage/revision bias.
- Oil_Ret_5d uses bounded symmetric change to preserve negative WTI prices.
  It is not a conventional log return. A zero denominator remains missing.
- Costs TP=1, FP=1, FN=10, TN=0 are hypothetical normalized daily decision units.
  No actual spread revenue, avoided loss, or market-maker P&L has been measured.
- Prof. Li approved the external data (Yahoo Finance, FRED) in her proposal feedback.
- The rubric says COMM 4522; the instructions and repository use COMM 4259.
- The assigned presentation date is unconfirmed; milestones plan to December 2.
- GitHub rejected main protection with HTTP 403, requiring GitHub Pro or public
  visibility. The repository remains private; no upgrade was made. The one-review
  PR workflow is documented and must be followed manually under the current plan.
- Hosted CI did not start: GitHub reported recent account payment failures or a
  spending limit requiring attention. GitHub Actions CI was later removed (PR #1);
  Ruff and the offline tests run locally with `make check`.

## Milestone 2 deviations and decisions (2026-11-23)

- **Cost matrix.** Per Prof. Li's feedback, thresholds and model selection now use a
  daily P&L (`config.yaml → pnl.scenarios`, low/medium/high): spread revenue
  (volume x spread) minus inventory x adverse move, with defensive quoting keeping
  a share of the flow at a wider spread and cutting inventory. The inputs are
  **team placeholders** chosen before any model result; the team sets final values.
  The FN=10 normalized matrix remains only for the legacy `baseline` command.
- **Models.** Logistic regression, decision tree and random forest, plus an MLP
  gated on beating them on validation. Each is tuned on the `models.tuning` grid
  by fold-mean OOF average precision (purged expanding TimeSeriesSplit, gap 20,
  inside 1990-2014). LSTM is dropped for Milestone 2 (Prof. Li: optional).
- **MLP gate.** On the first run the MLP passed the gate (about $10/day over the
  random forest, medium scenario) only because its thresholds were near zero, so it
  was defensive on almost every day; it also had the lowest validation AP. The team
  judged the gate not met (`models.mlp_gate_override: not_met`). This lowered the
  headline result; the mechanical outcome is still reported.
- **Thresholds collapse in the medium/high scenarios.** Thresholds chosen on pooled
  training OOF predictions sit near zero for logistic and random forest (defensive
  on almost every validation day). The cause is the one diagnosed for the baseline:
  early folds are trained on short calm windows with fold-local cutoffs
  (0.125-0.192) and one held-out fold has 89% events, so pooled probabilities are
  poorly calibrated over time. The VIX rule, on an absolute scale, does not collapse.
  Not changed after seeing validation; listed as next work.
- **Validation use.** Validation (2015-2019) chooses the best model and reports
  results. The 2020-present test period is still unscored; only its size and
  high-volatility share (28.0%) are reported.
- **Notebooks.** The six phase notebooks were replaced by one
  `notebooks/Project_Analysis.ipynb` (course requirement), committed with outputs.
- **Committed outputs.** `data/prepared/modeling.{parquet,csv}` and
  `dashboard/results/` are committed so the dashboard runs with only
  `pip install -r requirements.txt` and `streamlit run app.py`.

## Final P&L values: stress spread multiplier (2026-11-23, Antranig)

- **What changed.** Only `defensive_spread_multiplier` in `config.yaml → pnl.scenarios`: low **1.4**,
  medium **1.6**, high **2.3** (was 1.5 in all three). Every other P&L input is unchanged.
- **Source.** Training period only (1990-10-15 to 2014-12-02, 6,082 labeled days). The Baa credit spread
  (FRED `BAA10Y`, the `Credit_Spread` column) on high-volatility days at the 50th/75th/90th percentile,
  divided by its median on calm days (2.06%): 1.398 / 1.602 / 2.301. Reproduced by
  `team8_volatility.pnl.credit_spread_multipliers`. It is evidence for the config only, not a model input.
- **Not used.** The VIX "rule of 16" (VIX/16 ≈ implied daily move) was considered and dropped: plugging
  a ~1% implied daily move into the inventory-loss term makes normal quoting lose money on calm days, so
  every policy would be always-defensive. ICE BofA high-yield OAS was dropped because FRED keeps only about
  three years of it (since April 2026) and it is ICE-licensed; Baa covers 1990–present and is approved.
- **Resulting daily P&L cells (USD).**

| Scenario | TN | FP | FN | TP | Break-even p* |
|---|---:|---:|---:|---:|---:|
| low | 1,500 | 900 | -2,500 | -1,100 | 0.300 |
| medium | 1,500 | 1,100 | -7,500 | -3,400 | 0.089 |
| high | 1,500 | 1,800 | -17,500 | -7,700 | 0 |

- **High case.** Defensive quoting earns more than normal quoting even on calm days (FP > TN), so the
  high scenario is always-defensive by construction, for every model.
- **Limits.** The Baa spread is a credit-stress proxy, not a measured equity quote spread. The values were
  set from training-period market data before the pipeline was rerun, not chosen from model results; the
  validation results under the old placeholders were already known. `dashboard/results/`, the notebook and
  the README evidence numbers still show the old values until Zack reruns `make all` and `make notebooks`.

### Business justification (Antranig's own words, spelling and grammar edited with AI)

**Why widen spreads more as stress gets worse?** Lots of reasons: avoiding tail-risk events in
high-stress environments that could wipe out P&L. Liquidity gets crunched during high-stress environments
and it converts to a risk-off environment where preservation becomes crucial. In high-stress environments
there can also be trading whales that target market makers who could be in trouble. More uncertainty and
less liquidity require wider spreads to compensate as soon as possible.

**Why is the credit spread a fair stand-in for how much wider quotes get?** Because the credit markets
drive everything and are historically ahead of the equity markets. Credit spreads have historically always
indicated whether to be risk-on or risk-off, as credit is the base of the capital structure and rates drive
everything. When spreads are wider, risk assets automatically become dangerous, and you have no choice but
to widen spreads if you want to stay alive in the market and avoid getting squeezed and stuck with poor
inventory.

**Experience behind it.** Over my summer at Goldman I witnessed numerous high-stress events, such as
economic reports like NFP that prompted higher interest rates being priced in, which sometimes led to wider
spreads and sell-offs in HY bonds, which directly translated to spiking volatility and hence wider spreads.
We saw this just last week as credit fears, such as AI CDX skyrocketing, indicated spiking spreads, which
sent the VIX from the sub-20s to around 30+ in just a week. I asked Goldman traders about the most volatile
periods, such as COVID, and it was the same thing: it all started at the credit spreads. This is mainly
watched by institutions rather than retail, so it takes time to spread over to the most liquid parts of the
market (equities).

**Why the high case is always defensive.** In any high-case scenario, it is not the time to take major risk
as a market maker. It's a different story if you're on the buy side, but as a market maker you're obligated
to buy, sell and transact. You are not supposed to hold directional views on positions and hold them on your
books for a long time, which would lead to high carry costs dragging down your P&L. Since you have to flip
quickly, you have to widen your spreads tremendously to adjust for all these risk factors and ensure you
stay alive. As Paul Tudor Jones once quoted from his grandfather, "you're only worth what you can write a
check for tomorrow." The biggest banks during high-stress periods like the Great Financial Crisis didn't
survive because they took major risk during these crazy periods; they survived because they focused on
preservation.
