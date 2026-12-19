# SQL-Sniffer — Reproducible Thesis Tables

Generated: `2026-12-18T21:28:00Z` | Engine: **scikit-learn `1.2.1`** (Python `3.11.2`).

## 1. Dataset Hygiene, Leakage Control & Bias Audit

- Source file: `Modified_SQL_Dataset.csv`
- Raw rows: **30,918**
- Unique normalized rows (after deduplication): **30,808**
- Duplicates removed: **108**
- Conflicting-label duplicates dropped: **2**
- Train/Test overlap (Data Leakage check): **0**
- Known benign keyword bias: `10,923` benign rows contain `SELECT`, `215` contain `UNION SELECT`, `389` contain `wp_` (WordPress queries).

## 2. Model Comparison (Same Unseen Held-Out Test Set)

| Model | Accuracy | Precision | Recall | F1 | FPR | ROC-AUC | PR-AUC | FP | FN | Latency (ms) | Disk Size (KB) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Logistic Regression | 99.68% | 99.73% | 99.38% | 99.56% | 0.15% | 99.89% | 99.90% | 6 | 14 | 2.8902 | 602.0 |
| Linear SVM | 99.74% | 99.73% | 99.56% | 99.65% | 0.15% | 99.87% | 99.89% | 6 | 10 | 4.1582 | 1128.5 |
| Complement Naive Bayes | 93.90% | 86.15% | 99.34% | 92.28% | 9.25% | 99.84% | 99.79% | 361 | 15 | 3.9965 | 1579.6 |
| Random Forest | 99.69% | 99.65% | 99.51% | 99.58% | 0.21% | 100.00% | 99.99% | 8 | 11 | 29.7489 | 894.9 |
| Regex Baseline | 85.64% | 90.86% | 67.67% | 77.57% | 3.95% | 81.86% | 73.34% | 154 | 731 | 0.0119 | 3.1 |

## 3. 5-Fold Stratified Cross-Validation (Mean ± Std)

| Model | Accuracy | Precision | Recall | F1 | ROC-AUC |
|---|---:|---:|---:|---:|---:|
| Logistic Regression | 99.71 ± 0.06% | 99.87 ± 0.10% | 99.34 ± 0.14% | 99.60 ± 0.08% | 99.90 ± 0.04% |
| Linear SVM | 99.70 ± 0.07% | 99.84 ± 0.09% | 99.36 ± 0.18% | 99.60 ± 0.10% | 99.88 ± 0.05% |
| Complement Naive Bayes | 94.01 ± 0.23% | 86.29 ± 0.44% | 99.50 ± 0.12% | 92.42 ± 0.28% | 99.87 ± 0.01% |
| Random Forest | 99.71 ± 0.04% | 99.78 ± 0.09% | 99.42 ± 0.07% | 99.60 ± 0.05% | 99.97 ± 0.02% |

## 4. Normalization Ablation Study (140 Obfuscation Cases)

| Variant | Held-Out Acc | Held-Out F1 | Held-Out Recall | Obfuscation Acc | Obfuscation Recall | Obfuscation FPR |
|---|---:|---:|---:|---:|---:|---:|
| Raw Input | 99.68% | 99.56% | 99.38% | 95.71% | 94.00% | 0.00% |
| Normalized Input | 99.68% | 99.56% | 99.38% | 97.86% | 97.00% | 0.00% |

## 5. Curated Out-of-Distribution (OOD) Stress Benchmark (60 cases)

> Note: Hand-curated independent stress set (not a second Kaggle corpus).

| Model | Accuracy | Precision | Recall | F1 | FPR | FP | FN |
|---|---:|---:|---:|---:|---:|---:|---:|
| Logistic Regression | 98.33% | 100.00% | 96.67% | 98.31% | 0.00% | 0 | 1 |
| Linear SVM | 98.33% | 100.00% | 96.67% | 98.31% | 0.00% | 0 | 1 |
| Complement Naive Bayes | 95.00% | 100.00% | 90.00% | 94.74% | 0.00% | 0 | 3 |
| Random Forest | 100.00% | 100.00% | 100.00% | 100.00% | 0.00% | 0 | 0 |
| Regex Baseline | 100.00% | 100.00% | 100.00% | 100.00% | 0.00% | 0 | 0 |

## 6. Threshold Tuning (Logistic Regression)

| Threshold | Precision | Recall | F1 | FPR | FP | FN |
|---:|---:|---:|---:|---:|---:|---:|
| 0.20 | 99.29% | 99.65% | 99.47% | 0.41% | 16 | 8 |
| 0.30 | 99.51% | 99.56% | 99.54% | 0.28% | 11 | 10 |
| 0.40 | 99.65% | 99.38% | 99.51% | 0.21% | 8 | 14 |
| 0.50 | 99.73% | 99.38% | 99.56% | 0.15% | 6 | 14 |
| 0.60 | 99.78% | 99.34% | 99.56% | 0.13% | 5 | 15 |
| 0.70 ★ | 99.87% | 99.34% | 99.60% | 0.08% | 3 | 15 |
| 0.80 | 99.91% | 99.16% | 99.53% | 0.05% | 2 | 19 |
| 0.85 | 99.91% | 98.89% | 99.40% | 0.05% | 2 | 25 |
| 0.90 | 99.91% | 98.50% | 99.20% | 0.05% | 2 | 34 |
| 0.95 | 99.95% | 97.83% | 98.88% | 0.03% | 1 | 49 |

## 7. Exported Publication Figures (200 DPI PNG)

- `ml/artifacts/figures/roc_curve.png`
- `ml/artifacts/figures/pr_curve.png`
- `ml/artifacts/figures/threshold_tuning.png`
- `ml/artifacts/figures/model_comparison.png`
- `ml/artifacts/figures/ablation_study.png`
- `ml/artifacts/figures/confusion_matrix_lr.png`

> **Transparency Note:** `attack_type` is assigned via **post-detection rule tagging** (Regex) after the binary ML model flags a query as suspicious; it is NOT a multi-class ML model.
