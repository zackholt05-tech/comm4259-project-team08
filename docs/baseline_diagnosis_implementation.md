# Baseline diagnosis implementation record

Plan: baseline_diagnosis_plan.md; approved user specification in this session.

- Setup: isolated worktree on evaluation/11-baseline-diagnosis, base 10e8a9f.
- Original artifacts copied into ignored artifacts/baseline_reference before edits.
- Baseline verification: 29 offline tests passed before implementation.
- Pre-flight: diagnostic math feeds report assembly; validated saved predictions
  feed all analyses; report hashes feed notebook display. No conflicting interfaces.
- Tasks: (1) diagnostic math/tests; (2) evidence/report/CLI integration/tests;
  (3) unchanged-baseline reproduction, measured findings, notebooks, review and PR.
- Task 1 complete: 9 math/edge-case tests observed RED (missing module), then GREEN.
- Task 2 complete: artifact/report/CLI tests observed RED, then GREEN; full suite
  48 passed, Ruff clean. Existing analyzed-fixture setup moved to conftest for reuse.
- Task 3 reproduction: identical modeling/audit data, labels, fold choices,
  thresholds and validation metrics. OOF/validation probability max difference 0.0.
  Original artifacts remain in the original checkout and the ignored reference copy.
- Measured findings distinguish arithmetic/optimization facts from calibration and
  nonstationarity hypotheses. No fitted remedy, target/split/cost change or test score.
- Final independent review: no Critical findings; verifier gap for missing/reversed
  windows reproduced with rebound audit/provenance hashes. Four corruption cases
  observed RED, then fixed with nonmissing ordered contained-window checks.
- Final ruling: regrade the misleading reproduction-verification flag as Important:
  a fresh baseline without a preserved reference must not claim that comparison.
  Rename it to baseline_evidence_verified (integration test observed RED). This
  changes an unreleased diagnostic JSON field; no existing public API depends on it.
  The actual original-versus-rebuilt comparison remains separate and documented.
- Review fixes change the package fingerprint, so unchanged features/baseline must
  be regenerated again from the same cache before reporting, retaining strict
  source guards and comparing again with the original preserved run.
- Final fixes verified: four window-corruption regressions RED→GREEN; accurate
  evidence-verification output regression RED→GREEN. Full Ruff and 52/52 offline
  tests passed. No declined-to-judge behaviors or deferred minor findings remain.
- Independent reviewer also verified all measured claims and the exact original
  comparison; it did not count as the required human teammate approval.
