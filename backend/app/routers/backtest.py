"""Python strategy backtest execution and history routes (runs in an isolated worker process via thread pool)."""

import asyncio

from fastapi import APIRouter, HTTPException, Query, Request

from app.core.repo import SqliteTableRepo, dumps_json, loads_json
from app.db import get_db
from app.models import (
    BacktestEquityPointModel,
    BacktestMetricsModel,
    BacktestRequest,
    BacktestRunModel,
    BacktestTradeModel,
)
from app.services.backtester import run_python_backtest

router = APIRouter(prefix="/api/backtest", tags=["backtest"])
_REPO = SqliteTableRepo("backtest_runs", not_found_msg="Backtest run not found")


def _row_to_run(r) -> BacktestRunModel:
    return BacktestRunModel(
        id=r["id"], script_id=r["script_id"], symbol=r["symbol"], interval=r["interval"],
        metrics=BacktestMetricsModel(**loads_json(r["metrics_json"], dict)),
        trades=[BacktestTradeModel(**t) for t in loads_json(r["trades_json"], list)],
        equity_curve=[BacktestEquityPointModel(**pt) for pt in loads_json(r["equity_json"], list)],
        created_at=r["created_at"],
    )


@router.post("/run", response_model=BacktestRunModel)
async def execute_backtest(request: Request, body: BacktestRequest):
    db_path = request.app.state.db_path
    code = body.code
    params = dict(body.params)

    if body.script_id and not code:
        with get_db(db_path) as conn:
            row = conn.execute("SELECT engine, code, params_json FROM scripts WHERE id = ?", (body.script_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Associated script not found")
        if row["engine"] != "python":
            raise HTTPException(status_code=400, detail="Backend backtest endpoint only executes Python strategy scripts")
        code = row["code"]
        if not params:
            params = loads_json(row["params_json"], dict)

    try:
        bars_resp = await request.app.state.bar_store.get_bars(
            symbol=body.symbol, interval=body.interval, session_mode=body.session_mode, limit=1200, refresh=False
        )
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Failed to fetch backtest data for {body.symbol}: {exc}") from exc

    try:
        run = await asyncio.to_thread(
            run_python_backtest,
            bars=bars_resp.bars, symbol=body.symbol, interval=body.interval, code=code,
            script_id=body.script_id, initial_cash=body.initial_cash,
            commission=body.commission, slippage_bps=body.slippage_bps, params=params,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Backtest execution failed: {exc}") from exc

    with get_db(db_path, write=True) as conn:
        conn.execute(
            "INSERT INTO backtest_runs (id, script_id, symbol, interval, metrics_json, trades_json, equity_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            (
                run.id, run.script_id, run.symbol, run.interval, run.metrics.model_dump_json(),
                dumps_json([t.model_dump() for t in run.trades]),
                dumps_json([pt.model_dump() for pt in run.equity_curve]), run.created_at,
            ),
        )
    return run


@router.get("/runs", response_model=list[BacktestRunModel])
def list_backtest_runs(request: Request, limit: int = Query(default=20, ge=1, le=100)):
    return _REPO.map_list(request.app.state.db_path, _row_to_run, order_by="created_at DESC", limit=limit)


@router.delete("/runs/{run_id}")
def delete_backtest_run(request: Request, run_id: str):
    return _REPO.delete_by_id(request.app.state.db_path, run_id)
