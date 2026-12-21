"""Single scan, CSV batch scan, and Apache/Nginx log monitor routes."""
from __future__ import annotations

import time
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from backend.alerts import notify_batch_summary, notify_detection
from backend.auth import require_admin
from backend.csv_utils import (
    BATCH_CHUNK_SIZE,
    MAX_BATCH_PREVIEW,
    compute_confusion_summary,
    parse_csv_rows,
)
from backend.database import (
    existing_log_lines,
    get_db,
    get_detection_settings,
    insert_event,
    insert_events_bulk,
)
from backend.log_monitor import format_access_log_line, monitor, parse_access_log_line
from backend.schemas import BatchScanRequest, MonitorAnalyzeRequest, MonitorStartRequest, ScanRequest
from ml.detect import detect, detect_batch

DEFAULT_UA = "SQL-Sniffer-Client"

router = APIRouter(prefix="/api", tags=["detection"])


@router.post("/scan", dependencies=[Depends(require_admin)])
def scan_query(body: ScanRequest, request: Request, db: Session = Depends(get_db)) -> dict[str, Any]:
    query = body.query.strip()
    if not query:
        raise HTTPException(status_code=400, detail="missing 'query'")

    cfg = get_detection_settings(db)
    model_id = body.model_id if body.model_id is not None else cfg["default_model_id"]
    threshold = body.threshold if body.threshold is not None else cfg["default_threshold"]

    method = (body.method or "GET").upper()
    req_path = body.path or "/search"
    ua = body.user_agent or request.headers.get("user-agent") or DEFAULT_UA

    result = detect(query, threshold=threshold, model_id=model_id, include_comparison=body.compare)
    log_line = format_access_log_line(method, req_path, query, ua)
    saved = insert_event(db, {
        **result, "method": method, "path": req_path, "user_agent": ua,
        "source": body.source or "scanner", "log_line": log_line,
    })
    notify_detection(saved)

    out = {**saved, "model_id": result["model_id"], "threshold": result["threshold"]}
    if "comparison" in result:
        out["comparison"] = result["comparison"]
    return out


@router.post("/scan/batch", dependencies=[Depends(require_admin)])
def scan_batch(body: BatchScanRequest, db: Session = Depends(get_db)) -> dict[str, Any]:
    queries, labels, _ = parse_csv_rows(body.csv)
    cfg = get_detection_settings(db)
    model_id = body.model_id if body.model_id is not None else cfg["default_model_id"]
    threshold = body.threshold if body.threshold is not None else cfg["default_threshold"]

    t0 = time.perf_counter()
    total = len(queries)
    attacks = 0
    lat_sum = 0.0
    max_risk = 0.0
    sample_attack = ""
    tp = tn = fp = fn = 0
    preview: list[dict[str, Any]] = []

    for start in range(0, total, BATCH_CHUNK_SIZE):
        chunk = queries[start : start + BATCH_CHUNK_SIZE]
        chunk_labels = labels[start : start + BATCH_CHUNK_SIZE] if labels is not None else None
        preds = detect_batch(chunk, threshold=threshold, model_id=model_id)
        payloads = []
        for idx, p in enumerate(preds):
            gt = chunk_labels[idx] if chunk_labels is not None else None
            payloads.append({
                **p,
                "method": "CSV",
                "path": "/batch",
                "user_agent": DEFAULT_UA,
                "source": "csv-batch",
                "log_line": None,
                "ground_truth": gt,
            })
            pred_val = 1 if p["prediction"] == 1 else 0
            if pred_val == 1:
                attacks += 1
                risk = float(p.get("confidence", 0.0)) * 100.0
                if risk >= max_risk:
                    max_risk = risk
                    sample_attack = str(p.get("query", ""))
            if gt is not None:
                if gt == 1 and pred_val == 1:
                    tp += 1
                elif gt == 0 and pred_val == 0:
                    tn += 1
                elif gt == 0 and pred_val == 1:
                    fp += 1
                else:
                    fn += 1
        lat_sum += sum(float(p.get("latency_ms", 0.0)) for p in preds)

        is_last = start + BATCH_CHUNK_SIZE >= total
        rows = insert_events_bulk(db, payloads, preview_limit=MAX_BATCH_PREVIEW if is_last else 0)
        if is_last:
            preview = rows

    if attacks > 0:
        notify_batch_summary(total, attacks, max_risk, sample_attack)

    confusion = compute_confusion_summary(tp, tn, fp, fn) if (tp + tn + fp + fn) > 0 else None
    return {
        "total": total,
        "attacks": attacks,
        "normal": total - attacks,
        "attack_rate": round(100.0 * attacks / total, 1),
        "avg_latency_ms": round(lat_sum / total, 3),
        "elapsed_ms": int((time.perf_counter() - t0) * 1000.0),
        "model_id": model_id,
        "threshold": threshold,
        "confusion": confusion,
        "truncated": total > len(preview),
        "results": preview,
    }


@router.get("/monitor/status")
def monitor_status() -> dict[str, Any]:
    return monitor.status()


@router.post("/monitor/start", dependencies=[Depends(require_admin)])
def monitor_start(body: MonitorStartRequest = MonitorStartRequest()) -> dict[str, Any]:
    return monitor.start(body.log_path)


@router.post("/monitor/stop", dependencies=[Depends(require_admin)])
def monitor_stop() -> dict[str, Any]:
    return monitor.stop()


@router.post("/monitor/analyze", dependencies=[Depends(require_admin)])
def monitor_analyze(body: MonitorAnalyzeRequest, db: Session = Depends(get_db)) -> dict[str, Any]:
    raw_lines = [line.strip() for line in body.lines.splitlines() if line.strip()]
    if not raw_lines:
        raise HTTPException(status_code=400, detail="No log lines provided.")

    unique_lines = list(dict.fromkeys(raw_lines))
    seen_in_db = existing_log_lines(db, unique_lines)
    new_lines = [ln for ln in unique_lines if ln not in seen_in_db]
    skipped_duplicates = len(raw_lines) - len(new_lines)

    parsed_items = [(ln, p) for ln in new_lines if (p := parse_access_log_line(ln))]
    if not parsed_items and skipped_duplicates == 0:
        raise HTTPException(status_code=400, detail="No valid Apache/Nginx log lines with query strings found")

    cfg = get_detection_settings(db)
    model_id = cfg["default_model_id"]
    threshold = cfg["default_threshold"]

    processed = 0
    attacks = 0
    preview: list[dict[str, Any]] = []
    for start in range(0, len(parsed_items), BATCH_CHUNK_SIZE):
        chunk = parsed_items[start : start + BATCH_CHUNK_SIZE]
        preds = detect_batch([p["query"] for _, p in chunk], threshold=threshold, model_id=model_id)
        payloads = [
            {**res, **parsed, "source": "log-import", "log_line": line}
            for (line, parsed), res in zip(chunk, preds)
        ]
        saved_rows = insert_events_bulk(db, payloads, preview_limit=len(payloads))
        processed += len(saved_rows)
        for ev in saved_rows:
            if ev["prediction"] == 1:
                attacks += 1
                notify_detection(ev)
        if len(preview) < MAX_BATCH_PREVIEW:
            preview.extend(saved_rows[: MAX_BATCH_PREVIEW - len(preview)])

    return {
        "processed": processed,
        "skipped_duplicates": skipped_duplicates,
        "attacks": attacks,
        "model_id": model_id,
        "threshold": threshold,
        "truncated": processed > len(preview),
        "results": preview,
    }
