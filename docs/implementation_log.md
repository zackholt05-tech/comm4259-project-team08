# Implementation record

Plan: docs/project_plan.md (approved October 16, 2026).

- Setup: the workspace is a new project without an existing Git repository or
  shared branch. The approved bootstrap-main workflow authorizes initialization
  in place; an additional worktree would add no isolation benefit.
- Pre-flight: acquisition produces lagged aligned observations; features preserve
  the SPX calendar; targets expose explicit window dates; models receive only the
  15 named causal predictors. Precomputed regime labels are never reused in CV.
- Tasks: environment/tests; acquisition; features/splits; models/costs; reports/docs;
  local verification; private GitHub/CI/issues/protection; independent final review.
- Core: 11 feature/target/split/data tests failed before implementation, then passed.
  Seven pipeline/cost/workflow tests failed before implementation, then passed.
  Cached acquisition/provenance and notebook/archive checks were added the same way.
  Local make check passed 24 offline tests and Ruff before the final review.
- Live commands: make data, features, and baseline completed on October 16, 2026.
  Data: 9,266 SPX sessions. Modeling: 9,007 labeled rows, 18 columns including date.
  All six notebooks executed into reports; source notebooks stayed output-free.
- Ruling: README uses explicit conda-forge environment creation followed by the
  pinned pip lock, rather than relying on conda env create alone. Anaconda's local
  ToS plugin checked configured defaults even with nodefaults in environment.yml.
  The explicit --override-channels creation succeeded without accepting terms or
  modifying global settings. Cost if wrong: teammates use the documented portable
  Python commands after creating a standard Python 3.12 conda environment.
- Independent review: no default-path feature/target/CV leakage found. Four
  important provenance/reproduction findings were fixed with regressions:
  instrument-identity cache checking; coherent report/model/output generations;
  source/runtime freezing before test-ledger acquisition; portable appendix cache
  pointer plus Makefile/tests. The regression run failed six cases before fixes
  and the full suite passed 29/29 afterward. No minor findings were deferred.
- Re-ran make data/features/baseline from the immutable cache after fixes. All
  validation numbers exactly matched the original JSON. Report provenance passed.
- GitHub: private repository created and pushed; two milestones and 19 labeled,
  unassigned issues created (four initial implementation tasks closed). Hosted
  jobs failed before any steps due to the owner's billing/spending-limit status.
  The user was asked to resolve that setting or accept the documented blocker.
  No billing, owner, visibility, target or split settings were changed.
- Final GitHub limitation: the main-protection API returned HTTP 403 requiring
  GitHub Pro or a public repository. Neither change was made. The manual one-review
  PR convention remains in force. The updated-code CI run was again blocked before
  any steps by account billing/spending-limit status, not a test failure.
- Final artifacts: all six notebook copies executed after provenance fixes; source
  outputs remained clean. Appendix file checksums were verified and the real test
  scoring ledger does not exist. Model performance remains validation-only.
