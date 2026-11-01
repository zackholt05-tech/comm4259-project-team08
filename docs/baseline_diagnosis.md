# Why the logistic baseline quotes defensively every day

Measured on the frozen October 16, 2026 snapshot. This diagnosis uses training OOF
and validation only. It fits no calibrator and does not change the baseline policy.

## Proven mechanical causes

The saved training-selected threshold is **0.003779110438714189**, the lowest OOF
probability. Its originating observation is August 8, 2002, an actual event under
fold 1's training-derived definition. The minimum validation probability is
**0.0042294973196291335**. With the implemented `probability >= threshold` rule,
every validation observation therefore triggers defensive quoting.

Threshold optimization is behaving as specified. With hypothetical TP=FP=1,
FN=10 and TN=0, always-defensive costs one unit per daily decision. Relative to
that policy, making some decisions normal changes total cost by **9 FN - TN**:
each missed event adds nine units and each correctly normal day saves one.
No selective threshold among the original OOF candidates beats always-defensive.
The least-cost selective candidate costs **1.001812689**, versus **1.000000000**:
it misses one event and saves no normal days. Constant policies and the documented
higher-threshold tie break were included in the reconstruction.

| Threshold/policy | OOF assumed mean cost | Validation assumed mean cost | Validation defensive share |
|---|---:|---:|---:|
| Stored training threshold | 1.000000 | 1.000000 | 100.0000% |
| Fixed diagnostic 0.1 | 1.535750 | 0.970113 | 39.6607% |
| Fixed diagnostic 0.5 | 2.242699 | 1.260097 | 12.1163% |
| Existing training-selected VIX rule | 0.812689 | 0.926494 | 36.1066% |

At 0.1, OOF decisions produce 432 false negatives and 1,228 true negatives:
`9*432 - 1228 = 2660` additional total cost units over always-defensive. On
validation the corresponding counts are 71 and 676, giving `9*71 - 676 = -37`.
The 0.1 comparison was specified before analysis, not chosen by minimizing
validation cost. Its theoretical justification assumes accurately calibrated
probabilities for the relevant event; it is not an approved replacement policy.

## Supported contributors

Historical event definitions and probability errors vary substantially:

| OOF fold | Held-out origins | Annualized volatility cutoff | Event share | Mean probability | Brier | Log loss |
|---|---|---:|---:|---:|---:|---:|
| 0 | 1994-10-21–1998-09-25 | 0.124902 | 44.6123% | 64.1450% | 0.201656 | 0.597685 |
| 1 | 1998-10-26–2002-10-08 | 0.140866 | 89.1239% | 29.9288% | 0.506991 | 1.744222 |
| 2 | 2002-11-06–2006-10-16 | 0.182169 | 9.8691% | 16.2534% | 0.032048 | 0.155390 |
| 3 | 2006-11-14–2010-10-25 | 0.172833 | 60.1208% | 47.3270% | 0.198440 | 0.644818 |
| 4 | 2010-11-23–2014-11-03 | 0.191950 | 11.1782% | 24.4130% | 0.086160 | 0.284298 |

Each fold has 993 held-out origins; training event shares are approximately 25%.
The pooled OOF event share is **42.9809%**, not the training-period quartile share.
Its calibration therefore combines different historical event definitions and
market periods. It must not be described as calibration for a single fixed event.

Fold 1 is particularly influential. Its lowest probability bin contains **385**
observations, with mean predicted risk **3.6574%** but observed event share
**89.6104%**. At threshold 0.1, this fold contributes **+3,065** cost units versus
always-defensive; other folds together contribute **−405**, leaving the pooled
increase of **+2,660**. This identifies a contribution to the optimization objective,
not a causal explanation of why the classifier misestimated those probabilities.

Chronological transfer reinforces the instability finding. Using fold 0 alone
selects threshold **0.336118**. Applied to fold 1, it misses **520** events and costs
**5.623364** per decision. Once fold 1 joins the calibration history, the selected
threshold becomes **0.003779** and remains there through all subsequent prefixes.
All prefix label windows end before the next evaluated fold begins.

Validation probability quality is more nuanced than the degenerate actions:

- Mean probability **17.5791%**, versus observed event share **18.1745%**.
- ROC AUC **0.732592** and average precision **0.480150** show ranking information.
- Brier **0.128408** and log loss **0.443822**, versus **0.153384** and **0.487379**
  for the constant full-training-prevalence reference.
- In the lowest probability bin, mean prediction is **4.0045%** and event share
  **9.5047%**, across **747** daily origins.
- Annual averages conceal variation: 2018 mean probability is **23.9065%** versus
  event share **43.4263%**; 2017 contains no positive events, so its ROC AUC/AP are
  explicitly undefined rather than filled with a number.

Brier/log loss reflect discrimination and uncertainty as well as calibration.
Their improvement over a constant reference does not establish good calibration.

## Hypothetical cost sensitivity

All scenario thresholds use training OOF predictions and labels; TP=FP=1, TN=0.
The configured FN=10 matrix remains unchanged.

| FN assumption | Training-selected threshold | Training selection cost | Validation cost | Validation defensive share |
|---|---:|---:|---:|---:|
| 2 | 0.432710 | 0.698691 | 0.351373 | 14.1357% |
| 5 | 0.003779 | 1.000000 | 1.000000 | 100.0000% |
| 10 | 0.003779 | 1.000000 | 1.000000 | 100.0000% |
| 20 | 0.003779 | 1.000000 | 1.000000 | 100.0000% |

Costs under different matrices are different objectives and should not be compared
as if they measured the same benefit. These scenarios do not justify changing
business assumptions to obtain a more attractive model result.

## Remaining hypotheses and recommended next experiment

The evidence supports a combination of costly low-score missed events, temporal
probability errors and heterogeneous fold-local target cutoffs. It does not isolate
how much comes from changing target definitions, feature relationships, training
coverage or model specification. Similar aggregate probability means can conceal
large conditional errors. Calibration alone is not established as a remedy.

The next experiment should compare the unchanged baseline with a separately
reviewed chronological calibration design, trained entirely within the training
period and assessed on forward-held-out training observations before validation.
Its design must explicitly address the differing fold event definitions. First
justify the business cost ratio independently of model scores. Preserve the current
baseline as a comparator and keep final test performance reserved for the frozen
comparison. No such remedy is implemented by this diagnosis.

## Reproduction and evidence

Run `make data`, `make features`, `make baseline`, `make diagnose-baseline`, then
`make notebooks` in the pinned environment. The data command reuses the frozen
snapshot; do not refresh to reproduce these numbers. Portable equivalents are in
the README. The diagnostic command verifies recorded metrics and labels, writes
seven CSV tables and four figures, and binds them to the exact baseline through
`reports/metrics/baseline_diagnostics_manifest.json`. The evaluation notebook checks
that manifest before display. Generated artifacts remain outside Git.

The implementation preserved the original run, then rebuilt features/baseline
under the new source fingerprint. Dates, labels, fold choices, thresholds, modeling
data and split audit matched exactly; maximum absolute probability difference was
**0.0** for both OOF and validation. The original baseline run SHA-256 is
`04dd7533138af4db93e69322e16d21a5ce6d9589245583287655f14419b746d2`.
Dataset SHA-256 remains
`0e0bcf0d565382764cef5ce7f35409e99b77cfa6859f95604663f15b8183ad10`.

Costs are hypothetical normalized units, not market-maker P&L. Twenty-session
outcomes overlap, so daily origins are not independent crises; no IID confidence
intervals are reported. Current-vintage FRED timing limitations still apply.
