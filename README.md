# SQL-Sniffer

**Machine-Learning Intrusion Detection System for SQL Injection Attacks**

SQL-Sniffer is built with a **100% Python backend (`FastAPI` + `SQLAlchemy` + `Pydantic` + `pandas` + `scikit-learn` + `cryptography`)** and a **React (`Vite` + `TypeScript` + `Tailwind`)** dashboard.

---

## Tech Stack

- **Backend API:** `FastAPI` + `Uvicorn` (interactive OpenAPI / Swagger UI available at **`/docs`**)
- **Database & ORM:** `SQLAlchemy` over embedded SQLite with WAL mode & indexes (`runtime/sql-sniffer.db`)
- **Validation, CSV & Security:** `Pydantic` request schemas, `pandas` CSV batch parsing, streaming CSV/JSON exports, `cryptography` (Fernet) encryption for SMTP credentials at rest, and optional constant-time `ADMIN_TOKEN` protection
- **Machine Learning:** `scikit-learn` (`FeatureUnion` of word `1-2` + `char_wb` `3-5` `TfidfVectorizer`s), `joblib`, `numpy`, `scipy`, `matplotlib`
- **Frontend:** `React 19`, `Vite`, `TypeScript`, `Tailwind CSS`, `Recharts`

---

## Dashboard Tabs & Key Features

1. **Dashboard**
   - KPI summary cards, 24-hour Threat Timeline, Attack Type breakdown, and **Recent Detection Events** table.
   - Shared filters (`search`, `verdict`, `attack_type`, `source`, `min_risk`, `hours`) dynamically update KPIs, charts, table, and exports together.
   - **Full server-side pagination** (`25` / `50` / `100` rows per page, First/Prev/Next/Last navigation), **unbounded streaming CSV/JSON export** (no 500-row cap), and a **Reset** button beside the table (with confirmation dialog) that clears **only detection events**.
2. **Query Scan**
   - **Live Query Scan** using the active global model and threshold configured in Model Lab, with **live side-by-side 5-model comparison**, obfuscation flags, and **XAI feature contributions**. Manual scans are saved in SQLite without writing synthetic lines into `logs/access.log`.
   - **CSV Batch Scan** up to **200,000 rows / 100 MB** using 4 MB slice-streaming client validation, progress bar with cancel button, vectorized `detect_batch()` inference, and chunked SQLite bulk inserts.
   - **Access Log Monitor** (threaded Apache/Nginx file tailer + pasted log analyzer with duplicate-line deduplication against SQLite).
3. **Model Lab**
   - **Global Runtime Configuration** card to set and persist the single default detection model and decision threshold (with one-click `0.50` and Best-F1 buttons).
   - Full interactive comparison of 5 methods on the exact same unseen held-out test set (`0` train/test overlap after normalization & deduplication): `LogisticRegression`, calibrated `LinearSVC`, `ComplementNB`, `RandomForestClassifier`, and `RegexBaseline`.
   - Confusion matrix, 5-fold stratified CV (`mean ± std`), ROC & PR curves, **140-case Normalization Ablation Study**, **60-case Curated OOD Stress Benchmark**, Dataset Bias Audit, and Threshold Tuning.
4. **Alert**
   - **Email (SMTP) Configuration** with **Fernet-encrypted password storage at rest**, dirty-state **Save email** button, and enable toggle gated until minimum required SMTP fields are entered.
   - **Email Notifications** rules: enable toggle, recipient multi-select, source filters (`scanner`, `csv-batch`, `log-import`, `log-monitor`), minimum risk slider (`50%`–`100%`), **anti-spam cooldown** (`0`–`86400s`), **digest aggregation mode** (`1`–`1440m` summary timer + manual **Send digest now**), and a footer **Set** button that enables only after a rule changes.
   - **Alert Delivery History** audit table with **server-side pagination** (`10` / `25` / `50` per page, First/Prev/Next/Last), status filtering (`sent`, `failed`, `suppressed`), and a **Clear** button with confirmation dialog.
5. **Global `Clear All` (Top Header)**
   - Available across all tabs with a confirmation modal listing everything affected: stops Log Monitor if running, clears cooldown/digest timers, deletes all detection events, alert delivery logs, SMTP credentials/settings, notification rules, and resets global model/threshold defaults.

---

## Project Structure

```text
sql-sniffer/
├── backend/                   # Unified Python FastAPI backend
│   ├── server.py              #   Uvicorn runner (SafeH11Protocol, .env loader, dep bootstrap)
│   ├── auth.py                #   Optional constant-time ADMIN_TOKEN guard
│   ├── main.py                #   FastAPI routes, pagination, streaming export, clear-all, SPA
│   ├── crypto.py              #   Fernet authenticated encryption for SMTP secrets at rest
│   ├── alerts.py              #   SMTP delivery, cooldown throttling, digest mode & audit logs
│   ├── models.py              #   SQLAlchemy ORM (events, alert_settings, alert_logs, system_settings)
│   ├── database.py            #   SQLite WAL engine, SQL stats, migrations & streaming exports
│   ├── schemas.py             #   Pydantic validation schemas
│   └── log_monitor.py         #   Apache/Nginx log parser & background tailer thread
├── ml/                        # scikit-learn ML pipeline & trained .joblib artifacts
├── frontend/                  # React + Vite + TypeScript + Tailwind dashboard (4 tabs)
├── tests/                     # Python unit & FastAPI integration tests
├── data/                      # Modified_SQL_Dataset.csv
├── docs/                      # API, architecture, model & dataset docs
├── .env.example               # HOST, PORT, SQL_SNIFFER_SECRET_KEY, ADMIN_TOKEN placeholders
├── requirements.txt
└── package.json               # Builds React frontend & launches Uvicorn on port 3000
```

---

## Environment Variables

Copy `.env.example` to `.env` if you want to override defaults (`.env` is loaded automatically by `backend/server.py` without extra packages):

| Variable | Default | Description |
|---|---|---|
| `HOST` | `127.0.0.1` | Bind address for Uvicorn (set `HOST=0.0.0.0` in `.env` to listen on all interfaces / containers) |
| `PORT` | `3000` | HTTP port |
| `SQL_SNIFFER_SECRET_KEY` | Auto-generated `runtime/.secret.key` (`0600`) | Secret used to derive the Fernet key encrypting saved SMTP passwords |
| `ADMIN_TOKEN` | *(empty — auth disabled)* | Optional secret token protecting write/scan routes (`scan`, `CSV batch`, `log analyze`), settings, SMTP, monitor start/stop, exports, reset, and clear-all routes (pass via `Authorization: Bearer <token>`). Kept in browser memory only. |

---

## Quick Start & Commands

```bash
# 1. Install dependencies
pip install -r requirements.txt
npm install

# 2. (Optional) Retrain all scikit-learn models & regenerate artifacts
python3 ml/train_model.py

# 3. Build React frontend & run FastAPI server (port 3000)
npm run dev
#   Dashboard:   http://127.0.0.1:3000
#   Swagger UI:  http://127.0.0.1:3000/docs

# 4. Run all automated Python tests (ML + FastAPI)
python3 -m unittest discover -s tests -v
```
