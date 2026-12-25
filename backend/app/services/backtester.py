"""Python strategy backtest engine (isolated worker process, AST/proxy dual sandbox, min-max downsampling)."""

from __future__ import annotations

import ast
import atexit
import json
import math
import multiprocessing
import threading
import time
import uuid
from types import SimpleNamespace
from typing import Any

import numpy as np
import pandas as pd
from backtesting import Backtest, Strategy
from backtesting.lib import crossover

from app.core.defaults import load_defaults
from app.core.indicators import rsi_wilder_last
from app.db import get_db
from app.models import BacktestEquityPointModel, BacktestMetricsModel, BacktestRunModel, BacktestTradeModel, BarModel


def SMA(values: Any, n: int) -> pd.Series:
    return pd.Series(values).rolling(max(1, int(n))).mean()


def EMA(values: Any, n: int) -> pd.Series:
    return pd.Series(values).ewm(span=max(1, int(n)), adjust=False).mean()


def RSI(values: Any, n: int = 14) -> pd.Series:
    s, p = pd.Series(values, dtype=float), max(2, int(n))
    delta = s.diff()
    gain = delta.clip(lower=0.0).ewm(alpha=1.0 / p, min_periods=p, adjust=False).mean()
    loss = (-delta).clip(lower=0.0).ewm(alpha=1.0 / p, min_periods=p, adjust=False).mean()
    rsi = 100.0 - (100.0 / (1.0 + gain / loss.replace(0.0, np.nan)))
    return rsi.where(loss > 0, np.where(gain > 0, 100.0, 50.0)).fillna(50.0)


def BOLL_UPPER(values: Any, n: int = 20, mult: float = 2.0) -> pd.Series:
    s, p = pd.Series(values, dtype=float), max(2, int(n))
    return s.rolling(p).mean() + mult * s.rolling(p).std()


def BOLL_LOWER(values: Any, n: int = 20, mult: float = 2.0) -> pd.Series:
    s, p = pd.Series(values, dtype=float), max(2, int(n))
    return s.rolling(p).mean() - mult * s.rolling(p).std()


DEFAULT_SCRIPTS: list[dict[str, Any]] = load_defaults()["default_scripts"]
ALLOWED_MODULES = {"backtesting", "backtesting.lib", "pandas", "numpy", "math"}
FORBIDDEN_NAMES = {
    "__import__", "open", "eval", "exec", "compile", "globals", "locals", "vars", "getattr",
    "setattr", "delattr", "dir", "breakpoint", "input", "memoryview", "object", "type", "super",
}
FORBIDDEN_ATTRS = {
    "gi_frame", "gi_code", "cr_frame", "cr_code", "ag_frame", "ag_code", "f_globals", "f_builtins",
    "f_locals", "f_back", "f_code", "tb_frame", "func_globals", "func_code", "co_code", "co_consts",
    "mro", "subclasses", "read_csv", "read_pickle", "read_excel", "read_json", "read_parquet",
    "read_sql", "read_table", "read_fwf", "read_hdf", "read_feather", "to_csv", "to_pickle",
    "to_json", "to_parquet", "to_sql", "to_hdf", "to_excel", "load", "save", "savez",
    "savez_compressed", "fromfile", "tofile", "savetxt", "loadtxt", "genfromtxt", "memmap",
    "ctypeslib", "io", "compat", "os", "sys", "subprocess", "system", "popen", "importlib",
}
_SAFE_PD = SimpleNamespace(Series=pd.Series, DataFrame=pd.DataFrame, isna=pd.isna, notna=pd.notna, concat=pd.concat, to_numeric=pd.to_numeric)
_SAFE_NP = SimpleNamespace(array=np.array, asarray=np.asarray, where=np.where, nan=np.nan, inf=np.inf, mean=np.mean, std=np.std, sum=np.sum, abs=np.abs, sqrt=np.sqrt, log=np.log, exp=np.exp, minimum=np.minimum, maximum=np.maximum, clip=np.clip, diff=np.diff, zeros=np.zeros, ones=np.ones, full=np.full, arange=np.arange, linspace=np.linspace, isnan=np.isnan, isfinite=np.isfinite)
_SAFE_MATH = SimpleNamespace(**{k: getattr(math, k) for k in ("abs", "fabs", "floor", "ceil", "sqrt", "exp", "log", "log10", "pow", "sin", "cos", "tan", "atan", "isnan", "isinf", "isfinite", "pi", "e") if hasattr(math, k)})
_SAFE_BT = SimpleNamespace(Strategy=Strategy, lib=SimpleNamespace(crossover=crossover))
_MODULE_MAP = {"pandas": _SAFE_PD, "numpy": _SAFE_NP, "math": _SAFE_MATH, "backtesting": _SAFE_BT, "backtesting.lib": _SAFE_BT.lib}


