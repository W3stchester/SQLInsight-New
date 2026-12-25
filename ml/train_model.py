"""Train an offline model bundle from a labeled CSV."""
from __future__ import annotations

import argparse
import hashlib
import json
import time
from datetime import datetime, timezone
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import sklearn
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import StratifiedGroupKFold
from xgboost import XGBClassifier

from ml.artifact_paths import DEFAULT_DATASET, ROOT_DIR
from ml.baseline_regex import RegexBaseline
from ml.hard_negatives import HARD_NEGATIVE_COUNT, HARD_NEGATIVE_SEED, generate_benign_http_params
from ml.metrics import evaluate_predictions, threshold_sweep
from ml.obfuscation_set import OBFUSCATION_BENCHMARK
from ml.preprocess import analyze_dataset_bias, build_tfidf_vectorizer, deduplicate_dataset, prepare_texts, template_skeleton

SEED = 42
DEFAULT_OUTPUT = ROOT_DIR / "runtime" / "trained-model"


def load_labeled_csv(path: Path) -> tuple[list[tuple[str, int]], int]:
    frame = pd.read_csv(path, encoding="utf-8-sig", dtype=str, keep_default_na=False)
    columns = {name.strip().lower(): name for name in frame.columns}
    query_col = next((columns[key] for key in ("query", "payload", "input", "sentence") if key in columns), None)
    label_col = next((columns[key] for key in ("label", "is_attack", "class", "target", "ground_truth", "y") if key in columns), None)
    if query_col is None or label_col is None:
        raise ValueError("CSV requires a Query column and a Label column (case-insensitive).")

    labels = {
        **dict.fromkeys(("0", "0.0", "normal", "benign", "safe", "legitimate", "false", "no"), 0),
        **dict.fromkeys(("1", "1.0", "attack", "malicious", "suspicious", "sqli", "true", "yes"), 1),
    }
    rows = []
    for query, token in zip(frame[query_col], frame[label_col]):
        label = labels.get(token.strip().lower())
        if query.strip() and label is not None:
            rows.append((query, label))
    return rows, len(frame) - len(rows)


