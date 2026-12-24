"""Events listing, review labels, timezone-aware streaming export, and stats routes."""
from __future__ import annotations

import asyncio
import math
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from backend.csv_utils import read_metrics_json
from backend.database import (
    count_events,
    format_iso_in_tz,
    get_db,
    get_stats,
    normalize_timezone,
    recent_events,
    stream_events_csv,
    stream_events_json,
    update_event_ground_truth,
)
from backend.realtime import broker
from backend.schemas import EventReviewUpdateRequest

MAX_PAGE_SIZE = 100

router = APIRouter(prefix="/api", tags=["events"])


@router.get("/events/stream")
async def stream_events(request: Request) -> StreamingResponse:
    """Push real-time notifications whenever events are created, reviewed, or cleared."""
    sub = broker.subscribe(asyncio.get_running_loop())

    async def event_generator():
        try:
            yield f"event: connected\ndata: {{\"seq\":{broker.current_seq()}}}\n\n"
            while True:
                if await request.is_disconnected():
                    break
                try:
                    message = await asyncio.wait_for(sub.queue.get(), timeout=15.0)
                    yield message
                except asyncio.TimeoutError:
                    yield ": keep-alive\n\n"
        finally:
            broker.unsubscribe(sub)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.patch("/events/{event_id}/review")
def review_event(
    event_id: int,
    body: EventReviewUpdateRequest,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    updated = update_event_ground_truth(db, event_id, body.ground_truth)
    if updated is None:
        raise HTTPException(status_code=404, detail="Event not found")
    return updated


@router.get("/events")
def list_events(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, ge=1, le=MAX_PAGE_SIZE),
    verdict: str | None = None,
    attack_type: str | None = None,
    source: str | None = None,
    min_risk: float | None = None,
    q: str | None = None,
    hours: float | None = None,
    review: str | None = None,
    tz: str | None = Query(default="Asia/Tehran"),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    resolved_tz = normalize_timezone(tz)
    filter_kwargs = dict(
        verdict=verdict, attack_type=attack_type, source=source,
        min_risk=min_risk, q=q, hours=hours, review=review,
    )
    total = count_events(db, **filter_kwargs)
    total_pages = max(1, math.ceil(total / page_size)) if total > 0 else 1
    safe_page = min(page, total_pages)
    offset = (safe_page - 1) * page_size
    events = recent_events(db, limit=page_size, offset=offset, **filter_kwargs)
    for ev in events:
        if ev.get("ts"):
            ev["ts"] = format_iso_in_tz(ev["ts"], resolved_tz)
    return {
        "timezone": resolved_tz,
        "events": events,
        "total": total,
        "page": safe_page,
        "page_size": page_size,
        "total_pages": total_pages,
        "truncated": total > len(events),
    }


@router.get("/events/export")
def export_events(
    format: str = Query(default="json"),
    verdict: str | None = None,
    attack_type: str | None = None,
    source: str | None = None,
    min_risk: float | None = None,
    q: str | None = None,
    hours: float | None = None,
    review: str | None = None,
    tz: str | None = Query(default="Asia/Tehran"),
    db: Session = Depends(get_db),
) -> StreamingResponse:
    resolved_tz = normalize_timezone(tz)
    suffix = "utc" if resolved_tz == "UTC" else "tehran"
    filter_kwargs = dict(
        verdict=verdict, attack_type=attack_type, source=source,
        min_risk=min_risk, q=q, hours=hours, review=review, tz=resolved_tz,
    )
    if format == "csv":
        return StreamingResponse(
            stream_events_csv(**filter_kwargs),
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="sql-sniffer-events-{suffix}.csv"'},
        )
    count_kwargs = {k: v for k, v in filter_kwargs.items() if k != "tz"}
    total = count_events(db, **count_kwargs)
    return StreamingResponse(
        stream_events_json(total=total, **filter_kwargs),
        media_type="application/json; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="sql-sniffer-events-{suffix}.json"'},
    )


@router.get("/stats")
def stats(
    verdict: str | None = None,
    attack_type: str | None = None,
    source: str | None = None,
    min_risk: float | None = None,
    q: str | None = None,
    hours: float | None = None,
    review: str | None = None,
    tz: str | None = Query(default="Asia/Tehran"),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    resolved_tz = normalize_timezone(tz)
    data = get_stats(
        db, verdict=verdict, attack_type=attack_type, source=source,
        min_risk=min_risk, q=q, hours=hours, review=review,
    )
    for row in data.get("timeseries") or []:
        if row.get("bucket"):
            converted = format_iso_in_tz(row["bucket"], resolved_tz)
            row["bucket"] = converted
            row["hour"] = converted[11:16]
    data["timezone"] = resolved_tz
    metrics = read_metrics_json()
    if metrics and isinstance(metrics.get("headline"), dict):
        data["model"] = metrics["headline"]
    return data
