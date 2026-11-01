"""Model factories and purged, fold-local training predictions."""

import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.neural_network import MLPClassifier
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder
from sklearn.tree import DecisionTreeClassifier

from team8_volatility.regimes import RegimeTransformer
from team8_volatility.splits import purged_folds
from team8_volatility.targets import fit_target_threshold, label_events


def make_pipeline(name: str, config: dict, overrides: dict | None = None) -> Pipeline:
    seed = config["project"]["seed"]
    params = {**config["models"][name], **(overrides or {})}
    if name == "mlp":
        params["hidden_layer_sizes"] = tuple(params["hidden_layer_sizes"])
    factories = {"logistic": LogisticRegression, "decision_tree": DecisionTreeClassifier,
                 "random_forest": RandomForestClassifier, "mlp": MLPClassifier}
    if name not in factories:
        raise ValueError(f"Unsupported model: {name}")
    classifier = factories[name](random_state=seed, **params)
    regimes = RegimeTransformer(
        candidates=config["regimes"]["candidates"],
        silhouette_sample=config["regimes"]["silhouette_sample"],
        n_init=config["regimes"]["n_init"], seed=seed,
    )
    # The cluster identifier is categorical; treating 0,1,2 as an ordered number is invalid.
    encode = ColumnTransformer([
        ("numeric", "passthrough", list(range(15))),
        ("regime", OneHotEncoder(handle_unknown="ignore", sparse_output=False), [15]),
    ])
    return Pipeline([("regimes", regimes), ("encode", encode), ("classifier", classifier)])


def generate_oof(
    X: pd.DataFrame, outcomes: pd.DataFrame, config: dict,
    name: str = "logistic", overrides: dict | None = None,
) -> tuple[pd.DataFrame, list[dict]]:
    predictions, audit = [], []
    for fold, (train, valid) in enumerate(purged_folds(
        X.index, outcomes["Label_End"], **config["cv"]
    )):
        cutoff = fit_target_threshold(outcomes, X.index[train], config["target"]["quantile"])
        train_y = label_events(outcomes.iloc[train]["Forward_Vol"], cutoff).astype(int)
        valid_y = label_events(outcomes.iloc[valid]["Forward_Vol"], cutoff).astype(int)
        if train_y.nunique() < 2:
            raise ValueError(f"CV fold {fold} has only one training class")
        pipeline = make_pipeline(name, config, overrides).fit(X.iloc[train], train_y)
        probability = pipeline.predict_proba(X.iloc[valid])[:, 1]
        predictions.append(pd.DataFrame({
            "y_true": valid_y, "probability": probability,
            "vix": X.iloc[valid]["VIX_Level"], "fold": fold, "target_cutoff": cutoff,
        }, index=X.index[valid]))
        audit.append({
            "fold": fold, "train_rows": len(train), "heldout_rows": len(valid),
            "fit_start": str(X.index[train[0]].date()), "fit_end": str(X.index[train[-1]].date()),
            "threshold_fit_end": str(X.index[train[-1]].date()),
            "latest_training_label_end": str(outcomes.iloc[train]["Label_End"].max().date()),
            "heldout_start": str(X.index[valid[0]].date()),
            "heldout_end": str(X.index[valid[-1]].date()),
            "selected_k": pipeline.named_steps["regimes"].selected_k_, "target_cutoff": cutoff,
        })
    result = pd.concat(predictions).sort_index()
    if result.index.has_duplicates or not np.isfinite(result["probability"]).all():
        raise ValueError("Invalid OOF predictions")
    return result, audit


def lstm_stub(*args, **kwargs):
    raise NotImplementedError("LSTM is deferred; approve its sequence design and dependencies first")
