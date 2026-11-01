"""Fold-local regime selection and training-only descriptive profiles."""

import numpy as np
import pandas as pd
from sklearn.base import BaseEstimator, TransformerMixin
from sklearn.cluster import KMeans
from sklearn.impute import SimpleImputer
from sklearn.metrics import silhouette_score
from sklearn.mixture import GaussianMixture
from sklearn.preprocessing import StandardScaler
from sklearn.utils.validation import check_is_fitted

from team8_volatility.features import FEATURES


class RegimeTransformer(TransformerMixin, BaseEstimator):
    """Return standardized predictors plus one nominal KMeans cluster column."""

    def __init__(self, candidates=(2, 3, 4, 5, 6), silhouette_sample=2000, n_init=10, seed=42):
        self.candidates = candidates
        self.silhouette_sample = silhouette_sample
        self.n_init = n_init
        self.seed = seed

    def fit(self, X, y=None):
        frame = X.loc[:, FEATURES]
        empty = frame.columns[frame.isna().all()].tolist()
        if empty:
            raise ValueError(f"Cannot impute all-missing training features: {empty}")
        self.fit_dates_ = frame.index.copy()
        self.feature_names_in_ = np.array(FEATURES, dtype=object)
        self.n_features_in_ = len(FEATURES)
        self.imputer_ = SimpleImputer(strategy="median")
        self.scaler_ = StandardScaler()
        values = self.scaler_.fit_transform(self.imputer_.fit_transform(frame))
        if len(np.unique(values, axis=0)) < max(self.candidates):
            raise ValueError("Insufficient distinct training observations for candidate regimes")
        diagnostics, candidates = [], {}
        for k in sorted(self.candidates):
            model = KMeans(n_clusters=k, n_init=self.n_init, random_state=self.seed).fit(values)
            score = silhouette_score(
                values, model.labels_, sample_size=min(self.silhouette_sample, len(values)),
                random_state=self.seed,
            )
            diagnostics.append({"k": k, "inertia": float(model.inertia_), "silhouette": float(score)})
            candidates[k] = model
        best = sorted(diagnostics, key=lambda row: (-row["silhouette"], row["k"]))[0]
        self.selected_k_ = best["k"]
        self.model_ = candidates[self.selected_k_]
        self.diagnostics_ = pd.DataFrame(diagnostics)
        return self

    def standardized(self, X):
        check_is_fitted(self, "model_")
        return self.scaler_.transform(self.imputer_.transform(X.loc[:, FEATURES]))

    def transform(self, X):
        values = self.standardized(X)
        return np.column_stack([values, self.model_.predict(values)])

    def get_feature_names_out(self, input_features=None):
        return np.array([*FEATURES, "Regime_Cluster"], dtype=object)


def fit_gmm(X: pd.DataFrame, regimes: RegimeTransformer, config: dict):
    values = regimes.standardized(X)
    diagnostics, candidates = [], {}
    for k in sorted(config["regimes"]["candidates"]):
        model = GaussianMixture(
            n_components=k, covariance_type="diag", n_init=config["regimes"]["gmm_n_init"],
            max_iter=500, reg_covar=1e-6, random_state=config["project"]["seed"],
        ).fit(values)
        if not model.converged_:
            raise ValueError(f"GMM k={k} did not converge; inspect before reporting")
        diagnostics.append({"k": k, "bic": float(model.bic(values))})
        candidates[k] = model
    best = sorted(diagnostics, key=lambda row: (row["bic"], row["k"]))[0]
    return candidates[best["k"]], pd.DataFrame(diagnostics)


def profile_regimes(X: pd.DataFrame, labels, target: pd.Series) -> pd.DataFrame:
    """Caller must supply training rows only; medians retain original feature units."""
    frame = X.loc[:, FEATURES].copy()
    frame["Regime_Cluster"] = np.asarray(labels, dtype=int)
    frame["High_Vol_Event"] = target.reindex(frame.index).astype(int)
    groups = frame.groupby("Regime_Cluster")
    medians = groups[list(FEATURES)].median().add_prefix("median_")
    medians.insert(0, "count", groups.size())
    medians.insert(1, "high_vol_rate", groups["High_Vol_Event"].mean())
    return medians
