"""SQLite-backed email alert settings, encrypted SMTP secrets, cooldown/digest, and delivery logs."""
from __future__ import annotations

import json
import re
import smtplib
import ssl
import threading
import time
from collections import Counter
from email.message import EmailMessage
from typing import Any

from fastapi import HTTPException
from sqlalchemy.orm import Session

from backend.crypto import decrypt_secret, encrypt_secret, is_encrypted
from backend.database import SessionLocal, record_alert_log
from backend.models import AlertSettings
from backend.schemas import AlertNotificationsUpdateRequest, AlertSmtpUpdateRequest

VALID_SOURCES = ("scanner", "csv-batch", "log-import", "log-monitor")
VALID_ENCRYPTIONS = ("STARTTLS", "SSL/TLS", "None")
_EMAIL_RE = re.compile(r"^[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}$")
_HOST_RE = re.compile(r"^[A-Za-z0-9.\-]+$")
_SMTP_TIMEOUT_SEC = 10

_alert_lock = threading.Lock()
_last_sent_by_key: dict[tuple[str, str], float] = {}
_digest_buffer: list[dict[str, Any]] = []
_digest_timer: threading.Timer | None = None


def reset_alert_runtime_state() -> None:
    """Clear in-memory cooldown timestamps and queued digest events (used by tests)."""
    global _digest_timer
    with _alert_lock:
        _last_sent_by_key.clear()
        _digest_buffer.clear()
        if _digest_timer is not None:
            _digest_timer.cancel()
            _digest_timer = None


def get_pending_digest_count() -> int:
    with _alert_lock:
        return len(_digest_buffer)


def _clean_list(raw: str | None) -> list[str]:
    if not raw:
        return []
    try:
        data = json.loads(raw)
        return [str(x) for x in data] if isinstance(data, list) else []
    except (TypeError, ValueError):
        return []


def _validate_email(addr: str, label: str = "email") -> str:
    cleaned = addr.strip()
    if any(ch in cleaned for ch in ("\r", "\n")) or not _EMAIL_RE.match(cleaned):
        raise HTTPException(status_code=400, detail=f"Invalid {label} address: '{cleaned}'.")
    return cleaned


def _get_or_create_row(db: Session) -> AlertSettings:
    row = db.query(AlertSettings).filter(AlertSettings.id == 1).first()
    if row is None:
        row = AlertSettings(id=1)
        db.add(row)
        db.commit()
        db.refresh(row)
    return row


def serialize_settings(row: AlertSettings) -> dict[str, Any]:
    """Return safe alert configuration without ever exposing plaintext or ciphertext SMTP passwords."""
    recipients = _clean_list(row.recipients_json)
    active_raw = _clean_list(row.active_recipients_json)
    active_recipients = [r for r in active_raw if r in recipients] if recipients else []
    sources_raw = _clean_list(row.enabled_sources_json)
    enabled_sources = [s for s in sources_raw if s in VALID_SOURCES]
    has_password = bool(row.smtp_password)
    _, decrypt_ok = decrypt_secret(row.smtp_password) if has_password else ("", True)
    smtp_ready = bool(
        row.smtp_enabled
        and row.smtp_host.strip()
        and row.sender_email.strip()
        and recipients
        and ((has_password and decrypt_ok) or not row.smtp_username.strip())
    )
    return {
        "notify_enabled": bool(row.notify_enabled),
        "active_recipients": active_recipients,
        "enabled_sources": enabled_sources,
        "min_risk": int(row.min_risk),
        "cooldown_seconds": int(row.cooldown_seconds if row.cooldown_seconds is not None else 60),
        "digest_enabled": bool(row.digest_enabled),
        "digest_interval_minutes": int(row.digest_interval_minutes or 5),
        "pending_digest_count": get_pending_digest_count(),
        "smtp_enabled": bool(row.smtp_enabled),
        "smtp_configured": smtp_ready,
        "smtp_host": row.smtp_host or "",
        "smtp_port": int(row.smtp_port or 587),
        "smtp_encryption": row.smtp_encryption if row.smtp_encryption in VALID_ENCRYPTIONS else "STARTTLS",
        "smtp_username": row.smtp_username or "",
        "password_set": has_password,
        "password_encrypted": is_encrypted(row.smtp_password) if has_password else True,
        "password_decrypt_error": bool(has_password and not decrypt_ok),
        "sender_email": row.sender_email or "",
        "recipients": recipients,
        "available_sources": list(VALID_SOURCES),
    }


def get_alert_settings(db: Session) -> dict[str, Any]:
    return serialize_settings(_get_or_create_row(db))


