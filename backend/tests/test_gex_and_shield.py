"""期权 GEX、5 维宏观风控护盾、A/B/C 抄底扫描与量化护盾联动的单元测试。"""

from __future__ import annotations

from types import SimpleNamespace

import numpy as np
import pandas as pd
import pytest

from app.db import init_db
from app.models import (
    MarketBreadthModel,
    MarketBreadthPairModel,
    MarketOverviewResponse,
    QuantBotModel,
    QuantInstrumentRuleModel,
)
from app.providers.composite import CompositeMarketDataProvider
from app.providers.gex import GexProvider, bs_gamma, is_gex_supported_symbol
from app.services.bar_store import BarStoreService
from app.services.market_hub import compute_macro_shield_from_inputs, evaluate_dip_pullback_signal
from app.services.quant_engine import QuantEngine
from app.services.streamer import QuoteStreamer


def test_gex_gamma_and_levels_interpolation():
    """验证 Black-Scholes Gamma 为正，且 Call Wall / Put Wall / Gamma Flip 计算正确。"""
    g = bs_gamma(spot=500.0, strike=500.0, t_years=14.0 / 365.0, sigma=0.20)
    assert g > 0.01

    assert is_gex_supported_symbol("AAPL") is True
    assert is_gex_supported_symbol("SPY") is True
    assert is_gex_supported_symbol("BTC-USDT-SWAP") is False
    assert is_gex_supported_symbol("XAUUSD") is False

    # 构造期权链：480 Put 集中（负GEX），520 Call 集中（正GEX），在 495-505 之间发生负转正 Flip
    calls_df = pd.DataFrame(
        [
            {"strike": 480.0, "openInterest": 100, "impliedVolatility": 0.24, "gamma": 0.005},
            {"strike": 495.0, "openInterest": 500, "impliedVolatility": 0.22, "gamma": 0.010},
            {"strike": 505.0, "openInterest": 2500, "impliedVolatility": 0.20, "gamma": 0.015},
            {"strike": 520.0, "openInterest": 12000, "impliedVolatility": 0.19, "gamma": 0.012},
        ]
    )
    puts_df = pd.DataFrame(
        [
            {"strike": 480.0, "openInterest": 7000, "impliedVolatility": 0.25, "gamma": 0.014},
            {"strike": 495.0, "openInterest": 4000, "impliedVolatility": 0.22, "gamma": 0.012},
            {"strike": 505.0, "openInterest": 400, "impliedVolatility": 0.20, "gamma": 0.008},
            {"strike": 520.0, "openInterest": 100, "impliedVolatility": 0.19, "gamma": 0.004},
        ]
    )
    res = GexProvider.build_gex_from_chains(
        symbol="SPY",
        resolved_symbol="SPY",
        spot=500.0,
        spot_source="cash",
        futures_symbol=None,
        expirations=["2026-12-18"],
        chain_fetcher=lambda _exp: SimpleNamespace(calls=calls_df, puts=puts_df),
        updated_at=1_797_000_000,
    )
    assert res.supported is True
    assert res.call_wall == 520.0
    assert res.put_wall == 480.0
    assert res.gamma_flip is not None and 495.0 < res.gamma_flip < 505.0
    assert res.regime == "POSITIVE_GAMMA"
    assert res.put_call_oi_ratio is not None


def test_macro_shield_regimes():
    """验证 5 维宏观风控护盾在健康多头与恐慌普跌下分别给出 OFFENSIVE 与 DEFENSIVE。"""
    bull_ov = MarketOverviewResponse(
        updated_at=1_797_000_000,
        indices=[],
        breadth=MarketBreadthModel(
            advancing=MarketBreadthPairModel(up_count=4200, down_count=1500, up_pct=73.7, down_pct=26.3, total=5700),
            new_high_low=MarketBreadthPairModel(up_count=320, down_count=40, up_pct=88.9, down_pct=11.1, total=360),
            sma50=MarketBreadthPairModel(up_count=4000, down_count=1700, up_pct=70.2, down_pct=29.8, total=5700),
            sma200=MarketBreadthPairModel(up_count=3900, down_count=1800, up_pct=68.4, down_pct=31.6, total=5700),
        ),
    )
    up_seq = [100.0 + i * 0.25 for i in range(220)]
    hyg_up = [75.0 + i * 0.1 for i in range(40)]
    ief_flat = [95.0] * 40
    shield_bull = compute_macro_shield_from_inputs(
        bull_ov,
        {"SPY": up_seq, "QQQ": up_seq, "HYG": hyg_up, "IEF": ief_flat},
        vix_close=14.2,
    )
    assert shield_bull.regime == "OFFENSIVE"
    assert shield_bull.allow_new_long is True
    assert shield_bull.size_multiplier == 1.0
    assert len(shield_bull.dimensions) == 5

    bear_ov = MarketOverviewResponse(
        updated_at=1_797_000_000,
        indices=[],
        breadth=MarketBreadthModel(
            advancing=MarketBreadthPairModel(up_count=1100, down_count=4600, up_pct=19.3, down_pct=80.7, total=5700),
            new_high_low=MarketBreadthPairModel(up_count=25, down_count=420, up_pct=5.6, down_pct=94.4, total=445),
            sma50=MarketBreadthPairModel(up_count=1000, down_count=4700, up_pct=17.5, down_pct=82.5, total=5700),
            sma200=MarketBreadthPairModel(up_count=1200, down_count=4500, up_pct=21.1, down_pct=78.9, total=5700),
        ),
    )
    dn_seq = [160.0 - i * 0.25 for i in range(220)]
    hyg_dn = [78.0 - i * 0.25 for i in range(40)]
    shield_bear = compute_macro_shield_from_inputs(
        bear_ov,
        {"SPY": dn_seq, "QQQ": dn_seq, "HYG": hyg_dn, "IEF": ief_flat},
        vix_close=33.5,
    )
    assert shield_bear.regime == "DEFENSIVE"
    assert shield_bear.allow_new_long is False
    assert shield_bear.size_multiplier == 0.25


