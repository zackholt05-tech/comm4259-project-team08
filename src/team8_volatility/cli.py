"""Portable entry point: python -m team8_volatility.cli COMMAND."""

import argparse
import json
from pathlib import Path

from team8_volatility.config import load_config


def main(argv=None):
    parser = argparse.ArgumentParser(description="COMM 4259 Team 8 reproducible research")
    parser.add_argument("--config", default="config.yaml")
    sub = parser.add_subparsers(dest="command", required=True)
    data = sub.add_parser("data")
    data.add_argument("--refresh", action="store_true", help="Create a new immutable raw snapshot")
    for name in ("features", "baseline", "models", "export-dashboard", "diagnose-baseline",
                 "notebooks", "appendix"):
        sub.add_parser(name)
    freeze = sub.add_parser("freeze", help="Freeze fitted runs after validation selection; no test scoring")
    freeze.add_argument("--runs", nargs="+", required=True)
    score = sub.add_parser("score-test", help="Explicit once-only final comparison")
    score.add_argument("--frozen", required=True)
    score.add_argument("--confirm-final", action="store_true", required=True)
    sub.add_parser("freeze-tuned", help="Freeze the tuned model run (models_run.json) for P&L test scoring")
    tuned = sub.add_parser("score-tuned-test", help="Explicit once-only P&L test scoring of the frozen tuned run")
    tuned.add_argument("--frozen", required=True)
    tuned.add_argument("--confirm-final", action="store_true", required=True)
    args = parser.parse_args(argv)
    config_path = Path(args.config).resolve()
    root, config = config_path.parent, load_config(config_path)
    from team8_volatility.commands import (
        acquire_data,
        freeze_evaluation,
        prepare_features,
        run_baseline,
        score_test,
    )
    if args.command == "data":
        _, result = acquire_data(root, config, refresh=args.refresh)
    elif args.command == "features":
        _, _, result = prepare_features(root, config)
    elif args.command == "baseline":
        result = run_baseline(root, config)
    elif args.command == "models":
        from team8_volatility.model_selection import run_models
        result = run_models(root, config)
    elif args.command == "export-dashboard":
        from team8_volatility.dashboard_export import export_dashboard
        result = export_dashboard(root, config)
    elif args.command == "diagnose-baseline":
        from team8_volatility.diagnostic_reports import run_baseline_diagnostics
        result = run_baseline_diagnostics(root, config)
    elif args.command == "freeze":
        result = freeze_evaluation(root, config, [Path(path).resolve() for path in args.runs])
    elif args.command == "score-test":
        result = score_test(root, config, Path(args.frozen).resolve())
    elif args.command == "freeze-tuned":
        from team8_volatility.final_test import freeze_tuned_run
        result = freeze_tuned_run(root, config)
    elif args.command == "score-tuned-test":
        from team8_volatility.final_test import score_tuned_test
        result = score_tuned_test(root, config, Path(args.frozen).resolve(), confirm_final=args.confirm_final)
    else:
        from team8_volatility.reporting import build_appendix, execute_notebooks
        result = execute_notebooks(root) if args.command == "notebooks" else build_appendix(root)
    print(json.dumps(result, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
