"""Evaluation metrics helpers: Confusion Matrix, ROC/PR curves, AUC & Threshold Sweep."""
from __future__ import annotations


def confusion_counts(y_true: list[int], y_pred: list[int]) -> dict[str, int]:
    tp = tn = fp = fn = 0
    for yt, yp in zip(y_true, y_pred):
        if yp == 1 and yt == 1:
            tp += 1
        elif yp == 0 and yt == 0:
            tn += 1
        elif yp == 1 and yt == 0:
            fp += 1
        else:
            fn += 1
    return {"tp": tp, "tn": tn, "fp": fp, "fn": fn}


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


def _downsample(points: list[tuple[float, float]], max_points: int = 40) -> list[dict[str, float]]:
    if len(points) <= max_points:
        return [{"x": round(a, 4), "y": round(b, 4)} for a, b in points]
    step = (len(points) - 1) / (max_points - 1)
    idxs = sorted({round(i * step) for i in range(max_points)} | {0, len(points) - 1})
    return [{"x": round(points[i][0], 4), "y": round(points[i][1], 4)} for i in idxs]


def roc_and_pr(
    y_true: list[int],
    y_scores: list[float],
    max_curve_points: int = 42,
) -> dict:
    """Compute exact ROC-AUC, PR-AUC (average precision), and compact curve arrays."""
    pairs = sorted(zip(y_scores, y_true), key=lambda item: item[0], reverse=True)
    n_pos = sum(y_true)
    n_neg = len(y_true) - n_pos

    if n_pos == 0 or n_neg == 0:
        return {
            "roc_auc": 0.0,
            "pr_auc": 0.0,
            "roc_curve": [{"x": 0.0, "y": 0.0}, {"x": 1.0, "y": 1.0}],
            "pr_curve": [{"x": 0.0, "y": 1.0}, {"x": 1.0, "y": 0.0}],
        }

    roc_pts: list[tuple[float, float]] = [(0.0, 0.0)]
    pr_pts: list[tuple[float, float]] = [(0.0, 1.0)]
    tp = fp = 0
    roc_auc = 0.0
    pr_auc = 0.0
    prev_fpr = 0.0
    prev_tpr = 0.0
    prev_rec = 0.0

    i = 0
    n = len(pairs)
    while i < n:
        score = pairs[i][0]
        # Group tied scores so AUC is independent of tie order
        while i < n and pairs[i][0] == score:
            if pairs[i][1] == 1:
                tp += 1
            else:
                fp += 1
            i += 1
        tpr = tp / n_pos
        fpr = fp / n_neg
        prec = tp / (tp + fp)
        rec = tpr

        # Trapezoidal integration for ROC-AUC and step-average for PR-AUC
        roc_auc += (fpr - prev_fpr) * (tpr + prev_tpr) * 0.5
        pr_auc += (rec - prev_rec) * prec
        roc_pts.append((fpr, tpr))
        pr_pts.append((rec, prec))
        prev_fpr, prev_tpr, prev_rec = fpr, tpr, rec

    return {
        "roc_auc": round(roc_auc * 100.0, 2),
        "pr_auc": round(pr_auc * 100.0, 2),
        "roc_curve": _downsample(roc_pts, max_curve_points),
        "pr_curve": _downsample(pr_pts, max_curve_points),
    }


def evaluate_predictions(
    y_true: list[int],
    y_scores: list[float],
    threshold: float = 0.5,
) -> dict:
    y_pred = [1 if s >= threshold else 0 for s in y_scores]
    cm = confusion_counts(y_true, y_pred)
    base = scores_from_cm(cm)
    curves = roc_and_pr(y_true, y_scores)
    return {
        **base,
        "roc_auc": curves["roc_auc"],
        "pr_auc": curves["pr_auc"],
        "confusion_matrix": cm,
        "samples": len(y_true),
        "roc_curve": curves["roc_curve"],
        "pr_curve": curves["pr_curve"],
    }


def threshold_sweep(
    y_true: list[int],
    y_scores: list[float],
    thresholds: list[float] | None = None,
) -> list[dict]:
    if thresholds is None:
        thresholds = [0.20, 0.30, 0.40, 0.50, 0.60, 0.70, 0.80, 0.85, 0.90, 0.95]
    rows: list[dict] = []
    for t in thresholds:
        y_pred = [1 if s >= t else 0 for s in y_scores]
        cm = confusion_counts(y_true, y_pred)
        sc = scores_from_cm(cm)
        rows.append(
            {
                "threshold": round(t, 2),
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
