# Approved project plan

Approved October 16, 2026. Owner: zackholt05-tech. Private repository:
comm4259-team8-volatility. Implement the supplied proposal and chat brief.

1. Build a Python 3.12 Anaconda environment, fully pinned dependencies, an installable
   src package, offline tests, and cross-platform reproduction commands.
2. Cache Yahoo (^GSPC Close/Volume, ^VIX, DX-Y.NYB) and public FRED CSVs
   (DGS10, T10Y2Y, BAA10Y, DFF, DCOILWTICO), 1990-01-02 to latest completed
   session. Audit XNYS coverage, cache hashes, dates, missingness and filling.
3. Use a 4 p.m. ET cutoff: prior-session VIX/USD and two-session-delayed FRED
   inputs. These publication delays are conservative classroom assumptions;
   current-vintage CSVs do not reconstruct historical releases or revisions.
4. Construct the 15 specified predictors. Oil uses bounded symmetric five-session
   change. Preserve negative oil; never take its logarithm. Exclude rolling warm-up.
5. Primary target: sample standard deviation of the next 20 log returns times
   sqrt(252), strictly above training-only 75th percentile. Backup: any of the next
   20 closes <=95% of today's close. Missing forward windows stay unlabeled.
6. Train 1990–2014, validate 2015–2019, test 2020–present. Purge final 20 origin
   sessions from train/validation. Check actual label-window dates at every boundary.
7. Fit imputation, scaling, KMeans/GMM and all thresholds on training data only.
   Search k=2..6 using silhouette/elbow and BIC. KMeans supplies nominal regime.
   Regime profiles use train only. Every CV fold refits preprocessing, selects k,
   and constructs its own training-derived target cutoff.
8. Run fixed logistic baseline and validation metrics. Scaffold tree, RF, MLP and
   purged expanding CV; LSTM remains a dependency-free stub. Derive probability
   and VIX thresholds on training OOF coverage. Costs TP=1 FP=1 FN=10 TN=0 are
   hypothetical normalized assumptions. Full tuning comes later.
9. Lock final test performance behind a frozen artifact manifest and once-only
   scoring ledger. Baseline, notebook and CI commands never score the real test.
10. Source notebooks 01 business, 02 data, 03 preparation, 04 descriptive,
    05 predictive, 06 evaluation import src. Strip outputs in Git. Export executed
    copies and a reproducible appendix ZIP with cached data and metadata.
11. Push private GitHub main, run CI, then enable one-review protection if supported.
    Create labeled CRISP-DM issues and Nov 23 / Dec 2 milestones. Leave issues
    unassigned; teammates choose and cross-review workstreams.

Acceptance: make data, make features, make baseline, make check; real acquisition
counts and validation metrics; private repo pushed and GitHub CI green. Never
invent results. No paid sources, public visibility, target or split changes without
explicit approval. Professor approval of external data remains unconfirmed.
