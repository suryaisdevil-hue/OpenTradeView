"""Background incremental bar archiver and retention cleanup service."""

import asyncio
import logging
import time

from app.config import settings
from app.core.periodic import PeriodicTask
from app.core.timeframes import INCREMENTAL_PERIOD_MAP, aggregate_bars
from app.db import get_db
from app.providers.overnight import fetch_watchlist_overnight_entries
from app.services.bar_store import BarStoreService
from app.sessions import detect_market_type

logger = logging.getLogger("openview.archiver")
ARCHIVE_INTERVALS = ("1m", "5m", "15m", "1h", "1d")
_ACTIVE_24H_MARKETS = frozenset({"futures", "forex", "crypto"})


class BackgroundArchiver(PeriodicTask):
    task_name = "openview-archiver"

    def __init__(
        self,
        bar_store: BarStoreService,
        interval_sec: int = 300,
        db_path: str | None = None,
        batch_size: int = 15,
        enable_overnight_backfill: bool | None = None,
    ) -> None:
        super().__init__()
        self.bar_store = bar_store
        self.interval_sec = max(60, interval_sec)
        self.db_path = db_path
        self.batch_size = max(1, batch_size)
        self.enable_overnight_backfill = (
            settings.openview_enable_overnight_backfill
            if enable_overnight_backfill is None
            else enable_overnight_backfill
        )
        self._cursor = 0
        self.last_run_at: int = 0
        self.last_archived_bars: int = 0
        self.last_pruned_bars: int = 0

    def _get_watchlist_symbols(self) -> list[str]:
        with get_db(self.db_path) as conn:
            rows = conn.execute("SELECT symbol FROM watchlist ORDER BY sort_order ASC, added_at ASC").fetchall()
        return [str(r["symbol"]) for r in rows]

    def _next_batch(self, symbols: list[str]) -> list[str]:
        n = len(symbols)
        if n <= self.batch_size:
            self._cursor = 0
            return symbols
        start = self._cursor % n
        batch = [symbols[(start + i) % n] for i in range(self.batch_size)]
        self._cursor = (start + self.batch_size) % n
        return batch

    async def backfill_watchlist_overnight(self, full_history: bool = False) -> int:
        if not self.enable_overnight_backfill:
            return 0
        symbols = await asyncio.to_thread(self._get_watchlist_symbols)
        if not symbols:
            return 0
        try:
            entries = await fetch_watchlist_overnight_entries(symbols, full_history=full_history)
            if not entries:
                return 0
            saved = await asyncio.to_thread(self.bar_store.save_overnight_bars_batch, entries)
            logger.info("US overnight backfill completed (%s): %d bars", "full" if full_history else "rolling", saved)
            return saved
        except Exception as exc:
            logger.warning("US overnight backfill error: %s", exc)
            return 0

    async def sync_active_non_us_markets(self) -> int:
        """Refresh all 24h non-US watchlist symbols (futures, commodities, FX, crypto) and derived intervals."""
        symbols = await asyncio.to_thread(self._get_watchlist_symbols)
        targets = [s for s in symbols if detect_market_type(s) in _ACTIVE_24H_MARKETS]
        if not targets:
            return 0
        total_saved = 0
        for sym in targets:
            if self._stop_event.is_set():
                break
            try:
                bars_1m = await self.bar_store.provider.fetch_bars(sym, "1m", period="1d")
                if bars_1m:
                    total_saved += await asyncio.to_thread(self.bar_store.save_bars, sym, "1m", bars_1m)
                    for iv, sec in (("2m", 120), ("3m", 180)):
                        if (agg := aggregate_bars(sym, bars_1m, sec, iv)):
                            total_saved += await asyncio.to_thread(self.bar_store.save_bars, sym, iv, agg)
            except Exception as exc:
                logger.debug("24h 1m sync skipped for %s: %s", sym, exc)
            try:
                bars_5m = await self.bar_store.provider.fetch_bars(sym, "5m", period="5d")
                if bars_5m:
                    total_saved += await asyncio.to_thread(self.bar_store.save_bars, sym, "5m", bars_5m)
                    for iv, sec in (("10m", 600), ("15m", 900), ("30m", 1800)):
                        if (agg := aggregate_bars(sym, bars_5m, sec, iv)):
                            total_saved += await asyncio.to_thread(self.bar_store.save_bars, sym, iv, agg)
            except Exception as exc:
                logger.debug("24h 5m sync skipped for %s: %s", sym, exc)
            await asyncio.sleep(0.15)
        if total_saved > 0:
            logger.info("24h futures/FX/crypto sync completed: %d symbols, %d bars", len(targets), total_saved)
        return total_saved

    async def run_once(self) -> int:
        symbols = self._next_batch(await asyncio.to_thread(self._get_watchlist_symbols))
        total_saved = 0
        for sym in symbols:
            if self._stop_event.is_set():
                break
            for iv in ARCHIVE_INTERVALS:
                if self._stop_event.is_set():
                    break
                try:
                    bars = await self.bar_store.provider.fetch_bars(sym, iv, period=INCREMENTAL_PERIOD_MAP.get(iv, "1mo"))
                    if bars:
                        total_saved += await asyncio.to_thread(self.bar_store.save_bars, sym, iv, bars)
                except Exception as exc:
                    logger.debug("Archive skipped for %s %s: %s", sym, iv, exc)
                await asyncio.sleep(0.35)
        if not self._stop_event.is_set():
            total_saved += await self.backfill_watchlist_overnight(full_history=False)
        self.last_archived_bars = total_saved
        self.last_pruned_bars = await asyncio.to_thread(self.bar_store.prune_old_bars)
        return total_saved

    async def _run_loop(self) -> None:
        if await self._sleep_or_stop(5):
            return
        await asyncio.gather(
            self.backfill_watchlist_overnight(full_history=True),
            self.sync_active_non_us_markets(),
            return_exceptions=True,
        )
        if await self._sleep_or_stop(5):
            return
        while not self._stop_event.is_set():
            try:
                saved = await self.run_once()
                if not self._stop_event.is_set():
                    saved += await self.sync_active_non_us_markets()
                    self.last_archived_bars = saved
                self.last_run_at = int(time.time())
            except Exception as exc:
                logger.warning("Background archive cycle error: %s", exc)
            if await self._sleep_or_stop(self.interval_sec):
                break
