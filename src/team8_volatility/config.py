"""Configuration and portable artifact serialization."""

import hashlib
import json
from pathlib import Path

import yaml


def find_project_root(start: Path | None = None) -> Path:
    current = (start or Path.cwd()).resolve()
    for candidate in (current, *current.parents):
        if (candidate / "config.yaml").is_file() and (candidate / "pyproject.toml").is_file():
            return candidate
    raise ValueError("Cannot find the project root; open a folder inside the cloned repository")


def load_config(path: Path) -> dict:
    with path.open(encoding="utf-8") as file:
        config = yaml.safe_load(file)
    if config["data"]["start"] != "1990-01-02" or config["target"]["horizon"] != 20:
        raise ValueError("Changing the approved data window or target requires explicit review")
    if config["splits"] != {"validation_start": "2015-01-01", "test_start": "2020-01-01", "purge": 20}:
        raise ValueError("Changing approved split dates or purge requires explicit review")
    if config["cv"]["gap"] < config["target"]["horizon"]:
        raise ValueError("CV gap must cover the target horizon")
    return config


def write_json(path: Path, value: dict | list) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, indent=2, allow_nan=False) + "\n", encoding="utf-8")


def config_hash(config: dict) -> str:
    return hashlib.sha256(json.dumps(config, sort_keys=True).encode()).hexdigest()
