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
- **Final presentation:** the written course instructions list the video as due Saturday, December 5,
  2026 at 11:59 p.m. The finished [slides (PDF)](../slides/KARG%20Alpha%20-%20COMM%204259%20Final%20Presentation.pdf)
  and [video link](../video/video_link.md) are in the repository.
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
- **Validation use at this checkpoint.** Validation (2015-2019) was used to choose the model and report
  results. At this point, the team reported only the test sample size and high-volatility share (28.0%).
  The December 4 entry below records the final evaluation.
- **Notebooks.** The six phase notebooks were replaced by one
  `notebooks/Project_Analysis.ipynb` (course requirement), committed with outputs.
- **Committed outputs.** `data/prepared/modeling.{parquet,csv}` and
  `dashboard/results/` are committed so the original Milestone 2 Streamlit app runs with only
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
  validation results under the old placeholders were already known.
- **Superseded.** Later the same day the other P&L inputs were replaced too (see "Sourced P&L inputs"
  below), so the cells table and the high-case note above describe the earlier placeholder inputs. The
  spread multipliers are unchanged. `dashboard/results/`, the notebook and the README evidence were rerun
  with the final inputs.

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

## Sourced P&L inputs (2026-11-23, Zack)

- **What changed.** Every remaining AI placeholder in `config.yaml → pnl.scenarios` is replaced with
  a value from a published study or the training data. The one input with no published value (flow kept
  on calm days) is stated as the team's assumption. Antranig's spread multipliers (1.4 / 1.6 / 2.3) are
  unchanged. The AI searched the literature and proposed the options; Zack chose them (see `AI_USE_LOG.md`).
- **Formula change.** The share of flow kept when quoting defensively now depends on the true market
  state: `defensive_flow_retained_calm` (FP cell) and `defensive_flow_retained_turbulent` (TP cell),
  computed by `pnl.spread_revenue`. Reason: the only published retention figures come from stress
  periods, when every dealer widens together. Applied to calm days as well, they make defensive quoting
  earn more than normal quoting (r × m = 1.05 / 1.20 / 1.72), so every scenario would be always-defensive.
  Prof. Li's structure (revenue = volume × spread, loss = inventory × adverse move) is kept.
- **What decides the threshold.** With the calm loss tied to spread revenue (below),
  p* = [(1 − r_calm·m) − π(1 − f)] / [(1 − r_calm·m) + (r_turb·m − 1) + π(1 − f)(k − 1)], where π is
  the adverse-selection share of the spread and k the turbulent/calm adverse-move ratio. Volume,
  spread and inventory set the dollar scale only.

