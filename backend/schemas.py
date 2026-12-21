"""Pydantic request validation schemas for SQL-Sniffer FastAPI endpoints."""
from __future__ import annotations

from typing import Optional

from pydantic import BaseModel, Field


class ScanRequest(BaseModel):
    query: str
    source: Optional[str] = "scanner"
    method: Optional[str] = "GET"
    path: Optional[str] = "/search"
    user_agent: Optional[str] = None
    model_id: Optional[str] = None
    threshold: Optional[float] = Field(default=None, ge=0.05, le=0.95)
    compare: bool = False


class BatchScanRequest(BaseModel):
    csv: str
    model_id: Optional[str] = None
    threshold: Optional[float] = Field(default=None, ge=0.05, le=0.95)


class MonitorStartRequest(BaseModel):
    log_path: Optional[str] = None


class MonitorAnalyzeRequest(BaseModel):
    lines: str


class DetectionSettingsUpdateRequest(BaseModel):
    default_model_id: str = "logistic_regression"
    default_threshold: float = Field(default=0.5, ge=0.05, le=0.95)


class AlertSmtpUpdateRequest(BaseModel):
    smtp_enabled: bool = False
    smtp_host: str = ""
    smtp_port: int = Field(default=587, ge=1, le=65535)
    smtp_encryption: str = "STARTTLS"
    smtp_username: str = ""
    smtp_password: Optional[str] = None  # None or empty keeps saved password
    clear_password: bool = False
    sender_email: str = ""
    recipients: list[str] = Field(default_factory=list)


class AlertNotificationsUpdateRequest(BaseModel):
    notify_enabled: bool = False
    active_recipients: list[str] = Field(default_factory=list)
    enabled_sources: list[str] = Field(default_factory=list)
    min_risk: int = Field(default=50, ge=50, le=100)
    cooldown_seconds: int = Field(default=60, ge=0, le=86400)
    digest_enabled: bool = False
    digest_interval_minutes: int = Field(default=5, ge=1, le=1440)


class AlertTestRequest(BaseModel):
    recipient: Optional[str] = None


class EventReviewUpdateRequest(BaseModel):
    ground_truth: Optional[int] = Field(default=None, ge=0, le=1)


class ExternalEvalRequest(BaseModel):
    csv: Optional[str] = None
    bundled_id: Optional[str] = None
    model_id: Optional[str] = None
    threshold: Optional[float] = Field(default=None, ge=0.05, le=0.95)
