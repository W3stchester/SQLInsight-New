"""Query normalization & obfuscation detection helpers for SQL-Sniffer.

Used in the Ablation Study (Raw vs. Normalized) and during live inference:
  1. Iterative URL-decoding (handles single and double percent-encoding)
  2. Decoding printable hex string literals (e.g. 0x61646d696e -> admin)
  3. Decoding SQL CHAR(...) numeric sequences (e.g. CHAR(65,68) -> AD)
  4. Collapsing inline block comments (e.g. UN/**/ION -> UNION)
  5. Collapsing repeated whitespace and lowercasing
"""
from __future__ import annotations

import re
from urllib.parse import unquote

_HEX_LITERAL_RE = re.compile(r"\b0x([0-9a-fA-F]{4,})\b")
_CHAR_FUNC_RE = re.compile(r"\bchar\s*\(\s*(\d+(?:\s*,\s*\d+){1,32})\s*\)", re.I)
_INLINE_COMMENT_RE = re.compile(r"/\*.*?\*/", re.S)
_WHITESPACE_RE = re.compile(r"\s+")
_PERCENT_ENC_RE = re.compile(r"%[0-9a-fA-F]{2}")
_MIXED_SQL_KEYWORD_RE = re.compile(
    r"\b(select|union|insert|update|delete|drop|where|from|sleep|order|group|having|or|and)\b",
    re.I,
)


def _decode_hex_literal(match: re.Match[str]) -> str:
    hex_str = match.group(1)
    if len(hex_str) % 2 != 0:
        return match.group(0)
    try:
        decoded = bytes.fromhex(hex_str).decode("latin-1")
    except ValueError:
        return match.group(0)
    if all(32 <= ord(ch) < 127 for ch in decoded):
        return f" {decoded} "
    return match.group(0)


def _decode_char_func(match: re.Match[str]) -> str:
    nums = [int(x.strip()) for x in match.group(1).split(",")]
    if all(32 <= n < 127 for n in nums):
        return " " + "".join(chr(n) for n in nums) + " "
    return match.group(0)


def _has_mixed_case_keyword(text: str) -> bool:
    for match in _MIXED_SQL_KEYWORD_RE.finditer(text):
        word = match.group(0)
        if not word.islower() and not word.isupper():
            return True
    return False


def has_unclosed_comment(raw: str) -> bool:
    """Return True when /* appears without a matching closing */ (never stripped to EOF)."""
    if not raw or "/*" not in raw:
        return False
    without_closed = _INLINE_COMMENT_RE.sub("", raw)
    return "/*" in without_closed


def is_high_noise_input(raw: str) -> bool:
    """Flag unusually long, punctuation-heavy inputs where symbol tokens can inflate risk."""
    if not raw:
        return False
    s = raw.strip()
    if len(s) < 60:
        return False
    non_space = [ch for ch in s if not ch.isspace()]
    if not non_space:
        return False
    special = sum(1 for ch in non_space if not ch.isalnum())
    return (special / len(non_space)) >= 0.35


def analyze_obfuscation(raw: str) -> list[str]:
    """Return human-readable obfuscation tags found in the raw input."""
    flags: list[str] = []
    if _PERCENT_ENC_RE.search(raw):
        flags.append("url_encoded")
    if _INLINE_COMMENT_RE.search(raw):
        flags.append("inline_comment")
    if has_unclosed_comment(raw):
        flags.append("unclosed_comment")
    if _HEX_LITERAL_RE.search(raw):
        flags.append("hex_literal")
    if _CHAR_FUNC_RE.search(raw):
        flags.append("char_encoding")
    if "\t" in raw or "\n" in raw or "\r" in raw or "  " in raw:
        flags.append("whitespace_obfuscation")
    if _has_mixed_case_keyword(raw):
        flags.append("mixed_case")
    if is_high_noise_input(raw):
        flags.append("high_noise")
    return flags


_SPLIT_SQL_KEYWORDS = frozenset({
    "select", "union", "insert", "update", "delete", "drop", "alter", "create",
    "where", "from", "table", "sleep", "benchmark", "waitfor", "delay", "exec",
    "having", "order", "group", "limit", "admin", "and", "or", "concat", "cast",
})


def _collapse_inline_comment(match: re.Match[str]) -> str:
    left, right = match.group(1), match.group(2)
    joined = (left + right).lower()
    if joined in _SPLIT_SQL_KEYWORDS or (left.isdigit() and right.isdigit()):
        return left + right
    return f"{left} {right}"


_BETWEEN_TOKENS_COMMENT_RE = re.compile(r"([A-Za-z0-9_]+)/\*.*?\*/([A-Za-z0-9_]+)", re.S)


def normalize_query(query: str | None) -> str:
    """Normalize SQLi evasion techniques while keeping SQL syntax tokens."""
    if not query:
        return ""
    text = str(query)

    # Up to 2 passes handles double URL-encoding like %2527 -> %27 -> '
    for _ in range(2):
        decoded = unquote(text)
        if decoded == text:
            break
        text = decoded

    # Collapse inline block comments that split a SQL keyword (UN/**/ION -> UNION)
    # or numeric literal (47/*noise*/19 -> 4719); otherwise keep a single space (OR/**/1 -> OR 1).
    for _ in range(3):
        updated = _BETWEEN_TOKENS_COMMENT_RE.sub(_collapse_inline_comment, text)
        if updated == text:
            break
        text = updated
    text = _INLINE_COMMENT_RE.sub(" ", text)

    # Decode printable hex literals and CHAR(...) sequences
    text = _HEX_LITERAL_RE.sub(_decode_hex_literal, text)
    text = _CHAR_FUNC_RE.sub(_decode_char_func, text)

    # Normalize tabs/newlines/multiple spaces and lowercase
    text = _WHITESPACE_RE.sub(" ", text).strip().lower()
    return text
