# Predicting High-Volatility Regimes to Guide Market-Maker Quoting

**COMM 4259 Team 08:** Zackary Holt, Antranig Kasbarian, Armen Boghosian, Vishal Sreedevi, Patrick Wuensch

> **Status: scaffold for the team.** The course requires this memo to be the team's own writing.
> Replace every "TEAM TO WRITE" block with your prose (about 1,000 words, two pages at most), then
> delete this note and the "Evidence" bullets. Every number in the Evidence bullets was produced by
> the code on 2026-11-23 with the **sourced P&L values** (sources in `docs/assumptions_and_deviations.md`);
> if the team changes `config.yaml → pnl.scenarios`, rerun `make all` and `make notebooks` and update the
> numbers from the dashboard.

**MEMORANDUM**

**TO:** Jingjing Li, Associate Professor of Commerce
**FROM:** Team 8
**DATE:** November 23, 2026
**SUBJECT:** Milestone 2 progress: predicting high-volatility regimes for market-maker quoting

## 1. Bottom line up front

TEAM TO WRITE (3–4 sentences): the business problem, the preliminary result, the preliminary recommendation.

Evidence (validation 2015–2019, medium P&L scenario, Dashboard tab 3):
- Best model (logistic regression): $23,518/day; VIX rule: $22,601/day;
  always normal: $22,605/day; always defensive: -$73,767/day.
- The logistic regression's training-chosen threshold (0.441) makes it defensive on 12.4% of validation days.

## 2. Business problem and success criteria

Our client is a market maker that buys and sells S&P 500 stocks and ETFs all day. Like a currency exchange
booth, it makes money on the spread between its buy and sell prices, not by predicting direction. The danger
is volatility. When the market turns, liquidity dries up, the desk gets stuck with poor inventory (especially
with poor hedges on), and other traders who see it is in trouble can pick it off. It is a chain reaction.

Each day at 4 p.m. the desk chooses: quote normally, or defensively (wider spreads, less inventory, less
flow). Defensive quoting is like driving slower in the rain: you arrive later but avoid the crash. Our model's job is to warn the desk when the next 20 trading days look stormy.

We judge models in dollars, not accuracy. Daily P&L per outcome (medium case):

| | Calm market | Stormy market |
|---|---|---|
| Normal quoting | +$60,863 | −$149,642 |
| Defensive quoting | −$86,425 | −$16,778 |

Slowing down for nothing costs $147,288 a day: quoting wide on a calm day loses almost every trade to
competitors while the desk still holds most of its inventory. Not slowing down in a storm costs $132,865.
In the medium case the two mistakes cost about the same, so the desk goes defensive once the storm chance
passes about 53%. The storm cost is tail risk: low odds, but tail events happen and can liquidate a desk,
so they must always be priced in. Our three cases are three kinds of storms. Low is a mild dip, like a
2–3% drop in the S&P 500 or Nasdaq with the VIX in the low 20s at most; a missed storm costs $83,961, so
the desk waits until the storm chance passes about 64%. Medium is crazier: a 5–7% drop with the VIX in the
mid-to-high 20s. High is a full systemic crash of 8% or more with the VIX above 35–40; a missed storm costs
$259,430, so the desk goes defensive once the storm chance passes about 36%. The dollar inputs ($503M daily
volume, a 3.63 bp half-spread, $25M inventory) come from published studies of market makers, not the desk's
real P&L; what matters is the gap between the two mistakes, tested across all three cases.

Success, in a desk manager's words: risk management comes first. Before I trust this model, it must
(a) lose less on stormy days than quoting normally every day, (b) earn more than playing it safe every
day, and (c) beat the rule we use today, widening spreads when the VIX is high. If it cannot beat (c),
we keep the VIX rule.

## 3. The data

We use eight daily signals from Yahoo Finance and FRED: 9,266 trading days (1990 to October 2026), 9,007
usable after cleaning, in two buckets:

- **Economy, rates and credit.** The entire yield curve is crucial (the 10-year yield and the 10-year minus
  2-year gap), along with the fed funds rate, oil and the dollar; a strong dollar shows people flying to
  quality, like cash. Credit spreads belong here too, and they matter most. The Goldman traders I worked with
  always watched rates, oil, the VIX and above all credit spreads. This summer's thesis was that spreads were
  too tight and would widen; they did, and volatility and corrections followed. Credit spreads are a
  historical recession indicator: major recessions have come with a big widening, because a heavier debt
  burden hurts businesses' operations and performance. Widening spreads turn sentiment negative, which likely
  matters most in extreme stress. In our 1990–2014 data, after the sharpest credit widening a storm followed
  45% of the time, versus 18% otherwise.
- **The market's own behavior.** This is where sentiment shows up. The VIX, recent S&P 500 returns, the
  50- and 200-day moving averages and recent volatility move together, and all of it shows up in volume.

