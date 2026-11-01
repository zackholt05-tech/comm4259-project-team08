"""Read-only guard used by pytest and pre-commit."""

import sys
from pathlib import Path

import nbformat


def check_notebooks(paths: list[Path]) -> None:
    for path in paths:
        notebook = nbformat.read(path, as_version=4)
        for cell in notebook.cells:
            if cell.cell_type == "code" and (cell.get("outputs") or cell.get("execution_count") is not None):
                raise ValueError(f"Source notebook contains outputs/execution counts: {path}")


if __name__ == "__main__":
    check_notebooks([Path(path) for path in sys.argv[1:]])
