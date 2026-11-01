"""Artifact-producing workflows shared by CLI and thin notebooks."""

from pathlib import Path

import joblib
import numpy as np
import pandas as pd

from team8_volatility.config import config_hash, write_json
from team8_volatility.data.cache import sha256
from team8_volatility.features import FEATURES, build_features
from team8_volatility.provenance import runtime_fingerprint, source_fingerprint
from team8_volatility.regimes import RegimeTransformer, fit_gmm, profile_regimes
from team8_volatility.splits import assign_splits
from team8_volatility.targets import fit_target_threshold, forward_outcomes, label_events


def prepare_dataset(aligned: pd.DataFrame, config: dict, root: Path):
    features = build_features(aligned)
    outcomes = forward_outcomes(
        aligned["SPX_Close"], horizon=config["target"]["horizon"],
        annualization=config["target"]["annualization"], ddof=config["target"]["ddof"],
        stress_fraction=config["target"]["stress_fraction"],
    )
    splits = assign_splits(aligned.index, **config["splits"])
    warmup = np.arange(len(aligned)) < 199
    complete = outcomes["Forward_Vol"].notna()
    eligible = ~warmup & (splits != "purge") & complete
    train_index = aligned.index[eligible & (splits == "train")]
    if len(train_index) == 0:
        raise ValueError("No eligible training rows")
    cutoff = fit_target_threshold(outcomes, train_index, config["target"]["quantile"])
    target = label_events(outcomes["Forward_Vol"], cutoff)
    x_train = features.loc[train_index, FEATURES]
    regimes = RegimeTransformer(
        candidates=config["regimes"]["candidates"], n_init=config["regimes"]["n_init"],
        silhouette_sample=config["regimes"]["silhouette_sample"], seed=config["project"]["seed"],
    ).fit(x_train)
    gmm, gmm_diagnostics = fit_gmm(x_train, regimes, config)
    modeling = features.loc[eligible].copy()
    modeling["Regime_Cluster"] = pd.Categorical(regimes.transform(modeling)[:, -1].astype(int))
    modeling["High_Vol_Event"] = target.loc[eligible].astype("Int8")
    audit = outcomes.loc[eligible].join(splits)
    for period, boundary in (("train", config["splits"]["validation_start"]),
                             ("validation", config["splits"]["test_start"])):
        if (audit.loc[audit["Split"] == period, "Label_End"] >= pd.Timestamp(boundary)).any():
            raise ValueError(f"Label windows cross {period} boundary")
    processed, artifacts, tables = root / "data/prepared", root / "artifacts", root / "reports/tables"
    for folder in (processed, artifacts, tables):
        folder.mkdir(parents=True, exist_ok=True)
    modeling.to_parquet(processed / "modeling.parquet")
    audit.to_parquet(processed / "audit.parquet")
    features.loc[~warmup & ~complete].to_parquet(processed / "latest_features.parquet")
    joblib.dump(regimes, artifacts / "regimes.joblib")
    joblib.dump({"preprocessor": regimes, "gmm": gmm}, artifacts / "gmm.joblib")
    regimes.diagnostics_.to_csv(tables / "kmeans_selection.csv", index=False)
    gmm_diagnostics.to_csv(tables / "gmm_selection.csv", index=False)
    profile_regimes(x_train, regimes.transform(x_train)[:, -1], target.loc[train_index]).to_csv(tables / "kmeans_profiles_train.csv")
    profile_regimes(x_train, gmm.predict(regimes.standardized(x_train)), target.loc[train_index]).to_csv(tables / "gmm_profiles_train.csv")
    summary = {
        "rows": len(modeling), "columns_including_date": len(modeling.columns) + 1,
        "date_start": str(modeling.index.min().date()), "date_end": str(modeling.index.max().date()),
        "training_volatility_cutoff": cutoff,
        "cutoff_fit_start": str(train_index.min().date()), "cutoff_fit_end": str(train_index.max().date()),
        "selected_kmeans_k": regimes.selected_k_, "selected_gmm_k": gmm.n_components,
        "excluded": {"warmup": int(warmup.sum()), "purge": int((~warmup & (splits == "purge")).sum()),
                     "incomplete_label": int((~warmup & (splits != "purge") & ~complete).sum())},
        "splits": {},
        "predictor_missing": modeling.loc[:, FEATURES].isna().sum().astype(int).to_dict(),
    }
    for period in ("train", "validation", "test"):
        rows = audit.index[audit["Split"] == period]
        if len(rows) == 0:
            raise ValueError(f"No eligible {period} rows")
        y = target.loc[rows]
        summary["splits"][period] = {
            "rows": len(rows), "start": str(rows.min().date()), "end": str(rows.max().date()),
            "positives": int(y.sum()), "positive_rate": float(y.mean()),
        }
    write_json(root / "reports/metrics/features_summary.json", summary)
    write_json(processed / "feature_provenance.json", {
        "config_sha256": config_hash(config),
        "modeling_sha256": sha256(processed / "modeling.parquet"),
        "audit_sha256": sha256(processed / "audit.parquet"),
        "aligned_sha256": sha256(processed / "aligned.parquet") if (processed / "aligned.parquet").exists() else None,
        "source_sha256": source_fingerprint(), "runtime": runtime_fingerprint(),
        "artifacts": {path.relative_to(root).as_posix(): sha256(path) for path in (
            root / "reports/metrics/features_summary.json", artifacts / "regimes.joblib",
            artifacts / "gmm.joblib", tables / "kmeans_selection.csv", tables / "gmm_selection.csv",
            tables / "kmeans_profiles_train.csv", tables / "gmm_profiles_train.csv",
            processed / "latest_features.parquet",
        )},
    })
    return modeling, audit, summary
