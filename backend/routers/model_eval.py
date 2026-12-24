"""External independent dataset benchmarks and unified streaming evaluation route."""
from __future__ import annotations

import json
import tempfile
import time
from pathlib import Path
from typing import Any

import pandas as pd
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from backend.csv_utils import (
    BATCH_CHUNK_SIZE,
    ROOT_DIR,
    parse_label_value,
    resolve_csv_columns,
)
from backend.database import get_db, get_detection_settings, normalize_timezone, now_in_tz_iso
from ml.detect import detect_batch
from ml.metrics import evaluate_predictions
from ml.normalize import normalize_query

TRAIN_DATA_PATH = ROOT_DIR / "data" / "Modified_SQL_Dataset.csv"

EXTERNAL_BENCHMARKS: dict[str, dict[str, Any]] = {
    "webinject2026_sqli": {
        "id": "webinject2026_sqli",
        "name": "WebInject2026 + PayloadsAllTheThings (SQLi)",
        "file": ROOT_DIR / "data" / "external_webinject2026_sqli.csv",
        "license": "CC-BY-4.0 / MIT",
        "doi": "10.5281/zenodo.24415915",
        "source_url": "https://github.com/anishc23/webinject2026",
        "description": (
            "Independent benchmark combining 339 PayloadsAllTheThings SQLi payloads with "
            "660 unseen benign HTTP query parameter values (330 routine + 330 hard-negative) from WebInject2026."
        ),
    },
    "http_params_dataset": {
        "id": "http_params_dataset",
        "name": "HttpParamsDataset (Morzeux, deduplicated)",
        "file": ROOT_DIR / "data" / "http_params_dataset_dedup.csv",
        "license": "MIT",
        "doi": "GitHub",
        "source_url": "https://github.com/Morzeux/HttpParamsDataset",
        "description": (
            "Deduplicated sqli + norm HTTP query parameter values (XSS/CMDi/path-traversal excluded, "
            "zero overlap with training data)."
        ),
    },
    "web_attacks_csic_sqli": {
        "id": "web_attacks_csic_sqli",
        "name": "Web Attacks + CSIC 2010 (shengqin, deduplicated)",
        "file": ROOT_DIR / "data" / "web_attacks_csic_sqli_dedup.csv",
        "license": "Research / Public",
        "doi": "HuggingFace",
        "source_url": "https://huggingface.co/datasets/shengqin/web-attacks",
        "description": (
            "Deduplicated CSIC 2010 normal multi-parameter HTTP query strings + unique SQLi payloads "
            "(XSS excluded, zero overlap with training data)."
        ),
    },
    "sqliv5_adversarial": {
        "id": "sqliv5_adversarial",
        "name": "SQLiV5 Adversarial (WAF-A-MoLE, deduplicated)",
        "file": ROOT_DIR / "data" / "sqliv5_adversarial_dedup.csv",
        "license": "Public Research",
        "doi": "GitHub",
        "source_url": "https://github.com/nidnogg/sqliv5-dataset",
        "description": (
            "WAF-A-MoLE adversarial SQLi obfuscations plus valid SQL delta vs SQLiV3 "
            "(zero overlap with training data)."
        ),
    },
    "sqlmap_waf_bypasses": {
        "id": "sqlmap_waf_bypasses",
        "name": "sqlmap + libinjection + FuzzDB (attack-only)",
        "file": ROOT_DIR / "data" / "sqlmap_and_waf_bypasses_dedup.csv",
        "license": "GPL-2.0 / BSD / Public",
        "doi": "GitHub",
        "source_url": "https://github.com/sqlmapproject/sqlmap",
        "description": (
            "Attack-only sqlmap XML suites, libinjection bypasses, and FuzzDB SQLi probes "
            "(recall evaluation only; no benign class)."
        ),
    },
    "owasp_burp_sqli": {
        "id": "owasp_burp_sqli",
        "name": "OWASP Burp Intruder (attack-only)",
        "file": ROOT_DIR / "data" / "owasp_burp_sqli_dedup.csv",
        "license": "Public Research",
        "doi": "HuggingFace",
        "source_url": "https://huggingface.co/datasets/mahabharat/OWASP",
        "description": (
            "Attack-only Burp Suite Intruder SQLi parameter values captured against testphp.vulnweb.com "
            "(recall evaluation only; no benign class)."
        ),
    },
}

