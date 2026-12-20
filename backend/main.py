"""SQL-Sniffer FastAPI backend: REST API (/api/*), ML inference, SQLite, and React SPA."""
from __future__ import annotations

import io
import json
import math
import time
from pathlib import Path
from typing import Any

import pandas as pd
from fastapi import Depends, FastAPI, HTTPException, Query, Request
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy.orm import Session

from backend.alerts import (
    flush_digest, get_alert_settings, notify_batch_summary, notify_detection,
    reset_alert_runtime_state, send_test_email, update_notification_settings, update_smtp_settings,
)
from backend.auth import extract_request_token, is_auth_required, require_admin, verify_admin_token
from backend.database import (
    clear_alert_logs, clear_all_data, clear_events, count_events, existing_log_lines, get_db,
    get_detection_settings, get_stats, init_db, insert_event, insert_events_bulk,
    list_alert_logs, recent_events, stream_events_csv, stream_events_json,
    update_detection_settings,
)
from backend.log_monitor import format_access_log_line, monitor, parse_access_log_line
from backend.schemas import (
    AlertNotificationsUpdateRequest, AlertSmtpUpdateRequest, AlertTestRequest,
    BatchScanRequest, DetectionSettingsUpdateRequest,
    MonitorAnalyzeRequest, MonitorStartRequest, ScanRequest,
)
from ml.detect import VECTORIZER_PATH, _load_bundle, detect, detect_batch

VERSION = "1.1.0"
DEFAULT_UA = "SQL-Sniffer-Client"
MAX_BATCH_ROWS = 200_000
MAX_BATCH_BYTES = 100 * 1024 * 1024  # 100 MB
BATCH_CHUNK_SIZE = 2_000
MAX_BATCH_PREVIEW = 20
MAX_PAGE_SIZE = 100
ROOT_DIR = Path(__file__).resolve().parents[1]
METRICS_PATH = ROOT_DIR / "ml" / "artifacts" / "metrics.json"
FRONTEND_DIST = ROOT_DIR / "frontend" / "dist"

app = FastAPI(
    title="SQL-Sniffer API",
    description="ML-powered SQL Injection IDS (FastAPI + SQLAlchemy + Pydantic + pandas + scikit-learn).",
    version=VERSION,
)


def _read_metrics() -> dict[str, Any] | None:
    if not METRICS_PATH.exists():
        return None
    try:
        return json.loads(METRICS_PATH.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def _parse_csv_queries(csv_text: str, max_rows: int = MAX_BATCH_ROWS) -> list[str]:
    """Read CSV with pandas and raise clear errors on invalid or oversized files."""
    if len(csv_text.encode("utf-8")) > MAX_BATCH_BYTES:
        raise HTTPException(status_code=413, detail="CSV exceeds maximum allowed size of 100 MB.")
    text = csv_text.strip()
    if not text:
        raise HTTPException(status_code=400, detail="CSV file is empty.")
    try:
        df = pd.read_csv(io.StringIO(text), dtype=str, keep_default_na=False, nrows=max_rows + 1)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Malformed CSV format: {exc}") from exc
    if df.empty:
        first_line = text.splitlines()[0].strip().lower()
        if len(text.splitlines()) <= 1 and first_line not in ("query", "payload", "input"):
            return [text]
        raise HTTPException(status_code=400, detail="CSV has no data rows to scan.")

    lower_cols = {str(c).strip().lower(): c for c in df.columns}
    col = next((lower_cols[k] for k in ("query", "payload", "input") if k in lower_cols), None)
    if col:
        series = df[col]
    else:
        try:
            series = pd.read_csv(
                io.StringIO(text), header=None, dtype=str, keep_default_na=False, nrows=max_rows + 1,
            ).iloc[:, 0]
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"Malformed CSV format: {exc}") from exc

    queries = [str(v).strip() for v in series.tolist() if str(v).strip()]
    if not queries:
        raise HTTPException(status_code=400, detail="No non-empty SQL queries found in the CSV column.")
    if len(queries) > max_rows:
        raise HTTPException(
            status_code=400,
            detail=f"CSV has more than {max_rows:,} rows; maximum allowed is {max_rows:,} rows.",
        )
    return queries


@app.on_event("startup")
def on_startup() -> None:
    init_db()
    if VECTORIZER_PATH.exists():
        _load_bundle()


# ---- Health, Model Metrics & Global Detection Settings ----

@app.get("/api/health")
def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "version": VERSION,
        "engine": "fastapi+sklearn",
        "model_loaded": VECTORIZER_PATH.exists(),
        "storage": "sqlite+sqlalchemy",
        "monitor_running": monitor.running,
        "auth_required": is_auth_required(),
    }


@app.get("/api/auth/status")
def auth_status(request: Request) -> dict[str, Any]:
    required = is_auth_required()
    authenticated = True if not required else verify_admin_token(extract_request_token(request))
    return {"auth_required": required, "authenticated": authenticated}


