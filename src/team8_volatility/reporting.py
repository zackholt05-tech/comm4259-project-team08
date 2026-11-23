"""Offline report figures, executed notebook copies, and appendix packaging."""

import hashlib
import json
import zipfile
from datetime import UTC, datetime
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import nbformat
import pandas as pd
from nbclient import NotebookClient
from sklearn.metrics import precision_recall_curve, roc_curve

from team8_volatility.commands import validate_report_inputs
from team8_volatility.data.cache import load_snapshot, sha256


def plot_regime_diagnostics(root: Path) -> Path:
    tables = root / "reports/tables"
    kmeans = pd.read_csv(tables / "kmeans_selection.csv")
    gmm = pd.read_csv(tables / "gmm_selection.csv")
    figure, axes = plt.subplots(1, 3, figsize=(12, 3.5), constrained_layout=True)
    for ax, frame, column, title in zip(
        axes, (kmeans, kmeans, gmm), ("inertia", "silhouette", "bic"),
        ("KMeans elbow (train)", "KMeans silhouette (train)", "GMM BIC (train)"), strict=True,
    ):
        ax.plot(frame["k"], frame[column], marker="o", color="#28556e")
        ax.set(title=title, xlabel="Number of regimes", ylabel=column)
        ax.set_xticks(frame["k"])
    path = root / "reports/figures/regime_selection_train.png"
    path.parent.mkdir(parents=True, exist_ok=True)
    figure.savefig(path, dpi=180)
    plt.close(figure)
    return path


def plot_validation(root: Path) -> Path:
    validate_report_inputs(root)
    metrics = json.loads((root / "reports/metrics/validation_metrics.json").read_text(encoding="utf-8"))
    predictions = pd.read_csv(root / "reports/tables/logistic_validation_predictions.csv")
    y, probability = predictions["High_Vol_Event"], predictions["probability"]
    figure, axes = plt.subplots(2, 2, figsize=(10, 7), constrained_layout=True)
    fpr, tpr, _ = roc_curve(y, probability)
    axes[0, 0].plot(fpr, tpr, label=f"Logistic AUC={metrics['logistic']['roc_auc']:.3f}")
    axes[0, 0].plot([0, 1], [0, 1], linestyle="--", color="gray")
    axes[0, 0].set(title="Validation ROC", xlabel="False positive rate", ylabel="Recall")
    axes[0, 0].legend()
    precision, recall, _ = precision_recall_curve(y, probability)
    axes[0, 1].plot(recall, precision, label=f"AP={metrics['logistic']['average_precision']:.3f}")
    axes[0, 1].axhline(y.mean(), linestyle="--", color="gray", label="Observed prevalence")
    axes[0, 1].set(title="Validation precision–recall", xlabel="Recall", ylabel="Precision")
    axes[0, 1].legend()
    matrix = metrics["logistic"]["confusion_matrix"]
    axes[1, 0].imshow(matrix, cmap="Blues")
    for i in range(2):
        for j in range(2):
            axes[1, 0].text(j, i, str(matrix[i][j]), ha="center", va="center", color="black")
    axes[1, 0].set(title="Logistic at training cost threshold", xlabel="Predicted", ylabel="Observed",
                   xticks=[0, 1], yticks=[0, 1])
    names = ["logistic", "vix_rule", "always_normal", "always_defensive"]
    axes[1, 1].barh(names, [metrics[name]["mean_cost"] for name in names], color="#28556e")
    axes[1, 1].set(title="Hypothetical cost assumptions", xlabel="Normalized cost / daily decision")
    path = root / "reports/figures/validation_summary.png"
    figure.savefig(path, dpi=180)
    plt.close(figure)
    return path


ANALYSIS_NOTEBOOK = "notebooks/Project_Analysis.ipynb"


