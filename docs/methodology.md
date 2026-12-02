# Methodology

## Data and information timing

Daily SPX close and volume define the calendar from 1990-01-02. Acquisition checks
the calendar against exchange_calendars' XNYS sessions and stops if SPX coverage is
incomplete. Yahoo requests use explicit inclusive start and exclusive end bounds,
daily intervals, and auto_adjust=False. The data command determines the latest
completed session from the XNYS close schedule. Provider responses, retrieval
times, checksums, returned ranges, missing counts, and library versions are cached.

FRED public CSVs are aligned to SPX dates, forward-filled for at most five
consecutive missing sessions, then shifted two sessions. The first five missing
observations of a longer gap may be filled causally; later observations remain NA.
Yahoo VIX and USD do not receive forward fills and are shifted one SPX session.
Two-session FRED delays are conservative classroom assumptions. Historical release
times and revised vintages are not reconstructed, so this is a lagged current-vintage
prototype rather than proof of a historically implementable trading strategy.

No pre-1990 data is used to eliminate the initial 199-session rolling warm-up.
Residual predictor missingness is preserved for train-only median imputation;
an entirely missing training predictor stops fitting. Structural rolling warm-up
and missing labels are never imputed.

## Targets and chronological evaluation

For day t, forward volatility is std(log(C[s]/C[s−1]) for s=t+1..t+20), ddof=1,
times sqrt(252). Fit its 75th percentile on training origin rows after warm-up and
purging, using linear interpolation. Label 1 strictly above that value. The backup
label checks min(C[t+1..t+20])<=0.95C[t]. The newest 20 origins have no complete
label and are excluded from classification.

Nominal periods remain train 1990–2014, validation 2015–2019, test 2020–present.
Remove the final 20 origin sessions before each outer boundary. Price observations
in purge periods remain available for legitimate trailing features and forward
outcomes that finish inside the nominal period. Explicit Label_End checks prevent
cross-boundary outcomes. The target/audit fields and Date are excluded by the
predictor allowlist.

Five expanding CV folds use TimeSeriesSplit(gap=20). Training origins whose
outcomes reach the held-out period are removed, and the held-out tail is removed
when its outcome would extend beyond the fold's end. Each fold derives its own
training-only target cutoff and uses it for both training and held-out labels.
Each fold also fits its own medians, scaling, KMeans k selection, encoder and
classifier. Full-training cluster assignments never enter CV.

## Regimes and models

Standardize the 15 median-imputed predictors on training only. Search KMeans
k=2..6 using n_init=10, random_state=42 and a deterministic training silhouette
sample of at most 2,000 rows. Highest silhouette wins, ties smaller k. Report
inertia/elbow alongside silhouette rather than inventing an automatic elbow.
Diagonal-covariance GMM searches k=2..6, n_init=3, max_iter=500, reg_covar=1e-6;
minimum training BIC wins, ties smaller k. Training profile tables report counts,
event rates and original-unit feature medians. The GMM regimes are descriptive:
the team named them (`docs/regime_personas.csv`, shown on the dashboard's regimes
tab), and they are not model inputs. BIC was still falling at k=6, the top of the
grid, so six is the largest size tried rather than a proven optimum.

Every classifier is one pipeline fitted on the relevant training rows only:
training-median imputation, standardization, a KMeans regime label selected inside
that fit (above), a one-hot encoding of the label, then the classifier. The KMeans
regime is therefore refit in every CV fold and in the final fit; its cluster numbers
do not correspond to the GMM persona regimes.

Four classifiers are compared: logistic regression (L2, lbfgs, max_iter=2000, no
class weighting), a decision tree, a random forest (300 trees) and an MLP. Each grid
point in `config.yaml → models.tuning` gets out-of-fold predictions from the purged
expanding CV above, and the point with the highest fold-mean average precision is
kept (ties keep the earlier grid point). Tuning never sees validation rows. MLP
internal random early stopping is disabled; temporal validation is external. LSTM
needs a separately reviewed sequence design and is not implemented.

The tuned logistic pipeline's intercept and coefficients are exported in model input
order. Numeric coefficients are changes in log-odds per one training standard
deviation (population SD of the median-imputed training values); because every
KMeans regime has an indicator and the model has an intercept, regime coefficients
are identified only as differences. The export rebuilds the pipeline's decision
scores from the table and stops on any mismatch. Coefficients are L2-shrunk and
carry no standard errors; they describe the fitted model, not causes.

## Decisions and metrics

Each prediction outcome has a modeled daily P&L in USD (`config.yaml → pnl.scenarios`,
low/medium/high): spread revenue (volume × half-spread) minus inventory × adverse
move, where defensive quoting keeps a state-dependent share of the flow at a wider
spread and carries a fraction of the inventory. The inputs are team assumptions from
published studies and training data, not observed desk P&L; sources and limits are
in `assumptions_and_deviations.md`. `pnl.break_even_probability` gives the economic
break-even event probability of each scenario.

For every scenario, each model's probability threshold and the VIX-level threshold
maximize expected daily P&L on the purged training OOF predictions and their
fold-local labels. Search observed scores plus all-normal/all-defensive endpoints and
prefer the higher threshold on ties. Each OOF fold's labels use that fold's own
training cutoff; that is recorded in the fold audit rather than silently using a
future full-training cutoff. The final models are refit on the full outer training
period with its full-training cutoff.