def update_smtp_settings(db: Session, body: AlertSmtpUpdateRequest) -> dict[str, Any]:
    row = _get_or_create_row(db)
    host = body.smtp_host.strip()
    if host and (any(ch in host for ch in ("\r", "\n")) or not _HOST_RE.match(host)):
        raise HTTPException(status_code=400, detail="Invalid SMTP hostname.")
    if body.smtp_encryption not in VALID_ENCRYPTIONS:
        raise HTTPException(status_code=400, detail="Encryption must be STARTTLS, SSL/TLS, or None.")

    sender = _validate_email(body.sender_email, "sender") if body.sender_email.strip() else ""
    username = body.smtp_username.strip()
    if any(ch in username for ch in ("\r", "\n")):
        raise HTTPException(status_code=400, detail="Invalid SMTP username.")

    clean_recipients: list[str] = []
    seen: set[str] = set()
    for r in body.recipients:
        if not str(r).strip():
            continue
        email = _validate_email(str(r), "recipient")
        if email.lower() not in seen:
            seen.add(email.lower())
            clean_recipients.append(email)

    row.smtp_enabled = bool(body.smtp_enabled)
    row.smtp_host = host
    row.smtp_port = int(body.smtp_port)
    row.smtp_encryption = body.smtp_encryption
    row.smtp_username = username
    row.sender_email = sender
    row.recipients_json = json.dumps(clean_recipients)

    if body.clear_password:
        row.smtp_password = ""
    elif body.smtp_password is not None and body.smtp_password != "":
        row.smtp_password = encrypt_secret(body.smtp_password)
    elif row.smtp_password and not is_encrypted(row.smtp_password):
        row.smtp_password = encrypt_secret(row.smtp_password)

    prev_active = [r for r in _clean_list(row.active_recipients_json) if r in clean_recipients]
    if not prev_active and clean_recipients:
        prev_active = list(clean_recipients)
    row.active_recipients_json = json.dumps(prev_active)

    db.commit()
    db.refresh(row)
    return serialize_settings(row)


def update_notification_settings(db: Session, body: AlertNotificationsUpdateRequest) -> dict[str, Any]:
    row = _get_or_create_row(db)
    saved_recipients = _clean_list(row.recipients_json)
    active = [r for r in body.active_recipients if r in saved_recipients]
    sources = [s for s in body.enabled_sources if s in VALID_SOURCES]
    if not sources:
        raise HTTPException(status_code=400, detail="Select at least one event source.")

    row.notify_enabled = bool(body.notify_enabled)
    row.active_recipients_json = json.dumps(active)
    row.enabled_sources_json = json.dumps(sources)
    row.min_risk = max(50, min(100, int(body.min_risk)))
    row.cooldown_seconds = max(0, min(86400, int(body.cooldown_seconds)))
    row.digest_enabled = bool(body.digest_enabled)
    row.digest_interval_minutes = max(1, min(1440, int(body.digest_interval_minutes)))

    db.commit()
    db.refresh(row)
    return serialize_settings(row)


def _send_email_sync(cfg: AlertSettings, to_addrs: list[str], subject: str, body_text: str) -> None:
    if not cfg.smtp_host.strip():
        raise RuntimeError("SMTP hostname is not configured.")
    if not cfg.sender_email.strip():
        raise RuntimeError("Sender email is not configured.")
    if not to_addrs:
        raise RuntimeError("No recipient emails configured.")

    password, decrypt_ok = decrypt_secret(cfg.smtp_password)
    if cfg.smtp_username and cfg.smtp_password and not decrypt_ok:
        raise RuntimeError("Saved SMTP password could not be decrypted with the current secret key. Re-enter and save it.")

    safe_subject = subject.replace("\r", " ").replace("\n", " ").strip()
    msg = EmailMessage()
    msg["From"] = cfg.sender_email.strip()
    msg["To"] = ", ".join(to_addrs)
    msg["Subject"] = safe_subject
    msg.set_content(body_text)

    host = cfg.smtp_host.strip()
    port = int(cfg.smtp_port or 587)
    enc = cfg.smtp_encryption

    if enc == "SSL/TLS":
        ctx = ssl.create_default_context()
        with smtplib.SMTP_SSL(host, port, timeout=_SMTP_TIMEOUT_SEC, context=ctx) as server:
            if cfg.smtp_username:
                server.login(cfg.smtp_username, password)
            server.send_message(msg)
    else:
        with smtplib.SMTP(host, port, timeout=_SMTP_TIMEOUT_SEC) as server:
            if enc == "STARTTLS":
                server.starttls(context=ssl.create_default_context())
            if cfg.smtp_username:
                server.login(cfg.smtp_username, password)
            server.send_message(msg)


