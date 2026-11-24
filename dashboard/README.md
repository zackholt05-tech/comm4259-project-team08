# Team 8 dashboard

A Streamlit app that answers four manager questions:

1. **Data:** what data do we have, and how good is it?
2. **Preparation:** what did we do to the data, and why?
3. **Model and value:** how well does the model work, and what is it worth? This tab has a threshold slider and a P&L scenario selector.
4. **Market regimes:** which market regimes do we see? (descriptive analytics)

## Run it

You need Python 3.12 or 3.13 (both tested) and Streamlit 1.64 or newer. You do not need the project's conda environment or the pipeline.

```sh
cd dashboard
python -m venv .venv
# Mac/Linux:
source .venv/bin/activate
# Windows:
.venv\Scripts\activate
pip install -r requirements.txt
streamlit run app.py
```

Streamlit opens the app in your browser at http://localhost:8501. To stop it, press Ctrl+C in the terminal.

If you are already in the `comm4259-team8` conda environment, you can skip the venv and run `pip install -r requirements.txt` and `streamlit run app.py` directly.

## Where the numbers come from

The app only reads `dashboard/results/` and the committed `data/prepared/modeling.csv`. The pipeline writes both, and no number is typed into the app by hand.

To rebuild them, run from the repository root in the conda environment:

```sh
make all            # data, features, baseline, models, export-dashboard (about 80 s)
make notebooks      # or run notebooks/Project_Analysis.ipynb, which also refreshes results/
```

The decision table text on tab 2 comes from `docs/decision_table.csv`. The P&L inputs on tab 3 come from `config.yaml → pnl.scenarios`; they are team assumptions taken from published studies and training data (sources in `docs/assumptions_and_deviations.md`), not observed P&L.

The app contains no generative AI model and makes no decisions by itself. The threshold slider explores validation outcomes only. The threshold the model actually uses is chosen on training data.

## Files

| File | Purpose |
| --- | --- |
| `app.py` | Page setup and tabs |
| `views/common.py` | Data loaders and the confusion-matrix / P&L arithmetic used by the slider |
| `views/data_tab.py`, `views/prep_tab.py`, `views/model_tab.py`, `views/regimes_tab.py` | One file per tab |
| `results/` | The snapshot written by `make export-dashboard` (with `manifest.json` checksums) |
