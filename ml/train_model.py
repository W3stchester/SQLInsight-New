"""Reproducible training, comparison, CV, ablation & artifact export for SQL-Sniffer.

Single Python ML engine (pure Python 3.11 stdlib; no scikit-learn required here).
Produces:
  * ml/artifacts/model_weights.json  - Deployed Logistic Regression weights + bias
  * ml/artifacts/metrics.json        - Full scientific metrics consumed by the dashboard
  * ml/artifacts/thesis_tables.md    - Ready-to-paste Markdown tables for thesis defense

Run:
    python3 ml/train_model.py
"""
from __future__ import annotations

import json
import math
import pickle
import random
import statistics
import sys
import time
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT_DIR))

from ml.baseline_regex import RegexBaseline  # noqa: E402
from ml.metrics import (  # noqa: E402
    confusion_counts,
    evaluate_predictions,
    scores_from_cm,
    threshold_sweep,
)
from ml.models import (  # noqa: E402
    ComplementNaiveBayes,
    LinearSVMSGD,
    LogisticRegressionSGD,
    RandomForestLite,
)
from ml.obfuscation_set import OBFUSCATION_BENCHMARK  # noqa: E402
from ml.preprocess import (  # noqa: E402
    FeatureVectorizer,
    STRUCTURAL_FEATURE_NAMES,
    check_leakage,
    deduplicate_dataset,
    extract_features,
    extract_structural_features,
    load_dataset,
)

TRAIN_DATASET = ROOT_DIR / "data" / "Modified_SQL_Dataset.csv"
ARTIFACTS_DIR = ROOT_DIR / "ml" / "artifacts"
WEIGHTS_PATH = ARTIFACTS_DIR / "model_weights.json"
METRICS_PATH = ARTIFACTS_DIR / "metrics.json"
TABLES_PATH = ARTIFACTS_DIR / "thesis_tables.md"

RANDOM_STATE = 42


def _stratified_split(labels: list[int], train_ratio: float = 0.8, seed: int = RANDOM_STATE) -> tuple[list[int], list[int]]:
    rng = random.Random(seed)
    pos = [i for i, y in enumerate(labels) if y == 1]
    neg = [i for i, y in enumerate(labels) if y == 0]
    rng.shuffle(pos)
    rng.shuffle(neg)
    p_cut = int(len(pos) * train_ratio)
    n_cut = int(len(neg) * train_ratio)
    return pos[:p_cut] + neg[:n_cut], pos[p_cut:] + neg[n_cut:]


def _stratified_kfold(labels: list[int], k: int = 5, seed: int = RANDOM_STATE) -> list[list[int]]:
    rng = random.Random(seed)
    pos = [i for i, y in enumerate(labels) if y == 1]
    neg = [i for i, y in enumerate(labels) if y == 0]
    rng.shuffle(pos)
    rng.shuffle(neg)
    folds: list[list[int]] = [[] for _ in range(k)]
    for i, idx in enumerate(pos):
        folds[i % k].append(idx)
    for i, idx in enumerate(neg):
        folds[i % k].append(idx)
    return folds


def _measure_latency_ms(fn, sample_queries: list[str], warmup: int = 10) -> float:
    for q in sample_queries[:warmup]:
        fn(q)
    t0 = time.perf_counter()
    for q in sample_queries:
        fn(q)
    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    return round(elapsed_ms / max(1, len(sample_queries)), 4)


def _mean_std(vals: list[float]) -> dict[str, float]:
    if not vals:
        return {"mean": 0.0, "std": 0.0}
    return {
        "mean": round(statistics.mean(vals), 2),
        "std": round(statistics.stdev(vals) if len(vals) > 1 else 0.0, 2),
    }


def _evaluate_obfuscation(
    vectorizer: FeatureVectorizer,
    model: LogisticRegressionSGD,
    use_normalization: bool,
) -> dict:
    queries = [q for q, _, _ in OBFUSCATION_BENCHMARK]
    labels = [y for _, y, _ in OBFUSCATION_BENCHMARK]
    cats = [c for _, _, c in OBFUSCATION_BENCHMARK]

    vecs = [
        [(vectorizer.vocab[f], v) for f, v in extract_features(q, use_normalization=use_normalization).items() if f in vectorizer.vocab]
        for q in queries
    ]
    scores = model.predict_proba(vecs)
    preds = [1 if s >= 0.5 else 0 for s in scores]
    cm = confusion_counts(labels, preds)
    overall = scores_from_cm(cm)

    by_category: dict[str, dict[str, int | float]] = {}
    for cat in sorted(set(cats)):
        cat_idxs = [i for i, c in enumerate(cats) if c == cat]
        correct = sum(1 for i in cat_idxs if preds[i] == labels[i])
        by_category[cat] = {
            "total": len(cat_idxs),
            "correct": correct,
            "accuracy": round(100.0 * correct / len(cat_idxs), 1),
        }

    return {**overall, "confusion_matrix": cm, "samples": len(labels), "by_category": by_category}


