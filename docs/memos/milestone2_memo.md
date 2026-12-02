# Predicting High-Volatility Regimes to Guide Market-Maker Quoting

> **Archived copy.** The Milestone 2 memo as submitted on November 23, 2026 (Git tag `milestone-2`, commit `b413237`). Unchanged except that the four relative links were adjusted to resolve from this folder; they open the current files, not the Milestone 2 versions. The current memo is the repository [README](../../README.md).

**COMM 4259 Team 08:** Zackary Holt, Antranig Kasbarian, Armen Boghosian, Vishal Sreedevi, Patrick Wuensch

**MEMORANDUM**\
**TO:** Professor Jingjing Li\
**FROM:** Team 8\
**DATE:** November 23, 2026\
**SUBJECT:** Milestone 2 progress

## 1. Bottom line up front

A market maker earns the spread, but on turbulent days, losses on the inventory it holds can outweigh that revenue. On 2015–2019 validation data, logistic regression produced an estimated $23,518 per day under our medium cost assumptions, about $917 more than the VIX rule. Keep the VIX rule as the desk’s default for now and run the logistic model alongside it without changing quotes. The gain is small enough that we would not switch without checking it on the untouched test period and getting better estimates of what defensive quoting costs.

## 2. Business problem and success criteria

Like a currency exchange booth, the desk makes money on the difference between its buy and sell prices, not by calling market direction. At 4 p.m. ET it chooses whether to quote normally or widen spreads and carry less inventory. Quoting defensively is like driving slower in the rain: it protects you when conditions are bad, but there is a cost to doing it when the road is clear. We want a warning that the next 20 trading sessions are likely to be unusually volatile.

| Quoting policy | Calm (actual) | High volatility (actual) |
|---|---:|---:|
| Normal | +$60,863 (TN) | −$149,642 (FN) |
| Defensive | −$86,425 (FP) | −$16,778 (TP) |

The table shows modeled daily P&L in the medium case: spread revenue less estimated inventory losses. Relative to quoting normally, a false alarm costs about $147,300; relative to going defensive, a missed warning costs about $132,900. The costs imply a break-even event probability of about 53%, which is not the model’s fitted decision threshold. The dollar inputs draw on published studies, training data and team assumptions, not actual desk P&L. A useful policy reduces losses on high-volatility days versus always quoting normally, earns more overall than always quoting defensively, and beats the current VIX rule. See **Model and Value** and the [P&L assumptions](../assumptions_and_deviations.md).

## 3. The data

Yahoo Finance supplies the S&P 500, VIX and U.S. Dollar Index. FRED supplies the 10-year Treasury yield and the 10-year minus 2-year spread, Baa credit spreads, fed funds and WTI oil. The eight series cover 9,266 aligned trading sessions from January 1990 to October 2026. After warm-up, boundary exclusions and incomplete labels, 9,007 labeled rows remain, with 15 input features before adding the market regime. The target, `High_Vol_Event`, is 1 when realized volatility over the next 20 sessions exceeds the training period’s 75th percentile (18.36% annualized).

The sources use different calendars, and holidays and reporting gaps leave missing values. WTI even turned negative in April 2020, so we used a symmetric five-session change rather than a log return. We use the current S&P 500 close, prior-session VIX and dollar data, and FRED values delayed by two sessions. These delays are classroom assumptions: today’s FRED files may include revisions the desk could not have seen at the time. See **Data**, **Preparation** and notebook §§b–c.

## 4. Key decisions and results

1. **Split by date and leave a gap at the boundaries.** We trained on 1990–2014 and compared models on 2015–2019. We removed the last 20 origin dates from each period so no forward label uses returns from the next period. Training cross-validation likewise moves forward through time with a 20-session gap. See **Preparation**, step S6, and notebook §§c–d.
2. **Define high volatility using training data only.** We fixed the cutoff at the training 75th percentile rather than using future observations to define what counts as a storm. The same cutoff labels 25.0% of training days, 18.2% of validation days and 28.0% of test days. That last figure describes the test sample; it is not model performance. See **Data** and notebook §§c and e.
3. **Pick a quoting policy on dollars.** We chose each policy’s threshold from predictions on held-out training folds, then compared the policies on validation. The random forest ranked days better by ROC AUC (0.753 vs. 0.736), but logistic regression earned more in the medium case at its training-selected threshold of 0.4411. It went defensive on 12.4% of validation days and caught 85 of 225 high-volatility days, with 69 false alarms. It earned about $913/day more than always quoting normally and $917/day more than the VIX rule; always going defensive lost about $73,767/day. See **Model and Value** and notebook §§d–e.

## 5. What we checked

Notebook §f recomputes the prepared row count (9,007), logistic regression’s medium-case false positives (69) and its modeled daily P&L ($23,518). All three match the dashboard at the displayed precision. The false positives come from the validation scores and training-selected cutoff; the P&L is calculated day by day from the scenario inputs, not copied from the comparison table. The [AI use log](../../AI_USE_LOG.md) records the dashboard and code work, including two early issues: a crash when reporting undefined scores for constant baselines and eight notebook lint failures. Both were fixed before the current results were reported.

## 6. Next steps before the final presentation

First, get better estimates of how much calm-day order flow and inventory the desk would keep after widening its quotes. The sensitivity grid changes the winning classifier under some assumptions, so beating the VIX rule in one case is not enough. Then score the frozen 2020–present test period once, without retuning, and report both the missed warnings and the P&L gap against the VIX rule. Use the **Market Regimes** tab to show what the desk would have seen during contrasting market conditions, without treating the regime labels as trading instructions.

[Run the dashboard](../../dashboard/README.md) · [Reproduce the analysis](../reproduce.md)
