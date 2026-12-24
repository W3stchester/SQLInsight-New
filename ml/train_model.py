"""Reproducible scikit-learn training, 5-fold CV, ablation study, and thesis exports.

Run:
    python3 ml/train_model.py
"""
from __future__ import annotations

import json
import sys
import time
from pathlib import Path

import joblib
try:
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt  # noqa: E402
    HAS_MATPLOTLIB = True
except ImportError:
    plt = None  # type: ignore[assignment]
    HAS_MATPLOTLIB = False
import numpy as np  # noqa: E402
import sklearn  # noqa: E402
from sklearn.ensemble import RandomForestClassifier  # noqa: E402
from sklearn.linear_model import LogisticRegression  # noqa: E402
from sklearn.metrics import precision_recall_curve, roc_curve  # noqa: E402
from sklearn.model_selection import GroupKFold, GroupShuffleSplit, StratifiedKFold, train_test_split  # noqa: E402
from sklearn.naive_bayes import ComplementNB  # noqa: E402
from xgboost import XGBClassifier  # noqa: E402

ROOT_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT_DIR))

from ml.baseline_regex import RegexBaseline  # noqa: E402
from ml.hard_negatives import HARD_NEGATIVE_COUNT, HARD_NEGATIVE_SEED, generate_benign_http_params  # noqa: E402
from ml.metrics import evaluate_predictions, threshold_sweep  # noqa: E402
from ml.obfuscation_set import EXTERNAL_OOD_BENCHMARK, OBFUSCATION_BENCHMARK  # noqa: E402
from ml.preprocess import (  # noqa: E402
    STRUCTURAL_FEATURE_NAMES, analyze_dataset_bias, build_tfidf_vectorizer,
    check_leakage, compute_similarity_audit, deduplicate_dataset,
    extract_structural_matrix, load_dataset, prepare_texts, template_skeleton,
)

TRAIN_DATASET = ROOT_DIR / "data" / "Modified_SQL_Dataset.csv"
ARTIFACTS_DIR = ROOT_DIR / "ml" / "artifacts"
MODELS_DIR = ARTIFACTS_DIR / "models"
FIGURES_DIR = ARTIFACTS_DIR / "figures"
METRICS_PATH = ARTIFACTS_DIR / "metrics.json"
TABLES_PATH = ARTIFACTS_DIR / "thesis_tables.md"

RANDOM_STATE = 42
OOD_KEYS = ("accuracy", "precision", "recall", "f1", "fpr", "confusion_matrix")
CV_KEYS = ("accuracy", "precision", "recall", "f1", "roc_auc")
HELD_KEYS = ("accuracy", "precision", "recall", "f1", "fpr", "roc_auc", "pr_auc")


def _build_models(seed: int, rf_trees: int = 120, xgb_trees: int = 160) -> list[tuple[str, str, str, str, str, object]]:
    """Single source of truth for all 4 ML models (3 sklearn + XGBoost): (id, name, label, color, input_kind, estimator)."""
    return [
        (
            "logistic_regression", "Logistic Regression", "sklearn LogisticRegression (L2)",
            "#0284c7", "tfidf",
            LogisticRegression(C=5.0, max_iter=1000, class_weight="balanced", solver="lbfgs", random_state=seed),
        ),
        (
            "complement_nb", "Complement Naive Bayes", "sklearn ComplementNB",
            "#d97706", "tfidf", ComplementNB(alpha=0.5),
        ),
        (
            "random_forest", "Random Forest", f"sklearn RandomForest ({rf_trees} Trees)",
            "#059669", "structural",
            RandomForestClassifier(
                n_estimators=rf_trees, max_depth=16, min_samples_leaf=2,
                class_weight="balanced", random_state=seed, n_jobs=-1,
            ),
        ),
        (
            "xgboost", "XGBoost", f"XGBoost ({xgb_trees} Trees, hist, sparse TF-IDF)",
            "#0891b2", "tfidf",
            XGBClassifier(
                n_estimators=xgb_trees, max_depth=6, learning_rate=0.12,
                subsample=0.8, colsample_bytree=0.35, reg_lambda=1.0,
                eval_metric="logloss", tree_method="hist",
                random_state=seed, n_jobs=-1,
            ),
        ),
    ]


def _measure_latency_ms(fn, queries: list[str], warmup: int = 10) -> float:
    for q in queries[:warmup]:
        fn(q)
    t0 = time.perf_counter()
    for q in queries:
        fn(q)
    return round((time.perf_counter() - t0) * 1000.0 / max(1, len(queries)), 4)


