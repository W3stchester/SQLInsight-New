"""Optional ADMIN_TOKEN protection for sensitive SQL-Sniffer endpoints."""
from __future__ import annotations

import hmac
import os

from fastapi import HTTPException, Request


def get_admin_token() -> str:
    return (os.environ.get("ADMIN_TOKEN") or "").strip()


def is_auth_required() -> bool:
    return bool(get_admin_token())


def extract_request_token(request: Request) -> str:
    auth_header = (request.headers.get("authorization") or "").strip()
    if auth_header.lower().startswith("bearer "):
        return auth_header[7:].strip()
    return (request.headers.get("x-admin-token") or "").strip()


def verify_admin_token(candidate: str) -> bool:
    expected = get_admin_token()
    if not expected:
        return True
    if not candidate:
        return False
    return hmac.compare_digest(candidate.encode("utf-8"), expected.encode("utf-8"))


def require_admin(request: Request) -> None:
    """FastAPI dependency: allow when ADMIN_TOKEN is unset; enforce Bearer/header token otherwise."""
    if not is_auth_required():
        return
    token = extract_request_token(request)
    if not verify_admin_token(token):
        raise HTTPException(
            status_code=401,
            detail="Admin token required.",
            headers={"WWW-Authenticate": "Bearer"},
        )
