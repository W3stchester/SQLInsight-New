"""SQL-Sniffer FastAPI entry point: mounts modular APIRouters and built React SPA."""
from __future__ import annotations

from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from backend.custom_training import ensure_default_backup
from backend.database import init_db
from backend.routers import alerts, detection, events, model_eval, model_train, system
from backend.routers.system import VERSION
from ml.detect import VECTORIZER_PATH, _load_bundle

ROOT_DIR = Path(__file__).resolve().parents[1]
FRONTEND_DIST = ROOT_DIR / "frontend" / "dist"

app = FastAPI(
    title="SQL-Sniffer API",
    description="ML-powered SQL Injection IDS (FastAPI + SQLAlchemy + Pydantic + pandas + scikit-learn).",
    version=VERSION,
)

app.include_router(system.router)
app.include_router(detection.router)
app.include_router(events.router)
app.include_router(model_eval.router)
app.include_router(model_train.router)
app.include_router(alerts.router)


@app.on_event("startup")
def on_startup() -> None:
    init_db()
    if VECTORIZER_PATH.exists():
        ensure_default_backup()
        _load_bundle()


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
