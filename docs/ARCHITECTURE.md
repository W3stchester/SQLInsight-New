# System Architecture (`docs/ARCHITECTURE.md`)

```text
React + Vite Dashboard (frontend/dist/, 4 tabs: Dashboard | Query Scan | Model Lab | Alert)
        │  REST JSON & Streaming CSV/JSON (/api/*)
        ▼
Python FastAPI + Uvicorn (backend/server.py -> backend/main.py, default 127.0.0.1:3000)
  ├── backend/auth.py        ──► Optional constant-time ADMIN_TOKEN guard (Bearer / X-Admin-Token)
  ├── backend/schemas.py     ──► Pydantic request validation & OpenAPI (/docs)
  ├── ml/detect.py           ──► In-process scikit-learn (.joblib) inference, detect_batch() & XAI
  ├── backend/log_monitor.py ──► Threaded Apache/Nginx access log tailer (dedup + global model/threshold)
  ├── backend/crypto.py      ──► Fernet authenticated encryption for SMTP secrets at rest
  ├── backend/alerts.py      ──► Background SMTP delivery, cooldown throttling, digest timer & audit log
  └── backend/database.py    ──► SQLAlchemy ORM (SQLite WAL), SQL stats, pagination & streaming export
```

## SQLite Tables (`runtime/sql-sniffer.db`)

- **`events`**: Detection history indexed on `ts`, `prediction`, `source`, `verdict`, and `attack_type`.
- **`system_settings`**: Single-row global runtime configuration (`default_model_id`, `default_threshold`).
- **`alert_settings`**: Single-row SMTP and notification rules (`cooldown_seconds`, `digest_enabled`, `digest_interval_minutes`, Fernet-encrypted `smtp_password`).
- **`alert_logs`**: Paginated delivery audit trail (`sent`, `failed`, `suppressed`) with timestamps, source, subject, risk score, event count, recipients, and error details.

## Key Design Decisions

- **Two languages only: Python (backend + ML) and TypeScript/React (frontend).** Zero Express/Node backend code or IPC subprocess bridge.
- **Direct in-process inference:** `ml/detect.py` loads `.joblib` artifacts once at FastAPI startup. Global default model and threshold are configured solely in **Model Lab** and shared across Query Scan, CSV Batch, Log Import, and Log Monitor.
- **Clean log separation:** Manual queries scanned via Query Scan are stored in SQLite only and no longer append synthetic entries into `logs/access.log`.
- **Memory-bounded reads and exports:** Both detection events and alert delivery history use server-side `page` / `page_size` pagination (max `100` per page), while CSV/JSON exports stream directly from SQLite via keyset pagination with no 500-row cap.
- **Encrypted secrets & optional admin lock:** Saved SMTP passwords are encrypted with Fernet (`SQL_SNIFFER_SECRET_KEY` or `runtime/.secret.key` with `0600`). Binding defaults to `127.0.0.1` (`HOST=0.0.0.0` supported via `.env`), and setting `ADMIN_TOKEN` enables a constant-time Bearer token guard across sensitive and write/scan endpoints (`scan`, `batch`, `log analyze`, settings, SMTP, monitor start/stop, exports, reset, and clear-all; held in browser JS memory only, never `localStorage`).
- **Explicit destructive-action confirmations:** **Reset** (beside the events table) clears only events, **Clear** (on alert delivery history) clears only email logs, and **Clear All** (in the top bar) wipes all events, logs, SMTP settings/password, and resets global detection defaults after showing an explicit confirmation dialog listing every affected item.
- **Self-healing cold boots:** `backend/server.py` loads optional `.env` variables, checks required Python runtime packages before importing `h11`/`uvicorn`, and installs missing packages automatically when needed.
