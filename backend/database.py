"""SQLAlchemy engine, event queries, streaming export, settings, and alert history."""
from __future__ import annotations

import csv
import io
import json
import os
from collections.abc import Iterator
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from sqlalchemy import case, create_engine, func, or_, text
from sqlalchemy.orm import Session, sessionmaker

from backend.crypto import encrypt_secret, is_encrypted
from backend.models import AlertLog, AlertSettings, Base, Event, SystemSettings
from ml.detect import DEFAULT_THRESHOLD, MODEL_META, VALID_MODELS

RUNTIME_DIR = Path(__file__).resolve().parents[1] / "runtime"
RUNTIME_DIR.mkdir(parents=True, exist_ok=True)
DATABASE_URL = os.environ.get("DATABASE_URL") or f"sqlite:///{RUNTIME_DIR / 'sql-sniffer.db'}"

engine = create_engine(
    DATABASE_URL,
    connect_args={"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {},
    future=True,
)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine, future=True)

CSV_COLUMNS = [
    "id", "ts", "verdict", "risk_pct", "attack_type", "attack_type_method",
    "source", "method", "path", "latency_ms", "obfuscation_flags", "top_features", "query",
]


def now_utc_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _migrate_sqlite_columns() -> None:
    """Safely add new columns to existing SQLite databases without losing data."""
    if not DATABASE_URL.startswith("sqlite"):
        return
    with engine.begin() as conn:
        cols = {
            str(row[1])
            for row in conn.execute(text("PRAGMA table_info(alert_settings)")).fetchall()
        }
        if cols:
            if "cooldown_seconds" not in cols:
                conn.execute(text("ALTER TABLE alert_settings ADD COLUMN cooldown_seconds INTEGER NOT NULL DEFAULT 60"))
            if "digest_enabled" not in cols:
                conn.execute(text("ALTER TABLE alert_settings ADD COLUMN digest_enabled BOOLEAN NOT NULL DEFAULT 0"))
            if "digest_interval_minutes" not in cols:
                conn.execute(text("ALTER TABLE alert_settings ADD COLUMN digest_interval_minutes INTEGER NOT NULL DEFAULT 5"))


def _encrypt_legacy_smtp_passwords() -> None:
    """Migrate any pre-existing plaintext SMTP password rows to Fernet encryption."""
    with SessionLocal() as db:
        rows = db.query(AlertSettings).all()
        changed = False
        for row in rows:
            if row.smtp_password and not is_encrypted(row.smtp_password):
                row.smtp_password = encrypt_secret(row.smtp_password)
                changed = True
        if changed:
            db.commit()


def init_db() -> None:
    Base.metadata.create_all(bind=engine)
    if DATABASE_URL.startswith("sqlite"):
        with engine.begin() as conn:
            conn.execute(text("PRAGMA journal_mode=WAL"))
            conn.execute(text("PRAGMA synchronous=NORMAL"))
            conn.execute(text("CREATE INDEX IF NOT EXISTS idx_events_source ON events (source)"))
            conn.execute(text("CREATE INDEX IF NOT EXISTS idx_events_verdict ON events (verdict)"))
            conn.execute(text("CREATE INDEX IF NOT EXISTS idx_events_attack_type ON events (attack_type)"))
            conn.execute(text("CREATE INDEX IF NOT EXISTS idx_alert_logs_ts ON alert_logs (ts)"))
            conn.execute(text("CREATE INDEX IF NOT EXISTS idx_alert_logs_status ON alert_logs (status)"))
    _migrate_sqlite_columns()
    _encrypt_legacy_smtp_passwords()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


# ---- Global Detection Settings ----

def _get_or_create_system_settings(db: Session) -> SystemSettings:
    row = db.query(SystemSettings).filter(SystemSettings.id == 1).first()
    if row is None:
        row = SystemSettings(id=1, default_model_id="logistic_regression", default_threshold=DEFAULT_THRESHOLD)
        db.add(row)
        db.commit()
        db.refresh(row)
    return row


def get_detection_settings(db: Session) -> dict[str, Any]:
    row = _get_or_create_system_settings(db)
    model_id = row.default_model_id if row.default_model_id in VALID_MODELS else "logistic_regression"
    threshold = max(0.05, min(0.95, round(float(row.default_threshold), 2)))
    return {
        "default_model_id": model_id,
        "default_threshold": threshold,
        "available_models": [{"id": m_id, "name": m_name} for m_id, m_name in MODEL_META],
    }