def _write_thesis_tables(metrics: dict) -> None:
    lines: list[str] = [
        "# SQL-Sniffer — Reproducible Thesis Tables",
        "",
        f"Generated: `{metrics['generated_at']}` | Engine: Python `{metrics['python_version']}` (pure stdlib; see code comments).",
        "",
        "## 1. Dataset Hygiene & Leakage Control",
        "",
        f"- Raw rows: **{metrics['dataset']['raw_rows']:,}**",
        f"- Unique normalized rows (after dedup): **{metrics['dataset']['unique_rows']:,}**",
        f"- Duplicates removed: **{metrics['dataset']['duplicates_removed']:,}**",
        f"- Conflicting-label duplicates dropped: **{metrics['dataset']['label_conflicts_dropped']:,}**",
        f"- Train/Test overlap (Data Leakage check): **{metrics['dataset']['leakage_overlap']}**",
        "",
        "## 2. Model Comparison (Same Unseen Held-Out Test Set)",
        "",
        "| Model | Accuracy | Precision | Recall | F1 | FPR | ROC-AUC | PR-AUC | FP | FN | Latency (ms) | Size (KB) |",
        "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
    ]
    for m in metrics["comparison"]:
        cm = m["confusion_matrix"]
        lines.append(
            f"| {m['name']} | {m['accuracy']:.2f}% | {m['precision']:.2f}% | {m['recall']:.2f}% | "
            f"{m['f1']:.2f}% | {m['fpr']:.2f}% | {m['roc_auc']:.2f}% | {m['pr_auc']:.2f}% | "
            f"{cm['fp']} | {cm['fn']} | {m['latency_ms']:.4f} | {m['model_size_kb']:.1f} |"
        )

    lines.extend([
        "",
        "## 3. 5-Fold Stratified Cross-Validation (Mean ± Std)",
        "",
        "| Model | Accuracy | Precision | Recall | F1 | ROC-AUC |",
        "|---|---:|---:|---:|---:|---:|",
    ])
    for name, cv in metrics["cross_validation"].items():
        lines.append(
            f"| {name} | {cv['accuracy']['mean']:.2f} ± {cv['accuracy']['std']:.2f}% | "
            f"{cv['precision']['mean']:.2f} ± {cv['precision']['std']:.2f}% | "
            f"{cv['recall']['mean']:.2f} ± {cv['recall']['std']:.2f}% | "
            f"{cv['f1']['mean']:.2f} ± {cv['f1']['std']:.2f}% | "
            f"{cv['roc_auc']['mean']:.2f} ± {cv['roc_auc']['std']:.2f}% |"
        )

    lines.extend([
        "",
        "## 4. Normalization Ablation Study (Raw vs. Normalized)",
        "",
        "| Variant | Held-Out Acc | Held-Out F1 | Held-Out Recall | Obfuscation Acc | Obfuscation Recall | Obfuscation FPR |",
        "|---|---:|---:|---:|---:|---:|---:|",
    ])
    for key, label in [("raw", "Raw Input"), ("normalized", "Normalized Input")]:
        ab = metrics["ablation"][key]
        lines.append(
            f"| {label} | {ab['held_out']['accuracy']:.2f}% | {ab['held_out']['f1']:.2f}% | {ab['held_out']['recall']:.2f}% | "
            f"{ab['obfuscation']['accuracy']:.2f}% | {ab['obfuscation']['recall']:.2f}% | {ab['obfuscation']['fpr']:.2f}% |"
        )

    lines.extend([
        "",
        "## 5. Threshold Tuning (Logistic Regression)",
        "",
        "| Threshold | Precision | Recall | F1 | FPR | FP | FN |",
        "|---:|---:|---:|---:|---:|---:|---:|",
    ])
    for row in metrics["threshold_tuning"]:
        lines.append(
            f"| {row['threshold']:.2f} | {row['precision']:.2f}% | {row['recall']:.2f}% | "
            f"{row['f1']:.2f}% | {row['fpr']:.2f}% | {row['fp']} | {row['fn']} |"
        )

    lines.extend([
        "",
        "> **Transparency Note:** `attack_type` is assigned via **post-detection rule tagging** (Regex) after the binary ML model flags a query as suspicious; it is NOT a multi-class ML model.",
        "",
    ])
    TABLES_PATH.write_text("\n".join(lines), encoding="utf-8")


