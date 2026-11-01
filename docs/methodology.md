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
event rates and original-unit feature medians. Persona interpretation is deferred.

The logistic baseline uses L2 regularization, C=1, lbfgs, max_iter=2000, no class
weighting. Append a one-hot encoding of KMeans membership to standardized inputs.
Tree, random forest and MLP factories/grids are available for later purged tuning.
MLP internal random early stopping is disabled; temporal validation is external.
LSTM needs a separately reviewed sequence design and has no installed framework.

## Decisions and metrics

Use purged training OOF predictions and their fold-local labels to choose a
probability threshold. Search observed scores plus all-normal/all-defensive
endpoints; minimize empirical daily outcome cost and prefer the higher threshold
on ties. Fit the VIX-level threshold on the same OOF temporal coverage. Fit final
logistic on the full outer training period, using its full-training target cutoff.
This method's OOF labels vary with each fold's historical cutoff; that is recorded
in the fold audit rather than silently using a future full-training cutoff.

Default TP=1, FP=1, FN=10, TN=0 costs are hypothetical normalized daily decision
costs. Summing them does not establish actual spread revenue, loss avoidance or
client P&L. Labels overlap across days and should not be counted as independent
20-day crises. Later work must test cost sensitivity and a stated hypothetical
profit model.

Report validation recall, precision, F1, ROC AUC, trapezoidal precision-recall AUC,
average precision, confusion matrices [TN FP; FN TP], cost and defensive fraction.
Undefined single-class AUCs are null; zero-division conventions are listed. AP is
reported separately because trapezoidal interpolation can give constant-score
benchmarks a misleading PR area. Permutation importance scores validation AP
through the complete pipeline; correlations limit causal interpretation.

Later select models on validation cost, ties by AP. Do not change costs/targets or
model selection after viewing test performance. Final scoring requires frozen
dataset/audit/configuration/dependency/model hashes and a once-only ledger;
routine notebooks and CI do not score it. Report even an unsuccessful comparison.

Executable source hashes and actual Python/numerical package versions are bound
to feature/model runs and the frozen evaluation. Report stages verify those plus
the checksums of metrics, predictions, importance, feature summaries and regime
diagnostics before executing notebooks or packaging. A current source/runtime
change requires fresh feature and baseline runs. The appendix includes its exact
raw-snapshot pointer and the Makefile/tests needed for offline reproduction.

## Saved-baseline diagnostics

The diagnosis command verifies saved dates, fold-local cutoffs/labels, window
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
