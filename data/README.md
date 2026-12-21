# SQL-Sniffer Datasets (`data/`)

All newly added files use the unified schema `query,label,category,source` (`1` = SQL injection, `0` = benign) so they can be uploaded directly to **Batch Scan** or **External Dataset Testing** without extra mapping.

Every new dataset was normalized via `ml.normalize.normalize_query` and deduplicated:
1. Internally (no duplicate normalized queries or label conflicts inside a file),
2. Against the pre-existing `Modified_SQL_Dataset.csv` and `external_webinject2026_sqli.csv`, and
3. Against each other (**`0` cross-dataset overlap** across all 5 new files).

## Inventory

| File | Rows | SQLi (`1`) | Benign (`0`) | Size | Cross-overlap | Source & Notes |
|---|---:|---:|---:|---:|---:|---|
| `Modified_SQL_Dataset.csv` | 30,919 | 11,382 | 19,537 | 2.2 MB | 0 | Existing primary training corpus (`Query,Label`) |
| `external_webinject2026_sqli.csv` | 999 | 339 | 660 | 92 KB | 1 | Existing bundled external benchmark (`WebInject2026 + PayloadsAllTheThings`, CC-BY-4.0 / MIT) |
| `http_params_dataset_dedup.csv` | 22,554 | 10,464 | 12,090 | 2.0 MB | 0 | **New:** [`Morzeux/HttpParamsDataset`](https://github.com/Morzeux/HttpParamsDataset) (`payload_full.csv`, `sqli` + `norm` only; XSS/CMDi/path-traversal excluded) |
| `web_attacks_csic_sqli_dedup.csv` | 12,957 | 1,494 | 11,463 | 1.9 MB | 0 | **New:** [`shengqin/web-attacks`](https://huggingface.co/datasets/shengqin/web-attacks) (`all.csv`, CSIC 2010 `normal` + unique `SQLi`; XSS excluded) |
| `sqliv5_adversarial_dedup.csv` | 10,468 | 9,584 | 884 | 3.1 MB | 0 | **New:** [`nidnogg/sqliv5-dataset`](https://github.com/nidnogg/sqliv5-dataset) (`SQLiV5.json`, WAF-A-MoLE adversarial SQLi mutations + valid SQL delta vs `SQLiV3`) |
| `sqlmap_and_waf_bypasses_dedup.csv` | 736 | 736 | 0 | 89 KB | 0 | **New:** [`sqlmapproject/sqlmap`](https://github.com/sqlmapproject/sqlmap) XML payload suites + [`foospidy/payloads`](https://github.com/foospidy/payloads) `libinjection-bypasses.txt` + [`fuzzdb-project/fuzzdb`](https://github.com/fuzzdb-project/fuzzdb) |
| `owasp_burp_sqli_dedup.csv` | 386 | 386 | 0 | 43 KB | 0 | **New:** [`mahabharat/OWASP`](https://huggingface.co/datasets/mahabharat/OWASP) (`Sqlinjection.csv`, Burp Suite Intruder HTTP param values against `testphp.vulnweb.com`) |

**Total:** `79,019` rows (`78,910` unique normalized queries, `9.4 MB` total) — **`47,101` brand-new unique rows** (`22,664` SQLi / `24,437` benign).

## Rejected / Skipped Sources (Duplicate or Low Quality)
- `zrmarine/sql_injection` & `AmirAliGharesoufloo/SqlInjection` — exact copies of `Modified_SQL_Dataset.csv`.
- `firdhokk/autotrain-data-sql-injection` (`raw/SQL_I.csv`) — `82.9%` overlap with existing data, and non-overlapping benign rows contained literary essays rather than HTTP/SQL inputs.
- `Kaveny/sql-injection` — Chinese LLM chat/reasoning fine-tuning conversations, not SQLi payloads.
- `puyang2025/waf_data_v2` (`anomalous` split) — mixes CRLF/SSRF/XSS/SQLi without a dedicated SQLi column label.
- `Superviz25-SQL` (`1 GB`) & `Superviz26-SQL` (`2.2 GB`) on Zenodo — skipped due to multi-GB size and HTTP 403 network restriction.

## Usage Note
The current trained model (`ml/artifacts/*.joblib`) was **not** retrained automatically on these new datasets, so they remain clean and uncontaminated for independent evaluation via **External Dataset Testing** in the **Model Lab** tab (or selective future training).