def send_test_email(db: Session, recipient: str | None = None) -> dict[str, Any]:
    row = _get_or_create_row(db)
    saved_recipients = _clean_list(row.recipients_json)
    if recipient and recipient.strip():
        targets = [_validate_email(recipient, "test recipient")]
    else:
        targets = saved_recipients

    if not row.smtp_host.strip() or not row.sender_email.strip():
        raise HTTPException(status_code=400, detail="Save SMTP hostname and sender email first.")
    if not targets:
        raise HTTPException(status_code=400, detail="Add at least one recipient email first.")

    subject = "[SQL-Sniffer] Test alert email"
    try:
        _send_email_sync(
            row,
            targets,
            subject,
            "This is a test notification from SQL-Sniffer.\nYour SMTP configuration is working properly.",
        )
        record_alert_log(db, kind="test", status="sent", subject=subject, recipients=targets, source="manual")
    except Exception as exc:
        record_alert_log(
            db, kind="test", status="failed", subject=subject, recipients=targets, source="manual", error=str(exc)
        )
        raise HTTPException(status_code=400, detail=f"SMTP delivery failed: {exc}") from exc
    return {"status": "sent", "recipients": targets}


def _resolve_targets(row: AlertSettings) -> list[str]:
    recipients = _clean_list(row.recipients_json)
    active = [r for r in _clean_list(row.active_recipients_json) if r in recipients]
    return active if active else recipients


def _should_notify(row: AlertSettings | None, source: str, max_risk_pct: float) -> bool:
    if not row or not row.smtp_enabled or not row.notify_enabled:
        return False
    if max_risk_pct < float(row.min_risk):
        return False
    if source not in _clean_list(row.enabled_sources_json):
        return False
    return bool(_resolve_targets(row))


def _send_and_log(
    *,
    kind: str,
    source: str,
    subject: str,
    body_text: str,
    risk_pct: float,
    event_count: int = 1,
) -> dict[str, Any] | None:
    try:
        with SessionLocal() as db:
            row = db.query(AlertSettings).filter(AlertSettings.id == 1).first()
            if not _should_notify(row, source, risk_pct) and kind != "digest":
                return None
            if not row or not row.smtp_enabled or not row.notify_enabled:
                return None
            targets = _resolve_targets(row)
            if not targets:
                return None
            try:
                _send_email_sync(row, targets, subject, body_text)
                return record_alert_log(
                    db, kind=kind, status="sent", subject=subject, recipients=targets,
                    source=source, risk_pct=risk_pct, event_count=event_count,
                )
            except Exception as exc:
                return record_alert_log(
                    db, kind=kind, status="failed", subject=subject, recipients=targets,
                    source=source, risk_pct=risk_pct, event_count=event_count, error=str(exc),
                )
    except Exception:
        return None


def _schedule_digest_timer(delay_seconds: float) -> None:
    global _digest_timer
    with _alert_lock:
        if _digest_timer is not None and _digest_timer.is_alive():
            return
        timer = threading.Timer(max(1.0, delay_seconds), flush_digest)
        timer.daemon = True
        _digest_timer = timer
        timer.start()


def flush_digest() -> dict[str, Any]:
    """Send one aggregated digest email for all buffered detection events."""
    global _digest_timer
    with _alert_lock:
        items = list(_digest_buffer)
        _digest_buffer.clear()
        if _digest_timer is not None:
            _digest_timer.cancel()
            _digest_timer = None

    if not items:
        return {"status": "empty", "count": 0}

    count = len(items)
    max_risk = max(float(it["risk_pct"]) for it in items)
    by_tag = Counter(str(it["tag"]) for it in items)
    by_source = Counter(str(it["source"]) for it in items)
    top_tags = ", ".join(f"{tag} ({n})" for tag, n in by_tag.most_common(6))
    src_summary = ", ".join(f"{src} ({n})" for src, n in by_source.most_common(6))
    samples = "\n".join(
        f"- [{it['source']} | {it['risk_pct']:.1f}% | {it['tag']}] {str(it['query'])[:160]}"
        for it in items[:5]
    )
    subject = f"[SQL-Sniffer] Alert digest: {count:,} suspicious events (max {max_risk:.0f}%)"
    body = (
        f"SQL-Sniffer aggregated alert digest.\n\n"
        f"Events included : {count:,}\n"
        f"Highest risk    : {max_risk:.1f}%\n"
        f"Sources         : {src_summary}\n"
        f"Attack tags     : {top_tags}\n\n"
        f"Sample payloads:\n{samples}\n"
    )
    primary_source = by_source.most_common(1)[0][0]
    logged = _send_and_log(
        kind="digest",
        source=primary_source,
        subject=subject,
        body_text=body,
        risk_pct=max_risk,
        event_count=count,
    )
    return {
        "status": logged["status"] if logged else "skipped",
        "count": count,
        "log": logged,
    }


