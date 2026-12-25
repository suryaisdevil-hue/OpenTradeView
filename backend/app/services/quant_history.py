"""OKX resumable background sync service for historical bars and funding rates (supports multi-year 5m data)."""

from __future__ import annotations

import asyncio
import json
import logging
import time
import uuid
from typing import Any

from app.core.repo import loads_json
from app.core.timeframes import aggregate_bars, interval_to_seconds
from app.db import get_db
from app.models import (
    QuantHistoryCoverageModel,
    QuantHistorySyncRequest,
    QuantHistorySyncStatusModel,
)
from app.providers.composite import CompositeMarketDataProvider
from app.providers.okx import (
    _OKX_NATIVE_BAR_MAP,
    _OKX_RESAMPLE_MAP,
    OkxProvider,
    parse_okx_candles,
)
from app.services.bar_store import BarStoreService
from app.services.okx_trader import OkxTrader
from app.sessions import is_crypto_swap_symbol, to_okx_inst_id

logger = logging.getLogger("openview.quant.history")

_BOUNDS_META_KEY = "quant_history_bounds"


class QuantHistorySyncService:
    """Manages chunked resumable sync and coverage queries for OKX historical bars and 8h funding rates."""

    def __init__(self, *, bar_store: BarStoreService, trader: OkxTrader, db_path: str) -> None:
        self.bar_store = bar_store
        self.trader = trader
        self.db_path = db_path
        self._task: asyncio.Task[None] | None = None
        self._cancel_event = asyncio.Event()
        self._status = QuantHistorySyncStatusModel()

    def _read_bounds(self) -> dict[str, int]:
        with get_db(self.db_path) as conn:
            row = conn.execute("SELECT value FROM app_meta WHERE key = ?", (_BOUNDS_META_KEY,)).fetchone()
        if not row:
            return {}
        loaded = loads_json(row["value"], dict)
        return {str(k): int(v) for k, v in loaded.items()} if isinstance(loaded, dict) else {}

    def _save_bound(self, sym: str, interval: str, earliest_ts: int) -> None:
        bounds = self._read_bounds()
        key = f"{sym.strip().upper()}:{interval}"
        prev = bounds.get(key)
        if prev is not None and prev <= earliest_ts:
            return
        bounds[key] = int(earliest_ts)
        with get_db(self.db_path, write=True) as conn:
            conn.execute(
                "INSERT INTO app_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                (_BOUNDS_META_KEY, json.dumps(bounds, ensure_ascii=False)),
            )

    def get_coverage(self, symbols: list[str], interval: str) -> list[QuantHistoryCoverageModel]:
        bounds = self._read_bounds()
        out: list[QuantHistoryCoverageModel] = []
        seen: set[str] = set()
        for raw in symbols:
            sym = raw.strip().upper()
            if not sym or sym in seen:
                continue
            seen.add(sym)
            min_ts, max_ts, bar_count = self.bar_store.get_range_coverage(sym, interval)
            funding_cnt = self.bar_store.get_funding_count(sym) if sym.endswith("-SWAP") else 0
            out.append(
                QuantHistoryCoverageModel(
                    symbol=sym,
                    interval=interval,
                    min_ts=min_ts,
                    max_ts=max_ts,
                    bar_count=bar_count,
                    funding_count=funding_cnt,
                    earliest_exchange_ts=bounds.get(f"{sym}:{interval}"),
                )
            )
        return out

    def get_status(self, symbols: list[str] | None = None, interval: str | None = None) -> QuantHistorySyncStatusModel:
        cov_syms = symbols if symbols else list(self._status.symbols)
        cov_iv = interval or self._status.interval or "5m"
        coverage = self.get_coverage(cov_syms, cov_iv) if cov_syms else []
        return self._status.model_copy(update={"coverage": coverage})

    def is_running(self) -> bool:
        return self._task is not None and not self._task.done()

    def start_sync(self, req: QuantHistorySyncRequest, normalized_symbols: list[str]) -> QuantHistorySyncStatusModel:
        if self.is_running():
            raise ValueError("A historical sync job is already running; wait for completion or cancel it first")

        now_ts = int(time.time())
        eff_end = min(int(req.end_time or now_ts), now_ts)
        eff_start = int(req.start_time)
        if eff_end <= eff_start:
            raise ValueError("Sync end time must be later than start time")

        step_sec = max(60, interval_to_seconds(req.interval))
        est_pages_total = 0
        for sym in normalized_symbols:
            min_ts, max_ts, cnt = self.bar_store.get_range_coverage(sym, req.interval)
            if cnt == 0 or min_ts is None or max_ts is None:
                bars_needed = max(1, (eff_end - eff_start) // step_sec)
                est_pages_total += max(1, (bars_needed + 99) // 100)
            else:
                if max_ts < eff_end - step_sec * 2:
                    est_pages_total += max(1, ((eff_end - max_ts) // step_sec + 99) // 100)
                if min_ts > eff_start + step_sec * 2:
                    est_pages_total += max(1, ((min_ts - eff_start) // step_sec + 99) // 100)

        self._cancel_event.clear()
        self._status = QuantHistorySyncStatusModel(
            job_id=str(uuid.uuid4()),
            status="running",
            symbols=normalized_symbols,
            interval=req.interval,
            target_start_ts=eff_start,
            target_end_ts=eff_end,
            current_symbol=normalized_symbols[0],
            fetched_bars=0,
            fetched_funding=0,
            pages_done=0,
            estimated_total_pages=max(1, est_pages_total),
            progress_pct=0.0,
            message=f"Starting {req.interval} history sync for {len(normalized_symbols)} symbol(s)...",
            error="",
            started_at=now_ts,
            updated_at=now_ts,
        )
        self._task = asyncio.create_task(
            self._run_sync_job(normalized_symbols, req.interval, eff_start, eff_end, req.include_funding)
        )
        return self.get_status(normalized_symbols, req.interval)

    async def cancel_sync(self) -> QuantHistorySyncStatusModel:
        self._cancel_event.set()
        if self._task is not None and not self._task.done():
            try:
                await asyncio.wait_for(self._task, timeout=5.0)
            except asyncio.TimeoutError:
                self._task.cancel()
            except Exception:
                pass
        if self._status.status == "running":
            self._status = self._status.model_copy(
                update={
                    "status": "cancelled",
                    "message": "Sync cancelled. Fetched data is safely stored locally and can be resumed anytime.",
                    "updated_at": int(time.time()),
                }
            )
        return self.get_status()

    async def stop(self) -> None:
        if self.is_running():
            await self.cancel_sync()

    def _resolve_provider(self, sym: str):
        prov = self.bar_store.provider
        if isinstance(prov, CompositeMarketDataProvider):
            return prov._pick(sym)
        return prov

    async def _sync_segment_okx(
        self,
        okx_prov: OkxProvider,
        sym: str,
        interval: str,
        seg_start: int,
        seg_end: int,
    ) -> tuple[int, bool]:
        """Fetch [seg_start, seg_end] from OKX in batches, flushing every 10 pages; returns (saved_count, hit_exchange_limit)."""
        inst_id = to_okx_inst_id(sym)
        is_swap = is_crypto_swap_symbol(sym)
        spec = _OKX_RESAMPLE_MAP.get(interval)
        base_iv = spec[0] if spec else interval
        okx_bar = _OKX_NATIVE_BAR_MAP.get(base_iv)
        if not okx_bar:
            raise ValueError(f"Unsupported OKX bar interval: {interval}")

        base_step = max(60, interval_to_seconds(base_iv))
        now_ts = int(time.time())
        eff_end = min(int(seg_end), now_ts)
        if eff_end <= seg_start:
            return 0, False

        cursor_ms = (eff_end + base_step) * 1000
        oldest_ms: int | None = None
        batch_rows: list[list[Any]] = []
        total_saved = 0
        pages_in_batch = 0
        hit_exchange_limit = False

        async def _flush_batch() -> None:
            nonlocal total_saved, pages_in_batch
            if not batch_rows:
                return
            raw_bars = parse_okx_candles(sym, batch_rows, base_iv, is_swap=is_swap)
            final_bars = aggregate_bars(sym, raw_bars, spec[1], interval) if spec else raw_bars
            if final_bars:
                saved = await asyncio.to_thread(self.bar_store.save_bars, sym, interval, final_bars)
                total_saved += saved
                self._status.fetched_bars += saved
            batch_rows.clear()
            pages_in_batch = 0

        # When end is near now, quickly fetch latest 300 bars from /candles first
        if eff_end >= now_ts - base_step * 1200:
            candle_params: dict[str, Any] = {"instId": inst_id, "bar": okx_bar, "limit": "300"}
            if eff_end < now_ts - base_step:
                candle_params["after"] = str(cursor_ms)
            try:
                rows = await okx_prov._get_data("/api/v5/market/candles", candle_params)
            except Exception:
                rows = []
            if rows:
                batch_rows.extend(rows)
                pages_in_batch += 1
                self._status.pages_done += 1
                try:
                    last_ms = int(float(rows[-1][0]))
                    cursor_ms = last_ms
                    oldest_ms = last_ms
                except (TypeError, ValueError):
                    pass

        max_safety_pages = 15000  # Safety cap (~1.5M bars)
        for _ in range(max_safety_pages):
            if self._cancel_event.is_set():
                break
            if oldest_ms is not None and oldest_ms // 1000 <= seg_start:
                break

            more: list[Any] | None = None
            last_exc: Exception | None = None
            for backoff in (0.0, 0.8, 2.0):
                if backoff > 0:
                    await asyncio.sleep(backoff)
                if self._cancel_event.is_set():
                    break
                try:
                    more = await okx_prov._get_data(
                        "/api/v5/market/history-candles",
                        {"instId": inst_id, "bar": okx_bar, "after": str(cursor_ms), "limit": "100"},
                    )
                    last_exc = None
                    break
                except Exception as exc:
                    last_exc = exc

            if last_exc is not None:
                await _flush_batch()
                raise last_exc

            if not more:
                if oldest_ms is None or oldest_ms // 1000 > seg_start + base_step * 4:
                    hit_exchange_limit = True
                break

            batch_rows.extend(more)
            pages_in_batch += 1
            self._status.pages_done += 1
            try:
                next_cursor = int(float(more[-1][0]))
            except (TypeError, ValueError):
                break
            oldest_ms = next_cursor if oldest_ms is None else min(oldest_ms, next_cursor)
            if next_cursor == cursor_ms:
                hit_exchange_limit = True
                break
            cursor_ms = next_cursor

            if pages_in_batch >= 10:
                await _flush_batch()
                pct = min(98.0, (self._status.pages_done / max(1, self._status.estimated_total_pages)) * 100.0)
                cur_dt = time.strftime("%Y-%m-%d", time.gmtime(oldest_ms // 1000))
                self._status = self._status.model_copy(
                    update={
                        "progress_pct": round(pct, 1),
                        "message": f"Syncing {sym} ({interval}) · back to {cur_dt} · {self._status.fetched_bars} bars saved",
                        "updated_at": int(time.time()),
                    }
                )
            await asyncio.sleep(0.11)

        await _flush_batch()
        return total_saved, hit_exchange_limit

    async def _run_sync_job(
        self,
        symbols: list[str],
        interval: str,
        eff_start: int,
        eff_end: int,
        include_funding: bool,
    ) -> None:
        step_sec = max(60, interval_to_seconds(interval))
        try:
            bounds = self._read_bounds()
            for sym in symbols:
                if self._cancel_event.is_set():
                    break
                self._status = self._status.model_copy(
                    update={
                        "current_symbol": sym,
                        "message": f"Checking local coverage for {sym} ({interval})...",
                        "updated_at": int(time.time()),
                    }
                )
                min_ts, max_ts, cnt = await asyncio.to_thread(self.bar_store.get_range_coverage, sym, interval)
                earliest_bound = bounds.get(f"{sym}:{interval}")
                target_start = max(eff_start, earliest_bound) if earliest_bound else eff_start

                segments: list[tuple[int, int]] = []
                if cnt == 0 or min_ts is None or max_ts is None:
                    if eff_end > target_start:
                        segments.append((target_start, eff_end))
                else:
                    if max_ts < eff_end - step_sec * 2:
                        segments.append((max(target_start, max_ts - step_sec * 2), eff_end))
                    if min_ts > target_start + step_sec * 2:
                        segments.append((target_start, min_ts + step_sec))

                prov = self._resolve_provider(sym)
                for seg_start, seg_end in segments:
                    if self._cancel_event.is_set() or seg_end <= seg_start:
                        continue
                    if isinstance(prov, OkxProvider):
                        _saved, hit_limit = await self._sync_segment_okx(prov, sym, interval, seg_start, seg_end)
                        if hit_limit:
                            cur_min, _, _ = await asyncio.to_thread(self.bar_store.get_range_coverage, sym, interval)
                            bound_ts = cur_min if cur_min is not None else seg_end
                            self._save_bound(sym, interval, bound_ts)
                    else:
                        bars = await prov.fetch_bars_range(sym, interval, seg_start, seg_end, max_pages=5000)
                        if bars:
                            saved = await asyncio.to_thread(self.bar_store.save_bars, sym, interval, bars)
                            self._status.fetched_bars += saved
                        self._status.pages_done += 1

                if include_funding and sym.endswith("-SWAP") and not self._cancel_event.is_set():
                    self._status = self._status.model_copy(
                        update={"message": f"Syncing 8h funding rate history for {sym}...", "updated_at": int(time.time())}
                    )
                    try:
                        rates = await self.trader.fetch_funding_rate_history("live", sym, target_start, eff_end, max_pages=120)
                        if rates:
                            f_cnt = await asyncio.to_thread(self.bar_store.save_funding_rates, sym, rates)
                            self._status.fetched_funding += f_cnt
                    except Exception as exc:
                        logger.debug("Funding rate sync failed for %s: %s", sym, exc)

            final_status = "cancelled" if self._cancel_event.is_set() else "completed"
            self._status = self._status.model_copy(
                update={
                    "status": final_status,
                    "progress_pct": 100.0 if final_status == "completed" else self._status.progress_pct,
                    "message": (
                        "Sync paused. Fetched bars and funding rates are saved locally (resumable)."
                        if final_status == "cancelled"
                        else f"Sync completed! Saved {self._status.fetched_bars} {interval} bars and {self._status.fetched_funding} funding records."
                    ),
                    "updated_at": int(time.time()),
                }
            )
        except asyncio.CancelledError:
            self._status = self._status.model_copy(
                update={
                    "status": "cancelled",
                    "message": "Sync cancelled; fetched data retained locally.",
                    "updated_at": int(time.time()),
                }
            )
        except Exception as exc:
            logger.warning("Historical sync failed: %s", exc)
            self._status = self._status.model_copy(
                update={
                    "status": "error",
                    "error": str(exc),
                    "message": f"Sync interrupted (partial data saved; click Sync to resume): {exc}",
                    "updated_at": int(time.time()),
                }
            )
