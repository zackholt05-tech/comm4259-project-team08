import json

import numpy as np
import pandas as pd
import pytest


def test_fred_alignment_caps_filling_and_applies_observation_lags():
    from team8_volatility.data.alignment import align_sources

    dates = pd.bdate_range("2020-01-01", periods=10, name="Date")
    sources = {"SPX": pd.DataFrame({"Close": 100.0, "Volume": 50}, index=dates),
               "VIX": pd.DataFrame({"Close": np.arange(10) + 10}, index=dates),
               "DGS10": pd.DataFrame({"Value": [2.0, 3.0]}, index=dates[[0, 9]])}
    aligned, report = align_sources(sources, lags={"VIX": 1, "DGS10": 2}, fill_limit=5)
    assert pd.isna(aligned.iloc[0]["VIX"])
    assert aligned.iloc[1]["VIX"] == 10
    assert aligned.iloc[2]["DGS10"] == 2
    assert aligned.iloc[7]["DGS10"] == 2
    assert pd.isna(aligned.iloc[8]["DGS10"])
    assert report["DGS10"]["filled"] == 5
    assert pd.isna(aligned.iloc[0]["DGS10"])


def test_fred_parser_handles_missing_and_rejects_malformed_data():
    from team8_volatility.data.providers import parse_fred_csv

    frame = parse_fred_csv("observation_date,DFF\n2020-01-01,1.5\n2020-01-02,.\n", "DFF")
    assert frame.iloc[0, 0] == 1.5
    assert pd.isna(frame.iloc[1, 0])
    for body in ["<html>error</html>", "DATE,DFF\n2020-01-01,whoops\n", "DATE,DFF\n"]:
        with pytest.raises(ValueError):
            parse_fred_csv(body, "DFF")


def test_cache_roundtrip_and_checksum_prevent_silent_changes(tmp_path):
    from team8_volatility.data.cache import load_snapshot, save_snapshot

    frame = pd.DataFrame({"Value": [1.0, 2.0]}, index=pd.bdate_range("2020-01-01", periods=2, name="Date"))
    path = save_snapshot(tmp_path, {"DFF": frame}, {"DFF": {"source": "fixture"}}, "2020-01-01", "2020-01-03")
    loaded, manifest = load_snapshot(path)
    pd.testing.assert_frame_equal(loaded["DFF"], frame, check_freq=False)
    entry = manifest["files"]["DFF"]
    assert entry["rows"] == 2
    assert entry["source"] == "fixture"
    assert "sha256" in entry and "retrieved_at" in entry
    (path.parent / entry["file"]).write_text("corrupt", encoding="utf-8")
    with pytest.raises(ValueError, match="checksum"):
        load_snapshot(path)
    assert json.loads(path.read_text())["files"]["DFF"]["rows"] == 2


def test_market_frame_and_calendar_audit_reject_empty_and_missing_sessions():
    from team8_volatility.data.providers import audit_spx_calendar, validate_market_frame

    with pytest.raises(ValueError):
        validate_market_frame(pd.DataFrame(), "SPX")
    dates = pd.to_datetime(["2020-01-02", "2020-01-06"])
    frame = pd.DataFrame({"Close": [100, 102], "Volume": [1, 2]}, index=dates)
    with pytest.raises(ValueError, match="missing SPX"):
        audit_spx_calendar(frame, "2020-01-02", "2020-01-06")