| Input | Value | Source (verbatim figure) | Type |
|---|---|---|---|
| `daily_volume_usd` | 503,000,000 | 1% of SPY volume. State Street Global Advisors, "SPY liquidity: flexibility to navigate any market" (Aug 2026): SPY "averaged $50.3B in daily notional trading volume during the first half of 2026". 1% is the team's mid-size desk share, inside the per-firm range implied by the SEC Order Competition Rule proposal, Rel. 34-96495 (2023; six wholesalers "23.9%" of share volume) and Brogaard, Hendershott & Riordan (2014, *RFS*; 26 HFT firms about 42% of large-stock volume) | Scale only |
| `half_spread_bps` | 3.63 | Hendershott, Jones & Menkveld (2011, *JF* 66(1)), "Does Algorithmic Trading Improve Liquidity?", Table I, largest-cap quintile (NYSE, Dec 2002–Jul 2003): effective half-spread 3.63 bps (quoted 5.19) | Scale only |
| `inventory_usd` | 25,150,000 | 5% of daily volume. Kirilenko, Kyle, Samadi & Tuzun (2017, *JF* 72(3)), CFTC version May 2014, p. 9: a market maker's end-of-day position "cannot exceed 5% of its total trading volume for that day". Brogaard, Hendershott & Riordan (2014), ECB WP 1602: "end-of-day inventories are roughly five to seven percent of trading volume" | Scale only |
| `calm_adverse_move_pct` | 0.484 | Set so inventory × calm move = the adverse-selection share of spread revenue, π = 2.42 / 3.63 = 0.667 (Hendershott, Jones & Menkveld 2011, Table I: realized half-spread 1.21 bps, adverse-selection component 2.42 bps, 5-minute horizon). Check: below the 0.70% median calm-day daily volatility in training | Sourced, derived |
| `turbulent_adverse_move_pct` | 1.026 / 1.321 / 1.742 | Calm move × k. k = training next-20-day volatility on event days at p50 / p75 / p90 ÷ calm-day median = 2.123 / 2.732 / 3.599 → 2.12 / 2.73 / 3.60 (`pnl.adverse_move_ratios`, 1990-10-15 to 2014-12-02, 6,082 labeled days), same method as the spread multiplier | Training data |
| `defensive_spread_multiplier` | 1.4 / 1.6 / 2.3 | Unchanged (Antranig, section above) | Training data |
| `defensive_flow_retained_turbulent` | 0.75 | Raman, Robe & Yadav (2012), "Electronic Market Makers, Trader Anonymity and Market Fragility", CFTC working paper, Table 9: electronic market makers' share of liquidity-provision volume 35.23% pre-Lehman → 26.54% (Oct 14–Nov 30, 2008); 26.54 / 35.23 = 0.75. Kirilenko et al. (Flash Crash day) give 0.84–0.86 | Sourced, indirect |
| `defensive_flow_retained_calm` | 0.0 | **Team assumption; no published value found.** On a calm day the defensive desk alone quotes 1.4–2.3× wider than competitors; under price priority a quote behind the best price trades only after better-priced depth is used. Large-cap trades already fill inside the quote on average (effective 3.63 vs quoted 5.19 bps, Hendershott et al. Table I). 0 is a bound | Team assumption |
| `defensive_inventory_fraction` | 0.71 | Indirect. Kirilenko et al., p. 13: market makers' inventory half-life fell "from about 175 seconds during May 3-5 to about 90 seconds on May 6"; with unchanged shocks, inventory scale falls by √(90/175) ≈ 0.71. Adjusted for that day's 1.8× volume the estimate is closer to 1 | Sourced, indirect |

- **Resulting daily P&L cells (USD).** Generated from `config.yaml` with `pnl.scenario_table`.

| Scenario | TN | FP | FN | TP | Break-even p* |
|---|---:|---:|---:|---:|---:|
| low | 60,863 | -86,425 | -75,450 | 8,511 | 0.637 |
| medium | 60,863 | -86,425 | -149,642 | -16,778 | 0.526 |
| high | 60,863 | -86,425 | -255,524 | 3,906 | 0.362 |

- **Limits.** Hendershott et al. measure NYSE large caps in 2003, not SPY; spreads have narrowed since
  (Conrad & Wahal 2020, *JFE*, report about 2 bps by 2015), which changes the dollar scale but not p*.
  No study found measures price impact in high- vs low-volatility markets directly, so k assumes the
  adverse loss scales with realized volatility. Raman, Robe & Yadav study WTI crude oil futures and
  Kirilenko et al. E-mini futures, not S&P 500 stocks. The calm-day flow (0) and the inventory fraction
  (0.71) are the weakest inputs. All values were set from the sources and training data before the
  rerun; validation results under the earlier placeholder values were already known.
- **The calm-day flow decides the threshold.** Zack compared three values before any validation run:
  0 (p* 0.637 / 0.526 / 0.362), 0.75 ÷ m (p* 0.11 / 0.07 / 0.04) and 1 ÷ m (p* 0 in every scenario).
  He chose 0 on price-priority grounds, from the cost cells and p* only, not from model results.
- **Why a false alarm now costs more than a missed storm (low and medium).** With calm-day flow 0 and
  inventory kept 0.71, a defensive calm day earns no spread revenue yet still carries 71% of the
  inventory loss. Medium case: a false alarm costs $147,288 a day and a missed storm $132,865.

## Uncertainty intervals for the validation comparisons (2026-12-02)

**Analysis owner:** Zackary Holt (modeling). The original validation bootstrap and its extension are
recorded in commits `e0864cc` and `369b452`.

- **Why.** Prof. Li's Milestone 2 feedback (2026-11-30) asked for confidence intervals around the
  $917/day logistic-minus-VIX validation gap and the other main quantitative claims.
