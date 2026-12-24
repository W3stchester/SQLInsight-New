"""Subprocess training pipeline for user-uploaded custom SQL datasets.

Runs in an isolated process so the FastAPI backend can report live progress
and terminate training cleanly at any moment on Cancel without risking
active model artifacts.

Usage:
    python3 -u -m ml.custom_train --csv <path> --display-name <name> --out-dir <staging_dir>
"""
from __future__ import annotations

import argparse
import json
import sys
import time
import warnings
from pathlib import Path

warnings.filterwarnings("ignore")

import joblib
import numpy as np
import pandas as pd
import sklearn
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import GroupKFold, GroupShuffleSplit, StratifiedKFold, train_test_split
from sklearn.preprocessing import normalize as sk_normalize

ROOT_DIR = Path(__file__).resolve().parents[1]
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from backend.csv_utils import parse_label_value, resolve_csv_columns  # noqa: E402
from ml.baseline_regex import RegexBaseline  # noqa: E402
from ml.benchmark_external import evaluate_external_benchmarks  # noqa: E402
from ml.hard_negatives import HARD_NEGATIVE_COUNT, HARD_NEGATIVE_SEED, generate_benign_http_params  # noqa: E402
from ml.metrics import evaluate_predictions, threshold_sweep  # noqa: E402
from ml.normalize import normalize_query  # noqa: E402
from ml.obfuscation_set import EXTERNAL_OOD_BENCHMARK, OBFUSCATION_BENCHMARK  # noqa: E402
from ml.preprocess import (  # noqa: E402
    STRUCTURAL_FEATURE_NAMES,
    analyze_dataset_bias,
    build_tfidf_vectorizer,
    check_leakage,
    deduplicate_dataset,
    extract_structural_matrix,
    get_feature_names,
    prepare_texts,
    template_skeleton,
)
from ml.train_model import (  # noqa: E402
    CV_KEYS,
    HELD_KEYS,
    OOD_KEYS,
    RANDOM_STATE,
    _build_models,
    _eval_obfuscation,
    _file_kb,
    _mean_std,
    _measure_latency_ms,
    _write_thesis_tables,
)

CSV_READ_CHUNK = 10_000
MAX_SIM_AUDIT_TEST = 10_000


def _emit(payload: dict) -> None:
    print(json.dumps(payload, ensure_ascii=False), flush=True)


def _progress(pct: float, stage: str, detail: str = "", stats: dict | None = None) -> None:
    msg: dict = {
        "type": "progress",
        "pct": max(0, min(100, int(round(pct)))),
        "stage": stage,
        "detail": detail,
    }
    if stats is not None:
        msg["stats"] = stats
    _emit(msg)


