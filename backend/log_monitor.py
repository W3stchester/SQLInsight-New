"""Apache/Nginx access log parser and background file tailer."""
from __future__ import annotations

import re
import threading
import time
from pathlib import Path
from typing import Any
from urllib.parse import quote, unquote_plus

from backend.alerts import notify_detection
from backend.database import (
    SessionLocal, existing_log_lines, get_detection_settings, insert_events_bulk, now_utc_iso,
)
from ml.detect import detect_batch

LOG_CHUNK_SIZE = 500
POLL_INTERVAL_SECONDS = 0.5

ROOT_DIR = Path(__file__).resolve().parents[1]
LOGS_DIR = ROOT_DIR / "logs"
DEFAULT_LOG_PATH = LOGS_DIR / "access.log"

_REQ_RE = re.compile(r'"(GET|POST|PUT|DELETE|PATCH|HEAD)\s+([^\s"]+)\s+HTTP/[\d.]+"', re.I)
_UA_RE = re.compile(r'"([^"]*)"\s*$')


def format_access_log_line(method: str, req_path: str, query: str, user_agent: str) -> str:
    ts = time.strftime("%a, %d %b %Y %H:%M:%S +0000", time.gmtime())
    return f'[{ts}] "{method} {req_path}?q={quote(query, safe="")} HTTP/1.1" 200 512 "-" "{user_agent}"'


def parse_access_log_line(line: str) -> dict[str, str] | None:
    """Extract method, path, first query parameter, and user-agent from one log line."""
    req_match = _REQ_RE.search(line.strip())
    if not req_match or "?" not in req_match.group(2):
        return None
    req_path, qs = req_match.group(2).split("?", 1)
    first_param = qs.split("&", 1)[0]
    raw_value = first_param.split("=", 1)[1] if "=" in first_param else first_param
    query = unquote_plus(raw_value).strip()
    if not query:
        return None
    ua_match = _UA_RE.search(line)
    return {
        "query": query,
        "method": req_match.group(1).upper(),
        "path": req_path or "/",
        "user_agent": ua_match.group(1) if ua_match else "AccessLogMonitor",
    }


class LogMonitor:
    """Background thread that tails a single access log file for SQLi payloads."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._stop_event = threading.Event()
        self._thread: threading.Thread | None = None
        self.active_path = DEFAULT_LOG_PATH
        self.file_offset = 0
        self.partial_line = ""
        self.running = False
        self.lines_processed = 0
        self.threats_found = 0
        self.last_error: str | None = None
        self.started_at: str | None = None

    def _resolve_path(self, requested: str | None) -> Path:
        raw = (requested or "").strip()
        if not raw:
            return DEFAULT_LOG_PATH
        p = Path(raw)
        return p.resolve() if p.is_absolute() else (ROOT_DIR / p).resolve()

    def _ingest_lines(self, lines: list[str]) -> None:
        unique = list(dict.fromkeys(ln.strip() for ln in lines if ln.strip()))
        if not unique:
            return
        with SessionLocal() as db:
            seen = existing_log_lines(db, unique)
            cfg = get_detection_settings(db)
            model_id = cfg["default_model_id"]
            threshold = cfg["default_threshold"]
            parsed_items: list[tuple[str, dict[str, str]]] = []
            for line in unique:
                if line in seen:
                    continue
                parsed = parse_access_log_line(line)
                if not parsed:
                    continue
                parsed_items.append((line, parsed))
                seen.add(line)

            for start in range(0, len(parsed_items), LOG_CHUNK_SIZE):
                chunk = parsed_items[start : start + LOG_CHUNK_SIZE]
                preds = detect_batch([p["query"] for _, p in chunk], threshold=threshold, model_id=model_id)
                payloads = [
                    {**res, **parsed, "source": "log-monitor", "log_line": line}
                    for (line, parsed), res in zip(chunk, preds)
                ]
                saved_rows = insert_events_bulk(db, payloads, preview_limit=len(payloads))
                threats = 0
                for ev in saved_rows:
                    if ev["prediction"] == 1:
                        threats += 1
                        notify_detection(ev)
                with self._lock:
                    self.lines_processed += len(saved_rows)
                    self.threats_found += threats

    def _read_new_lines(self) -> list[str]:
        if not self.active_path.exists():
            return []
        size = self.active_path.stat().st_size
        if size < self.file_offset:  # file was truncated/rotated
            self.file_offset, self.partial_line = 0, ""
        if size == self.file_offset:
            return []

        with self.active_path.open("r", encoding="utf-8", errors="replace") as fh:
            fh.seek(self.file_offset)
            chunk = self.partial_line + fh.read()
            self.file_offset = fh.tell()

        lines = chunk.splitlines()
        self.partial_line = "" if chunk.endswith(("\n", "\r")) else (lines.pop() if lines else "")
        return lines

    def _poll_loop(self) -> None:
        while not self._stop_event.is_set():
            try:
                lines = self._read_new_lines()
                if lines:
                    self._ingest_lines(lines)
                self.last_error = None
            except Exception as exc:
                self.last_error = str(exc)
            self._stop_event.wait(POLL_INTERVAL_SECONDS)

    def start(self, requested_path: str | None = None) -> dict[str, Any]:
        self.stop()
        with self._lock:
            self.active_path = self._resolve_path(requested_path)
            if self.active_path == DEFAULT_LOG_PATH:
                LOGS_DIR.mkdir(parents=True, exist_ok=True)
                self.active_path.touch(exist_ok=True)
            if not self.active_path.exists():
                self.last_error = f"File not found: {self.active_path}"
                return self.status()

            self.file_offset = self.active_path.stat().st_size
            self.partial_line = ""
            self.lines_processed = self.threats_found = 0
            self.last_error = None
            self.started_at = now_utc_iso()
            self.running = True
            self._stop_event.clear()
            self._thread = threading.Thread(target=self._poll_loop, daemon=True)
            self._thread.start()
        return self.status()

    def stop(self) -> dict[str, Any]:
        self._stop_event.set()
        if self._thread and self._thread.is_alive():
            self._thread.join(timeout=2.0)
        with self._lock:
            self.running, self._thread = False, None
        return self.status()

    def status(self) -> dict[str, Any]:
        try:
            rel = str(self.active_path.relative_to(ROOT_DIR))
        except ValueError:
            rel = str(self.active_path)
        return {
            "running": self.running,
            "log_path": rel,
            "lines_processed": self.lines_processed,
            "threats_found": self.threats_found,
            "last_error": self.last_error,
            "started_at": self.started_at,
        }


monitor = LogMonitor()
