"""Immutable source snapshots; every read checks file integrity."""

import hashlib
import json
import uuid
from datetime import UTC, datetime
from importlib.metadata import version
from pathlib import Path

import pandas as pd


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def save_snapshot(
    root: Path, sources: dict[str, pd.DataFrame], metadata: dict, start: str, end: str
) -> Path:
    now = datetime.now(UTC)
    directory = root / (now.strftime("%Y%m%dT%H%M%S") + "_" + uuid.uuid4().hex[:8])
    directory.mkdir(parents=True, exist_ok=False)
    manifest = {
        "schema_version": 1, "retrieved_at": now.isoformat(),
        "requested_start": start, "requested_end_inclusive": end,
        "versions": {p: version(p) for p in ("pandas", "yfinance", "exchange-calendars")},
        "files": {},
    }
    for name, frame in sources.items():
        file = directory / f"{name}.csv"
        frame.to_csv(file, index_label="Date", float_format="%.17g")
        manifest["files"][name] = {
            **metadata[name], "file": file.name, "sha256": sha256(file), "rows": len(frame),
            "first_date": str(frame.index.min().date()), "last_date": str(frame.index.max().date()),
            "retrieved_at": now.isoformat(), "requested_start": start, "requested_end": end,
            "dtypes": {column: str(dtype) for column, dtype in frame.dtypes.items()},
            "missing": frame.isna().sum().astype(int).to_dict(),
        }
    path = directory / "manifest.json"
    path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    (root / "latest.json").write_text(json.dumps({"manifest": path.relative_to(root).as_posix()}) + "\n", encoding="utf-8")
    return path


def load_snapshot(path: Path) -> tuple[dict[str, pd.DataFrame], dict]:
    manifest = json.loads(path.read_text(encoding="utf-8"))
    sources = {}
    for name, entry in manifest["files"].items():
        file = path.parent / entry["file"]
        if file.parent.resolve() != path.parent.resolve() or sha256(file) != entry["sha256"]:
            raise ValueError(f"Cache checksum mismatch for {name}")
        sources[name] = pd.read_csv(
            file, index_col="Date", parse_dates=["Date"], dtype=entry["dtypes"],
            float_precision="round_trip",
        )
    return sources, manifest
