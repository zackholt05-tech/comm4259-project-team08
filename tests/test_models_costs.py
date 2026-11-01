import copy

import numpy as np
import pandas as pd
import pytest


def small_config():
    return {
        "project": {"seed": 42},
        "regimes": {"candidates": [2, 3], "silhouette_sample": 120,
                    "n_init": 2, "gmm_n_init": 2},
        "models": {"logistic": {"C": 1, "solver": "lbfgs", "max_iter": 2000,
                                 "class_weight": None}},
        "cv": {"n_splits": 3, "gap": 20},
        "target": {"quantile": 0.75},
        "costs": {"TP": 1, "FP": 1, "FN": 10, "TN": 0},
    }


def test_regime_pipeline_does_not_refit_on_future_and_treats_cluster_as_nominal(aligned_fixture):
    from team8_volatility.features import build_features
    from team8_volatility.models import make_pipeline

    x = build_features(aligned_fixture).iloc[199:]
    train, future = x.iloc[:350], x.iloc[350:]
    train = train.copy()
    train.iloc[5, 0] = np.nan
    y = np.tile([0, 0, 0, 1], len(train) // 4 + 1)[:len(train)]
    pipeline = make_pipeline("logistic", small_config()).fit(train, y)
    regimes = pipeline.named_steps["regimes"]
    center = regimes.scaler_.mean_.copy()
    medians = regimes.imputer_.statistics_.copy()
    fit_dates = regimes.fit_dates_.copy()
    probabilities = pipeline.predict_proba(future * 20)
    np.testing.assert_array_equal(center, regimes.scaler_.mean_)
    np.testing.assert_array_equal(medians, regimes.imputer_.statistics_)
    assert regimes.fit_dates_.equals(fit_dates)
    assert fit_dates.max() == train.index.max()
    assert probabilities.shape == (len(future), 2)
    assert pipeline.named_steps["encode"].transform(regimes.transform(future)).shape[1] == 15 + regimes.selected_k_


def test_all_missing_training_feature_stops_instead_of_changing_schema(aligned_fixture):
    from team8_volatility.features import build_features
    from team8_volatility.regimes import RegimeTransformer

    x = build_features(aligned_fixture).iloc[199:300].copy()
    x["USD_Ret_5d"] = np.nan
    with pytest.raises(ValueError, match="all-missing"):
        RegimeTransformer(candidates=[2]).fit(x)


def test_cost_threshold_and_benchmarks_use_hand_checked_outcomes():
    from team8_volatility.costs import mean_cost, select_threshold

    y = np.array([0, 0, 1, 1])
    scores = np.array([0.1, 0.2, 0.3, 0.4])
    costs = {"TP": 1, "FP": 1, "FN": 10, "TN": 0}
    threshold, cost = select_threshold(y, scores, costs)
    assert threshold == 0.3
    assert cost == 0.5
    assert mean_cost(y, np.zeros(4), costs) == 5
    assert mean_cost(y, np.ones(4), costs) == 1
    tied, _ = select_threshold(np.array([0, 1]), np.array([0.2, 0.7]), dict.fromkeys(costs, 0))
    assert tied > 0.7


def test_metrics_report_undefined_auc_explicitly():
    from team8_volatility.evaluation import classification_metrics

    m = classification_metrics(np.zeros(4), np.zeros(4), 0.5, small_config()["costs"])
    assert m["roc_auc"] is None
    assert m["pr_auc"] is None
    assert m["average_precision"] is None
    assert m["confusion_matrix"] == [[4, 0], [0, 0]]
    assert m["undefined_metrics"]


def test_fold_local_target_cutoff_and_clusters_ignore_later_fold_changes(aligned_fixture):
    from team8_volatility.features import build_features
    from team8_volatility.models import generate_oof
    from team8_volatility.targets import forward_outcomes

    features = build_features(aligned_fixture).iloc[199:650]
    outcomes = forward_outcomes(aligned_fixture["SPX_Close"]).reindex(features.index)
    cfg = small_config()
    first, audit = generate_oof(features, outcomes, cfg)
    first_fold = first[first["fold"] == 0]
    changed = outcomes.copy()
    changed.loc[changed.index > first_fold.index.max(), "Forward_Vol"] *= 100
    second, second_audit = generate_oof(features, changed, copy.deepcopy(cfg))
    pd.testing.assert_frame_equal(first_fold, second.loc[first_fold.index])
    assert audit[0]["threshold_fit_end"] < audit[0]["heldout_start"]
    assert audit[0]["fit_end"] < audit[0]["heldout_start"]
    assert audit[0]["selected_k"] in [2, 3]
    assert audit[0] == second_audit[0]
