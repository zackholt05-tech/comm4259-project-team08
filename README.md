# Predicting High-Volatility Regimes to Guide Market-Maker Quoting

**COMM 4259 Team 08:** Zackary Holt, Antranig Kasbarian, Armen Boghosian, Vishal Sreedevi, Patrick Wuensch

> **Status: scaffold for the team.** The course requires this memo to be the team's own writing.
> Replace every "TEAM TO WRITE" block with your prose (about 1,000 words, two pages at most), then
> delete this note and the "Evidence" bullets. Every number in the Evidence bullets was produced by
> the code on 2026-11-23 with the **placeholder P&L values**; if the team changes `config.yaml →
> pnl.scenarios`, rerun `make all` and `make notebooks` and update the numbers from the dashboard.

**MEMORANDUM**

**TO:** Jingjing Li, Associate Professor of Commerce
**FROM:** Team 8
**DATE:** November 23, 2026
**SUBJECT:** Milestone 2 progress: predicting high-volatility regimes for market-maker quoting

## 1. Bottom line up front

TEAM TO WRITE (3–4 sentences): the business problem, the preliminary result, the preliminary recommendation.

Evidence (validation 2015–2019, medium P&L scenario, Dashboard tab 3):
- Best model (random forest): $182/day; VIX rule: $210/day;
  always defensive: $182/day; always normal: -$136/day.
- The random forest's training-chosen threshold (0.0172) makes it defensive on 100% of validation days.

## 2. Business problem and success criteria

TEAM TO WRITE: the client, the daily normal-vs-defensive decision, the data mining and business success
criteria (from the proposal), and the cost matrix below in your own words.

Evidence: daily P&L per outcome = spread revenue (volume × spread) minus inventory × adverse move
(Notebook section a; Dashboard tab 3, "P&L per day for each outcome"). Medium-scenario placeholders:

| | Calm | High volatility |
|---|---|---|
| Normal quoting | TN $1,500 | FN -$7,500 |
| Defensive quoting | FP $1,000 | TP -$3,500 |

## 3. The data

TEAM TO WRITE: source, size, target variable, and the main quality issues.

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
- Validation expected daily P&L by scenario (Dashboard tab 3; Notebook e):
  - **low** (break-even p* = 0.250): logistic $856, decision_tree $844, random_forest $837, mlp $656, vix_rule $857, always normal $773, always defensive $637
  - **medium** (break-even p* = 0.111): logistic $163, decision_tree $141, random_forest $182, mlp $193, vix_rule $210, always normal -$136, always defensive $182
  - **high** (break-even p* = 0.053): logistic -$786, decision_tree -$727, random_forest -$727, mlp -$727, vix_rule -$929, always normal -$1,953, always defensive -$727
- Ranking quality, validation ROC AUC: logistic regression 0.736, decision tree 0.667, random forest 0.753, MLP 0.738, VIX rule 0.745 (VIX rule uses the VIX level as the score).
- Validation was used to choose the best model and to report results; the 2020–present test period
  remains untouched for the final presentation.

## 5. What we checked

[TO FILL after section (f) runs: Section (f) of the notebook recomputes three numbers from the saved results — (1) ___, (2) ___, (3) ___ — and all three [matched / did not match] the dashboard.] AI (Claude) helped with the code, notebook and dashboard; the decision table, findings, regime personas and memo are the team's own writing, and the verification in section (f) will be too. AI_USE_LOG.md records four sessions and what the AI got wrong or added. Two examples show the checking: the AI's first model run crashed on NaN values and its generated notebook failed 8 Ruff checks, both fixed before any result was used; and the AI itself flagged that the MLP only "won" by quoting defensively almost every day, a recommendation we accepted. All reported results still use placeholder P&L values the AI chose, pending the team's agreed values.

## 6. Next steps before the final presentation

TEAM TO WRITE. Candidates: final P&L values with business justification; why thresholds chosen on
training data collapse toward "always defensive" (calibration over time); regime personas; one-time
scoring of the frozen test period.

---

Running the work: the dashboard instructions are in [dashboard/README.md](dashboard/README.md), and the full
repository guide is in [docs/reproduce.md](docs/reproduce.md).
