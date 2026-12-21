# SQL-Sniffer — Reproducible Thesis Tables

Generated: `2026-12-21T13:50:49Z` | Engine: **scikit-learn `1.2.1`** (Python `3.11.2`).

## 1. Dataset Hygiene, Leakage Control & Bias Audit

- Source: `Modified_SQL_Dataset.csv` | Raw: **30,918** | Unique: **30,809** | Duplicates removed: **107** | Conflicts dropped: **2** | Train/Test overlap: **0**
- Benign keyword bias: `10,923` `SELECT`, `215` `UNION SELECT`, `389` `wp_`.

## 2. Model Comparison (Same Unseen Held-Out Test Set)

| Model | Accuracy | Precision | Recall | F1 | FPR | ROC-AUC | PR-AUC | FP | FN | Latency (ms) | Size (KB) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Logistic Regression | 99.63% | 99.69% | 99.29% | 99.49% | 0.18% | 99.82% | 99.81% | 7 | 16 | 2.8789 | 595.1 |
| Linear SVM | 99.66% | 99.65% | 99.43% | 99.54% | 0.21% | 99.82% | 99.81% | 8 | 13 | 4.0342 | 1114.5 |
| Complement Naive Bayes | 93.91% | 86.19% | 99.34% | 92.30% | 9.23% | 99.82% | 99.77% | 360 | 15 | 3.7952 | 1562.0 |
| Random Forest | 99.69% | 99.65% | 99.51% | 99.58% | 0.21% | 99.97% | 99.97% | 8 | 11 | 25.2717 | 889.7 |
| Regex Baseline | 85.86% | 90.93% | 68.29% | 78.00% | 3.95% | 82.17% | 73.73% | 154 | 717 | 0.0108 | 3.1 |

## 3. 5-Fold Stratified Cross-Validation (Mean ± Std)

| Model | Accuracy | Precision | Recall | F1 | ROC-AUC |
|---|---:|---:|---:|---:|---:|
| Logistic Regression | 99.69 ± 0.03% | 99.83 ± 0.08% | 99.33 ± 0.05% | 99.58 ± 0.04% | 99.88 ± 0.04% |
| Linear SVM | 99.69 ± 0.03% | 99.81 ± 0.10% | 99.35 ± 0.06% | 99.57 ± 0.04% | 99.87 ± 0.05% |
| Complement Naive Bayes | 93.99 ± 0.21% | 86.28 ± 0.43% | 99.45 ± 0.08% | 92.39 ± 0.24% | 99.86 ± 0.03% |
| Random Forest | 99.72 ± 0.08% | 99.80 ± 0.13% | 99.44 ± 0.12% | 99.62 ± 0.10% | 99.97 ± 0.02% |

## 3b. Group-Based Evaluation (Template-Skeleton Disjoint)

| Model | GroupShuffleSplit F1 | GroupShuffleSplit Recall | GroupShuffleSplit FPR | 5-Fold GroupKFold F1 | 5-Fold GroupKFold ROC-AUC |
|---|---:|---:|---:|---:|---:|
| Logistic Regression | 99.51% | 99.26% | 0.14% | 99.55 ± 0.16% | 99.86 ± 0.11% |
| Linear SVM | 99.53% | 99.31% | 0.14% | 99.55 ± 0.15% | 99.87 ± 0.09% |
| Complement Naive Bayes | 94.13% | 99.41% | 6.72% | 91.01 ± 7.89% | 99.83 ± 0.11% |
| Random Forest | 99.61% | 99.41% | 0.11% | 99.50 ± 0.22% | 99.96 ± 0.03% |

## 4. Normalization Ablation Study (140 Cases)

| Variant | Held-Out Acc | Held-Out F1 | Held-Out Recall | Obfuscation Acc | Obfuscation Recall | Obfuscation FPR |
|---|---:|---:|---:|---:|---:|---:|
| Raw Input | 99.64% | 99.51% | 99.29% | 94.29% | 92.00% | 0.00% |
| Normalized Input | 99.63% | 99.49% | 99.29% | 97.86% | 97.00% | 0.00% |

## 5. Curated OOD Stress Benchmark (60 Cases)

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
| 0.20 | 98.99% | 99.51% | 99.25% | 0.59% | 23 | 11 |
| 0.30 | 99.43% | 99.43% | 99.43% | 0.33% | 13 | 13 |
| 0.40 | 99.60% | 99.29% | 99.45% | 0.23% | 9 | 16 |
| 0.50 ★ | 99.69% | 99.29% | 99.49% | 0.18% | 7 | 16 |
| 0.60 | 99.69% | 99.20% | 99.45% | 0.18% | 7 | 18 |
| 0.70 | 99.73% | 99.03% | 99.38% | 0.15% | 6 | 22 |
| 0.80 | 99.82% | 98.85% | 99.33% | 0.10% | 4 | 26 |
| 0.85 | 99.87% | 98.76% | 99.31% | 0.08% | 3 | 28 |
| 0.90 | 99.87% | 98.50% | 99.18% | 0.08% | 3 | 34 |
| 0.95 | 99.86% | 98.01% | 98.93% | 0.08% | 3 | 45 |

## 7. Exported Publication Figures (200 DPI PNG)

- `ml/artifacts/figures/ablation_study.png`
- `ml/artifacts/figures/confusion_matrix_lr.png`
- `ml/artifacts/figures/model_comparison.png`
- `ml/artifacts/figures/pr_curve.png`
- `ml/artifacts/figures/roc_curve.png`
- `ml/artifacts/figures/threshold_tuning.png`

> **Transparency Note:** `attack_type` is post-detection Regex rule tagging, NOT multi-class ML.
