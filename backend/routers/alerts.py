"""Email SMTP configuration, notification rules, test email, history, and digest flush routes."""
from __future__ import annotations

import math
from typing import Any

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from backend.alerts import (
    flush_digest,
    get_alert_settings,
    send_test_email,
    update_notification_settings,
    update_smtp_settings,
)
from backend.auth import require_admin
from backend.database import clear_alert_logs, get_db, list_alert_logs
from backend.schemas import AlertNotificationsUpdateRequest, AlertSmtpUpdateRequest, AlertTestRequest

MAX_PAGE_SIZE = 100

router = APIRouter(prefix="/api/alerts", tags=["alerts"])


@router.get("/settings", dependencies=[Depends(require_admin)])
def alerts_get_settings(db: Session = Depends(get_db)) -> dict[str, Any]:
    return get_alert_settings(db)


@router.put("/smtp", dependencies=[Depends(require_admin)])
def alerts_save_smtp(body: AlertSmtpUpdateRequest, db: Session = Depends(get_db)) -> dict[str, Any]:
    return update_smtp_settings(db, body)


@router.put("/notifications", dependencies=[Depends(require_admin)])
def alerts_save_notifications(body: AlertNotificationsUpdateRequest, db: Session = Depends(get_db)) -> dict[str, Any]:
    return update_notification_settings(db, body)


@router.post("/test", dependencies=[Depends(require_admin)])
def alerts_send_test(body: AlertTestRequest = AlertTestRequest(), db: Session = Depends(get_db)) -> dict[str, Any]:
    return send_test_email(db, body.recipient)


@router.get("/history", dependencies=[Depends(require_admin)])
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


@router.delete("/history", dependencies=[Depends(require_admin)])
def alerts_clear_history(db: Session = Depends(get_db)) -> dict[str, Any]:
    return {"status": "ok", "cleared": clear_alert_logs(db)}


@router.post("/digest/flush", dependencies=[Depends(require_admin)])
def alerts_flush_digest() -> dict[str, Any]:
    return flush_digest()
