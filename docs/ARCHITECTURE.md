# System Architecture (`docs/ARCHITECTURE.md`)

```text
React 19 + Vite + TypeScript Dashboard (frontend/dist/, 4 tabs: Dashboard | Query Scan | Model Lab | Alert)
  ├── lib/csv.ts + EvaluationProgress.tsx  ──► Shared CSV parsing, validation & TP/TN/FP/FN progress UI
  ├── components/alerts/                   ──► NotificationsCard, SmtpCard, AlertHistoryCard, shared
  └── components/model/                    ──► ModelConfigCard, EvaluationCharts, LeakageAndGroupPanels, ExternalDatasetPanel
        │  REST JSON, Streaming NDJSON & Streaming CSV/JSON (/api/*)
        ▼
Python FastAPI + Uvicorn (backend/server.py -> backend/main.py, default 127.0.0.1:3000)
  ├── backend/routers/system.py      ──► health, auth, model, global detection settings, reset, clear-all
  ├── backend/routers/detection.py   ──► scan, scan/batch, monitor start/stop/status/analyze
  ├── backend/routers/events.py      ──► paginated events, analyst review PATCH, streaming export, stats
  ├── backend/routers/model_eval.py  ──► external-benchmarks, unified NDJSON streaming evaluate-external
  ├── backend/routers/alerts.py      ──► SMTP (Fernet), notifications, paginated history, digest flush
  ├── backend/csv_utils.py           ──► Shared CSV column detection, label parsing & confusion helpers
  ├── backend/auth.py                ──► Optional constant-time ADMIN_TOKEN guard (Bearer / X-Admin-Token)
  ├── backend/schemas.py             ──► Pydantic request validation & OpenAPI (/docs)
  ├── backend/log_monitor.py         ──► Inline Apache/Nginx tailer (0.5s poll, unbounded, detect_batch + dedup)
  ├── backend/crypto.py              ──► Fernet authenticated encryption for SMTP secrets at rest
  ├── backend/alerts.py              ──► Background SMTP delivery, cooldown throttling, digest timer & audit log
  ├── backend/database.py            ──► SQLAlchemy ORM (SQLite WAL), SQL stats, pagination & streaming export
  └── ml/                            ──► In-process scikit-learn engine (6 models: LR, SVM, CNB, RF, HGB GBDT, Regex)
        ├── normalize.py / preprocess.py / hard_negatives.py
        ├── detect.py (in-process .joblib inference, detect_batch(), counterfactual HGB & linear XAI)
        └── train_model.py / render_figures.py / artifacts/
```

## SQLite Tables (`runtime/sql-sniffer.db`)

- **`events`**: Detection history indexed on `ts`, `prediction`, `source`, `verdict`, `attack_type`, and analyst `ground_truth`.
- **`system_settings`**: Single-row global runtime configuration (`default_model_id`, `default_threshold`).
- **`alert_settings`**: Single-row SMTP and notification rules (`cooldown_seconds`, `digest_enabled`, `digest_interval_minutes`, Fernet-encrypted `smtp_password`).
- **`alert_logs`**: Paginated delivery audit trail (`sent`, `failed`, `suppressed`) with timestamps, source, subject, risk score, event count, recipients, and error details.

## Key Design Decisions

- **Two languages only: Python (backend + ML) and TypeScript/React (frontend).** Zero Express/Node backend code or IPC subprocess bridge.
- **Modular routers & components:** FastAPI routes are split across 5 domain routers in `backend/routers/`; Alert and Model Lab UIs are split into focused modules under `components/alerts/` and `components/model/`, with shared CSV and live progress helpers (`backend/csv_utils.py`, `frontend/src/lib/csv.ts`, `EvaluationProgress.tsx`).
- **Direct in-process inference (6 methods):** `ml/detect.py` loads `.joblib` artifacts once at FastAPI startup (`LogisticRegression`, `LinearSVC`, `ComplementNB`, `RandomForest`, `HistGradientBoostingClassifier` GBDT, plus `RegexBaseline`). Global default model and threshold are configured solely in **Model Lab** and shared across Query Scan, CSV Batch, Log Import, and Log Monitor.
- **Clean log separation:** Manual queries scanned via Query Scan are stored in SQLite only and never append synthetic entries into `logs/access.log`.
- **Memory-bounded reads & unbounded streams:** Both detection events and alert delivery history use server-side `page` / `page_size` pagination (max `100` per page), while CSV/JSON exports and external dataset evaluation (`POST /api/model/evaluate-external` NDJSON) stream with no row/byte cap.
- **Strict wall-clock timezone support:** UI displays and CSV/JSON exports use real timestamps formatted strictly for **`Asia/Tehran` (`+03:30`)** or **`UTC` (`Z`)**.
- **Encrypted secrets & optional admin lock:** Saved SMTP passwords are encrypted with Fernet (`SQL_SNIFFER_SECRET_KEY` or `runtime/.secret.key` with `0600`). Binding defaults to `127.0.0.1` (`HOST=0.0.0.0` supported via `.env`), and setting `ADMIN_TOKEN` enables a constant-time Bearer token guard across sensitive and write/scan endpoints (held in browser JS memory only, never `localStorage`).
- **Explicit destructive-action confirmations:** **Reset** (beside the events table) clears only events, **Clear** (on alert delivery history) clears only email logs, and **Clear All** (in the top bar) wipes all events, logs, SMTP settings/password, and resets global detection defaults after showing an explicit confirmation dialog listing every affected item.
- **Self-healing cold boots:** `backend/server.py` loads optional `.env` variables, checks required Python runtime packages before importing `h11`/`uvicorn`, and installs missing packages automatically when needed.