def execute_notebooks(root: Path) -> dict:
    """Run Project_Analysis.ipynb top to bottom on a fresh kernel and save its outputs in place.

    The notebook rebuilds data, features, models and the dashboard snapshot itself, so it
    needs only the committed raw snapshot. A copy also goes to reports/notebooks_executed/.
    """
    source = root / ANALYSIS_NOTEBOOK
    if not source.is_file():
        raise ValueError(f"Missing {ANALYSIS_NOTEBOOK}")
    print(f"Executing {source.name} on a fresh kernel", flush=True)
    notebook = nbformat.read(source, as_version=4)
    client = NotebookClient(notebook, timeout=1800, kernel_name="python3",
                            resources={"metadata": {"path": str(source.parent)}})
    client.execute()
    errors = [output for cell in notebook.cells for output in cell.get("outputs", [])
              if output.get("output_type") == "error"]
    if errors:
        raise ValueError(f"{source.name} raised {len(errors)} error(s)")
    nbformat.write(notebook, source)
    destination = root / "reports/notebooks_executed"
    destination.mkdir(parents=True, exist_ok=True)
    nbformat.write(notebook, destination / source.name)
    return {"executed_notebook": ANALYSIS_NOTEBOOK, "test_scored": False}


def package_appendix(root: Path) -> dict:
    validate_report_inputs(root)
    executed = sorted((root / "reports/notebooks_executed").glob("*.ipynb"))
    if not executed:
        raise ValueError("Execute notebooks before packaging the appendix")
    data_summary = json.loads((root / "reports/metrics/data_summary.json").read_text(encoding="utf-8"))
    snapshot = root / data_summary["manifest"]
    if not snapshot.resolve().is_relative_to((root / "data/raw").resolve()):
        raise ValueError("Invalid appendix snapshot path")
    _, manifest = load_snapshot(snapshot)
    files = set(executed)
    files.add(snapshot)
    files.update(snapshot.parent / entry["file"] for entry in manifest["files"].values())
    for name in ("README.md", "CONTRIBUTING.md", "CLAUDE.md", "Makefile", ".gitignore",
                 ".pre-commit-config.yaml", "config.yaml", "requirements.in", "requirements.txt",
                 "environment.yml", "pyproject.toml"):
        if (root / name).exists():
            files.add(root / name)
    for directory, suffixes in (
        ("data/prepared", {".parquet", ".json"}), ("reports/tables", {".csv"}),
        ("reports/metrics", {".json"}), ("reports/figures", {".png"}),
        ("artifacts", {".joblib", ".json", ".parquet"}), ("docs", {".md"}),
        ("notebooks", {".ipynb"}),
    ):
        files.update(path for path in (root / directory).glob("*") if path.suffix in suffixes)
    files.update((root / "src").rglob("*.py"))
    files.update((root / "tests").rglob("*.py"))
    files.update((root / ".github/workflows").glob("*.yml"))
    pointer = json.dumps({"manifest": snapshot.relative_to(root / "data/raw").as_posix()}) + "\n"
    index = {
        "created_at": datetime.now(UTC).isoformat(),
        "costs": "Hypothetical normalized assumptions, not measured market-maker P&L",
        "files": {path.relative_to(root).as_posix(): {"sha256": sha256(path), "bytes": path.stat().st_size}
                  for path in sorted(files)},
    }
    index["files"]["data/raw/latest.json"] = {
        "sha256": hashlib.sha256(pointer.encode()).hexdigest(), "bytes": len(pointer.encode()),
    }
    path = root / "reports/appendix/team8_progress_appendix.zip"
    path.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(path, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        for file in sorted(files):
            archive.write(file, arcname=file.relative_to(root).as_posix())
        archive.writestr("data/raw/latest.json", pointer)
        archive.writestr("appendix_manifest.json", json.dumps(index, indent=2))
    return {"archive": path.relative_to(root).as_posix(), "files": len(files) + 2, "bytes": path.stat().st_size}


def build_appendix(root: Path) -> dict:
    execute_notebooks(root)
    return package_appendix(root)