def _load_custom_csv(csv_path: Path) -> tuple[list[tuple[str, int]], int]:
    """Stream-read an arbitrarily large CSV with no row/byte cap and flexible column/label detection."""
    total_bytes = max(1, csv_path.stat().st_size)
    rows: list[tuple[str, int]] = []
    skipped = 0
    q_col: str | None = None
    l_col: str | None = None
    header_checked = False
    processed_rows = 0

    reader = pd.read_csv(
        csv_path,
        dtype=str,
        keep_default_na=False,
        chunksize=CSV_READ_CHUNK,
        encoding="utf-8",
        encoding_errors="replace",
    )
    est_total_lines = 0
    with open(csv_path, "rb") as fh:
        for block in iter(lambda: fh.read(1024 * 1024), b""):
            est_total_lines += block.count(b"\n")
    est_total_lines = max(1, est_total_lines - 1) if est_total_lines > 1 else max(1, est_total_lines)

    for df in reader:
        if not header_checked:
            header_checked = True
            cols = list(df.columns)
            if len(cols) < 2:
                raise ValueError(
                    "CSV must have at least 2 columns (query text and binary label such as 0/1 or normal/attack)."
                )
            q_col, l_col, _ = resolve_csv_columns(cols)
            if q_col is None:
                q_col = str(cols[0])
            if l_col is None:
                candidate = str(cols[-1])
                if candidate == q_col:
                    raise ValueError(
                        "Could not detect a separate label column. Include a header like 'label', 'is_attack', 'class', or 'target'."
                    )
                l_col = candidate

        q_vals = df[q_col].tolist() if q_col is not None else []
        l_vals = df[l_col].tolist() if l_col is not None else []
        for q_raw, l_raw in zip(q_vals, l_vals):
            q_str = str(q_raw).strip()
            if not q_str:
                skipped += 1
                continue
            y_val = parse_label_value(l_raw)
            if y_val not in (0, 1):
                skipped += 1
                continue
            rows.append((q_str, int(y_val)))

        processed_rows += len(q_vals)
        frac = min(1.0, processed_rows / max(1, est_total_lines))
        _progress(
            1 + frac * 7,
            "Reading & validating CSV",
            f"Loaded {len(rows):,} valid rows ({skipped:,} skipped) from {total_bytes / (1024 * 1024):.1f} MB",
        )

    if not rows:
        raise ValueError(
            "No valid labeled rows found. Make sure the CSV includes a query column and a binary label column (0/1, normal/attack, benign/malicious)."
        )
    return rows, skipped


def _extract_structural_chunked(queries: list[str], pct_start: float, pct_end: float, stage: str) -> np.ndarray:
    n = len(queries)
    if n == 0:
        return np.zeros((0, len(STRUCTURAL_FEATURE_NAMES)), dtype=np.float32)
    out = np.zeros((n, len(STRUCTURAL_FEATURE_NAMES)), dtype=np.float32)
    step = 10_000
    for start in range(0, n, step):
        end = min(n, start + step)
        out[start:end] = extract_structural_matrix(queries[start:end])
        frac = end / n
        _progress(pct_start + frac * (pct_end - pct_start), stage, f"Extracted structural features {end:,}/{n:,}")
    return out


