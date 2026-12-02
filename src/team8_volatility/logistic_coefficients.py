"""Coefficients of the tuned, training-fitted logistic regression pipeline, as a table.

The pipeline (``models.make_pipeline("logistic", ...)``) is: training-median imputation and
standardization of the 15 predictors plus a KMeans regime label (``RegimeTransformer``), then a
``ColumnTransformer`` that passes the 15 standardized predictors through and one-hot encodes the
regime label, then ``LogisticRegression``. The table has one row per model input plus the intercept,
in the order the classifier sees them, so

    log-odds = intercept + sum_j coefficient_j * (median-imputed x_j - training_mean_j) / training_sd_j
               + coefficient of the session's regime indicator

reproduces ``pipeline.decision_function`` exactly (:func:`decision_scores`).

Units:

- ``standardized_numeric`` rows: the change in log-odds of a high-volatility event for a one training
  standard deviation increase in the predictor (population SD, ddof=0, of the median-imputed training
  values), holding the other model inputs fixed. ``odds_ratio_per_unit`` is exp(coefficient), the
  multiplicative change in the odds for the same change.
- ``regime_indicator`` rows: one 0/1 indicator per KMeans regime of this pipeline (not the GMM persona
  regimes in ``regime_personas.csv``; the cluster numbers do not correspond). Every regime has an
  indicator and the model also has an intercept, so a regime coefficient on its own is not identified
  against zero; only differences are meaningful: exp(c_k - c_j) is the odds ratio of regime k versus
  regime j with the other inputs fixed. ``odds_ratio_per_unit`` is left empty on these rows.

The coefficients are L2-penalized (``C`` from training-only tuning), so they are shrunk toward zero and
carry no standard errors or p-values. They describe what this fitted model uses, not causes.
"""

from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression

from team8_volatility.data.cache import sha256
from team8_volatility.features import FEATURES

COLUMNS = (
    "term", "term_type", "feature", "regime_cluster", "coefficient", "odds_ratio_per_unit",
    "input_unit", "training_median_imputation", "training_mean", "training_sd", "training_sessions",
)
TOLERANCE = 1e-8


def _check_structure(pipeline) -> tuple:
    """Return (regimes, encoder categories, classifier) after checking the pipeline layout."""
    steps = getattr(pipeline, "named_steps", {})
    if list(steps) != ["regimes", "encode", "classifier"]:
        raise ValueError(f"Unexpected pipeline steps {list(steps)}; expected regimes, encode, classifier")
    regimes, encode, classifier = steps["regimes"], steps["encode"], steps["classifier"]
    if not isinstance(classifier, LogisticRegression):
        raise ValueError(f"Classifier is {type(classifier).__name__}, not LogisticRegression")
    if list(classifier.classes_) != [0, 1]:
        raise ValueError(f"Classifier classes are {list(classifier.classes_)}, expected [0, 1]")
    if list(regimes.get_feature_names_out()) != [*FEATURES, "Regime_Cluster"]:
        raise ValueError("Regime step output does not match the 15 predictors plus Regime_Cluster")
    transformers = {name: columns for name, _, columns in encode.transformers_}
    if list(transformers.get("numeric", [])) != list(range(len(FEATURES))):
        raise ValueError("Numeric passthrough must take columns 0-14 in predictor order")
    if list(transformers.get("regime", [])) != [len(FEATURES)]:
        raise ValueError("The regime encoder must take column 15 only")
    if encode.remainder != "drop" or set(transformers) - {"numeric", "regime", "remainder"}:
        raise ValueError("The encoder must contain only the numeric and regime parts")
    categories = encode.named_transformers_["regime"].categories_[0]
    if not np.allclose(categories, np.round(categories)):
        raise ValueError("Regime categories must be whole numbers")
    if classifier.coef_.shape != (1, len(FEATURES) + len(categories)):
        raise ValueError(f"Coefficient shape {classifier.coef_.shape} does not match "
                         f"{len(FEATURES)} predictors plus {len(categories)} regime indicators")
    return regimes, np.round(categories).astype(int), classifier


