"""Shared preprocessing & feature extraction for SQLInsight (pure Python 3.11).

Mirrors the W3stchester/SQLInsight feature pipeline without external packages:
  * Word features : SQL-aware tokenizer keeping punctuation (' " -- = ; ( ) ...)
                    producing unigrams and bigrams.
  * Char features : Character n-grams (3-5) within word boundaries (char_wb),
                    capturing syntactic injection fingerprints.
  * Filtering     : Document-frequency threshold + variance pruning.
"""
from __future__ import annotations

import csv
import math
import re
from collections import Counter
from pathlib import Path

# Words/identifiers OR any single non-word, non-space character (', ", -, =, ;, (, )...).
SQL_TOKEN_PATTERN = re.compile(r"\b\w+\b|[^\w\s]", re.UNICODE)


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


def extract_features(query: str) -> dict[str, float]:
    """Extract SQL-aware word 1-2 grams and char_wb 3-5 grams with log-TF weights."""
    s = ("" if query is None else str(query)).lower()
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


class FeatureVectorizer:
    """Count/log-TF vectorizer with min_df filtering (mirrors CountVectorizer + VarianceThreshold)."""

    def __init__(self, min_df: int = 2) -> None:
        self.min_df = min_df
        self.vocab: dict[str, int] = {}

    def fit_transform(self, queries: list[str]) -> list[list[tuple[int, float]]]:
        doc_freq: Counter[str] = Counter()
        extracted: list[dict[str, float]] = []
        for q in queries:
            feats = extract_features(q)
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
            [(self.vocab[f], v) for f, v in extract_features(q).items() if f in self.vocab]
            for q in queries
        ]
