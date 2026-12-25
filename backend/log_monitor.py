"""Apache/Nginx access log parser and background file tailer."""
from __future__ import annotations

import json
import re
import threading
import time
from pathlib import Path
from typing import Any
from urllib.parse import parse_qsl, quote, unquote, unquote_plus

from backend.realtime import broker
from backend.database import (
    SessionLocal, existing_log_lines, get_detection_settings, insert_events_bulk, now_utc_iso,
)
from ml.detect import detect_batch

LOG_CHUNK_SIZE = 500
POLL_INTERVAL_SECONDS = 0.5
_MAX_BODY_FIELDS = 20
_MAX_JSON_DEPTH = 3

ROOT_DIR = Path(__file__).resolve().parents[1]
LOGS_DIR = ROOT_DIR / "logs"
DEFAULT_LOG_PATH = LOGS_DIR / "access.log"

_REQ_RE = re.compile(r'"(GET|POST|PUT|DELETE|PATCH|HEAD)\s+([^\s"]+)\s+HTTP/[\d.]+"', re.I)
_COMBINED_TAIL_RE = re.compile(
    r'"(GET|POST|PUT|DELETE|PATCH|HEAD)\s+([^\s"]+)\s+HTTP/[\d.]+"\s+\d{3}\s+(?:\d+|-)\s+"([^"]*)"\s+"([^"]*)"(?:\s+(.*))?$',
    re.I,
)
_UA_RE = re.compile(r'"([^"]*)"\s*$')
_SUSPICIOUS_PATH_RE = re.compile(r"""['";`<>()=]|--|\*/|/\*|\s""")
_SUSPICIOUS_HEADER_RE = re.compile(
    r"""['"`]|--|/\*|\*/|\b(?:union|select|insert|update|delete|drop|waitfor|sleep|benchmark|pg_sleep|extractvalue|updatexml)\b|\b(?:or|and)\s+\d+\s*=\s*\d+""",
    re.I,
)
_BODY_PREFIX_RE = re.compile(r"^body\s*=\s*", re.I)


def format_access_log_line(method: str, req_path: str, query: str, user_agent: str) -> str:
    ts = time.strftime("%a, %d %b %Y %H:%M:%S +0000", time.gmtime())
    return f'[{ts}] "{method} {req_path}?q={quote(query, safe="")} HTTP/1.1" 200 512 "-" "{user_agent}"'


def _extract_json_strings(obj: Any, out: list[str], depth: int = 0) -> None:
    if depth > _MAX_JSON_DEPTH or len(out) >= _MAX_BODY_FIELDS:
        return
    if isinstance(obj, str):
        val = obj.strip()
        if val:
            out.append(val)
    elif isinstance(obj, dict):
        for v in obj.values():
            _extract_json_strings(v, out, depth + 1)
            if len(out) >= _MAX_BODY_FIELDS:
                return
    elif isinstance(obj, list):
        for item in obj:
            _extract_json_strings(item, out, depth + 1)
            if len(out) >= _MAX_BODY_FIELDS:
                return


def _extract_query_values(qs: str) -> list[str]:
    if not qs:
        return []
    pairs = parse_qsl(qs, keep_blank_values=False)
    if pairs:
        return [v.strip() for _, v in pairs if v.strip()]
    raw = unquote_plus(qs).strip()
    return [raw] if raw else []


def _extract_referer_candidates(referer: str) -> list[str]:
    ref = referer.strip()
    if not ref or ref == "-":
        return []
    out: list[str] = []
    if "?" in ref:
        _, ref_qs = ref.split("?", 1)
        out.extend(_extract_query_values(ref_qs))
    decoded = unquote_plus(ref) if "%" in ref else ref
    if _SUSPICIOUS_HEADER_RE.search(decoded):
        out.append(decoded.strip())
    return out


def _extract_body_candidates(tail: str) -> list[str]:
    raw = _BODY_PREFIX_RE.sub("", tail.strip()).strip()
    if not raw or raw == "-":
        return []
    # Unwrap matching surrounding quotes when a web server logs the body quoted.
    if len(raw) >= 2 and raw[0] == raw[-1] and raw[0] in ('"', "'"):
        inner = raw[1:-1]
        if raw[0] == '"':
            inner = inner.replace('\\"', '"').replace("\\\\", "\\")
        else:
            inner = inner.replace("\\'", "'").replace("\\\\", "\\")
        raw = inner.strip()
    if raw.startswith(("{", "[")):
        try:
            parsed_json = json.loads(raw)
        except (ValueError, TypeError):
            parsed_json = None
        if parsed_json is not None:
            out: list[str] = []
            _extract_json_strings(parsed_json, out)
            return out
    if "=" in raw:
        return _extract_query_values(raw)[:_MAX_BODY_FIELDS]
    if _SUSPICIOUS_HEADER_RE.search(raw):
        return [raw]
    return []


