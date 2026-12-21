# Dataset & Bias Audit (`docs/DATASET.md`)

- **Primary Corpus:** `data/Modified_SQL_Dataset.csv` (`30,918` valid non-empty rows; `19,537` benign / `11,382` malicious raw).
- **After Normalization & Deduplication (`ml/preprocess.py`):**
  - Unique rows: **`30,809`**
  - Exact normalized duplicates removed: **`107`**
  - Conflicting-label duplicates dropped: **`2`**
  - Train/Test split: Stratified 80/20 (`random_state=42`, `24,647` / `6,162`) with **`0` normalized-query overlap** (leakage check enforced via `assert`).
  - Near-duplicate & template overlap audit: `19.85%` template-skeleton overlap (`30.12%` malicious / `13.89%` benign); cosine `>=0.99`: `5.73%` (`353`), `>=0.95`: `13.16%` (`811`), `>=0.90`: `19.51%` (`1,202`), `>=0.80`: `26.42%` (`1,628`), `mean_max_cosine = 0.6121`.
  - Group-based split (`GroupShuffleSplit` & 5-fold `GroupKFold` by `template_skeleton`): `25,358` unique groups, **`0` group overlap** (`25,202` / `5,607` shuffle split).

## Known Dataset Limitation (Bias Audit)

Inspecting the benign class (`Label = 0`) reveals WordPress-style legitimate SQL queries embedded inside the negative class:
- Benign rows containing `SELECT`: **`10,923`**
- Benign rows containing `UNION SELECT`: **`215`**
- Benign rows containing `wp_`: **`389`**

Because of this, some bare SQL phrases (without quote/comment/tautology markers) can receive lower risk scores from lexical n-gram models. This limitation is transparently surfaced in `metrics.json` and the Model Lab UI.

## Supplementary & Independent External Benchmarks

1. **Independent External Dataset (`data/external_webinject2026_sqli.csv` — `999` rows):**
   - **Sources:** `339` SQLi payloads from `PayloadsAllTheThings` (via `anishc23/webinject2026/corpus/payloads.json`, MIT) + `330` routine benign and `330` hard-negative benign HTTP parameter values from `WebInject2026` (CC-BY-4.0, DOI `10.5281/zenodo.24415915`).
   - **Columns:** `query,label,category,source`.
   - **Train-set overlap:** only **`1 / 999` (`0.10%`)** exact normalized overlap with `Modified_SQL_Dataset.csv` (`1` SQLi, `0` benign).
   - Evaluated on demand in **Model Lab → External Dataset Testing** (via unified streaming NDJSON `POST /api/model/evaluate-external`, no row/byte cap) **without retraining** or inserting rows into `events`.
2. **Obfuscation Benchmark (`ml/obfuscation_set.py`, `140` cases):** `100` malicious evasion payloads (`20` each: URL encoding, inline comment splitting, mixed case, hex/CHAR encoding, whitespace bypass) + `40` tricky benign edge cases containing SQL keywords.
3. **Curated Out-of-Distribution (OOD) Stress Benchmark (`ml/obfuscation_set.py`, `60` cases):** `30` fresh SQLi payloads + `30` realistic benign web/API inputs, explicitly disclosed as a hand-curated stress benchmark (not a second external corpus).
4. **Training-Only Benign HTTP Hard Negatives (`ml/hard_negatives.py`, `1,200` samples):** deterministic, domain-general benign HTTP parameters (URLs, prices, dates, code, markup, percent-encoding) appended **strictly to training splits/folds** (`0` in test/validation; **`0` exact normalized overlap** with `external_webinject2026_sqli.csv`, verified by `assert` and unit tests) to cut false positives on real-world punctuation-heavy parameters (LR external FP: `97 → 16`, F1: `83.27% → 93.39%`).
5. **Expanded Multi-Dataset External Evaluation Suite (`47,101` brand-new unique rows, `0.00%` overlap — see [`data/README.md`](../data/README.md) & [`docs/EXTERNAL_BENCHMARKS.md`](EXTERNAL_BENCHMARKS.md)):**
   - `http_params_dataset_dedup.csv` (`22,554` rows: `10,464` SQLi / `12,090` benign — `Morzeux/HttpParamsDataset`)
   - `web_attacks_csic_sqli_dedup.csv` (`12,957` rows: `1,494` SQLi / `11,463` benign — `shengqin/web-attacks`, CSIC 2010 `normal` + unique `SQLi`)
   - `sqliv5_adversarial_dedup.csv` (`10,468` rows: `9,584` SQLi / `884` benign — `nidnogg/sqliv5-dataset`, WAF-A-MoLE adversarial delta)
   - `sqlmap_and_waf_bypasses_dedup.csv` (`736` SQLi, attack-only — `sqlmap` XML + `libinjection` bypasses + `FuzzDB`)
   - `owasp_burp_sqli_dedup.csv` (`386` SQLi, attack-only — `mahabharat/OWASP`, Burp Suite Intruder against `testphp.vulnweb.com`)
