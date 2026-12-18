"""SQL-Sniffer Python ML detection, explainability (XAI) & inference service.

Single authoritative Python ML engine:
  * Normalizes input (URL-decode, inline comment collapse, hex/CHAR decode)
  * Extracts SQL-aware word 1-2 grams + char_wb 3-5 grams
  * Scores with deployed Logistic Regression weights (ml/artifacts/model_weights.json)
  * Extracts top contributing tokens/n-grams via `weight * feature_value` (XAI)
  * Applies **post-detection rule tagging** (Regex) ONLY for attack_type display

Modes:
  python3 ml/detect.py --serve       # Persistent JSON-lines worker over stdin/stdout
  python3 ml/detect.py "<query>"     # One-shot CLI classification
"""
from __future__ import annotations

import json
import math
import sys
import time
from functools import lru_cache
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT_DIR))

from ml.baseline_regex import tag_attack_type  # noqa: E402
from ml.normalize import analyze_obfuscation, normalize_query  # noqa: E402
from ml.preprocess import extract_features  # noqa: E402

WEIGHTS_PATH = ROOT_DIR / "ml" / "artifacts" / "model_weights.json"
THRESHOLD = 0.5


@lru_cache(maxsize=1)
def _load() -> tuple[float, dict[str, float]]:
    if not WEIGHTS_PATH.exists():
        raise FileNotFoundError(
            f"Model weights not found at {WEIGHTS_PATH}. Run `python3 ml/train_model.py` first."
        )
    payload = json.loads(WEIGHTS_PATH.read_text(encoding="utf-8"))
    return float(payload["bias"]), dict(payload["weights"])


def _format_feature_label(feat: str) -> tuple[str, str]:
    if feat.startswith("w:"):
        return feat[2:], "token"
    if feat.startswith("b:"):
        return feat[2:], "bigram"
    if feat.startswith("c:"):
        return feat[2:].strip(), "char-ngram"
    return feat, "feature"


def detect(query: str | None, top_k: int = 5) -> dict:
    """Classify a single query and return XAI token/n-gram contributions."""
    t0 = time.perf_counter()
    raw = "" if query is None else str(query)
    normalized = normalize_query(raw)
    obfuscation_flags = analyze_obfuscation(raw)

    bias, weights = _load()
    features = extract_features(raw, use_normalization=True)

    z = bias
    contribs: list[tuple[float, str, float, float]] = []
    for feat, val in features.items():
        wt = weights.get(feat)
        if wt is not None:
            c = wt * val
            z += c
            contribs.append((c, feat, wt, val))

    if z > 30.0:
        z = 30.0
    elif z < -30.0:
        z = -30.0
    proba = 1.0 / (1.0 + math.exp(-z))
    prediction = 1 if proba >= THRESHOLD else 0

    # Pick the top_k features driving the *actual* decision direction:
    #   - Suspicious -> highest positive contributions (pushing toward attack)
    #   - Normal     -> strongest negative contributions (pushing toward normal)
    # Prefer clean tokens/bigrams with distinct display labels when ranking.
    if prediction == 1:
        ranked = sorted(contribs, key=lambda item: item[0], reverse=True)
    else:
        ranked = sorted(contribs, key=lambda item: item[0])

    explanation: list[dict] = []
    seen_labels: set[str] = set()
    for c, feat, wt, val in ranked:
        if len(explanation) >= top_k:
            break
        if (prediction == 1 and c <= 0) or (prediction == 0 and c >= 0):
            break
        label, kind = _format_feature_label(feat)
        if not label or label in seen_labels:
            continue
        seen_labels.add(label)
        explanation.append(
            {
                "feature": feat,
                "label": label,
                "kind": kind,
                "weight": round(wt, 4),
                "value": round(val, 4),
                "contribution": round(c, 4),
            }
        )

    latency_ms = round((time.perf_counter() - t0) * 1000.0, 3)

    return {
        "query": raw,
        "normalized_query": normalized,
        "obfuscation_flags": obfuscation_flags,
        "prediction": prediction,
        "confidence": round(proba, 4),
        "verdict": "Suspicious" if prediction == 1 else "Normal",
        "attack_type": tag_attack_type(normalized or raw) if prediction == 1 else None,
        "attack_type_method": "post-detection-rule-tag" if prediction == 1 else None,
        "explanation": explanation,
        "latency_ms": latency_ms,
    }


def serve_stdio() -> None:
    """Persistent JSON-lines worker loop for the Express backend."""
    _load()
    sys.stdout.write(json.dumps({"ready": True}) + "\n")
    sys.stdout.flush()

    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        req_id = None
        try:
            req = json.loads(line)
            req_id = req.get("id")
            if isinstance(req.get("queries"), list):
                results = [detect(str(q)) for q in req["queries"]]
                resp = {"id": req_id, "results": results}
            else:
                result = detect(req.get("query", ""))
                resp = {"id": req_id, "result": result}
        except Exception as exc:
            resp = {"id": req_id, "error": str(exc)}
        sys.stdout.write(json.dumps(resp) + "\n")
        sys.stdout.flush()


if __name__ == "__main__":
    if "--serve" in sys.argv:
        serve_stdio()
    else:
        q = " ".join(sys.argv[1:]) if len(sys.argv) > 1 else ""
        print(json.dumps(detect(q), indent=2))
