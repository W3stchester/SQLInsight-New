"""Subprocess job manager and saved training profiles store.

Safety & reversibility guarantees:
  * Active artifacts live in `ml/artifacts/`.
  * Original default artifacts are snapshotted once into `ml/artifacts_default/`
    under profile id `"default"`.
  * Each completed custom training run is saved permanently under
    `ml/artifacts_profiles/<profile_id>/` (server-generated hex IDs only) and
    indexed in `ml/artifacts_profiles/index.json` so users can switch between
    Default and any saved custom training run at any time.
  * Training writes into an isolated staging directory (`ml/artifacts_staging/<job_id>/`).
  * Cancel terminates the subprocess cleanly and removes staging/upload files
    without touching active artifacts or saved profiles.
"""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
import threading
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from backend.csv_utils import read_metrics_json
from backend.realtime import publish_model_change
from backend.routers.model_eval import clear_eval_caches
from ml.detect import reload_bundle

ROOT_DIR = Path(__file__).resolve().parents[1]
ARTIFACTS_DIR = ROOT_DIR / "ml" / "artifacts"
ACTIVE_MODELS_DIR = ARTIFACTS_DIR / "models"
DEFAULT_BACKUP_DIR = ROOT_DIR / "ml" / "artifacts_default"
PROFILES_ROOT = ROOT_DIR / "ml" / "artifacts_profiles"
PROFILES_INDEX_PATH = PROFILES_ROOT / "index.json"
STAGING_ROOT = ROOT_DIR / "ml" / "artifacts_staging"
UPLOAD_ROOT = ROOT_DIR / "runtime" / "custom_uploads"

DEFAULT_PROFILE_ID = "default"

MODEL_FILENAMES = (
    "vectorizer.joblib",
    "logistic_regression.joblib",
    "complement_nb.joblib",
    "random_forest.joblib",
    "xgboost.joblib",
)
TOP_ARTIFACT_FILES = ("metrics.json", "external_benchmarks.json")
OPTIONAL_TOP_FILES = ("train_norm.joblib",)

_SAFE_NAME_RE = re.compile(r"[^\w.\- ()]+", re.UNICODE)
_CONTROL_RE = re.compile(r"[\x00-\x1f\x7f]+")
_PROFILE_ID_RE = re.compile(r"^[a-f0-9]{12}$")


def sanitize_display_filename(raw: str | None) -> str:
    """Return a clean display-only filename stripped of paths and control chars."""
    base = Path((raw or "").replace("\\", "/")).name.strip()
    base = _SAFE_NAME_RE.sub("_", base).strip(" ._")
    if not base:
        base = "custom_dataset.csv"
    if not base.lower().endswith(".csv"):
        base = f"{base}.csv"
    return base[:120]


def sanitize_profile_name(raw: str | None, fallback: str = "") -> str:
    """Return a clean human-readable training profile name (1..80 chars)."""
    cleaned = _CONTROL_RE.sub(" ", raw or "").strip()
    cleaned = re.sub(r"\s+", " ", cleaned)
    if not cleaned:
        fb = Path(fallback).stem if fallback else "Custom Training"
        cleaned = _CONTROL_RE.sub(" ", fb).strip() or "Custom Training"
    return cleaned[:80]


def _ensure_confined(path: Path, base: Path) -> Path:
    resolved_base = base.resolve()
    resolved = path.resolve()
    if resolved != resolved_base and not str(resolved).startswith(str(resolved_base) + os.sep):
        raise ValueError("Path escapes allowed directory.")
    return resolved


def _is_metrics_custom(metrics: dict[str, Any] | None) -> bool:
    return bool(metrics and isinstance(metrics.get("dataset"), dict) and metrics["dataset"].get("is_custom"))


def _read_json_safe(path: Path) -> dict[str, Any] | None:
    if not path.exists():
        return None
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else None
    except (OSError, ValueError):
        return None


def _write_json_atomic(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f".{path.name}.{uuid.uuid4().hex[:8]}.tmp")
    tmp.write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")
    os.replace(tmp, path)


