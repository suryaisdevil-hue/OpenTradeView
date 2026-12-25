"""Optional access-password authentication (multi-worker deterministic secret, rate limiting, and server-side token revocation)."""

from __future__ import annotations

import hashlib
import hmac
import secrets
import time
from collections import defaultdict, deque
from urllib.parse import urlparse

from fastapi import APIRouter, HTTPException, Request, Response, WebSocket, status
from pydantic import BaseModel

from app.config import settings

AUTH_COOKIE_NAME = "openview_token"
_LOGIN_FAIL_WINDOW_SEC = 60.0
_LOGIN_MAX_FAILS = 10
_login_failures: dict[str, deque[float]] = defaultdict(deque)
_revoked_tokens: set[str] = set()
_SESSION_NONCE = ""

router = APIRouter(prefix="/api/auth", tags=["auth"])


class LoginRequest(BaseModel):
    password: str


def is_auth_enabled() -> bool:
    return bool(settings.openview_access_password.strip())


def _signing_key() -> bytes:
    configured = getattr(settings, "openview_session_secret", "").strip()
    seed = configured or f"openview-session-v2:{settings.openview_access_password}"
    return hashlib.sha256(seed.encode("utf-8")).digest()


def _expected_token(password: str, nonce: str = "") -> str:
    msg = f"{password}:{nonce}".encode("utf-8") if nonce else password.encode("utf-8")
    return hmac.new(_signing_key(), msg, hashlib.sha256).hexdigest()


def extract_token_from_request(request: Request) -> str | None:
    auth_header = request.headers.get("Authorization", "")
    if auth_header.lower().startswith("bearer "):
        return auth_header[7:].strip()
    cookie_token = request.cookies.get(AUTH_COOKIE_NAME)
    if cookie_token:
        return cookie_token
    query_token = request.query_params.get("token")
    if query_token:
        return query_token
    return None


def _is_valid_token(token: str | None) -> bool:
    if not token or token in _revoked_tokens:
        return False
    expected = _expected_token(settings.openview_access_password, _SESSION_NONCE)
    return hmac.compare_digest(token, expected)


def is_request_authenticated(request: Request) -> bool:
    if not is_auth_enabled():
        return True
    return _is_valid_token(extract_token_from_request(request))


def is_ws_origin_allowed(websocket: WebSocket) -> bool:
    origin = websocket.headers.get("origin")
    if not origin:
        return True
    host_hdr = (websocket.headers.get("host") or "").split(":")[0].lower()
    origin_host = (urlparse(origin).hostname or "").lower()
    if origin_host in {"localhost", "127.0.0.1", host_hdr}:
        return True
    raw = settings.openview_cors_origins.strip()
    if raw == "*":
        return True
    allowed = {urlparse(o.strip()).hostname for o in raw.split(",") if o.strip()}
    return origin_host in allowed


def is_websocket_authenticated(websocket: WebSocket) -> bool:
    if not is_ws_origin_allowed(websocket):
        return False
    if not is_auth_enabled():
        return True
    token = websocket.cookies.get(AUTH_COOKIE_NAME) or websocket.query_params.get("token") or ""
    return _is_valid_token(token)


@router.get("/status")
def auth_status(request: Request) -> dict[str, bool]:
    enabled = is_auth_enabled()
    return {
        "auth_required": enabled,
        "authenticated": True if not enabled else is_request_authenticated(request),
    }


@router.post("/login")
def auth_login(request: Request, payload: LoginRequest, response: Response) -> dict[str, str | bool]:
    if not is_auth_enabled():
        return {"authenticated": True, "token": ""}

    client_ip = request.client.host if request.client else "unknown"
    now = time.monotonic()
    q = _login_failures[client_ip]
    while q and now - q[0] > _LOGIN_FAIL_WINDOW_SEC:
        q.popleft()
    if len(q) >= _LOGIN_MAX_FAILS:
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail="Too many login attempts. Please try again later.")

    if not hmac.compare_digest(payload.password, settings.openview_access_password):
        q.append(now)
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Incorrect access password")

    q.clear()
    token = _expected_token(settings.openview_access_password, _SESSION_NONCE)
    _revoked_tokens.discard(token)
    response.set_cookie(
        key=AUTH_COOKIE_NAME,
        value=token,
        httponly=True,
        samesite="lax",
        max_age=7 * 24 * 3600,
    )
    return {"authenticated": True, "token": token}


@router.post("/logout")
def auth_logout(request: Request, response: Response) -> dict[str, bool]:
    global _SESSION_NONCE
    tok = extract_token_from_request(request)
    if tok:
        _revoked_tokens.add(tok)
    if is_auth_enabled():
        _SESSION_NONCE = secrets.token_hex(8)
    response.delete_cookie(AUTH_COOKIE_NAME)
    return {"authenticated": not is_auth_enabled()}
