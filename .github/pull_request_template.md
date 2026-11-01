## Change and purpose

Describe the problem, resulting behavior, and related issue.

## Validation

- [ ] Ruff and offline pytest pass.
- [ ] Source notebooks have no outputs; generated results are reproducible.
- [ ] Features use only information available by the prediction cutoff.
- [ ] Preprocessing, clusters, and thresholds fit train only (each CV fold too).
- [ ] Label windows respect outer/CV boundaries; real test scoring stays locked.
- [ ] Assumptions, data changes, and measured findings are documented.
- [ ] One teammate has reviewed the change before merging.