def update_detection_settings(db: Session, model_id: str, threshold: float) -> dict[str, Any]:
    if model_id not in VALID_MODELS:
        raise ValueError(f"Unsupported model_id: '{model_id}'.")
    clamped = max(0.05, min(0.95, round(float(threshold), 2)))
    row = _get_or_create_system_settings(db)
    row.default_model_id = model_id
    row.default_threshold = clamped
    db.commit()
    db.refresh(row)
    return get_detection_settings(db)


# ---- Alert Delivery History ----

def record_alert_log(
    db: Session,
    *,
    kind: str,
    status: str,
    subject: str,
    recipients: list[str],
    source: str | None = None,
    risk_pct: float | None = None,
    event_count: int = 1,
    error: str | None = None,
) -> dict[str, Any]:
    entry = AlertLog(
        ts=now_utc_iso(),
        kind=kind,
        source=source,
        recipients_json=json.dumps(recipients),
        subject=subject[:300],
        risk_pct=round(float(risk_pct), 1) if risk_pct is not None else None,
        event_count=max(1, int(event_count)),
        status=status,
        error=(error[:500] if error else None),
    )
    db.add(entry)
    db.commit()
    db.refresh(entry)
    return entry.to_dict()


def list_alert_logs(
    db: Session,
    *,
    limit: int = 10,
    offset: int = 0,
    status: str | None = None,
) -> tuple[list[dict[str, Any]], int]:
    q = db.query(AlertLog)
    if status in ("sent", "failed", "suppressed"):
        q = q.filter(AlertLog.status == status)
    total = int(q.count())
    safe_limit = max(1, min(200, int(limit)))
    safe_offset = max(0, int(offset))
    rows = q.order_by(AlertLog.id.desc()).offset(safe_offset).limit(safe_limit).all()
    return [r.to_dict() for r in rows], total


def clear_alert_logs(db: Session) -> int:
    count = int(db.query(func.count(AlertLog.id)).scalar() or 0)
    db.query(AlertLog).delete()
    db.commit()
    return count


def clear_all_data(db: Session) -> dict[str, Any]:
    """Delete all events, alert logs, SMTP/notification settings, and global detection settings."""
    cleared_events = int(db.query(func.count(Event.id)).scalar() or 0)
    cleared_logs = int(db.query(func.count(AlertLog.id)).scalar() or 0)
    cleared_alerts = int(db.query(func.count(AlertSettings.id)).scalar() or 0)
    cleared_system = int(db.query(func.count(SystemSettings.id)).scalar() or 0)
    db.query(Event).delete()
    db.query(AlertLog).delete()
    db.query(AlertSettings).delete()
    db.query(SystemSettings).delete()
    db.commit()
    return {
        "cleared_events": cleared_events,
        "cleared_alert_logs": cleared_logs,
        "smtp_reset": cleared_alerts > 0,
        "detection_settings_reset": cleared_system > 0,
    }


# ---- Events ----

def _to_event_record(payload: dict[str, Any], ts: str) -> dict[str, Any]:
    return {
        "ts": payload.get("ts") or ts,
        "query": str(payload["query"]),
        "normalized_query": payload.get("normalized_query") or str(payload["query"]),
        "obfuscation_json": json.dumps(payload.get("obfuscation_flags") or []),
        "prediction": int(payload["prediction"]),
        "confidence": float(payload["confidence"]),
        "verdict": str(payload["verdict"]),
        "attack_type": payload.get("attack_type"),
        "attack_type_method": payload.get("attack_type_method"),
        "explanation_json": json.dumps(payload.get("explanation") or []),
        "latency_ms": float(payload.get("latency_ms") or 0.0),
        "method": payload.get("method"),
        "path": payload.get("path"),
        "user_agent": payload.get("user_agent"),
        "source": payload.get("source"),
        "log_line": payload.get("log_line"),
    }


def insert_event(db: Session, payload: dict[str, Any]) -> dict[str, Any]:
    event = Event(**_to_event_record(payload, now_utc_iso()))
    db.add(event)
    db.commit()
    db.refresh(event)
    return event.to_dict()


