"""Authenticated encryption helpers (Fernet) for secrets stored at rest in SQLite."""
from __future__ import annotations

import base64
import hashlib
import os
import threading
from pathlib import Path

from cryptography.fernet import Fernet, InvalidToken

RUNTIME_DIR = Path(__file__).resolve().parents[1] / "runtime"
KEY_FILE = RUNTIME_DIR / ".secret.key"
ENC_PREFIX = "enc::"

_lock = threading.Lock()
_cached_fernet: tuple[str, Fernet] | None = None


def _derive_fernet_key(secret: str) -> bytes:
    digest = hashlib.sha256(secret.encode("utf-8")).digest()
    return base64.urlsafe_b64encode(digest)


def _read_or_create_key_file() -> bytes:
    RUNTIME_DIR.mkdir(parents=True, exist_ok=True)
    if KEY_FILE.exists():
        raw = KEY_FILE.read_bytes().strip()
        if raw:
            return raw
    key = Fernet.generate_key()
    fd = os.open(str(KEY_FILE), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    try:
        os.write(fd, key)
    finally:
        os.close(fd)
    try:
        os.chmod(KEY_FILE, 0o600)
    except OSError:
        pass
    return key


def _get_fernet() -> Fernet:
    global _cached_fernet
    env_secret = (os.environ.get("SQL_SNIFFER_SECRET_KEY") or "").strip()
    cache_tag = f"env:{env_secret}" if env_secret else f"file:{KEY_FILE}"
    with _lock:
        if _cached_fernet is not None and _cached_fernet[0] == cache_tag:
            return _cached_fernet[1]
        key = _derive_fernet_key(env_secret) if env_secret else _read_or_create_key_file()
        fernet = Fernet(key)
        _cached_fernet = (cache_tag, fernet)
        return fernet


def is_encrypted(value: str | None) -> bool:
    return bool(value and value.startswith(ENC_PREFIX))


def encrypt_secret(plaintext: str | None) -> str:
    """Encrypt a non-empty secret string for storage in SQLite."""
    if not plaintext:
        return ""
    if is_encrypted(plaintext):
        return plaintext
    token = _get_fernet().encrypt(plaintext.encode("utf-8")).decode("ascii")
    return f"{ENC_PREFIX}{token}"


def decrypt_secret(stored: str | None) -> tuple[str, bool]:
    """Return (plaintext, ok). Legacy plaintext values pass through cleanly."""
    if not stored:
        return "", True
    if not is_encrypted(stored):
        return stored, True
    token = stored[len(ENC_PREFIX):].encode("ascii")
    try:
        plain = _get_fernet().decrypt(token).decode("utf-8")
        return plain, True
    except (InvalidToken, ValueError):
        return "", False
