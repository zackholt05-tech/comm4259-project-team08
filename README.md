# Predicting High-Volatility Regimes to Guide Market-Maker Quoting

**COMM 4259 Team 08:** Zackary Holt, Antranig Kasbarian, Armen Boghosian, Vishal Sreedevi, Patrick Wuensch

**Final presentation:** [Slides (PDF)](slides/KARG%20Alpha%20-%20COMM%204259%20Final%20Presentation.pdf) · [Video](video/video_link.md) · [KARG Alpha dashboard](https://karg-alpha.vercel.app/) · [Run the dashboard locally](dashboard/README.md)

**MEMORANDUM**\
**TO:** Professor Jingjing Li\
**FROM:** Team 8\
**DATE:** December 4, 2026\
**SUBJECT:** Held-out results and quoting recommendation

[November 23 Milestone 2 memo](docs/memos/milestone2_memo.md) · Git tag: `milestone-2`

## 1. Bottom line up front

Keep the VIX rule in charge of quoting and run logistic regression alongside it in shadow mode, without changing quotes. On the 2020–2026 holdout, logistic regression added **$9,574 per day in modeled profit and loss (P&L)** over the VIX rule under our medium cost assumptions. The 95% confidence interval was **+$3,129 to +$16,597 per day**. The model gave fewer false alarms but missed more high-volatility events. That trade-off paid off under our assumptions; it does not establish what the desk would earn with its own costs and fills.

In shadow mode, the desk would log both recommendations at 4 p.m. ET and review disagreements once the 20-session outcomes are known. Before changing quotes, the desk should check whether it can tolerate the missed warnings and use its own fills and inventory records to refine the cost assumptions.

## 2. Business problem and success criteria

At 4 p.m. ET, a market-making desk decides whether to quote normally or widen its spreads and carry less inventory. Defensive quoting limits inventory losses in turbulent markets but can cost the desk trades on calm days. We want a warning when the next 20 trading sessions are likely to be unusually volatile.

| Quoting policy | Calm day | High-volatility day |
|---|---:|---:|
| Normal | +$60,863 | −$149,642 |
| Defensive | −$86,425 | −$16,778 |

The table shows modeled daily P&L in the medium scenario, not actual trading profits. A false alarm costs about $147,300; a missed warning costs about $132,900, each relative to taking the better action that day. That implies a break-even event probability of about 53%, distinct from the fitted model threshold. A useful policy cuts high-volatility losses versus always quoting normally and earns more overall than always quoting defensively or using the VIX rule. See the [P&L assumptions](docs/assumptions_and_deviations.md).

## 3. The data

Yahoo Finance supplies the S&P 500, VIX, and U.S. Dollar Index. FRED supplies five series covering interest rates, credit spreads, and WTI oil. The eight series align to 9,266 sessions through October 16, 2026, starting in January 1990. Warm-up, split boundaries, and incomplete labels leave 9,007 labeled rows and 15 predictors before adding a market-regime feature.

For a 4 p.m. decision, we use that day’s S&P 500 close, prior-session VIX and dollar data, and FRED values delayed by two sessions. The FRED delay is a classroom assumption; today’s files can contain revisions unavailable at the time. We use a symmetric five-session change for oil rather than a log return because WTI turned negative in April 2020. See [Methods](https://karg-alpha.vercel.app/#/methods) and [notebook §§b–c](notebooks/Project_Analysis.ipynb).

## 4. Key decisions and results

### 4.1 Split by date and leave a gap

We trained on 1990–2014 and compared models on 2015–2019. We dropped the last 20 prediction dates from both periods so their forward labels could not use returns from the next period. Cross-validation also moved forward through time with a 20-session gap and refitted preprocessing within each training fold. See [Methods](https://karg-alpha.vercel.app/#/methods) and notebook §§c–d.

### 4.2 Define high volatility using training data only

`High_Vol_Event` is 1 when annualized realized volatility over the next 20 sessions exceeds 18.36%, the training period’s 75th percentile. The same cutoff labels 25.0% of training days, 18.2% of validation days, and 28.0% of test days. The last figure describes the test sample, not model performance. See notebook §§c and e.

### 4.3 Select the model on validation P&L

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

See [Models](https://karg-alpha.vercel.app/#/models) and notebook §§d–e for the point estimates and threshold comparisons. The tables above use 20-session blocks. Compare block lengths in the dashboard’s [P&L view](https://karg-alpha.vercel.app/#/pnl), or see the full [P&L results](dashboard/results/pnl_bootstrap.csv) and [ROC AUC results](dashboard/results/auc_bootstrap.csv).

### 4.4 Check the selected policy on the holdout

On December 4, we scored the frozen logistic regression model once, without retuning. The test covered 1,687 labeled decision sessions from January 2, 2020 through September 18, 2026, including 472 high-volatility events. The table uses the medium cost assumptions.

| Policy | Modeled P&L per day | Missed warnings | False alarms |
|---|---:|---:|---:|
| Logistic regression | $13,775 | 158 | 148 |
| VIX rule | $4,201 | 90 | 319 |
| Always quote normally | $1,966 | 472 | 0 |
| Always quote defensively | −$66,939 | 0 | 1,215 |

Compared with VIX, logistic regression avoided 171 false alarms at the cost of 68 additional missed warnings. Under the medium assumptions, the savings from fewer unnecessary defensive days outweighed the cost of the extra misses. The medium and low scenario intervals stayed above zero at 20-, 40-, and 60-session block lengths. In the high scenario, all three intervals included zero. See the [run record](docs/reproduce.md#final-test-protocol).

## 5. What we checked

Notebook §f reproduces three figures from the Milestone 2 dashboard at the displayed precision: 9,007 prepared rows, 69 false positives, and $23,518 in medium-scenario daily P&L. It calculates P&L day by day from the cost inputs. The [AI use log](AI_USE_LOG.md) records the team’s checks, the fixes for undefined baseline scores and notebook lint errors, and why placeholder costs initially favored the forest.

We used a paired circular block bootstrap: compare on the same resampled dates and draw consecutive sessions together because their 20-session labels overlap. We drew 10,000 resamples per block length (seed 42). All 27 **validation** P&L intervals and all six **validation** ROC AUC intervals included zero. We computed the holdout intervals separately using test dates. The intervals hold the models, thresholds, and costs fixed; they do not quantify uncertainty in desk costs or in the model-selection process.

[Reproduce the analysis](docs/reproduce.md) · [Model explainer](docs/model_explainer.md)

## License

The project’s source code is licensed under the [Apache License, Version 2.0](LICENSE).
Third-party data and materials remain subject to their original terms.