@app.post("/api/auth/verify", dependencies=[Depends(require_admin)])
def auth_verify() -> dict[str, Any]:
    return {"status": "ok", "authenticated": True}


@app.get("/api/model")
def get_model_metrics() -> JSONResponse:
    metrics = _read_metrics()
    if metrics is None:
        raise HTTPException(status_code=404, detail="metrics not found")
    return JSONResponse(metrics)


@app.get("/api/settings/detection")
def api_get_detection_settings(db: Session = Depends(get_db)) -> dict[str, Any]:
    return get_detection_settings(db)


@app.put("/api/settings/detection", dependencies=[Depends(require_admin)])
def api_update_detection_settings(
    body: DetectionSettingsUpdateRequest,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    try:
        return update_detection_settings(db, body.default_model_id, body.default_threshold)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


# ---- Detection Endpoints ----

@app.post("/api/scan", dependencies=[Depends(require_admin)])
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


@app.post("/api/scan/batch", dependencies=[Depends(require_admin)])
def scan_batch(body: BatchScanRequest, db: Session = Depends(get_db)) -> dict[str, Any]:
    queries = _parse_csv_queries(body.csv)
    cfg = get_detection_settings(db)
    model_id = body.model_id if body.model_id is not None else cfg["default_model_id"]
    threshold = body.threshold if body.threshold is not None else cfg["default_threshold"]

    t0 = time.perf_counter()
    total = len(queries)
    attacks = 0
    lat_sum = 0.0
    max_risk = 0.0
    sample_attack = ""
    preview: list[dict[str, Any]] = []

    for start in range(0, total, BATCH_CHUNK_SIZE):
        chunk = queries[start : start + BATCH_CHUNK_SIZE]
        preds = detect_batch(chunk, threshold=threshold, model_id=model_id)
        payloads = [
            {**p, "method": "CSV", "path": "/batch", "user_agent": DEFAULT_UA, "source": "csv-batch", "log_line": None}
            for p in preds
        ]
        for p in preds:
            if p["prediction"] == 1:
                attacks += 1
                risk = float(p.get("confidence", 0.0)) * 100.0
                if risk >= max_risk:
                    max_risk = risk
                    sample_attack = str(p.get("query", ""))
        lat_sum += sum(float(p.get("latency_ms", 0.0)) for p in preds)

        is_last = start + BATCH_CHUNK_SIZE >= total
        rows = insert_events_bulk(db, payloads, preview_limit=MAX_BATCH_PREVIEW if is_last else 0)
        if is_last:
            preview = rows

    if attacks > 0:
        notify_batch_summary(total, attacks, max_risk, sample_attack)

    return {
        "total": total,
        "attacks": attacks,
        "normal": total - attacks,
        "attack_rate": round(100.0 * attacks / total, 1),
        "avg_latency_ms": round(lat_sum / total, 3),
        "elapsed_ms": int((time.perf_counter() - t0) * 1000.0),
        "model_id": model_id,
        "threshold": threshold,
        "truncated": total > len(preview),
        "results": preview,
    }


# ---- Log Monitor Endpoints ----

@app.get("/api/monitor/status")
def monitor_status() -> dict[str, Any]:
    return monitor.status()


@app.post("/api/monitor/start", dependencies=[Depends(require_admin)])
def monitor_start(body: MonitorStartRequest = MonitorStartRequest()) -> dict[str, Any]:
    return monitor.start(body.log_path)


@app.post("/api/monitor/stop", dependencies=[Depends(require_admin)])
def monitor_stop() -> dict[str, Any]:
    return monitor.stop()


@app.post("/api/monitor/analyze", dependencies=[Depends(require_admin)])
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


# ---- Email Alerts, History, Digest & SMTP Endpoints ----

@app.get("/api/alerts/settings", dependencies=[Depends(require_admin)])
def alerts_get_settings(db: Session = Depends(get_db)) -> dict[str, Any]:
    return get_alert_settings(db)


@app.put("/api/alerts/smtp", dependencies=[Depends(require_admin)])
def alerts_save_smtp(body: AlertSmtpUpdateRequest, db: Session = Depends(get_db)) -> dict[str, Any]:
    return update_smtp_settings(db, body)


@app.put("/api/alerts/notifications", dependencies=[Depends(require_admin)])
def alerts_save_notifications(body: AlertNotificationsUpdateRequest, db: Session = Depends(get_db)) -> dict[str, Any]:
    return update_notification_settings(db, body)


@app.post("/api/alerts/test", dependencies=[Depends(require_admin)])
def alerts_send_test(body: AlertTestRequest = AlertTestRequest(), db: Session = Depends(get_db)) -> dict[str, Any]:
    return send_test_email(db, body.recipient)


@app.get("/api/alerts/history", dependencies=[Depends(require_admin)])
def alerts_history(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=10, ge=1, le=MAX_PAGE_SIZE),
    status: str | None = None,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    _, total = list_alert_logs(db, limit=1, offset=0, status=status)
    total_pages = max(1, math.ceil(total / page_size)) if total > 0 else 1
    safe_page = min(page, total_pages)
    offset = (safe_page - 1) * page_size
    items, _ = list_alert_logs(db, limit=page_size, offset=offset, status=status)
    return {
        "items": items,
        "total": total,
        "page": safe_page,
        "page_size": page_size,
        "total_pages": total_pages,
    }


@app.delete("/api/alerts/history", dependencies=[Depends(require_admin)])
def alerts_clear_history(db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"status": "ok", "cleared": clear_alert_logs(db)}


@app.post("/api/alerts/digest/flush", dependencies=[Depends(require_admin)])
def alerts_flush_digest() -> dict[str, Any]:
    return flush_digest()


# ---- Events, Pagination, Stats & Streaming Export ----

@app.post("/api/reset", dependencies=[Depends(require_admin)])
def reset_events(db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"status": "ok", "cleared": clear_events(db)}


@app.post("/api/system/clear-all", dependencies=[Depends(require_admin)])
def system_clear_all(db: Session = Depends(get_db)) -> dict[str, Any]:
    monitor_was_running = monitor.running
    if monitor_was_running:
        monitor.stop()
    reset_alert_runtime_state()
    cleared = clear_all_data(db)
    return {
        "status": "ok",
        **cleared,
        "monitor_stopped": monitor_was_running,
    }


@app.get("/api/events")
def list_events(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, ge=1, le=MAX_PAGE_SIZE),
    verdict: str | None = None,
    attack_type: str | None = None,
    source: str | None = None,
    min_risk: float | None = None,
    q: str | None = None,
    hours: float | None = None,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    filter_kwargs = dict(
        verdict=verdict, attack_type=attack_type, source=source,
        min_risk=min_risk, q=q, hours=hours,
    )
    total = count_events(db, **filter_kwargs)
    total_pages = max(1, math.ceil(total / page_size)) if total > 0 else 1
    safe_page = min(page, total_pages)
    offset = (safe_page - 1) * page_size
    events = recent_events(db, limit=page_size, offset=offset, **filter_kwargs)
    return {
        "events": events,
        "total": total,
        "page": safe_page,
        "page_size": page_size,
        "total_pages": total_pages,
        "truncated": total > len(events),
    }


@app.get("/api/events/export", dependencies=[Depends(require_admin)])
def export_events(
    format: str = Query(default="json"),
    verdict: str | None = None,
    attack_type: str | None = None,
    source: str | None = None,
    min_risk: float | None = None,
    q: str | None = None,
    hours: float | None = None,
    db: Session = Depends(get_db),
) -> StreamingResponse:
    filter_kwargs = dict(
        verdict=verdict, attack_type=attack_type, source=source,
        min_risk=min_risk, q=q, hours=hours,
    )
    if format == "csv":
        return StreamingResponse(
            stream_events_csv(**filter_kwargs),
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": 'attachment; filename="sql-sniffer-events.csv"'},
        )
    total = count_events(db, **filter_kwargs)
    return StreamingResponse(
        stream_events_json(total=total, **filter_kwargs),
        media_type="application/json; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="sql-sniffer-events.json"'},
    )


@app.get("/api/stats")
def stats(
    verdict: str | None = None,
    attack_type: str | None = None,
    source: str | None = None,
    min_risk: float | None = None,
    q: str | None = None,
    hours: float | None = None,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    data = get_stats(
        db, verdict=verdict, attack_type=attack_type, source=source, min_risk=min_risk, q=q, hours=hours
    )
    metrics = _read_metrics()
    if metrics and isinstance(metrics.get("headline"), dict):
        data["model"] = metrics["headline"]
    return data


# ---- Built React SPA ----

if (FRONTEND_DIST / "assets").exists():
    app.mount("/assets", StaticFiles(directory=FRONTEND_DIST / "assets"), name="assets")


@app.get("/{full_path:path}", include_in_schema=False)
def serve_spa(full_path: str) -> FileResponse:
    if full_path.startswith("api/"):
        raise HTTPException(status_code=404, detail="not found")
    if FRONTEND_DIST.exists():
        candidate = (FRONTEND_DIST / full_path).resolve()
        if full_path and candidate.is_file() and str(candidate).startswith(str(FRONTEND_DIST.resolve())):
            return FileResponse(candidate)
        if (FRONTEND_DIST / "index.html").exists():
            return FileResponse(FRONTEND_DIST / "index.html")
    raise HTTPException(status_code=503, detail="React frontend not built. Run `npm run build`.")
