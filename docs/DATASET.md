# Dataset & Bias Audit (`docs/DATASET.md`)

- **Primary Corpus:** `data/Modified_SQL_Dataset.csv` (`30,918` valid non-empty rows; `19,537` benign / `11,382` malicious raw).
- **After Normalization & Deduplication (`ml/preprocess.py`):**
  - Unique rows: **`30,808`**
  - Exact normalized duplicates removed: **`108`**
  - Conflicting-label duplicates dropped: **`2`**
  - Train/Test split: Stratified 80/20 (`random_state=42`) with **`0` normalized-query overlap** (leakage check enforced via `assert`).

## Known Dataset Limitation (Bias Audit)

Inspecting the benign class (`Label = 0`) reveals WordPress-style legitimate SQL queries embedded inside the negative class:
- Benign rows containing `SELECT`: **`10,923`**
- Benign rows containing `UNION SELECT`: **`215`**
- Benign rows containing `wp_`: **`389`**

Because of this, some bare SQL phrases (without quote/comment/tautology markers) can receive lower risk scores from lexical n-gram models. This limitation is transparently surfaced in `metrics.json`, `thesis_tables.md`, and the Model Lab UI.

## Supplementary Benchmarks (`ml/obfuscation_set.py`)

1. **Obfuscation Benchmark (`140` cases):** `100` malicious evasion payloads (`20` each: URL encoding, inline comment splitting, mixed case, hex/CHAR encoding, whitespace bypass) + `40` tricky benign edge cases containing SQL keywords.
2. **Curated Out-of-Distribution (OOD) Stress Benchmark (`60` cases):** `30` fresh SQLi payloads + `30` realistic benign web/API inputs, explicitly disclosed as a hand-curated stress benchmark (not a second Kaggle corpus).
