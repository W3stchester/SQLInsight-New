# SQL-Sniffer — Reproducible Thesis Tables

Generated: `2026-12-21T15:20:47Z` | Engine: **scikit-learn `1.2.1`** (Python `3.11.2`).

## 1. Dataset Hygiene, Leakage Control & Bias Audit

- Source: `Modified_SQL_Dataset.csv` | Raw: **30,918** | Unique: **30,809** | Duplicates removed: **107** | Conflicts dropped: **2** | Train/Test overlap: **0**
- Benign keyword bias: `10,923` `SELECT`, `215` `UNION SELECT`, `389` `wp_`.
- Training-only benign HTTP hard negatives: **`1,200`** synthetic samples (`0` in test/validation folds; `0` overlap with external benchmark).
- Gradient Boosting note: `xgboost` is unavailable in the offline runtime environment, so scikit-learn's native `HistGradientBoostingClassifier` (XGBoost/LightGBM-family GBDT) is evaluated.

## 2. Model Comparison (Same Unseen Held-Out Test Set)

| Model | Accuracy | Precision | Recall | F1 | FPR | ROC-AUC | PR-AUC | FP | FN | Latency (ms) | Size (KB) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Logistic Regression | 99.63% | 99.73% | 99.25% | 99.49% | 0.15% | 99.83% | 99.82% | 6 | 17 | 2.9409 | 632.1 |
| Linear SVM | 99.64% | 99.73% | 99.29% | 99.51% | 0.15% | 99.84% | 99.83% | 6 | 16 | 4.0461 | 1170.7 |
| Complement Naive Bayes | 93.90% | 86.18% | 99.29% | 92.27% | 9.23% | 99.81% | 99.75% | 360 | 16 | 3.9496 | 1658.7 |
| Random Forest | 99.71% | 99.65% | 99.56% | 99.60% | 0.21% | 99.97% | 99.97% | 8 | 10 | 27.0878 | 1002.0 |
| HistGradientBoosting (GBDT) | 99.69% | 99.73% | 99.43% | 99.58% | 0.15% | 99.97% | 99.96% | 6 | 13 | 3.9240 | 237.5 |
| Regex Baseline | 85.86% | 90.93% | 68.29% | 78.00% | 3.95% | 82.17% | 73.73% | 154 | 717 | 0.0122 | 3.1 |

## 3. 5-Fold Stratified Cross-Validation (Mean ± Std)

| Model | Accuracy | Precision | Recall | F1 | ROC-AUC |
|---|---:|---:|---:|---:|---:|
| Logistic Regression | 99.71 ± 0.01% | 99.88 ± 0.04% | 99.33 ± 0.02% | 99.60 ± 0.01% | 99.86 ± 0.03% |
| Linear SVM | 99.68 ± 0.04% | 99.93 ± 0.03% | 99.20 ± 0.09% | 99.56 ± 0.05% | 99.86 ± 0.05% |
| Complement Naive Bayes | 93.96 ± 0.21% | 86.25 ± 0.43% | 99.38 ± 0.07% | 92.35 ± 0.25% | 99.84 ± 0.03% |
| Random Forest | 99.71 ± 0.05% | 99.81 ± 0.04% | 99.40 ± 0.13% | 99.60 ± 0.07% | 99.96 ± 0.02% |
| HistGradientBoosting (GBDT) | 99.66 ± 0.14% | 99.79 ± 0.18% | 99.28 ± 0.21% | 99.53 ± 0.19% | 99.95 ± 0.03% |

## 3b. Group-Based Evaluation (Template-Skeleton Disjoint)

| Model | GroupShuffleSplit F1 | GroupShuffleSplit Recall | GroupShuffleSplit FPR | 5-Fold GroupKFold F1 | 5-Fold GroupKFold ROC-AUC |
|---|---:|---:|---:|---:|---:|
| Logistic Regression | 99.51% | 99.21% | 0.11% | 99.57 ± 0.15% | 99.85 ± 0.11% |
| Linear SVM | 99.46% | 99.12% | 0.11% | 99.50 ± 0.18% | 99.84 ± 0.12% |
| Complement Naive Bayes | 94.13% | 99.36% | 6.69% | 91.97 ± 8.03% | 99.82 ± 0.11% |
| Random Forest | 99.58% | 99.31% | 0.08% | 99.35 ± 0.28% | 99.95 ± 0.03% |
| HistGradientBoosting (GBDT) | 99.34% | 99.26% | 0.34% | 99.31 ± 0.11% | 99.93 ± 0.04% |

## 4. Normalization Ablation Study (140 Cases)

| Variant | Held-Out Acc | Held-Out F1 | Held-Out Recall | Obfuscation Acc | Obfuscation Recall | Obfuscation FPR |
|---|---:|---:|---:|---:|---:|---:|
| Raw Input | 99.64% | 99.51% | 99.25% | 91.43% | 88.00% | 0.00% |
| Normalized Input | 99.63% | 99.49% | 99.25% | 97.86% | 97.00% | 0.00% |

## 5. Curated OOD Stress Benchmark (60 Cases)

| Model | Accuracy | Precision | Recall | F1 | FPR | FP | FN |
|---|---:|---:|---:|---:|---:|---:|---:|
| Logistic Regression | 98.33% | 100.00% | 96.67% | 98.31% | 0.00% | 0 | 1 |
| Linear SVM | 98.33% | 100.00% | 96.67% | 98.31% | 0.00% | 0 | 1 |
| Complement Naive Bayes | 95.00% | 100.00% | 90.00% | 94.74% | 0.00% | 0 | 3 |
| Random Forest | 96.67% | 100.00% | 93.33% | 96.55% | 0.00% | 0 | 2 |
| HistGradientBoosting (GBDT) | 93.33% | 100.00% | 86.67% | 92.86% | 0.00% | 0 | 4 |
| Regex Baseline | 100.00% | 100.00% | 100.00% | 100.00% | 0.00% | 0 | 0 |

## 6. Threshold Tuning (Logistic Regression)

| Threshold | Precision | Recall | F1 | FPR | FP | FN |
|---:|---:|---:|---:|---:|---:|---:|
| 0.20 | 99.25% | 99.51% | 99.38% | 0.44% | 17 | 11 |
| 0.30 | 99.60% | 99.34% | 99.47% | 0.23% | 9 | 15 |
| 0.40 ★ | 99.69% | 99.29% | 99.49% | 0.18% | 7 | 16 |
| 0.50 | 99.73% | 99.25% | 99.49% | 0.15% | 6 | 17 |
| 0.60 | 99.73% | 99.16% | 99.45% | 0.15% | 6 | 19 |
| 0.70 | 99.78% | 98.98% | 99.38% | 0.13% | 5 | 23 |
| 0.80 | 99.82% | 98.81% | 99.31% | 0.10% | 4 | 27 |
| 0.85 | 99.87% | 98.67% | 99.27% | 0.08% | 3 | 30 |
| 0.90 | 99.87% | 98.54% | 99.20% | 0.08% | 3 | 33 |
| 0.95 | 99.86% | 97.92% | 98.88% | 0.08% | 3 | 47 |

## 7. Exported Publication Figures (200 DPI PNG)

- `ml/artifacts/figures/ablation_study.png`
- `ml/artifacts/figures/confusion_matrix_lr.png`
- `ml/artifacts/figures/model_comparison.png`
- `ml/artifacts/figures/pr_curve.png`
- `ml/artifacts/figures/roc_curve.png`
- `ml/artifacts/figures/threshold_tuning.png`

> **Transparency Note:** `attack_type` is post-detection Regex rule tagging, NOT multi-class ML.