On validation (2015-2019), the selected model is the candidate (logistic regression,
decision tree, random forest) with the highest expected daily P&L in the medium
scenario, ties broken by average precision. The MLP is adopted only if it beats that
candidate; the team judged its gate not met after the first run
(`models.mlp_gate_override`), and the mechanical result is still reported. Always
normal, always defensive and the training-calibrated VIX rule are benchmarks. Labels
overlap across days and should not be counted as independent 20-day crises.

Report validation recall, precision, ROC AUC, average precision, confusion counts
[TN FP; FN TP], defensive rate and expected daily P&L per scenario. Undefined
single-class AUCs are null; zero-division conventions are listed. Permutation
importance scores validation AP through the complete selected pipeline; correlations
limit causal interpretation. A robustness grid re-chooses thresholds on training
data for alternative values of the two weakest P&L inputs (calm-day flow kept,
inventory kept); it is a check, not a way to choose inputs.

The legacy `baseline` command keeps the original untuned logistic model with
hypothetical normalized costs TP=1, FP=1, FN=10, TN=0. Those costs do not establish
spread revenue, loss avoidance or client P&L, and they are not used for model
selection; the baseline remains for the diagnostics below and the legacy freeze.

## Uncertainty of the validation comparisons

Neighbouring daily outcomes share most of their 20-session label window, so the 95%
intervals use a paired circular block bootstrap rather than IID resampling. The daily
P&L difference between the selected model and a benchmark (VIX rule, always normal,
random forest; every scenario), or both rankers' scores for a ROC AUC difference
(random forest, VIX level), is resampled in runs of consecutive validation sessions
read as a loop; both sides are always scored on the same resampled dates. Blocks of
20 sessions (the label horizon) are primary and 40 and 60 are sensitivity checks;
10,000 resamples per block length with the project seed; the interval is the 2.5th
to 97.5th percentile of the resampled means (linear interpolation). Models,
thresholds and P&L inputs stay fixed, so the intervals cover sampling of validation
sessions only. They do not cover model selection on validation (the selected model's
gaps lean optimistic), refitting, re-thresholding, P&L-input uncertainty or
FRED-vintage effects. Rows outside the validation window are rejected.

## Final test evaluation

Do not change costs, targets, splits, models or thresholds after viewing test
performance, and report even an unsuccessful comparison. Final scoring requires
frozen snapshot/dataset/audit/configuration/dependency/source/runtime/model hashes and
a once-only ledger shared by every scoring path; routine commands do not score the
test. The tuned evaluation freezes the selected model and the VIX rule at their
training-OOF thresholds for every P&L scenario and reports missed warnings, false
alarms, modeled daily P&L and the same block-bootstrap interval for the
model-minus-VIX gap on the test dates (`final_test.py`; procedure in `reproduce.md`).
The legacy path scores only the baseline under the normalized costs.

Executable source hashes and actual Python/numerical package versions are bound
to feature/model runs and the frozen evaluation. Report stages verify those plus
the checksums of metrics, predictions, importance, feature summaries and regime
diagnostics before executing notebooks or packaging. A current source/runtime
change requires fresh feature and model runs. The appendix includes its exact
raw-snapshot pointer and the Makefile/tests needed for offline reproduction.

## Saved-baseline diagnostics

This section applies to the legacy baseline (normalized FN=10 costs) only. The
diagnosis command verifies saved dates, fold-local cutoffs/labels, window
containment, selected thresholds, decisions and validation metrics before analysis.
It never fits an estimator. Ten equal-width probability bins are fixed in advance:
[left, right), with 1 included in the last bin; empty bins have missing rates.
Binary log loss uses scikit-learn's float64 epsilon clipping. ROC AUC/AP are
undefined for single-class subsets; Brier/log loss remain defined. Both probability
scores reflect discrimination and uncertainty as well as calibration. Reliability
diagrams and counts therefore accompany them.

The constant-probability reference uses each fold's own training-label prevalence,
or full-training prevalence for validation and its years. The pooled reference is
the corresponding row-wise mixture, not the observed pooled OOF prevalence.
Fold-local event cutoffs remain unchanged and visible. Pooled OOF reliability is
a mixture of event definitions, not calibration for one fixed event.

Cost curves use the original training candidate thresholds plus predefined 0.1/0.5
references. The same grid is evaluated descriptively on validation; no validation
minimum is selected. With default costs, always-defensive total cost equals N;
switching some decisions to normal changes it by 9 FN - TN. The theoretical 0.1
threshold assumes accurate probabilities for the relevant event and cost matrix;
it is not a fitted replacement policy.

Expanding OOF prefixes supply thresholds for the next fold only after all prefix
label windows end. These transfers retain each next fold's historical cutoff.
FN=2/5/10/20 scenarios hold TP=FP=1 and TN=0, select on training OOF and evaluate
validation without changing configured costs. Training selection costs are
optimistic descriptions of that selection sample. No IID intervals, P&L or causal
attribution to calibration alone is claimed. All diagnostic tables and figures
have their own checksummed manifest bound to the exact baseline run.