def parse_access_log_entry(line: str) -> tuple[dict[str, str], list[str]] | None:
    """Extract request metadata and all inspectable SQLi candidates from one log line."""
    stripped = line.strip()
    if not stripped:
        return None

    referer = ""
    tail = ""
    user_agent = "AccessLogMonitor"
    combined_match = _COMBINED_TAIL_RE.search(stripped)
    if combined_match:
        method = combined_match.group(1).upper()
        target = combined_match.group(2)
        referer = combined_match.group(3)
        user_agent = combined_match.group(4) or "AccessLogMonitor"
        tail = combined_match.group(5) or ""
    else:
        req_match = _REQ_RE.search(stripped)
        if not req_match:
            return None
        method = req_match.group(1).upper()
        target = req_match.group(2)
        ua_match = _UA_RE.search(stripped)
        if ua_match:
            user_agent = ua_match.group(1) or "AccessLogMonitor"

    if "?" in target:
        req_path, qs = target.split("?", 1)
    else:
        req_path, qs = target, ""

    candidates: list[str] = []
    candidates.extend(_extract_query_values(qs))

    decoded_path = unquote(req_path) if "%" in req_path else req_path
    if decoded_path and _SUSPICIOUS_PATH_RE.search(decoded_path):
        candidates.append(decoded_path.strip())

    candidates.extend(_extract_referer_candidates(referer))

    decoded_ua = unquote_plus(user_agent) if "%" in user_agent else user_agent
    if decoded_ua and _SUSPICIOUS_HEADER_RE.search(decoded_ua):
        candidates.append(decoded_ua.strip())

    if tail:
        candidates.extend(_extract_body_candidates(tail))

    unique_candidates = list(dict.fromkeys(c for c in candidates if c))
    if not unique_candidates:
        return None

    meta = {
        "query": unique_candidates[0],
        "method": method,
        "path": req_path or "/",
        "user_agent": user_agent,
    }
    return meta, unique_candidates


def parse_access_log_line(line: str) -> dict[str, str] | None:
    """Extract method, path, primary candidate query, and user-agent from one log line."""
    entry = parse_access_log_entry(line)
    return entry[0] if entry else None


def score_log_entries(
    entries: list[tuple[str, dict[str, str], list[str]]],
    *,
    threshold: float,
    model_id: str | None,
    source: str,
) -> list[dict[str, Any]]:
    """Run one vectorized batch over all candidates and keep the highest-risk hit per log line."""
    if not entries:
        return []
    flat_queries: list[str] = []
    slices: list[tuple[int, int]] = []
    for _, _, cands in entries:
        start = len(flat_queries)
        flat_queries.extend(cands)
        slices.append((start, len(flat_queries)))

    preds = detect_batch(flat_queries, threshold=threshold, model_id=model_id)
    payloads: list[dict[str, Any]] = []
    for (line, parsed, _), (start, end) in zip(entries, slices):
        group = preds[start:end]
        best = group[0]
        if any(r["prediction"] == 1 for r in group):
            best = max(
                (r for r in group if r["prediction"] == 1),
                key=lambda r: float(r["confidence"]),
            )
        payloads.append({**best, **parsed, "query": best["query"], "source": source, "log_line": line})
    return payloads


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
            entries: list[tuple[str, dict[str, str], list[str]]] = []
            for line in unique:
                if line in seen:
                    continue
                parsed_entry = parse_access_log_entry(line)
                if not parsed_entry:
                    continue
                entries.append((line, parsed_entry[0], parsed_entry[1]))
                seen.add(line)

            for start in range(0, len(entries), LOG_CHUNK_SIZE):
                chunk = entries[start : start + LOG_CHUNK_SIZE]
                payloads = score_log_entries(
                    chunk, threshold=threshold, model_id=model_id, source="log-monitor",
                )
                saved_rows = insert_events_bulk(db, payloads, preview_limit=len(payloads))
                threats = sum(ev["prediction"] == 1 for ev in saved_rows)
                with self._lock:
                    self.lines_processed += len(saved_rows)
                    self.threats_found += threats
                broker.publish("monitor")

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
            previous_error = self.last_error
            try:
                lines = self._read_new_lines()
                if lines:
                    self._ingest_lines(lines)
                self.last_error = None
            except Exception as exc:
                self.last_error = str(exc)
            if previous_error != self.last_error:
                broker.publish("monitor")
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
                broker.publish("monitor")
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
        broker.publish("monitor")
        return self.status()

    def stop(self) -> dict[str, Any]:
        self._stop_event.set()
        if self._thread and self._thread.is_alive():
            self._thread.join(timeout=2.0)
        with self._lock:
            was_running = self.running
            self.running, self._thread = False, None
        if was_running:
            broker.publish("monitor")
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