- **Method.** Paired circular block bootstrap with a percentile interval (`pnl_uncertainty.py`,
  `auc_uncertainty.py`). The daily P&L differences (or both rankers' scores) on the 1,238 validation
  sessions, 2015-01-02 to 2019-12-02, are resampled in runs of consecutive sessions, read as a loop, and
  both policies are always scored on the same resampled dates. Block lengths 20 (primary, the label
  horizon), 40 and 60 sessions; 10,000 resamples per block length; seed 42 (`project.seed`); 95% interval
  from the 2.5th and 97.5th percentiles (linear interpolation). At a given block length every comparison
  uses the same seed, so all comparisons resample the same sessions.
- **Comparisons exported.** `pnl_bootstrap.csv`: the selected model (logistic regression) minus the VIX
  rule, always-normal quoting and the random forest, in the low, medium and high scenarios, at each block
  length (27 rows). `auc_bootstrap.csv`: its ROC AUC minus the random forest's and the VIX level's (6 rows;
  tied scores count half). `pnl_bootstrap_distribution.csv`: the 10,000 resampled means behind the
  medium-scenario, VIX-rule, 20-session row. All 27 P&L intervals and all 6 AUC intervals include zero.
- **What the intervals account for.** Which sessions happened to fall in the validation period, with
  dependence between neighbouring sessions up to roughly the block length.
- **What they do not account for.** Choosing logistic regression as the best of three models on these same
  validation sessions (so the gaps lean optimistic); re-tuning or refitting the models or re-choosing the
  thresholds; uncertainty in the P&L inputs (the robustness grid in `pnl_sensitivity.csv` is the separate
  check for the two weakest inputs); FRED vintage and revision effects; and conditions unlike 2015-2019.
  A block that wraps joins the last validation session to the first; the circular variant was chosen so
  every session is equally likely to be drawn.
- **Not changed.** Models, thresholds, target, splits and P&L inputs. The validation point estimates are the
  same numbers as in `model_comparison.csv`.

## Logistic coefficients and the tuned test-scoring path (2026-12-02, Zack)

- **Coefficient export.** `dashboard/results/logistic_coefficients.csv` lists the intercept and coefficients
  of the tuned logistic pipeline in `artifacts/models/logistic.joblib` (fitted on 1990-2014, C from
  training-only tuning), in the order the classifier sees them. Numeric rows are per one training standard
  deviation (population SD of the median-imputed training values); the regime rows are the pipeline's own
  KMeans regimes (k = 2), not the six GMM persona regimes, and only differences between them are
  identified. The export rebuilds the pipeline's decision scores from the table and stops if they differ.
  Units and limits: `docs/dashboard_data_contract.md`.
- **Test-scoring path for the tuned run.** `freeze-tuned` and `score-tuned-test` (`final_test.py`) freeze
  and score the selected model and the VIX rule at their training-OOF thresholds for every P&L scenario, plus
  always-normal and always-defensive, and add the same paired block-bootstrap interval for the
  model-minus-VIX gap on the test dates. Only the selected model is frozen; the random forest and the other
  candidates cannot be scored on the test period through this path. The legacy `freeze`/`score-test` path
  (FN=10 costs) is unchanged, and both paths share one ledger, so the test period can be scored once in
  total. Procedure: `docs/reproduce.md`. As of this entry the test period has not been scored.
- **Run record.** `models_run.json` now also records `dependencies_sha256` (the `requirements.txt` lock), which
  the freeze checks. No model, threshold, target, split or P&L input changed.

## Completed holdout evaluation (2026-12-04)

- **Scope.** From commit `87f076f`, the team scored the frozen logistic model, VIX rule, always-normal
  and always-defensive policies once. The October 16 snapshot, training-chosen thresholds, and P&L
  inputs were unchanged. There was no retuning, and no alternative models were scored on test.
- **Uncertainty.** The test comparison uses matched holdout days and the same paired circular block
  bootstrap settings as validation. Medium and low scenario intervals for the logistic-minus-VIX
  P&L gap exclude zero at all three block lengths; the high scenario intervals do not. These intervals
  do not cover uncertainty in desk costs or in the model-selection process.
- **Run record.** The shared ledger is complete. The [final test protocol](reproduce.md#final-test-protocol)
  identifies the local artifacts; the dashboard contract still excludes test performance.
