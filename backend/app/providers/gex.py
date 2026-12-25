"""API-key-free Options Gamma Exposure (GEX / Gamma Flip) and FINRA/CFTC market positioning provider."""

from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone
import json
import logging
import math
import time
from typing import Any, Literal

import yfinance as yf

from app.core.http_safe import safe_fetch_text
from app.models import (
    CftcPositioningModel,
    GexLevelsResponse,
    GexStrikeModel,
    MarketPositioningResponse,
    ShortCrowdingSymbolModel,
)

logger = logging.getLogger("openview.gex")

_GEX_CACHE_TTL_SEC = 900.0
_GEX_ERR_COOLDOWN_SEC = 60.0
_FINRA_CACHE_TTL_SEC = 4 * 3600.0
_CFTC_CACHE_TTL_SEC = 12 * 3600.0

_UNSUPPORTED_SUFFIXES = ("-USD", "-USDT", "-USDC", "=X")
_UNSUPPORTED_EXACT = {"XAUUSD", "XAGUSD", "BTCUSDT", "ETHUSDT", "SOLUSDT"}

_INDEX_CHAIN_FALLBACK: dict[str, tuple[str, str]] = {
    "SPX": ("^SPX", "SPY"),
    "^SPX": ("^SPX", "SPY"),
    "^GSPC": ("^SPX", "SPY"),
    "NDX": ("^NDX", "QQQ"),
    "^NDX": ("^NDX", "QQQ"),
}

_FUTURES_PROXY: dict[str, str] = {
    "^SPX": "ES=F",
    "^GSPC": "ES=F",
    "SPY": "ES=F",
    "^NDX": "NQ=F",
    "QQQ": "NQ=F",
}


def bs_gamma(spot: float, strike: float, t_years: float, sigma: float, r: float = 0.045) -> float:
    """Analytical Black-Scholes gamma fallback when option chain gamma is missing or zero."""
    if spot <= 0 or strike <= 0 or t_years <= 1e-6 or sigma <= 1e-4:
        return 0.0
    sqrt_t = math.sqrt(t_years)
    d1 = (math.log(spot / strike) + (r + 0.5 * sigma * sigma) * t_years) / (sigma * sqrt_t)
    pdf_d1 = math.exp(-0.5 * d1 * d1) / math.sqrt(2.0 * math.pi)
    return max(0.0, pdf_d1 / (spot * sigma * sqrt_t))


def is_gex_supported_symbol(symbol: str) -> bool:
    s = symbol.strip().upper()
    if not s:
        return False
    if s in _UNSUPPORTED_EXACT:
        return False
    if any(s.endswith(suf) for suf in _UNSUPPORTED_SUFFIXES):
        return False
    if s.endswith("-SWAP") or s.endswith("=F"):
        return False
    return True


def _compute_gamma_flip(strikes_sorted: list[GexStrikeModel], spot: float) -> float | None:
    """Linearly interpolate the zero-crossing gamma flip strike nearest to spot."""
    if len(strikes_sorted) < 2:
        return None
    flips: list[float] = []
    for i in range(len(strikes_sorted) - 1):
        a = strikes_sorted[i]
        b = strikes_sorted[i + 1]
        if a.net_gex_m == 0.0:
            flips.append(a.strike)
        elif (a.net_gex_m < 0.0 < b.net_gex_m) or (a.net_gex_m > 0.0 > b.net_gex_m):
            denom = b.net_gex_m - a.net_gex_m
            if abs(denom) > 1e-12:
                frac = (0.0 - a.net_gex_m) / denom
                flips.append(a.strike + frac * (b.strike - a.strike))
    if not flips:
        return None
    nearest = min(flips, key=lambda x: abs(x - spot))
    return round(float(nearest), 2)


def _years_to_expiry(exp_str: str, now_utc: datetime) -> float:
    try:
        dt = datetime.strptime(exp_str, "%Y-%m-%d").replace(hour=20, minute=0, tzinfo=timezone.utc)
        diff = (dt - now_utc).total_seconds()
        # Floor 0DTE time-to-expiry at 1.5h to prevent gamma singularity blow-up
        return max(1.5 / (24.0 * 365.0), diff / (86400.0 * 365.0))
    except Exception:
        return 7.0 / 365.0