def _mean_std(vals: list[float]) -> dict[str, float]:
    arr = np.asarray(vals, dtype=float)
    return {"mean": round(float(arr.mean()), 2), "std": round(float(arr.std(ddof=1)) if len(arr) > 1 else 0.0, 2)}


def _file_kb(path: Path) -> float:
    return round(path.stat().st_size / 1024.0, 1)


def _eval_obfuscation(vectorizer, model, use_normalization: bool) -> dict:
    queries = [q for q, _, _ in OBFUSCATION_BENCHMARK]
    labels = np.asarray([y for _, y, _ in OBFUSCATION_BENCHMARK], dtype=int)
    cats = [c for _, _, c in OBFUSCATION_BENCHMARK]

    scores = model.predict_proba(vectorizer.transform(prepare_texts(queries, use_normalization)))[:, 1]
    ev = evaluate_predictions(labels, scores)
    preds = (scores >= 0.5).astype(int)
    by_cat = {}
    for cat in sorted(set(cats)):
        idx = [i for i, c in enumerate(cats) if c == cat]
        correct = int(np.sum(preds[idx] == labels[idx]))
        by_cat[cat] = {"total": len(idx), "correct": correct, "accuracy": round(100.0 * correct / len(idx), 1)}
    return {
        "accuracy": ev["accuracy"], "precision": ev["precision"], "recall": ev["recall"],
        "f1": ev["f1"], "fpr": ev["fpr"], "confusion_matrix": ev["confusion_matrix"],
        "samples": int(len(labels)), "by_category": by_cat,
    }


def _save_fig(fig, filename: str, saved: list[str]) -> None:
    fig.tight_layout()
    fig.savefig(FIGURES_DIR / filename)
    plt.close(fig)
    saved.append(f"ml/artifacts/figures/{filename}")


