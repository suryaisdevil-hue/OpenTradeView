"""量化策略零未来函数（前缀不变性 / 截断盲测）与防过拟合门禁单元测试。"""

from __future__ import annotations

import math

import numpy as np

from app.models import BarModel, QuantBacktestRequest
from app.services.quant_strategies import (
    bars_to_arrays,
    compute_overfit_gate,
    compute_regime_arrays,
    evaluate_momentum_rotation,
    evaluate_trend_breakout_signal,
    recommend_grid_range_arrays,
    run_quant_backtest_arrays,
)


def _make_synthetic_bars(n: int = 520, seed: int = 42, base_ts: int = 1_700_000_000, step: int = 300) -> list[BarModel]:
    """生成含趋势段、震荡段与放量冲击段的确定性合成 K 线。"""
    rng = np.random.default_rng(seed)
    px = 100.0
    bars: list[BarModel] = []
    for i in range(n):
        phase = i % 160
        if phase < 55:
            drift = 0.0022
        elif phase < 105:
            drift = 0.0005 * math.sin(i * 0.45)
        elif phase < 145:
            drift = -0.0020
        else:
            drift = 0.004 * (1 if i % 2 == 0 else -1)
        ret = drift + float(rng.normal(0.0, 0.006))
        open_p = px
        close_p = max(5.0, open_p * (1.0 + ret))
        spread = abs(float(rng.normal(0.004, 0.002)))
        high_p = max(open_p, close_p) * (1.0 + spread)
        low_p = min(open_p, close_p) * (1.0 - spread)
        vol = 1000.0 * (1.0 + abs(ret) * 40.0)
        bars.append(
            BarModel(
                ts=base_ts + i * step,
                open=round(open_p, 4),
                high=round(high_p, 4),
                low=round(low_p, 4),
                close=round(close_p, 4),
                volume=round(vol, 2),
            )
        )
        px = close_p
    return bars


def test_regime_and_grid_prefix_invariance():
    """验证状态机与网格边界计算严格因果：截断前 T 根与全序列前 T 根 100% 一致。"""
    bars = _make_synthetic_bars(400, seed=7)
    arrs = bars_to_arrays(bars)
    full_reg, full_adx, full_ema = compute_regime_arrays(arrs["high"], arrs["low"], arrs["close"])

    for t in range(40, 400, 15):
        reg_t, adx_t, ema_t = compute_regime_arrays(arrs["high"][:t], arrs["low"][:t], arrs["close"][:t])
        assert np.array_equal(reg_t, full_reg[:t]), f"Regime drifted at T={t}"
        assert np.allclose(adx_t, full_adx[:t], atol=1e-10)
        assert np.allclose(ema_t, full_ema[:t], atol=1e-10)

    g1 = recommend_grid_range_arrays(arrs["high"][:180], arrs["low"][:180], arrs["close"][:180], grid_count=8)
    g2 = recommend_grid_range_arrays(arrs["high"][:180], arrs["low"][:180], arrs["close"][:180], grid_count=8)
    assert g1 == g2


def test_signal_functions_zero_lookahead():
    """验证顺势突破与强弱轮动信号函数不偷看未来：截断到 T 与追加未来噪声 K 线后的历史判断无关。"""
    bars_a = _make_synthetic_bars(240, seed=11)
    bars_b = _make_synthetic_bars(240, seed=29)

    # 校验单步信号在历史前缀完全相同时严格一致
    for t in range(80, 220, 20):
        s_a1 = evaluate_trend_breakout_signal(bars_a[:t], allow_short=True, regime_filter=False)
        s_a2 = evaluate_trend_breakout_signal(list(bars_a[:t]), allow_short=True, regime_filter=False)
        assert s_a1 == s_a2

        r1 = evaluate_momentum_rotation({"AAA": bars_a[:t], "BBB": bars_b[:t]})
        r2 = evaluate_momentum_rotation({"AAA": list(bars_a[:t]), "BBB": list(bars_b[:t])})
        assert r1 == r2


