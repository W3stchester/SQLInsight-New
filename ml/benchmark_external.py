"""Evaluate all 5 frozen SQL-Sniffer models across all external datasets in data/.

No retraining is performed; results are written to ml/artifacts/external_benchmarks.json
for use by docs and the Model Lab UI.

Run:
    python3 ml/benchmark_external.py
"""
from __future__ import annotations

import json
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.metrics import accuracy_score, average_precision_score, f1_score, precision_score, recall_score, roc_auc_score

ROOT_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT_DIR))

from ml.detect import MODEL_META, STRUCTURAL_MODELS, _load_bundle  # noqa: E402
from ml.normalize import normalize_query  # noqa: E402
from ml.preprocess import extract_structural_matrix  # noqa: E402

DATA_DIR = ROOT_DIR / "data"
TRAIN_PATH = DATA_DIR / "Modified_SQL_Dataset.csv"
OUT_PATH = ROOT_DIR / "ml" / "artifacts" / "external_benchmarks.json"
DEFAULT_THRESHOLD = 0.50

DATASET_SPECS = [
    {
        "id": "webinject2026_sqli",
        "name": "WebInject2026 + PayloadsAllTheThings",
        "file": "external_webinject2026_sqli.csv",
        "kind": "balanced_external",
        "description": "339 PayloadsAllTheThings SQLi + 660 unseen WebInject2026 benign HTTP params (routine + hard-negative).",
    },
    {
        "id": "http_params_dataset",
        "name": "HttpParamsDataset (Morzeux)",
        "file": "http_params_dataset_dedup.csv",
        "kind": "balanced_external",
        "description": "Deduplicated sqli + norm HTTP query parameters (XSS/CMDi/path-traversal excluded).",
    },
    {
        "id": "web_attacks_csic_sqli",
        "name": "Web Attacks + CSIC 2010 (shengqin)",
        "file": "web_attacks_csic_sqli_dedup.csv",
        "kind": "imbalanced_external",
        "description": "Deduplicated CSIC 2010 normal HTTP params + unique SQLi payloads (XSS excluded).",
    },
    {
        "id": "sqliv5_adversarial",
        "name": "SQLiV5 Adversarial (WAF-A-MoLE)",
        "file": "sqliv5_adversarial_dedup.csv",
        "kind": "adversarial_external",
        "description": "WAF-A-MoLE adversarial SQLi obfuscations + valid SQL delta vs SQLiV3.",
    },
    {
        "id": "sqlmap_waf_bypasses",
        "name": "sqlmap + libinjection + FuzzDB",
        "file": "sqlmap_and_waf_bypasses_dedup.csv",
        "kind": "attack_only",
        "description": "Attack-only exploit & WAF-bypass payload templates (recall evaluation only).",
    },
    {
        "id": "owasp_burp_sqli",
        "name": "OWASP Burp Intruder (testphp)",
        "file": "owasp_burp_sqli_dedup.csv",
        "kind": "attack_only",
        "description": "Attack-only Burp Suite Intruder SQLi parameter values (recall evaluation only).",
    },
]


def _score_all_models(bundle: dict, queries: list[str]) -> dict[str, tuple[np.ndarray, float]]:
    normed = [normalize_query(q) for q in queries]
    X = bundle["vectorizer"].transform(normed)
    S = extract_structural_matrix(queries)
    out: dict[str, tuple[np.ndarray, float]] = {}
    for m_id, _ in MODEL_META:
        model = bundle["models"][m_id]
        t0 = time.perf_counter()
        if m_id in STRUCTURAL_MODELS:
            probs = model.predict_proba(S)[:, 1]
        elif m_id == "regex_baseline":
            probs = np.array([float(model.predict_one(n or q)) for q, n in zip(queries, normed)], dtype=float)
        else:
            probs = model.predict_proba(X)[:, 1]
        elapsed_ms = (time.perf_counter() - t0) * 1000.0
        out[m_id] = (probs, elapsed_ms)
    return out


def _metrics(y: np.ndarray, probs: np.ndarray, threshold: float, elapsed_ms: float) -> dict:
    preds = (probs >= threshold).astype(int)
    tp = int(((y == 1) & (preds == 1)).sum())
    tn = int(((y == 0) & (preds == 0)).sum())
    fp = int(((y == 0) & (preds == 1)).sum())
    fn = int(((y == 1) & (preds == 0)).sum())
    has_pos = bool((y == 1).any())
    has_neg = bool((y == 0).any())
    both = has_pos and has_neg

    return {
        "tp": tp,
        "tn": tn,
        "fp": fp,
        "fn": fn,
        "accuracy": round(float(accuracy_score(y, preds) * 100.0), 2),
        "precision": round(float(precision_score(y, preds, zero_division=0) * 100.0), 2) if both else None,
        "recall": round(float(recall_score(y, preds, zero_division=0) * 100.0), 2) if has_pos else None,
        "f1": round(float(f1_score(y, preds, zero_division=0) * 100.0), 2) if both else None,
        "fpr": round(float(fp / max(1, fp + tn) * 100.0), 2) if has_neg else None,
        "roc_auc": round(float(roc_auc_score(y, probs) * 100.0), 2) if both else None,
        "pr_auc": round(float(average_precision_score(y, probs) * 100.0), 2) if both else None,
        "elapsed_ms": round(elapsed_ms, 1),
        "avg_latency_ms": round(elapsed_ms / max(1, len(y)), 4),
    }


