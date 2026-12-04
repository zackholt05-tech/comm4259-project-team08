# Model explainer: what we built and how to answer questions about it

A study guide so every Team 8 member can explain the model in Q&A. It is a learning aid, not graded
writing: the memo, decision table, findings and personas stay the team's own words. AI (Claude) drafted
this guide from `dashboard/results/` and `config.yaml`. The December 2 exports added validation
confidence intervals and training-fit coefficients. The December 4 holdout summary comes from the
separate [completed test run](reproduce.md#final-test-protocol), not the dashboard exports.

## 1. The question in one paragraph

Our client is a market maker that quotes S&P 500 stocks and ETFs. Each day at the 4 p.m. close it chooses
to quote **normally** or **defensively** (wider spreads, less inventory). We predict whether the **next 20
trading days will be highly volatile**. If the predicted probability is above a threshold, the desk goes
defensive. We judge models by **expected daily P&L in dollars**, not accuracy, and compare them with
today's practice: widen when the VIX is high (the **VIX rule**).

## 2. Data

| Item | Value | Where to see it |
|---|---|---|
| Sources | 8 daily series: S&P 500 close and volume, VIX, U.S. Dollar Index (Yahoo Finance); 10-year Treasury, 10y−2y spread, Baa credit spread, fed funds, WTI oil (FRED) | Tab 1; `data/DATA_DICTIONARY.md` |
| Rows | 9,266 aligned trading days (1990-01-02 to 2026-10-16); 9,007 prepared rows | Tab 1 |
| Predictors | 15 (list below) | Tab 1 |
| Target | `High_Vol_Event` = 1 when the next 20 sessions' realized volatility (annualized) is above the training 75th percentile, **18.4%** | Tab 1 |

**The 15 predictors.** S&P 500 returns over 1, 5 and 20 days; 20-day realized volatility; distance from
the 50- and 200-day moving averages; volume change; VIX level and 5-day VIX change; 10-year yield; yield
curve (10y−2y); Baa credit spread; fed funds; 5-day oil change; 5-day dollar change.

**Timing (no peeking).** At 4 p.m. we use today's S&P 500 close, the **previous** session's VIX and
dollar, and FRED series **two sessions** old. The FRED delays are a classroom assumption: today's FRED
files can contain later revisions, so they are not guaranteed to be what a trader saw at the time.

**Cleaning.** FRED gaps are forward-filled for at most five sessions, never back-filled. The first 199
sessions are dropped (the 200-day average needs history). Oil went negative on 2020-04-20, so we use a
symmetric percentage change instead of a log return.

## 3. Splits: why we saved the test set for last

| Split | Dates | Rows | High-vol share |
|---|---|---|---|
| Train | 1990-10-15 to 2014-12-02 | 6,082 | 25.0% |
| Validation | 2015-01-02 to 2019-12-02 | 1,238 | 18.2% |
| Test (scored once) | 2020-01-02 to 2026-09-18 | 1,687 | 28.0% |

- Splits are **chronological**: we never train on the future.
- The last 20 sessions of train and validation are removed (**purge**, 40 rows), because their 20-day
  label windows would reach into the next period.
- The test period was **scored once on December 4**, after model selection, with no retuning. The
  [run record](reproduce.md#final-test-protocol) documents the separate scoring step.

## 4. The models

Four classifiers, each in the same pipeline, **fit on training data only**:

> training-median fill → scaling → KMeans market regime (k = 2, chosen by silhouette) → one-hot regime →
> classifier

| Model | Settings chosen by tuning | Grid tried |
|---|---|---|
| Logistic regression | C = 0.1 | C ∈ {0.1, 1, 10} |
| Decision tree | depth 3, min leaf 20 | depth {3, 5, 8} × leaf {10, 20} |
| Random forest (300 trees) | depth 5, min leaf 5 | depth {5, 8} × leaf {5, 10} |
| MLP (32, 16 neurons) | alpha = 0.0001 | alpha {0.0001, 0.01} |

- **Tuning** uses an expanding `TimeSeriesSplit` (5 folds, gap 20 sessions) inside 1990–2014. Every fold
  refits the preprocessing, the regime clustering and its own label cutoff. The metric is fold-mean
  average precision on the out-of-fold predictions.
- **Thresholds** are chosen on those **training** out-of-fold predictions: for each P&L scenario, the
  probability cutoff with the highest expected daily P&L. Validation is never used to pick them.
- **Selection rule (set before results):** highest **validation** expected daily P&L in the **medium**
  scenario among logistic, tree and forest; ties broken by average precision. The MLP is added only if it
  beats them (the "MLP gate").

## 5. The P&L cost model

Prof. Li asked for a daily P&L: **spread revenue = volume × spread**, **loss = inventory × adverse move**.

| Outcome | Calm market | Stormy market |
|---|---|---|
| Quote normally | TN: V·s − I·calm | FN: V·s − I·storm |
| Quote defensively | FP: r_calm·V·m·s − f·I·calm | TP: r_storm·V·m·s − f·I·storm |

| Input | Value | Source |
|---|---|---|
| Daily volume V | $503M | 1% of SPY's $50.3B/day (State Street) |
| Half-spread s | 3.63 bps | Hendershott, Jones & Menkveld (2011, *Journal of Finance*) |
| Inventory I | $25.15M (5% of volume) | Kirilenko et al. (2017); Brogaard, Hendershott & Riordan (2014) |
| Calm move | 0.484% | Set so the calm loss is the 2/3 adverse-selection share of spread revenue (Hendershott et al.) |
| Storm move | 1.026 / 1.321 / 1.742% | Calm move × storm/calm volatility ratio from training data |
| Spread multiplier m | 1.4 / 1.6 / 2.3 | Antranig: training Baa credit spread, stormy vs calm days |
| Flow kept, storm | 0.75 | Raman, Robe & Yadav (2012), 2008 crisis |
| Flow kept, calm | 0 | **Team assumption** (no published value): a lone wide quote gets no fills |
| Inventory kept f | 0.71 | Indirect, from Kirilenko et al. (Flash Crash) |

Medium-case daily P&L: normal/calm **+$60,863**, normal/storm **−$149,642**, defensive/calm **−$86,425**,
defensive/storm **−$16,778**. So a **false alarm costs $147,288** and a **missed storm $132,865**. Go
defensive when P(storm) is above the **break-even** p* = **0.637 / 0.526 / 0.362** (low / medium / high).
Full sources, quotes and limits: `docs/assumptions_and_deviations.md`, "Sourced P&L inputs".

## 6. Results (validation 2015–2019, medium scenario)

| Policy | ROC AUC | Avg. precision | Precision | Recall | Defensive days | Daily P&L |
|---|---|---|---|---|---|---|
| **Logistic regression (selected)** | 0.736 | 0.477 | 0.552 | 0.378 | 12.4% | **$23,518** |
| Random forest | 0.753 | 0.471 | 0.520 | 0.351 | 12.3% | $22,398 |
| MLP (gate not met) | 0.738 | 0.402 | 0.429 | 0.391 | 16.6% | $18,129 |
| Decision tree | 0.667 | 0.333 | 0.440 | 0.453 | 18.7% | $18,085 |
| VIX rule | 0.745 | 0.453 | 0.526 | 0.364 | 12.6% | $22,601 |
| Always normal | — | — | — | — | 0% | $22,605 |
| Always defensive | — | — | — | — | 100% | −$73,767 |

How to read it:
- Logistic regression catches **85 of 225** storm days, with **69** false alarms on 1,013 calm days.
- It beats always-normal quoting by about **$913 a day** and the VIX rule by about **$917 a day**. Summed
  over the validation days: logistic **$29.1M**, always normal **$28.0M**, VIX rule **$28.0M** (Tab 3,
  cumulative P&L).
- The edge over today's VIX rule is **small**, and its 95% interval includes zero (next subsection). Say so
  honestly; it is a strength to show we know it.
- The **random forest had a higher AUC** on validation, but had lower modeled P&L at the training-selected
  cutoffs. Ranking all days and deciding which days to quote defensively are different tasks. Neither
  difference is conclusive.

### How sure are we? 95% intervals (paired block bootstrap)

Prof. Li asked for confidence intervals around the $917 and the other main claims. Method, in plain words:
keep every model and threshold fixed, and resample the 1,238 validation days in **blocks of 20 consecutive
sessions** (the label horizon, because neighbouring days share most of their 20-day window). Both policies
are scored on the **same resampled days**, so the comparison is paired. Repeat 10,000 times (seed 42) and
take the middle 95% of the resampled averages. Blocks of 40 and 60 give similar intervals. Code:
`pnl_uncertainty.py` and `auc_uncertainty.py`; results: `dashboard/results/pnl_bootstrap.csv` and
`auc_bootstrap.csv`.

| Medium scenario, logistic regression minus... | Point estimate | 95% interval (20-session blocks) |
|---|---|---|
| VIX rule, daily P&L | +$917 | −$1,500 to +$3,380 |
| Always normal, daily P&L | +$913 | −$6,041 to +$8,236 |
| Random forest, daily P&L | +$1,120 | −$1,334 to +$3,670 |
| Random forest, ROC AUC | −0.017 | −0.064 to +0.031 |
| VIX level, ROC AUC | −0.009 | −0.046 to +0.025 |

- **Every validation interval includes zero**, including the low and high scenarios (logistic minus VIX rule: +$1,547,
  interval −$543 to +$3,789 in low; +$1,280, interval −$2,877 to +$5,246 in high). All 27 P&L rows and all
  6 AUC rows in the two files include zero.
- **What it means:** on 2015–2019 data we cannot rule out that the logistic model earns the same as the VIX
  rule, or somewhat less. It does **not** prove the two are equal; the data are also consistent with a gain
  of a few thousand dollars a day. This was the reason to check the selected model on the holdout rather
  than base a quoting decision on validation alone.
- **Why the always-normal interval is so wide:** the two policies differ on every warning day, and each of
  those days swings P&L by over $100,000; the VIX-rule comparison differs only on the days the two signals
  disagree.
- **What the intervals leave out:** they cover which market days happened to fall in 2015–2019, not doubts
  about the P&L inputs (that is the Tab 3 robustness grid) or refitting the model. Logistic regression was
  also picked as the best of three models on these same validation days, so the validation gaps can be
  optimistic. The holdout is a separate check on the chosen policy.
- **VIX level mattered most in the validation permutation check.** Average precision fell by 0.168 when
  it was shuffled, versus 0.029 for the next input, the 20-session S&P 500 return. The VIX rule and the
  logistic model both rely on VIX; that does not make the two policies interchangeable.

### What makes the logistic score auditable?

The [coefficient table](../dashboard/results/logistic_coefficients.csv) shows which inputs move the score
up or down. Holding the other inputs and the regime indicator fixed, an 8.1-point increase in VIX (one
training standard deviation) multiplies the model’s estimated odds of high volatility by about 5.39.
That is a change in odds, not probability or proof that VIX causes volatility. The coefficients describe
the fitted model and have no reported confidence intervals. They are not a substitute for checking which
inputs contributed to the score on a particular day.

**Suggested dashboard copy:** “The logistic score combines the VIX with recent market conditions. The
coefficient table shows which inputs raise or lower the score when the other inputs are held fixed.
This is a shadow signal. The VIX rule still controls quotes.”

### What changed on the holdout?

In the medium scenario, logistic regression added **$9,574 per day in modeled P&L** versus the VIX rule
on 1,687 test sessions. The 95% interval was **+$3,129 to +$16,597** with 20-session blocks. The low and
medium results stayed above zero with 40- and 60-session blocks as well. The high scenario did not rule
out zero at any tested block length.

The desk would have had **171 fewer false alarms and 68 more missed warnings** with logistic regression.
The savings on calm days outweighed the cost of the extra misses under the medium assumptions. In shadow
mode, check whether that trade-off still makes sense using the desk's own costs and tolerance for misses.
See the [four-policy table](../README.md#44-check-the-selected-policy-on-the-holdout).

## 7. Regimes (descriptive, Tab 4)

- A Gaussian mixture on training data finds **6 regimes** (lowest BIC among k = 2 to 6). Vishal named them:
  High-Rate Calm, Moderate-Rate Calm, Low-Rate Stress, Zero-Rate Calm, High-Rate Stress, Rare Panic.
- High-vol share ranges from **0.2%** of days (Moderate-Rate Calm) to **99%** (Rare Panic).
- These regimes **describe** the market; they are not the model's inputs. Inside each classifier a
  separate KMeans regime (k = 2) is refit on training data only.
- BIC was still falling at k = 6, the top of the grid, so 6 is the largest size we tried, not a proven
  optimum. Say this if asked.

## 8. Robustness and the latest signal

- **Robustness (Tab 3):** the two weakest P&L inputs are calm-day flow kept (0) and inventory kept (0.71).
  Re-choosing the thresholds on training data for 15 alternative pairs, logistic regression stays the
  selected model in **12 of 15**. It changes only when calm-day flow is 0.3 or more with inventory kept
  0.71 or less. This was a check, not a way to pick inputs.
- **Latest signal (Tab 5):** the newest session in our data is **2026-10-16**. The training-fit model gives
  a **6.7%** storm probability and the VIX is **16.5**, so every scenario says **Normal**. These dates have
  no outcomes yet, so they tell us nothing about test performance.

## 9. How we prevented leakage

- Chronological splits with a 20-session purge at each boundary.
- Every fitted step (median fill, scaling, clustering, k choice, target cutoff, thresholds) is fit on
  training data only, and refit inside every cross-validation fold.
- Only the 15 listed predictors enter the model; the date and forward-looking columns never do.
- Inputs are lagged to what was known at 4 p.m. (VIX one session, FRED two sessions).
- The test period is frozen until one final scoring run.

## 10. Limitations to own

- **P&L inputs are assumptions** from published studies and training data, not the desk's real P&L; the
  calm-day flow (0) has no source and largely sets the threshold.
- **The win over the VIX rule is small**, and validation has only 225 storm days.
- **Overlapping 20-day windows** make neighbouring days' outcomes correlated, so standard (IID) confidence
  intervals would be too narrow. Our intervals resample blocks of 20, 40 and 60 sessions instead (Section 6),
  and every one of them includes zero.
- **Base rates shift:** 25.0% stormy days in training, 18.2% in validation, 28.0% in test.
- **FRED revisions:** today's FRED history may differ from what was published at the time.

## 11. Likely questions, short answers

**Why not use accuracy?** Always quoting normally is 81.8% accurate (1,013 of 1,238 validation days) and
never warns of a storm. Dollars capture that the two mistakes cost different amounts.

**Why did logistic regression win over the random forest?** It earned more in the medium scenario
($23,518 vs $22,398 a day), our pre-set rule. The forest ranks days slightly better (AUC 0.753 vs 0.736),
but profit depends on decisions at the threshold.

**Does the model beat the VIX rule?** On the holdout, yes in modeled P&L under the medium assumptions.
The medium estimate was +$9,574/day, compared with +$917/day on validation. The intervals are separate;
the validation interval included zero, while the medium holdout interval did not.

**How much uncertainty surrounds the financial benefit?** The primary 95% interval is −$1,500 to +$3,380
per day on medium-scenario validation and +$3,129 to +$16,597 on the medium holdout. The high-scenario
holdout interval includes zero. These intervals hold the cost inputs fixed.

**Why not switch outright?** Better modeled P&L does not mean a better warning system on every measure.
Logistic regression missed 158 volatile sessions versus 90 for VIX in the medium holdout comparison.
First check the desk's actual costs and its tolerance for those extra misses in shadow mode.

**Why blocks and not ordinary resampling?** Each day's label covers the next 20 sessions, so neighbouring
days are not independent. Resampling single days would pretend they are and give intervals that are too
narrow. Blocks of 20 sessions keep that dependence; 40 and 60 give similar answers.

**Why is the MLP not used?** On the first run it passed the rule only by quoting defensively almost every
day, and the team judged the gate not met. With the final P&L inputs it fails the rule outright ($18,129
vs $23,518).

**How do you know there is no look-ahead?** Chronological splits, a 20-day purge, lagged inputs, and every
fitted step learned from training data only (Section 9).

**Why does a false alarm cost more than a missed storm?** With our sourced inputs, a desk that alone quotes
wide on a calm day loses almost all its trades but still carries 71% of its inventory. This is why the
break-even is about 53% in the medium case.

**Where do the P&L numbers come from?** Published market-microstructure studies, SPY volume data and our
training data (Section 5). One input, calm-day flow kept, is our own assumption; we show in Tab 3 how the
result changes if it differs.

**Why three scenarios?** Storms differ in size: low, medium and high use the 50th, 75th and 90th
percentile of training storm severity. We select on medium and report all three.

**What is the threshold, and who chose it?** For the medium case, logistic regression goes defensive when
its probability is at least **0.441**. It was chosen on training out-of-fold predictions to maximize
expected P&L, never on validation.

**Did you use the test set to choose the model?** No. It was scored once after model selection, without
changing the thresholds or costs. The alternative models were not run on test.

**What would you do next?** Keep the VIX rule in charge. At 4 p.m. ET, log both recommendations and
review disagreements after the 20-session outcomes are known. Use desk records to improve the cost
estimates; shadow mode does not produce observed P&L for unplaced quotes. If the extra misses are too
costly or the assumed savings do not hold, keep the VIX policy rather than promote logistic regression.
