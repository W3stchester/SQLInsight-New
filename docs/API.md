# REST API Reference (`docs/API.md`)

Interactive Swagger UI is automatically served by FastAPI at **`http://127.0.0.1:3000/docs`** (ReDoc at `/redoc`).

## Optional Admin Token Protection (`ADMIN_TOKEN`)

If `ADMIN_TOKEN` is left empty (default), all endpoints are open for local use. When `ADMIN_TOKEN` is set in `.env` or the process environment, protected endpoints require `Authorization: Bearer <ADMIN_TOKEN>` (or `X-Admin-Token: <ADMIN_TOKEN>`), verified in constant time via `hmac.compare_digest`.

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/auth/status` | Returns `{ auth_required, authenticated }` without exposing the token |
| `POST` | `/api/auth/verify` | Validates the provided admin token (`401` if invalid) |

## Health, Model & Global Settings

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `GET` | `/api/health` | Public | Service health, `version`, `engine`, `storage`, `model_loaded`, `monitor_running`, `auth_required` |
| `GET` | `/api/model` | Public | Full `metrics.json` payload (5-model comparison, 5-fold CV, **GroupShuffleSplit & 5-fold GroupKFold**, near-duplicate `similarity_audit`, ablation, OOD, threshold tuning, bias audit) |
| `GET` | `/api/model/external-benchmarks` | Public | List bundled independent external CSV benchmarks (e.g. `webinject2026_sqli`) |
| `POST` | `/api/model/evaluate-external` | Admin* | **Unified streaming NDJSON** external CSV evaluation (`?bundled_id=` or raw `text/csv` body, **no retraining, no DB inserts, no row/byte cap**); supports `tz=Asia/Tehran\|UTC`, emitting live `progress` events (`done`, `total`, `tp`, `tn`, `fp`, `fn`) followed by exact final `result` metrics (`confusion`, `overlap_with_train`, `by_category`, `sample_fp`, `sample_fn`) |
| `GET` | `/api/settings/detection` | Public | Read the global default detection model and threshold (`default_model_id`, `default_threshold`, `available_models`) |
| `PUT` | `/api/settings/detection` | Admin* | Save global default model and threshold (single source of truth for Query Scan, CSV Batch, Log Import, and Log Monitor) |

## Detection & Log Monitoring

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `POST` | `/api/scan` | Admin* | Classify one query (uses global model/threshold unless overridden), store in SQLite (without writing to `logs/access.log`), return XAI (+ optional 5-model comparison), and dispatch email alert rules |
| `POST` | `/api/scan/batch` | Admin* | Parse CSV via `pandas` (`query`/`payload`/`input` or col 0, optional `label`/`is_attack`/`ground_truth`/`class`/`target`/`y` column, max **200,000 rows / 100 MB**), run vectorized `detect_batch()` in chunks, persist `ground_truth`, return `confusion` (`TP/TN/FP/FN`) when labeled, and send one batch summary alert if suspicious rows exist |
| `GET` | `/api/monitor/status` | Public | Threaded Apache/Nginx log tailer state |
| `POST` | `/api/monitor/start` | Admin* | Start inline tailing `{ "log_path": "logs/access.log" }` (0.5s poll, no line cap, vectorized batch inserts) using the global default model/threshold |
| `POST` | `/api/monitor/stop` | Admin* | Stop tailing the active log file |
| `POST` | `/api/monitor/analyze` | Admin* | Parse & classify pasted Apache/Nginx log lines (no line cap; processed in vectorized chunks), skipping duplicates already in SQLite; returns `{ processed, skipped_duplicates, attacks, model_id, threshold, truncated, results }` |

## Events, Review Labels, Pagination, Stats, Streaming Export & System Reset

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `GET` | `/api/events` | Public | Paginated, filtered events (`page`, `page_size` up to `100`, `verdict`, `attack_type`, `source`, `review`, `min_risk`, `q`, `hours`, `tz=Asia/Tehran\|UTC`). Returns `{ timezone, events, total, page, page_size, total_pages, truncated }` including `ground_truth` and `outcome` |
| `PATCH` | `/api/events/{event_id}/review` | Admin* | Set or clear analyst ground-truth label (`{ "ground_truth": 0 \| 1 \| null }`); returns updated event with computed `outcome` (`TP\|TN\|FP\|FN\|null`) |
| `GET` | `/api/events/export` | Admin* | **Unbounded streaming export** of all matching events (supports `review` & `tz=Asia/Tehran\|UTC` — outputs `+03:30` for Tehran or `Z` for UTC) as CSV (`sql-sniffer-events-tehran.csv` / `-utc.csv`) or JSON (`sql-sniffer-events-tehran.json` / `-utc.json`) |
| `GET` | `/api/stats` | Public | SQL-aggregated KPI totals, `review_metrics` (`unreviewed`, `reviewed`, `tp`, `tn`, `fp`, `fn`, `accuracy`, `precision`, `recall`, `f1`, `fpr`), 24h timeline (`tz=Asia/Tehran\|UTC`), attack-type distribution (all synchronized with active filters), plus model headline metrics |
| `POST` | `/api/reset` | Admin* | Clear **only** detection events from SQLite (keeps SMTP, alert history, and global model settings) |
| `POST` | `/api/system/clear-all` | Admin* | **Clear everything**: stops Log Monitor if running, clears cooldown/digest timers, deletes all events, alert delivery logs, SMTP/notification settings (including encrypted password), and resets global model/threshold to defaults |

## Email Alerts, Encrypted SMTP, Cooldown, Digest & Paginated History

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `GET` | `/api/alerts/settings` | Admin* | Read alert rules and SMTP config (never returns password or ciphertext; includes `password_set`, `password_encrypted`, `password_decrypt_error`, `pending_digest_count`) |
| `PUT` | `/api/alerts/smtp` | Admin* | Save SMTP settings; encrypts password at rest using Fernet (`enc::` prefix). Blank password keeps the saved encrypted secret |
| `PUT` | `/api/alerts/notifications` | Admin* | Save notification toggle, active recipients, event sources, `min_risk` (`50–100`), `cooldown_seconds` (`0–86400`), `digest_enabled`, and `digest_interval_minutes` (`1–1440`) |
| `POST` | `/api/alerts/test` | Admin* | Send a test email immediately and log the outcome (`sent` or `failed`) in `alert_logs` |
| `GET` | `/api/alerts/history` | Admin* | Paginated delivery audit logs (`page`, `page_size` up to `100`, optional `status=sent\|failed\|suppressed`). Returns `{ items, total, page, page_size, total_pages }` |
| `DELETE` | `/api/alerts/history` | Admin* | Clear all rows from `alert_logs` |
| `POST` | `/api/alerts/digest/flush` | Admin* | Send any queued digest events immediately as one summary email |

*`Admin*` routes are open when `ADMIN_TOKEN` is unset (default), and enforce Bearer/header token verification when `ADMIN_TOKEN` is configured.
