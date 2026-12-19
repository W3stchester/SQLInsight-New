"""Preprocessing, deduplication, leakage control & scikit-learn feature builders.

Uses standard scientific Python libraries (pandas, numpy, scikit-learn):
  * Dataset loading   : pandas.read_csv with robust fallback handling.
  * Deduplication     : Removes duplicate normalized queries; drops label conflicts.
  * Leakage control   : Verifies 0 normalized-query overlap between train and test.
  * Text features     : FeatureUnion of SQL-aware word (1-2) + char_wb (3-5) TfidfVectorizer.
  * Structural vector : Compact 22-feature NumPy vector for RandomForestClassifier.
"""
from __future__ import annotations

import math
import re
from collections import Counter
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.pipeline import FeatureUnion

from ml.normalize import analyze_obfuscation, normalize_query

SQL_TOKEN_PATTERN = r"\b\w+\b|[^\w\s]"
_SQL_TOKEN_RE = re.compile(SQL_TOKEN_PATTERN, re.UNICODE)

SQL_KEYWORDS = (
    "select", "union", "insert", "update", "delete", "drop", "alter", "create",
    "where", "from", "and", "or", "having", "order", "group", "limit",
    "sleep", "benchmark", "waitfor", "delay", "exec", "xp_cmdshell",
    "information_schema", "char", "cast", "convert", "concat", "null",
    "table", "database", "version", "substring", "extractvalue", "updatexml",
)
_SQL_KW_SET = frozenset(SQL_KEYWORDS)
_TAUTOLOGY_RE = re.compile(r"(\bor\b|\band\b)\s+['\"]?\w+['\"]?\s*=\s*['\"]?\w+", re.I)
_UNION_SEL_RE = re.compile(r"\bunion\b(\s+all)?\s+select\b", re.I)
_STACKED_RE = re.compile(r";\s*(drop|insert|update|delete|create|alter|exec)\b", re.I)
_BLIND_RE = re.compile(r"\b(sleep|pg_sleep|waitfor\s+delay|benchmark)\b", re.I)
_SCHEMA_RE = re.compile(r"\b(information_schema|sys\.|all_tables|table_name|version\s*\()", re.I)
_COMMENT_RE = re.compile(r"(--|#|/\*|\*/)")

STRUCTURAL_FEATURE_NAMES: list[str] = [
    "length",
    "word_count",
    "entropy",
    "single_quote_cnt",
    "double_quote_cnt",
    "paren_cnt",
    "semicolon_cnt",
    "equals_cnt",
    "comment_cnt",
    "special_ratio",
    "digit_ratio",
    "sql_kw_count",
    "sql_kw_ratio",
    "has_tautology",
    "has_union_select",
    "has_stacked",
    "has_blind",
    "has_schema",
    "has_obfuscation",
    "operator_cnt",
    "comma_cnt",
    "avg_word_len",
]


def load_dataset(path: str | Path) -> list[tuple[str, int]]:
    """Load a {Query, Label} CSV with pandas and filter to valid binary labels."""
    df = pd.read_csv(path, encoding="utf-8", encoding_errors="replace")
    cols = {c.lower().strip(): c for c in df.columns}
    q_col = cols.get("query", df.columns[0])
    l_col = cols.get("label", df.columns[-1])

    rows: list[tuple[str, int]] = []
    for query, label in zip(df[q_col], df[l_col]):
        if pd.isna(query) or pd.isna(label):
            continue
        q_str = str(query)
        if not q_str.strip():
            continue
        try:
            y = int(float(label))
        except (TypeError, ValueError):
            continue
        if y in (0, 1):
            rows.append((q_str, y))
    return rows


def analyze_dataset_bias(rows: list[tuple[str, int]]) -> dict[str, int]:
    """Quantify known benign SQL-keyword bias in the source corpus."""
    benign_select = 0
    benign_union_select = 0
    benign_wp = 0
    for q, y in rows:
        if y != 0:
            continue
        ql = q.lower()
        if "select" in ql:
            benign_select += 1
        if "union select" in ql:
            benign_union_select += 1
        if "wp_" in ql:
            benign_wp += 1
    return {
        "benign_with_select": benign_select,
        "benign_with_union_select": benign_union_select,
        "benign_with_wp_prefix": benign_wp,
    }


def deduplicate_dataset(
    rows: list[tuple[str, int]],
) -> tuple[list[tuple[str, int]], dict[str, int]]:
    """Deduplicate by normalized query string; drop entries with conflicting labels."""
    grouped: dict[str, set[int]] = {}
    first_raw: dict[str, str] = {}

    for query, label in rows:
        key = normalize_query(query)
        if not key:
            continue
        if key not in grouped:
            grouped[key] = {label}
            first_raw[key] = query
        else:
            grouped[key].add(label)

    deduped: list[tuple[str, int]] = []
    conflicts = 0
    for key, label_set in grouped.items():
        if len(label_set) > 1:
            conflicts += 1
            continue
        deduped.append((first_raw[key], next(iter(label_set))))

    stats = {
        "raw_rows": len(rows),
        "unique_rows": len(deduped),
        "duplicates_removed": len(rows) - len(deduped) - conflicts,
        "label_conflicts_dropped": conflicts,
    }
    return deduped, stats