def _atomic_copy(src: Path, dst: Path) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    tmp = dst.with_name(f".{dst.name}.{uuid.uuid4().hex[:8]}.tmp")
    shutil.copy2(src, tmp)
    os.replace(tmp, dst)


def _copy_artifact_bundle(src_dir: Path, dst_dir: Path, *, remove_train_norm_if_missing: bool) -> None:
    dst_models = dst_dir / "models"
    dst_models.mkdir(parents=True, exist_ok=True)
    for fname in MODEL_FILENAMES:
        src = src_dir / "models" / fname
        if src.exists():
            _atomic_copy(src, dst_models / fname)
    for fname in TOP_ARTIFACT_FILES:
        src = src_dir / fname
        if src.exists():
            _atomic_copy(src, dst_dir / fname)
    for fname in OPTIONAL_TOP_FILES:
        src = src_dir / fname
        dst = dst_dir / fname
        if src.exists():
            _atomic_copy(src, dst)
        elif remove_train_norm_if_missing and dst.exists():
            try:
                dst.unlink()
            except OSError:
                pass


def _best_f1_from_metrics(metrics: dict[str, Any] | None) -> float | None:
    if not metrics or not isinstance(metrics.get("comparison"), list):
        return None
    f1s = [float(m["f1"]) for m in metrics["comparison"] if isinstance(m, dict) and isinstance(m.get("f1"), (int, float))]
    return round(max(f1s), 2) if f1s else None


def has_default_backup() -> bool:
    return (DEFAULT_BACKUP_DIR / "metrics.json").exists() and (DEFAULT_BACKUP_DIR / "models" / "vectorizer.joblib").exists()


def ensure_default_backup() -> None:
    """Snapshot the original default artifacts once before any custom swap occurs."""
    if has_default_backup():
        return
    current = read_metrics_json()
    if _is_metrics_custom(current):
        return
    if not (ACTIVE_MODELS_DIR / "vectorizer.joblib").exists() or not (ARTIFACTS_DIR / "metrics.json").exists():
        return
    _copy_artifact_bundle(ARTIFACTS_DIR, DEFAULT_BACKUP_DIR, remove_train_norm_if_missing=True)


