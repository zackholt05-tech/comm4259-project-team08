# Predicting High-Volatility Regimes to Guide Market-Maker Quoting

**COMM 4259 Team 08:** Zackary Holt, Antranig Kasbarian, Armen Boghosian, Vishal Sreedevi, Patrick Wuensch

**MEMORANDUM**\
**TO:** Professor Jingjing Li\
**FROM:** Team 8\
**DATE:** December 2, 2026\
**SUBJECT:** Validation results, uncertainty, and quoting recommendation

[November 23 Milestone 2 memo](docs/memos/milestone2_memo.md) · Git tag: `milestone-2`

## 1. Bottom line up front

Keep the VIX rule in charge of quoting and run logistic regression alongside it in shadow mode, without changing quotes. On 2015–2019 validation data, logistic regression produced $23,518 per day in modeled profit and loss (P&L) under our medium cost assumptions, $917 more than the VIX rule. The 95% confidence interval for that difference runs from a loss of $1,500 to a gain of $3,380 per day. The validation results justify a closer look, not a switch: the gain could be noise, and neither the held-out test period nor actual desk costs have confirmed it.

## 2. Business problem and success criteria

At 4 p.m. ET, a market-making desk decides whether to quote normally or widen its spreads and carry less inventory. Defensive quoting limits inventory losses in turbulent markets but can cost the desk trades on calm days. We want a warning when the next 20 trading sessions are likely to be unusually volatile.

| Quoting policy | Calm day | High-volatility day |
|---|---:|---:|
| Normal | +$60,863 | −$149,642 |
| Defensive | −$86,425 | −$16,778 |

The table shows modeled daily P&L in the medium scenario, not actual trading profits. A false alarm costs about $147,300; a missed warning costs about $132,900, each relative to taking the better action that day. That implies a break-even event probability of about 53%, distinct from the fitted model threshold. A useful policy cuts high-volatility losses versus always quoting normally and earns more overall than always quoting defensively or using the VIX rule. See the [P&L assumptions](docs/assumptions_and_deviations.md).

## 3. The data

Yahoo Finance supplies the S&P 500, VIX, and U.S. Dollar Index. FRED supplies five series covering interest rates, credit spreads, and WTI oil. The eight series align to 9,266 sessions through October 16, 2026, starting in January 1990. Warm-up, split boundaries, and incomplete labels leave 9,007 labeled rows and 15 predictors before adding a market-regime feature.

For a 4 p.m. decision, we use that day’s S&P 500 close, prior-session VIX and dollar data, and FRED values delayed by two sessions. The FRED delay is a classroom assumption; today’s files can contain revisions unavailable at the time. We use a symmetric five-session change for oil rather than a log return because WTI turned negative in April 2020. See **Data**, **Preparation**, and [notebook §§b–c](notebooks/Project_Analysis.ipynb).

## 4. Key decisions and results

### 4.1 Split by date and leave a gap

We trained on 1990–2014 and compared models on 2015–2019. We dropped the last 20 prediction dates from both periods so their forward labels could not use returns from the next period. Cross-validation also moved forward through time with a 20-session gap and refitted preprocessing within each training fold. See **Preparation**, step S6, and notebook §§c–d.

### 4.2 Define high volatility using training data only

`High_Vol_Event` is 1 when annualized realized volatility over the next 20 sessions exceeds 18.36%, the training period’s 75th percentile. The same cutoff labels 25.0% of training days, 18.2% of validation days, and 28.0% of test days. The last figure describes the test sample, not model performance. See **Data** and notebook §§c and e.

### 4.3 Choose the quoting policy on dollars

We chose the cutoffs using held-out predictions from training folds, then selected logistic regression on medium-scenario validation P&L. At its cutoff of 0.4411, the model went defensive on 12.4% of validation days. It caught 85 of 225 high-volatility days and gave 69 false alarms. Always quoting defensively, by contrast, lost $73,767 per day under the same assumptions.

| Benchmark | Cost scenario | Logistic P&L gain per day | 95% confidence interval |
|---|---|---:|---:|
| VIX rule | Low | +$1,547 | −$543 to +$3,789 |
| **VIX rule** | **Medium** | **+$917** | **−$1,500 to +$3,380** |
| VIX rule | High | +$1,280 | −$2,877 to +$5,246 |
| Always quote normally | Medium | +$913 | −$6,041 to +$8,236 |
| Random forest | Medium | +$1,120 | −$1,334 to +$3,670 |

ROC AUC measures how well a model ranks high-volatility days above calm days, regardless of the quoting cutoff. The forest ranked days better on this sample; logistic regression earned more in the P&L model at the chosen cutoffs. Neither difference is conclusive. Logistic regression gives the desk a score it can audit: the [coefficient export](dashboard/results/logistic_coefficients.csv) shows how each input enters the score. VIX level had the largest standardized coefficient and also mattered most when we shuffled inputs on validation. These checks describe what the model uses, not what causes volatility.

| Ranking benchmark | Benchmark ROC AUC (logistic: 0.736) | Logistic minus benchmark | 95% confidence interval |
|---|---:|---:|---:|
| Random forest | 0.753 | −0.017 | −0.064 to +0.031 |
| VIX level | 0.745 | −0.009 | −0.046 to +0.025 |

See **Model and Value** and notebook §§d–e for the point estimates and threshold comparisons. The tables above use 20-session blocks; the complete intervals are in the [P&L results](dashboard/results/pnl_bootstrap.csv) and [ROC AUC results](dashboard/results/auc_bootstrap.csv).

## 5. What we checked

Notebook §f reproduces three dashboard figures at the displayed precision: 9,007 prepared rows, 69 false positives, and $23,518 in medium-scenario daily P&L. It calculates P&L day by day from the cost inputs. The [AI use log](AI_USE_LOG.md) records the team’s checks, the fixes for undefined baseline scores and notebook lint errors, and why placeholder costs initially favored the forest.

We used a paired circular block bootstrap: compare on the same resampled dates and draw consecutive sessions together because their 20-session labels overlap. We drew 10,000 resamples per block length (seed 42). All 27 P&L intervals and six ROC AUC intervals include zero across 20-, 40-, and 60-session blocks. The intervals hold the models, thresholds, and costs fixed. They do not account for model selection on validation or for uncertainty in the cost inputs.

## 6. Next steps before the final presentation

1. **Bring the uncertainty into the dashboard.** Notebook §e now shows the intervals and the [distribution of resampled gains](dashboard/results/pnl_bootstrap_distribution.csv). The current Streamlit dashboard does not display them yet.
2. **Score the held-out period once, after teammate review.** The tuned scoring path is implemented, but the 2020 onward test period is still unscored. It will compare logistic regression with the VIX rule, always quoting normally, and always quoting defensively, without retuning. Report the missed warnings, false alarms, and P&L gap against the VIX rule with a new 95% interval. See the [final test protocol](docs/reproduce.md#final-test-protocol).
3. **Check the desk’s costs before changing quotes.** In shadow mode, log both recommendations at 4 p.m. ET while the VIX rule still controls quotes. Review disagreements once the 20-session outcome is known and refine the estimates of order flow and inventory retained. In the medium sensitivity grid, retaining 30% of calm-day flow and 50% of inventory makes the random forest the winner.

[Run the dashboard](dashboard/README.md) · [Reproduce the analysis](docs/reproduce.md) · [Model explainer](docs/model_explainer.md)
