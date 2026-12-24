"""SQL-Sniffer ML inference, XAI, and live 5-model comparison.

Run directly from CLI:
    python3 ml/detect.py "admin' OR '1'='1--"
"""
from __future__ import annotations

import json
import sys
import time
from functools import lru_cache
from pathlib import Path

import joblib
import numpy as np

ROOT_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT_DIR))

from ml.baseline_regex import RegexBaseline, tag_attack_type  # noqa: E402
from ml.normalize import analyze_obfuscation, normalize_query  # noqa: E402
from ml.preprocess import STRUCTURAL_FEATURE_NAMES, extract_structural_matrix, get_feature_names  # noqa: E402

MODELS_DIR = ROOT_DIR / "ml" / "artifacts" / "models"
VECTORIZER_PATH = MODELS_DIR / "vectorizer.joblib"

MODEL_META = [
    ("logistic_regression", "Logistic Regression"),
    ("complement_nb", "Complement Naive Bayes"),
    ("random_forest", "Random Forest"),
    ("xgboost", "XGBoost"),
    ("regex_baseline", "Regex Baseline"),
]
STRUCTURAL_MODELS = {"random_forest"}
VALID_MODELS = {m_id for m_id, _ in MODEL_META}
DEFAULT_THRESHOLD = 0.5


def _format_feature(feat: str) -> tuple[str, str]:
    if feat.startswith("w:"):
        return feat[2:], "token"
    if feat.startswith("b:"):
        return feat[2:], "bigram"
    if feat.startswith("c:"):
        return feat[2:].strip(), "char-ngram"
    return feat, "feature"


import threading

_BUNDLE_LOCK = threading.RLock()
_BUNDLE_CACHE: dict | None = None


def _load_bundle() -> dict:
    """Load vectorizer and all trained models into memory once per process (thread-safe hot-reload)."""
    global _BUNDLE_CACHE
    if _BUNDLE_CACHE is not None:
        return _BUNDLE_CACHE
    with _BUNDLE_LOCK:
        if _BUNDLE_CACHE is not None:
            return _BUNDLE_CACHE
        if not VECTORIZER_PATH.exists():
            raise FileNotFoundError(f"Missing artifacts in {MODELS_DIR}. Run `python3 ml/train_model.py`.")
        vectorizer = joblib.load(VECTORIZER_PATH)
        models = {
            "logistic_regression": joblib.load(MODELS_DIR / "logistic_regression.joblib"),
            "complement_nb": joblib.load(MODELS_DIR / "complement_nb.joblib"),
            "random_forest": joblib.load(MODELS_DIR / "random_forest.joblib"),
            "xgboost": joblib.load(MODELS_DIR / "xgboost.joblib"),
            "regex_baseline": RegexBaseline(),
        }
        _BUNDLE_CACHE = {
            "vectorizer": vectorizer,
            "feature_names": get_feature_names(vectorizer),
            "models": models,
            "lr_coef": models["logistic_regression"].coef_[0],
            "xgb_imp": models["xgboost"].feature_importances_,
        }
        return _BUNDLE_CACHE


def reload_bundle() -> dict:
    """Clear cached model bundle and eagerly load the active artifacts from disk."""
    global _BUNDLE_CACHE
    with _BUNDLE_LOCK:
        _BUNDLE_CACHE = None
        return _load_bundle()


def _explain_linear_csr(X, row_idx: int, coef: np.ndarray, names: list[str], pred: int, top_k: int) -> list[dict]:
    # Linear XAI: contribution of each active TF-IDF feature is weight * value
    start, end = X.indptr[row_idx], X.indptr[row_idx + 1]
    cols = X.indices[start:end]
    vals = X.data[start:end]
    items = [(float(coef[c]) * float(v), names[c], float(coef[c]), float(v)) for c, v in zip(cols, vals)]
    items.sort(key=lambda t: t[0], reverse=(pred == 1))

    out, seen = [], set()
    for contrib, feat, weight, val in items:
        if len(out) >= top_k or (pred == 1 and contrib <= 0) or (pred == 0 and contrib >= 0):
            break
        label, kind = _format_feature(feat)
        if label and label not in seen:
            seen.add(label)
            out.append({
                "feature": feat, "label": label, "kind": kind,
                "weight": round(weight, 4), "value": round(val, 4), "contribution": round(contrib, 4),
            })
    return out


