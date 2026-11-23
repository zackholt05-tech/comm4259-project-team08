import json
import zipfile

import nbformat
import pytest


def test_notebook_clean_check_rejects_outputs_and_execution_counts(tmp_path):
    from team8_volatility.notebook_checks import check_notebooks

    path = tmp_path / "source.ipynb"
    nb = nbformat.v4.new_notebook(cells=[nbformat.v4.new_code_cell("2 + 2")])
    nbformat.write(nb, path)
    check_notebooks([path])
    nb.cells[0].execution_count = 1
    nb.cells[0].outputs = [nbformat.v4.new_output("stream", text="4")]
    nbformat.write(nb, path)
    with pytest.raises(ValueError, match="output"):
        check_notebooks([path])


def test_appendix_contains_exact_snapshot_and_excludes_secrets(tmp_path, monkeypatch):
    import pandas as pd

    # Report consistency is covered with real model artifacts in test_commands;
    # this isolated test exercises archive contents and cache portability.
    monkeypatch.setattr("team8_volatility.reporting.validate_report_inputs", lambda root: None)

    from team8_volatility.config import write_json
    from team8_volatility.data.cache import save_snapshot
    from team8_volatility.reporting import package_appendix

    frame = pd.DataFrame({"Value": [1.]}, index=pd.DatetimeIndex(["2020-01-02"], name="Date"))
    snapshot = save_snapshot(tmp_path / "data/raw", {"DFF": frame}, {"DFF": {"source": "fixture"}}, "2020-01-02", "2020-01-02")
    write_json(tmp_path / "reports/metrics/data_summary.json", {"manifest": str(snapshot.relative_to(tmp_path))})
    (tmp_path / "reports/notebooks_executed").mkdir()
    notebook = nbformat.v4.new_notebook(cells=[nbformat.v4.new_markdown_cell("Fixture")])
    nbformat.write(notebook, tmp_path / "reports/notebooks_executed/01_fixture.ipynb")
    (tmp_path / ".env").write_text("SECRET=do-not-export")
    (tmp_path / "Makefile").write_text("check:\n\tpython -m pytest\n")
    (tmp_path / "tests").mkdir()
    (tmp_path / "tests/test_fixture.py").write_text("def test_fixture():\n    assert True\n")
    result = package_appendix(tmp_path)
    with zipfile.ZipFile(tmp_path / result["archive"]) as archive:
        names = archive.namelist()
        assert not any(".env" in name for name in names)
        assert any(name.endswith("DFF.csv") for name in names)
        assert "data/raw/latest.json" in names
        assert "Makefile" in names
        assert "tests/test_fixture.py" in names
        assert "reports/notebooks_executed/01_fixture.ipynb" in names
        manifest = json.loads(archive.read("appendix_manifest.json"))
        assert manifest["files"]["reports/notebooks_executed/01_fixture.ipynb"]["sha256"]


def test_extracted_appendix_reuses_frozen_data_without_network(tmp_path, monkeypatch):
    import pandas as pd

    from team8_volatility.commands import acquire_data
    from team8_volatility.config import load_config, write_json
    from team8_volatility.data.cache import save_snapshot
    from team8_volatility.reporting import package_appendix

    monkeypatch.setattr("team8_volatility.reporting.validate_report_inputs", lambda root: None)

    config = load_config(__import__("pathlib").Path("config.yaml"))
    root = tmp_path / "original"
    dates = pd.bdate_range("1990-01-02", "1990-01-05", name="Date")
    sources = {"SPX": pd.DataFrame({"Close": 100., "Volume": 10.}, index=dates)}
    for name in ["VIX", "USD"]:
        sources[name] = pd.DataFrame({"Close": 20.}, index=dates)
    for name in config["data"]["fred"]:
        sources[name] = pd.DataFrame({"Value": 2.}, index=dates)
    metadata = {name: {"source": "fixture", "ticker": config["data"]["yahoo"].get(name), "series": name}
                for name in sources}
    snapshot = save_snapshot(root / "data/raw", sources, metadata, "1990-01-02", "1990-01-05")
    write_json(root / "reports/metrics/data_summary.json", {"manifest": str(snapshot.relative_to(root))})
    (root / "reports/notebooks_executed").mkdir()
    nbformat.write(nbformat.v4.new_notebook(), root / "reports/notebooks_executed/01.ipynb")
    result = package_appendix(root)
    extracted = tmp_path / "extracted"
    with zipfile.ZipFile(root / result["archive"]) as archive:
        archive.extractall(extracted)
    aligned, summary = acquire_data(extracted, config)
    assert len(aligned) == 4
    assert summary["cache_reused"] is True


def test_repository_has_one_executed_analysis_notebook_without_errors():
    from pathlib import Path

    import nbformat

    from team8_volatility.notebook_checks import check_notebooks

    notebooks = sorted(Path("notebooks").glob("*.ipynb"))
    assert [path.name for path in notebooks] == ["Project_Analysis.ipynb"]
    notebook = nbformat.read(notebooks[0], as_version=4)
    outputs = [output for cell in notebook.cells for output in cell.get("outputs", [])]
    assert outputs, "Project_Analysis.ipynb is committed with outputs for graders"
    assert not [output for output in outputs if output.get("output_type") == "error"]
    with pytest.raises(ValueError, match="outputs"):
        check_notebooks(notebooks)  # the strip guard still detects outputs; pre-commit exempts this file
