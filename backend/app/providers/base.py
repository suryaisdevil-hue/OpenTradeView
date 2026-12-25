"""Pluggable market data provider abstract interface."""

from abc import ABC, abstractmethod
from typing import Any, Literal

from app.models import (
    AnalystRatingsModel,
    BarModel,
    FundamentalsResponse,
    MarketEventModel,
    NewsItemModel,
    QuoteModel,
    SearchResultModel,
)


class MarketDataProvider(ABC):
    """Base class for market data providers."""

    @abstractmethod
    async def fetch_bars(self, symbol: str, interval: str, period: str | None = None) -> list[BarModel]:
        """Fetch historical OHLCV bars for the given symbol and interval."""

    async def fetch_bars_deep_history(self, symbol: str, interval: str) -> list[BarModel]:
        return await self.fetch_bars(symbol, interval, period=None)

    async def fetch_bars_range(
        self,
        symbol: str,
        interval: str,
        start_ts: int,
        end_ts: int,
        *,
        max_pages: int = 35,
    ) -> list[BarModel]:
        """Fetch historical bars within a Unix timestamp range (defaults to slicing recent bars)."""
        bars = await self.fetch_bars(symbol, interval, period=None)
        return [b for b in bars if start_ts <= b.ts <= end_ts]

    @abstractmethod
    async def fetch_quote(self, symbol: str) -> QuoteModel:
        """Fetch the latest quote snapshot for a symbol."""

    @abstractmethod
    async def search_symbols(self, query: str) -> list[SearchResultModel]:
        """Search symbols for autocomplete results."""

    @abstractmethod
    async def fetch_summary(self, symbol: str) -> dict[str, Any]:
        """Fetch summary and fundamental overview for a symbol."""

    async def fetch_events(self, symbol: str) -> list[MarketEventModel]:
        return []

    async def fetch_news(self, symbol: str) -> list[NewsItemModel]:
        """Fetch news items for a symbol; defaults to reusing fetch_fundamentals."""
        return (await self.fetch_fundamentals(symbol, "annual")).news

    async def fetch_fundamentals(
        self, symbol: str, period_type: Literal["annual", "quarterly"] = "annual"
    ) -> FundamentalsResponse:
        return FundamentalsResponse(
            symbol=symbol.strip().upper(),
            period_type=period_type,
            income=[],
            balance=[],
            cashflow=[],
            ratings=AnalystRatingsModel(),
            news=[],
        )