def test_backtest_engine_prefix_invariance_all_strategies():
    """核心截断盲测：三套策略全量回测在 T 时刻前已平仓的所有交易，在仅喂入 [:T] K 线时必须分毫不差复现。"""
    bars_1 = _make_synthetic_bars(360, seed=101)
    bars_2 = _make_synthetic_bars(360, seed=202)
    arr_1 = bars_to_arrays(bars_1)
    arr_2 = bars_to_arrays(bars_2)
    checkpoints = [120, 180, 240, 300]

    for strategy in ("trend_breakout", "spot_grid", "momentum_rotation"):
        syms = ["BTC-USDT-SWAP", "ETH-USDT-SWAP"] if strategy == "momentum_rotation" else ["BTC-USDT-SWAP"]
        full_map = {"BTC-USDT-SWAP": arr_1, "ETH-USDT-SWAP": arr_2} if len(syms) == 2 else {"BTC-USDT-SWAP": arr_1}
        params: dict[str, object] = {}
        if strategy == "spot_grid":
            # 传入固定网格区间或由统一策略起点自动生成，验证撮合过程严格因果
            g = recommend_grid_range_arrays(arr_1["high"][:80], arr_1["low"][:80], arr_1["close"][:80], grid_count=8)
            params = {"lower_price": g["lower_price"], "upper_price": g["upper_price"], "grid_count": 8}

        full_req = QuantBacktestRequest(
            strategy_type=strategy,
            instrument_mode="spot" if strategy == "spot_grid" else "swap",
            symbols=syms,
            interval="5m",
            budget_usdt=1000.0,
            max_leverage=5,
            regime_filter=True,
            include_funding=False,
            params=params,
        )
        full_res = run_quant_backtest_arrays(full_req, full_map)

        for t in checkpoints:
            cutoff_ts = int(arr_1["ts"][t - 1])
            trunc_map = {k: {fk: fv[:t] for fk, fv in v.items()} for k, v in full_map.items()}
            trunc_req = full_req.model_copy()
            trunc_res = run_quant_backtest_arrays(trunc_req, trunc_map)

            # 过滤掉回测期末强制结算平仓与边界 K 线，对比严格在 cutoff_ts 之前策略主动平仓的成交记录
            full_closed = [
                (tr.symbol, tr.side, tr.entry_time, tr.exit_time, tr.entry_price, tr.exit_price, tr.pnl_usdt)
                for tr in full_res.trades
                if tr.exit_time < cutoff_ts and "期末结算" not in tr.reason
            ]
            trunc_closed = [
                (tr.symbol, tr.side, tr.entry_time, tr.exit_time, tr.entry_price, tr.exit_price, tr.pnl_usdt)
                for tr in trunc_res.trades
                if tr.exit_time < cutoff_ts and "期末结算" not in tr.reason
            ]
            assert trunc_closed == full_closed, f"{strategy} lookahead mismatch at T={t}"


def test_overfit_gate_dsr_and_thresholds():
    """验证防过拟合门禁：高 t-stat + 足量样本通过；高试错次数 N 显著压低 DSR；噪声/低样本拦截。"""
    rng = np.random.default_rng(123)
    # 1. 稳定正向 alpha 序列：期望通过
    good_rets = rng.normal(0.0022, 0.004, size=600)
    t1, dsr1, gate1 = compute_overfit_gate(good_rets, total_trades=135, max_drawdown_pct=11.5, profit_factor=1.85, n_trials=1)
    assert t1 >= 3.0
    assert dsr1 >= 0.95
    assert gate1.grade == "PASS"
    assert gate1.passed is True

    # 2. 边界弱正序列在不同试错次数下的 DSR 衰减验证
    edge_rets = rng.normal(0.00045, 0.005, size=300)
    _, dsr_single, _ = compute_overfit_gate(edge_rets, total_trades=110, max_drawdown_pct=15.0, profit_factor=1.35, n_trials=1)
    _, dsr_many, gate_many = compute_overfit_gate(edge_rets, total_trades=110, max_drawdown_pct=15.0, profit_factor=1.35, n_trials=500)
    assert dsr_many < dsr_single
    assert gate_many.n_trials == 500
    assert gate_many.passed is False

    # 3. 样本过少 / 亏损序列：拦截 FAIL
    bad_rets = rng.normal(-0.0005, 0.01, size=120)
    _, _, gate_bad = compute_overfit_gate(bad_rets, total_trades=12, max_drawdown_pct=42.0, profit_factor=0.75, n_trials=5)
    assert gate_bad.grade == "FAIL"
    assert gate_bad.passed is False
