"""SQLInsight Python ML detection & inference service.

Mirrors backend/detection.py from W3stchester/SQLInsight:
  * Loads trained Logistic Regression weights (ml/artifacts/model_weights.json)
  * Extracts SQL-aware word 1-2 grams + char_wb 3-5 grams via ml/preprocess.py
  * Computes P(malicious) with threshold 0.5
  * Classifies attack type with descriptive regex patterns

Modes:
  python3 ml/detect.py --serve       # Persistent JSON-lines worker over stdin/stdout
  python3 ml/detect.py "<query>"     # One-shot CLI classification
"""
from __future__ import annotations

import json
import math
import re
import sys
from functools import lru_cache
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT_DIR))

from ml.preprocess import extract_features  # noqa: E402

WEIGHTS_PATH = ROOT_DIR / "ml" / "artifacts" / "model_weights.json"
THRESHOLD = 0.5

_ATTACK_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("Tautology / Auth Bypass", re.compile(r"(\bor\b|\band\b)\s+['\"]?\d+['\"]?\s*=\s*['\"]?\d+", re.I)),
    ("Tautology / Auth Bypass", re.compile(r"['\"]\s*(or|and)\s*['\"]?\w+['\"]?\s*=\s*['\"]?\w+", re.I)),
    ("Union-based", re.compile(r"\bunion\b(\s+all)?\s+select\b", re.I)),
    ("Stacked Queries", re.compile(r";\s*(drop|insert|update|delete|create|alter|exec)\b", re.I)),
    ("Time-based Blind", re.compile(r"\b(sleep|pg_sleep|waitfor\s+delay|benchmark)\b", re.I)),
    ("Error-based", re.compile(r"\b(extractvalue|updatexml|utl_inaddr|convert\s*\(|cast\s*\()", re.I)),
    ("Command Execution", re.compile(r"\b(xp_cmdshell|exec\s*\(|sp_executesql)\b", re.I)),
    ("Comment Injection", re.compile(r"(--|#|/\*)", re.I)),
    ("Schema Enumeration", re.compile(r"\b(information_schema|sys\.|all_tables|table_name|version\s*\()", re.I)),
]


@lru_cache(maxsize=1)
def _load() -> tuple[float, dict[str, float]]:
    if not WEIGHTS_PATH.exists():
        raise FileNotFoundError(
            f"Model weights not found at {WEIGHTS_PATH}. Run `python3 ml/train_model.py` first."
        )
    payload = json.loads(WEIGHTS_PATH.read_text(encoding="utf-8"))
    return float(payload["bias"]), dict(payload["weights"])


def model_loaded() -> bool:
    try:
        _load()
        return True
    except Exception:
        return False


def classify_attack_type(query: str) -> str:
    for label, pattern in _ATTACK_PATTERNS:
        if pattern.search(query):
            return label
    return "Generic / Obfuscated"


def detect(query: str | None) -> dict:
    """Classify a single query/payload using the trained Python ML model."""
    text = "" if query is None else str(query)
    bias, weights = _load()
    features = extract_features(text)

    z = bias
    for feat, val in features.items():
        wt = weights.get(feat)
        if wt is not None:
            z += wt * val

    if z > 30.0:
        z = 30.0
    elif z < -30.0:
        z = -30.0
    proba = 1.0 / (1.0 + math.exp(-z))
    prediction = 1 if proba >= THRESHOLD else 0

    return {
        "query": text,
        "prediction": prediction,
        "confidence": round(proba, 4),
        "verdict": "Suspicious" if prediction == 1 else "Normal",
        "attack_type": classify_attack_type(text) if prediction == 1 else None,
    }


def serve_stdio() -> None:
    """Persistent JSON-lines worker loop for the Express backend."""
    # Preload weights before signaling readiness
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