def _generate_figures(
    y_te: np.ndarray,
    plot_scores: dict[str, tuple[str, np.ndarray, str]],
    lr_eval: dict,
    sweep: list[dict],
    comparison: list[dict],
    ablation: dict,
    rec_thresh: float,
) -> list[str]:
    if not HAS_MATPLOTLIB or plt is None:
        return [
            f"ml/artifacts/figures/{p.name}"
            for p in sorted(FIGURES_DIR.glob("*.png"))
        ] if FIGURES_DIR.exists() else []
    FIGURES_DIR.mkdir(parents=True, exist_ok=True)
    plt.rcParams.update({
        "figure.facecolor": "white", "axes.facecolor": "white",
        "axes.grid": True, "grid.alpha": 0.25, "grid.linestyle": "--", "font.size": 10,
    })
    saved: list[str] = []

    # ROC Curve
    fig, ax = plt.subplots(figsize=(6.8, 4.8), dpi=200)
    for name, scores, color in plot_scores.values():
        fpr, tpr, _ = roc_curve(y_te, scores)
        ax.plot(fpr * 100, tpr * 100, label=name, color=color, linewidth=2.0)
    ax.plot([0, 100], [0, 100], "--", color="#94a3b8", linewidth=1.2, label="Random (AUC = 50%)")
    ax.set(xlabel="False Positive Rate (%)", ylabel="True Positive Rate / Recall (%)",
           title="ROC Curve — SQL-Sniffer (scikit-learn Models vs. Regex Baseline)",
           xlim=(0, 100), ylim=(0, 102))
    ax.legend(loc="lower right", frameon=True, fontsize=8.5)
    _save_fig(fig, "roc_curve.png", saved)

    # Precision-Recall Curve
    fig, ax = plt.subplots(figsize=(6.8, 4.8), dpi=200)
    for name, scores, color in plot_scores.values():
        prec, rec, _ = precision_recall_curve(y_te, scores)
        order = np.argsort(rec)
        ax.plot(rec[order] * 100, prec[order] * 100, label=name, color=color, linewidth=2.0)
    ax.set(xlabel="Recall (%)", ylabel="Precision (%)",
           title="Precision-Recall Curve — Unseen Held-Out Test Set",
           xlim=(0, 100), ylim=(0, 102))
    ax.legend(loc="lower left", frameon=True, fontsize=8.5)
    _save_fig(fig, "pr_curve.png", saved)

    # Threshold Tuning (dual axis)
    th = [r["threshold"] for r in sweep]
    fig, ax1 = plt.subplots(figsize=(6.8, 4.6), dpi=200)
    ax2 = ax1.twinx()
    l1 = ax1.plot(th, [r["recall"] for r in sweep], "-o", color="#0284c7", linewidth=2, markersize=4, label="Recall (%)")
    l2 = ax1.plot(th, [r["f1"] for r in sweep], "-s", color="#059669", linewidth=2, markersize=4, label="F1 Score (%)")
    l3 = ax2.plot(th, [r["fpr"] for r in sweep], "-^", color="#e11d48", linewidth=2, markersize=4, label="FPR (%)")
    ax1.axvline(rec_thresh, color="#059669", linestyle=":", linewidth=1.5)
    ax1.set(xlabel="Decision Threshold", ylabel="Recall / F1 (%)",
            title="Threshold Tuning — Logistic Regression (Recall & F1 vs. FPR)")
    ax2.set_ylabel("False Positive Rate (%)", color="#e11d48")
    lines = l1 + l2 + l3
    ax1.legend(lines, [l.get_label() for l in lines], loc="center left", fontsize=8.5)
    _save_fig(fig, "threshold_tuning.png", saved)

    # Model Comparison Bar Chart
    x = np.arange(len(comparison))
    fig, ax = plt.subplots(figsize=(7.6, 4.6), dpi=200)
    for offset, key, label, color in [
        (-0.25, "precision", "Precision", "#0284c7"),
        (0.0, "recall", "Recall", "#10b981"),
        (0.25, "f1", "F1 Score", "#6366f1"),
    ]:
        ax.bar(x + offset, [m[key] for m in comparison], 0.25, label=label, color=color)
    ax.set_xticks(x)
    ax.set_xticklabels([m["name"].replace("Complement ", "Comp. ") for m in comparison], rotation=12, ha="right", fontsize=9)
    ax.set(ylabel="Score (%)", ylim=(55, 103), title="Model Comparison — Held-Out Test Set (scikit-learn)")
    ax.legend(loc="lower left", fontsize=8.5)
    _save_fig(fig, "model_comparison.png", saved)

    # Ablation Study Bar Chart
    cats = sorted(ablation["normalized"]["obfuscation"]["by_category"])
    xc = np.arange(len(cats))
    fig, ax = plt.subplots(figsize=(7.6, 4.6), dpi=200)
    ax.bar(xc - 0.18, [ablation["raw"]["obfuscation"]["by_category"][c]["accuracy"] for c in cats], 0.36, label="Raw Input", color="#f59e0b")
    ax.bar(xc + 0.18, [ablation["normalized"]["obfuscation"]["by_category"][c]["accuracy"] for c in cats], 0.36, label="Normalized Input", color="#10b981")
    ax.set_xticks(xc)
    ax.set_xticklabels([c.replace("_", " ").title() for c in cats], rotation=15, ha="right", fontsize=9)
    ax.set(ylabel="Accuracy (%)", ylim=(0, 108), title=f"Normalization Ablation Study ({ablation['obfuscation_samples']} Obfuscation Cases)")
    ax.legend(loc="lower left", fontsize=8.5)
    _save_fig(fig, "ablation_study.png", saved)

    # Confusion Matrix Heatmap (LR)
    cm = lr_eval["confusion_matrix"]
    mat = np.array([[cm["tn"], cm["fp"]], [cm["fn"], cm["tp"]]])
    fig, ax = plt.subplots(figsize=(4.8, 4.2), dpi=200)
    im = ax.imshow(mat, cmap="Blues")
    ax.set(xticks=[0, 1], yticks=[0, 1], xticklabels=["Predicted Normal", "Predicted Attack"],
           yticklabels=["Actual Normal", "Actual Attack"], title="Confusion Matrix — Logistic Regression")
    for i in range(2):
        for j in range(2):
            v = mat[i, j]
            ax.text(j, i, f"{v:,}", ha="center", va="center", fontsize=12, fontweight="bold",
                    color="white" if v > mat.max() * 0.5 else "#0f172a")
    fig.colorbar(im, ax=ax, fraction=0.046, pad=0.04)
    _save_fig(fig, "confusion_matrix_lr.png", saved)
    return saved


