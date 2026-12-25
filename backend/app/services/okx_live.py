"""OKX v5 public WebSocket live market stream client (tickers channel, 20s text ping, symbol mapping)."""

from __future__ import annotations

import asyncio
import json
import logging
import time
from collections.abc import Awaitable, Callable
from typing import Any

from websockets.asyncio.client import connect as async_ws_connect

from app.config import settings
from app.core.indicators import clean_float, clean_nonneg_float
from app.models import QuoteModel
from app.sessions import is_crypto_swap_symbol, to_okx_inst_id

logger = logging.getLogger("openview.okx_live")
RECONNECT_BACKOFF_SECS = (2, 4, 8, 15, 30)


def normalize_okx_ticker(
    raw: dict[str, Any],
    orig_symbol: str,
    prev_quote: QuoteModel | None = None,
) -> tuple[QuoteModel, int, float | None] | None:
    """Normalize an OKX WS ticker payload into (QuoteModel, tick_ts, rolling_24h_volume)."""
    sym = orig_symbol.strip().upper()
    price = clean_float(raw.get("last"))
    if not sym or price is None or price <= 0:
        return None

    tick_ts = int(time.time())
    if (raw_ts := raw.get("ts")) is not None:
        try:
            cand = int(float(raw_ts)) // 1000
            if cand > 0:
                tick_ts = cand
        except (TypeError, ValueError):
            pass

    prev_close = clean_float(raw.get("open24h"))
    if (prev_close is None or prev_close <= 0) and prev_quote and prev_quote.prev_close and prev_quote.prev_close > 0:
        prev_close = float(prev_quote.prev_close)

    change: float | None = None
    change_pct: float | None = None
    if prev_close is not None and prev_close > 0:
        change = price - prev_close
        change_pct = (change / prev_close) * 100.0

    inst_id = str(raw.get("instId") or to_okx_inst_id(sym)).upper()
    is_swap = is_crypto_swap_symbol(sym) or inst_id.endswith("-SWAP")
    vol_24h = clean_nonneg_float(raw.get("volCcy24h") if is_swap else raw.get("vol24h"))
    parts = inst_id.split("-")
    quote_ccy = parts[1] if len(parts) >= 2 else "USDT"

    return (
        QuoteModel(
            symbol=sym,
            name=(prev_quote.name if prev_quote and prev_quote.name else sym),
            price=price,
            prev_close=prev_close,
            change=change,
            change_percent=change_pct,
            market_type="crypto",
            session="24x7",
            session_label="7×24",
            currency=quote_ccy,
            updated_at=tick_ts,
        ),
        tick_ts,
        vol_24h,
    )