def check_leakage(train_queries: list[str], test_queries: list[str]) -> dict[str, int]:
    """Verify exact normalized-query overlap between train and test splits."""
    train_keys = {normalize_query(q) for q in train_queries}
    test_keys = {normalize_query(q) for q in test_queries}
    return {
        "train_unique": len(train_keys),
        "test_unique": len(test_keys),
        "overlap_count": len(train_keys & test_keys),
    }


def prepare_texts(queries: list[str], use_normalization: bool = True) -> list[str]:
    """Prepare queries for TfidfVectorizer (either normalized or raw lowercased)."""
    if use_normalization:
        return [normalize_query(q) for q in queries]
    return [("" if q is None else str(q)).lower() for q in queries]


def build_tfidf_vectorizer(min_df: int = 2) -> FeatureUnion:
    """Create the standard scikit-learn SQL-aware word + char_wb TF-IDF FeatureUnion."""
    word_vec = TfidfVectorizer(
        token_pattern=SQL_TOKEN_PATTERN,
        ngram_range=(1, 2),
        min_df=min_df,
        sublinear_tf=True,
        lowercase=False,
        dtype=np.float32,
    )
    char_vec = TfidfVectorizer(
        analyzer="char_wb",
        ngram_range=(3, 5),
        min_df=min_df,
        sublinear_tf=True,
        lowercase=False,
        dtype=np.float32,
    )
    return FeatureUnion([("word", word_vec), ("char", char_vec)])


def get_feature_names(vectorizer: FeatureUnion) -> list[str]:
    """Return human-readable prefixed feature names aligned with FeatureUnion columns."""
    names: list[str] = []
    for name, trans in vectorizer.transformer_list:
        prefix = "w:" if name == "word" else "c:"
        for term in trans.get_feature_names_out():
            if name == "word" and " " in term:
                names.append(f"b:{term}")
            else:
                names.append(f"{prefix}{term}")
    return names


def _shannon_entropy(text: str) -> float:
    if not text:
        return 0.0
    counts = Counter(text)
    length = len(text)
    return -sum((c / length) * math.log2(c / length) for c in counts.values())


def extract_structural_features(query: str) -> list[float]:
    """Extract 22 compact numeric SQL features for RandomForestClassifier."""
    raw = "" if query is None else str(query)
    norm = normalize_query(raw)
    length = max(1, len(norm))
    tokens = _SQL_TOKEN_RE.findall(norm)
    words = [t for t in tokens if t.isalnum()]
    word_count = len(words)

    single_q = norm.count("'")
    double_q = norm.count('"')
    parens = norm.count("(") + norm.count(")")
    semicolons = norm.count(";")
    equals = norm.count("=")
    comments = len(_COMMENT_RE.findall(norm))
    operators = sum(norm.count(op) for op in ("=", "<", ">", "+", "-", "*", "/", "|", "&"))
    commas = norm.count(",")
    special_cnt = sum(1 for ch in norm if not ch.isalnum() and not ch.isspace())
    digit_cnt = sum(1 for ch in norm if ch.isdigit())
    sql_kw_cnt = sum(1 for w in words if w in _SQL_KW_SET)
    avg_word_len = (sum(len(w) for w in words) / word_count) if word_count else 0.0

    return [
        float(len(norm)),
        float(word_count),
        _shannon_entropy(norm),
        float(single_q),
        float(double_q),
        float(parens),
        float(semicolons),
        float(equals),
        float(comments),
        special_cnt / length,
        digit_cnt / length,
        float(sql_kw_cnt),
        sql_kw_cnt / max(1, word_count),
        1.0 if _TAUTOLOGY_RE.search(norm) else 0.0,
        1.0 if _UNION_SEL_RE.search(norm) else 0.0,
        1.0 if _STACKED_RE.search(norm) else 0.0,
        1.0 if _BLIND_RE.search(norm) else 0.0,
        1.0 if _SCHEMA_RE.search(norm) else 0.0,
        1.0 if analyze_obfuscation(raw) else 0.0,
        float(operators),
        float(commas),
        avg_word_len,
    ]


def extract_structural_matrix(queries: list[str]) -> np.ndarray:
    """Return a 2D float32 NumPy matrix of structural SQL features."""
    return np.asarray([extract_structural_features(q) for q in queries], dtype=np.float32)
