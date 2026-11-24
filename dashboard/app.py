"""Team 8 Streamlit dashboard: predicting high-volatility regimes for market-maker quoting.

Run from this folder:  pip install -r requirements.txt  then  streamlit run app.py
It reads only dashboard/results/ (written by `make export-dashboard`) and the committed
prepared data. It contains no generative AI model and makes no decisions by itself.
"""

import sys
from pathlib import Path

import streamlit as st

sys.path.insert(0, str(Path(__file__).resolve().parent))

from views import data_tab, model_tab, prep_tab, regimes_tab, signal_tab  # noqa: E402
from views.common import load_json, results_available  # noqa: E402

st.set_page_config(page_title="Team 8 Volatility Dashboard", page_icon=":chart_with_upwards_trend:", layout="wide")
st.title("When should our market maker quote defensively?")
st.write("COMM 4259 Team 8. We predict whether the S&P 500's next 20 trading days will be highly volatile, "
         "so a hypothetical market maker can widen spreads and cut inventory before turbulence arrives.")

if not results_available():
    st.error("dashboard/results/ is missing. From the repository root run `make all` to rebuild it.")
    st.stop()

manifest = load_json("manifest.json")
st.caption(f"Results generated {manifest['generated_at']} by `make export-dashboard`.")
tabs = st.tabs(["1. Data", "2. Preparation", "3. Model and value", "4. Market regimes", "5. Latest signal"])
with tabs[0]:
    data_tab.render()
with tabs[1]:
    prep_tab.render()
with tabs[2]:
    model_tab.render()
with tabs[3]:
    regimes_tab.render()
with tabs[4]:
    signal_tab.render()