def grouped_split(labels: np.ndarray, groups: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Create disjoint template groups for training, validation, and final testing."""
    if len(labels) >= 5 and len(set(groups)) >= 5 and np.bincount(labels, minlength=2).min() >= 5:
        outer = StratifiedGroupKFold(n_splits=5, shuffle=True, random_state=SEED)
        inner = StratifiedGroupKFold(n_splits=4, shuffle=True, random_state=SEED + 1)
        for development, test in outer.split(labels, labels, groups):
            if len(np.unique(labels[test])) < 2 or len(set(groups[development])) < 4:
                continue
            if np.bincount(labels[development], minlength=2).min() < 4:
                continue
            for train, validation in inner.split(labels[development], labels[development], groups[development]):
                train, validation = development[train], development[validation]
                if all(len(np.unique(labels[part])) == 2 for part in (train, validation)):
                    return train, validation, test
    raise ValueError("Not enough distinct templates and examples of both labels for a grouped train/validation/test split.")


def logistic_regression() -> LogisticRegression:
    return LogisticRegression(C=5.0, max_iter=1000, class_weight="balanced", random_state=SEED)


def _recommend(sweep: list[dict]) -> tuple[dict, dict]:
    candidates = [row for row in sweep if row["fpr"] < 1.0] or sweep
    return (
        max(candidates, key=lambda row: (row["f1"], row["recall"], -row["fpr"])),
        max(candidates, key=lambda row: (row["recall"], row["f1"], -row["fpr"])),
    )


def _obfuscation_metrics(vectorizer, estimator, *, normalized: bool) -> dict:
    queries = [query for query, _, _ in OBFUSCATION_BENCHMARK]
    labels = [label for _, label, _ in OBFUSCATION_BENCHMARK]
    scores = estimator.predict_proba(vectorizer.transform(prepare_texts(queries, normalized)))[:, 1]
    return evaluate_predictions(labels, scores)


def train_bundle(csv_path: Path, output: Path) -> dict:
    if output.exists():
        raise ValueError(f"Output already exists: {output}. Choose a fresh --out-dir.")

    input_rows, skipped = load_labeled_csv(csv_path)
    rows, dedup = deduplicate_dataset(input_rows)
    if not rows:
        raise ValueError("CSV has no valid labeled rows after cleaning.")
    queries, target = zip(*rows)
    labels = np.asarray(target)
    groups = np.asarray([template_skeleton(query) for query in queries], dtype=object)
    train, validation, test = grouped_split(labels, groups)
    train_queries = [queries[index] for index in train]
    validation_queries = [queries[index] for index in validation]
    test_queries = [queries[index] for index in test]
    print(f"Grouped split: {len(train):,} train / {len(validation):,} validation / {len(test):,} test", flush=True)

    held_out_groups = set(groups[validation]) | set(groups[test])
    corpus_inputs = set(prepare_texts(queries))
    hard_negatives = [
        query for query in generate_benign_http_params(HARD_NEGATIVE_COUNT, HARD_NEGATIVE_SEED)
        if template_skeleton(query) not in held_out_groups and prepare_texts([query])[0] not in corpus_inputs
    ]
    fit_queries = train_queries + hard_negatives
    fit_inputs = prepare_texts(fit_queries)
    fit_labels = np.concatenate([labels[train], np.zeros(len(hard_negatives), dtype=int)])
    vectorizer = build_tfidf_vectorizer()
    train_features = vectorizer.fit_transform(fit_inputs)
    validation_inputs, test_inputs = prepare_texts(validation_queries), prepare_texts(test_queries)
    validation_features = vectorizer.transform(validation_inputs)
    test_features = vectorizer.transform(test_inputs)

    estimators = [
        ("logistic_regression", "Logistic Regression", "Linear TF-IDF", logistic_regression()),
        ("xgboost", "XGBoost", "Boosted trees on TF-IDF", XGBClassifier(
            n_estimators=160, max_depth=6, learning_rate=0.12, subsample=0.8,
            colsample_bytree=0.35, reg_lambda=1.0, eval_metric="logloss",
            tree_method="hist", random_state=SEED, n_jobs=4,
        )),
        ("regex_baseline", "Regex Baseline", "Fixed rules", RegexBaseline()),
    ]

    comparison = []
    trained = {}
    for model_id, name, description, estimator in estimators:
        start = time.perf_counter()
        if model_id == "regex_baseline":
            fit_time = 0.0
            validation_scores = estimator.predict_proba(validation_inputs)
            predict_test = lambda: estimator.predict_proba(test_inputs)
        else:
            estimator.fit(train_features, fit_labels)
            fit_time = time.perf_counter() - start
            trained[model_id] = estimator
            validation_scores = estimator.predict_proba(validation_features)[:, 1]
            predict_test = lambda: estimator.predict_proba(test_features)[:, 1]

        sweep = threshold_sweep(labels[validation], validation_scores)
        recommended, high_recall = _recommend(sweep)
        start = time.perf_counter()
        test_scores = predict_test()
        prediction_ms = (time.perf_counter() - start) * 1000 / len(test)
        comparison.append({
            "id": model_id, "name": name, "type": description,
            "is_deployed": model_id == "logistic_regression",
            "train_seconds": round(fit_time, 2), "latency_ms": round(prediction_ms, 4),
            "model_size_kb": 0,
            **evaluate_predictions(labels[test], test_scores),
            "threshold_tuning": sweep, "recommended_threshold": recommended,
            "high_recall_threshold": high_recall,
            "test_at_recommended_threshold": evaluate_predictions(labels[test], test_scores, recommended["threshold"]),
        })
        print(f"{name}: test F1 {comparison[-1]['f1']:.2f}% at 0.50", flush=True)

    raw_vectorizer = build_tfidf_vectorizer()
    raw_estimator = logistic_regression()
    raw_estimator.fit(raw_vectorizer.fit_transform(prepare_texts(fit_queries, False)), fit_labels)
    raw_scores = raw_estimator.predict_proba(raw_vectorizer.transform(prepare_texts(test_queries, False)))[:, 1]
    logistic = comparison[0]
    ablation = {
        "raw": {
            "held_out": evaluate_predictions(labels[test], raw_scores),
            "obfuscation": _obfuscation_metrics(raw_vectorizer, raw_estimator, normalized=False),
        },
        "normalized": {
            "held_out": {key: logistic[key] for key in ("accuracy", "f1", "recall", "fpr")},
            "obfuscation": _obfuscation_metrics(vectorizer, trained["logistic_regression"], normalized=True),
        },
        "obfuscation_samples": len(OBFUSCATION_BENCHMARK),
    }

    with csv_path.open("rb") as source:
        digest = hashlib.sha256()
        for block in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(block)

    model_dir = output / "models"
    output.mkdir(parents=True, exist_ok=False)
    model_dir.mkdir()
    joblib.dump(vectorizer, model_dir / "vectorizer.joblib", compress=3)
    for row in comparison:
        model_id = row["id"]
        if model_id in trained:
            path = model_dir / f"{model_id}.joblib"
            joblib.dump(trained[model_id], path, compress=3)
            row["model_size_kb"] = round(path.stat().st_size / 1024, 1)
    joblib.dump(set(fit_inputs), output / "train_norm.joblib", compress=3)

    metrics = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "sklearn_version": sklearn.__version__,
        "model": "Logistic Regression",
        "engine_note": "Logistic Regression and XGBoost on TF-IDF, plus a fixed Regex baseline.",
        "features": {"n_features": int(train_features.shape[1])},
        "model_params": {"default_threshold": 0.5},
        "threshold_selection_split": "validation",
        "split_seed": SEED,
        "dataset": {
            "file": csv_path.name, "sha256": digest.hexdigest(), **dedup,
            "raw_rows": len(input_rows) + skipped, "skipped_rows": skipped,
            "positive_rows": int(labels.sum()), "negative_rows": int((labels == 0).sum()),
            "train_size": len(train), "validation_size": len(validation), "test_size": len(test),
            "split_method": "StratifiedGroupKFold by normalized query template",
            "leakage_overlap": len(set(fit_inputs) & set(test_inputs)),
            "template_overlap": len((set(groups[train]) | {template_skeleton(query) for query in hard_negatives}) & set(groups[test])),
            "bias_audit": analyze_dataset_bias(rows),
        },
        "hard_negative_augmentation": {"count": len(hard_negatives), "seed": HARD_NEGATIVE_SEED},
        "headline": {key: logistic[key] for key in (
            "accuracy", "precision", "recall", "f1", "fpr", "roc_auc", "pr_auc", "latency_ms", "model_size_kb",
        )},
        "comparison": comparison,
        "ablation": ablation,
    }
    (output / "metrics.json").write_text(json.dumps(metrics, indent=2), encoding="utf-8")
    return metrics


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--csv", type=Path, default=DEFAULT_DATASET, help="Labeled CSV (defaults to the bundled training data)")
    parser.add_argument("--out-dir", type=Path, default=DEFAULT_OUTPUT, help="A new directory for the model bundle")
    args = parser.parse_args()
    try:
        train_bundle(args.csv.resolve(), args.out_dir.resolve())
    except (OSError, ValueError) as exc:
        parser.exit(1, f"Training failed: {exc}\n")
    print(f"Saved model bundle to {args.out_dir.resolve()}")


if __name__ == "__main__":
    main()