def seed_default_scripts(db_path: str | None = None) -> None:
    """Seed default Pine / Python strategy templates when the scripts table is empty."""
    with get_db(db_path) as conn:
        if (row := conn.execute("SELECT COUNT(*) AS cnt FROM scripts").fetchone()) and row["cnt"] > 0:
            return
    now = int(time.time())
    with get_db(db_path, write=True) as wconn:
        wconn.executemany(
            "INSERT OR IGNORE INTO scripts (id, name, engine, code, params_json, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
            [(s["id"], s["name"], s["engine"], s["code"], json.dumps(s["params"], ensure_ascii=False), now) for s in DEFAULT_SCRIPTS],
        )


def _validate_strategy_ast(code: str) -> None:
    try:
        tree = ast.parse(code)
    except SyntaxError as exc:
        raise ValueError(f"Strategy syntax error: {exc}") from exc
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                if alias.name not in ALLOWED_MODULES:
                    raise ValueError(f"Sandbox forbids importing module: {alias.name}")
        elif isinstance(node, ast.ImportFrom) and (node.module or "") not in ALLOWED_MODULES:
            raise ValueError(f"Sandbox forbids importing from module: {node.module or ''}")
        elif isinstance(node, ast.Name) and node.id in FORBIDDEN_NAMES:
            raise ValueError(f"Sandbox forbids calling identifier: {node.id}")
        elif isinstance(node, ast.Attribute) and (node.attr.startswith("__") or node.attr in FORBIDDEN_ATTRS):
            raise ValueError(f"Sandbox forbids accessing attribute: {node.attr}")


def _safe_import(name: str, globals_: Any = None, locals_: Any = None, fromlist: Any = (), level: int = 0) -> Any:
    if (mod := _MODULE_MAP.get(name)) is not None:
        return mod
    raise ImportError(f"Sandbox forbids importing module: {name}")


def _compile_strategy_class(code: str) -> type[Strategy]:
    _validate_strategy_ast(code)
    safe_builtins = {"__build_class__": __build_class__, "__import__": _safe_import, "abs": abs, "all": all, "any": any, "bool": bool, "dict": dict, "enumerate": enumerate, "float": float, "int": int, "len": len, "list": list, "max": max, "min": min, "range": range, "round": round, "set": set, "sorted": sorted, "str": str, "sum": sum, "tuple": tuple, "zip": zip, "Exception": Exception, "ValueError": ValueError}
    ns: dict[str, Any] = {"__builtins__": safe_builtins, "__name__": "__openview_strategy__", "Strategy": Strategy, "crossover": crossover, "pd": _SAFE_PD, "np": _SAFE_NP, "math": _SAFE_MATH, "SMA": SMA, "EMA": EMA, "RSI": RSI, "BOLL_UPPER": BOLL_UPPER, "BOLL_LOWER": BOLL_LOWER}
    exec(compile(code, "<openview_strategy>", "exec"), ns, ns)
    candidates = [obj for obj in ns.values() if isinstance(obj, type) and issubclass(obj, Strategy) and obj is not Strategy]
    if not candidates:
        raise ValueError("Strategy code must define a class inheriting from Strategy")
    return candidates[-1]


