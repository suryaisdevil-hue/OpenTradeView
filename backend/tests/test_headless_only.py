"""Security tests for OPENVIEW_HEADLESS_ONLY=true lockdown."""

from __future__ import annotations

import asyncio
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.core.crypto_vault import decrypt_secret, encrypt_secret
from app.db import get_db, init_db
from app.main import create_app, is_headless_blocked_request
from app.models import (
    AlertChannelsModel,
    AlertConditionModel,
    AlertModel,
    BarModel,
    QuoteModel,
    SearchResultModel,
)
from app.providers.base import MarketDataProvider
from app.services.alert_engine import AlertEngine
from app.services.bar_store import BarStoreService
from app.services.streamer import QuoteStreamer


class _DummyProvider(MarketDataProvider):
    async def fetch_bars(self, symbol: str, interval: str, period: str | None = None) -> list[BarModel]:
        return [
            BarModel(
                ts=1700000600,
                open=200,
                high=205,
                low=198,
                close=203,
                volume=1000,
                session="regular",
                trade_date="2026-12-07",
            )
        ]

    async def fetch_quote(self, symbol: str) -> QuoteModel:
        return QuoteModel(symbol=symbol, price=203.0, prev_close=200.0, change=3.0, change_percent=1.5)

    async def search_symbols(self, query: str) -> list[SearchResultModel]:
        return []

    async def fetch_summary(self, symbol: str) -> dict[str, Any]:
        return {"symbol": symbol, "price": 203.0}


def test_default_headless_only_is_false():
    assert settings.openview_headless_only is False


def test_headless_route_matcher_allows_compute_and_blocks_dangerous_ops():
    # Allowed compute / market / read endpoints
    assert is_headless_blocked_request("GET", "/api/bars") is False
    assert is_headless_blocked_request("GET", "/api/quote") is False
    assert is_headless_blocked_request("GET", "/api/quant/dashboard") is False
    assert is_headless_blocked_request("GET", "/api/quant/instruments") is False
    assert is_headless_blocked_request("POST", "/api/quant/grid-recommend") is False
    assert is_headless_blocked_request("POST", "/api/quant/backtest") is False
    assert is_headless_blocked_request("POST", "/api/quant/backtest/walk-forward") is False

    # Blocked endpoints (trailing slash & subpaths)
    for method, path in [
        ("POST", "/api/quant/credentials"),
        ("POST", "/api/quant/credentials/live/verify"),
        ("DELETE", "/api/quant/credentials/live"),
        ("POST", "/api/quant/unlock"),
        ("POST", "/api/quant/unlock/"),
        ("PATCH", "/api/quant/config"),
        ("POST", "/api/quant/config/test-feishu"),
        ("POST", "/api/quant/config/test-telegram"),
        ("POST", "/api/quant/bots"),
        ("PATCH", "/api/quant/bots/b1"),
        ("DELETE", "/api/quant/bots/b1"),
        ("POST", "/api/quant/bots/b1/start"),
        ("POST", "/api/quant/bots/b1/pause"),
        ("POST", "/api/quant/bots/b1/close-all"),
        ("POST", "/api/quant/emergency-stop"),
        ("POST", "/api/alerts/test-feishu"),
        ("POST", "/api/alerts/test-telegram"),
    ]:
        assert is_headless_blocked_request(method, path) is True, f"Expected blocked: {method} {path}"


def test_headless_only_blocks_http_endpoints_and_allows_reads(tmp_path: Path, monkeypatch):
    db_file = str(tmp_path / "headless.db")
    monkeypatch.setattr(settings, "openview_access_password", "")
    monkeypatch.setattr(settings, "openview_headless_only", True)

    app = create_app(db_path=db_file, provider=_DummyProvider(), enable_background_tasks=False)
    with TestClient(app) as client:
        health = client.get("/api/health")
        assert health.status_code == 200
        assert health.json()["headless_only"] is True

        blocked_calls = [
            ("POST", "/api/quant/credentials", {"env": "live", "api_key": "k", "secret_key": "s", "passphrase": "p"}),
            ("POST", "/api/quant/credentials/live/verify", None),
            ("DELETE", "/api/quant/credentials/live", None),
            ("POST", "/api/quant/unlock", {"password": "pw"}),
            ("PATCH", "/api/quant/config", {"feishu_enabled": True}),
            ("POST", "/api/quant/config/test-feishu", None),
            ("POST", "/api/quant/config/test-telegram", None),
            ("POST", "/api/quant/bots", {}),
            ("PATCH", "/api/quant/bots/bot_1", {}),
            ("DELETE", "/api/quant/bots/bot_1", None),
            ("POST", "/api/quant/bots/bot_1/start", None),
            ("POST", "/api/quant/bots/bot_1/pause", None),
            ("POST", "/api/quant/bots/bot_1/close-all", None),
            ("POST", "/api/quant/emergency-stop", None),
            ("POST", "/api/alerts/test-feishu", {"message": "test"}),
            ("POST", "/api/alerts/test-telegram", {"message": "test"}),
        ]
        for method, path, body in blocked_calls:
            resp = client.request(method, path, json=body)
            assert resp.status_code == 403, f"Expected 403 for {method} {path}, got {resp.status_code}"
            assert "OPENVIEW_HEADLESS_ONLY" in resp.json()["detail"]

        # Market data & read endpoints remain active
        assert client.get("/api/bars?symbol=AAPL&interval=5m&session_mode=eth").status_code == 200
        assert client.get("/api/quote?symbol=AAPL").status_code == 200
        assert client.get("/api/quant/dashboard").status_code == 200
        assert client.get("/api/watchlist").status_code == 200
        assert client.get("/api/alerts").status_code == 200

    # Master key must never be auto-generated in headless-only mode
    assert not (tmp_path / ".quant_master.key").exists()


