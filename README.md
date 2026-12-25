# SQLInsight

SQLInsight is a local SQL injection detection prototype for a computer engineering capstone. It scores text with Logistic Regression or XGBoost and includes a fixed Regex baseline. The dashboard supports individual queries, CSV batch scans, Apache/Nginx log import and monitoring, and event review. It reports suspicious input; it does not block requests or prove that a database was compromised.

## Run the dashboard

Use Python 3.11 and Node.js. From the repository root, create and activate a virtual environment, then install the dependencies:

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
npm install
npm run dev
```

On macOS/Linux, activate with `source .venv/bin/activate`. If PowerShell blocks activation, build with `npm run build` and run the server directly with `.\.venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 3000`.

Open `http://127.0.0.1:3000`. Use `npm start` after a build to start without rebuilding. The server listens on loopback; the admin controls have no login and are intended for a local demo. Dashboard updates come from one Server-Sent Events (SSE) connection. The backend still checks the selected log file for new lines while the log monitor is running.

## Train a model bundle from CSV

Run training in the terminal from the repository root with the virtual environment active:

```powershell
python -m ml.train_model --csv data/Modified_SQL_Dataset.csv --out-dir runtime/trained-model
```

For a different dataset, pass its path to `--csv` and choose a **new** directory for `--out-dir`. The command refuses to overwrite an existing bundle. Without arguments it uses the paths in the example above.

Use a UTF-8 CSV with case-insensitive `Query,Label` headers. Labels can be `0` (benign) and `1` (attack), or names such as `benign` and `attack`. Quote queries that contain commas or line breaks. The script skips empty queries and invalid labels, deduplicates normalized text, and requires enough distinct templates and examples of both classes for all three splits. Treat local bundles as private data: the overlap audit stores normalized training inputs in the bundle.

Training makes one deterministic split by query template, targeting roughly 60% train, 20% validation, and 20% test. Actual sizes depend on the groups. TF-IDF and both ML models are fitted on training data, with synthetic benign examples included in that split only. The validation set selects thresholds; the held-out test reports performance at 0.50 and at the chosen threshold. Regex needs no fitting. One additional LR fit measures the effect of normalization. Metrics, split sizes and input provenance go into `metrics.json`.

To use the new bundle, stop the old server and start it with the bundle directory selected:

```powershell
$env:SQLINSIGHT_ARTIFACTS_DIR = (Resolve-Path runtime/trained-model).Path
npm start
```

On macOS/Linux, use `export SQLINSIGHT_ARTIFACTS_DIR="$PWD/runtime/trained-model"` before starting. Unset the variable to return to the bundled historical models. Historical bundles do not offer threshold recommendations unless they were selected on a separate validation split. The Model Lab can still evaluate an uploaded CSV against the active model; it does not train on the upload.

## Check the results

With `SQLINSIGHT_ARTIFACTS_DIR` set to the bundle you want to evaluate, run the optional external benchmark:

```powershell
python -m ml.benchmark_external
```

It writes `external_benchmarks.json` beside the active models for display in Model Lab. Compare results by dataset, including false positives, false negatives, and any reported overlap with the training set. The packaged historical benchmark is a reference for the older bundle only.

```powershell
python -m unittest discover -s tests -v
npm run build
```

The API tests use a temporary SQLite database. Normal dashboard history is stored locally under `runtime/`.
