# Model & Scientific Evaluation (`docs/MODEL.md`)

SQL-Sniffer uses **one authoritative Python `scikit-learn` (`1.2.1`) ML pipeline** in `ml/` with `joblib` persistence. There is no parallel JS/TS classifier and no hand-rolled pure-Python ML model code.

## Pipeline Overview

1. **Normalization (`ml/normalize.py`)**
   - Up to 2 passes of URL percent-decoding (`%2527` → `%27` → `'`).
   - Selective inline SQL comment collapse (up to 3 passes for chained comments): splits keywords (`UN/**/ION` → `UNION`) and adjacent digits (`47/*noise*/19` → `4719`) are joined directly, while distinct tokens keep a single space (`OR/**/1` → `OR 1`). Unclosed `/*` comments are intentionally not stripped to EOF so payloads following an unclosed marker remain visible, and emit the **`unclosed_comment`** flag.
   - High-noise obfuscated payloads are tagged with the **`high_noise`** flag so noisy punctuation runs do not silently masquerade as clean text.
   - Printable hex literal (`0x61646d696e` → `admin`) and `CHAR(...)` decoding.
   - Whitespace collapsing (tabs/newlines/extra spaces) and lowercasing. Single spaces between distinct SQL tokens are intentionally preserved for word-level TF-IDF tokenization.
2. **Dataset Hygiene, Leakage & Group-Based Evaluation (`ml/preprocess.py`, `ml/train_model.py`)**
   - Loaded with `pandas.read_csv`.
   - Deduplicated on normalized query text (`30,918` → `30,809`, `107` duplicates removed, `2` label conflicts dropped).
   - Stratified 80/20 split via `sklearn.model_selection.train_test_split` (`24,647` / `6,162`) with verified **`0` normalized-query overlap**.
   - **Template & Near-Duplicate Similarity Audit:** `template_skeleton()` collapses quoted strings to `<S>` and digit runs to `<N>` (`19.85%` test template overlap: `30.12%` malicious / `13.89%` benign), plus L2-normalized TF-IDF cosine similarity audit (`>=0.99`: `5.73%` / `353`, `>=0.95`: `13.16%` / `811`, `>=0.90`: `19.51%` / `1,202`, `>=0.80`: `26.42%` / `1,628`, mean max cosine `0.6121`).
   - **Group-Based Evaluation (`GroupShuffleSplit` & 5-fold `GroupKFold`):** grouped by `template_skeleton` (`25,358` unique groups, **`0` group overlap**; `25,202` / `5,607` shuffle split). GroupShuffleSplit F1: LR `99.51%`, SVM `99.46%`, RF `99.58%`, HGB `99.34%`, CNB `94.13%`, Regex `79.91%`. 5-fold GroupKFold F1: LR `99.57 ± 0.15%`, SVM `99.50 ± 0.18%`, RF `99.35 ± 0.28%`, HGB `99.31 ± 0.11%`, CNB `91.97 ± 8.03%`.
   - **Training-Only Benign HTTP Hard Negatives (`ml/hard_negatives.py`):** `1,200` deterministic domain-general benign HTTP parameters (URLs, prices, dates, code, markup, percent-encoding) appended **strictly to training splits/folds** (`0` in test/validation; `0` overlap with `external_webinject2026_sqli.csv`) to suppress inflated weights on isolated punctuation/digits (`w:1`, `w:=`, `w:#`).
3. **Feature Extraction**
   - Sparse text features (`97,399` columns): `sklearn.pipeline.FeatureUnion` combining:
     - SQL-aware word `TfidfVectorizer(token_pattern=SQL_TOKEN_PATTERN, ngram_range=(1, 2), min_df=2, sublinear_tf=True)` where `SQL_TOKEN_PATTERN = r"\b\w+\b|['\"();=<>/*#,+-]"`
     - Character n-gram `TfidfVectorizer(analyzer="char_wb", ngram_range=(3, 5), min_df=2, sublinear_tf=True)`
   - Compact structural vector (`24` numeric features) for `RandomForestClassifier` and `HistGradientBoostingClassifier` (entropy, quote/comment/operator counts, SQL keyword ratios, regex structure flags, **`has_unclosed_comment`**, and **`is_high_noise`**).
4. **Models Compared (6 methods)**
   - `LogisticRegression(C=5.0, max_iter=1000, class_weight="balanced", solver="lbfgs")` — **initial deployed default** (switchable globally from **Model Lab**)
   - `CalibratedClassifierCV(LinearSVC(C=1.0, class_weight="balanced", max_iter=2000), cv=3)`
   - `ComplementNB(alpha=0.5)`
   - `RandomForestClassifier(n_estimators=120, max_depth=16, min_samples_leaf=2, class_weight="balanced")`
   - `HistGradientBoostingClassifier(max_iter=200, learning_rate=0.06, max_depth=7, l2_regularization=1.0)` — native histogram-based GBDT (XGBoost/LightGBM family; used because `xgboost` is unavailable offline)
   - `RegexBaseline` (non-ML classic WAF rules)
5. **Explainability (XAI)**
   - Linear models (`LogisticRegression`, `LinearSVC`): top `k` features ranked by `coef_ * x`.
   - `RandomForestClassifier`: top structural features ranked by `feature_importances_ * |x|`.
   - `HistGradientBoostingClassifier`: fast local leave-one-out probability delta over active structural features.
   - `RegexBaseline`: exact matched rule names.
6. **Post-Detection Rule Tagging**
   - `attack_type` is assigned *after* the binary ML verdict via Regex rules (`ml/baseline_regex.py`). It is explicitly documented as **post-detection rule tagging**, not multi-class ML.
7. **Dataset Limitation & Bias Audit**
   - `Modified_SQL_Dataset.csv` contains `10,923` benign rows with `SELECT`, `215` with `UNION SELECT`, and `389` with `wp_` (WordPress SQL queries). This is transparently reported in `metrics.json` and the Model Lab UI.

## Artifacts Generated by `python3 ml/train_model.py`

- `ml/artifacts/models/vectorizer.joblib` (`1,948.5 KB`)
- `ml/artifacts/models/logistic_regression.joblib` (`632.1 KB`)
- `ml/artifacts/models/linear_svm.joblib` (`1,170.7 KB`)
- `ml/artifacts/models/complement_nb.joblib` (`1,658.7 KB`)
- `ml/artifacts/models/random_forest.joblib` (`1,002.0 KB`)
- `ml/artifacts/models/hist_gradient_boosting.joblib` (`237.5 KB`)
- `ml/artifacts/metrics.json`
- `ml/artifacts/external_benchmarks.json` *(6 frozen models evaluated across all 6 external datasets + 47,101-row aggregate via `python3 ml/benchmark_external.py` — see [`docs/EXTERNAL_BENCHMARKS.md`](EXTERNAL_BENCHMARKS.md))*
- `ml/artifacts/thesis_tables.md` *(offline training summary; not exposed in the web UI/API)*
- `ml/artifacts/figures/*.png` *(6 offline 200-DPI training plots regenerated cleanly from `metrics.json` via `python3 ml/render_figures.py` — interactive UI charts render directly from `metrics.json`)*