EXTERNAL_RESULTS_PATH = ROOT_DIR / "ml" / "artifacts" / "external_benchmarks.json"

_TRAIN_NORM_CACHE: set[str] | None = None
_BENCHMARKS_META_CACHE: list[dict[str, Any]] | None = None

router = APIRouter(prefix="/api/model", tags=["model-eval"])


TRAIN_NORM_ARTIFACT_PATH = ROOT_DIR / "ml" / "artifacts" / "train_norm.joblib"


def clear_eval_caches() -> None:
    """Invalidate cached training-set overlap and external benchmark metadata."""
    global _TRAIN_NORM_CACHE, _BENCHMARKS_META_CACHE
    _TRAIN_NORM_CACHE = None
    _BENCHMARKS_META_CACHE = None


def _get_train_norm_set() -> set[str]:
    global _TRAIN_NORM_CACHE
    if _TRAIN_NORM_CACHE is not None:
        return _TRAIN_NORM_CACHE
    if TRAIN_NORM_ARTIFACT_PATH.exists():
        try:
            import joblib
            loaded = joblib.load(TRAIN_NORM_ARTIFACT_PATH)
            if isinstance(loaded, set):
                _TRAIN_NORM_CACHE = loaded
                return _TRAIN_NORM_CACHE
        except Exception:
            pass
    if not TRAIN_DATA_PATH.exists():
        _TRAIN_NORM_CACHE = set()
        return _TRAIN_NORM_CACHE
    try:
        df = pd.read_csv(TRAIN_DATA_PATH, usecols=[0], encoding="utf-8", encoding_errors="replace")
        _TRAIN_NORM_CACHE = {normalize_query(str(v)) for v in df.iloc[:, 0].dropna().tolist()}
    except Exception:
        _TRAIN_NORM_CACHE = set()
    return _TRAIN_NORM_CACHE


@router.get("/external-benchmarks")
def list_external_benchmarks() -> dict[str, Any]:
    global _BENCHMARKS_META_CACHE
    if _BENCHMARKS_META_CACHE is not None:
        return {"benchmarks": _BENCHMARKS_META_CACHE}
    train_norm = _get_train_norm_set()
    items = []
    for meta in EXTERNAL_BENCHMARKS.values():
        path: Path = meta["file"]
        if not path.exists():
            continue
        try:
            df = pd.read_csv(path, dtype=str, keep_default_na=False)
            queries = df["query"].tolist() if "query" in df.columns else df.iloc[:, 0].tolist()
            labels = [parse_label_value(v) for v in (df["label"].tolist() if "label" in df.columns else [])]
            positives = sum(1 for v in labels if v == 1)
            negatives = sum(1 for v in labels if v == 0)
            overlap = sum(1 for q in queries if normalize_query(q) in train_norm)
            items.append({
                "id": meta["id"],
                "name": meta["name"],
                "filename": path.name,
                "license": meta["license"],
                "doi": meta["doi"],
                "source_url": meta["source_url"],
                "description": meta["description"],
                "rows": len(queries),
                "positives": positives,
                "negatives": negatives,
                "overlap_with_train": overlap,
                "overlap_pct": round(100.0 * overlap / max(1, len(queries)), 2),
            })
        except Exception:
            continue
    _BENCHMARKS_META_CACHE = items
    return {"benchmarks": items}


@router.get("/external-benchmarks/results")
def get_external_benchmark_results() -> dict[str, Any]:
    """Return precomputed 5-model benchmark matrix across all bundled external datasets."""
    if not EXTERNAL_RESULTS_PATH.exists():
        return {"generated_at": None, "threshold": 0.5, "models": [], "datasets": []}
    try:
        return json.loads(EXTERNAL_RESULTS_PATH.read_text(encoding="utf-8"))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to read external benchmark report: {exc}") from exc