def main() -> None:
    t0 = time.time()
    ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)

    print("1/6 Loading & deduplicating dataset...")
    raw_rows = load_dataset(TRAIN_DATASET)
    rows, dedup_stats = deduplicate_dataset(raw_rows)
    queries = [q for q, _ in rows]
    labels = [y for _, y in rows]
    pos_count = sum(labels)
    print(
        f"  raw={dedup_stats['raw_rows']:,} -> unique={dedup_stats['unique_rows']:,} "
        f"(dups={dedup_stats['duplicates_removed']:,}, conflicts_dropped={dedup_stats['label_conflicts_dropped']:,})"
    )

    train_idx, test_idx = _stratified_split(labels, train_ratio=0.8, seed=RANDOM_STATE)
    q_tr = [queries[i] for i in train_idx]
    y_tr = [labels[i] for i in train_idx]
    q_te = [queries[i] for i in test_idx]
    y_te = [labels[i] for i in test_idx]

    leakage = check_leakage(q_tr, q_te)
    print(f"  leakage overlap check: {leakage['overlap_count']} overlapping queries")
    assert leakage["overlap_count"] == 0, "Data leakage detected between train and test!"

    print("2/6 Extracting normalized sparse n-grams & structural features...")
    vectorizer = FeatureVectorizer(min_df=2, use_normalization=True)
    X_tr = vectorizer.fit_transform(q_tr)
    X_te = vectorizer.transform(q_te)
    n_features = len(vectorizer.vocab)

    S_tr = [extract_structural_features(q) for q in q_tr]
    S_te = [extract_structural_features(q) for q in q_te]
    print(f"  sparse features={n_features:,} | structural features={len(STRUCTURAL_FEATURE_NAMES)}")

    latency_sample = q_te[:250]

    print("3/6 Training & comparing 5 methods on identical unseen test set...")
    comparison: list[dict] = []

    # --- 1. Logistic Regression (Primary Deployed Model) ---
    lr_model = LogisticRegressionSGD(epochs=12, lr=0.06, l2=2e-5, seed=RANDOM_STATE)
    t_fit = time.perf_counter()
    lr_model.fit(X_tr, y_tr, n_features)
    lr_train_s = round(time.perf_counter() - t_fit, 2)
    lr_scores = lr_model.predict_proba(X_te)
    lr_eval = evaluate_predictions(y_te, lr_scores, threshold=0.5)

    def _lr_infer_one(q: str) -> float:
        feats = extract_features(q, use_normalization=True)
        z = lr_model.bias
        v = vectorizer.vocab
        w = lr_model.weights
        for f, val in feats.items():
            idx = v.get(f)
            if idx is not None:
                z += w[idx] * val
        return 1.0 / (1.0 + math.exp(-max(-30.0, min(30.0, z))))

    lr_lat = _measure_latency_ms(_lr_infer_one, latency_sample)
    lr_size_kb = round(len(json.dumps({str(i): round(w, 5) for i, w in enumerate(lr_model.weights) if abs(w) > 1e-4})) / 1024.0, 1)
    comparison.append({
        "id": "logistic_regression",
        "name": "Logistic Regression",
        "type": "ML (Linear, Log-Loss)",
        "is_deployed": True,
        "train_seconds": lr_train_s,
        "latency_ms": lr_lat,
        "model_size_kb": lr_size_kb,
        **lr_eval,
    })

    # --- 2. Linear SVM (Hinge Loss) ---
    svm_model = LinearSVMSGD(epochs=12, lr=0.04, l2=1e-4, seed=RANDOM_STATE)
    t_fit = time.perf_counter()
    svm_model.fit(X_tr, y_tr, n_features)
    svm_train_s = round(time.perf_counter() - t_fit, 2)
    svm_scores = svm_model.predict_proba(X_te)
    svm_eval = evaluate_predictions(y_te, svm_scores, threshold=0.5)

    def _svm_infer_one(q: str) -> float:
        feats = extract_features(q, use_normalization=True)
        z = svm_model.bias
        v = vectorizer.vocab
        w = svm_model.weights
        for f, val in feats.items():
            idx = v.get(f)
            if idx is not None:
                z += w[idx] * val
        return z

    svm_lat = _measure_latency_ms(_svm_infer_one, latency_sample)
    svm_size_kb = round(len(json.dumps({str(i): round(w, 5) for i, w in enumerate(svm_model.weights) if abs(w) > 1e-4})) / 1024.0, 1)
    comparison.append({
        "id": "linear_svm",
        "name": "Linear SVM",
        "type": "ML (Linear, Hinge Loss)",
        "is_deployed": False,
        "train_seconds": svm_train_s,
        "latency_ms": svm_lat,
        "model_size_kb": svm_size_kb,
        **svm_eval,
    })

    # --- 3. Complement Naive Bayes ---
    nb_model = ComplementNaiveBayes(alpha=1.0)
    t_fit = time.perf_counter()
    nb_model.fit(X_tr, y_tr, n_features)
    nb_train_s = round(time.perf_counter() - t_fit, 2)
    nb_scores = nb_model.predict_proba(X_te)
    nb_eval = evaluate_predictions(y_te, nb_scores, threshold=0.5)

    def _nb_infer_one(q: str) -> float:
        feats = extract_features(q, use_normalization=True)
        z = nb_model.bias
        v = vectorizer.vocab
        w = nb_model.diff_weights
        for f, val in feats.items():
            idx = v.get(f)
            if idx is not None:
                z += w[idx] * val
        return z

    nb_lat = _measure_latency_ms(_nb_infer_one, latency_sample)
    nb_size_kb = round(len(json.dumps({str(i): round(w, 5) for i, w in enumerate(nb_model.diff_weights) if abs(w) > 1e-4})) / 1024.0, 1)
    comparison.append({
        "id": "complement_nb",
        "name": "Complement Naive Bayes",
        "type": "ML (Probabilistic)",
        "is_deployed": False,
        "train_seconds": nb_train_s,
        "latency_ms": nb_lat,
        "model_size_kb": nb_size_kb,
        **nb_eval,
    })

    # --- 4. Random Forest (22 structural features) ---
    rf_model = RandomForestLite(n_estimators=15, max_depth=8, min_samples=12, subsample_size=6000, seed=RANDOM_STATE)
    t_fit = time.perf_counter()
    rf_model.fit(S_tr, y_tr)
    rf_train_s = round(time.perf_counter() - t_fit, 2)
    rf_scores = rf_model.predict_proba(S_te)
    rf_eval = evaluate_predictions(y_te, rf_scores, threshold=0.5)

    def _rf_infer_one(q: str) -> float:
        return rf_model.predict_proba([extract_structural_features(q)])[0]

    rf_lat = _measure_latency_ms(_rf_infer_one, latency_sample)
    rf_size_kb = round(len(pickle.dumps(rf_model)) / 1024.0, 1)
    comparison.append({
        "id": "random_forest",
        "name": "Random Forest",
        "type": "ML (15 Trees, 22 Structural)",
        "is_deployed": False,
        "train_seconds": rf_train_s,
        "latency_ms": rf_lat,
        "model_size_kb": rf_size_kb,
        **rf_eval,
    })

    # --- 5. Regex / WAF Rule-Based Baseline (non-ML) ---
    regex_model = RegexBaseline()
    regex_scores = regex_model.predict_proba(q_te)
    regex_eval = evaluate_predictions(y_te, regex_scores, threshold=0.5)
    regex_lat = _measure_latency_ms(regex_model.predict_one, latency_sample)
    comparison.append({
        "id": "regex_baseline",
        "name": "Regex Baseline",
        "type": "Non-ML (WAF Rules)",
        "is_deployed": False,
        "train_seconds": 0.0,
        "latency_ms": regex_lat,
        "model_size_kb": 1.2,
        **regex_eval,
    })

    for m in comparison:
        print(
            f"  {m['name']:<24} Acc={m['accuracy']:.2f}% P={m['precision']:.2f}% "
            f"R={m['recall']:.2f}% F1={m['f1']:.2f}% FPR={m['fpr']:.2f}% AUC={m['roc_auc']:.2f}% "
            f"({m['latency_ms']:.3f}ms)"
        )

    # --- Threshold Tuning on Logistic Regression ---
    sweep = threshold_sweep(y_te, lr_scores)
    best_fpr_under_1 = max(
        (r for r in sweep if r["fpr"] < 1.0),
        key=lambda r: (r["recall"], r["f1"]),
        default=sweep[3],
    )

    # --- 4. 5-Fold Stratified Cross-Validation ---
    print("4/6 Running 5-Fold Stratified Cross-Validation...")
    # Pre-vectorize once using full-dedup vocab strictly for CV index speed? Better:
    # Fit vectorizer inside EACH fold to remain strictly leakage-free!
    folds = _stratified_kfold(labels, k=5, seed=RANDOM_STATE)
    cv_raw: dict[str, dict[str, list[float]]] = {
        name: {k: [] for k in ("accuracy", "precision", "recall", "f1", "roc_auc")}
        for name in ("Logistic Regression", "Linear SVM", "Complement Naive Bayes", "Random Forest")
    }
    S_all = [extract_structural_features(q) for q in queries]

    for fold_i in range(5):
        val_set = set(folds[fold_i])
        f_tr_idx = [i for i in range(len(rows)) if i not in val_set]
        f_va_idx = folds[fold_i]

        fq_tr = [queries[i] for i in f_tr_idx]
        fy_tr = [labels[i] for i in f_tr_idx]
        fq_va = [queries[i] for i in f_va_idx]
        fy_va = [labels[i] for i in f_va_idx]

        fvec = FeatureVectorizer(min_df=2, use_normalization=True)
        fX_tr = fvec.fit_transform(fq_tr)
        fX_va = fvec.transform(fq_va)
        fn = len(fvec.vocab)

        m_lr = LogisticRegressionSGD(epochs=8, lr=0.06, l2=2e-5, seed=RANDOM_STATE + fold_i)
        m_lr.fit(fX_tr, fy_tr, fn)
        r_lr = evaluate_predictions(fy_va, m_lr.predict_proba(fX_va))

        m_svm = LinearSVMSGD(epochs=8, lr=0.04, l2=1e-4, seed=RANDOM_STATE + fold_i)
        m_svm.fit(fX_tr, fy_tr, fn)
        r_svm = evaluate_predictions(fy_va, m_svm.predict_proba(fX_va))

        m_nb = ComplementNaiveBayes(alpha=1.0)
        m_nb.fit(fX_tr, fy_tr, fn)
        r_nb = evaluate_predictions(fy_va, m_nb.predict_proba(fX_va))

        fS_tr = [S_all[i] for i in f_tr_idx]
        fS_va = [S_all[i] for i in f_va_idx]
        m_rf = RandomForestLite(n_estimators=10, max_depth=7, min_samples=12, subsample_size=4000, seed=RANDOM_STATE + fold_i)
        m_rf.fit(fS_tr, fy_tr)
        r_rf = evaluate_predictions(fy_va, m_rf.predict_proba(fS_va))

        for name, res in [
            ("Logistic Regression", r_lr),
            ("Linear SVM", r_svm),
            ("Complement Naive Bayes", r_nb),
            ("Random Forest", r_rf),
        ]:
            for metric_k in ("accuracy", "precision", "recall", "f1", "roc_auc"):
                cv_raw[name][metric_k].append(res[metric_k])
        print(f"  fold {fold_i + 1}/5 done (LR F1={r_lr['f1']:.2f}%)")

    cross_validation = {
        name: {mk: _mean_std(vals) for mk, vals in md.items()}
        for name, md in cv_raw.items()
    }

    # --- 5. Ablation Study: Raw vs. Normalized ---
    print("5/6 Running Normalization & Obfuscation Ablation Study...")
    raw_vec = FeatureVectorizer(min_df=2, use_normalization=False)
    rX_tr = raw_vec.fit_transform(q_tr)
    rX_te = raw_vec.transform(q_te)
    raw_lr = LogisticRegressionSGD(epochs=12, lr=0.06, l2=2e-5, seed=RANDOM_STATE)
    raw_lr.fit(rX_tr, y_tr, len(raw_vec.vocab))
    raw_held = evaluate_predictions(y_te, raw_lr.predict_proba(rX_te))
    raw_obf = _evaluate_obfuscation(raw_vec, raw_lr, use_normalization=False)

    norm_obf = _evaluate_obfuscation(vectorizer, lr_model, use_normalization=True)

    ablation = {
        "raw": {
            "held_out": {k: raw_held[k] for k in ("accuracy", "precision", "recall", "f1", "fpr", "roc_auc", "pr_auc")},
            "obfuscation": raw_obf,
        },
        "normalized": {
            "held_out": {k: lr_eval[k] for k in ("accuracy", "precision", "recall", "f1", "fpr", "roc_auc", "pr_auc")},
            "obfuscation": norm_obf,
        },
        "obfuscation_samples": len(OBFUSCATION_BENCHMARK),
    }
    print(
        f"  Obfuscation Acc: Raw={raw_obf['accuracy']:.1f}% (Recall={raw_obf['recall']:.1f}%) "
        f"-> Normalized={norm_obf['accuracy']:.1f}% (Recall={norm_obf['recall']:.1f}%)"
    )

    # --- 6. Train final deployed Logistic Regression on 100% deduplicated dataset ---
    print("6/6 Training final deployed Logistic Regression & exporting artifacts...")
    full_vec = FeatureVectorizer(min_df=2, use_normalization=True)
    X_full = full_vec.fit_transform(queries)
    final_lr = LogisticRegressionSGD(epochs=14, lr=0.06, l2=2e-5, seed=RANDOM_STATE)
    final_lr.fit(X_full, labels, len(full_vec.vocab))

    inv_vocab = [""] * len(full_vec.vocab)
    for feat, f_id in full_vec.vocab.items():
        inv_vocab[f_id] = feat

    entries = [
        (inv_vocab[f_id], round(wt, 5))
        for f_id, wt in enumerate(final_lr.weights)
        if abs(wt) > 1e-4
    ]
    entries.sort(key=lambda item: abs(item[1]), reverse=True)
    kept = dict(entries[:28000])

    WEIGHTS_PATH.write_text(
        json.dumps({"bias": round(final_lr.bias, 6), "weights": kept}),
        encoding="utf-8",
    )
    deployed_size_kb = round(WEIGHTS_PATH.stat().st_size / 1024.0, 1)

    metrics = {
        "generated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "python_version": f"{sys.version_info.major}.{sys.version_info.minor}.{sys.version_info.micro}",
        "engine_note": "Pure Python 3.11 ML engine (scikit-learn unavailable in container runtime); single authoritative engine.",
        "attack_type_note": "Post-detection rule tagging (Regex), NOT multi-class ML.",
        "model": "LogisticRegression",
        "model_params": {
            "solver": "sgd_l2",
            "epochs": 14,
            "l2": 2e-5,
            "class_weight": "balanced",
            "default_threshold": 0.5,
            "recommended_threshold_fpr_lt_1pct": best_fpr_under_1["threshold"],
        },
        "features": {
            "n_features": len(full_vec.vocab),
            "active_weights": len(kept),
            "structural_features": len(STRUCTURAL_FEATURE_NAMES),
            "vectorizer": "Normalized SQL-aware Word(1-2 gram) + CharWB(3-5 gram) -> min_df(2)",
            "model_size_kb": deployed_size_kb,
        },
        "dataset": {
            "file": "Modified_SQL_Dataset.csv",
            **dedup_stats,
            "positive_rows": pos_count,
            "negative_rows": len(labels) - pos_count,
            "train_size": len(q_tr),
            "test_size": len(q_te),
            "leakage_overlap": leakage["overlap_count"],
        },
        "headline": {
            "accuracy": lr_eval["accuracy"],
            "precision": lr_eval["precision"],
            "recall": lr_eval["recall"],
            "f1": lr_eval["f1"],
            "fpr": lr_eval["fpr"],
            "roc_auc": lr_eval["roc_auc"],
            "pr_auc": lr_eval["pr_auc"],
            "latency_ms": lr_lat,
            "model_size_kb": deployed_size_kb,
        },
        "experiment_1": {
            **lr_eval,
            "train_size": len(q_tr),
            "test_size": len(q_te),
        },
        "comparison": comparison,
        "cross_validation": cross_validation,
        "threshold_tuning": sweep,
        "recommended_threshold": best_fpr_under_1,
        "ablation": ablation,
    }

    METRICS_PATH.write_text(json.dumps(metrics, indent=2), encoding="utf-8")
    _write_thesis_tables(metrics)

    print(f"Saved weights -> {WEIGHTS_PATH} ({deployed_size_kb} KB, {len(kept):,} features)")
    print(f"Saved metrics -> {METRICS_PATH}")
    print(f"Saved thesis tables -> {TABLES_PATH}")
    print(f"Completed in {time.time() - t0:.1f}s")


if __name__ == "__main__":
    main()
