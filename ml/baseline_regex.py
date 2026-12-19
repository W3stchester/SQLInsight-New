"""Classic Regex / WAF rule-based SQLi baseline and post-detection tagging.

IMPORTANT (for thesis clarity):
  1. `RegexBaseline` is the NON-ML baseline used solely to compare classical
     WAF rules against scikit-learn ML models on the same unseen held-out test set.
  2. `tag_attack_type` is **post-detection rule tagging** — it assigns a
     human-readable attack category AFTER the binary ML model flags a query as
     malicious. It is NOT a multi-class ML classifier.
"""
from __future__ import annotations

import re

# Post-detection rule tags (descriptive only; never decides the ML verdict).
ATTACK_TYPE_RULES: list[tuple[str, re.Pattern[str]]] = [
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

# Classic WAF signature set used as the non-ML comparison baseline.
BASELINE_RULES: list[tuple[str, re.Pattern[str]]] = [
    ("tautology_num", re.compile(r"(\bor\b|\band\b)\s+['\"]?\d+['\"]?\s*=\s*['\"]?\d+", re.I)),
    ("tautology_str", re.compile(r"['\"]\s*(\bor\b|\band\b)\s+['\"]?\w+['\"]?\s*=\s*['\"]?\w+", re.I)),
    ("union_select", re.compile(r"\bunion\b(\s+all)?\s+select\b", re.I)),
    ("stacked_query", re.compile(r";\s*(drop|delete|insert|update|alter|create|truncate|exec)\b", re.I)),
    ("time_blind_fn", re.compile(r"\b(sleep|pg_sleep|benchmark)\s*\(", re.I)),
    ("waitfor_delay", re.compile(r"\bwaitfor\s+delay\b", re.I)),
    ("schema_or_error", re.compile(r"\b(information_schema|xp_cmdshell|sp_executesql|extractvalue|updatexml)\b", re.I)),
    ("sql_comment", re.compile(r"(--|#|/\*)", re.I)),
]


def tag_attack_type(query: str) -> str:
    """Post-detection rule-based tag (not multi-class ML)."""
    for label, pattern in ATTACK_TYPE_RULES:
        if pattern.search(query):
            return label
    return "Generic / Obfuscated"


class RegexBaseline:
    """Simple signature-based WAF baseline classifier."""

    name = "Regex Baseline"

    def matched_rules(self, query: str) -> list[str]:
        if not query:
            return []
        return [label for label, pattern in BASELINE_RULES if pattern.search(query)]

    def predict_one(self, query: str) -> int:
        return 1 if self.matched_rules(query) else 0

    def predict_proba(self, queries: list[str]) -> list[float]:
        # Hard binary decisions represented as 0.0 / 1.0 for uniform evaluation.
        return [float(self.predict_one(q)) for q in queries]
