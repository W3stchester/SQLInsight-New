"""Domain-general synthetic benign HTTP parameter generator (hard negatives).

Why this exists:
    Modified_SQL_Dataset.csv's benign class consists mostly of plain English
    words and WordPress-style SQL queries, with very few benign URL/code/price/
    CLI/review parameters containing standalone punctuation ('1', '=', '#', '--',
    ')', quotes, percent-encoding). Linear and tree models trained solely on
    that corpus therefore assign inflated malicious weights to isolated tokens
    such as w:1 (+11.7), w:= (+11.5), and w:# (+9.7).

Scientific discipline:
    - All templates below are generic web/API parameter shapes written purely
      from domain knowledge — zero strings are copied from any external test set.
    - Training scripts append these ONLY to training splits/folds, NEVER to
      validation or held-out test splits.
    - Verified to have 0 exact normalized overlap with
      data/external_webinject2026_sqli.csv.
"""
from __future__ import annotations

import random

HARD_NEGATIVE_COUNT = 1200
HARD_NEGATIVE_SEED = 1337


def generate_benign_http_params(
    n: int = HARD_NEGATIVE_COUNT,
    seed: int = HARD_NEGATIVE_SEED,
) -> list[str]:
    """Return ``n`` deterministic benign HTTP/API parameter strings."""
    rng = random.Random(seed)
    words = [
        "order", "user", "product", "item", "report", "search", "filter", "category",
        "spring", "autumn", "invoice", "ticket", "summary", "profile", "account",
        "review", "feedback", "guide", "tutorial", "release", "update", "status",
        "london", "tokyo", "paris", "berlin", "tehran", "madrid", "coffee", "tea",
        "laptop", "camera", "sensor", "widget", "manual", "jacket", "shoes", "book",
        "alpha", "beta", "chart", "draft", "notes", "price", "color", "month",
    ]
    templates = [
        lambda: f"{rng.randint(0, 99)} ({rng.randint(1, 5)}) {rng.randint(1, 9)}-{rng.randint(2, 12)} {rng.randint(0, 5)}.{rng.randint(0, 9)}",
        lambda: f"v{rng.randint(1, 4)}.{rng.randint(0, 9)}.{rng.randint(0, 15)} ({rng.randint(2020, 2026)}-{rng.randint(1, 12):02d})",
        lambda: f"page={rng.randint(1, 50)}&limit={rng.choice([10, 20, 25, 50, 100])}&sort={rng.choice(['asc', 'desc'])}",
        lambda: f"width={rng.randint(100, 1920)} height={rng.randint(100, 1080)} ratio={rng.randint(1, 16)}/{rng.randint(1, 9)}",
        lambda: f"score={rng.randint(0, 100)}% (rank #{rng.randint(1, 500)}) [{rng.randint(1, 3)}]",
        lambda: f"#{rng.randint(1000, 9999)} - {rng.choice(words)} ({rng.randint(1, 10)} pcs) ${rng.randint(5, 400)}.{rng.randint(0, 99):02d}",
        lambda: f"diff --stat HEAD~{rng.randint(1, 9)} {rng.choice(words)}/{rng.choice(words)}.py",
        lambda: f"note: see section #{rng.randint(1, 20)} -- {rng.choice(words)} == {rng.randint(0, 10)}",
        lambda: f"{rng.choice(words)} {rng.choice(words)} -- {rng.randint(1, 9)}/2 == {rng.randint(0, 5)}%",
        lambda: f"if (count == {rng.randint(0, 10)}) return {rng.randint(0, 1)}; // {rng.choice(words)}",
        lambda: f"color:#{rng.randint(0x100, 0xfff):03x}; margin:{rng.randint(0, 24)}px ({rng.randint(1, 4)}px)",
        lambda: f"/{rng.choice(words)}/{rng.choice(words)}?id={rng.randint(1, 9999)}&tag={rng.choice(words)}#{rng.randint(1, 9)}",
        lambda: f"I can't believe {rng.choice(words)} '{rng.randint(2019, 2026)}' was 100% worth it (5/5)!",
        lambda: f"user's {rng.choice(words)} \"#{rng.randint(1, 99)}\" arrived on {rng.randint(1, 28)}/{rng.randint(1, 12)}/{rng.randint(2020, 2026)}",
        lambda: f"{rng.choice(words)}%20{rng.choice(words)}%20{rng.randint(1, 100)}%25%20off",
        lambda: f"price <= {rng.randint(10, 500)} and rating >= {rng.randint(1, 5)} ({rng.choice(words)})",
        lambda: f"please select {rng.randint(1, 5)} {rng.choice(words)} items from our {rng.choice(words)} catalog",
        lambda: f"where is my order #{rng.randint(1000, 9999)} ordered on 2026-{rng.randint(1, 12):02d}-{rng.randint(1, 28):02d}?",
        lambda: f"credit union branch #{rng.randint(1, 99)} hours: 08:30 - 17:00 (Mon-Fri)",
        lambda: f"drop off {rng.choice(words)} at {rng.choice(words)} desk ({rng.randint(1, 4)}pm - {rng.randint(5, 8)}pm)",
        lambda: f"level {rng.randint(1, 10)} | temp={rng.randint(-10, 45)}C | status=OK | err=0",
        lambda: f"[{rng.randint(2020, 2026)}-{rng.randint(1, 12):02d}-{rng.randint(1, 28):02d} {rng.randint(0, 23):02d}:{rng.randint(0, 59):02d}] INFO {rng.choice(words)} id={rng.randint(1, 999)}",
        lambda: f"\"{rng.choice(words)}\": {rng.randint(0, 99)}, \"ok\": true, \"delta\": +{rng.randint(1, 9)}",
        lambda: f"{rng.choice(words)} (1) + (2) = {rng.randint(2, 9)}; ref #{rng.randint(1, 50)}",
        lambda: f"<h1>{rng.choice(words).title()}</h1><p class=\"{rng.choice(words)}\">{rng.randint(1, 99)} items -- 100% ok</p>",
        lambda: f"const {rng.choice(words)} = (a, b) => a === b ? 1 : 0; // #{rng.randint(1, 9)}",
        lambda: f"SKU-{rng.randint(100, 999)} '{rng.randint(1, 9)}' x{rng.randint(1, 5)} [{rng.choice(words)}]",
        lambda: f"http://example.com/{rng.choice(words)}/{rng.randint(1, 99)}?q={rng.choice(words)}+1+2#sec{rng.randint(1, 9)}",
        lambda: f"faq: how to update '{rng.choice(words)}' from v{rng.randint(1, 3)} to v{rng.randint(4, 6)}?",
        lambda: f"{rng.choice(words)} '' \"{rng.randint(1, 9)}\" ({rng.randint(1, 3)}) -- {rng.randint(0, 9)}.{rng.randint(0, 9)} 1/2",
    ]
    return [templates[i % len(templates)]() for i in range(n)]