def _write_thesis_tables(metrics: dict) -> None:
    ds, ba = metrics["dataset"], metrics["dataset"]["bias_audit"]
    lines = [
        "# SQL-Sniffer — Reproducible Thesis Tables", "",
        f"Generated: `{metrics['generated_at']}` | Engine: **scikit-learn `{metrics['sklearn_version']}`** (Python `{metrics['python_version']}`).", "",
        "## 1. Dataset Hygiene, Leakage Control & Bias Audit", "",
        f"- Source: `{ds['file']}` | Raw: **{ds['raw_rows']:,}** | Unique: **{ds['unique_rows']:,}** | "
        f"Duplicates removed: **{ds['duplicates_removed']:,}** | Conflicts dropped: **{ds['label_conflicts_dropped']:,}** | "
        f"Train/Test overlap: **{ds['leakage_overlap']}**",
        f"- Benign keyword bias: `{ba['benign_with_select']:,}` `SELECT`, `{ba['benign_with_union_select']:,}` `UNION SELECT`, `{ba['benign_with_wp_prefix']:,}` `wp_`.",
        f"- Training-only benign HTTP hard negatives: **`{metrics['hard_negative_augmentation']['count']:,}`** synthetic samples (`0` in test/validation folds; `0` overlap with external benchmark).",
        "- Model families (5 total): Linear (`Logistic Regression`), Probabilistic (`Complement Naive Bayes`), Bagging (`Random Forest`, 24 structural features), Boosting (`XGBoost`, sparse TF-IDF `tree_method=hist`), and Non-ML Rule Baseline (`Regex`).", "",
        "## 2. Model Comparison (Same Unseen Held-Out Test Set)", "",
        "| Model | Accuracy | Precision | Recall | F1 | FPR | ROC-AUC | PR-AUC | FP | FN | Latency (ms) | Size (KB) |",
        "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
        *[
            f"| {m['name']} | {m['accuracy']:.2f}% | {m['precision']:.2f}% | {m['recall']:.2f}% | {m['f1']:.2f}% | "
            f"{m['fpr']:.2f}% | {m['roc_auc']:.2f}% | {m['pr_auc']:.2f}% | {m['confusion_matrix']['fp']} | "
            f"{m['confusion_matrix']['fn']} | {m['latency_ms']:.4f} | {m['model_size_kb']:.1f} |"
            for m in metrics["comparison"]
        ], "",
        "## 3. 5-Fold Stratified Cross-Validation (Mean ± Std)", "",
        "| Model | Accuracy | Precision | Recall | F1 | ROC-AUC |",
        "|---|---:|---:|---:|---:|---:|",
        *[
            f"| {name} | " + " | ".join(f"{cv[k]['mean']:.2f} ± {cv[k]['std']:.2f}%" for k in CV_KEYS) + " |"
            for name, cv in metrics["cross_validation"].items()
        ], "",
        "## 3b. Group-Based Evaluation (Template-Skeleton Disjoint)", "",
        "| Model | GroupShuffleSplit F1 | GroupShuffleSplit Recall | GroupShuffleSplit FPR | 5-Fold GroupKFold F1 | 5-Fold GroupKFold ROC-AUC |",
        "|---|---:|---:|---:|---:|---:|",
        *[
            f"| {row['name']} | {row['f1']:.2f}% | {row['recall']:.2f}% | {row['fpr']:.2f}% | "
            f"{metrics['group_evaluation']['group_kfold'][row['name']]['f1']['mean']:.2f} ± {metrics['group_evaluation']['group_kfold'][row['name']]['f1']['std']:.2f}% | "
            f"{metrics['group_evaluation']['group_kfold'][row['name']]['roc_auc']['mean']:.2f} ± {metrics['group_evaluation']['group_kfold'][row['name']]['roc_auc']['std']:.2f}% |"
            for row in metrics["group_evaluation"]["shuffle_split"]
            if row["name"] in metrics["group_evaluation"]["group_kfold"]
        ], "",
        f"## 4. Normalization Ablation Study ({metrics['ablation']['obfuscation_samples']} Cases)", "",
        "| Variant | Held-Out Acc | Held-Out F1 | Held-Out Recall | Obfuscation Acc | Obfuscation Recall | Obfuscation FPR |",
        "|---|---:|---:|---:|---:|---:|---:|",
        *[
            f"| {label} | {metrics['ablation'][k]['held_out']['accuracy']:.2f}% | {metrics['ablation'][k]['held_out']['f1']:.2f}% | "
            f"{metrics['ablation'][k]['held_out']['recall']:.2f}% | {metrics['ablation'][k]['obfuscation']['accuracy']:.2f}% | "
            f"{metrics['ablation'][k]['obfuscation']['recall']:.2f}% | {metrics['ablation'][k]['obfuscation']['fpr']:.2f}% |"
            for k, label in [("raw", "Raw Input"), ("normalized", "Normalized Input")]
        ], "",
        f"## 5. Curated OOD Stress Benchmark ({metrics['ood_benchmark']['samples']} Cases)", "",
        "| Model | Accuracy | Precision | Recall | F1 | FPR | FP | FN |",
        "|---|---:|---:|---:|---:|---:|---:|---:|",
        *[
            f"| {r['name']} | {r['accuracy']:.2f}% | {r['precision']:.2f}% | {r['recall']:.2f}% | {r['f1']:.2f}% | "
            f"{r['fpr']:.2f}% | {r['confusion_matrix']['fp']} | {r['confusion_matrix']['fn']} |"
            for r in metrics["ood_benchmark"]["models"]
        ], "",
        "## 6. Threshold Tuning (Logistic Regression)", "",
        "| Threshold | Precision | Recall | F1 | FPR | FP | FN |",
        "|---:|---:|---:|---:|---:|---:|---:|",
        *[
            f"| {r['threshold']:.2f}{' ★' if r['threshold'] == metrics['recommended_threshold']['threshold'] else ''} | "
            f"{r['precision']:.2f}% | {r['recall']:.2f}% | {r['f1']:.2f}% | {r['fpr']:.2f}% | {r['fp']} | {r['fn']} |"
            for r in metrics["threshold_tuning"]
        ], "",
        "## 7. Exported Publication Figures (200 DPI PNG)", "",
        *[f"- `{p}`" for p in metrics["figures"]], "",
        "> **Transparency Note:** `attack_type` is post-detection Regex rule tagging, NOT multi-class ML.",
    ]
    TABLES_PATH.write_text("\n".join(lines) + "\n", encoding="utf-8")


