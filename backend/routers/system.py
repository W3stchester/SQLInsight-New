"""Health, auth status, model metrics, detection settings, and system reset routes."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session

from backend.alerts import reset_alert_runtime_state
from backend.auth import extract_request_token, is_auth_required, require_admin, verify_admin_token
from backend.csv_utils import read_metrics_json
from backend.database import (
    clear_all_data,
    clear_events,
    get_db,
    get_detection_settings,
    update_detection_settings,
)
from backend.log_monitor import monitor
from backend.schemas import DetectionSettingsUpdateRequest
from ml.detect import VECTORIZER_PATH

VERSION = "1.1.0"

router = APIRouter(prefix="/api", tags=["system"])


@router.get("/health")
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


@router.get("/auth/status")
def auth_status(request: Request) -> dict[str, Any]:
    required = is_auth_required()
    authenticated = True if not required else verify_admin_token(extract_request_token(request))
    return {"auth_required": required, "authenticated": authenticated}


@router.post("/auth/verify", dependencies=[Depends(require_admin)])
def auth_verify() -> dict[str, Any]:
    return {"status": "ok", "authenticated": True}


@router.get("/model")
def get_model_metrics() -> JSONResponse:
    metrics = read_metrics_json()
    if metrics is None:
        raise HTTPException(status_code=404, detail="metrics not found")
    return JSONResponse(metrics)


@router.get("/settings/detection")
def api_get_detection_settings(db: Session = Depends(get_db)) -> dict[str, Any]:
    return get_detection_settings(db)


@router.put("/settings/detection", dependencies=[Depends(require_admin)])
def api_update_detection_settings(
    body: DetectionSettingsUpdateRequest,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    try:
        return update_detection_settings(db, body.default_model_id, body.default_threshold)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/reset", dependencies=[Depends(require_admin)])
def reset_events(db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"status": "ok", "cleared": clear_events(db)}


@router.post("/system/clear-all", dependencies=[Depends(require_admin)])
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