def _entry_from_profile_dir(pdir: Path, fallback_id: str) -> dict[str, Any] | None:
    """Reconstruct a profile index entry from on-disk profile.json + metrics.json."""
    if not ((pdir / "metrics.json").exists() and (pdir / "models" / "vectorizer.joblib").exists()):
        return None
    meta = _read_json_safe(pdir / "profile.json") or {}
    m = _read_json_safe(pdir / "metrics.json")
    ds = (m or {}).get("dataset") if isinstance(m, dict) else None
    dataset_file = str(meta.get("dataset_file") or (ds or {}).get("file") or "custom_dataset.csv")
    name = sanitize_profile_name(meta.get("name"), fallback=dataset_file)
    created_at = str(
        meta.get("created_at")
        or (m or {}).get("generated_at")
        or datetime.fromtimestamp((pdir / "metrics.json").stat().st_mtime, tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    )
    return {
        "id": fallback_id,
        "name": name,
        "dataset_file": dataset_file,
        "unique_rows": (ds or {}).get("unique_rows") if isinstance(ds, dict) else meta.get("unique_rows"),
        "train_size": (ds or {}).get("train_size") if isinstance(ds, dict) else meta.get("train_size"),
        "test_size": (ds or {}).get("test_size") if isinstance(ds, dict) else meta.get("test_size"),
        "best_f1": _best_f1_from_metrics(m) if m else meta.get("best_f1"),
        "created_at": created_at,
    }


def _read_index() -> dict[str, Any]:
    data = _read_json_safe(PROFILES_INDEX_PATH)
    dirty = data is None
    raw_profiles = data.get("profiles") if isinstance(data, dict) else []
    if not isinstance(raw_profiles, list):
        raw_profiles = []
        dirty = True

    # 1. Keep valid indexed entries
    valid_by_id: dict[str, dict[str, Any]] = {}
    for entry in raw_profiles:
        if not isinstance(entry, dict):
            dirty = True
            continue
        pid = str(entry.get("id") or "")
        if not _PROFILE_ID_RE.match(pid):
            dirty = True
            continue
        pdir = PROFILES_ROOT / pid
        if (pdir / "metrics.json").exists() and (pdir / "models" / "vectorizer.joblib").exists():
            valid_by_id[pid] = entry
        else:
            dirty = True

    # 2. Self-heal: discover any valid on-disk custom profile folder missing from index.json
    if PROFILES_ROOT.is_dir():
        for child in sorted(PROFILES_ROOT.iterdir()):
            if not child.is_dir() or not _PROFILE_ID_RE.match(child.name):
                continue
            if child.name in valid_by_id:
                continue
            recovered = _entry_from_profile_dir(child, child.name)
            if recovered is not None:
                valid_by_id[child.name] = recovered
                dirty = True

    valid_profiles = list(valid_by_id.values())
    active_id = str((data or {}).get("active_profile_id") or DEFAULT_PROFILE_ID)
    if active_id != DEFAULT_PROFILE_ID and active_id not in valid_by_id:
        active_id = DEFAULT_PROFILE_ID
        dirty = True

    result = {"active_profile_id": active_id, "profiles": valid_profiles}
    if dirty and PROFILES_ROOT.is_dir():
        try:
            _save_index(result)
        except OSError:
            pass
    return result


def _save_index(index: dict[str, Any]) -> None:
    _write_json_atomic(PROFILES_INDEX_PATH, index)


def _build_default_profile_entry() -> dict[str, Any]:
    m = _read_json_safe(DEFAULT_BACKUP_DIR / "metrics.json")
    if m is None:
        curr = read_metrics_json()
        if not _is_metrics_custom(curr):
            m = curr
    ds = (m or {}).get("dataset") if isinstance(m, dict) else None
    return {
        "id": DEFAULT_PROFILE_ID,
        "name": "Default",
        "dataset_file": (ds or {}).get("file") or "Modified_SQL_Dataset.csv",
        "is_default": True,
        "unique_rows": (ds or {}).get("unique_rows"),
        "train_size": (ds or {}).get("train_size"),
        "test_size": (ds or {}).get("test_size"),
        "best_f1": _best_f1_from_metrics(m),
        "created_at": (m or {}).get("generated_at"),
    }


class CustomTrainingManager:
    """Tracks at most one active custom-training subprocess job and manages saved profiles."""

    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._proc: subprocess.Popen[str] | None = None
        self._cancel_requested = False
        self._state: dict[str, Any] = {
            "job_id": None,
            "status": "idle",  # idle | running | completed | cancelled | failed
            "dataset_name": None,
            "profile_name": None,
            "saved_profile_id": None,
            "pct": 0,
            "stage": "",
            "detail": "",
            "stats": None,
            "error": None,
            "started_at": None,
            "finished_at": None,
            "elapsed_seconds": None,
        }

    def is_running(self) -> bool:
        with self._lock:
            return self._state["status"] == "running"

    def list_profiles(self) -> dict[str, Any]:
        with self._lock:
            index = _read_index()
            curr_metrics = read_metrics_json()
            active_id = index["active_profile_id"]
            if active_id != DEFAULT_PROFILE_ID and not _is_metrics_custom(curr_metrics):
                active_id = DEFAULT_PROFILE_ID
            default_entry = _build_default_profile_entry()
            custom_entries = [
                {**p, "is_default": False}
                for p in index["profiles"]
            ]
            # Sort custom profiles newest first for quick switching
            custom_entries.sort(key=lambda p: str(p.get("created_at") or ""), reverse=True)
            return {
                "active_profile_id": active_id,
                "profiles": [default_entry, *custom_entries],
            }

    def get_status(self) -> dict[str, Any]:
        listing = self.list_profiles()
        active_id = listing["active_profile_id"]
        active_profile = next((p for p in listing["profiles"] if p["id"] == active_id), listing["profiles"][0])
        metrics = read_metrics_json()
        ds = (metrics or {}).get("dataset") if isinstance(metrics, dict) else None
        is_custom = _is_metrics_custom(metrics)
        active_dataset = (ds or {}).get("file") if isinstance(ds, dict) else active_profile["dataset_file"]

        with self._lock:
            snap = dict(self._state)
            if snap["status"] == "running" and snap["started_at"] is not None:
                snap["elapsed_seconds"] = round(max(0.0, time.time() - float(snap["started_at"])), 1)
        return {
            **snap,
            "active_dataset": active_dataset,
            "active_profile_id": active_id,
            "active_profile_name": active_profile["name"],
            "is_custom": is_custom,
            "profiles": listing["profiles"],
        }

    def start_job(self, csv_path: Path, display_name: str, profile_name: str | None = None) -> dict[str, Any]:
        with self._lock:
            if self._state["status"] == "running":
                raise RuntimeError("A custom training job is already running. Cancel it or wait until it finishes.")
            resolved_profile_name = sanitize_profile_name(profile_name, fallback=display_name)
            job_id = uuid.uuid4().hex
            staging_dir = _ensure_confined(STAGING_ROOT / job_id, STAGING_ROOT)
            staging_dir.mkdir(parents=True, exist_ok=True)
            safe_csv = _ensure_confined(csv_path, UPLOAD_ROOT)
            self._cancel_requested = False
            self._state = {
                "job_id": job_id,
                "status": "running",
                "dataset_name": display_name,
                "profile_name": resolved_profile_name,
                "saved_profile_id": None,
                "pct": 0,
                "stage": "Starting training worker",
                "detail": f"Preparing {display_name}…",
                "stats": None,
                "error": None,
                "started_at": time.time(),
                "finished_at": None,
                "elapsed_seconds": 0.0,
            }
            cmd = [
                sys.executable,
                "-u",
                "-m",
                "ml.custom_train",
                "--csv",
                str(safe_csv),
                "--display-name",
                display_name,
                "--out-dir",
                str(staging_dir),
            ]
            proc = subprocess.Popen(
                cmd,
                cwd=str(ROOT_DIR),
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                text=True,
                encoding="utf-8",
                errors="replace",
                bufsize=1,
            )
            self._proc = proc
            worker = threading.Thread(
                target=self._watch_process,
                args=(job_id, proc, safe_csv, staging_dir, display_name, resolved_profile_name),
                daemon=True,
                name=f"custom-train-{job_id[:8]}",
            )
            worker.start()
            return self.get_status()

    def _watch_process(
        self,
        job_id: str,
        proc: subprocess.Popen[str],
        csv_path: Path,
        staging_dir: Path,
        display_name: str,
        profile_name: str,
    ) -> None:
        last_error: str | None = None
        done_msg: dict[str, Any] | None = None
        try:
            assert proc.stdout is not None
            for raw_line in proc.stdout:
                line = raw_line.strip()
                if not line:
                    continue
                try:
                    msg = json.loads(line)
                except ValueError:
                    continue
                mtype = msg.get("type")
                with self._lock:
                    if self._state.get("job_id") != job_id:
                        break
                    if mtype == "progress":
                        self._state["pct"] = int(msg.get("pct", self._state["pct"]))
                        self._state["stage"] = str(msg.get("stage", self._state["stage"]))
                        self._state["detail"] = str(msg.get("detail", ""))
                        if "stats" in msg and msg["stats"] is not None:
                            self._state["stats"] = msg["stats"]
                    elif mtype == "done":
                        done_msg = msg
                    elif mtype == "error":
                        last_error = str(msg.get("detail") or "Training failed.")
            rc = proc.wait()
            with self._lock:
                cancelled = self._cancel_requested or self._state.get("job_id") != job_id
                started_at = self._state.get("started_at") or time.time()

            if cancelled:
                with self._lock:
                    if self._state.get("job_id") == job_id:
                        self._state.update({
                            "status": "cancelled",
                            "stage": "Cancelled",
                            "detail": "Training cancelled. Active models and saved profiles were left unchanged.",
                            "finished_at": time.time(),
                            "elapsed_seconds": round(max(0.0, time.time() - float(started_at)), 1),
                        })
                return

            if rc != 0 or done_msg is None or not (staging_dir / "metrics.json").exists():
                with self._lock:
                    if self._state.get("job_id") == job_id:
                        self._state.update({
                            "status": "failed",
                            "stage": "Failed",
                            "detail": last_error or f"Training process exited with status {rc}.",
                            "error": last_error or f"Training process exited with status {rc}.",
                            "finished_at": time.time(),
                            "elapsed_seconds": round(max(0.0, time.time() - float(started_at)), 1),
                        })
                return

            # Ensure default backup exists, save into a permanent profile slot, then activate
            with self._lock:
                ensure_default_backup()
                profile_id = uuid.uuid4().hex[:12]
                profile_dir = _ensure_confined(PROFILES_ROOT / profile_id, PROFILES_ROOT)
                _copy_artifact_bundle(staging_dir, profile_dir, remove_train_norm_if_missing=False)

                staged_metrics = _read_json_safe(profile_dir / "metrics.json")
                ds = (staged_metrics or {}).get("dataset") if isinstance(staged_metrics, dict) else None
                entry = {
                    "id": profile_id,
                    "name": profile_name,
                    "dataset_file": display_name,
                    "unique_rows": (ds or {}).get("unique_rows"),
                    "train_size": (ds or {}).get("train_size"),
                    "test_size": (ds or {}).get("test_size"),
                    "best_f1": _best_f1_from_metrics(staged_metrics),
                    "created_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                }

                _write_json_atomic(profile_dir / "profile.json", entry)

                index = _read_index()
                index["profiles"] = [p for p in index["profiles"] if p.get("id") != profile_id]
                index["profiles"].append(entry)
                index["active_profile_id"] = profile_id
                _save_index(index)

                _copy_artifact_bundle(profile_dir, ARTIFACTS_DIR, remove_train_norm_if_missing=False)
                clear_eval_caches()
                reload_bundle()
                publish_model_change("updated", display_name)

                if self._state.get("job_id") == job_id:
                    self._state.update({
                        "status": "completed",
                        "saved_profile_id": profile_id,
                        "pct": 100,
                        "stage": "Complete",
                        "detail": f"Saved as \"{profile_name}\" and activated across all 5 models.",
                        "stats": done_msg.get("stats", self._state.get("stats")),
                        "error": None,
                        "finished_at": time.time(),
                        "elapsed_seconds": round(max(0.0, time.time() - float(started_at)), 1),
                    })
        except Exception as exc:
            with self._lock:
                if self._state.get("job_id") == job_id:
                    self._state.update({
                        "status": "failed",
                        "stage": "Failed",
                        "detail": str(exc),
                        "error": str(exc),
                        "finished_at": time.time(),
                    })
        finally:
            try:
                if proc.stdout is not None:
                    proc.stdout.close()
            except OSError:
                pass
            with self._lock:
                if self._proc is proc:
                    self._proc = None
            try:
                csv_path.unlink(missing_ok=True)
            except OSError:
                pass
            shutil.rmtree(staging_dir, ignore_errors=True)

    def cancel(self) -> dict[str, Any]:
        with self._lock:
            proc = self._proc
            if self._state["status"] != "running" or proc is None:
                return self.get_status()
            self._cancel_requested = True
            self._state["stage"] = "Cancelling…"
            self._state["detail"] = "Stopping training worker and cleaning temporary files."
        try:
            proc.terminate()
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait(timeout=3)
        except Exception:
            pass
        for _ in range(20):
            if not self.is_running():
                break
            time.sleep(0.05)
        return self.get_status()

    def activate_profile(self, profile_id: str) -> dict[str, Any]:
        with self._lock:
            if self._state["status"] == "running":
                raise RuntimeError("Cannot switch profiles while training is running. Cancel the job first.")
            if profile_id == DEFAULT_PROFILE_ID:
                if not has_default_backup():
                    if _is_metrics_custom(read_metrics_json()):
                        raise FileNotFoundError("Default model backup is missing; run `python3 ml/train_model.py` to rebuild it.")
                else:
                    _copy_artifact_bundle(DEFAULT_BACKUP_DIR, ARTIFACTS_DIR, remove_train_norm_if_missing=True)
                index = _read_index()
                index["active_profile_id"] = DEFAULT_PROFILE_ID
                _save_index(index)
                clear_eval_caches()
                reload_bundle()
                publish_model_change("switched", "Modified_SQL_Dataset.csv")
                return self.get_status()

            if not _PROFILE_ID_RE.match(profile_id):
                raise FileNotFoundError("Saved training profile not found.")
            index = _read_index()
            entry = next((p for p in index["profiles"] if p["id"] == profile_id), None)
            if entry is None:
                raise FileNotFoundError("Saved training profile not found.")
            profile_dir = _ensure_confined(PROFILES_ROOT / profile_id, PROFILES_ROOT)
            if not (profile_dir / "metrics.json").exists():
                raise FileNotFoundError("Saved profile artifacts are missing.")
            ensure_default_backup()
            _copy_artifact_bundle(profile_dir, ARTIFACTS_DIR, remove_train_norm_if_missing=False)
            index["active_profile_id"] = profile_id
            _save_index(index)
            clear_eval_caches()
            reload_bundle()
            publish_model_change("switched", str(entry.get("dataset_file") or entry.get("name") or ""))
            return self.get_status()

    def rename_profile(self, profile_id: str, new_name: str) -> dict[str, Any]:
        if profile_id == DEFAULT_PROFILE_ID:
            raise ValueError("The Default profile cannot be renamed.")
        if not _PROFILE_ID_RE.match(profile_id):
            raise FileNotFoundError("Saved training profile not found.")
        cleaned = _CONTROL_RE.sub(" ", new_name or "").strip()
        cleaned = re.sub(r"\s+", " ", cleaned)
        if not cleaned:
            raise ValueError("Profile name cannot be empty.")
        cleaned = cleaned[:80]
        with self._lock:
            index = _read_index()
            entry = next((p for p in index["profiles"] if p["id"] == profile_id), None)
            if entry is None:
                raise FileNotFoundError("Saved training profile not found.")
            entry["name"] = cleaned
            profile_dir = _ensure_confined(PROFILES_ROOT / profile_id, PROFILES_ROOT)
            if profile_dir.is_dir():
                _write_json_atomic(profile_dir / "profile.json", entry)
            _save_index(index)
            if self._state.get("saved_profile_id") == profile_id:
                self._state["profile_name"] = cleaned
            publish_model_change("renamed", cleaned)
            return self.get_status()

    def delete_profile(self, profile_id: str) -> dict[str, Any]:
        if profile_id == DEFAULT_PROFILE_ID:
            raise ValueError("The Default profile cannot be deleted.")
        if not _PROFILE_ID_RE.match(profile_id):
            raise FileNotFoundError("Saved training profile not found.")
        with self._lock:
            if self._state["status"] == "running":
                raise RuntimeError("Cannot delete profiles while training is running. Cancel the job first.")
            index = _read_index()
            entry = next((p for p in index["profiles"] if p["id"] == profile_id), None)
            if entry is None:
                raise FileNotFoundError("Saved training profile not found.")
            was_active = index["active_profile_id"] == profile_id
            index["profiles"] = [p for p in index["profiles"] if p["id"] != profile_id]
            if was_active:
                index["active_profile_id"] = DEFAULT_PROFILE_ID
            _save_index(index)
            profile_dir = _ensure_confined(PROFILES_ROOT / profile_id, PROFILES_ROOT)
            shutil.rmtree(profile_dir, ignore_errors=True)
            if self._state.get("saved_profile_id") == profile_id:
                self._state["saved_profile_id"] = None
                if self._state.get("status") == "completed":
                    self._state["status"] = "idle"
                    self._state["job_id"] = None
                    self._state["detail"] = ""
            if was_active:
                if has_default_backup():
                    _copy_artifact_bundle(DEFAULT_BACKUP_DIR, ARTIFACTS_DIR, remove_train_norm_if_missing=True)
                clear_eval_caches()
                reload_bundle()
                publish_model_change("switched", "Modified_SQL_Dataset.csv")
            return self.get_status()


training_manager = CustomTrainingManager()
