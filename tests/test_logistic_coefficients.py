"""Coefficient export of the tuned logistic pipeline: order, units and exact score reconstruction."""

from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import pytest


def small_config():
    from team8_volatility.config import load_config

    config = load_config(Path("config.yaml"))
    config["regimes"].update(candidates=[2, 3], n_init=2, silhouette_sample=100)
    return config


def synthetic(rows=300, seed=0):
    from team8_volatility.features import FEATURES

    rng = np.random.default_rng(seed)
    X = pd.DataFrame(rng.normal(size=(rows, len(FEATURES))) * np.arange(1, len(FEATURES) + 1),
                     columns=list(FEATURES), index=pd.bdate_range("2001-01-02", periods=rows, name="Date"))
    X.iloc[::17, 3] = np.nan  # gaps the pipeline fills with training medians
    y = pd.Series((X["VIX_Level"].fillna(0) + rng.normal(size=rows) * 5 > 0).astype(int), index=X.index)
    return X, y


def fitted(config, X, y, name="logistic", overrides=None):
    from team8_volatility.models import make_pipeline

    return make_pipeline(name, config, {"C": 0.1} if overrides is None else overrides).fit(X, y)


def test_table_lists_inputs_in_fitted_order_with_units():
    from team8_volatility.features import FEATURES
    from team8_volatility.logistic_coefficients import COLUMNS, coefficient_table

    X, y = synthetic()
    pipeline = fitted(small_config(), X, y)
    table = coefficient_table(pipeline, X)
    k = pipeline.named_steps["regimes"].selected_k_
    assert list(table.columns) == list(COLUMNS)
    assert list(table["term_type"]) == ["intercept", *["standardized_numeric"] * 15, *["regime_indicator"] * k]
    assert list(table.loc[table["term_type"] == "standardized_numeric", "feature"]) == list(FEATURES)
    coef = pipeline.named_steps["classifier"].coef_[0]
    assert np.allclose(table["coefficient"].iloc[1:], coef)
    numeric = table[table["term_type"] == "standardized_numeric"]
    assert np.allclose(numeric["odds_ratio_per_unit"], np.exp(numeric["coefficient"]))
    regimes = table[table["term_type"] == "regime_indicator"]
    assert regimes["odds_ratio_per_unit"].isna().all()  # identified only as differences between regimes
    assert regimes["training_sessions"].sum() == len(X)
    scaler = pipeline.named_steps["regimes"].scaler_
    assert np.allclose(numeric["training_sd"], scaler.scale_)


def test_exported_table_rebuilds_decision_scores_on_new_rows():
    from team8_volatility.logistic_coefficients import coefficient_table, decision_scores

    X, y = synthetic()
    pipeline = fitted(small_config(), X, y)
    table = coefficient_table(pipeline, X)
    new, _ = synthetic(rows=120, seed=5)
    new.iloc[::7, 0] = np.nan
    regimes = pipeline.named_steps["regimes"]
    rebuilt = decision_scores(table, new, regimes.transform(new)[:, -1])
    assert np.allclose(rebuilt, pipeline.decision_function(new), rtol=0, atol=1e-10)


def test_export_checks_checksum_and_model_type(tmp_path):
    from team8_volatility.data.cache import sha256
    from team8_volatility.logistic_coefficients import coefficient_table, logistic_coefficients

    config = small_config()
    X, y = synthetic()
    path = tmp_path / "artifacts/models/logistic.joblib"
    path.parent.mkdir(parents=True)
    joblib.dump(fitted(config, X, y), path)
    run = {"models": {"logistic": {"model_path": "artifacts/models/logistic.joblib", "sha256": sha256(path),
                                   "params": {"C": 0.1}}}}
    table = logistic_coefficients(tmp_path, run, X.iloc[:200], X.iloc[200:])
    assert len(table) > 16
    run["models"]["logistic"]["params"]["C"] = 1.0
    with pytest.raises(ValueError, match="C differs"):
        logistic_coefficients(tmp_path, run, X.iloc[:200], X.iloc[200:])
    run["models"]["logistic"]["sha256"] = "0" * 64
    with pytest.raises(ValueError, match="Checksum"):
        logistic_coefficients(tmp_path, run, X.iloc[:200], X.iloc[200:])
    with pytest.raises(ValueError, match="not LogisticRegression"):
        coefficient_table(fitted(config, X, y, "decision_tree", {}), X)
