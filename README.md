<div align="center">

# SQL-Sniffer

**Machine-Learning Intrusion Detection System for SQL Injection Attacks**

A full-stack security monitoring platform powered by a **100% Python backend** (`FastAPI` · `SQLAlchemy` · `Pydantic` · `pandas` · `scikit-learn` · `cryptography`) and an interactive **React dashboard** (`React 19` · `Vite` · `TypeScript` · `Tailwind CSS` · `Recharts`).

![Backend](https://img.shields.io/badge/Backend-FastAPI_%7C_SQLAlchemy-009688?style=flat-square)
![ML](https://img.shields.io/badge/ML-scikit--learn_1.2.1-F7931E?style=flat-square)
![Frontend](https://img.shields.io/badge/Frontend-React_19_%7C_TypeScript-3178C6?style=flat-square)
![Database](https://img.shields.io/badge/Storage-SQLite_(WAL)-003B57?style=flat-square)
![Tests](https://img.shields.io/badge/Tests-35_Passing-22C55E?style=flat-square)

**Language:** **English** · [فارسی](README.fa.md)

[Features](#-features--dashboard-tabs) · [Architecture](#-architecture) · [Model Benchmarks](#-model-benchmarks) · [Quick Start](#-quick-start) · [Configuration](#-configuration--security) · [Project Structure](#-project-structure) · [Documentation](#-documentation)

</div>

---

## Overview

**SQL-Sniffer** detects SQL injection (SQLi) attempts in real time across single query scans, large CSV batch uploads, and live Apache/Nginx access logs. Every classification runs in-process using pre-trained `scikit-learn` pipelines with URL/comment/hex/CHAR normalization, explainable feature contributions (XAI), post-detection attack-type tagging, persistent SQLite storage, and configurable SMTP email alerting with cooldown throttling and digest batching.

### Highlights

- **Single source of truth for detection:** Pick the active model and decision threshold once in **Model Lab**; every scan path (Query Scan, CSV Batch, Log Import, and Log Monitor) uses that exact configuration automatically.
- **Leakage-audited & external ML evaluation:** Deduplicated corpus (`30,809` unique queries, `0` train/test overlap) plus `1,200` training-only benign HTTP hard negatives (`0` external overlap), benchmarked across **6 methods** (`LR`, `Linear SVM`, `CNB`, `Random Forest`, `HistGradientBoosting GBDT`, `Regex`), 5-fold stratified CV, **GroupShuffleSplit & 5-fold GroupKFold**, cosine similarity audit, 140-case obfuscation ablation, 60-case OOD stress test, and independent **`WebInject2026 + PayloadsAllTheThings`** (`999` rows, `0.10%` overlap).
- **Encrypted secrets & optional admin lock:** SMTP passwords are encrypted at rest with Fernet (`enc::` prefix). Binding defaults to `127.0.0.1:3000`, and setting `ADMIN_TOKEN` enables constant-time Bearer token protection across write/scan, settings, SMTP, monitor control, export, reset, and clear-all endpoints.
- **Memory-bounded reads & unbounded exports:** Both Detection Events and Alert Delivery History use server-side `page` / `page_size` pagination (up to `100` rows per page) with direct page-number entry, while CSV/JSON exports stream directly from SQLite via keyset pagination with no row cap.
- **Safe destructive actions:** Clear separation between events-only **Reset**, email-history **Clear**, and global **Clear All** — each guarded by an explicit confirmation dialog detailing every affected item.

---

## ✨ Features & Dashboard Tabs

### 1. Dashboard
- Real-time KPI summary cards including clickable **Unreviewed Events** and live **TP / TN / FP / FN** review cards (plus precision/recall/F1/FPR summary when reviewed rows exist), 24-hour Threat Timeline chart, and Attack Type distribution chart.
- Topbar **timezone selector** (**`Tehran` (`Asia/Tehran`)** default or **`UTC`**) that formats all UI timestamps and CSV/JSON exports as real wall-clock date/time across charts, events, scanner results, and alert history.
- Shared filter bar (`search`, `verdict`, `attack_type`, `source`, `review`, `min_risk`, `hours`) that keeps KPIs, charts, table rows, and exports synchronized.
- **Recent Detection Events** table with server-side pagination (`25` / `50` / `100` per page, editable page-number box + First / Prev / Next / Last navigation), scrollable hidden-scrollbar detail modal with **Normal / Suspicious / Unreviewed** analyst ground-truth controls, streaming **CSV** / **JSON** export, and an events-only **Reset** button with confirmation.

### 2. Query Scan
- **Single Query Scanner:** Classifies one payload using the global model and threshold from **Model Lab**, shows obfuscation flags (`URL`, `comment`, `hex/CHAR`, `whitespace`, `unclosed_comment`, `high_noise`), scrollable normalized text, XAI feature contributions, and **live side-by-side 5-model comparison**. Manual scans are recorded in SQLite only — they do not write synthetic lines into `logs/access.log`.
- **CSV Batch Scan:** Supports files up to **200,000 rows / 100 MB** with 4 MB slice-streaming client validation, optional label column (`label`/`is_attack`/`ground_truth`/`class`/`target`/`y`) to compute and persist **TP / TN / FP / FN**, live progress bar and cancel button (reusing shared `lib/csv.ts` and `EvaluationProgress`), vectorized `detect_batch()` inference, and chunked bulk inserts into SQLite.
- **Access Log Monitor:** Threaded inline Apache/Nginx access log tailer (`0.5s` poll, no line limit, vectorized `detect_batch()` + chunked bulk inserts) plus pasted log-line analyzer with no line cap and SQLite duplicate-line deduplication.

### 3. Model Lab
- **Global Runtime Configuration:** Select the active ML/rule model and decision threshold (with one-click **`0.50`** and **Best-F1** presets) and persist them as the global default.
- Interactive comparison of all 5 methods on the same unseen held-out test split (`6,162` queries), plus **Group-Based Evaluation** (`GroupShuffleSplit` & 5-fold `GroupKFold`) and **Near-Duplicate & Template Leakage Audit**.
- **External Dataset Testing (no retraining, no row/size cap):** Run the bundled independent `WebInject2026 + PayloadsAllTheThings` (`999` rows, `0.10%` overlap) benchmark or upload a custom labeled CSV over unified streaming NDJSON (`POST /api/model/evaluate-external`), track live progress & `TP/TN/FP/FN`, inspect category breakdown & FP/FN error samples, and download a timezone-aware JSON report.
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
- **Raw rows:** `30,918` → **Unique rows:** `30,809` (`107` duplicates removed, `2` conflicting labels dropped)
- **Split:** Stratified 80/20 (`24,647` train + `1,200` training-only benign HTTP hard negatives / `6,162` untouched held-out test, **`0` overlap**)
- **Features:** `97,399` sparse TF-IDF columns (`FeatureUnion`: SQL-aware word `1–2` + `char_wb` `3–5`, `min_df=2`) + `24` compact structural features (including `has_unclosed_comment` and `is_high_noise`) for Random Forest & HistGradientBoosting (GBDT)

### Held-Out Test Set Comparison (`6,162` unseen queries)

| Model | Accuracy | Precision | Recall | F1 | FPR | ROC-AUC | PR-AUC |
|---|---:|---:|---:|---:|---:|---:|---:|
| **Logistic Regression** *(initial default)* | **99.63%** | **99.73%** | **99.25%** | **99.49%** | **0.15%** | **99.83%** | **99.82%** |
| Linear SVM (calibrated) | 99.64% | 99.73% | 99.29% | 99.51% | 0.15% | 99.84% | 99.83% |
| Random Forest | 99.71% | 99.65% | 99.56% | 99.60% | 0.21% | 99.97% | 99.97% |
| **HistGradientBoosting (GBDT)** | **99.69%** | **99.73%** | **99.43%** | **99.58%** | **0.15%** | **99.97%** | **99.96%** |
| Complement Naive Bayes | 93.90% | 86.18% | 99.29% | 92.27% | 9.23% | 99.81% | 99.75% |
| Regex Baseline *(non-ML)* | 85.86% | 90.93% | 68.29% | 78.00% | 3.95% | 82.17% | 73.73% |

> `xgboost` is unavailable in the offline runtime environment, so scikit-learn's native histogram-based GBDT (`HistGradientBoostingClassifier`, XGBoost/LightGBM family) is benchmarked (`3.92 ms/query`, `237.5 KB`).

- **Recommended threshold (Best F1):** `0.40` → F1 **`99.49%`**, Precision `99.69%`, Recall `99.29%`, FPR `0.18%` (`TP=2,245, TN=3,894, FP=7, FN=16`)
- **High-Recall threshold:** `0.20` → Recall **`99.51%`**, F1 `99.38%`, FPR `0.44%` (`FP=17, FN=11`)
- **Independent External Benchmark (`WebInject2026 + PayloadsAllTheThings`, `999` rows, `0.10%` overlap, `0` hard-negative overlap @ `0.50`):**
  - Linear SVM: **`95.80%`** Acc / **`93.77%`** F1 / **`2.88%`** FPR (`FP: 127 → 19`)
  - Logistic Regression: **`95.60%`** Acc / **`93.39%`** F1 / **`2.42%`** FPR (`FP: 97 → 16`)
  - Random Forest: `93.29%` Acc / `90.50%` F1 / `7.12%` FPR (`FP: 122 → 47`)
  - Complement NB: `93.19%` Acc / `89.34%` F1 / **`2.12%`** FPR (`FP: 44 → 14`)
  - HistGradientBoosting (GBDT): `91.29%` Acc / `87.90%` F1 / `9.70%` FPR (`FP=64`)
  - Regex Baseline: `92.49%` Acc / `90.01%` F1 / `11.21%` FPR (`FP=74`)
- **Expanded Multi-Dataset External Benchmark (`5` new deduplicated datasets, `47,101` unique rows, `0.00%` overlap @ `0.50` — [`docs/EXTERNAL_BENCHMARKS.md`](docs/EXTERNAL_BENCHMARKS.md)):**
  - Combined aggregate: LR **`96.06%`** F1 (`98.53%` Recall, `6.14%` FPR; `1,474 / 1,500` FPs from multi-param CSIC form strings), Linear SVM `91.71%`, CNB `89.64%`, RF `82.92%` (`0.07%` FPR), HGB `81.51%` (`0.12%` FPR), Regex `82.63%`.
  - Highlights: `HttpParamsDataset` (`22,554`) LR **`99.95%`** F1; `SQLiV5 Adversarial` (`10,468`) SVM **`99.61%`** / LR `99.53%` vs Regex `77.62%` (`63.50%` Recall); `Web Attacks + CSIC 2010` (`12,957`) CNB **`94.27%`** F1 (`0.24%` FPR); `sqlmap + libinjection + FuzzDB` (`736` attack-only) CNB **`99.73%`** / LR & SVM `99.59%` Recall; `OWASP Burp Intruder` (`386` attack-only) HGB **`91.97%`** Recall.
- **Normalization Ablation (`140` obfuscation + edge cases):** Recall improves from **`88.00%`** (raw) to **`97.00%`** (normalized) with **`0.00%` FPR** (`URL encoding`: `45.0%` → `95.0%`).
- **Curated OOD Stress Benchmark (`60` cases):** LR & SVM **`98.33%`**; RF `96.67%`; CNB `95.00%`; HGB `93.33%`; Regex `100.00%` (`0.00%` FPR).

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
| `python3 -m unittest discover -s tests -v` | Run all **35** Python unit & FastAPI integration tests |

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
│   ├── main.py                  #   Thin FastAPI entry mounting modular routers & SPA serving
│   ├── csv_utils.py             #   Shared CSV column detection, label parsing & TP/TN/FP/FN helpers
│   ├── routers/                 #   Modular API routers (system, detection, events, model_eval, alerts)
│   ├── schemas.py               #   Pydantic request validation schemas
│   ├── models.py                #   SQLAlchemy ORM (events, alert_settings, alert_logs, system_settings)
│   ├── database.py              #   SQLite WAL engine, SQL aggregations, pagination & exports
│   ├── crypto.py                #   Fernet authenticated encryption for SMTP passwords
│   ├── alerts.py                #   SMTP delivery, cooldown throttling, digest timer & audit logs
│   └── log_monitor.py           #   Apache/Nginx log parser & background file tailer
├── ml/                          # Authoritative scikit-learn ML pipeline (6 methods)
│   ├── normalize.py             #   URL/comment/hex/CHAR normalization, unclosed_comment & high_noise flags
│   ├── preprocess.py            #   Dataset hygiene, SQL_TOKEN_PATTERN, 24 structural features & leakage check
│   ├── hard_negatives.py        #   1,200 training-only benign HTTP parameter hard negatives (0 external overlap)
│   ├── baseline_regex.py        #   Non-ML WAF regex baseline & post-detection rule tagging
│   ├── obfuscation_set.py       #   140-case obfuscation & 60-case curated OOD benchmarks
│   ├── metrics.py               #   Classification, ROC/PR & threshold sweep metrics
│   ├── train_model.py           #   Reproducible 6-model training & artifact generator
│   ├── render_figures.py        #   Regenerates 6 offline 200-DPI PNG figures from metrics.json
│   ├── detect.py                #   In-process inference, detect_batch(), compare & XAI
│   └── artifacts/               #   Trained .joblib models, metrics.json & regenerated PNG plots/tables
├── frontend/                    # React 19 + Vite + TypeScript + Tailwind dashboard
│   ├── vite.config.ts           #   Build & chunking config
│   └── src/
│       ├── App.tsx              #   4-tab shell, polling, global state & unlock modal
│       ├── types.ts             #   Shared API & UI TypeScript interfaces
│       ├── index.css            #   Tailwind base styles & custom borderless range sliders
│       ├── lib/                 #   api.ts (in-memory token), csv.ts, format.ts, usePolling.ts
│       └── components/
│           ├── Dashboard.tsx    #   Overview KPIs, charts, filters, pagination & review modal
│           ├── Scanner.tsx      #   Single query scanner & live 6-model comparison
│           ├── BatchAndLog.tsx  #   CSV batch scan & Apache/Nginx log tailer/import
│           ├── EvaluationProgress.tsx # Shared live progress bar & TP/TN/FP/FN strip
│           ├── ModelPerformance.tsx   # Thin Model Lab container
│           ├── model/           #   ModelConfigCard, EvaluationCharts, LeakageAndGroupPanels, ExternalDatasetPanel
│           ├── AlertTab.tsx     #   Thin Alert container (exports clearAlertTabCache)
│           └── alerts/          #   NotificationsCard, SmtpCard, AlertHistoryCard, shared
├── data/                        # Primary, bundled & 5 new deduplicated datasets (79,019 rows; see data/README.md)
├── tests/                       # 35 unit & FastAPI integration tests (test_ml.py, test_api.py)
├── docs/                        # Focused technical documentation
│   ├── PRESENTATION.md          #   Unified Persian presentation & defense guide
│   ├── EXTERNAL_BENCHMARKS.md   #   6-model × 6-dataset external evaluation & error analysis
│   ├── API.md                   #   Complete REST API & auth reference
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
| [`docs/PRESENTATION.md`](docs/PRESENTATION.md) | Unified Persian defense & presentation guide (scope, metrics, external benchmark, Q&A, demo script) |
| [`docs/EXTERNAL_BENCHMARKS.md`](docs/EXTERNAL_BENCHMARKS.md) | Full 6-model benchmark across all 6 external datasets (`47,101` new deduplicated rows) & diagnostic error analysis |
| [`docs/API.md`](docs/API.md) | Complete REST API reference, pagination contracts, streaming exports & `ADMIN_TOKEN` auth matrix |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Component diagram, SQLite WAL table schemas & key architectural decisions |
| [`docs/MODEL.md`](docs/MODEL.md) | Normalization, feature extraction, 6 compared models, XAI methods & training artifacts |
| [`docs/DATASET.md`](docs/DATASET.md) | Dataset cleaning counts, leakage verification, WordPress bias audit & OOD/obfuscation sets |

---

## 🧪 Testing

Run the full automated Python test suite (ML preprocessing/normalization/inference + FastAPI API, encryption, pagination, auth, and clear-all flows):

```bash
python3 -m unittest discover -s tests -v
```

Current status: **`35/35` tests passing**, TypeScript lint clean, Vite production build green.