def _compute_similarity_audit_scalable(
    train_queries: list[str],
    test_queries: list[str],
    test_labels: np.ndarray,
    *,
    thresholds: tuple[float, ...] = (0.99, 0.95, 0.90, 0.80),
    chunk_size: int = 256,
) -> dict[str, object]:
    """Template-skeleton overlap on ALL test rows + scalable TF-IDF cosine similarity."""
    tr_skels = {template_skeleton(q) for q in train_queries}
    te_skels = [template_skeleton(q) for q in test_queries]
    te_y = np.asarray(test_labels, dtype=int)

    def _pct(num: int, den: int) -> float:
        return round(100.0 * num / den, 2) if den > 0 else 0.0

    mal_mask = te_y == 1
    ben_mask = te_y == 0
    skel_hit = np.asarray([s in tr_skels for s in te_skels], dtype=bool)
    template_overlap = {
        "all_count": int(skel_hit.sum()),
        "all_total": int(len(te_skels)),
        "all_pct": _pct(int(skel_hit.sum()), len(te_skels)),
        "malicious_count": int(skel_hit[mal_mask].sum()),
        "malicious_total": int(mal_mask.sum()),
        "malicious_pct": _pct(int(skel_hit[mal_mask].sum()), int(mal_mask.sum())),
        "benign_count": int(skel_hit[ben_mask].sum()),
        "benign_total": int(ben_mask.sum()),
        "benign_pct": _pct(int(skel_hit[ben_mask].sum()), int(ben_mask.sum())),
    }

    # For very large test sets (>10k), evaluate cosine nearest-neighbor on a reproducible stratified sample
    sampled = False
    if len(test_queries) > MAX_SIM_AUDIT_TEST:
        sampled = True
        rng = np.random.RandomState(RANDOM_STATE)
        pos_idx = np.where(te_y == 1)[0]
        neg_idx = np.where(te_y == 0)[0]
        pos_take = min(len(pos_idx), max(1, int(round(MAX_SIM_AUDIT_TEST * (len(pos_idx) / len(te_y))))))
        neg_take = min(len(neg_idx), MAX_SIM_AUDIT_TEST - pos_take)
        sel = np.concatenate([
            rng.choice(pos_idx, size=pos_take, replace=False),
            rng.choice(neg_idx, size=neg_take, replace=False),
        ])
        sel.sort()
        sim_q = [test_queries[int(i)] for i in sel]
        sim_y = te_y[sel]
    else:
        sim_q = test_queries
        sim_y = te_y

    vec = build_tfidf_vectorizer(min_df=2)
    X_tr = sk_normalize(vec.fit_transform(prepare_texts(train_queries, True)), norm="l2", axis=1, copy=False)
    X_te = sk_normalize(vec.transform(prepare_texts(sim_q, True)), norm="l2", axis=1, copy=False)
    X_tr_T = X_tr.T.tocsr()

    max_sims = np.zeros(X_te.shape[0], dtype=np.float32)
    for start in range(0, X_te.shape[0], chunk_size):
        end = min(X_te.shape[0], start + chunk_size)
        sims = X_te[start:end].dot(X_tr_T)
        max_sims[start:end] = np.asarray(sims.max(axis=1).toarray()).ravel()

    sim_mal = sim_y == 1
    sim_ben = sim_y == 0
    cosine_rows = []
    for th in thresholds:
        hit = max_sims >= th
        cosine_rows.append({
            "threshold": th,
            "all_pct": _pct(int(hit.sum()), len(max_sims)),
            "all_count": int(hit.sum()),
            "malicious_pct": _pct(int(hit[sim_mal].sum()), int(sim_mal.sum())),
            "benign_pct": _pct(int(hit[sim_ben].sum()), int(sim_ben.sum())),
        })

    out: dict[str, object] = {
        "unique_train_templates": len(tr_skels),
        "unique_test_templates": len(set(te_skels)),
        "template_overlap": template_overlap,
        "cosine_near_duplicates": cosine_rows,
        "mean_max_cosine": round(float(max_sims.mean()), 4),
    }
    if sampled:
        out["cosine_sample_size"] = int(len(sim_q))
    return out


