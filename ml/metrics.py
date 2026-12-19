"""Evaluation metrics powered by scikit-learn (confusion matrix, ROC/PR, AUC, sweep)."""
from __future__ import annotations

import numpy as np
from sklearn.metrics import (
    accuracy_score,
    average_precision_score,
    confusion_matrix,
    f1_score,
    precision_recall_curve,
    precision_score,
    recall_score,
    roc_auc_score,
    roc_curve,
)


def confusion_counts(y_true: list[int] | np.ndarray, y_pred: list[int] | np.ndarray) -> dict[str, int]:
    tn, fp, fn, tp = confusion_matrix(y_true, y_pred, labels=[0, 1]).ravel()
    return {"tp": int(tp), "tn": int(tn), "fp": int(fp), "fn": int(fn)}


def scores_from_cm(cm: dict[str, int]) -> dict[str, float]:
    tp, tn, fp, fn = cm["tp"], cm["tn"], cm["fp"], cm["fn"]
    total = tp + tn + fp + fn
    acc = (tp + tn) / total if total else 0.0
    prec = tp / (tp + fp) if (tp + fp) else 0.0
    rec = tp / (tp + fn) if (tp + fn) else 0.0
    f1 = (2.0 * prec * rec / (prec + rec)) if (prec + rec) else 0.0
    fpr = fp / (fp + tn) if (fp + tn) else 0.0
    return {
        "accuracy": round(acc * 100.0, 2),
        "precision": round(prec * 100.0, 2),
        "recall": round(rec * 100.0, 2),
        "f1": round(f1 * 100.0, 2),
        "fpr": round(fpr * 100.0, 2),
    }


def _downsample(xs: np.ndarray, ys: np.ndarray, max_points: int = 44) -> list[dict[str, float]]:
    n = len(xs)
    if n <= max_points:
        return [{"x": round(float(a), 4), "y": round(float(b), 4)} for a, b in zip(xs, ys)]
    idxs = sorted({int(round(i)) for i in np.linspace(0, n - 1, max_points)} | {0, n - 1})
    return [{"x": round(float(xs[i]), 4), "y": round(float(ys[i]), 4)} for i in idxs]


def evaluate_predictions(
    y_true: list[int] | np.ndarray,
    y_scores: list[float] | np.ndarray,
    threshold: float = 0.5,
) -> dict:
    """Compute full classification, AUC, and curve metrics using sklearn.metrics."""
    yt = np.asarray(y_true, dtype=int)
    ys = np.asarray(y_scores, dtype=float)
    yp = (ys >= threshold).astype(int)

    cm = confusion_counts(yt, yp)
    fp, tn = cm["fp"], cm["tn"]
    fpr_val = (fp / (fp + tn)) * 100.0 if (fp + tn) else 0.0

    has_both = len(np.unique(yt)) == 2
    if has_both:
        roc_auc = float(roc_auc_score(yt, ys)) * 100.0
        pr_auc = float(average_precision_score(yt, ys)) * 100.0
        fpr_arr, tpr_arr, _ = roc_curve(yt, ys)
        prec_arr, rec_arr, _ = precision_recall_curve(yt, ys)
        # Sort PR curve by ascending Recall so charts render left-to-right cleanly
        order = np.argsort(rec_arr)
        roc_pts = _downsample(fpr_arr, tpr_arr)
        pr_pts = _downsample(rec_arr[order], prec_arr[order])
    else:
        roc_auc = 0.0
        pr_auc = 0.0
        roc_pts = [{"x": 0.0, "y": 0.0}, {"x": 1.0, "y": 1.0}]
        pr_pts = [{"x": 0.0, "y": 1.0}, {"x": 1.0, "y": 0.0}]

    return {
        "accuracy": round(float(accuracy_score(yt, yp)) * 100.0, 2),
        "precision": round(float(precision_score(yt, yp, zero_division=0)) * 100.0, 2),
        "recall": round(float(recall_score(yt, yp, zero_division=0)) * 100.0, 2),
        "f1": round(float(f1_score(yt, yp, zero_division=0)) * 100.0, 2),
        "fpr": round(fpr_val, 2),
        "roc_auc": round(roc_auc, 2),
        "pr_auc": round(pr_auc, 2),
        "confusion_matrix": cm,
        "samples": int(len(yt)),
        "roc_curve": roc_pts,
        "pr_curve": pr_pts,
    }


def threshold_sweep(
    y_true: list[int] | np.ndarray,
    y_scores: list[float] | np.ndarray,
    thresholds: list[float] | None = None,
) -> list[dict]:
    if thresholds is None:
        thresholds = [0.20, 0.30, 0.40, 0.50, 0.60, 0.70, 0.80, 0.85, 0.90, 0.95]
    yt = np.asarray(y_true, dtype=int)
    ys = np.asarray(y_scores, dtype=float)
    rows: list[dict] = []
    for t in thresholds:
        yp = (ys >= t).astype(int)
        cm = confusion_counts(yt, yp)
        sc = scores_from_cm(cm)
        rows.append(
            {
                "threshold": round(float(t), 2),
                "precision": sc["precision"],
                "recall": sc["recall"],
                "f1": sc["f1"],
                "fpr": sc["fpr"],
                "tp": cm["tp"],
                "fp": cm["fp"],
                "fn": cm["fn"],
                "tn": cm["tn"],
            }
        )
    return rows
