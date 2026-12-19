# REST API Reference (`docs/API.md`)

Interactive Swagger UI is automatically served by FastAPI at **`http://localhost:3000/docs`** (ReDoc at `/redoc`).

## Health, Model & Global Settings

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/health` | Service health, `version`, `engine`, `storage`, `model_loaded`, `monitor_running` |
| `GET` | `/api/model` | Full `metrics.json` payload (5-model comparison, 5-fold CV, ablation, OOD, threshold tuning, bias audit, figure list) |
| `GET` | `/api/settings/detection` | Read the global default detection model and threshold (`default_model_id`, `default_threshold`, `available_models`) |
| `PUT` | `/api/settings/detection` | Save global default model and threshold (applied to CSV Batch, Log Import, Log Monitor, and Query Scan defaults) |
| `GET` | `/api/figures/{name}` | Download an allowlisted 200-DPI thesis PNG figure |

## Detection & Log Monitoring

| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/scan` | Classify one query (uses global model/threshold unless overridden), store in SQLite, return XAI (+ optional 5-model comparison), and dispatch email alert rules |
| `POST` | `/api/scan/compare` | Compare all 5 models side-by-side on one query without writing to SQLite (defaults to global threshold) |
| `POST` | `/api/scan/batch` | Parse CSV via `pandas` (`query`/`payload`/`input` or col 0, max **200,000 rows / 100 MB**), run vectorized `detect_batch()` in chunks, bulk-insert into SQLite, send one batch summary alert if suspicious rows exist |
| `GET` | `/api/monitor/status` | Threaded Apache/Nginx log tailer state |
| `POST` | `/api/monitor/start` | Start tailing `{ "log_path": "logs/access.log" }` using the global default model/threshold |
| `POST` | `/api/monitor/stop` | Stop tailing the active log file |
| `POST` | `/api/monitor/analyze` | Parse & classify pasted Apache/Nginx log lines (max 100), skipping lines already stored in SQLite |

## Events, Pagination, Stats & Streaming Export

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/events` | Paginated, filtered events (`page`, `page_size` up to `100`, `verdict`, `attack_type`, `source`, `min_risk`, `q`, `hours`). Returns `{ events, total, page, page_size, total_pages, limit, truncated }` |
| `GET` | `/api/events/export` | **Unbounded streaming export** of all matching events as CSV (`format=csv`) or JSON (`format=json`) using keyset pagination |
| `GET` | `/api/stats` | SQL-aggregated KPI totals, 24h timeline, attack-type distribution (all synchronized with active filters), plus model headline metrics |
| `POST` | `/api/reset` | Clear all scanned events from SQLite via SQLAlchemy |

## Email Alerts, Encrypted SMTP, Cooldown, Digest & History

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/alerts/settings` | Read alert rules and SMTP config (never returns password or ciphertext; includes `password_set`, `password_encrypted`, `password_decrypt_error`, `pending_digest_count`) |
| `PUT` | `/api/alerts/smtp` | Save SMTP settings; encrypts password at rest using Fernet (`enc::` prefix). Blank password keeps the saved encrypted secret |
| `PUT` | `/api/alerts/notifications` | Save notification toggle, active recipients, event sources, `min_risk` (`50–100`), `cooldown_seconds` (`0–86400`), `digest_enabled`, and `digest_interval_minutes` (`1–1440`) |
| `POST` | `/api/alerts/test` | Send a test email immediately and log the outcome (`sent` or `failed`) in `alert_logs` |
| `GET` | `/api/alerts/history` | List delivery audit logs (`limit` up to `200`, optional `status=sent\|failed\|suppressed`) |
| `DELETE` | `/api/alerts/history` | Clear all rows from `alert_logs` |
| `POST` | `/api/alerts/digest/flush` | Send any queued digest events immediately as one summary email |
