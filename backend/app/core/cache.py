"""Bounded in-memory cache with LRU capacity cap and TTL to prevent unbounded growth."""

from __future__ import annotations

import time
from collections import OrderedDict
from typing import Generic, TypeVar

K = TypeVar("K")
V = TypeVar("V")


class TTLCache(Generic[K, V]):
    """Lightweight bounded LRU + TTL dictionary cache."""

    def __init__(self, maxsize: int = 512, default_ttl: float = 120.0) -> None:
        self._maxsize = max(1, int(maxsize))
        self._default_ttl = max(0.1, float(default_ttl))
        self._data: OrderedDict[K, tuple[float, V]] = OrderedDict()

    def get(self, key: K, ttl: float | None = None) -> V | None:
        item = self._data.get(key)
        if item is None:
            return None
        ts, val = item
        limit = self._default_ttl if ttl is None else ttl
        if (time.monotonic() - ts) > limit:
            self._data.pop(key, None)
            return None
        self._data.move_to_end(key)
        return val

    def set(self, key: K, value: V) -> None:
        self._data[key] = (time.monotonic(), value)
        self._data.move_to_end(key)
        while len(self._data) > self._maxsize:
            self._data.popitem(last=False)

    def delete(self, key: K) -> None:
        self._data.pop(key, None)

    def clear(self) -> None:
        self._data.clear()

    def __len__(self) -> int:
        return len(self._data)