def coefficient_table(pipeline, X_train: pd.DataFrame) -> pd.DataFrame:
    """One row per classifier input (in fitted order) plus the intercept.

    ``X_train`` must be the training rows the pipeline was fitted on; it is used only to count
    training sessions per regime (no labels are read).
    """
    regimes, categories, classifier = _check_structure(pipeline)
    coef = classifier.coef_[0]
    medians, means, sds = regimes.imputer_.statistics_, regimes.scaler_.mean_, regimes.scaler_.scale_
    clusters = regimes.transform(X_train)[:, -1].astype(int)
    rows = [{"term": "intercept", "term_type": "intercept", "feature": "", "regime_cluster": pd.NA,
             "coefficient": float(classifier.intercept_[0]), "odds_ratio_per_unit": np.nan,
             "input_unit": "constant", "training_median_imputation": np.nan, "training_mean": np.nan,
             "training_sd": np.nan, "training_sessions": pd.NA}]
    for j, feature in enumerate(FEATURES):
        rows.append({"term": feature, "term_type": "standardized_numeric", "feature": feature,
                     "regime_cluster": pd.NA, "coefficient": float(coef[j]),
                     "odds_ratio_per_unit": float(np.exp(coef[j])),
                     "input_unit": "+1 training SD (ddof=0, after median imputation)",
                     "training_median_imputation": float(medians[j]), "training_mean": float(means[j]),
                     "training_sd": float(sds[j]), "training_sessions": pd.NA})
    for offset, cluster in enumerate(categories):
        rows.append({"term": f"Regime_Cluster={cluster}", "term_type": "regime_indicator",
                     "feature": "Regime_Cluster", "regime_cluster": int(cluster),
                     "coefficient": float(coef[len(FEATURES) + offset]), "odds_ratio_per_unit": np.nan,
                     "input_unit": "indicator: 1 if the session is in this KMeans regime, else 0",
                     "training_median_imputation": np.nan, "training_mean": np.nan, "training_sd": np.nan,
                     "training_sessions": int((clusters == cluster).sum())})
    table = pd.DataFrame(rows, columns=list(COLUMNS))
    return table.astype({"regime_cluster": "Int64", "training_sessions": "Int64"})


def decision_scores(table: pd.DataFrame, X: pd.DataFrame, clusters) -> np.ndarray:
    """Log-odds rebuilt from the exported table, the raw predictors and each session's KMeans regime."""
    numeric = table[table["term_type"] == "standardized_numeric"].set_index("feature")
    if list(numeric.index) != list(FEATURES):
        raise ValueError("The table's numeric rows must list the 15 predictors in model order")
    values = X.loc[:, list(FEATURES)].to_numpy(dtype=float)
    values = np.where(np.isnan(values), numeric["training_median_imputation"].to_numpy(), values)
    standardized = (values - numeric["training_mean"].to_numpy()) / numeric["training_sd"].to_numpy()
    regime = table[table["term_type"] == "regime_indicator"].set_index("regime_cluster")["coefficient"]
    clusters = pd.Series(np.asarray(clusters, dtype=int))
    unknown = set(clusters) - set(regime.index)
    if unknown:
        raise ValueError(f"No coefficient for regime(s) {sorted(unknown)}")
    intercept = float(table.loc[table["term_type"] == "intercept", "coefficient"].iloc[0])
    return intercept + standardized @ numeric["coefficient"].to_numpy() + clusters.map(regime).to_numpy()


def logistic_coefficients(root: Path, run: dict, X_train: pd.DataFrame, X_check: pd.DataFrame) -> pd.DataFrame:
    """Coefficient table of ``run["models"]["logistic"]``, checked against the pipeline's own scores.

    The model file's sha256 must match the run record before it is unpickled. The rebuilt log-odds
    must equal ``decision_function`` on ``X_train`` and ``X_check`` (predictors only, no labels).
    """
    record = run["models"].get("logistic")
    if record is None:
        raise ValueError("The model run has no logistic record; rerun make models")
    path = root / record["model_path"]
    if not path.is_file():
        raise ValueError(f"Missing model artifact {record['model_path']}; rerun make models")
    if sha256(path) != record["sha256"]:
        raise ValueError(f"Checksum mismatch for {record['model_path']}; rerun make models")
    # Safe to unpickle: the project's own artifact, already matched to the run record's sha256.
    pipeline = joblib.load(path)
    if pipeline.named_steps["classifier"].get_params()["C"] != record["params"]["C"]:
        raise ValueError("The logistic artifact's C differs from the run record")
    table = coefficient_table(pipeline, X_train)
    regimes = pipeline.named_steps["regimes"]
    for X in (X_train, X_check):
        rebuilt = decision_scores(table, X, regimes.transform(X)[:, -1])
        if not np.allclose(rebuilt, pipeline.decision_function(X), rtol=0, atol=TOLERANCE):
            raise ValueError("Exported coefficients do not reproduce the pipeline's decision scores")
    return table
