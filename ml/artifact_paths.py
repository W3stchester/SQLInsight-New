"""Paths shared by training, inference, and external evaluation."""
from __future__ import annotations

import os
from pathlib import Path

import joblib
import pandas as pd

from ml.normalize import normalize_query

ROOT_DIR = Path(__file__).resolve().parents[1]
DEFAULT_DATASET = ROOT_DIR / "data" / "Modified_SQL_Dataset.csv"
BUNDLED_ARTIFACTS = ROOT_DIR / "ml" / "artifacts"
ARTIFACTS_DIR = Path(os.environ.get("SQLINSIGHT_ARTIFACTS_DIR") or BUNDLED_ARTIFACTS).resolve()
METRICS_PATH = ARTIFACTS_DIR / "metrics.json"
EXTERNAL_RESULTS_PATH = ARTIFACTS_DIR / "external_benchmarks.json"


def load_training_inputs() -> set[str]:
    normalized_path = ARTIFACTS_DIR / "train_norm.joblib"
    if normalized_path.exists():
        return joblib.load(normalized_path)
    if ARTIFACTS_DIR != BUNDLED_ARTIFACTS:
        return set()
    frame = pd.read_csv(DEFAULT_DATASET, usecols=[0], encoding="utf-8")
    return {normalize_query(str(value)) for value in frame.iloc[:, 0].dropna()}