def _evaluate_frame(bundle: dict, train_norm: set[str], spec: dict, df: pd.DataFrame) -> dict:
    queries = df["query"].fillna("").astype(str).tolist()
    y = df["label"].astype(int).to_numpy()
    overlap = sum(1 for q in queries if normalize_query(q) in train_norm)
    positives = int((y == 1).sum())
    negatives = int((y == 0).sum())
    single_class = not (positives > 0 and negatives > 0)

    scores = _score_all_models(bundle, queries)
    models_out = {}
    for m_id, m_name in MODEL_META:
        probs, elapsed_ms = scores[m_id]
        m = _metrics(y, probs, DEFAULT_THRESHOLD, elapsed_ms)
        m["name"] = m_name
        models_out[m_id] = m

    # Capture concise category breakdown for default model (logistic_regression)
    lr_preds = (scores["logistic_regression"][0] >= DEFAULT_THRESHOLD).astype(int)
    by_category = []
    if "category" in df.columns:
        cats = df["category"].fillna("unspecified").astype(str)
        for cat_name in sorted(cats.unique()):
            mask = (cats == cat_name).to_numpy()
            total_c = int(mask.sum())
            corr_c = int((lr_preds[mask] == y[mask]).sum())
            by_category.append({
                "category": cat_name,
                "total": total_c,
                "correct": corr_c,
                "positives": int((y[mask] == 1).sum()),
                "negatives": int((y[mask] == 0).sum()),
                "accuracy": round(100.0 * corr_c / max(1, total_c), 2),
            })

    return {
        "id": spec["id"],
        "name": spec["name"],
        "file": spec["file"],
        "kind": spec["kind"],
        "description": spec["description"],
        "rows": len(queries),
        "positives": positives,
        "negatives": negatives,
        "single_class": single_class,
        "overlap_with_train": overlap,
        "overlap_pct": round(100.0 * overlap / max(1, len(queries)), 2),
        "models": models_out,
        "lr_by_category": by_category,
    }


def evaluate_external_benchmarks(
    bundle: dict | None = None,
    train_norm: set[str] | None = None,
    *,
    dataset_label: str = "Modified_SQL_Dataset.csv",
    on_progress=None,
) -> dict:
    """Evaluate all 5 models across every bundled external dataset in data/."""
    active_bundle = bundle if bundle is not None else _load_bundle()
    if train_norm is None:
        train_df = pd.read_csv(TRAIN_PATH, usecols=[0], encoding="utf-8", encoding_errors="replace")
        active_train_norm = {normalize_query(str(v)) for v in train_df.iloc[:, 0].dropna().tolist()}
    else:
        active_train_norm = train_norm

    available = [(spec, DATA_DIR / spec["file"]) for spec in DATASET_SPECS if (DATA_DIR / spec["file"]).exists()]
    results = []
    new_frames = []
    total_steps = len(available) + (1 if any(s["id"] != "webinject2026_sqli" for s, _ in available) else 0)
    done_steps = 0

    for spec, path in available:
        df = pd.read_csv(path, encoding="utf-8", encoding_errors="replace")
        if on_progress:
            on_progress(done_steps, max(1, total_steps), f"External benchmark: {spec['name']} ({len(df):,} rows)")
        else:
            print(f"Evaluating {spec['id']} ({len(df):,} rows)...")
        res = _evaluate_frame(active_bundle, active_train_norm, spec, df)
        results.append(res)
        if spec["id"] != "webinject2026_sqli":
            new_frames.append(df[["query", "label", "category"]].copy())
        done_steps += 1

        if not on_progress:
            for m_id, _ in MODEL_META:
                m = res["models"][m_id]
                if res["single_class"]:
                    print(f"  {m_id:24s} | Recall={m['recall']:6.2f}% | TP={m['tp']:>5} FN={m['fn']:>5} | {m['elapsed_ms']:>7.1f} ms")
                else:
                    print(
                        f"  {m_id:24s} | Acc={m['accuracy']:6.2f}% P={m['precision']:6.2f}% "
                        f"R={m['recall']:6.2f}% F1={m['f1']:6.2f}% FPR={m['fpr']:6.2f}% AUC={m['roc_auc']:6.2f}% "
                        f"| TP={m['tp']:>5} TN={m['tn']:>5} FP={m['fp']:>5} FN={m['fn']:>5}"
                    )

    if new_frames:
        comb_df = pd.concat(new_frames, ignore_index=True)
        comb_spec = {
            "id": "combined_new_5_datasets",
            "name": "Combined 5 New Datasets",
            "file": "(aggregate of 5 deduplicated files)",
            "kind": "aggregate_external",
            "description": f"Combined evaluation across all 5 newly added deduplicated datasets (overlap measured against {dataset_label}).",
        }
        if on_progress:
            on_progress(done_steps, max(1, total_steps), f"External benchmark: {comb_spec['name']} ({len(comb_df):,} rows)")
        else:
            print(f"\nEvaluating {comb_spec['id']} ({len(comb_df):,} rows)...")
        comb_res = _evaluate_frame(active_bundle, active_train_norm, comb_spec, comb_df)
        results.append(comb_res)
        done_steps += 1
        if not on_progress:
            for m_id, _ in MODEL_META:
                m = comb_res["models"][m_id]
                print(
                    f"  {m_id:24s} | Acc={m['accuracy']:6.2f}% P={m['precision']:6.2f}% "
                    f"R={m['recall']:6.2f}% F1={m['f1']:6.2f}% FPR={m['fpr']:6.2f}% AUC={m['roc_auc']:6.2f}% "
                    f"| TP={m['tp']:>5} TN={m['tn']:>5} FP={m['fp']:>5} FN={m['fn']:>5}"
                )

    return {
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "threshold": DEFAULT_THRESHOLD,
        "train_dataset": dataset_label,
        "models": [{"id": m_id, "name": m_name} for m_id, m_name in MODEL_META],
        "datasets": results,
    }


def main() -> None:
    payload = evaluate_external_benchmarks()
    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"\nSaved benchmark JSON to {OUT_PATH}")


if __name__ == "__main__":
    main()

