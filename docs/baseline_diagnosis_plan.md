# Baseline diagnosis implementation plan

Approved October 16, 2026; issue #11. Diagnose the existing logistic probabilities,
calibration, cost threshold and temporal stability without fitting a remedy.

1. Preserve the original artifacts; verify provenance, fold dates, fold-local
   labels, threshold selection and recorded validation metrics.
2. Summarize every OOF fold, pooled OOF, validation and validation years, including
   probability quantiles, ROC AUC/AP, Brier/log loss and training-prevalence
   references. Use ten fixed equal-width reliability bins and show empty bins.
3. Reconstruct cost curves and outcome contributions. Compare the stored threshold
   with fixed 0.1/0.5 references; never optimize on validation. Explain 9 FN - TN.
4. Evaluate expanding OOF-prefix thresholds on the next chronological fold.
   Compare hypothetical FN=2/5/10/20 scenarios with all thresholds selected on OOF.
5. Add a cached-only CLI/Make command, checksummed JSON/CSV/figures, a thin notebook
   integration and an evidence-based findings document.
6. Verify offline edge cases, artifact consistency, chronological containment,
   validation independence, no fitting/network/test scoring and no baseline writes.

The existing source fingerprint changes when diagnostic code is added. Preserve
reference artifacts before edits, regenerate unchanged features/baseline once from
the same cached snapshot, and require identical dates/labels/folds/thresholds and
probabilities within rtol=1e-10, atol=1e-12. Investigate discrepancies.

Targets, splits, purge rules, predictors, parameters and configured costs stay
fixed. No new data pull, fitted calibrator, IID intervals or final test evaluation.
Acceptance: Ruff/offline pytest, executed evaluation notebook, reproducible report
and an issue-linked PR awaiting one teammate review. Hosted CI remains blocked.
