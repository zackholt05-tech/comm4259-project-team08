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
