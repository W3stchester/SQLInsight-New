"""Preprocessing, deduplication, leakage control & feature extraction for SQL-Sniffer.

Pure Python 3.11 implementation with zero external ML dependencies:
  * Deduplication     : Removes duplicate normalized queries; drops label conflicts.
  * Leakage Control   : Verifies 0 overlap between train and test normalized queries.
  * Sparse Features   : SQL-aware word 1-2 grams + char_wb 3-5 grams (log-TF weights).
  * Structural Vector : Compact 22-feature numeric vector for Random Forest.
"""
from __future__ import annotations

import csv
import math
import re
from collections import Counter
from pathlib import Path

from ml.normalize import analyze_obfuscation, normalize_query

SQL_TOKEN_PATTERN = re.compile(r"\b\w+\b|[^\w\s]", re.UNICODE)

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
    """Load a {Query, Label} CSV robustly (handles non-UTF-8 bytes & multiline quotes)."""
    rows: list[tuple[str, int]] = []
    with open(path, "r", encoding="utf-8", errors="replace", newline="") as f:
        reader = csv.reader(f)
        header = next(reader, None)
        if not header:
            return rows
        cols = {c.lower().strip(): i for i, c in enumerate(header)}
        q_idx = cols.get("query", 0)
        l_idx = cols.get("label", len(header) - 1)

        for raw_row in reader:
            if len(raw_row) <= max(q_idx, l_idx):
                continue
            query = raw_row[q_idx]
            if not query or not query.strip():
                continue
            try:
                label = int(float(raw_row[l_idx].strip()))
            except ValueError:
                continue
            if label in (0, 1):
                rows.append((query, label))
    return rows


def deduplicate_dataset(rows: list[tuple[str, int]]) -> tuple[list[tuple[str, int]], dict[str, int]]:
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
        label = next(iter(label_set))
        deduped.append((first_raw[key], label))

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
    overlap = train_keys & test_keys
    return {
        "train_unique": len(train_keys),
        "test_unique": len(test_keys),
        "overlap_count": len(overlap),
    }


def _shannon_entropy(text: str) -> float:
    if not text:
        return 0.0
    counts = Counter(text)
    length = len(text)
    ent = 0.0
    for cnt in counts.values():
        p = cnt / length
        ent -= p * math.log2(p)
    return ent


def extract_features(query: str, use_normalization: bool = True) -> dict[str, float]:
    """Extract SQL-aware word 1-2 grams and char_wb 3-5 grams with log-TF weights."""
    s = normalize_query(query) if use_normalization else ("" if query is None else str(query)).lower()
    counts: Counter[str] = Counter()

    tokens = SQL_TOKEN_PATTERN.findall(s)
    num_tokens = len(tokens)
    for i, tok in enumerate(tokens):
        counts[f"w:{tok}"] += 1
        if i + 1 < num_tokens:
            counts[f"b:{tok} {tokens[i + 1]}"] += 1

    for word in s.split():
        padded = f" {word} "
        length = len(padded)
        for n in (3, 4, 5):
            if length < n:
                continue
            for k in range(length - n + 1):
                counts[f"c:{padded[k : k + n]}"] += 1

    return {feat: 1.0 + math.log(cnt) for feat, cnt in counts.items()}


def extract_structural_features(query: str) -> list[float]:
    """Extract 22 compact numeric features tailored for tree-based Random Forest."""
    raw = "" if query is None else str(query)
    norm = normalize_query(raw)
    length = max(1, len(norm))
    tokens = SQL_TOKEN_PATTERN.findall(norm)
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


class FeatureVectorizer:
    """Log-TF vectorizer with min_df filtering (shared across train/test/CV)."""

    def __init__(self, min_df: int = 2, use_normalization: bool = True) -> None:
        self.min_df = min_df
        self.use_normalization = use_normalization
        self.vocab: dict[str, int] = {}

    def fit_transform(self, queries: list[str]) -> list[list[tuple[int, float]]]:
        doc_freq: Counter[str] = Counter()
        extracted: list[dict[str, float]] = []
        for q in queries:
            feats = extract_features(q, use_normalization=self.use_normalization)
            extracted.append(feats)
            for feat in feats:
                doc_freq[feat] += 1

        self.vocab = {}
        idx = 0
        for feat, df in doc_freq.items():
            if df >= self.min_df:
                self.vocab[feat] = idx
                idx += 1

        return [
            [(self.vocab[f], v) for f, v in feats.items() if f in self.vocab]
            for feats in extracted
        ]

    def transform(self, queries: list[str]) -> list[list[tuple[int, float]]]:
        return [
            [
                (self.vocab[f], v)
                for f, v in extract_features(q, use_normalization=self.use_normalization).items()
                if f in self.vocab
            ]
            for q in queries
        ]