def _stream_external_eval_ndjson(
    csv_path: Path,
    *,
    dataset_meta: dict[str, Any],
    model_id: str,
    threshold: float,
    tz: str,
    cleanup_temp: bool = False,
):
    """Stream chunked external CSV evaluation as NDJSON progress + final exact metrics (no row cap)."""
    resolved_tz = normalize_timezone(tz)
    t0 = time.perf_counter()
    try:
        total_est = 0
        with open(csv_path, "rb") as fh:
            for block in iter(lambda: fh.read(1024 * 1024), b""):
                total_est += block.count(b"\n")
        total_est = max(1, total_est - 1) if total_est > 1 else total_est

        train_norm = _get_train_norm_set()
        all_y: list[int] = []
        all_scores: list[float] = []
        tp = tn = fp = fn = 0
        overlap = 0
        done = 0
        sample_fp: list[dict[str, Any]] = []
        sample_fn: list[dict[str, Any]] = []
        cat_totals: dict[str, dict[str, int]] = {}
        q_col: str | None = None
        lbl_col: str | None = None
        cat_col: str | None = None
        header_checked = False

        yield json.dumps({"type": "progress", "phase": "evaluating", "done": 0, "total": total_est, "tp": 0, "tn": 0, "fp": 0, "fn": 0}) + "\n"

        reader = pd.read_csv(csv_path, dtype=str, keep_default_na=False, chunksize=BATCH_CHUNK_SIZE, encoding="utf-8", encoding_errors="replace")
        for df in reader:
            if not header_checked:
                header_checked = True
                q_col, lbl_col, cat_col = resolve_csv_columns(list(df.columns))
                if lbl_col is None:
                    yield json.dumps({
                        "type": "error",
                        "detail": "CSV must include a valid binary label column (label, is_attack, class, target, ground_truth, or y).",
                    }) + "\n"
                    return
                if q_col is None:
                    q_col = str(df.columns[0])

            q_series = df[q_col].tolist() if q_col is not None else []
            l_series = df[lbl_col].tolist() if lbl_col is not None else []
            c_series = df[cat_col].tolist() if cat_col is not None else None

            chunk_q: list[str] = []
            chunk_y: list[int] = []
            chunk_c: list[str] | None = [] if c_series is not None else None

            for idx, q_raw in enumerate(q_series):
                q_str = str(q_raw).strip()
                if not q_str:
                    continue
                y_val = parse_label_value(l_series[idx]) if idx < len(l_series) else None
                if y_val not in (0, 1):
                    continue
                chunk_q.append(q_str)
                chunk_y.append(int(y_val))
                if chunk_c is not None and c_series is not None:
                    chunk_c.append(str(c_series[idx]).strip() or "unspecified")

            if not chunk_q:
                continue

            preds_out = detect_batch(chunk_q, top_k=3, threshold=threshold, model_id=model_id, explain_normal=False)
            for i, (q_str, y_val, p) in enumerate(zip(chunk_q, chunk_y, preds_out)):
                score = float(p["confidence"])
                pred = int(p["prediction"])
                all_y.append(y_val)
                all_scores.append(score)
                if y_val == 1 and pred == 1:
                    tp += 1
                elif y_val == 0 and pred == 0:
                    tn += 1
                elif y_val == 0 and pred == 1:
                    fp += 1
                else:
                    fn += 1
                if p["normalized_query"] in train_norm:
                    overlap += 1
                cat = chunk_c[i] if chunk_c is not None else None
                if cat:
                    bucket = cat_totals.setdefault(cat, {"total": 0, "correct": 0, "positives": 0, "negatives": 0})
                    bucket["total"] += 1
                    if pred == y_val:
                        bucket["correct"] += 1
                    if y_val == 1:
                        bucket["positives"] += 1
                    else:
                        bucket["negatives"] += 1
                if y_val == 0 and pred == 1 and len(sample_fp) < 15:
                    sample_fp.append({"query": q_str, "normalized_query": p["normalized_query"], "confidence": p["confidence"], "category": cat})
                elif y_val == 1 and pred == 0 and len(sample_fn) < 15:
                    sample_fn.append({"query": q_str, "normalized_query": p["normalized_query"], "confidence": p["confidence"], "category": cat})

            done += len(chunk_q)
            yield json.dumps({
                "type": "progress",
                "phase": "evaluating",
                "done": done,
                "total": max(done, total_est),
                "tp": tp,
                "tn": tn,
                "fp": fp,
                "fn": fn,
            }) + "\n"

        if not all_y:
            yield json.dumps({"type": "error", "detail": "No valid binary labels (0/1, normal/attack) found in CSV."}) + "\n"
            return

        elapsed_ms = int((time.perf_counter() - t0) * 1000.0)
        ev = evaluate_predictions(all_y, all_scores, threshold=threshold)
        by_category = [
            {
                "category": k,
                "total": v["total"],
                "correct": v["correct"],
                "positives": v["positives"],
                "negatives": v["negatives"],
                "accuracy": round(100.0 * v["correct"] / max(1, v["total"]), 1),
            }
            for k, v in sorted(cat_totals.items())
        ]
        cm = ev["confusion_matrix"]
        result_payload = {
            "timezone": resolved_tz,
            "exported_at": now_in_tz_iso(resolved_tz),
            "dataset": dataset_meta,
            "model_id": model_id,
            "threshold": threshold,
            "total": len(all_y),
            "positives": sum(all_y),
            "negatives": len(all_y) - sum(all_y),
            "overlap_with_train": overlap,
            "overlap_pct": round(100.0 * overlap / max(1, len(all_y)), 2),
            "elapsed_ms": elapsed_ms,
            "avg_latency_ms": round(elapsed_ms / max(1, len(all_y)), 3),
            "tp": cm["tp"],
            "tn": cm["tn"],
            "fp": cm["fp"],
            "fn": cm["fn"],
            "accuracy": ev["accuracy"],
            "precision": ev["precision"],
            "recall": ev["recall"],
            "f1": ev["f1"],
            "fpr": ev["fpr"],
            "roc_auc": ev["roc_auc"],
            "pr_auc": ev["pr_auc"],
            "by_category": by_category,
            "sample_fp": sample_fp,
            "sample_fn": sample_fn,
        }
        yield json.dumps({"type": "result", "data": result_payload}) + "\n"
    except Exception as exc:
        yield json.dumps({"type": "error", "detail": f"External evaluation failed: {exc}"}) + "\n"
    finally:
        if cleanup_temp:
            try:
                csv_path.unlink(missing_ok=True)
            except Exception:
                pass