def insert_events_bulk(db: Session, payloads: list[dict[str, Any]], preview_limit: int = 20) -> list[dict[str, Any]]:
    """Bulk-insert many events in a single SQLite transaction and return the latest preview rows."""
    if not payloads:
        return []
    ts = now_utc_iso()
    records = [_to_event_record(p, ts) for p in payloads]
    db.bulk_insert_mappings(Event, records)
    db.commit()
    if preview_limit <= 0:
        return []
    take = min(preview_limit, len(records))
    rows = db.query(Event).order_by(Event.id.desc()).limit(take).all()
    rows.reverse()
    return [r.to_dict() for r in rows]


def _apply_event_filters(
    query,
    *,
    verdict: str | None = None,
    attack_type: str | None = None,
    source: str | None = None,
    min_risk: float | None = None,
    q: str | None = None,
    hours: float | None = None,
):
    if verdict in ("Suspicious", "Normal"):
        query = query.filter(Event.verdict == verdict)
    if attack_type and attack_type != "all":
        query = query.filter(Event.attack_type == attack_type)
    if source and source != "all":
        query = query.filter(Event.source == source)
    if min_risk and min_risk > 0:
        query = query.filter(Event.confidence >= max(0.0, min(1.0, min_risk / 100.0)))
    if q and q.strip():
        term = f"%{q.strip().lower()}%"
        query = query.filter(
            or_(func.lower(Event.query).like(term), func.lower(func.coalesce(Event.attack_type, "")).like(term))
        )
    if hours and hours > 0:
        since = (datetime.now(timezone.utc) - timedelta(hours=hours)).strftime("%Y-%m-%dT%H:%M:%SZ")
        query = query.filter(Event.ts >= since)
    return query


def count_events(
    db: Session,
    *,
    verdict: str | None = None,
    attack_type: str | None = None,
    source: str | None = None,
    min_risk: float | None = None,
    q: str | None = None,
    hours: float | None = None,
) -> int:
    query = _apply_event_filters(
        db.query(func.count(Event.id)),
        verdict=verdict,
        attack_type=attack_type,
        source=source,
        min_risk=min_risk,
        q=q,
        hours=hours,
    )
    return int(query.scalar() or 0)


def recent_events(
    db: Session,
    *,
    limit: int = 50,
    offset: int = 0,
    verdict: str | None = None,
    attack_type: str | None = None,
    source: str | None = None,
    min_risk: float | None = None,
    q: str | None = None,
    hours: float | None = None,
) -> list[dict[str, Any]]:
    query = _apply_event_filters(
        db.query(Event),
        verdict=verdict,
        attack_type=attack_type,
        source=source,
        min_risk=min_risk,
        q=q,
        hours=hours,
    )
    rows = (
        query.order_by(Event.id.desc())
        .offset(max(0, int(offset)))
        .limit(max(1, min(500, int(limit))))
        .all()
    )
    return [r.to_dict() for r in rows]


def iter_events_filtered(
    *,
    verdict: str | None = None,
    attack_type: str | None = None,
    source: str | None = None,
    min_risk: float | None = None,
    q: str | None = None,
    hours: float | None = None,
    batch_size: int = 1000,
) -> Iterator[dict[str, Any]]:
    """Stream all matching events using keyset pagination (bounded memory, no 500-row cap)."""
    last_id: int | None = None
    with SessionLocal() as db:
        while True:
            query = _apply_event_filters(
                db.query(Event),
                verdict=verdict,
                attack_type=attack_type,
                source=source,
                min_risk=min_risk,
                q=q,
                hours=hours,
            )
            if last_id is not None:
                query = query.filter(Event.id < last_id)
            rows = query.order_by(Event.id.desc()).limit(batch_size).all()
            if not rows:
                break
            for row in rows:
                yield row.to_dict()
            last_id = int(rows[-1].id)
            db.expunge_all()


def stream_events_csv(
    *,
    verdict: str | None = None,
    attack_type: str | None = None,
    source: str | None = None,
    min_risk: float | None = None,
    q: str | None = None,
    hours: float | None = None,
) -> Iterator[str]:
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(CSV_COLUMNS)
    yield buf.getvalue()
    buf.seek(0)
    buf.truncate(0)

    for e in iter_events_filtered(
        verdict=verdict, attack_type=attack_type, source=source, min_risk=min_risk, q=q, hours=hours
    ):
        writer.writerow([
            e["id"],
            e["ts"],
            e["verdict"],
            round(e["confidence"] * 100.0, 2),
            e.get("attack_type") or "",
            e.get("attack_type_method") or "",
            e.get("source") or "",
            e.get("method") or "",
            e.get("path") or "",
            e.get("latency_ms", 0.0),
            "|".join(e.get("obfuscation_flags") or []),
            "|".join(f"{c['label']}:{c['contribution']}" for c in (e.get("explanation") or [])),
            e["query"],
        ])
        yield buf.getvalue()
        buf.seek(0)
        buf.truncate(0)