def run_custom_training(csv_path: Path, display_name: str, out_dir: Path) -> None:
    t0 = time.time()
    models_dir = out_dir / "models"
    out_dir.mkdir(parents=True, exist_ok=True)
    models_dir.mkdir(parents=True, exist_ok=True)

    # 1. Load & clean CSV
    _progress(0, "Reading & validating CSV", f"Opening {display_name}...")
    raw_rows, skipped_rows = _load_custom_csv(csv_path)

    _progress(9, "Cleaning & deduplicating", f"Auditing bias and deduplicating {len(raw_rows):,} rows...")
    bias_audit = analyze_dataset_bias(raw_rows)
    rows, dedup_stats = deduplicate_dataset(raw_rows)
    queries = [q for q, _ in rows]
    labels = np.asarray([y for _, y in rows], dtype=int)
    pos_count = int(labels.sum())
    neg_count = int(len(labels) - pos_count)

    if pos_count < 10 or neg_count < 10:
        raise ValueError(
            f"After deduplication, both classes need at least 10 rows (found {pos_count:,} malicious and {neg_count:,} benign)."
        )

    tr_idx, te_idx = train_test_split(
        np.arange(len(queries)), test_size=0.2, stratify=labels, random_state=RANDOM_STATE,
    )
    q_tr, y_tr = [queries[i] for i in tr_idx], labels[tr_idx]
    q_te, y_te = [queries[i] for i in te_idx], labels[te_idx]
    leakage = check_leakage(q_tr, q_te)
    if leakage["overlap_count"] != 0:
        raise RuntimeError(f"Unexpected train/test overlap after deduplication: {leakage['overlap_count']}")

    clean_stats = {
        "raw_rows": dedup_stats["raw_rows"],
        "unique_rows": dedup_stats["unique_rows"],
        "duplicates_removed": dedup_stats["duplicates_removed"],
        "label_conflicts_dropped": dedup_stats["label_conflicts_dropped"],
        "skipped_rows": skipped_rows,
        "train_size": len(q_tr),
        "test_size": len(q_te),
        "positive_rows": pos_count,
        "negative_rows": neg_count,
    }
    _progress(
        13,
        "Cleaning & deduplicating",
        f"{dedup_stats['unique_rows']:,} unique rows ({dedup_stats['duplicates_removed']:,} duplicates, {dedup_stats['label_conflicts_dropped']:,} conflicts removed) · 80/20 split ready",
        stats=clean_stats,
    )

    # Hard negatives added to training split/folds ONLY (never test!)
    te_norm_list = prepare_texts(q_te, True)
    te_norm_set = set(te_norm_list)
    all_hard_negs = generate_benign_http_params(HARD_NEGATIVE_COUNT, HARD_NEGATIVE_SEED)
    hard_negs = [h for h in all_hard_negs if normalize_query(h) not in te_norm_set]
    hn_filtered = len(all_hard_negs) - len(hard_negs)
    hn_norm = prepare_texts(hard_negs, True)
    hn_S = extract_structural_matrix(hard_negs) if hard_negs else np.zeros((0, len(STRUCTURAL_FEATURE_NAMES)), dtype=np.float32)
    hn_y = np.zeros(len(hard_negs), dtype=int)

    ext_overlap_hn = 0
    ext_csv = ROOT_DIR / "data" / "external_webinject2026_sqli.csv"
    if ext_csv.exists() and hn_norm:
        ext_norm_set = set(prepare_texts(pd.read_csv(ext_csv)["query"].astype(str).tolist(), True))
        ext_overlap_hn = len(set(hn_norm) & ext_norm_set)

    # 2. Vectorize & extract structural features
    _progress(15, "Extracting features", f"Fitting TF-IDF (word 1-2 + char_wb 3-5) on {len(q_tr):,} train rows...", stats=clean_stats)
    norm_all = prepare_texts(queries, True)
    q_tr_norm = [norm_all[i] for i in tr_idx]
    vectorizer = build_tfidf_vectorizer(min_df=2)
    X_tr = vectorizer.fit_transform(q_tr_norm + hn_norm)
    X_te = vectorizer.transform(te_norm_list)
    y_tr_aug = np.concatenate([y_tr, hn_y])

    S_all = _extract_structural_chunked(queries, 17, 22, "Extracting features")
    S_tr = np.vstack([S_all[tr_idx], hn_S]) if len(hn_S) > 0 else S_all[tr_idx]
    S_te = S_all[te_idx]

    ood_q = [q for q, _ in EXTERNAL_OOD_BENCHMARK]
    ood_y = np.asarray([y for _, y in EXTERNAL_OOD_BENCHMARK], dtype=int)
    ood_X = vectorizer.transform(prepare_texts(ood_q, True))
    ood_S = extract_structural_matrix(ood_q)
    latency_sample = q_te[: min(400, len(q_te))]

    # 3. Train all 5 models + per-model threshold tuning
    comparison, ood_rows, trained = [], [], {}
    ml_specs = _build_models(RANDOM_STATE)
    for idx, (m_id, name, label, _color, kind, est) in enumerate(ml_specs):
        _progress(22 + idx * 5, "Training models", f"Training {name} ({idx + 1}/5)...", stats=clean_stats)
        X_fit, X_eval, X_ood = (S_tr, S_te, ood_S) if kind == "structural" else (X_tr, X_te, ood_X)
        t_fit = time.perf_counter()
        est.fit(X_fit, y_tr_aug)
        train_s = round(time.perf_counter() - t_fit, 2)

        scores = est.predict_proba(X_eval)[:, 1]
        ev = evaluate_predictions(y_te, scores)
        path = models_dir / f"{m_id}.joblib"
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
            "id": m_id,
            "name": name,
            "type": label,
            "is_deployed": m_id == "logistic_regression",
            "train_seconds": train_s,
            "latency_ms": lat,
            "model_size_kb": _file_kb(path),
            **ev,
            "threshold_tuning": sweep_m,
            "recommended_threshold": best_f1_m,
            "high_recall_threshold": best_rec_m,
        })
        ood_ev = evaluate_predictions(ood_y, est.predict_proba(X_ood)[:, 1])
        ood_rows.append({"id": m_id, "name": name, **{k: ood_ev[k] for k in OOD_KEYS}})
        trained[m_id] = (est, ev, scores, lat, _file_kb(path))

    _progress(42, "Training models", "Evaluating Regex Baseline (5/5)...", stats=clean_stats)
    regex = RegexBaseline()
    regex_scores = np.asarray(regex.predict_proba(q_te), dtype=float)
    regex_sweep = threshold_sweep(y_te, regex_scores)
    regex_pool = [r for r in regex_sweep if r["fpr"] < 1.0] or regex_sweep
    comparison.append({
        "id": "regex_baseline",
        "name": "Regex Baseline",
        "type": "Non-ML (WAF Rules)",
        "is_deployed": False,
        "train_seconds": 0.0,
        "latency_ms": _measure_latency_ms(regex.predict_one, latency_sample),
        "model_size_kb": _file_kb(ROOT_DIR / "ml" / "baseline_regex.py"),
        **evaluate_predictions(y_te, regex_scores),
        "threshold_tuning": regex_sweep,
        "recommended_threshold": max(regex_pool, key=lambda r: (r["f1"], r["recall"], -r["fpr"])),
        "high_recall_threshold": max(regex_pool, key=lambda r: (r["recall"], r["f1"], -r["fpr"])),
    })
    r_ood = evaluate_predictions(ood_y, np.asarray(regex.predict_proba(ood_q), dtype=float))
    ood_rows.append({"id": "regex_baseline", "name": "Regex Baseline", **{k: r_ood[k] for k in OOD_KEYS}})

    vec_path = models_dir / "vectorizer.joblib"
    joblib.dump(vectorizer, vec_path, compress=3)
    vec_size_kb = _file_kb(vec_path)

    lr_model, lr_eval, lr_scores, lr_lat, lr_size_kb = trained["logistic_regression"]
    sweep = threshold_sweep(y_te, lr_scores)
    under_1 = [r for r in sweep if r["fpr"] < 1.0] or [sweep[3]]
    best_f1 = max(under_1, key=lambda r: (r["f1"], r["recall"], -r["fpr"]))
    best_rec = max(under_1, key=lambda r: (r["recall"], r["f1"]))

    # 4. 5-Fold Stratified Cross-Validation
    n_splits = min(5, pos_count, neg_count)
    skf = StratifiedKFold(n_splits=n_splits, shuffle=True, random_state=RANDOM_STATE)
    cv_raw = {name: {k: [] for k in CV_KEYS} for _, name, *_ in _build_models(RANDOM_STATE)}
    for fold_i, (fi_tr, fi_va) in enumerate(skf.split(np.zeros(len(labels)), labels)):
        _progress(
            44 + (fold_i / n_splits) * 18,
            "5-fold cross-validation",
            f"Running stratified fold {fold_i + 1}/{n_splits}...",
            stats=clean_stats,
        )
        fvec = build_tfidf_vectorizer(min_df=2)
        fX_tr = fvec.fit_transform([norm_all[i] for i in fi_tr] + hn_norm)
        fX_va = fvec.transform([norm_all[i] for i in fi_va])
        fS_tr = np.vstack([S_all[fi_tr], hn_S]) if len(hn_S) > 0 else S_all[fi_tr]
        fy_tr = np.concatenate([labels[fi_tr], hn_y])
        for _id, name, _lbl, _col, kind, est in _build_models(RANDOM_STATE + fold_i, rf_trees=80, xgb_trees=100):
            X_f_tr, X_f_va = (fS_tr, S_all[fi_va]) if kind == "structural" else (fX_tr, fX_va)
            est.fit(X_f_tr, fy_tr)
            res = evaluate_predictions(labels[fi_va], est.predict_proba(X_f_va)[:, 1])
            for k in CV_KEYS:
                cv_raw[name][k].append(res[k])
    cross_validation = {name: {k: _mean_std(v) for k, v in md.items()} for name, md in cv_raw.items()}

    # 5. Similarity audit
    _progress(63, "Near-duplicate & leakage audit", "Measuring template-skeleton overlap & TF-IDF cosine similarity...", stats=clean_stats)
    similarity_audit = _compute_similarity_audit_scalable(q_tr, q_te, y_te)

    # 6. Group-based evaluation (GroupShuffleSplit + GroupKFold)
    _progress(69, "Group-based evaluation", "Building template skeletons for disjoint group splits...", stats=clean_stats)
    groups = np.asarray([template_skeleton(q) for q in queries], dtype=object)
    unique_groups = int(len(set(groups.tolist())))
    group_evaluation = None
    if unique_groups >= 5:
        gss = GroupShuffleSplit(n_splits=1, test_size=0.2, random_state=RANDOM_STATE)
        g_tr_idx, g_te_idx = next(gss.split(np.zeros(len(labels)), labels, groups))
        g_q_te, g_y_te = [queries[i] for i in g_te_idx], labels[g_te_idx]

        g_vec = build_tfidf_vectorizer(min_df=2)
        g_X_tr = g_vec.fit_transform([norm_all[i] for i in g_tr_idx] + hn_norm)
        g_X_te = g_vec.transform([norm_all[i] for i in g_te_idx])
        g_S_tr = np.vstack([S_all[g_tr_idx], hn_S]) if len(hn_S) > 0 else S_all[g_tr_idx]
        g_S_te = S_all[g_te_idx]
        g_y_tr_aug = np.concatenate([labels[g_tr_idx], hn_y])

        group_shuffle_rows = []
        for m_id, name, _lbl, _col, kind, est in _build_models(RANDOM_STATE):
            X_f_tr, X_f_va = (g_S_tr, g_S_te) if kind == "structural" else (g_X_tr, g_X_te)
            est.fit(X_f_tr, g_y_tr_aug)
            ev = evaluate_predictions(g_y_te, est.predict_proba(X_f_va)[:, 1])
            group_shuffle_rows.append({"id": m_id, "name": name, **{k: ev[k] for k in HELD_KEYS}, "confusion_matrix": ev["confusion_matrix"]})
        g_regex_ev = evaluate_predictions(g_y_te, np.asarray(regex.predict_proba(g_q_te), dtype=float))
        group_shuffle_rows.append({"id": "regex_baseline", "name": "Regex Baseline", **{k: g_regex_ev[k] for k in HELD_KEYS}, "confusion_matrix": g_regex_ev["confusion_matrix"]})

        gn_splits = min(5, unique_groups)
        gkf = GroupKFold(n_splits=gn_splits)
        gcv_raw = {name: {k: [] for k in CV_KEYS} for _, name, *_ in _build_models(RANDOM_STATE)}
        for fold_i, (fi_tr, fi_va) in enumerate(gkf.split(np.zeros(len(labels)), labels, groups)):
            _progress(
                72 + (fold_i / gn_splits) * 12,
                "Group-based evaluation",
                f"Running GroupKFold {fold_i + 1}/{gn_splits}...",
                stats=clean_stats,
            )
            fvec = build_tfidf_vectorizer(min_df=2)
            fX_tr = fvec.fit_transform([norm_all[i] for i in fi_tr] + hn_norm)
            fX_va = fvec.transform([norm_all[i] for i in fi_va])
            fS_tr = np.vstack([S_all[fi_tr], hn_S]) if len(hn_S) > 0 else S_all[fi_tr]
            fy_tr = np.concatenate([labels[fi_tr], hn_y])
            for _id, name, _lbl, _col, kind, est in _build_models(RANDOM_STATE + 100 + fold_i, rf_trees=80, xgb_trees=100):
                X_f_tr, X_f_va = (fS_tr, S_all[fi_va]) if kind == "structural" else (fX_tr, fX_va)
                est.fit(X_f_tr, fy_tr)
                res = evaluate_predictions(labels[fi_va], est.predict_proba(X_f_va)[:, 1])
                for k in CV_KEYS:
                    gcv_raw[name][k].append(res[k])

        group_evaluation = {
            "grouping_method": "template_skeleton (quoted strings -> <S>, digits -> <N>)",
            "unique_groups": unique_groups,
            "group_shuffle_train_size": int(len(g_tr_idx)),
            "group_shuffle_test_size": int(len(g_te_idx)),
            "group_shuffle_overlap": 0,
            "shuffle_split": group_shuffle_rows,
            "group_kfold": {name: {k: _mean_std(v) for k, v in md.items()} for name, md in gcv_raw.items()},
        }

    # 7. Normalization Ablation Study
    _progress(85, "Ablation & OOD benchmark", "Running normalization ablation on Logistic Regression...", stats=clean_stats)
    raw_vec = build_tfidf_vectorizer(min_df=2)
    raw_lr = LogisticRegression(C=5.0, max_iter=1000, class_weight="balanced", solver="lbfgs", random_state=RANDOM_STATE)
    raw_lr.fit(raw_vec.fit_transform(prepare_texts(q_tr + hard_negs, False)), y_tr_aug)
    raw_held = evaluate_predictions(y_te, raw_lr.predict_proba(raw_vec.transform(prepare_texts(q_te, False)))[:, 1])
    ablation = {
        "raw": {"held_out": {k: raw_held[k] for k in HELD_KEYS}, "obfuscation": _eval_obfuscation(raw_vec, raw_lr, False)},
        "normalized": {"held_out": {k: lr_eval[k] for k in HELD_KEYS}, "obfuscation": _eval_obfuscation(vectorizer, lr_model, True)},
        "obfuscation_samples": len(OBFUSCATION_BENCHMARK),
    }

    # 8. External benchmarks matrix using the freshly trained 5 models
    full_train_norm = set(norm_all)
    bundle = {
        "vectorizer": vectorizer,
        "feature_names": get_feature_names(vectorizer),
        "models": {
            "logistic_regression": trained["logistic_regression"][0],
            "complement_nb": trained["complement_nb"][0],
            "random_forest": trained["random_forest"][0],
            "xgboost": trained["xgboost"][0],
            "regex_baseline": regex,
        },
    }

    def _ext_prog(done: int, total: int, label: str) -> None:
        _progress(90 + (done / max(1, total)) * 8, "External benchmark matrix", label, stats=clean_stats)

    ext_payload = evaluate_external_benchmarks(
        bundle=bundle,
        train_norm=full_train_norm,
        dataset_label=display_name,
        on_progress=_ext_prog,
    )

    # 9. Save metrics.json, external_benchmarks.json, train_norm.joblib, thesis_tables.md
    _progress(98, "Saving artifacts", "Writing model metrics and external benchmark matrix...", stats=clean_stats)
    metrics: dict = {
        "generated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "python_version": f"{sys.version_info.major}.{sys.version_info.minor}.{sys.version_info.micro}",
        "sklearn_version": sklearn.__version__,
        "engine_note": f"Standard scikit-learn {sklearn.__version__} + XGBoost ML engine (joblib artifacts): Logistic Regression, Complement NB, Random Forest (structural), XGBoost (sparse TF-IDF hist), and Regex Baseline.",
        "attack_type_note": "Post-detection rule tagging (Regex), NOT multi-class ML.",
        "hard_negative_augmentation": {
            "generator": "ml/hard_negatives.py (domain-general benign HTTP parameters)",
            "count": len(hard_negs),
            "filtered_overlap_with_test": hn_filtered,
            "seed": HARD_NEGATIVE_SEED,
            "applied_to": "training splits/folds ONLY (0 in held-out test/validation)",
            "external_overlap": ext_overlap_hn,
        },
        "model": "LogisticRegression",
        "model_params": {
            "solver": "lbfgs",
            "C": 5.0,
            "max_iter": 1000,
            "class_weight": "balanced",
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
            "file": display_name,
            "is_custom": True,
            **dedup_stats,
            "skipped_rows": skipped_rows,
            "positive_rows": pos_count,
            "negative_rows": neg_count,
            "train_size": len(q_tr),
            "train_size_with_hard_negatives": int(len(y_tr_aug)),
            "test_size": len(q_te),
            "leakage_overlap": leakage["overlap_count"],
            "bias_audit": bias_audit,
        },
        "headline": {**{k: lr_eval[k] for k in HELD_KEYS}, "latency_ms": lr_lat, "model_size_kb": lr_size_kb},
        "experiment_1": {**lr_eval, "train_size": len(q_tr), "test_size": len(q_te)},
        "comparison": comparison,
        "cross_validation": cross_validation,
        "similarity_audit": similarity_audit,
        "threshold_tuning": sweep,
        "recommended_threshold": best_f1,
        "high_recall_threshold": best_rec,
        "ablation": ablation,
        "ood_benchmark": {
            "samples": len(EXTERNAL_OOD_BENCHMARK),
            "note": "Curated out-of-distribution stress benchmark (30 SQLi + 30 benign; not a second Kaggle corpus).",
            "models": ood_rows,
        },
        "figures": [],
    }
    if group_evaluation is not None:
        metrics["group_evaluation"] = group_evaluation

    (out_dir / "metrics.json").write_text(json.dumps(metrics, indent=2), encoding="utf-8")
    (out_dir / "external_benchmarks.json").write_text(
        json.dumps(ext_payload, indent=2, ensure_ascii=False), encoding="utf-8",
    )
    joblib.dump(full_train_norm, out_dir / "train_norm.joblib", compress=3)

    if group_evaluation is not None:
        try:
            # Render thesis tables into staging directory
            import ml.train_model as tm
            orig_tables = tm.TABLES_PATH
            tm.TABLES_PATH = out_dir / "thesis_tables.md"
            try:
                _write_thesis_tables(metrics)
            finally:
                tm.TABLES_PATH = orig_tables
        except Exception:
            pass

    elapsed_s = round(time.time() - t0, 1)
    _emit({
        "type": "done",
        "pct": 100,
        "stage": "Complete",
        "detail": f"Trained all 5 models on {display_name} ({dedup_stats['unique_rows']:,} unique rows) in {elapsed_s}s.",
        "elapsed_seconds": elapsed_s,
        "stats": clean_stats,
    })


def main() -> None:
    parser = argparse.ArgumentParser(description="Train SQL-Sniffer models on a custom CSV dataset.")
    parser.add_argument("--csv", required=True, help="Path to uploaded labeled CSV file")
    parser.add_argument("--display-name", required=True, help="Sanitized dataset filename for UI provenance")
    parser.add_argument("--out-dir", required=True, help="Staging artifact directory")
    args = parser.parse_args()

    try:
        run_custom_training(Path(args.csv), args.display_name, Path(args.out_dir))
    except Exception as exc:
        _emit({"type": "error", "detail": str(exc)})
        sys.exit(1)


if __name__ == "__main__":
    main()