def main() -> None:
    t0 = time.time()
    for d in (ARTIFACTS_DIR, MODELS_DIR, FIGURES_DIR):
        d.mkdir(parents=True, exist_ok=True)

    # 1. Load, audit bias, deduplicate & verify zero train/test leakage
    raw_rows = load_dataset(TRAIN_DATASET)
    bias_audit = analyze_dataset_bias(raw_rows)
    rows, dedup_stats = deduplicate_dataset(raw_rows)
    queries = [q for q, _ in rows]
    labels = np.asarray([y for _, y in rows], dtype=int)
    pos_count = int(labels.sum())

    tr_idx, te_idx = train_test_split(np.arange(len(queries)), test_size=0.2, stratify=labels, random_state=RANDOM_STATE)
    q_tr, y_tr = [queries[i] for i in tr_idx], labels[tr_idx]
    q_te, y_te = [queries[i] for i in te_idx], labels[te_idx]
    leakage = check_leakage(q_tr, q_te)
    assert leakage["overlap_count"] == 0, "Data leakage detected between train and test!"

    # Domain-general benign HTTP parameter hard negatives (training splits/folds ONLY)
    hard_negs = generate_benign_http_params(HARD_NEGATIVE_COUNT, HARD_NEGATIVE_SEED)
    hn_norm = prepare_texts(hard_negs, True)
    hn_S = extract_structural_matrix(hard_negs)
    hn_y = np.zeros(len(hard_negs), dtype=int)

    # Verify zero overlap with external benchmark when present
    ext_overlap_hn = 0
    ext_csv = ROOT_DIR / "data" / "external_webinject2026_sqli.csv"
    if ext_csv.exists():
        import pandas as pd
        ext_norm_set = set(prepare_texts(pd.read_csv(ext_csv)["query"].astype(str).tolist(), True))
        ext_overlap_hn = len(set(hn_norm) & ext_norm_set)
        assert ext_overlap_hn == 0, f"Hard-negative overlap with external test set: {ext_overlap_hn}"

    # 2. Fit TF-IDF FeatureUnion on train split (+ training-only hard negatives)
    vectorizer = build_tfidf_vectorizer(min_df=2)
    q_tr_norm = prepare_texts(q_tr, True)
    X_tr = vectorizer.fit_transform(q_tr_norm + hn_norm)
    X_te = vectorizer.transform(prepare_texts(q_te, True))
    S_tr = np.vstack([extract_structural_matrix(q_tr), hn_S])
    S_te = extract_structural_matrix(q_te)
    y_tr_aug = np.concatenate([y_tr, hn_y])

    ood_q = [q for q, _ in EXTERNAL_OOD_BENCHMARK]
    ood_y = np.asarray([y for _, y in EXTERNAL_OOD_BENCHMARK], dtype=int)
    ood_X = vectorizer.transform(prepare_texts(ood_q, True))
    ood_S = extract_structural_matrix(ood_q)
    latency_sample = q_te[:400]

    # 3. Train, save, and evaluate all 4 ML models + Regex Baseline
    comparison, ood_rows, plot_scores, trained = [], [], {}, {}
    for m_id, name, label, color, kind, est in _build_models(RANDOM_STATE):
        X_fit, X_eval, X_ood = (S_tr, S_te, ood_S) if kind == "structural" else (X_tr, X_te, ood_X)
        t_fit = time.perf_counter()
        est.fit(X_fit, y_tr_aug)
        train_s = round(time.perf_counter() - t_fit, 2)

        scores = est.predict_proba(X_eval)[:, 1]
        ev = evaluate_predictions(y_te, scores)
        path = MODELS_DIR / f"{m_id}.joblib"
        joblib.dump(est, path, compress=3)
        lat = _measure_latency_ms(
            (lambda q, m=est: float(m.predict_proba(extract_structural_matrix([q]))[0, 1]))
            if kind == "structural"
            else (lambda q, m=est: float(m.predict_proba(vectorizer.transform(prepare_texts([q], True)))[0, 1])),
            latency_sample,
        )
        sweep_m = threshold_sweep(y_te, scores)
        under_1_m = [r for r in sweep_m if r["fpr"] < 1.0] or sweep_m
        best_f1_m = max(under_1_m, key=lambda r: (r["f1"], r["recall"], -r["fpr"]))
        best_rec_m = max(under_1_m, key=lambda r: (r["recall"], r["f1"], -r["fpr"]))
        comparison.append({
            "id": m_id, "name": name, "type": label, "is_deployed": m_id == "logistic_regression",
            "train_seconds": train_s, "latency_ms": lat, "model_size_kb": _file_kb(path), **ev,
            "threshold_tuning": sweep_m,
            "recommended_threshold": best_f1_m,
            "high_recall_threshold": best_rec_m,
        })
        plot_scores[m_id] = (name, scores, color)
        ood_ev = evaluate_predictions(ood_y, est.predict_proba(X_ood)[:, 1])
        ood_rows.append({"id": m_id, "name": name, **{k: ood_ev[k] for k in OOD_KEYS}})
        trained[m_id] = (est, ev, scores, lat, _file_kb(path))

    # Non-ML Regex/WAF baseline
    regex = RegexBaseline()
    regex_scores = np.asarray(regex.predict_proba(q_te), dtype=float)
    regex_sweep = threshold_sweep(y_te, regex_scores)
    regex_pool = [r for r in regex_sweep if r["fpr"] < 1.0] or regex_sweep
    comparison.append({
        "id": "regex_baseline", "name": "Regex Baseline", "type": "Non-ML (WAF Rules)",
        "is_deployed": False, "train_seconds": 0.0,
        "latency_ms": _measure_latency_ms(regex.predict_one, latency_sample),
        "model_size_kb": _file_kb(ROOT_DIR / "ml" / "baseline_regex.py"),
        **evaluate_predictions(y_te, regex_scores),
        "threshold_tuning": regex_sweep,
        "recommended_threshold": max(regex_pool, key=lambda r: (r["f1"], r["recall"], -r["fpr"])),
        "high_recall_threshold": max(regex_pool, key=lambda r: (r["recall"], r["f1"], -r["fpr"])),
    })
    plot_scores["regex_baseline"] = ("Regex Baseline", regex_scores, "#e11d48")
    r_ood = evaluate_predictions(ood_y, np.asarray(regex.predict_proba(ood_q), dtype=float))
    ood_rows.append({"id": "regex_baseline", "name": "Regex Baseline", **{k: r_ood[k] for k in OOD_KEYS}})

    vec_path = MODELS_DIR / "vectorizer.joblib"
    joblib.dump(vectorizer, vec_path, compress=3)
    vec_size_kb = _file_kb(vec_path)

    lr_model, lr_eval, lr_scores, lr_lat, lr_size_kb = trained["logistic_regression"]
    sweep = threshold_sweep(y_te, lr_scores)
    under_1 = [r for r in sweep if r["fpr"] < 1.0] or [sweep[3]]
    best_f1 = max(under_1, key=lambda r: (r["f1"], r["recall"], -r["fpr"]))
    best_rec = max(under_1, key=lambda r: (r["recall"], r["f1"]))

    # 4. 5-Fold Stratified Cross-Validation (vectorizer refit + hard negatives inside train folds ONLY)
    skf = StratifiedKFold(n_splits=5, shuffle=True, random_state=RANDOM_STATE)
    norm_all, S_all = prepare_texts(queries, True), extract_structural_matrix(queries)
    cv_raw = {name: {k: [] for k in CV_KEYS} for _, name, *_ in _build_models(RANDOM_STATE)}

    for fold_i, (fi_tr, fi_va) in enumerate(skf.split(np.zeros(len(labels)), labels)):
        fvec = build_tfidf_vectorizer(min_df=2)
        fX_tr = fvec.fit_transform([norm_all[i] for i in fi_tr] + hn_norm)
        fX_va = fvec.transform([norm_all[i] for i in fi_va])
        fS_tr = np.vstack([S_all[fi_tr], hn_S])
        fy_tr = np.concatenate([labels[fi_tr], hn_y])
        for _id, name, _lbl, _col, kind, est in _build_models(RANDOM_STATE + fold_i, rf_trees=80, xgb_trees=100):
            X_f_tr, X_f_va = (fS_tr, S_all[fi_va]) if kind == "structural" else (fX_tr, fX_va)
            est.fit(X_f_tr, fy_tr)
            res = evaluate_predictions(labels[fi_va], est.predict_proba(X_f_va)[:, 1])
            for k in CV_KEYS:
                cv_raw[name][k].append(res[k])
        print(f"  fold {fold_i + 1}/5 done")

    cross_validation = {name: {k: _mean_std(v) for k, v in md.items()} for name, md in cv_raw.items()}

    # 4b. Similarity Audit + Group-based Evaluation (GroupShuffleSplit & 5-fold GroupKFold)
    print("  computing similarity audit...")
    similarity_audit = compute_similarity_audit(q_tr, y_tr, q_te, y_te)
    print("  running GroupShuffleSplit & 5-fold GroupKFold...")
    groups = np.asarray([template_skeleton(q) for q in queries], dtype=object)
    unique_groups = int(len(set(groups.tolist())))

    gss = GroupShuffleSplit(n_splits=1, test_size=0.2, random_state=RANDOM_STATE)
    g_tr_idx, g_te_idx = next(gss.split(np.zeros(len(labels)), labels, groups))
    g_q_te, g_y_te = [queries[i] for i in g_te_idx], labels[g_te_idx]
    assert set(groups[g_tr_idx].tolist()).isdisjoint(set(groups[g_te_idx].tolist())), "Group leakage!"

    g_vec = build_tfidf_vectorizer(min_df=2)
    g_X_tr = g_vec.fit_transform([norm_all[i] for i in g_tr_idx] + hn_norm)
    g_X_te = g_vec.transform([norm_all[i] for i in g_te_idx])
    g_S_tr, g_S_te = np.vstack([S_all[g_tr_idx], hn_S]), S_all[g_te_idx]
    g_y_tr_aug = np.concatenate([labels[g_tr_idx], hn_y])

    group_shuffle_rows = []
    for m_id, name, _lbl, _col, kind, est in _build_models(RANDOM_STATE):
        X_f_tr, X_f_va = (g_S_tr, g_S_te) if kind == "structural" else (g_X_tr, g_X_te)
        est.fit(X_f_tr, g_y_tr_aug)
        ev = evaluate_predictions(g_y_te, est.predict_proba(X_f_va)[:, 1])
        group_shuffle_rows.append({"id": m_id, "name": name, **{k: ev[k] for k in HELD_KEYS}, "confusion_matrix": ev["confusion_matrix"]})

    g_regex_ev = evaluate_predictions(g_y_te, np.asarray(regex.predict_proba(g_q_te), dtype=float))
    group_shuffle_rows.append({"id": "regex_baseline", "name": "Regex Baseline", **{k: g_regex_ev[k] for k in HELD_KEYS}, "confusion_matrix": g_regex_ev["confusion_matrix"]})

    gkf = GroupKFold(n_splits=5)
    gcv_raw = {name: {k: [] for k in CV_KEYS} for _, name, *_ in _build_models(RANDOM_STATE)}
    for fold_i, (fi_tr, fi_va) in enumerate(gkf.split(np.zeros(len(labels)), labels, groups)):
        fvec = build_tfidf_vectorizer(min_df=2)
        fX_tr = fvec.fit_transform([norm_all[i] for i in fi_tr] + hn_norm)
        fX_va = fvec.transform([norm_all[i] for i in fi_va])
        fS_tr = np.vstack([S_all[fi_tr], hn_S])
        fy_tr = np.concatenate([labels[fi_tr], hn_y])
        for _id, name, _lbl, _col, kind, est in _build_models(RANDOM_STATE + 100 + fold_i, rf_trees=80, xgb_trees=100):
            X_f_tr, X_f_va = (fS_tr, S_all[fi_va]) if kind == "structural" else (fX_tr, fX_va)
            est.fit(X_f_tr, fy_tr)
            res = evaluate_predictions(labels[fi_va], est.predict_proba(X_f_va)[:, 1])
            for k in CV_KEYS:
                gcv_raw[name][k].append(res[k])
        print(f"  group fold {fold_i + 1}/5 done")

    group_evaluation = {
        "grouping_method": "template_skeleton (quoted strings -> <S>, digits -> <N>)",
        "unique_groups": unique_groups,
        "group_shuffle_train_size": int(len(g_tr_idx)),
        "group_shuffle_test_size": int(len(g_te_idx)),
        "group_shuffle_overlap": 0,
        "shuffle_split": group_shuffle_rows,
        "group_kfold": {name: {k: _mean_std(v) for k, v in md.items()} for name, md in gcv_raw.items()},
    }

    # 5. Normalization Ablation Study (Raw vs. Normalized)
    raw_vec = build_tfidf_vectorizer(min_df=2)
    raw_lr = LogisticRegression(C=5.0, max_iter=1000, class_weight="balanced", solver="lbfgs", random_state=RANDOM_STATE)
    raw_lr.fit(raw_vec.fit_transform(prepare_texts(q_tr + hard_negs, False)), y_tr_aug)
    raw_held = evaluate_predictions(y_te, raw_lr.predict_proba(raw_vec.transform(prepare_texts(q_te, False)))[:, 1])
    ablation = {
        "raw": {"held_out": {k: raw_held[k] for k in HELD_KEYS}, "obfuscation": _eval_obfuscation(raw_vec, raw_lr, False)},
        "normalized": {"held_out": {k: lr_eval[k] for k in HELD_KEYS}, "obfuscation": _eval_obfuscation(vectorizer, lr_model, True)},
        "obfuscation_samples": len(OBFUSCATION_BENCHMARK),
    }

    # 6. Export figures, metrics.json & thesis_tables.md
    figures = _generate_figures(y_te, plot_scores, lr_eval, sweep, comparison, ablation, best_f1["threshold"])
    metrics = {
        "generated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "python_version": f"{sys.version_info.major}.{sys.version_info.minor}.{sys.version_info.micro}",
        "sklearn_version": sklearn.__version__,
        "engine_note": f"Standard scikit-learn {sklearn.__version__} + XGBoost ML engine (joblib artifacts): Logistic Regression, Complement NB, Random Forest (structural), XGBoost (sparse TF-IDF hist), and Regex Baseline.",
        "attack_type_note": "Post-detection rule tagging (Regex), NOT multi-class ML.",
        "hard_negative_augmentation": {
            "generator": "ml/hard_negatives.py (domain-general benign HTTP parameters)",
            "count": len(hard_negs),
            "seed": HARD_NEGATIVE_SEED,
            "applied_to": "training splits/folds ONLY (0 in held-out test/validation)",
            "external_overlap": ext_overlap_hn,
        },
        "model": "LogisticRegression",
        "model_params": {
            "solver": "lbfgs", "C": 5.0, "max_iter": 1000, "class_weight": "balanced",
            "default_threshold": 0.5,
            "recommended_threshold_fpr_lt_1pct": best_f1["threshold"],
            "high_recall_threshold_fpr_lt_1pct": best_rec["threshold"],
        },
        "features": {
            "n_features": int(X_tr.shape[1]),
            "structural_features": len(STRUCTURAL_FEATURE_NAMES),
            "vectorizer": "scikit-learn FeatureUnion(Word 1-2 TF-IDF + CharWB 3-5 TF-IDF, min_df=2)",
            "vectorizer_size_kb": vec_size_kb,
            "model_size_kb": lr_size_kb,
        },
        "dataset": {
            "file": "Modified_SQL_Dataset.csv", **dedup_stats,
            "positive_rows": pos_count, "negative_rows": int(len(labels) - pos_count),
            "train_size": len(q_tr), "train_size_with_hard_negatives": int(len(y_tr_aug)),
            "test_size": len(q_te),
            "leakage_overlap": leakage["overlap_count"], "bias_audit": bias_audit,
        },
        "headline": {**{k: lr_eval[k] for k in HELD_KEYS}, "latency_ms": lr_lat, "model_size_kb": lr_size_kb},
        "experiment_1": {**lr_eval, "train_size": len(q_tr), "test_size": len(q_te)},
        "comparison": comparison,
        "cross_validation": cross_validation,
        "similarity_audit": similarity_audit,
        "group_evaluation": group_evaluation,
        "threshold_tuning": sweep,
        "recommended_threshold": best_f1,
        "high_recall_threshold": best_rec,
        "ablation": ablation,
        "ood_benchmark": {
            "samples": len(EXTERNAL_OOD_BENCHMARK),
            "note": "Curated out-of-distribution stress benchmark (30 SQLi + 30 benign; not a second Kaggle corpus).",
            "models": ood_rows,
        },
        "figures": figures,
    }
    METRICS_PATH.write_text(json.dumps(metrics, indent=2), encoding="utf-8")
    _write_thesis_tables(metrics)
    print(f"Done in {time.time() - t0:.1f}s -> {METRICS_PATH}, {TABLES_PATH}, {len(figures)} figures")


if __name__ == "__main__":
    main()