def _explain_linear(X_row, coef: np.ndarray, names: list[str], pred: int, top_k: int) -> list[dict]:
    return _explain_linear_csr(X_row.tocsr(), 0, coef, names, pred, top_k)


def _explain_rf(S_row: np.ndarray, rf_model, top_k: int) -> list[dict]:
    imps = rf_model.feature_importances_
    scored = sorted(
        (
            (float(imps[i] * abs(S_row[i])), STRUCTURAL_FEATURE_NAMES[i], float(imps[i]), float(S_row[i]))
            for i in range(len(STRUCTURAL_FEATURE_NAMES)) if S_row[i] != 0
        ),
        key=lambda t: t[0],
        reverse=True,
    )
    return [
        {
            "feature": f"s:{name}", "label": name, "kind": "structural",
            "weight": round(imp, 4), "value": round(val, 4), "contribution": round(score, 4),
        }
        for score, name, imp, val in scored[:top_k]
    ]


def _explain_xgb_shap(X_row, xgb_model, names: list[str], pred: int, top_k: int) -> list[dict]:
    """Exact local TreeSHAP contributions via XGBoost's native pred_contribs."""
    import xgboost as xgb

    csr = X_row.tocsr()
    cols = csr.indices
    vals = csr.data
    if len(cols) == 0:
        return []
    contribs = xgb_model.get_booster().predict(xgb.DMatrix(csr), pred_contribs=True)[0]
    items = [
        (float(contribs[c]), names[c], float(contribs[c] / v) if v != 0 else 0.0, float(v))
        for c, v in zip(cols, vals)
        if contribs[c] != 0
    ]
    items.sort(key=lambda t: t[0], reverse=(pred == 1))

    out, seen = [], set()
    for contrib, feat, weight, val in items:
        if len(out) >= top_k or (pred == 1 and contrib <= 0) or (pred == 0 and contrib >= 0):
            break
        label, kind = _format_feature(feat)
        if label and label not in seen:
            seen.add(label)
            out.append({
                "feature": feat, "label": label, "kind": kind,
                "weight": round(weight, 4), "value": round(val, 4), "contribution": round(contrib, 4),
            })
    return out


def _explain_xgb_csr_fast(X, row_idx: int, imp: np.ndarray, names: list[str], top_k: int) -> list[dict]:
    """Fast gain-importance × TF-IDF explanation for large batch scans."""
    start, end = X.indptr[row_idx], X.indptr[row_idx + 1]
    cols = X.indices[start:end]
    vals = X.data[start:end]
    items = [
        (float(imp[c]) * float(v), names[c], float(imp[c]), float(v))
        for c, v in zip(cols, vals)
        if imp[c] > 0
    ]
    items.sort(key=lambda t: t[0], reverse=True)
    out, seen = [], set()
    for contrib, feat, weight, val in items:
        if len(out) >= top_k:
            break
        label, kind = _format_feature(feat)
        if label and label not in seen:
            seen.add(label)
            out.append({
                "feature": feat, "label": label, "kind": kind,
                "weight": round(weight, 4), "value": round(val, 4), "contribution": round(contrib, 4),
            })
    return out


def _clamp_threshold(threshold: float | None) -> float:
    try:
        return max(0.05, min(0.95, round(float(threshold), 2))) if threshold is not None else DEFAULT_THRESHOLD
    except (TypeError, ValueError):
        return DEFAULT_THRESHOLD