def test_crypto_vault_refuses_master_key_in_headless_mode(tmp_path: Path, monkeypatch):
    db_file = str(tmp_path / "vault.db")
    monkeypatch.setattr(settings, "openview_headless_only", True)
    monkeypatch.setattr(settings, "openview_quant_secret", "")

    with pytest.raises(PermissionError, match="OPENVIEW_HEADLESS_ONLY"):
        encrypt_secret("okx-secret-value", db_path=db_file)
    with pytest.raises(PermissionError, match="OPENVIEW_HEADLESS_ONLY"):
        decrypt_secret("ov1:aaaa:bbbb:cccc", db_path=db_file)
    assert not (tmp_path / ".quant_master.key").exists()


def test_alert_engine_skips_feishu_but_keeps_genesis_webhook_in_headless_mode(tmp_path: Path, monkeypatch):
    db_file = str(tmp_path / "alerts.db")
    init_db(db_file)
    monkeypatch.setattr(settings, "openview_headless_only", True)
    monkeypatch.setattr(settings, "genesis_alert_webhook_url", "https://example.com/api/organs/webhooks/inbound/opentradeview")
    monkeypatch.setattr(settings, "genesis_alert_webhook_secret", "whsec_test_123456")

    feishu_called = False
    webhook_calls: list[dict[str, Any]] = []

    async def fake_feishu(*args, **kwargs):
        nonlocal feishu_called
        feishu_called = True
        return True, "should not run"

    async def fake_webhook(url, secret, payload):
        webhook_calls.append({"url": url, "secret": secret, "payload": payload})
        return True, "Forwarded to GENESIS OS"

    import app.services.alert_engine as alert_engine_mod

    monkeypatch.setattr(alert_engine_mod, "send_feishu_notification", fake_feishu)
    monkeypatch.setattr(AlertEngine, "send_genesis_alert_webhook", staticmethod(fake_webhook))

    provider = _DummyProvider()
    bar_store = BarStoreService(provider=provider, db_path=db_file)
    streamer = QuoteStreamer(provider=provider, bar_store=bar_store, db_path=db_file)
    engine = AlertEngine(bar_store=bar_store, streamer=streamer, db_path=db_file)

    cond = AlertConditionModel(kind="price_above", value=100.0, once=False)
    chan = AlertChannelsModel(popup=False, sound=False, feishu=True, feishu_webhook_url="https://open.feishu.cn/hook")
    with get_db(db_file, write=True) as conn:
        conn.execute(
            "INSERT INTO alerts (id, symbol, interval, condition_json, channels_json, status, last_triggered_at, created_at) VALUES (?, ?, ?, ?, ?, 'active', NULL, ?)",
            ("a1", "AAPL", "5m", cond.model_dump_json(), chan.model_dump_json(), 1700000000),
        )
    alert = AlertModel(
        id="a1",
        symbol="AAPL",
        interval="5m",
        condition=cond,
        channels=chan,
        status="active",
        last_triggered_at=None,
        created_at=1700000000,
    )

    log = asyncio.run(engine._dispatch_trigger(alert, "Price crossed 100", 203.0))
    assert log is not None
    assert feishu_called is False
    assert log.payload["feishu"]["sent"] is False
    assert "OPENVIEW_HEADLESS_ONLY" in log.payload["feishu"]["detail"]
    assert len(webhook_calls) == 1
    assert webhook_calls[0]["payload"]["symbol"] == "AAPL"
    assert log.payload["genesis_webhook"]["sent"] is True
