"""Shared async HTTP client pool and SSRF-safe outbound fetch utilities (DNS validation, per-hop redirect checks, streaming byte limits)."""

from __future__ import annotations

import asyncio
import ipaddress
import socket
from urllib.parse import urljoin, urlparse

import httpx
from fastapi import HTTPException

_CLIENT: httpx.AsyncClient | None = None
_CLIENT_LOOP: asyncio.AbstractEventLoop | None = None


def get_http_client() -> httpx.AsyncClient:
    global _CLIENT, _CLIENT_LOOP
    try:
        cur_loop = asyncio.get_running_loop()
    except RuntimeError:
        cur_loop = None
    if _CLIENT is None or _CLIENT.is_closed or _CLIENT_LOOP is not cur_loop or (_CLIENT_LOOP is not None and _CLIENT_LOOP.is_closed()):
        _CLIENT = httpx.AsyncClient(
            timeout=15.0,
            follow_redirects=False,
            limits=httpx.Limits(max_connections=32, max_keepalive_connections=16),
        )
        _CLIENT_LOOP = cur_loop
    return _CLIENT


async def close_http_client() -> None:
    global _CLIENT, _CLIENT_LOOP
    client, loop = _CLIENT, _CLIENT_LOOP
    _CLIENT = None
    _CLIENT_LOOP = None
    if client is not None and not client.is_closed:
        try:
            cur_loop = asyncio.get_running_loop()
        except RuntimeError:
            cur_loop = None
        if loop is None or (loop is cur_loop and not loop.is_closed()):
            try:
                await client.aclose()
            except RuntimeError:
                pass


_SSRF_NETS = (
    ipaddress.ip_network("0.0.0.0/8"),
    ipaddress.ip_network("10.0.0.0/8"),
    ipaddress.ip_network("100.64.0.0/10"),
    ipaddress.ip_network("127.0.0.0/8"),
    ipaddress.ip_network("169.254.0.0/16"),
    ipaddress.ip_network("172.16.0.0/12"),
    ipaddress.ip_network("192.168.0.0/16"),
    ipaddress.ip_network("224.0.0.0/4"),
    ipaddress.ip_network("::1/128"),
    ipaddress.ip_network("fc00::/7"),
    ipaddress.ip_network("fe80::/10"),
    ipaddress.ip_network("ff00::/8"),
)


def _is_forbidden_ip(ip_str: str) -> bool:
    ip = ipaddress.ip_address(ip_str.strip("[]"))
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        ip = ip.ipv4_mapped
    return any(ip in net for net in _SSRF_NETS) or ip.is_unspecified


def validate_safe_url(url: str, *, require_https: bool = False, resolve_dns: bool = True) -> str:
    """Validate that a URL uses an allowed scheme and does not resolve to localhost/private networks (SSRF & DNS rebinding protection)."""
    raw = (url or "").strip()
    parsed = urlparse(raw)
    allowed_schemes = {"https"} if require_https else {"http", "https"}
    if parsed.scheme not in allowed_schemes:
        scheme_tip = "https" if require_https else "http or https"
        raise HTTPException(status_code=400, detail=f"Only {scheme_tip} URLs are supported")

    host = (parsed.hostname or "").strip().lower().rstrip(".")
    if not host or host in {"localhost", "0.0.0.0"} or host.endswith((".local", ".internal", ".localhost", ".lan")):
        raise HTTPException(status_code=400, detail="Access to local or private network addresses is not allowed")

    try:
        if _is_forbidden_ip(host):
            raise HTTPException(status_code=400, detail="Access to local or private network addresses is not allowed")
        return raw
    except ValueError:
        pass

    if not resolve_dns:
        return raw

    port = parsed.port or (443 if parsed.scheme == "https" else 80)
    try:
        infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except OSError as exc:
        raise HTTPException(status_code=400, detail=f"DNS resolution failed: {host}") from exc

    if not infos:
        raise HTTPException(status_code=400, detail=f"No valid DNS records for host: {host}")

    for info in infos:
        sockaddr = info[4]
        if not sockaddr:
            continue
        ip_str = str(sockaddr[0]).split("%")[0]
        try:
            if _is_forbidden_ip(ip_str):
                raise HTTPException(status_code=400, detail="Target host resolved to a restricted private address; request blocked")
        except ValueError:
            continue
    return raw


async def safe_fetch_text(
    url: str,
    *,
    max_bytes: int = 200_000,
    max_redirects: int = 3,
    headers: dict[str, str] | None = None,
) -> tuple[str, str]:
    """Safely fetch external plain text with per-hop DNS/IP checks and streaming size limits; returns (final_url, text)."""
    client = get_http_client()
    current_url = validate_safe_url(url, require_https=False)

    for _ in range(max_redirects + 1):
        try:
            async with client.stream("GET", current_url, headers=headers, timeout=15.0) as resp:
                if resp.status_code in (301, 302, 303, 307, 308):
                    location = resp.headers.get("location")
                    if not location:
                        raise HTTPException(status_code=400, detail="Redirect response missing Location header")
                    current_url = validate_safe_url(urljoin(current_url, location), require_https=False)
                    continue

                if resp.status_code != 200:
                    raise HTTPException(status_code=400, detail=f"Target URL returned HTTP {resp.status_code}")

                cl = resp.headers.get("content-length")
                if cl and cl.isdigit() and int(cl) > max_bytes:
                    raise HTTPException(status_code=400, detail=f"Script size exceeds {max_bytes // 1000}KB limit")

                chunks: list[bytes] = []
                total = 0
                async for chunk in resp.aiter_bytes():
                    total += len(chunk)
                    if total > max_bytes:
                        raise HTTPException(status_code=400, detail=f"Script size exceeds {max_bytes // 1000}KB limit")
                    chunks.append(chunk)

                content_bytes = b"".join(chunks)
                try:
                    return current_url, content_bytes.decode("utf-8-sig")
                except UnicodeDecodeError as exc:
                    raise HTTPException(status_code=400, detail="Target file is not valid UTF-8 text") from exc
        except HTTPException:
            raise
        except httpx.TimeoutException as exc:
            raise HTTPException(status_code=504, detail="Timed out fetching script; please check the URL or try again later") from exc
        except httpx.HTTPError as exc:
            raise HTTPException(status_code=502, detail=f"Failed to fetch external script: {exc}") from exc

    raise HTTPException(status_code=400, detail="Too many redirects")