def _score_model(bundle: dict, model_id: str, raw: str, norm: str, X_row, S_mat: np.ndarray | None) -> tuple[float, float]:
    t0 = time.perf_counter()
    model = bundle["models"][model_id]
    if model_id in STRUCTURAL_MODELS:
        proba = float(model.predict_proba(S_mat)[0, 1])
    elif model_id == "regex_baseline":
        proba = float(model.predict_one(norm or raw))
    else:
        proba = float(model.predict_proba(X_row)[0, 1])
    return proba, round((time.perf_counter() - t0) * 1000.0, 3)


def _explain(
    bundle: dict, model_id: str, raw: str, norm: str, X_row, S_mat: np.ndarray | None,
    pred: int, proba: float, top_k: int,
) -> list[dict]:
    if model_id == "logistic_regression":
        return _explain_linear(X_row, bundle["lr_coef"], bundle["feature_names"], pred, top_k)
    if model_id == "random_forest" and S_mat is not None:
        return _explain_rf(S_mat[0], bundle["models"]["random_forest"], top_k)
    if model_id == "xgboost":
        return _explain_xgb_shap(X_row, bundle["models"]["xgboost"], bundle["feature_names"], pred, top_k)
    if model_id == "regex_baseline":
        rules = bundle["models"]["regex_baseline"].matched_rules(norm or raw)
        return [
            {"feature": f"rule:{r}", "label": r, "kind": "regex-rule", "weight": 1.0, "value": 1.0, "contribution": 1.0}
            for r in rules[:top_k]
        ]
    return []


def compare_models(query: str | None, threshold: float | None = None) -> dict:
    """Score one query across all 5 models (3 scikit-learn + XGBoost + Regex Baseline)."""
    t_all = time.perf_counter()
    raw = "" if query is None else str(query)
    norm = normalize_query(raw)
    thresh = _clamp_threshold(threshold)

    bundle = _load_bundle()
    X_row = bundle["vectorizer"].transform([norm])
    S_mat = extract_structural_matrix([raw])
    regex = bundle["models"]["regex_baseline"]

    models = []
    for m_id, m_name in MODEL_META:
        proba, lat_ms = _score_model(bundle, m_id, raw, norm, X_row, S_mat)
        pred = int(proba >= thresh)
        models.append({
            "id": m_id, "name": m_name, "prediction": pred,
            "verdict": "Suspicious" if pred else "Normal",
            "confidence": round(proba, 4),
            "attack_type": tag_attack_type(norm or raw) if pred else None,
            "latency_ms": lat_ms,
            "matched_rules": regex.matched_rules(norm or raw) if m_id == "regex_baseline" else None,
        })

    return {
        "query": raw,
        "normalized_query": norm,
        "obfuscation_flags": analyze_obfuscation(raw),
        "threshold": thresh,
        "total_latency_ms": round((time.perf_counter() - t_all) * 1000.0, 3),
        "models": models,
    }


def detect(
    query: str | None,
    top_k: int = 5,
    threshold: float | None = None,
    model_id: str | None = None,
    include_comparison: bool = False,
) -> dict:
    """Classify one query with the chosen model, XAI rationale, and optional rule tag."""
    t0 = time.perf_counter()
    raw = "" if query is None else str(query)
    norm = normalize_query(raw)
    thresh = _clamp_threshold(threshold)
    chosen = model_id if model_id in VALID_MODELS else "logistic_regression"

    bundle = _load_bundle()
    X_row = bundle["vectorizer"].transform([norm])
    S_mat = extract_structural_matrix([raw]) if chosen in STRUCTURAL_MODELS else None

    proba, _ = _score_model(bundle, chosen, raw, norm, X_row, S_mat)
    pred = int(proba >= thresh)
    explanation = _explain(bundle, chosen, raw, norm, X_row, S_mat, pred, proba, top_k)

    payload = {
        "query": raw,
        "normalized_query": norm,
        "obfuscation_flags": analyze_obfuscation(raw),
        "prediction": pred,
        "confidence": round(proba, 4),
        "verdict": "Suspicious" if pred else "Normal",
        # attack_type is post-detection Regex tagging, not multi-class ML
        "attack_type": tag_attack_type(norm or raw) if pred else None,
        "attack_type_method": "post-detection-rule-tag" if pred else None,
        "explanation": explanation,
        "latency_ms": round((time.perf_counter() - t0) * 1000.0, 3),
        "model_id": chosen,
        "threshold": thresh,
    }
    if include_comparison:
        payload["comparison"] = compare_models(raw, threshold=thresh)["models"]
    return payload