A "storm" means the next 20 trading days land in the roughest 25% of 1990–2014, a typical daily move above
about 1.2%. We train on 1990–2014, compare models on 2015–2019 and keep 2020–present untouched for the final
test, using only what was known by 4 p.m. each day. Anything else is data leakage, like studying from the
actual exam: the score proves nothing, just as anyone can "predict" 2008 in hindsight. Data quality matters
a lot. The past never repeats exactly, but you have to use it to be ready for the future, and in a crisis
these signals show what happened in similar regimes. Bad data gives false signals: volatility looks less
dangerous, or spreads look tighter, than they really are. Latency is even worse: on a live desk, being wrong
by seconds or minutes means the market moves before you can adjust your book. So never trust any model
blindly; it is a gauge, and the desk still needs its own judgment. One caveat: today's FRED histories may
include later revisions, so our economic inputs can be cleaner than what a desk saw live.

Evidence (Dashboard tab 1; Notebook sections b–c; `data/DATA_DICTIONARY.md`):
- Yahoo Finance (S&P 500, VIX, U.S. Dollar Index) and FRED (10-year yield, 10y–2y spread, Baa spread,
  fed funds, WTI oil); 9,266 aligned trading days, 1990-01-02 to 2026-10-16.
- Prepared data: 9,007 rows × 18 columns; 15 predictors.
- Target `High_Vol_Event`: next-20-day realized volatility above the training 75th percentile
  (18.4%). High-volatility share: train 25.0%,
  validation 18.2%, test 28.0% (test not scored).
- Quality issues: calendar mismatches, FRED/oil gaps, fat tails, negative WTI on 2020-04-20, data vintage.

## 4. Key decisions and results

TEAM TO WRITE: the three most important preparation and modeling decisions, each with its evidence, and
the best model's performance in business terms. Point each result to a dashboard tab or notebook section.

Evidence:
- Candidate decisions: purged chronological splits and CV (decision table S6; Notebook c–d);
  training-only target cutoff (S8); P&L-based thresholds chosen on training out-of-fold predictions
  (Notebook d); the MLP gate judged not met (Notebook d).
- Validation expected daily P&L by scenario, with the sourced P&L inputs
  (`docs/assumptions_and_deviations.md`; Dashboard tab 3; Notebook e):
  - **low** (break-even p* = 0.637): logistic $36,385, decision_tree $27,540, random_forest $34,752, mlp $36,153, vix_rule $34,839, always normal $36,089, always defensive -$69,171
  - **medium** (break-even p* = 0.526): logistic $23,518, decision_tree $18,085, random_forest $22,398, mlp $18,129, vix_rule $22,601, always normal $22,605, always defensive -$73,767
  - **high** (break-even p* = 0.362): logistic $13,609, decision_tree $9,270, random_forest $10,223, mlp -$50,978, vix_rule $12,329, always normal $3,361, always defensive -$70,008
- Selected model (highest medium-scenario validation P&L; the MLP gate is not met, MLP $18,129):
  logistic regression, $23,518 a day. It quotes defensively on 12.4% of validation days;
  always normal earns $22,605 and the VIX rule $22,601.
- Ranking quality, validation ROC AUC: logistic regression 0.736, decision tree 0.667, random forest 0.753, MLP 0.738, VIX rule 0.745 (VIX rule uses the VIX level as the score).
- Validation was used to choose the best model and to report results; the 2020–present test period
  remains untouched for the final presentation.

## 5. What we checked

[TO FILL after section (f) runs: Section (f) of the notebook recomputes three numbers from the saved results — (1) ___, (2) ___, (3) ___ — and all three [matched / did not match] the dashboard.] AI (Claude) helped with the code, notebook and dashboard; the decision table, findings, regime personas and memo are the team's own writing, and the verification in section (f) will be too. AI_USE_LOG.md records seven entries and what the AI got wrong or added. Two examples show the checking: the AI's first model run crashed on NaN values and its generated notebook failed 8 Ruff checks, both fixed before any result was used; and the AI itself flagged that the MLP only "won" by quoting defensively almost every day, a recommendation we accepted. All reported results use the team's P&L values: Antranig set the defensive spread multipliers (1.4 / 1.6 / 2.3) from the training-period Baa credit spread, the other inputs come from published market-microstructure studies and the training data, and the calm-day flow kept when quoting defensively (0) is the team's own assumption (docs/assumptions_and_deviations.md).

## 6. Next steps before the final presentation

TEAM TO WRITE. Candidates: how sensitive the ranking is to the two weakest P&L inputs (calm-day flow
kept, inventory kept); regime personas; one-time scoring of the frozen test period.

---

Running the work: the dashboard instructions are in [dashboard/README.md](dashboard/README.md), and the full
repository guide is in [docs/reproduce.md](docs/reproduce.md).