def notify_detection(event: dict[str, Any], *, async_send: bool = True) -> None:
    """Apply rules, cooldown throttling, or digest buffering for one suspicious detection."""
    if int(event.get("prediction", 0)) != 1:
        return
    risk_pct = round(float(event.get("confidence", 0.0)) * 100.0, 1)
    source = str(event.get("source") or "scanner")
    tag = str(event.get("attack_type") or "Generic / Obfuscated")
    query = str(event.get("query") or "")[:400]

    with SessionLocal() as db:
        row = db.query(AlertSettings).filter(AlertSettings.id == 1).first()
        if not _should_notify(row, source, risk_pct):
            return
        targets = _resolve_targets(row)
        digest_on = bool(row.digest_enabled)
        digest_minutes = max(1, int(row.digest_interval_minutes or 5))
        cooldown_sec = max(0, int(row.cooldown_seconds if row.cooldown_seconds is not None else 60))

    if digest_on:
        with _alert_lock:
            _digest_buffer.append({
                "source": source, "tag": tag, "risk_pct": risk_pct,
                "query": query, "ts": event.get("ts") or "",
            })
        _schedule_digest_timer(digest_minutes * 60.0)
        return

    subject = f"[SQL-Sniffer] {tag} detected ({risk_pct:.0f}% risk)"
    if cooldown_sec > 0:
        key = (source, tag)
        now_mono = time.monotonic()
        with _alert_lock:
            last_ts = _last_sent_by_key.get(key)
            if last_ts is not None and (now_mono - last_ts) < cooldown_sec:
                remaining = int(max(1, round(cooldown_sec - (now_mono - last_ts))))
                with SessionLocal() as db:
                    record_alert_log(
                        db,
                        kind="detection",
                        status="suppressed",
                        subject=subject,
                        recipients=targets,
                        source=source,
                        risk_pct=risk_pct,
                        error=f"Suppressed by {cooldown_sec}s cooldown ({remaining}s remaining)",
                    )
                return
            _last_sent_by_key[key] = now_mono

    body = (
        f"SQL-Sniffer detected a suspicious request.\n\n"
        f"Risk score : {risk_pct:.1f}%\n"
        f"Attack tag : {tag} (post-detection rule tag)\n"
        f"Source     : {source}\n"
        f"Request    : {event.get('method') or '-'} {event.get('path') or '-'}\n"
        f"Time (UTC) : {event.get('ts') or '-'}\n\n"
        f"Payload:\n{query}\n"
    )
    if async_send:
        threading.Thread(
            target=_send_and_log,
            kwargs={
                "kind": "detection", "source": source, "subject": subject,
                "body_text": body, "risk_pct": risk_pct, "event_count": 1,
            },
            daemon=True,
        ).start()
    else:
        _send_and_log(
            kind="detection", source=source, subject=subject,
            body_text=body, risk_pct=risk_pct, event_count=1,
        )


def notify_batch_summary(
    total: int,
    attacks: int,
    max_risk_pct: float,
    sample_payload: str,
    *,
    async_send: bool = True,
) -> None:
    """Send a single summary email for CSV batch scans instead of flooding SMTP per row."""
    if attacks <= 0:
        return
    with SessionLocal() as db:
        row = db.query(AlertSettings).filter(AlertSettings.id == 1).first()
        if not _should_notify(row, "csv-batch", max_risk_pct):
            return

    subject = f"[SQL-Sniffer] CSV batch flagged {attacks:,} suspicious rows"
    body = (
        f"SQL-Sniffer completed a CSV batch scan with suspicious detections.\n\n"
        f"Rows scanned     : {total:,}\n"
        f"Attacks detected : {attacks:,}\n"
        f"Highest risk     : {max_risk_pct:.1f}%\n"
        f"Source           : csv-batch\n\n"
        f"Sample payload:\n{sample_payload[:400]}\n"
    )
    if async_send:
        threading.Thread(
            target=_send_and_log,
            kwargs={
                "kind": "batch_summary", "source": "csv-batch", "subject": subject,
                "body_text": body, "risk_pct": max_risk_pct, "event_count": attacks,
            },
            daemon=True,
        ).start()
    else:
        _send_and_log(
            kind="batch_summary", source="csv-batch", subject=subject,
            body_text=body, risk_pct=max_risk_pct, event_count=attacks,
        )
