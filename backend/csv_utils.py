"""Shared CSV parsing, column constants, and confusion-matrix helpers.

Used by both CSV Batch Scan (`backend/routers/detection.py`) and
External Dataset Evaluation (`backend/routers/model_eval.py`).
"""
from __future__ import annotations

import io
import json
from pathlib import Path
from typing import Any

import pandas as pd
from fastapi import HTTPException

from ml.artifact_paths import METRICS_PATH
from ml.detect import VALID_MODELS

ROOT_DIR = Path(__file__).resolve().parents[1]

QUERY_COL_NAMES = ("query", "payload", "input", "sentence")
LABEL_COL_NAMES = ("label", "is_attack", "class", "target", "ground_truth", "y")
CATEGORY_COL_NAMES = ("category", "family", "source")

_POS_TOKENS = {"1", "1.0", "attack", "malicious", "suspicious", "sqli", "true", "yes"}
_NEG_TOKENS = {"0", "0.0", "normal", "benign", "safe", "legitimate", "false", "no"}

MAX_BATCH_ROWS = 200_000
MAX_BATCH_BYTES = 100 * 1024 * 1024  # 100 MB
BATCH_CHUNK_SIZE = 2_000
MAX_BATCH_PREVIEW = 20


def read_metrics_json() -> dict[str, Any] | None:
    if not METRICS_PATH.exists():
        return None
    try:
        metrics = json.loads(METRICS_PATH.read_text(encoding="utf-8"))
        metrics["comparison"] = [row for row in metrics.get("comparison", []) if row["id"] in VALID_MODELS]
        metrics.pop("cross_validation", None)
        if group := metrics.get("group_evaluation"):
            group["shuffle_split"] = [row for row in group["shuffle_split"] if row["id"] in VALID_MODELS]
        if metrics.get("threshold_selection_split") != "validation":
            for row in [metrics, *metrics["comparison"]]:
                for key in ("threshold_tuning", "recommended_threshold", "high_recall_threshold"):
                    row.pop(key, None)
            for key in ("recommended_threshold_fpr_lt_1pct", "high_recall_threshold_fpr_lt_1pct"):
                metrics.get("model_params", {}).pop(key, None)
        return metrics
    except (OSError, ValueError):
        return None


def parse_label_value(raw: Any) -> int | None:
    token = str(raw).strip().lower()
    if not token:
        return None
    if token in _POS_TOKENS:
        return 1
    if token in _NEG_TOKENS:
        return 0
    return None


def resolve_csv_columns(columns: list[Any]) -> tuple[str | None, str | None, str | None]:
    """Return (query_col, label_col, category_col) matched case-insensitively."""
    lower_cols = {str(c).strip().lower(): str(c) for c in columns}
    q_col = next((lower_cols[k] for k in QUERY_COL_NAMES if k in lower_cols), None)
    lbl_col = next((lower_cols[k] for k in LABEL_COL_NAMES if k in lower_cols), None)
    cat_col = next((lower_cols[k] for k in CATEGORY_COL_NAMES if k in lower_cols), None)
    return q_col, lbl_col, cat_col


def compute_confusion_summary(tp: int, tn: int, fp: int, fn: int) -> dict[str, Any]:
    labeled = tp + tn + fp + fn

    def _pct(num: int, den: int) -> float | None:
        return round((100.0 * num) / den, 2) if den > 0 else None

    return {
        "labeled_count": labeled,
        "tp": tp,
        "tn": tn,
        "fp": fp,
        "fn": fn,
        "accuracy": _pct(tp + tn, labeled),
        "precision": _pct(tp, tp + fp),
        "recall": _pct(tp, tp + fn),
        "f1": round((2.0 * tp) / (2 * tp + fp + fn) * 100.0, 2) if (2 * tp + fp + fn) > 0 else None,
        "fpr": _pct(fp, fp + tn),
    }


def parse_csv_rows(
    csv_text: str,
    max_rows: int | None = MAX_BATCH_ROWS,
    max_bytes: int | None = MAX_BATCH_BYTES,
) -> tuple[list[str], list[int | None] | None, list[str] | None]:
    """Read CSV with pandas, returning (queries, optional labels, optional categories)."""
    if max_bytes is not None and len(csv_text.encode("utf-8")) > max_bytes:
        raise HTTPException(status_code=413, detail="CSV exceeds maximum allowed size of 100 MB.")
    text = csv_text.strip()
    if not text:
        raise HTTPException(status_code=400, detail="CSV file is empty.")
    try:
        read_kwargs: dict[str, Any] = {"dtype": str, "keep_default_na": False}
        if max_rows is not None:
            read_kwargs["nrows"] = max_rows + 1
        df = pd.read_csv(io.StringIO(text), **read_kwargs)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Malformed CSV format: {exc}") from exc
    if df.empty:
        first_line = text.splitlines()[0].strip().lower()
        if len(text.splitlines()) <= 1 and first_line not in ("query", "payload", "input"):
            return [text], None, None
        raise HTTPException(status_code=400, detail="CSV has no data rows to scan.")

    q_col, lbl_col, cat_col = resolve_csv_columns(list(df.columns))

    if q_col is not None:
        q_series = df[q_col].tolist()
        raw_labels = df[lbl_col].tolist() if lbl_col is not None else None
        raw_cats = df[cat_col].tolist() if cat_col is not None else None
    else:
        try:
            read_nohdr: dict[str, Any] = {"header": None, "dtype": str, "keep_default_na": False}
            if max_rows is not None:
                read_nohdr["nrows"] = max_rows + 1
            q_series = pd.read_csv(io.StringIO(text), **read_nohdr).iloc[:, 0].tolist()
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"Malformed CSV format: {exc}") from exc
        raw_labels = None
        raw_cats = None

    queries: list[str] = []
    labels: list[int | None] | None = [] if raw_labels is not None else None
    cats: list[str] | None = [] if raw_cats is not None else None

    for idx, val in enumerate(q_series):
        s = str(val).strip()
        if not s:
            continue
        queries.append(s)
        if labels is not None and raw_labels is not None:
            labels.append(parse_label_value(raw_labels[idx]))
        if cats is not None and raw_cats is not None:
            cats.append(str(raw_cats[idx]).strip() or "unspecified")

    if not queries:
        raise HTTPException(status_code=400, detail="No non-empty SQL queries found in the CSV column.")
    if max_rows is not None and len(queries) > max_rows:
        raise HTTPException(
            status_code=400,
            detail=f"CSV has more than {max_rows:,} rows; maximum allowed is {max_rows:,} rows.",
        )
    if labels is not None and all(v is None for v in labels):
        labels = None
    return queries, labels, cats
