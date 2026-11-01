"""Freeze executable project code and the actual numerical runtime, not just pins."""

import hashlib
import json
import platform
from importlib.metadata import version
from pathlib import Path

from team8_volatility.data.cache import sha256


def source_fingerprint() -> str:
    package = Path(__file__).resolve().parent
    files = {path.relative_to(package).as_posix(): sha256(path)
             for path in sorted(package.rglob("*.py"))}
    return hashlib.sha256(json.dumps(files, sort_keys=True).encode()).hexdigest()


def runtime_fingerprint() -> dict:
    return {
        "python": platform.python_version(), "implementation": platform.python_implementation(),
        "platform": platform.system(), "architecture": platform.machine(),
        "packages": {name: version(name) for name in (
            "numpy", "pandas", "scipy", "scikit-learn", "joblib", "pyarrow",
            "yfinance", "exchange-calendars",
        )},
    }
