"""Chronological splits and explicit label-window purging."""

import numpy as np
import pandas as pd
from sklearn.model_selection import TimeSeriesSplit


def assign_splits(
    index: pd.DatetimeIndex,
    validation_start: str = "2015-01-01",
    test_start: str = "2020-01-01",
    purge: int = 20,
) -> pd.Series:
    if not index.is_unique or not index.is_monotonic_increasing:
        raise ValueError("Calendar must be sorted and unique")
    split = pd.Series("train", index=index, name="Split")
    split.loc[index >= pd.Timestamp(validation_start)] = "validation"
    split.loc[index >= pd.Timestamp(test_start)] = "test"
    for period in ("train", "validation"):
        dates = split.index[split == period]
        if purge:
            split.loc[dates[-purge:]] = "purge"
    return split


def purged_folds(
    index: pd.DatetimeIndex, label_end: pd.Series, n_splits: int = 5, gap: int = 20
):
    """Yield positions; both training and held-out outcome windows are contained."""
    if not index.is_unique or not index.is_monotonic_increasing:
        raise ValueError("CV dates must be sorted and unique")
    ends = label_end.reindex(index)
    for train, valid in TimeSeriesSplit(n_splits=n_splits, gap=gap).split(index):
        train = train[(ends.iloc[train] < index[valid[0]]).to_numpy()]
        valid = valid[(ends.iloc[valid] <= index[valid[-1]]).to_numpy()]
        if len(train) == 0 or len(valid) == 0:
            raise ValueError("Not enough observations for purged cross-validation")
        if ends.iloc[train].max() >= index[valid[0]]:
            raise ValueError("Training label crosses CV boundary")
        yield np.asarray(train), np.asarray(valid)
