"""API routes for custom dataset training, live progress, cancel, and saved training profiles."""
from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from backend.custom_training import (
    UPLOAD_ROOT,
    sanitize_display_filename,
    training_manager,
)

router = APIRouter(prefix="/api/model", tags=["model-training"])


class ProfileRenameRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=80)


@router.get("/custom-train/status")
def custom_train_status() -> dict[str, Any]:
    """Return active profile, all saved training profiles, and live job status."""
    return training_manager.get_status()


@router.post("/custom-train", status_code=202)
async def start_custom_train(
    request: Request,
    filename: str | None = Query(default="custom_dataset.csv"),
    name: str | None = Query(default=None),
) -> JSONResponse:
    """Stream an uploaded labeled CSV (no size/row cap) straight to disk, train all 5 models, and save as a named profile."""
    if training_manager.is_running():
        raise HTTPException(
            status_code=409,
            detail="A custom training job is already running. Cancel it or wait until it finishes.",
        )

    display_name = sanitize_display_filename(filename)
    UPLOAD_ROOT.mkdir(parents=True, exist_ok=True)
    tmp_path = (UPLOAD_ROOT / f"{uuid.uuid4().hex}.csv").resolve()
    total_bytes = 0

    try:
        with open(tmp_path, "wb") as fh:
            async for chunk in request.stream():
                if chunk:
                    fh.write(chunk)
                    total_bytes += len(chunk)
    except Exception as exc:
        tmp_path.unlink(missing_ok=True)
        raise HTTPException(status_code=400, detail=f"Failed reading uploaded CSV stream: {exc}") from exc

    if total_bytes == 0:
        tmp_path.unlink(missing_ok=True)
        raise HTTPException(status_code=400, detail="Uploaded CSV file is empty.")

    try:
        status = training_manager.start_job(tmp_path, display_name, profile_name=name)
    except RuntimeError as exc:
        tmp_path.unlink(missing_ok=True)
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except Exception as exc:
        tmp_path.unlink(missing_ok=True)
        raise HTTPException(status_code=500, detail=f"Failed to start custom training: {exc}") from exc

    return JSONResponse(status, status_code=202)


@router.post("/custom-train/cancel")
def cancel_custom_train() -> dict[str, Any]:
    """Terminate the running custom training subprocess immediately."""
    return training_manager.cancel()


@router.get("/profiles")
def list_training_profiles() -> dict[str, Any]:
    """List Default and all saved custom training profiles."""
    return training_manager.list_profiles()


@router.post("/profiles/{profile_id}/activate")
def activate_training_profile(profile_id: str) -> dict[str, Any]:
    """Switch all 5 active models, metrics, and external benchmarks to the chosen profile."""
    try:
        return training_manager.activate_profile(profile_id)
    except RuntimeError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.put("/profiles/{profile_id}")
def rename_training_profile(profile_id: str, body: ProfileRenameRequest) -> dict[str, Any]:
    """Save or update the display name of a custom training profile."""
    try:
        return training_manager.rename_profile(profile_id, body.name)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.delete("/profiles/{profile_id}")
def delete_training_profile(profile_id: str) -> dict[str, Any]:
    """Delete a saved custom training profile (auto-switches to Default if it was active)."""
    try:
        return training_manager.delete_profile(profile_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
