"""SQLAlchemy ORM models for SQL-Sniffer persistent event storage."""
from __future__ import annotations

import json
from typing import Any

from sqlalchemy import Boolean, Column, Float, Index, Integer, String, Text
from sqlalchemy.orm import declarative_base

Base = declarative_base()


class AlertSettings(Base):
    __tablename__ = "alert_settings"

    id = Column(Integer, primary_key=True, default=1)
    # Email Notifications (alert rules)
    notify_enabled = Column(Boolean, nullable=False, default=False)
    active_recipients_json = Column(Text, nullable=False, default="[]")
    enabled_sources_json = Column(Text, nullable=False, default='["scanner","csv-batch","log-import","log-monitor"]')
    min_risk = Column(Integer, nullable=False, default=50)
    # Anti-spam cooldown & digest aggregation
    cooldown_seconds = Column(Integer, nullable=False, default=60)
    digest_enabled = Column(Boolean, nullable=False, default=False)
    digest_interval_minutes = Column(Integer, nullable=False, default=5)
    # Email (SMTP) connection
    smtp_enabled = Column(Boolean, nullable=False, default=False)
    smtp_host = Column(String, nullable=False, default="smtp.gmail.com")
    smtp_port = Column(Integer, nullable=False, default=587)
    smtp_encryption = Column(String, nullable=False, default="STARTTLS")
    smtp_username = Column(String, nullable=False, default="")
    smtp_password = Column(Text, nullable=False, default="")  # stored Fernet-encrypted with enc:: prefix
    sender_email = Column(String, nullable=False, default="")
    recipients_json = Column(Text, nullable=False, default="[]")


class AlertLog(Base):
    __tablename__ = "alert_logs"
    __table_args__ = (
        Index("idx_alert_logs_ts", "ts"),
        Index("idx_alert_logs_status", "status"),
    )

    id = Column(Integer, primary_key=True, autoincrement=True)
    ts = Column(String, nullable=False)
    kind = Column(String, nullable=False, default="detection")  # detection | batch_summary | digest | test
    source = Column(String, nullable=True)
    recipients_json = Column(Text, nullable=False, default="[]")
    subject = Column(String, nullable=False, default="")
    risk_pct = Column(Float, nullable=True)
    event_count = Column(Integer, nullable=False, default=1)
    status = Column(String, nullable=False)  # sent | failed | suppressed
    error = Column(Text, nullable=True)

    def to_dict(self) -> dict[str, Any]:
        try:
            recipients = json.loads(self.recipients_json or "[]")
            if not isinstance(recipients, list):
                recipients = []
        except (TypeError, ValueError):
            recipients = []
        return {
            "id": int(self.id),
            "ts": self.ts,
            "kind": self.kind,
            "source": self.source,
            "recipients": [str(r) for r in recipients],
            "subject": self.subject,
            "risk_pct": float(self.risk_pct) if self.risk_pct is not None else None,
            "event_count": int(self.event_count or 1),
            "status": self.status,
            "error": self.error,
        }


class SystemSettings(Base):
    __tablename__ = "system_settings"

    id = Column(Integer, primary_key=True, default=1)
    default_model_id = Column(String, nullable=False, default="logistic_regression")
    default_threshold = Column(Float, nullable=False, default=0.5)


class Event(Base):
    __tablename__ = "events"
    __table_args__ = (
        Index("idx_events_ts", "ts"),
        Index("idx_events_pred", "prediction"),
        Index("idx_events_source", "source"),
        Index("idx_events_verdict", "verdict"),
        Index("idx_events_attack_type", "attack_type"),
        Index("idx_events_ground_truth", "ground_truth"),
        Index("idx_events_model_id", "model_id"),
    )

    id = Column(Integer, primary_key=True, autoincrement=True)
    ts = Column(String, nullable=False)
    query = Column(Text, nullable=False)
    normalized_query = Column(Text, nullable=True)
    obfuscation_json = Column(Text, nullable=False, default="[]")
    prediction = Column(Integer, nullable=False)
    confidence = Column(Float, nullable=False)
    verdict = Column(String, nullable=False)
    model_id = Column(String, nullable=True, default=None)
    threshold = Column(Float, nullable=True, default=None)
    attack_type = Column(String, nullable=True)
    attack_type_method = Column(String, nullable=True)
    explanation_json = Column(Text, nullable=False, default="[]")
    latency_ms = Column(Float, nullable=False, default=0.0)
    method = Column(String, nullable=True)
    path = Column(String, nullable=True)
    user_agent = Column(String, nullable=True)
    source = Column(String, nullable=True)
    log_line = Column(Text, nullable=True)
    ground_truth = Column(Integer, nullable=True, default=None)

    @staticmethod
    def _safe_json_list(raw: str | None) -> list[Any]:
        if not raw:
            return []
        try:
            data = json.loads(raw)
            return data if isinstance(data, list) else []
        except (TypeError, ValueError):
            return []

    @staticmethod
    def _compute_outcome(pred: int, gt: int | None) -> str | None:
        if gt is None:
            return None
        if gt == 1 and pred == 1:
            return "TP"
        if gt == 0 and pred == 0:
            return "TN"
        if gt == 0 and pred == 1:
            return "FP"
        return "FN"

    def to_dict(self) -> dict[str, Any]:
        pred = 1 if self.prediction == 1 else 0
        gt = (1 if self.ground_truth == 1 else 0) if self.ground_truth is not None else None
        return {
            "id": int(self.id),
            "ts": self.ts,
            "query": self.query,
            "normalized_query": self.normalized_query,
            "obfuscation_flags": self._safe_json_list(self.obfuscation_json),
            "prediction": pred,
            "confidence": float(self.confidence),
            "verdict": "Suspicious" if self.verdict == "Suspicious" else "Normal",
            "model_id": self.model_id,
            "threshold": round(float(self.threshold), 2) if self.threshold is not None else None,
            "attack_type": self.attack_type,
            "attack_type_method": self.attack_type_method,
            "explanation": self._safe_json_list(self.explanation_json),
            "latency_ms": float(self.latency_ms or 0.0),
            "method": self.method,
            "path": self.path,
            "user_agent": self.user_agent,
            "source": self.source,
            "log_line": self.log_line,
            "ground_truth": gt,
            "outcome": self._compute_outcome(pred, gt),
        }
