# SQL-Sniffer — Reproducible Thesis Tables

Generated: `2026-12-18T20:31:12Z` | Engine: Python `3.11.2` (pure stdlib; see code comments).

## 1. Dataset Hygiene & Leakage Control

- Raw rows: **30,918**
- Unique normalized rows (after dedup): **30,809**
- Duplicates removed: **107**
- Conflicting-label duplicates dropped: **2**
- Train/Test overlap (Data Leakage check): **0**

## 2. Model Comparison (Same Unseen Held-Out Test Set)

| Model | Accuracy | Precision | Recall | F1 | FPR | ROC-AUC | PR-AUC | FP | FN | Latency (ms) | Size (KB) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Logistic Regression | 99.63% | 99.69% | 99.29% | 99.49% | 0.18% | 99.94% | 99.93% | 7 | 16 | 0.2668 | 1343.6 |
| Linear SVM | 99.66% | 99.56% | 99.51% | 99.54% | 0.26% | 99.95% | 99.94% | 10 | 11 | 0.3394 | 291.6 |
| Complement Naive Bayes | 90.07% | 100.00% | 72.93% | 84.35% | 0.00% | 99.80% | 99.74% | 0 | 612 | 0.2635 | 1642.5 |
| Random Forest | 99.29% | 99.42% | 98.63% | 99.02% | 0.33% | 99.89% | 99.86% | 13 | 31 | 0.1082 | 62.5 |
| Regex Baseline | 85.04% | 90.07% | 66.56% | 76.55% | 4.26% | 81.15% | 72.22% | 166 | 756 | 0.0134 | 1.2 |

## 3. 5-Fold Stratified Cross-Validation (Mean ± Std)

| Model | Accuracy | Precision | Recall | F1 | ROC-AUC |
|---|---:|---:|---:|---:|---:|
| Logistic Regression | 99.66 ± 0.07% | 99.87 ± 0.07% | 99.22 ± 0.18% | 99.54 ± 0.10% | 99.92 ± 0.05% |
| Linear SVM | 99.70 ± 0.09% | 99.85 ± 0.09% | 99.35 ± 0.27% | 99.60 ± 0.12% | 99.91 ± 0.05% |
| Complement Naive Bayes | 89.62 ± 0.51% | 100.00 ± 0.00% | 71.71 ± 1.39% | 83.52 ± 0.95% | 99.82 ± 0.03% |
| Random Forest | 99.28 ± 0.06% | 99.43 ± 0.16% | 98.59 ± 0.19% | 99.01 ± 0.08% | 99.87 ± 0.04% |

## 4. Normalization Ablation Study (Raw vs. Normalized)

| Variant | Held-Out Acc | Held-Out F1 | Held-Out Recall | Obfuscation Acc | Obfuscation Recall | Obfuscation FPR |
|---|---:|---:|---:|---:|---:|---:|
| Raw Input | 99.63% | 99.49% | 99.29% | 90.48% | 86.67% | 0.00% |
| Normalized Input | 99.63% | 99.49% | 99.29% | 92.86% | 90.00% | 0.00% |

## 5. Threshold Tuning (Logistic Regression)

| Threshold | Precision | Recall | F1 | FPR | FP | FN |
|---:|---:|---:|---:|---:|---:|---:|
| 0.20 | 99.51% | 99.38% | 99.45% | 0.28% | 11 | 14 |
| 0.30 | 99.56% | 99.34% | 99.45% | 0.26% | 10 | 15 |
| 0.40 | 99.69% | 99.34% | 99.51% | 0.18% | 7 | 15 |
| 0.50 | 99.69% | 99.29% | 99.49% | 0.18% | 7 | 16 |
| 0.60 | 99.73% | 99.29% | 99.51% | 0.15% | 6 | 16 |
| 0.70 | 99.73% | 99.29% | 99.51% | 0.15% | 6 | 16 |
| 0.80 | 99.78% | 99.29% | 99.53% | 0.13% | 5 | 16 |
| 0.85 | 99.87% | 99.20% | 99.53% | 0.08% | 3 | 18 |
| 0.90 | 99.87% | 99.12% | 99.49% | 0.08% | 3 | 20 |
| 0.95 | 99.91% | 98.98% | 99.44% | 0.05% | 2 | 23 |

> **Transparency Note:** `attack_type` is assigned via **post-detection rule tagging** (Regex) after the binary ML model flags a query as suspicious; it is NOT a multi-class ML model.
