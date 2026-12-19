# SQL-Sniffer

**Machine-Learning Intrusion Detection System for SQL Injection Attacks**

SQL-Sniffer is built with a **100% Python backend (`FastAPI` + `SQLAlchemy` + `Pydantic` + `pandas` + `scikit-learn` + `cryptography`)** and a **React (`Vite` + `TypeScript` + `Tailwind`)** dashboard.

---

## Tech Stack

- **Backend API:** `FastAPI` + `Uvicorn` (interactive OpenAPI / Swagger UI available at **`/docs`**)
- **Database & ORM:** `SQLAlchemy` over embedded SQLite with WAL mode & indexes (`runtime/sql-sniffer.db`)
- **Validation, CSV & Security:** `Pydantic` request schemas, `pandas` CSV batch parsing, streaming CSV/JSON exports, and `cryptography` (Fernet) encryption for SMTP credentials at rest
- **Machine Learning:** `scikit-learn` (`FeatureUnion` of word `1-2` + `char_wb` `3-5` `TfidfVectorizer`s), `joblib`, `numpy`, `scipy`, `matplotlib`
- **Frontend:** `React 19`, `Vite`, `TypeScript`, `Tailwind CSS`, `Recharts`

---

## Dashboard Tabs & Key Features

1. **Dashboard**
   - KPI summary cards, 24-hour Threat Timeline, Attack Type breakdown, and **Recent Detection Events** table.
   - Shared filters (`search`, `verdict`, `attack_type`, `source`, `min_risk`, `hours`) dynamically update KPIs, charts, table, and exports together.
   - **Full server-side pagination** (`25` / `50` / `100` rows per page, First/Prev/Next/Last navigation) and **unbounded streaming CSV/JSON export** (no 500-row cap).
2. **Query Scan**
   - **Live Query Scan** with model selector, decision threshold slider (`0.05`–`0.95`), **live side-by-side 5-model comparison**, obfuscation flags, and **XAI feature contributions**.
   - **CSV Batch Scan** up to **200,000 rows / 100 MB** using 4 MB slice-streaming client validation, progress bar with cancel button, vectorized `detect_batch()` inference, and chunked SQLite bulk inserts.
   - **Access Log Monitor** (threaded Apache/Nginx file tailer + pasted log analyzer with duplicate-line deduplication against SQLite).
   - Batch Scan, Log Import, and Log Monitor automatically use the **global default model and threshold** configured in Model Lab.
3. **Model Lab**
   - **Global Runtime Configuration** card to set and persist the default detection model and decision threshold (with one-click `0.50` and Best-F1 buttons).
   - Full comparison of 5 methods on the exact same unseen held-out test set (`0` train/test overlap after normalization & deduplication): `LogisticRegression`, calibrated `LinearSVC`, `ComplementNB`, `RandomForestClassifier`, and `RegexBaseline`.
   - Confusion matrix, 5-fold stratified CV (`mean ± std`), ROC & PR curves, **140-case Normalization Ablation Study**, **60-case Curated OOD Stress Benchmark**, Dataset Bias Audit, Threshold Tuning, and downloadable **200-DPI Matplotlib PNG figures**.
4. **Alert**
   - **Email (SMTP) Configuration** with **Fernet-encrypted password storage at rest** (uses `SQL_SNIFFER_SECRET_KEY` env var or an auto-generated `0600` key file in `runtime/.secret.key`). Never exposes plaintext or ciphertext passwords via API.
   - **Email Notifications** rules: enable toggle, recipient multi-select, source filters (`scanner`, `csv-batch`, `log-import`, `log-monitor`), minimum risk slider (`50%`–`100%`), **anti-spam cooldown** (`0`–`86400s` per source + attack tag), and **digest aggregation mode** (`1`–`1440m` summary timer + manual **Send digest now** action).
   - **Alert Delivery History** audit table showing every `sent`, `failed`, and `suppressed` email with timestamps, source, subject, event count, recipients, and failure/suppression reason.

---

## Project Structure

```text
sql-sniffer/
├── backend/                   # Unified Python FastAPI backend
│   ├── server.py              #   Uvicorn runner (SafeH11Protocol + fresh-container dep bootstrap)
│   ├── main.py                #   FastAPI routes, pagination, streaming export, OpenAPI docs, SPA
│   ├── crypto.py              #   Fernet authenticated encryption for SMTP secrets at rest
│   ├── alerts.py              #   SMTP delivery, cooldown throttling, digest mode & audit logs
│   ├── models.py              #   SQLAlchemy ORM (events, alert_settings, alert_logs, system_settings)
│   ├── database.py            #   SQLite WAL engine, SQL stats, migrations & streaming exports
│   ├── schemas.py             #   Pydantic validation schemas
│   └── log_monitor.py         #   Apache/Nginx log parser & background tailer thread
├── ml/                        # scikit-learn ML pipeline
│   ├── normalize.py           #   URL/double-URL decode, inline comment collapse, hex/CHAR decode
│   ├── baseline_regex.py      #   Non-ML WAF Regex baseline + post-detection rule tagging
│   ├── preprocess.py          #   pandas loader, dedup, leakage check, sklearn FeatureUnion
│   ├── metrics.py             #   sklearn.metrics evaluation, curves & threshold sweep
│   ├── obfuscation_set.py     #   140-case obfuscation benchmark + 60-case OOD stress set
│   ├── train_model.py         #   Reproducible training, CV, ablation, joblib & PNG figures
│   ├── detect.py              #   In-process inference, vectorized detect_batch(), XAI & compare
│   └── artifacts/             #   .joblib models, 6 PNG figures, metrics.json & thesis_tables.md
├── frontend/                  # React + Vite + TypeScript + Tailwind dashboard (4 tabs)
├── tests/
│   ├── test_ml.py             #   Python ML & preprocessing unit tests
│   └── test_api.py            #   FastAPI, encryption, cooldown/digest, pagination & export tests
├── data/
│   └── Modified_SQL_Dataset.csv
├── docs/                      # API, architecture, model & dataset docs (+ archived docs/thesis/)
├── .env.example               # HOST, PORT, SQL_SNIFFER_SECRET_KEY placeholders
├── requirements.txt
└── package.json               # Builds React frontend & launches Uvicorn on port 3000
```

---

## Environment Variables

Copy `.env.example` to `.env` if you want to override defaults:

| Variable | Default | Description |
|---|---|---|
| `HOST` | `127.0.0.1` | Bind address for Uvicorn (set `HOST=0.0.0.0` in `.env` to listen on all interfaces / containers) |
| `PORT` | `3000` | HTTP port |
| `SQL_SNIFFER_SECRET_KEY` | Auto-generated `runtime/.secret.key` (`0600`) | Secret used to derive the Fernet key encrypting saved SMTP passwords |

---

## Quick Start & Commands

```bash
# 1. Install dependencies
pip install -r requirements.txt
npm install

# 2. (Optional) Retrain all scikit-learn models & regenerate figures/tables
python3 ml/train_model.py

# 3. Build React frontend & run FastAPI server (port 3000)
npm run dev
#   Dashboard:   http://localhost:3000
#   Swagger UI:  http://localhost:3000/docs

# 4. Run all automated Python tests (ML + FastAPI)
python3 -m unittest discover -s tests -v
```
