# System Architecture (`docs/ARCHITECTURE.md`)

```text
React + Vite Dashboard (frontend/dist/, 4 tabs: Dashboard | Query Scan | Model Lab | Alert)
        │  REST JSON & Streaming CSV/JSON (/api/*)
        ▼
Python FastAPI + Uvicorn (backend/server.py -> backend/main.py, port 3000)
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
- **`alert_logs`**: Delivery audit trail (`sent`, `failed`, `suppressed`) with timestamps, source, subject, risk score, event count, recipients, and error details.

## Key Design Decisions

- **Two languages only: Python (backend + ML) and TypeScript/React (frontend).** Zero Express/Node backend code or IPC subprocess bridge.
- **Direct in-process inference:** `ml/detect.py` loads `.joblib` artifacts once at FastAPI startup. Large CSV scans (up to 200,000 rows / 100 MB) use vectorized `detect_batch()` and bulk SQLite transactions.
- **Memory-bounded reads and exports:** Dashboard browsing uses server-side pagination (`page` / `page_size`), while CSV/JSON exports stream directly from SQLite via keyset pagination with no 500-row cap.
- **Encrypted secrets at rest:** Saved SMTP passwords are encrypted with Fernet (`cryptography`) using `SQL_SNIFFER_SECRET_KEY` (or a persisted `0600` key file at `runtime/.secret.key`). Legacy plaintext values are automatically migrated on startup.
- **Self-healing cold boots:** `backend/server.py` checks required Python runtime packages before importing `h11`/`uvicorn` and installs missing packages automatically when needed.
- **Out of scope for current version:** Multi-user authentication/RBAC, backup/restore scheduler, external Webhook channels (Slack/Discord/Telegram), and IP/geo tracking.