def detect_batch(
    queries: list[str],
    top_k: int = 5,
    threshold: float | None = None,
    model_id: str | None = None,
    explain_normal: bool = True,
) -> list[dict]:
    """Vectorized batch inference for large CSV scans (orders of magnitude faster than per-row detect)."""
    if not queries:
        return []
    t0 = time.perf_counter()
    thresh = _clamp_threshold(threshold)
    chosen = model_id if model_id in VALID_MODELS else "logistic_regression"

    raws = ["" if q is None else str(q) for q in queries]
    norms = [normalize_query(r) for r in raws]
    bundle = _load_bundle()
    names = bundle["feature_names"]
    model = bundle["models"][chosen]

    X = None
    S_mat = None
    if chosen in STRUCTURAL_MODELS:
        S_mat = extract_structural_matrix(raws)
        probas = model.predict_proba(S_mat)[:, 1]
    elif chosen == "regex_baseline":
        probas = np.array([float(model.predict_one(n or r)) for r, n in zip(raws, norms)], dtype=float)
    else:
        X = bundle["vectorizer"].transform(norms).tocsr()
        probas = model.predict_proba(X)[:, 1]

    coef = bundle["lr_coef"] if chosen == "logistic_regression" else None
    xgb_imp = bundle["xgb_imp"] if chosen == "xgboost" else None
    per_row_ms = round(((time.perf_counter() - t0) * 1000.0) / len(raws), 4)

    results: list[dict] = []
    for i, (raw, norm, proba_val) in enumerate(zip(raws, norms, probas)):
        proba = float(proba_val)
        pred = 1 if proba >= thresh else 0
        if coef is not None and X is not None and (pred == 1 or explain_normal):
            explanation = _explain_linear_csr(X, i, coef, names, pred, top_k)
        elif chosen == "random_forest" and S_mat is not None and (pred == 1 or explain_normal):
            explanation = _explain_rf(S_mat[i], model, top_k)
        elif xgb_imp is not None and X is not None and (pred == 1 or explain_normal):
            explanation = _explain_xgb_csr_fast(X, i, xgb_imp, names, top_k)
        elif chosen == "regex_baseline" and (pred == 1 or explain_normal):
            explanation = [
                {"feature": f"rule:{r}", "label": r, "kind": "regex-rule", "weight": 1.0, "value": 1.0, "contribution": 1.0}
                for r in model.matched_rules(norm or raw)[:top_k]
            ]
        else:
            explanation = []

        results.append({
            "query": raw,
            "normalized_query": norm,
            "obfuscation_flags": analyze_obfuscation(raw),
            "prediction": pred,
            "confidence": round(proba, 4),
            "verdict": "Suspicious" if pred else "Normal",
            "attack_type": tag_attack_type(norm or raw) if pred else None,
            "attack_type_method": "post-detection-rule-tag" if pred else None,
            "explanation": explanation,
            "latency_ms": per_row_ms,
            "model_id": chosen,
            "threshold": thresh,
        })
    return results


if __name__ == "__main__":
    q = " ".join(sys.argv[1:]) if len(sys.argv) > 1 else ""
    print(json.dumps(detect(q, include_comparison=True), indent=2))