@router.post("/evaluate-external")
async def evaluate_external_dataset(
    request: Request,
    bundled_id: str | None = Query(default=None),
    model_id: str | None = Query(default=None),
    threshold: float | None = Query(default=None, ge=0.05, le=0.95),
    tz: str | None = Query(default="Asia/Tehran"),
    db: Session = Depends(get_db),
) -> StreamingResponse:
    """Unified streaming NDJSON endpoint for external CSV evaluation (no row or byte cap).

    Supports either `?bundled_id=<id>` or a raw `text/csv` request body.
    """
    cfg = get_detection_settings(db)
    resolved_model = model_id if model_id is not None else cfg["default_model_id"]
    resolved_threshold = threshold if threshold is not None else cfg["default_threshold"]
    resolved_tz = normalize_timezone(tz)

    if bundled_id:
        meta = EXTERNAL_BENCHMARKS.get(bundled_id)
        if not meta or not meta["file"].exists():
            raise HTTPException(status_code=404, detail=f"Unknown bundled benchmark: '{bundled_id}'.")
        dataset_meta = {
            "id": meta["id"],
            "name": meta["name"],
            "license": meta["license"],
            "doi": meta["doi"],
            "source_url": meta["source_url"],
            "description": meta["description"],
        }
        return StreamingResponse(
            _stream_external_eval_ndjson(
                meta["file"],
                dataset_meta=dataset_meta,
                model_id=resolved_model,
                threshold=resolved_threshold,
                tz=resolved_tz,
                cleanup_temp=False,
            ),
            media_type="application/x-ndjson",
        )

    tmp = tempfile.NamedTemporaryFile(mode="wb", suffix=".csv", delete=False)
    tmp_path = Path(tmp.name)
    total_bytes = 0
    try:
        async for chunk in request.stream():
            if chunk:
                tmp.write(chunk)
                total_bytes += len(chunk)
    except Exception as exc:
        tmp.close()
        tmp_path.unlink(missing_ok=True)
        raise HTTPException(status_code=400, detail=f"Failed reading CSV stream: {exc}") from exc
    finally:
        tmp.close()

    if total_bytes == 0:
        tmp_path.unlink(missing_ok=True)
        raise HTTPException(status_code=400, detail="CSV file is empty.")

    dataset_meta = {
        "id": "custom_upload",
        "name": "Uploaded External CSV",
        "license": None,
        "doi": None,
        "source_url": None,
        "description": "User-supplied independent labeled CSV evaluated without retraining.",
    }
    return StreamingResponse(
        _stream_external_eval_ndjson(
            tmp_path,
            dataset_meta=dataset_meta,
            model_id=resolved_model,
            threshold=resolved_threshold,
            tz=resolved_tz,
            cleanup_temp=True,
        ),
        media_type="application/x-ndjson",
    )