def stream_events_json(
    *,
    total: int,
    verdict: str | None = None,
    attack_type: str | None = None,
    source: str | None = None,
    min_risk: float | None = None,
    q: str | None = None,
    hours: float | None = None,
) -> Iterator[str]:
    yield f'{{"exported_at": {json.dumps(now_utc_iso())}, "count": {int(total)}, "events": ['
    first = True
    for e in iter_events_filtered(
        verdict=verdict, attack_type=attack_type, source=source, min_risk=min_risk, q=q, hours=hours
    ):
        prefix = "" if first else ","
        first = False
        yield f"{prefix}{json.dumps(e)}"
    yield "]}"


def existing_log_lines(db: Session, lines: list[str], chunk_size: int = 500) -> set[str]:
    """Return the subset of log lines already stored in SQLite (chunked for SQL variable limits)."""
    if not lines:
        return set()
    found: set[str] = set()
    for start in range(0, len(lines), chunk_size):
        chunk = lines[start : start + chunk_size]
        rows = db.query(Event.log_line).filter(Event.log_line.in_(chunk)).all()
        for r in rows:
            if r[0]:
                found.add(str(r[0]))
    return found


def clear_events(db: Session) -> int:
    count = int(db.query(func.count(Event.id)).scalar() or 0)
    db.query(Event).delete()
    db.commit()
    return count


def get_stats(
    db: Session,
    *,
    verdict: str | None = None,
    attack_type: str | None = None,
    source: str | None = None,
    min_risk: float | None = None,
    q: str | None = None,
    hours: float | None = None,
) -> dict[str, Any]:
    """Aggregate exact dashboard totals, 24h timeline, and attack tags directly in SQL."""
    filter_kwargs = dict(
        verdict=verdict, attack_type=attack_type, source=source,
        min_risk=min_risk, q=q, hours=hours,
    )
    is_attack_expr = case((Event.prediction == 1, 1), else_=0)

    total_row = _apply_event_filters(
        db.query(func.count(Event.id), func.coalesce(func.sum(is_attack_expr), 0)),
        **filter_kwargs,
    ).one()
    total = int(total_row[0] or 0)
    attacks = int(total_row[1] or 0)

    now = datetime.now(timezone.utc)
    since_24h = (now - timedelta(hours=24)).strftime("%Y-%m-%dT%H:%M:%SZ")
    hour_col = func.substr(Event.ts, 1, 13)
    ts_rows = _apply_event_filters(
        db.query(
            hour_col,
            func.coalesce(func.sum(is_attack_expr), 0),
            func.coalesce(func.sum(case((Event.prediction == 1, 0), else_=1)), 0),
        ).filter(Event.ts >= since_24h),
        **filter_kwargs,
    ).group_by(hour_col).all()

    buckets: dict[str, tuple[int, int]] = {}
    attacks_24h = 0
    for bucket, atk_cnt, norm_cnt in ts_rows:
        a, n = int(atk_cnt or 0), int(norm_cnt or 0)
        buckets[str(bucket)] = (a, n)
        attacks_24h += a

    now_hour = now.replace(minute=0, second=0, microsecond=0)
    timeseries = []
    for i in range(23, -1, -1):
        b = (now_hour - timedelta(hours=i)).strftime("%Y-%m-%dT%H")
        atk, norm = buckets.get(b, (0, 0))
        timeseries.append({"bucket": f"{b}:00Z", "hour": f"{b[-2:]}:00", "attacks": atk, "normal": norm})

    tag_col = func.coalesce(Event.attack_type, "Generic / Obfuscated")
    type_rows = _apply_event_filters(
        db.query(tag_col, func.count(Event.id)).filter(Event.prediction == 1),
        **filter_kwargs,
    ).group_by(tag_col).order_by(func.count(Event.id).desc()).all()

    return {
        "totals": {
            "requests": total,
            "attacks": attacks,
            "normal": total - attacks,
            "attack_rate": round((100.0 * attacks) / total, 1) if total else 0.0,
        },
        "last_24h": {"attacks": attacks_24h},
        "timeseries": timeseries,
        "by_type": [{"type": str(k), "count": int(v)} for k, v in type_rows],
    }
