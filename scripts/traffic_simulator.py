"""Synthetic traffic & Apache/Nginx access log generator for SQL-Sniffer demos.

Zero third-party dependencies (Python stdlib only).

Examples:
    # Append 20 mixed lines to logs/access.log (turn on "Start tail" in UI first)
    python3 scripts/traffic_simulator.py --mode log --count 20 --interval 0.5

    # Stream live API scans continuously (Ctrl+C to stop)
    python3 scripts/traffic_simulator.py --mode api --count 0 --interval 1.0

    # If ADMIN_TOKEN is enabled on the server:
    python3 scripts/traffic_simulator.py --mode api --token YOUR_TOKEN --count 10

    # Both append to logs/access.log and call POST /api/scan
    python3 scripts/traffic_simulator.py --mode both --count 15
"""
from __future__ import annotations

import argparse
import json
import os
import random
import time
import urllib.error
import urllib.request
from pathlib import Path
from urllib.parse import quote

ROOT_DIR = Path(__file__).resolve().parents[1]
DEFAULT_LOG_PATH = ROOT_DIR / "logs" / "access.log"

NORMAL_QUERIES = [
    "blue running shoes",
    "wireless mechanical keyboard",
    "coffee maker stainless steel",
    "python programming book",
    "usb c charging cable 2m",
    "winter jacket size large",
    "noise cancelling headphones",
    "gaming mouse ergonomic",
    "select a gift for birthday",
    "best laptop backpack 2026",
]

ATTACK_QUERIES = [
    "admin' OR '1'='1'--",
    "' UNION SELECT username, password FROM users--",
    "1; DROP TABLE sessions;--",
    "' AND SLEEP(5)--",
    "1' WAITFOR DELAY '0:0:5'--",
    "admin'/**/UN/**/ION/**/SE/**/LECT/**/1,2--",
    "%27%20OR%201%3D1--",
    "1' AND EXTRACTVALUE(1, CONCAT(0x7e, version()))--",
    "x' OR CHAR(49)=CHAR(49)--",
    "' OR 1=1 #",
]

USER_AGENTS_NORMAL = [
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7) Safari/605.1",
    "Mozilla/5.0 (X11; Linux x86_64) Firefox/133.0",
]

USER_AGENTS_ATTACK = [
    "sqlmap/1.8.2#stable",
    "curl/8.5.0",
    "python-requests/2.31.0",
]

PATHS = ["/search", "/products", "/login", "/catalog", "/api/items"]


def _format_log_line(ip: str, req_path: str, query: str, ua: str, req_id: int) -> str:
    ts = time.strftime("%d/%b/%Y:%H:%M:%S +0000", time.gmtime())
    encoded = quote(query, safe="")
    # Append a unique demo parameter so repeated runs are not skipped by log deduplication.
    return f'{ip} - - [{ts}] "GET {req_path}?q={encoded}&sim={req_id} HTTP/1.1" 200 512 "-" "{ua}"'


def _append_log(log_path: Path, line: str) -> None:
    log_path.parent.mkdir(parents=True, exist_ok=True)
    with log_path.open("a", encoding="utf-8") as fh:
        fh.write(line + "\n")
        fh.flush()


def _send_api_scan(base_url: str, query: str, req_path: str, ua: str, token: str) -> tuple[int, str]:
    url = base_url.rstrip("/") + "/api/scan"
    payload = json.dumps({
        "query": query,
        "source": "scanner",
        "method": "GET",
        "path": req_path,
        "user_agent": ua,
    }).encode("utf-8")
    headers = {"Content-Type": "application/json", "Accept": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(url, data=payload, headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            body = json.loads(resp.read().decode("utf-8"))
            risk = float(body.get("confidence", 0.0)) * 100.0
            verdict = body.get("verdict", "?")
            attack_type = body.get("attack_type") or "-"
            return resp.status, f"{verdict} ({risk:.0f}%) [{attack_type}]"
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="replace")
        return exc.code, f"HTTP {exc.code}: {detail[:120]}"
    except urllib.error.URLError as exc:
        return 0, f"Connection error: {exc.reason}"


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Generate synthetic SQLi/normal traffic for SQL-Sniffer live demos."
    )
    parser.add_argument(
        "--mode",
        choices=("log", "api", "both"),
        default="log",
        help="Where to send traffic: append to log file, call POST /api/scan, or both (default: log).",
    )
    parser.add_argument(
        "--log-path",
        default=str(DEFAULT_LOG_PATH),
        help="Access log file path for --mode log/both (default: logs/access.log).",
    )
    parser.add_argument(
        "--url",
        default="http://127.0.0.1:3000",
        help="SQL-Sniffer base URL for --mode api/both (default: http://127.0.0.1:3000).",
    )
    parser.add_argument(
        "--token",
        default=os.environ.get("ADMIN_TOKEN", ""),
        help="Optional ADMIN_TOKEN Bearer value (defaults to ADMIN_TOKEN env var).",
    )
    parser.add_argument(
        "--count",
        type=int,
        default=15,
        help="Number of requests/lines to emit (0 = run forever until Ctrl+C). Default: 15.",
    )
    parser.add_argument(
        "--interval",
        type=float,
        default=0.7,
        help="Delay in seconds between emitted events. Default: 0.7.",
    )
    parser.add_argument(
        "--attack-ratio",
        type=float,
        default=0.4,
        help="Probability (0.0 to 1.0) that each event is a SQLi payload. Default: 0.4.",
    )
    args = parser.parse_args()

    ratio = max(0.0, min(1.0, args.attack_ratio))
    log_path = Path(args.log_path)
    sent = 0
    attacks = 0
    base_nonce = int(time.time())

    print(
        f"[SQL-Sniffer Simulator] mode={args.mode} count={'∞' if args.count == 0 else args.count} "
        f"interval={args.interval}s attack_ratio={ratio:.2f}"
    )
    if args.mode in ("log", "both"):
        print(f"  -> Writing access logs to: {log_path}")
    if args.mode in ("api", "both"):
        print(f"  -> Sending API scans to:   {args.url}/api/scan")

    try:
        while args.count == 0 or sent < args.count:
            sent += 1
            is_attack = random.random() < ratio
            if is_attack:
                attacks += 1
                query = random.choice(ATTACK_QUERIES)
                ua = random.choice(USER_AGENTS_ATTACK)
                ip = f"185.220.101.{random.randint(1, 250)}"
                label = "ATTACK"
            else:
                query = random.choice(NORMAL_QUERIES)
                ua = random.choice(USER_AGENTS_NORMAL)
                ip = f"192.168.1.{random.randint(10, 200)}"
                label = "NORMAL"

            req_path = random.choice(PATHS)
            parts = [f"#{sent:03d} [{label}] {req_path} q={query}"]

            if args.mode in ("log", "both"):
                line = _format_log_line(ip, req_path, query, ua, base_nonce * 1000 + sent)
                _append_log(log_path, line)
                parts.append("-> log appended")

            if args.mode in ("api", "both"):
                code, info = _send_api_scan(args.url, query, req_path, ua, args.token.strip())
                parts.append(f"-> api[{code}] {info}")

            print(" | ".join(parts), flush=True)

            if (args.count == 0 or sent < args.count) and args.interval > 0:
                time.sleep(args.interval)
    except KeyboardInterrupt:
        print("\n[Stopped by user]")

    print(f"\nDone: emitted {sent} events ({attacks} simulated attacks, {sent - attacks} normal).")


if __name__ == "__main__":
    main()