def test_signal_scanner_a_b_grades():
    """验证 A 级左侧黄金坑与 B 级右侧强势回踩筛选规则。"""
    n = 260
    spy_closes = np.linspace(450.0, 500.0, n)

    # A 级左侧：自高点深跌 >=32% 后在低位缩量、VIX 恐慌
    closes_a = np.concatenate([np.linspace(200.0, 220.0, 120), np.linspace(220.0, 130.0, 130), np.full(10, 132.0)])
    highs_a = closes_a * 1.01
    lows_a = closes_a * 0.99
    vols_a = np.concatenate([np.full(250, 2_000_000.0), np.full(10, 800_000.0)])
    sig_a = evaluate_dip_pullback_signal(
        symbol="TESTA", name="Test A", sector="Tech",
        highs=highs_a, lows=lows_a, closes=closes_a, volumes=vols_a,
        spy_closes=spy_closes, vix_val=28.5,
    )
    assert sig_a is not None
    assert sig_a.grade == "A"
    assert sig_a.side == "left"

    # B 级右侧：多头排列且最近温和回踩 MA20，RS 强于大盘
    closes_b = np.linspace(100.0, 160.0, n)
    closes_b[-22:-5] = np.linspace(158.0, 182.0, 17)
    closes_b[-5:] = np.linspace(181.0, 174.0, 5)
    highs_b = closes_b * 1.01
    lows_b = closes_b * 0.99
    vols_b = np.full(n, 1_500_000.0)
    sig_b = evaluate_dip_pullback_signal(
        symbol="TESTB", name="Test B", sector="Semis",
        highs=highs_b, lows=lows_b, closes=closes_b, volumes=vols_b,
        spy_closes=spy_closes, vix_val=17.0,
    )
    assert sig_b is not None
    assert sig_b.grade == "B"
    assert sig_b.side == "right"


@pytest.mark.asyncio
async def test_quant_engine_macro_shield_blocks_long_in_defensive(tmp_path):
    """验证当开启宏观风控护盾且处于 DEFENSIVE 状态时，量化引擎拒绝自动开多单。"""
    db_path = str(tmp_path / "qshield.db")
    init_db(db_path)
    provider = CompositeMarketDataProvider()
    bar_store = BarStoreService(provider=provider, db_path=db_path)
    streamer = QuoteStreamer(provider=provider, bar_store=bar_store)

    class _FakeTrader:
        async def fetch_ticker_spread(self, _env, _sym):
            return {"last": 100.0, "spread_bps": 5.0}

        async def get_instrument_rule(self, _env, sym):
            return QuantInstrumentRuleModel(inst_id=sym, inst_type="SWAP")

    class _FakeHub:
        async def get_macro_shield(self, force_refresh: bool = False):
            from app.models import MacroShieldResponse
            return MacroShieldResponse(
                updated_at=1_797_000_000,
                score=22.0,
                regime="DEFENSIVE",
                label="防守警戒",
                size_multiplier=0.25,
                allow_new_long=False,
                vix=34.0,
                summary="防守测试",
                dimensions=[],
            )

    engine = QuantEngine(
        bar_store=bar_store,
        streamer=streamer,
        trader=_FakeTrader(),
        market_hub=_FakeHub(),
        db_path=db_path,
    )
    bot = QuantBotModel(
        id="bot-1",
        name="TestBot",
        env="simulated",
        strategy_type="trend_breakout",
        instrument_mode="swap",
        symbols=["BTC-USDT-SWAP"],
        interval="15m",
        budget_usdt=100.0,
        leverage_mode="fixed",
        max_leverage=5,
        risk_per_trade_pct=2.0,
        max_daily_loss_pct=10.0,
        max_drawdown_pct=20.0,
        status="running",
        created_at=1,
        updated_at=1,
    )
    state: dict = {"cash_usdt": 100.0}
    positions: dict = {}
    await engine._try_open_position(
        bot=bot,
        creds=SimpleNamespace(),
        state=state,
        positions=positions,
        symbol="BTC-USDT-SWAP",
        side="long",
        stop_loss=95.0,
        take_profit=110.0,
        stop_distance_pct=0.05,
        signal_strength=0.8,
        max_spread_bps=25.0,
        slots_left=1,
        reason="test",
    )
    assert "防守警戒" in state.get("last_note", "")
    assert len(positions) == 0