class OkxLiveClient:
    """Auto-reconnecting OKX WebSocket client with symbol fan-out and incremental subscription sync."""

    def __init__(
        self,
        url: str | None = None,
        heartbeat_interval: float = 20.0,
        ws_connect: Callable[[str], Any] | None = None,
    ) -> None:
        self.url = url or settings.openview_okx_ws_url
        self.heartbeat_interval = max(5.0, heartbeat_interval)
        self._ws_connect = ws_connect or async_ws_connect
        self._orig_to_inst: dict[str, str] = {}
        self._inst_to_origs: dict[str, set[str]] = {}
        self._desired_insts: set[str] = set()
        self._active_insts: set[str] = set()
        self._sub_event = asyncio.Event()
        self._stop_event = asyncio.Event()
        self._ws: Any = None
        self._loop: asyncio.AbstractEventLoop | None = None

    def set_subscriptions(self, symbols: set[str]) -> None:
        orig_to_inst: dict[str, str] = {}
        inst_to_origs: dict[str, set[str]] = {}
        for s in symbols:
            clean = (s or "").strip().upper()
            if not clean:
                continue
            inst = to_okx_inst_id(clean)
            orig_to_inst[clean] = inst
            inst_to_origs.setdefault(inst, set()).add(clean)
        desired_insts = set(inst_to_origs.keys())
        changed = desired_insts != self._desired_insts or orig_to_inst != self._orig_to_inst
        self._orig_to_inst = orig_to_inst
        self._inst_to_origs = inst_to_origs
        self._desired_insts = desired_insts
        if not changed:
            return
        try:
            running = asyncio.get_running_loop()
        except RuntimeError:
            running = None
        if running is not None and running is self._loop:
            self._sub_event.set()
        elif self._loop is not None and not self._loop.is_closed():
            self._loop.call_soon_threadsafe(self._sub_event.set)
        else:
            self._sub_event.set()

    async def _send_batched(self, ws: Any, op: str, inst_ids: list[str], chunk_size: int = 30) -> None:
        for i in range(0, len(inst_ids), chunk_size):
            args = [{"channel": "tickers", "instId": iid} for iid in inst_ids[i : i + chunk_size]]
            await ws.send(json.dumps({"op": op, "args": args}))

    async def _send_subscription_diff(self, ws: Any, desired: set[str]) -> None:
        if (to_remove := sorted(self._active_insts - desired)):
            await self._send_batched(ws, "unsubscribe", to_remove)
        if (to_add := sorted(desired - self._active_insts)):
            await self._send_batched(ws, "subscribe", to_add)
        self._active_insts = set(desired)

    async def _heartbeat_and_sync_loop(self, ws: Any) -> None:
        while not self._stop_event.is_set():
            try:
                await asyncio.wait_for(self._sub_event.wait(), timeout=self.heartbeat_interval)
                self._sub_event.clear()
                if (desired := set(self._desired_insts)) != self._active_insts:
                    await self._send_subscription_diff(ws, desired)
            except asyncio.TimeoutError:
                if (desired := set(self._desired_insts)) != self._active_insts:
                    await self._send_subscription_diff(ws, desired)
                await ws.send("ping")

    async def _close_ws(self) -> None:
        ws, self._ws = self._ws, None
        self._active_insts.clear()
        if ws is not None:
            try:
                await ws.close()
            except Exception:
                pass

    async def stop(self) -> None:
        self._stop_event.set()
        self._sub_event.set()
        await self._close_ws()

    async def run(
        self,
        on_tick: Callable[[str, dict[str, Any]], Awaitable[None]],
        on_status: Callable[[str], Awaitable[None]],
    ) -> None:
        self._loop = asyncio.get_running_loop()
        backoff_idx = 0
        while not self._stop_event.is_set():
            if not self._desired_insts:
                self._sub_event.clear()
                if not self._desired_insts:
                    await self._sub_event.wait()
                continue
            sync_task: asyncio.Task[None] | None = None
            try:
                async with self._ws_connect(self.url) as ws:
                    self._ws, self._active_insts = ws, set()
                    self._sub_event.clear()
                    backoff_idx = 0
                    if (initial := set(self._desired_insts)):
                        await self._send_batched(ws, "subscribe", sorted(initial))
                        self._active_insts = set(initial)
                    await on_status("live")
                    sync_task = asyncio.create_task(self._heartbeat_and_sync_loop(ws), name="openview-okx-ws-sync")
                    async for raw_frame in ws:
                        if self._stop_event.is_set() or sync_task.done():
                            if sync_task.done() and not sync_task.cancelled() and (exc := sync_task.exception()) is not None:
                                raise exc
                            break
                        if isinstance(raw_frame, bytes):
                            raw_frame = raw_frame.decode("utf-8", errors="ignore")
                        if raw_frame == "pong":
                            continue
                        try:
                            msg = json.loads(raw_frame)
                        except Exception:
                            continue
                        if not isinstance(msg, dict) or not isinstance((data := msg.get("data")), list):
                            continue
                        arg = msg.get("arg")
                        inst_hint = str(arg.get("instId") or "") if isinstance(arg, dict) else ""
                        for item in data:
                            if not isinstance(item, dict):
                                continue
                            inst_id = str(item.get("instId") or inst_hint).strip().upper()
                            for orig_sym in sorted(self._inst_to_origs.get(inst_id, ())):
                                await on_tick(orig_sym, item)
                        if self._stop_event.is_set():
                            break
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.warning("OKX WebSocket error, reconnecting: %s", exc)
            finally:
                if sync_task and not sync_task.done():
                    sync_task.cancel()
                    try:
                        await sync_task
                    except (asyncio.CancelledError, Exception):
                        pass
                await self._close_ws()
            if self._stop_event.is_set():
                break
            await on_status("reconnecting")
            wait_sec = RECONNECT_BACKOFF_SECS[min(backoff_idx, len(RECONNECT_BACKOFF_SECS) - 1)]
            backoff_idx += 1
            try:
                await asyncio.wait_for(self._stop_event.wait(), timeout=wait_sec)
            except asyncio.TimeoutError:
                continue
