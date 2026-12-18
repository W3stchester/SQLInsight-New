"""Train and evaluate the SQL-Sniffer logistic-regression detector (pure Python 3.11).

Inspired by the SQL-Sniffer training pipeline:
  * Experiment 1 (within-distribution): stratified 80/20 split of data/Modified_SQL_Dataset.csv
  * Final deployed model: trained on 100% of data/Modified_SQL_Dataset.csv
  * Artifacts saved to ml/artifacts/:
      - model_weights.json  (bias + feature weights for ml/detect.py)
      - metrics.json        (evaluation metrics consumed by the dashboard)

Run:
    python3 ml/train_model.py
"""
from __future__ import annotations

import json
import math
import random
import sys
import time
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT_DIR))

from ml.preprocess import FeatureVectorizer, load_dataset  # noqa: E402

TRAIN_DATASET = ROOT_DIR / "data" / "Modified_SQL_Dataset.csv"
ARTIFACTS_DIR = ROOT_DIR / "ml" / "artifacts"
WEIGHTS_PATH = ARTIFACTS_DIR / "model_weights.json"
METRICS_PATH = ARTIFACTS_DIR / "metrics.json"

RANDOM_STATE = 42


def _sigmoid(z: float) -> float:
    if z > 30.0:
        z = 30.0
    elif z < -30.0:
        z = -30.0
    return 1.0 / (1.0 + math.exp(-z))


def train_logistic_regression(
    vectors: list[list[tuple[int, float]]],
    labels: list[int],
    num_features: int,
    epochs: int = 12,
    lr: float = 0.06,
    l2: float = 2e-5,
    seed: int = RANDOM_STATE,
) -> tuple[list[float], float]:
    """Class-balanced L2-regularized Logistic Regression via SGD."""
    n_samples = len(labels)
    pos_count = sum(1 for y in labels if y == 1)
    neg_count = n_samples - pos_count
    w_pos = n_samples / (2.0 * max(1, pos_count))
    w_neg = n_samples / (2.0 * max(1, neg_count))

    weights = [0.0] * num_features
    bias = 0.0
    order = list(range(n_samples))
    rng = random.Random(seed)

    for epoch in range(epochs):
        rng.shuffle(order)
        step_lr = lr / (1.0 + 0.2 * epoch)
        for idx in order:
            vec = vectors[idx]
            y = labels[idx]
            z = bias
            for f_id, val in vec:
                z += weights[f_id] * val
            p = _sigmoid(z)
            cw = w_pos if y == 1 else w_neg
            err = (p - y) * cw

            bias -= step_lr * err
            for f_id, val in vec:
                w = weights[f_id]
                weights[f_id] = w - step_lr * (err * val + l2 * w)

    return weights, bias


def _evaluate(
    vectors: list[list[tuple[int, float]]],
    labels: list[int],
    weights: list[float],
    bias: float,
) -> dict:
    tp = tn = fp = fn = 0
    for vec, y in zip(vectors, labels):
        z = bias
        for f_id, val in vec:
            z += weights[f_id] * val
        pred = 1 if z >= 0.0 else 0
        if pred == 1 and y == 1:
            tp += 1
        elif pred == 0 and y == 0:
            tn += 1
        elif pred == 1 and y == 0:
            fp += 1
        else:
            fn += 1

    total = len(labels)
    acc = (tp + tn) / total if total else 0.0
    prec = tp / (tp + fp) if (tp + fp) else 0.0
    rec = tp / (tp + fn) if (tp + fn) else 0.0
    f1 = (2 * prec * rec / (prec + rec)) if (prec + rec) else 0.0
    return {
        "accuracy": round(acc * 100, 2),
        "precision": round(prec * 100, 2),
        "recall": round(rec * 100, 2),
        "f1": round(f1 * 100, 2),
        "confusion_matrix": {"tn": tn, "fp": fp, "fn": fn, "tp": tp},
        "samples": total,
    }