def _safe_float(val: Any, default: float = 0.0) -> float:
    try:
        f = float(val)
        return default if (math.isnan(f) or math.isinf(f)) else f
    except Exception:
        return default


def _to_unix_sec(val: Any) -> int:
    return int(val.timestamp()) if isinstance(val, pd.Timestamp) else int(pd.Timestamp(val).timestamp())


def _downsample_equity_minmax(raw_eq: pd.DataFrame, initial_cash: float, max_points: int = 500) -> list[dict[str, Any]]:
    n = len(raw_eq)
    if n <= max_points:
        indices = list(range(n))
    else:
        buckets, eq_arr = max(1, max_points // 2), raw_eq["Equity"].to_numpy(dtype=float)
        step, chosen = n / buckets, {0, n - 1}
        for b in range(buckets):
            lo, hi = int(b * step), min(n, int((b + 1) * step))
            if hi > lo:
                seg = eq_arr[lo:hi]
                chosen.add(lo + int(np.argmin(seg))); chosen.add(lo + int(np.argmax(seg)))
        indices = sorted(chosen)
    return [{"time": _to_unix_sec(raw_eq.index[i]), "equity": round(_safe_float(raw_eq["Equity"].iloc[i], initial_cash), 2)} for i in indices]


def _run_backtest_core(payload: dict[str, Any]) -> dict[str, Any]:
    bars_raw, initial_cash = payload["bars"], payload["initial_cash"]
    strategy_cls = _compile_strategy_class(payload["code"])
    df = pd.DataFrame(bars_raw, columns=["_ts", "Open", "High", "Low", "Close", "Volume"])
    df.index = pd.to_datetime(df.pop("_ts"), unit="s", utc=True)
    df = df[~df.index.duplicated(keep="last")].sort_index()
    df = df[(df["Open"] > 0) & (df["High"] > 0) & (df["Low"] > 0) & (df["Close"] > 0)]
    if len(df) < 20:
        raise ValueError("Fewer than 20 valid positive-price bars available for backtest")
    bt = Backtest(df, strategy_cls, cash=initial_cash, commission=max(0.0, payload["commission"] + max(0.0, payload["slippage_bps"]) / 10000.0), trade_on_close=False, finalize_trades=True)
    allowed_keys = {k for k, v in strategy_cls.__dict__.items() if not k.startswith("_") and isinstance(v, (int, float, bool, str))}
    stats = bt.run(**{k: v for k, v in (payload["params"] or {}).items() if k in allowed_keys and isinstance(v, (int, float, bool, str))})
    metrics = {
        "total_return_pct": round(_safe_float(stats.get("Return [%]")), 4), "annual_return_pct": round(_safe_float(stats.get("Return (Ann.) [%]")), 4),
        "win_rate_pct": round(_safe_float(stats.get("Win Rate [%]")), 2), "profit_factor": round(_safe_float(stats.get("Profit Factor")), 3),
        "max_drawdown_pct": round(abs(_safe_float(stats.get("Max. Drawdown [%]"))), 4), "sharpe_ratio": round(_safe_float(stats.get("Sharpe Ratio")), 3),
        "total_trades": int(_safe_float(stats.get("# Trades"), 0)), "final_equity": round(_safe_float(stats.get("Equity Final [$]"), initial_cash), 2),
    }
    trades: list[dict[str, Any]] = []
    if (raw_trades := getattr(stats, "_trades", None)) is not None and not raw_trades.empty:
        for row in raw_trades.itertuples(index=False):
            size = _safe_float(getattr(row, "Size", 0.0), 0.0)
            trades.append({"side": "long" if size >= 0 else "short", "size": abs(size), "entry_time": _to_unix_sec(getattr(row, "EntryTime")), "exit_time": _to_unix_sec(getattr(row, "ExitTime")), "entry_price": round(_safe_float(getattr(row, "EntryPrice")), 6), "exit_price": round(_safe_float(getattr(row, "ExitPrice")), 6), "pnl": round(_safe_float(getattr(row, "PnL")), 2), "return_pct": round(_safe_float(getattr(row, "ReturnPct")) * 100.0, 4)})
    raw_eq = getattr(stats, "_equity_curve", None)
    return {"metrics": metrics, "trades": trades, "equity_curve": _downsample_equity_minmax(raw_eq, initial_cash) if (raw_eq is not None and not raw_eq.empty) else []}


def _worker_main(conn: Any) -> None:
    while True:
        try:
            if (msg := conn.recv()) is None:
                break
        except EOFError:
            break
        try:
            conn.send(("ok", _run_backtest_core(msg)))
        except ValueError as exc:
            conn.send(("value_error", str(exc)))
        except Exception as exc:
            conn.send(("error", str(exc)))


_WORKER_LOCK, _WORKER_PROC, _WORKER_CONN = threading.Lock(), None, None


def _shutdown_worker() -> None:
    global _WORKER_PROC, _WORKER_CONN
    try:
        if _WORKER_CONN is not None:
            _WORKER_CONN.close()
    except Exception:
        pass
    if _WORKER_PROC is not None:
        try:
            if _WORKER_PROC.is_alive():
                _WORKER_PROC.kill()
            _WORKER_PROC.join(timeout=1.0)
        except Exception:
            pass
    _WORKER_PROC = _WORKER_CONN = None


atexit.register(_shutdown_worker)


def _execute_in_isolated_worker(payload: dict[str, Any], timeout_sec: float = 15.0) -> dict[str, Any]:
    global _WORKER_PROC, _WORKER_CONN
    with _WORKER_LOCK:
        if _WORKER_PROC is None or not _WORKER_PROC.is_alive() or _WORKER_CONN is None:
            _shutdown_worker()
            ctx = multiprocessing.get_context("spawn")
            parent_conn, child_conn = ctx.Pipe()
            proc = ctx.Process(target=_worker_main, args=(child_conn,), daemon=True)
            proc.start(); child_conn.close()
            _WORKER_PROC, _WORKER_CONN = proc, parent_conn
        _WORKER_CONN.send(payload)
        if not _WORKER_CONN.poll(timeout_sec):
            _shutdown_worker()
            raise ValueError(f"Backtest execution timed out (>{timeout_sec:.0f}s); isolated worker terminated")
        status, body = _WORKER_CONN.recv()
        if status == "value_error":
            raise ValueError(body)
        if status == "error":
            raise RuntimeError(body)
        return body


def run_python_backtest(
    bars: list[BarModel], symbol: str, interval: str, code: str | None = None, script_id: str | None = None,
    initial_cash: float = 100000.0, commission: float = 0.001, slippage_bps: float = 0.0,
    params: dict[str, Any] | None = None, timeout_sec: float = 15.0,
) -> BacktestRunModel:
    """Execute a Python Backtesting.py strategy in an isolated worker process with AST validation and hard timeout."""
    if len(bars) < 20:
        raise ValueError(f"Insufficient bars ({len(bars)} available; backtest requires at least 20 historical bars)")
    effective_code = (code or "").strip() or DEFAULT_SCRIPTS[3]["code"]
    _validate_strategy_ast(effective_code)
    payload = {"bars": [(int(b.ts), float(b.open), float(b.high), float(b.low), float(b.close), float(b.volume)) for b in bars], "code": effective_code, "initial_cash": float(initial_cash), "commission": float(commission), "slippage_bps": float(slippage_bps), "params": params or {}}
    res = _execute_in_isolated_worker(payload, timeout_sec=timeout_sec)
    return BacktestRunModel(id=str(uuid.uuid4()), script_id=script_id, symbol=symbol.strip().upper(), interval=interval, metrics=BacktestMetricsModel(**res["metrics"]), trades=[BacktestTradeModel(**t) for t in res["trades"]], equity_curve=[BacktestEquityPointModel(**pt) for pt in res["equity_curve"]], created_at=int(time.time()))


_ = rsi_wilder_last
