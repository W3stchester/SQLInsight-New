"""Uvicorn entry point for SQL-Sniffer FastAPI backend.

Why this tiny wrapper exists:
    Older uvicorn releases (e.g. 0.17.6 in Debian Bookworm) reply with
    `400 Unsupported upgrade request.` whenever a reverse proxy forwards
    `Connection: Upgrade` with a non-WebSocket token such as `h2c` or without
    an `Upgrade` header. Per RFC 9110 §7.8, unsupported upgrade tokens should
    be ignored so normal HTTP/1.1 requests continue as usual.

Run:
    python3 -m backend.server
"""
from __future__ import annotations

import importlib.util
import os
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any

_REQUIRED_APT = [
    ("h11", "python3-h11"),
    ("uvicorn", "python3-uvicorn"),
    ("fastapi", "python3-fastapi"),
    ("pydantic", "python3-pydantic"),
    ("sqlalchemy", "python3-sqlalchemy"),
    ("pandas", "python3-pandas"),
    ("sklearn", "python3-sklearn"),
    ("numpy", "python3-numpy"),
    ("scipy", "python3-scipy"),
    ("joblib", "python3-joblib"),
    ("multipart", "python3-multipart"),
    ("httpx", "python3-httpx"),
    ("cryptography", "python3-cryptography"),
    ("xgboost", "xgboost"),
]


def _ensure_runtime_deps() -> None:
    """Install missing Python backend dependencies automatically on a fresh container."""
    missing = [pkg for mod, pkg in _REQUIRED_APT if importlib.util.find_spec(mod) is None]
    if not missing:
        return

    print(f"[SQL-Sniffer] Missing Python packages ({', '.join(missing)}); installing...", flush=True)
    env = {**os.environ, "DEBIAN_FRONTEND": "noninteractive"}
    if shutil.which("apt-get") and os.geteuid() == 0:
        subprocess.run(["apt-get", "update", "-qq"], env=env, check=False)
        subprocess.run(
            ["apt-get", "install", "-y", "--no-install-recommends", *missing],
            env=env,
            check=True,
        )
        importlib.invalidate_caches()
        return

    req_file = Path(__file__).resolve().parents[1] / "requirements.txt"
    if importlib.util.find_spec("pip") is not None and req_file.exists():
        subprocess.run(
            [sys.executable, "-m", "pip", "install", "--no-cache-dir", "-r", str(req_file)],
            check=True,
        )
        importlib.invalidate_caches()
        return

    raise RuntimeError(
        f"Missing Python packages: {', '.join(missing)}. Install via `pip install -r requirements.txt`."
    )


_ensure_runtime_deps()

import h11  # noqa: E402
import uvicorn  # noqa: E402
from uvicorn.protocols.http.h11_impl import H11Protocol  # noqa: E402


def _strip_non_ws_upgrade(event: h11.Request) -> h11.Request:
    """Drop unsupported Upgrade headers / tokens while keeping WebSocket intact."""
    upgrade_val: bytes | None = None
    for name, value in event.headers:
        if name.lower() == b"upgrade":
            upgrade_val = value.strip().lower()
            break
    if upgrade_val == b"websocket":
        return event

    new_headers: list[tuple[bytes, bytes]] = []
    changed = False
    for name, value in event.headers:
        lname = name.lower()
        if lname == b"upgrade":
            changed = True
            continue
        if lname == b"connection":
            tokens = [t.strip() for t in value.split(b",") if t.strip()]
            kept = [t for t in tokens if t.lower() != b"upgrade"]
            if len(kept) != len(tokens):
                changed = True
                if kept:
                    new_headers.append((name, b", ".join(kept)))
                continue
        new_headers.append((name, value))

    if not changed:
        return event
    return h11.Request(
        method=event.method,
        target=event.target,
        headers=new_headers,
        http_version=event.http_version,
    )


class _SafeH11Connection:
    """Transparent proxy around h11.Connection that normalizes upgrade headers."""

    def __init__(self, conn: h11.Connection) -> None:
        self._conn = conn

    def next_event(self) -> Any:
        event = self._conn.next_event()
        if isinstance(event, h11.Request):
            return _strip_non_ws_upgrade(event)
        return event

    def __getattr__(self, name: str) -> Any:
        return getattr(self._conn, name)


class SafeH11Protocol(H11Protocol):
    """H11Protocol that serves HTTP normally on unsupported Upgrade headers."""

    def __init__(self, *args: Any, **kwargs: Any) -> None:
        super().__init__(*args, **kwargs)
        self.conn = _SafeH11Connection(self.conn)


def _load_dotenv() -> None:
    """Load simple KEY=VALUE entries from project .env without overriding real env vars."""
    env_path = Path(__file__).resolve().parents[1] / ".env"
    if not env_path.is_file():
        return
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        if key and value:
            os.environ.setdefault(key, value)


def main() -> None:
    import argparse

    _load_dotenv()
    parser = argparse.ArgumentParser(add_help=False)
    parser.add_argument("--host", default=os.environ.get("HOST", "127.0.0.1"))
    parser.add_argument("--port", type=int, default=int(os.environ.get("PORT", "3000")))
    args, _ = parser.parse_known_args()
    config = uvicorn.Config(
        "backend.main:app",
        host=args.host,
        port=args.port,
        http=SafeH11Protocol,
        proxy_headers=True,
        forwarded_allow_ips="*",
    )
    server = uvicorn.Server(config)
    server.run()


if __name__ == "__main__":
    main()
