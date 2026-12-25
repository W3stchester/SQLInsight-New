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


class EventReviewUpdateRequest(BaseModel):
    ground_truth: Optional[int] = Field(default=None, ge=0, le=1)


class ExternalEvalRequest(BaseModel):
    csv: Optional[str] = None
    bundled_id: Optional[str] = None
    model_id: Optional[str] = None
    threshold: Optional[float] = Field(default=None, ge=0.05, le=0.95)
