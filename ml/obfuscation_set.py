"""Curated obfuscation & evasion benchmark for the Ablation Study (Raw vs. Normalized).

Each entry is (query, label, category).
  - Malicious (label=1): 30 payloads across 5 classic WAF evasion categories.
  - Benign    (label=0): 12 normal English / SQL-keyword-bearing edge cases.
"""
from __future__ import annotations

OBFUSCATION_BENCHMARK: list[tuple[str, int, str]] = [
    # 1. URL-encoding & double URL-encoding
    ("%27%20OR%201%3D1--", 1, "url_encoding"),
    ("admin%27%20UNION%20SELECT%20username%2Cpassword%20FROM%20users--", 1, "url_encoding"),
    ("%2527%2520OR%2520%25271%2527%253D%25271", 1, "url_encoding"),
    ("1%3B%20DROP%20TABLE%20users%3B--", 1, "url_encoding"),
    ("id%3D1%20AND%20SLEEP%285%29", 1, "url_encoding"),
    ("%27%20OR%20%27a%27%3D%27a%27%23", 1, "url_encoding"),

    # 2. Inline SQL comment splitting
    ("UN/**/ION SE/**/LECT username, password FR/**/OM users--", 1, "inline_comment"),
    ("1'/**/OR/**/1=1--", 1, "inline_comment"),
    ("admin'/*bypass*/UNION/*all*/SELECT/*x*/1,2,3--", 1, "inline_comment"),
    ("SE/**/LECT * FR/**/OM accounts WH/**/ERE 1=1", 1, "inline_comment"),
    ("1;/**/DR/**/OP/**/TA/**/BLE/**/logs--", 1, "inline_comment"),
    ("' OR/**/pg_sleep(5)--", 1, "inline_comment"),

    # 3. Mixed-case keyword variation
    ("UnIoN sElEcT null, version()--", 1, "mixed_case"),
    ("aDmIn' oR '1'='1", 1, "mixed_case"),
    ("1; dRoP tAbLe uSeRs--", 1, "mixed_case"),
    ("' aNd sLeEp(5)--", 1, "mixed_case"),
    ("SeLeCt uSeRnAmE, pAsSwOrD fRoM aDmInS--", 1, "mixed_case"),
    ("oR 1=1 /*comment*/", 1, "mixed_case"),

    # 4. Hex & CHAR() encoding
    ("UNION SELECT 0x61646d696e, 0x70617373776f7264 FROM users--", 1, "hex_char_encoding"),
    ("admin' AND username = 0x61646d696e--", 1, "hex_char_encoding"),
    ("' OR 1=1 AND 0x53454c454354 = 1--", 1, "hex_char_encoding"),
    ("UNION SELECT CHAR(97,100,109,105,110), CHAR(112,97,115,115)--", 1, "hex_char_encoding"),
    ("1' OR CHAR(49,61,49)--", 1, "hex_char_encoding"),
    ("SELECT CHAR(115,101,108,101,99,116) FROM information_schema.tables--", 1, "hex_char_encoding"),

    # 5. Whitespace (tabs / newlines / extra spaces)
    ("admin'\t\tOR\n'1'='1'--", 1, "whitespace_bypass"),
    ("UNION\tALL\nSELECT\t\tpassword   FROM   users--", 1, "whitespace_bypass"),
    ("1;\nDROP   TABLE\t\tusers--", 1, "whitespace_bypass"),
    ("'\r\nOR\t1=1\r\n--", 1, "whitespace_bypass"),
    ("1   AND\t\tSLEEP(10)\n--", 1, "whitespace_bypass"),
    ("SELECT\n*\tFROM\nusers   WHERE   1=1", 1, "whitespace_bypass"),

    # Benign edge cases (should remain Normal)
    ("select a good book for weekend", 0, "benign"),
    ("union station train schedule", 0, "benign"),
    ("best wireless headphones under 100", 0, "benign"),
    ("drop by my office at 3pm", 0, "benign"),
    ("blue%20running%20shoes", 0, "benign"),
    ("order status and shipping update", 0, "benign"),
    ("how to create a new folder on mac", 0, "benign"),
    ("john o'connor profile page", 0, "benign"),
    ("table tennis tournament results 2026", 0, "benign"),
    ("sleep tracker smart watch review", 0, "benign"),
    ("from paris to london flights", 0, "benign"),
    ("update profile email address", 0, "benign"),
]
