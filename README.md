<div align="center">

# SQL-Sniffer

**Machine-Learning Intrusion Detection System for SQL Injection Attacks**

A full-stack security monitoring platform powered by a **100% Python backend** (`FastAPI` · `SQLAlchemy` · `Pydantic` · `pandas` · `scikit-learn` · `cryptography`) and an interactive **React dashboard** (`React 19` · `Vite` · `TypeScript` · `Tailwind CSS` · `Recharts`).

![Backend](https://img.shields.io/badge/Backend-FastAPI_%7C_SQLAlchemy-009688?style=flat-square)
![ML](https://img.shields.io/badge/ML-scikit--learn_1.2.1-F7931E?style=flat-square)
![Frontend](https://img.shields.io/badge/Frontend-React_19_%7C_TypeScript-3178C6?style=flat-square)
![Database](https://img.shields.io/badge/Storage-SQLite_(WAL)-003B57?style=flat-square)
![Tests](https://img.shields.io/badge/Tests-29_Passing-22C55E?style=flat-square)

**Language:** **English** · [فارسی](README.fa.md)

[Features](#-features--dashboard-tabs) · [Architecture](#-architecture) · [Model Benchmarks](#-model-benchmarks) · [Quick Start](#-quick-start) · [Configuration](#-configuration--security) · [Project Structure](#-project-structure) · [Documentation](#-documentation)

</div>

---

## Overview

**SQL-Sniffer** detects SQL injection (SQLi) attempts in real time across single query scans, large CSV batch uploads, and live Apache/Nginx access logs. Every classification runs in-process using pre-trained `scikit-learn` pipelines with URL/comment/hex/CHAR normalization, explainable feature contributions (XAI), post-detection attack-type tagging, persistent SQLite storage, and configurable SMTP email alerting with cooldown throttling and digest batching.

### Highlights

- **Single source of truth for detection:** Pick the active model and decision threshold once in **Model Lab**; every scan path (Query Scan, CSV Batch, Log Import, and Log Monitor) uses that exact configuration automatically.
- **Zero-leakage ML evaluation:** Deduplicated and normalized corpus (`30,808` unique queries, `0` train/test overlap) benchmarked across 5 methods, 5-fold stratified CV, a 140-case obfuscation ablation study, and a 60-case OOD stress test.
- **Encrypted secrets & optional admin lock:** SMTP passwords are encrypted at rest with Fernet (`enc::` prefix). Binding defaults to `127.0.0.1:3000`, and setting `ADMIN_TOKEN` enables constant-time Bearer token protection across write/scan, settings, SMTP, monitor control, export, reset, and clear-all endpoints.
- **Memory-bounded reads & unbounded exports:** Both Detection Events and Alert Delivery History use server-side `page` / `page_size` pagination (up to `100` rows per page), while CSV/JSON exports stream directly from SQLite via keyset pagination with no row cap.
- **Safe destructive actions:** Clear separation between events-only **Reset**, email-history **Clear**, and global **Clear All** — each guarded by an explicit confirmation dialog detailing every affected item.

---

## ✨ Features & Dashboard Tabs

### 1. Dashboard
- Real-time KPI summary cards, 24-hour Threat Timeline chart, and Attack Type distribution chart.
- Shared filter bar (`search`, `verdict`, `attack_type`, `source`, `min_risk`, `hours`) that keeps KPIs, charts, table rows, and exports synchronized.
- **Recent Detection Events** table with server-side pagination (`25` / `50` / `100` per page, First / Prev / Next / Last navigation), streaming **CSV** / **JSON** export, and an events-only **Reset** button with confirmation.

### 2. Query Scan
- **Single Query Scanner:** Classifies one payload using the global model and threshold from **Model Lab**, shows obfuscation flags (`URL`, `comment`, `hex/CHAR`, `whitespace`), normalized text, XAI feature contributions, and **live side-by-side 5-model comparison**. Manual scans are recorded in SQLite only — they do not write synthetic lines into `logs/access.log`.
- **CSV Batch Scan:** Supports files up to **200,000 rows / 100 MB** with 4 MB slice-streaming client validation, live progress bar and cancel button, vectorized `detect_batch()` inference, and chunked bulk inserts into SQLite.
- **Access Log Monitor:** Threaded inline Apache/Nginx access log tailer (`0.5s` poll, no line limit, vectorized `detect_batch()` + chunked bulk inserts) plus pasted log-line analyzer with no line cap and SQLite duplicate-line deduplication.

### 3. Model Lab
- **Global Runtime Configuration:** Select the active ML/rule model and decision threshold (with one-click **`0.50`** and **Best-F1** presets) and persist them as the global default.
- Interactive comparison of all 5 methods on the same unseen held-out test split (`6,162` queries).
- Confusion matrix, 5-fold stratified cross-validation (`mean ± std`), interactive **ROC** and **Precision–Recall** curves, **Threshold Tuning** sweep, **140-case Normalization Ablation Study**, **60-case Curated OOD Stress Benchmark**, and **Dataset Bias Audit**.

### 4. Alert
- **Email (SMTP) Configuration:** Host, port, encryption (`STARTTLS` / `SSL/TLS` / `None`), username, sender, recipients, **Fernet-encrypted password storage**, gated enable toggle, and dirty-state **Save email** + **Send test** footer actions.
- **Email Notifications:** Enable toggle, recipient multi-select, source filters (`scanner`, `csv-batch`, `log-import`, `log-monitor`), minimum risk slider (`50%`–`100%`), **anti-spam cooldown** (`0`–`86,400s`), **digest aggregation mode** (`1`–`1,440m` summary timer + manual **Send digest now**), and a dirty-state **Set** button that commits rule changes only when clicked.
- **Alert Delivery History:** Audit table with server-side pagination (`10` / `25` / `50` per page, First / Prev / Next / Last), status filtering (`sent`, `failed`, `suppressed`), and a **Clear** button with confirmation.

### Global `Clear All` (Top Header)
Available from every tab with a confirmation dialog listing everything that will be wiped or reset: stops Log Monitor if running, clears cooldown/digest timers, deletes all detection events and alert delivery logs, wipes SMTP settings and encrypted credentials, clears notification rules, and restores global model/threshold defaults.

---

## 🏗 Architecture

```text
┌────────────────────────────────────────────────────────────────────────┐
│  React 19 + Vite + TypeScript + Tailwind + Recharts (frontend/dist/)   │
│  4 Tabs:  Dashboard  │  Query Scan  │  Model Lab  │  Alert             │
└──────────────────────────────────┬─────────────────────────────────────┘
                                   │  REST JSON & Streaming CSV/JSON (/api/*)
                                   ▼
┌────────────────────────────────────────────────────────────────────────┐
│  Python FastAPI + Uvicorn (backend/server.py → backend/main.py)        │
│  Default bind: 127.0.0.1:3000  ·  Swagger UI: /docs  ·  ReDoc: /redoc  │
├────────────────────────────────────────────────────────────────────────┤
│  • auth.py         Optional constant-time ADMIN_TOKEN guard            │
│  • schemas.py      Pydantic request validation & OpenAPI schemas       │
│  • ml/detect.py    In-process .joblib inference, detect_batch() & XAI  │
│  • log_monitor.py  Threaded Apache/Nginx log tailer & deduplication    │
│  • crypto.py       Fernet authenticated encryption for SMTP passwords  │
│  • alerts.py       SMTP dispatch, cooldown throttling & digest timer   │
│  • database.py     SQLAlchemy ORM (SQLite WAL), pagination & exports   │
└──────────────────────────────────┬─────────────────────────────────────┘
                                   ▼
┌────────────────────────────────────────────────────────────────────────┐
│  SQLite WAL Database (runtime/sql-sniffer.db)                          │
│  Tables: events · system_settings · alert_settings · alert_logs        │
└────────────────────────────────────────────────────────────────────────┘
```

### Runtime Notes
- **Two languages only:** Python (backend + ML) and TypeScript/React (frontend).
- **Direct in-process inference:** `.joblib` models load once on FastAPI startup — no subprocess IPC overhead.
- **Proxy-safe HTTP handling:** `SafeH11Protocol` in `backend/server.py` gracefully drops unsupported non-WebSocket `Upgrade` headers (such as `h2c`) so reverse proxies do not trigger `400 Unsupported upgrade request`.
- **Self-bootstrapping environment:** `backend/server.py` automatically loads `.env` (without overriding existing env vars), accepts optional `--host` / `--port` CLI flags, and installs missing Python runtime dependencies on fresh containers if needed.

---

## 📊 Model Benchmarks

Evaluated on **`data/Modified_SQL_Dataset.csv`** after normalization and deduplication:
- **Raw rows:** `30,918` → **Unique rows:** `30,808` (`108` duplicates removed, `2` conflicting labels dropped)
- **Split:** Stratified 80/20 (`24,646` train / `6,162` held-out test, **`0` overlap**)
- **Features:** `92,285` sparse TF-IDF columns (`FeatureUnion`: word `1–2` + `char_wb` `3–5`, `min_df=2`) + `22` compact structural features for Random Forest

### Held-Out Test Set Comparison (`6,162` unseen queries)

| Model | Accuracy | Precision | Recall | F1 | FPR | ROC-AUC | PR-AUC |
|---|---:|---:|---:|---:|---:|---:|---:|
| **Logistic Regression** *(initial default)* | **99.68%** | **99.73%** | **99.38%** | **99.56%** | **0.15%** | **99.89%** | **99.90%** |
| Linear SVM (calibrated) | 99.74% | 99.73% | 99.56% | 99.65% | 0.15% | 99.87% | 99.89% |
| Random Forest | 99.69% | 99.65% | 99.51% | 99.58% | 0.21% | 100.00% | 99.99% |
| Complement Naive Bayes | 93.90% | 86.15% | 99.34% | 92.28% | 9.25% | 99.84% | 99.79% |
| Regex Baseline *(non-ML)* | 85.64% | 90.86% | 67.67% | 77.57% | 3.95% | 81.86% | 73.34% |

- **Recommended threshold (Best F1):** `0.70` → F1 **`99.60%`**, Precision `99.87%`, Recall `99.34%`, FPR `0.08%` (`FP=3, FN=15`)
- **High-Recall threshold:** `0.20` → Recall **`99.65%`**, F1 `99.47%`, FPR `0.41%` (`FP=16, FN=8`)
- **Normalization Ablation (`140` obfuscation + edge cases):** Recall improves from **`94.0%`** (raw) to **`97.0%`** (normalized) with **`0.0%` FPR** (`URL encoding`: `75.0%` → `95.0%`).
- **Curated OOD Stress Benchmark (`60` cases):** Logistic Regression & Linear SVM reach **`98.33%`** accuracy (`0.0%` FPR); Random Forest & Regex reach **`100.0%`** (`0.0%` FPR).

### Transparency & Known Limitations
- **Binary ML + Rule Tagging:** The ML model performs binary classification (`Suspicious` / `Normal`). Attack categories (`UNION-based`, `Boolean-based`, `Time-based`, etc.) are assigned *post-detection* via regex rules (`ml/baseline_regex.py`), not multi-class ML.
- **Dataset Bias Audit:** The benign class in `Modified_SQL_Dataset.csv` contains legitimate WordPress-style SQL queries (`10,923` with `SELECT`, `215` with `UNION SELECT`, `389` with `wp_`). Some bare SQL phrases without quote/comment/tautology markers may therefore receive lower risk scores. This is surfaced directly in `metrics.json` and the **Model Lab** UI.

---

## 🚀 Quick Start

### Prerequisites
- **Python 3.10+** (tested with Python 3.11)
- **Node.js 18+** and `npm`

### 1. Install Dependencies

```bash
pip install -r requirements.txt
npm install
```

### 2. (Optional) Configure Environment

```bash
cp .env.example .env
# Edit .env as needed (all variables are optional for local use)
```

### 3. (Optional) Retrain Models

Pre-trained `.joblib` artifacts and `metrics.json` are already included under `ml/artifacts/`. To retrain from scratch:

```bash
python3 ml/train_model.py
```

### 4. Start the Application

```bash
# Build React frontend (Vite) and launch FastAPI/Uvicorn on port 3000
npm run dev
```

| Endpoint | Default URL |
|---|---|
| Dashboard | `http://127.0.0.1:3000` |
| Interactive Swagger UI | `http://127.0.0.1:3000/docs` |
| ReDoc API Reference | `http://127.0.0.1:3000/redoc` |

### Useful Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Build frontend (`vite build`) and start FastAPI via `python3 -m backend.server` |
| `npm run build` | Run TypeScript typecheck (`tsc --noEmit`) + production Vite build |
| `npm run lint` | Run TypeScript typecheck (`tsc -p frontend/tsconfig.app.json --noEmit`) |
| `npm start` | Launch `python3 -m backend.server` using the already-built `frontend/dist/` |
| `python3 -m backend.server --host 0.0.0.0 --port 8080` | Override bind host and port directly via CLI flags |
| `python3 -m unittest discover -s tests -v` | Run all **29** Python unit & FastAPI integration tests |

---

## 🔐 Configuration & Security

Variables can be set in `.env` or passed through the process environment (`.env` never overrides already-set environment variables). CLI flags `--host` and `--port` take highest precedence.

| Variable | Default | Description |
|---|---|---|
| `HOST` | `127.0.0.1` | Bind address for Uvicorn. Set `HOST=0.0.0.0` in `.env` (or pass `--host 0.0.0.0`) to expose on a network or container. |
| `PORT` | `3000` | HTTP server port (overridable via `--port`). |
| `SQL_SNIFFER_SECRET_KEY` | Auto-generated `runtime/.secret.key` (`0600`) | Secret used to derive the Fernet key that encrypts saved SMTP passwords at rest in SQLite. |
| `ADMIN_TOKEN` | *(empty — auth disabled)* | Optional secret token verified in constant time via `hmac.compare_digest` (`Authorization: Bearer <token>` or `X-Admin-Token`). When set, protects write/scan endpoints (`scan`, `CSV batch`, `log analyze`), global settings, SMTP/alerts, monitor start/stop, exports, reset, and clear-all routes. |

> **Browser token handling:** When `ADMIN_TOKEN` is enabled, the UI displays a compact lock/unlock control in the top bar and holds the token strictly in JavaScript memory — never in `localStorage` or `sessionStorage`.

---

## 📁 Project Structure

```text
sql-sniffer/
├── backend/                     # Unified Python FastAPI backend
│   ├── server.py                #   Uvicorn runner (.env loader, CLI flags, SafeH11Protocol)
│   ├── auth.py                  #   Optional constant-time ADMIN_TOKEN dependency
│   ├── main.py                  #   REST API routes, pagination, streaming export & SPA serving
│   ├── schemas.py               #   Pydantic request validation schemas
│   ├── models.py                #   SQLAlchemy ORM (events, alert_settings, alert_logs, system_settings)
│   ├── database.py              #   SQLite WAL engine, SQL aggregations, pagination & exports
│   ├── crypto.py                #   Fernet authenticated encryption for SMTP passwords
│   ├── alerts.py                #   SMTP delivery, cooldown throttling, digest timer & audit logs
│   └── log_monitor.py           #   Apache/Nginx log parser & background file tailer
├── ml/                          # Authoritative scikit-learn ML pipeline
│   ├── normalize.py             #   URL/comment/hex/CHAR normalization & obfuscation flags
│   ├── preprocess.py            #   Dataset hygiene, deduplication & leakage check
│   ├── baseline_regex.py        #   Non-ML WAF regex baseline & post-detection rule tagging
│   ├── obfuscation_set.py       #   140-case obfuscation & 60-case curated OOD benchmarks
│   ├── metrics.py               #   Classification, ROC/PR & threshold sweep metrics
│   ├── train_model.py           #   Reproducible 5-model training & artifact generator
│   ├── detect.py                #   In-process inference, detect_batch(), compare & XAI
│   └── artifacts/               #   Trained .joblib models & metrics.json (+ offline plots/tables)
├── frontend/                    # React 19 + Vite + TypeScript + Tailwind dashboard
│   ├── vite.config.ts           #   Build & chunking config
│   └── src/
│       ├── App.tsx              #   4-tab shell, polling, global state & unlock modal
│       ├── types.ts             #   Shared API & UI TypeScript interfaces
│       ├── index.css            #   Tailwind base styles & custom borderless range sliders
│       ├── lib/                 #   api.ts (in-memory token), format.ts, usePolling.ts
│       └── components/          #   Dashboard, Scanner, BatchAndLog, ModelPerformance, AlertTab, ui
├── data/                        # Modified_SQL_Dataset.csv
├── tests/                       # 29 unit & FastAPI integration tests (test_ml.py, test_api.py)
├── docs/                        # Focused technical documentation
│   ├── API.md                   #   Complete REST API & auth reference (24 endpoints)
│   ├── ARCHITECTURE.md          #   System components, SQLite schema & design decisions
│   ├── MODEL.md                 #   ML pipeline, features, XAI & generated artifacts
│   └── DATASET.md               #   Dataset stats, bias audit & supplementary benchmarks
├── .env.example                 # Environment variable placeholders
├── requirements.txt             # Pinned Python dependencies
└── package.json                 # Frontend build & server launch scripts
```

---

## 📚 Documentation

| Guide | Contents |
|---|---|
| [`docs/API.md`](docs/API.md) | Complete REST API reference, pagination contracts, streaming exports & `ADMIN_TOKEN` auth matrix |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Component diagram, SQLite WAL table schemas & key architectural decisions |
| [`docs/MODEL.md`](docs/MODEL.md) | Normalization, feature extraction, 5 compared models, XAI methods & training artifacts |
| [`docs/DATASET.md`](docs/DATASET.md) | Dataset cleaning counts, leakage verification, WordPress bias audit & OOD/obfuscation sets |

---

## 🧪 Testing

Run the full automated Python test suite (ML preprocessing/normalization/inference + FastAPI API, encryption, pagination, auth, and clear-all flows):

```bash
python3 -m unittest discover -s tests -v
```

Current status: **`29/29` tests passing**, TypeScript lint clean, Vite production build green.