def main() -> None:
    t0 = time.time()
    ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)
    print("Loading dataset...")
    rows = load_dataset(TRAIN_DATASET)
    queries = [q for q, _ in rows]
    labels = [y for _, y in rows]
    print(f"  rows: {len(rows):,}")

    print("Fitting SQL-aware word + char n-gram vectorizer...")
    vectorizer = FeatureVectorizer(min_df=2)
    X_all = vectorizer.fit_transform(queries)
    n_features = len(vectorizer.vocab)
    print(f"  feature matrix: {len(X_all):,} x {n_features:,}")

    # Stratified 80/20 split (Experiment 1)
    rng = random.Random(RANDOM_STATE)
    pos_idx = [i for i, y in enumerate(labels) if y == 1]
    neg_idx = [i for i, y in enumerate(labels) if y == 0]
    rng.shuffle(pos_idx)
    rng.shuffle(neg_idx)
    pos_cut = int(len(pos_idx) * 0.8)
    neg_cut = int(len(neg_idx) * 0.8)
    train_idx = pos_idx[:pos_cut] + neg_idx[:neg_cut]
    test_idx = pos_idx[pos_cut:] + neg_idx[neg_cut:]

    X_tr = [X_all[i] for i in train_idx]
    y_tr = [labels[i] for i in train_idx]
    X_te = [X_all[i] for i in test_idx]
    y_te = [labels[i] for i in test_idx]

    print("Experiment 1 -- 80/20 split evaluation...")
    w_split, b_split = train_logistic_regression(X_tr, y_tr, n_features)
    exp1 = _evaluate(X_te, y_te, w_split, b_split)
    exp1["train_size"] = len(X_tr)
    exp1["test_size"] = len(X_te)
    print(
        f"  Accuracy: {exp1['accuracy']:.2f}%  Precision: {exp1['precision']:.2f}%  "
        f"Recall: {exp1['recall']:.2f}%  F1: {exp1['f1']:.2f}%"
    )

    print("Training final deployed model on 100% of dataset...")
    w_full, b_full = train_logistic_regression(X_all, labels, n_features, epochs=14)

    # Prune near-zero weights to keep artifact compact and fast to load
    inv_vocab = [""] * n_features
    for feat, f_id in vectorizer.vocab.items():
        inv_vocab[f_id] = feat

    entries = [
        (inv_vocab[f_id], round(wt, 5))
        for f_id, wt in enumerate(w_full)
        if abs(wt) > 1e-4
    ]
    entries.sort(key=lambda item: abs(item[1]), reverse=True)
    kept = dict(entries[:28000])

    WEIGHTS_PATH.write_text(
        json.dumps({"bias": round(b_full, 6), "weights": kept}),
        encoding="utf-8",
    )

    # Update metrics.json while preserving experiment_2 benchmarks if present
    existing_metrics: dict = {}
    if METRICS_PATH.exists():
        try:
            existing_metrics = json.loads(METRICS_PATH.read_text(encoding="utf-8"))
        except Exception:
            existing_metrics = {}

    metrics = {
        **existing_metrics,
        "generated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "python_version": f"{sys.version_info.major}.{sys.version_info.minor}.{sys.version_info.micro}",
        "model": "LogisticRegression",
        "model_params": {
            "solver": "sgd_l2",
            "epochs": 14,
            "l2": 2e-5,
            "class_weight": "balanced",
        },
        "features": {
            "n_features": n_features,
            "active_weights": len(kept),
            "vectorizer": "Word(1-2 gram, SQL-aware) + CharWB(3-5 gram) -> min_df(2)",
        },
        "experiment_1": exp1,
        "headline": {
            "accuracy": exp1["accuracy"],
            "precision": exp1["precision"],
            "recall": exp1["recall"],
            "f1": exp1["f1"],
        },
    }
    METRICS_PATH.write_text(json.dumps(metrics, indent=2), encoding="utf-8")
    print(f"Saved weights -> {WEIGHTS_PATH} ({len(kept):,} features)")
    print(f"Saved metrics -> {METRICS_PATH}")
    print(f"Done in {time.time() - t0:.1f}s")


if __name__ == "__main__":
    main()
