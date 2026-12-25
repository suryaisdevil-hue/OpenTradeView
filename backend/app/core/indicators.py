"""Unified backend technical indicator and numeric normalization kernels (pure scalar hot paths)."""

from __future__ import annotations

import math
from typing import Any, Sequence


def clean_float(val: Any, default: float | None = None) -> float | None:
    if val is None:
        return default
    try:
        num = float(val)
        return num if math.isfinite(num) else default
    except (TypeError, ValueError):
        return default


def clean_nonneg_float(val: Any) -> float | None:
    num = clean_float(val)
    return None if (num is None or num < 0) else num


def sma_last2(values: Sequence[float], period: int) -> tuple[float, float] | None:
    """Compute the last two SMA values for crossover detection in O(P) without array allocation."""
    p = max(1, int(period))
    n = len(values)
    if n < p + 1:
        return None
    cur = sum(values[n - p : n]) / p
    prev = sum(values[n - p - 1 : n - 1]) / p
    return prev, cur


def rsi_wilder_last(values: Sequence[float], period: int = 14) -> float | None:
    """Compute the latest Wilder RSI value (returns None if insufficient data, 50.0 on flat zero-volatility series)."""
    n = len(values)
    p = max(2, int(period))
    if n <= p:
        return None
    gain_sum = 0.0
    loss_sum = 0.0
    prev = float(values[0])
    for i in range(1, p + 1):
        cur = float(values[i])
        d = cur - prev
        if d > 0.0:
            gain_sum += d
        elif d < 0.0:
            loss_sum -= d
        prev = cur
    avg_gain = gain_sum / p
    avg_loss = loss_sum / p
    p1 = p - 1.0
    for i in range(p + 1, n):
        cur = float(values[i])
        d = cur - prev
        avg_gain = (avg_gain * p1 + (d if d > 0.0 else 0.0)) / p
        avg_loss = (avg_loss * p1 + (-d if d < 0.0 else 0.0)) / p
        prev = cur
    if avg_loss == 0.0:
        return 100.0 if avg_gain > 0.0 else 50.0
    return 100.0 - (100.0 / (1.0 + avg_gain / avg_loss))


def macd_last2(
    values: Sequence[float],
    fast: int = 12,
    slow: int = 26,
    signal: int = 9,
) -> tuple[float, float, float, float] | None:
    """Return (prev_dif, prev_dea, cur_dif, cur_dea), or None if insufficient data."""
    f = max(2, int(fast))
    s = max(f + 1, int(slow))
    sig = max(2, int(signal))
    if len(values) < s + sig:
        return None
    af, one_f = 2.0 / (f + 1.0), 1.0 - 2.0 / (f + 1.0)
    as_, one_s = 2.0 / (s + 1.0), 1.0 - 2.0 / (s + 1.0)
    asig, one_sig = 2.0 / (sig + 1.0), 1.0 - 2.0 / (sig + 1.0)
    ef = es = float(values[0])
    dif = dea = prev_dif = prev_dea = 0.0
    for v in values[1:]:
        ef = af * v + one_f * ef
        es = as_ * v + one_s * es
        prev_dif, prev_dea = dif, dea
        dif = ef - es
        dea = asig * dif + one_sig * dea
    return prev_dif, prev_dea, dif, dea