class GexProvider:
    """No-API-key provider for options GEX, FINRA off-exchange short crowding, and CFTC TFF positioning."""

    def __init__(self) -> None:
        self._gex_cache: dict[str, tuple[float, GexLevelsResponse]] = {}
        self._gex_err_until: dict[str, float] = {}
        self._gex_locks: dict[str, asyncio.Lock] = {}
        self._finra_cache: tuple[float, dict[str, tuple[float, str]]] | None = None
        self._cftc_cache: tuple[float, list[CftcPositioningModel]] | None = None
        self._pos_cache: tuple[float, MarketPositioningResponse] | None = None

    def _lock_for(self, key: str) -> asyncio.Lock:
        if key not in self._gex_locks:
            self._gex_locks[key] = asyncio.Lock()
        return self._gex_locks[key]

    @staticmethod
    def _estimate_spot_with_futures(ticker_sym: str, ticker: yf.Ticker) -> tuple[float | None, Literal["cash", "futures_implied", "unavailable"], str | None]:
        spot: float | None = None
        source: Literal["cash", "futures_implied", "unavailable"] = "unavailable"
        fut_sym: str | None = _FUTURES_PROXY.get(ticker_sym)
        try:
            hist = ticker.history(period="5d", interval="1d")
            if hist is not None and not hist.empty:
                spot = float(hist["Close"].dropna().iloc[-1])
                source = "cash"
            fast = getattr(ticker, "fast_info", None)
            if fast is not None:
                lp = getattr(fast, "last_price", None)
                if lp and float(lp) > 0:
                    spot = float(lp)
                    source = "cash"
        except Exception:
            pass

        # Estimate implied spot from ES=F / NQ=F outside RTH for SPX/NDX
        if spot and spot > 0 and ticker_sym in ("^SPX", "^GSPC", "^NDX") and fut_sym:
            try:
                now_et = datetime.now(timezone(timedelta(hours=-4)))
                is_rth = now_et.weekday() < 5 and ((now_et.hour == 9 and now_et.minute >= 30) or (10 <= now_et.hour < 16))
                if not is_rth:
                    fut_hist = yf.Ticker(fut_sym).history(period="2d", interval="5m")
                    if fut_hist is not None and len(fut_hist) >= 2:
                        fut_last = float(fut_hist["Close"].dropna().iloc[-1])
                        fut_prev = float(fut_hist["Close"].dropna().iloc[0])
                        if fut_prev > 0 and fut_last > 0:
                            implied = spot * (fut_last / fut_prev)
                            # Only accept futures-implied spot within 8% deviation
                            if abs(implied - spot) / spot < 0.08:
                                return round(implied, 2), "futures_implied", fut_sym
            except Exception:
                pass
        return (round(spot, 4) if spot and spot > 0 else None), source, fut_sym if source == "futures_implied" else None

    def _compute_gex_sync(self, symbol: str) -> GexLevelsResponse:
        norm = symbol.strip().upper()
        now_ts = int(time.time())
        if not is_gex_supported_symbol(norm):
            return GexLevelsResponse(
                symbol=norm,
                resolved_symbol=norm,
                supported=False,
                updated_at=now_ts,
                spot_source="unavailable",
                note=f"{norm} is a crypto/FX/futures symbol without US equity options GEX data",
            )

        candidates = [norm]
        if norm in _INDEX_CHAIN_FALLBACK:
            primary, etf_fb = _INDEX_CHAIN_FALLBACK[norm]
            candidates = [primary, etf_fb]

        resolved = norm
        chosen_ticker: yf.Ticker | None = None
        expirations: list[str] = []
        spot: float | None = None
        spot_src: Literal["cash", "futures_implied", "unavailable"] = "unavailable"
        fut_sym: str | None = None

        for cand in candidates:
            try:
                tk = yf.Ticker(cand)
                opts = list(tk.options or [])
                if not opts:
                    time.sleep(0.3)
                    opts = list(yf.Ticker(cand).options or [])
                if opts:
                    resolved = cand
                    chosen_ticker = tk
                    expirations = opts[:3]
                    spot, spot_src, fut_sym = self._estimate_spot_with_futures(cand, tk)
                    break
            except Exception as exc:
                logger.debug("GEX candidate %s lookup failed: %s", cand, exc)
                continue

        if chosen_ticker is None or not expirations or not spot or spot <= 0:
            return GexLevelsResponse(
                symbol=norm,
                resolved_symbol=resolved,
                supported=True,
                updated_at=now_ts,
                spot=spot,
                spot_source=spot_src,
                futures_symbol=fut_sym,
                note=f"No Yahoo options chain data available for {norm} (rate-limited or no listed options)",
            )

        return self.build_gex_from_chains(
            symbol=norm,
            resolved_symbol=resolved,
            spot=spot,
            spot_source=spot_src,
            futures_symbol=fut_sym,
            expirations=expirations,
            chain_fetcher=lambda exp: chosen_ticker.option_chain(exp),
            updated_at=now_ts,
        )

    @staticmethod
    def build_gex_from_chains(
        *,
        symbol: str,
        resolved_symbol: str,
        spot: float,
        spot_source: Literal["cash", "futures_implied", "unavailable"],
        futures_symbol: str | None,
        expirations: list[str],
        chain_fetcher: Any,
        updated_at: int | None = None,
    ) -> GexLevelsResponse:
        now_ts = updated_at or int(time.time())
        now_utc = datetime.fromtimestamp(now_ts, tz=timezone.utc)
        strike_acc: dict[float, dict[str, float]] = {}
        total_call_oi = 0
        total_put_oi = 0
        loaded_exps: list[str] = []

        for exp in expirations:
            try:
                chain = chain_fetcher(exp)
            except Exception:
                continue
            t_yr = _years_to_expiry(exp, now_utc)
            calls = getattr(chain, "calls", None)
            puts = getattr(chain, "puts", None)
            has_rows = False

            if calls is not None and not getattr(calls, "empty", True):
                has_rows = True
                for row in calls.itertuples(index=False):
                    k = float(getattr(row, "strike", 0.0) or 0.0)
                    oi_raw = getattr(row, "openInterest", 0) or 0
                    oi = 0 if (isinstance(oi_raw, float) and math.isnan(oi_raw)) else int(oi_raw)
                    iv_raw = getattr(row, "impliedVolatility", 0.30) or 0.30
                    iv = 0.30 if (isinstance(iv_raw, float) and math.isnan(iv_raw)) else float(iv_raw)
                    gamma_raw = getattr(row, "gamma", None)
                    gamma = (
                        float(gamma_raw)
                        if (gamma_raw is not None and not (isinstance(gamma_raw, float) and math.isnan(gamma_raw)) and float(gamma_raw) > 0)
                        else bs_gamma(spot, k, t_yr, max(0.05, iv))
                    )
                    if k <= 0 or oi <= 0:
                        continue
                    total_call_oi += oi
                    gex_m = (oi * gamma * 100.0 * spot * spot * 0.01) / 1_000_000.0
                    slot = strike_acc.setdefault(k, {"call_oi": 0.0, "put_oi": 0.0, "call_gex": 0.0, "put_gex": 0.0})
                    slot["call_oi"] += oi
                    slot["call_gex"] += gex_m

            if puts is not None and not getattr(puts, "empty", True):
                has_rows = True
                for row in puts.itertuples(index=False):
                    k = float(getattr(row, "strike", 0.0) or 0.0)
                    oi_raw = getattr(row, "openInterest", 0) or 0
                    oi = 0 if (isinstance(oi_raw, float) and math.isnan(oi_raw)) else int(oi_raw)
                    iv_raw = getattr(row, "impliedVolatility", 0.30) or 0.30
                    iv = 0.30 if (isinstance(iv_raw, float) and math.isnan(iv_raw)) else float(iv_raw)
                    gamma_raw = getattr(row, "gamma", None)
                    gamma = (
                        float(gamma_raw)
                        if (gamma_raw is not None and not (isinstance(gamma_raw, float) and math.isnan(gamma_raw)) and float(gamma_raw) > 0)
                        else bs_gamma(spot, k, t_yr, max(0.05, iv))
                    )
                    if k <= 0 or oi <= 0:
                        continue
                    total_put_oi += oi
                    gex_m = (oi * gamma * 100.0 * spot * spot * 0.01) / 1_000_000.0
                    slot = strike_acc.setdefault(k, {"call_oi": 0.0, "put_oi": 0.0, "call_gex": 0.0, "put_gex": 0.0})
                    slot["put_oi"] += oi
                    slot["put_gex"] += gex_m

            if has_rows:
                loaded_exps.append(exp)

        if not strike_acc:
            return GexLevelsResponse(
                symbol=symbol,
                resolved_symbol=resolved_symbol,
                supported=True,
                updated_at=now_ts,
                spot=spot,
                spot_source=spot_source,
                futures_symbol=futures_symbol,
                expirations=loaded_exps,
                note="No active open-interest option contracts found",
            )

        all_strikes: list[GexStrikeModel] = []
        for k in sorted(strike_acc.keys()):
            s = strike_acc[k]
            c_gex = round(s["call_gex"], 4)
            p_gex = round(-s["put_gex"], 4)
            net_gex = round(c_gex + p_gex, 4)
            all_strikes.append(
                GexStrikeModel(
                    strike=round(k, 2),
                    call_oi=int(s["call_oi"]),
                    put_oi=int(s["put_oi"]),
                    call_gex_m=c_gex,
                    put_gex_m=p_gex,
                    net_gex_m=net_gex,
                )
            )

        # Focus on strikes within +/-22% of spot to exclude deep OTM noise
        near = [x for x in all_strikes if abs(x.strike - spot) / max(spot, 1e-6) <= 0.22]
        focus = near if len(near) >= 4 else all_strikes

        call_wall_row = max(focus, key=lambda x: x.call_gex_m)
        put_wall_row = min(focus, key=lambda x: x.put_gex_m)
        call_wall = call_wall_row.strike if call_wall_row.call_gex_m > 0 else None
        put_wall = put_wall_row.strike if put_wall_row.put_gex_m < 0 else None
        gamma_flip = _compute_gamma_flip(focus, spot)

        total_net_gex = round(sum(x.net_gex_m for x in focus), 3)
        if total_net_gex > 0.05:
            regime: Literal["POSITIVE_GAMMA", "NEGATIVE_GAMMA", "NEUTRAL"] = "POSITIVE_GAMMA"
        elif total_net_gex < -0.05:
            regime = "NEGATIVE_GAMMA"
        else:
            regime = "NEUTRAL"

        pc_ratio = round(total_put_oi / total_call_oi, 3) if total_call_oi > 0 else None
        # Return the 24 strikes nearest to spot for chart/bar display
        closest = sorted(focus, key=lambda x: abs(x.strike - spot))[:24]
        closest.sort(key=lambda x: x.strike)

        note = f"Estimated from {resolved_symbol} ({len(loaded_exps)} nearest expirations)"
        if resolved_symbol != symbol:
            note = f"{symbol} index chain proxied via {resolved_symbol} ({len(loaded_exps)} nearest expirations)"
        if spot_source == "futures_implied" and futures_symbol:
            note += f" · Extended-hours ref {futures_symbol}"

        return GexLevelsResponse(
            symbol=symbol,
            resolved_symbol=resolved_symbol,
            supported=True,
            updated_at=now_ts,
            spot=round(spot, 2),
            spot_source=spot_source,
            futures_symbol=futures_symbol,
            expirations=loaded_exps,
            call_wall=call_wall,
            put_wall=put_wall,
            gamma_flip=gamma_flip,
            net_gex_m=total_net_gex,
            regime=regime,
            put_call_oi_ratio=pc_ratio,
            strikes=closest,
            note=note,
        )

    async def get_gex_levels(self, symbol: str, force_refresh: bool = False) -> GexLevelsResponse:
        norm = symbol.strip().upper()
        if not is_gex_supported_symbol(norm):
            return GexLevelsResponse(
                symbol=norm,
                resolved_symbol=norm,
                supported=False,
                updated_at=int(time.time()),
                spot_source="unavailable",
                note=f"No US equity options GEX data for {norm}",
            )

        now = time.monotonic()
        cached = self._gex_cache.get(norm)
        if not force_refresh and cached and (now - cached[0]) < _GEX_CACHE_TTL_SEC:
            return cached[1]
        if not force_refresh and self._gex_err_until.get(norm, 0.0) > now and cached:
            return cached[1]

        async with self._lock_for(norm):
            now = time.monotonic()
            cached = self._gex_cache.get(norm)
            if not force_refresh and cached and (now - cached[0]) < _GEX_CACHE_TTL_SEC:
                return cached[1]
            try:
                res = await asyncio.to_thread(self._compute_gex_sync, norm)
                self._gex_cache[norm] = (now, res)
                self._gex_err_until.pop(norm, None)
                return res
            except Exception as exc:
                self._gex_err_until[norm] = now + _GEX_ERR_COOLDOWN_SEC
                logger.warning("GEX fetch error for %s: %s", norm, exc)
                if cached:
                    return cached[1]
                return GexLevelsResponse(
                    symbol=norm,
                    resolved_symbol=norm,
                    supported=True,
                    updated_at=int(time.time()),
                    spot_source="unavailable",
                    note=f"GEX temporarily unavailable: {exc}",
                )

    async def _fetch_finra_short_ratios(self, force_refresh: bool = False) -> dict[str, tuple[float, str]]:
        """Fetch FINRA CNMS daily off-exchange short volume; returns 5-day avg short ratio (%) for SPY/QQQ."""
        now = time.monotonic()
        if not force_refresh and self._finra_cache and (now - self._finra_cache[0]) < _FINRA_CACHE_TTL_SEC:
            return self._finra_cache[1]

        targets = {"SPY", "QQQ"}
        ratios: dict[str, list[tuple[str, float]]] = {s: [] for s in targets}
        today = datetime.now(timezone(timedelta(hours=-4))).date()
        # Look back up to 14 calendar days to collect the 5 latest trading days
        for delta in range(0, 14):
            if all(len(v) >= 5 for v in ratios.values()):
                break
            d = today - timedelta(days=delta)
            if d.weekday() >= 5:
                continue
            ymd = d.strftime("%Y%m%d")
            url = f"https://cdn.finra.org/equity/regsho/daily/CNMSshvol{ymd}.txt"
            try:
                _, text = await safe_fetch_text(url, max_bytes=15_000_000, headers={"User-Agent": "OpenTradeView/1.0"})
                for line in text.splitlines():
                    parts = line.split("|")
                    if len(parts) < 5:
                        continue
                    sym = parts[1].strip().upper()
                    if sym not in targets:
                        continue
                    short_vol = float(parts[2] or 0)
                    total_vol = float(parts[4] or 0)
                    if total_vol > 0:
                        ratios[sym].append((d.strftime("%Y-%m-%d"), (short_vol / total_vol) * 100.0))
            except Exception:
                continue

        out: dict[str, tuple[float, str]] = {}
        for sym, rows in ratios.items():
            if rows:
                avg_ratio = round(sum(r for _, r in rows[:5]) / len(rows[:5]), 2)
                latest_date = rows[0][0]
                out[sym] = (avg_ratio, latest_date)
        if out:
            self._finra_cache = (now, out)
        elif self._finra_cache:
            return self._finra_cache[1]
        return out

    async def _fetch_cftc_tff(self, force_refresh: bool = False) -> list[CftcPositioningModel]:
        """Fetch CFTC TFF futures-only weekly report (ES & NQ leveraged funds & asset managers net positioning and 52W percentile)."""
        now = time.monotonic()
        if not force_refresh and self._cftc_cache and (now - self._cftc_cache[0]) < _CFTC_CACHE_TTL_SEC:
            return self._cftc_cache[1]

        contracts = [
            ("ES", "E-MINI S&P 500 - CHICAGO MERCANTILE EXCHANGE", "13874A"),
            ("NQ", "NASDAQ-100 CONSOLIDATED - CHICAGO MERCANTILE EXCHANGE", "209742"),
        ]
        results: list[CftcPositioningModel] = []
        for code, _, cftc_code in contracts:
            url = (
                "https://publicreporting.cftc.gov/resource/gpe5-46if.json"
                f"?$where=cftc_contract_market_code='{cftc_code}'&$order=report_date_as_yyyy_mm_dd%20DESC&$limit=52"
            )
            try:
                _, raw_json = await safe_fetch_text(url, max_bytes=800_000, headers={"User-Agent": "OpenTradeView/1.0"})
                rows = json.loads(raw_json)
                if not isinstance(rows, list) or not rows:
                    continue
                lev_nets: list[int] = []
                am_nets: list[int] = []
                latest_date = str(rows[0].get("report_date_as_yyyy_mm_dd") or "")[:10]
                for row in rows:
                    try:
                        lev_l = int(float(row.get("lev_money_positions_long") or 0))
                        lev_s = int(float(row.get("lev_money_positions_short") or 0))
                        am_l = int(float(row.get("asset_mgr_positions_long") or 0))
                        am_s = int(float(row.get("asset_mgr_positions_short") or 0))
                        lev_nets.append(lev_l - lev_s)
                        am_nets.append(am_l - am_s)
                    except Exception:
                        continue
                if not lev_nets:
                    continue
                cur_lev = lev_nets[0]
                cur_am = am_nets[0]
                lev_pct = round(sum(1 for v in lev_nets if v <= cur_lev) / len(lev_nets) * 100.0, 1)
                am_pct = round(sum(1 for v in am_nets if v <= cur_am) / len(am_nets) * 100.0, 1)
                results.append(
                    CftcPositioningModel(
                        contract=code,
                        name="E-mini S&P 500" if code == "ES" else "E-mini Nasdaq-100",
                        report_date=latest_date or None,
                        lev_net=cur_lev,
                        lev_pct_52w=lev_pct,
                        am_net=cur_am,
                        am_pct_52w=am_pct,
                    )
                )
            except Exception as exc:
                logger.debug("CFTC TFF fetch failed for %s: %s", code, exc)
                continue

        if results:
            self._cftc_cache = (now, results)
        elif self._cftc_cache:
            return self._cftc_cache[1]
        return results

    async def get_market_positioning(self, force_refresh: bool = False) -> MarketPositioningResponse:
        now = time.monotonic()
        if not force_refresh and self._pos_cache and (now - self._pos_cache[0]) < 900.0:
            return self._pos_cache[1]

        finra_task = asyncio.create_task(self._fetch_finra_short_ratios(force_refresh))
        cftc_task = asyncio.create_task(self._fetch_cftc_tff(force_refresh))
        spy_gex_task = asyncio.create_task(self.get_gex_levels("SPY", force_refresh=False))
        qqq_gex_task = asyncio.create_task(self.get_gex_levels("QQQ", force_refresh=False))

        finra_map, cftc_list, spy_gex, qqq_gex = await asyncio.gather(
            finra_task, cftc_task, spy_gex_task, qqq_gex_task, return_exceptions=True
        )
        warnings: list[str] = []
        if isinstance(finra_map, Exception):
            warnings.append(f"FINRA short-volume data unavailable: {finra_map}")
            finra_map = {}
        if isinstance(cftc_list, Exception):
            warnings.append(f"CFTC institutional positioning unavailable: {cftc_list}")
            cftc_list = []

        gex_by_sym = {
            "SPY": spy_gex if not isinstance(spy_gex, Exception) else None,
            "QQQ": qqq_gex if not isinstance(qqq_gex, Exception) else None,
        }
        short_rows: list[ShortCrowdingSymbolModel] = []
        for sym in ("SPY", "QQQ"):
            f_entry = finra_map.get(sym) if isinstance(finra_map, dict) else None
            g_entry = gex_by_sym.get(sym)
            short_rows.append(
                ShortCrowdingSymbolModel(
                    symbol=sym,
                    short_vol_ratio_5d=f_entry[0] if f_entry else None,
                    short_vol_date=f_entry[1] if f_entry else None,
                    put_call_oi_ratio=g_entry.put_call_oi_ratio if g_entry else None,
                    gamma_regime=g_entry.regime if g_entry else "NEUTRAL",
                )
            )

        res = MarketPositioningResponse(
            updated_at=int(time.time()),
            short_crowding=short_rows,
            cftc=cftc_list if isinstance(cftc_list, list) else [],
            warnings=warnings,
        )
        self._pos_cache = (now, res)
        return res
