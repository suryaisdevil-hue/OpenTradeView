"""Real-time paper trading (Decimal-exact ledger, cash/margin risk checks, atomic anti-flip protection)."""

from __future__ import annotations

import time
import uuid
from decimal import Decimal, ROUND_HALF_UP
from typing import Any

from fastapi import APIRouter, HTTPException, Request

from app.db import get_db
from app.models import (
    PaperAccountModel, PaperAccountSnapshot, PaperCloseRequest, PaperEvaluateRequest,
    PaperOrderCreateRequest, PaperOrderModel, PaperPositionModel, PaperPositionPatchRequest, PaperResetRequest,
)

router = APIRouter(prefix="/api/paper", tags=["paper"])
DEFAULT_ACCOUNT_ID = "default"
_d = lambda val: Decimal(str(val))
_q4 = lambda val: float(val.quantize(Decimal("0.0001"), rounding=ROUND_HALF_UP))
_q6 = lambda val: float(val.quantize(Decimal("0.000001"), rounding=ROUND_HALF_UP))


def _ensure_account(conn: Any, account_id: str = DEFAULT_ACCOUNT_ID):
    if (row := conn.execute("SELECT * FROM paper_accounts WHERE id = ?", (account_id,)).fetchone()) is None:
        conn.execute("INSERT INTO paper_accounts (id, name, initial_cash, cash, updated_at) VALUES (?, ?, ?, ?, ?)", (account_id, "Default Paper Account", 100000.0, 100000.0, int(time.time())))
        row = conn.execute("SELECT * FROM paper_accounts WHERE id = ?", (account_id,)).fetchone()
    return row


def _validate_sl_tp(side_or_pos: str, ref_price: float, sl: float | None, tp: float | None) -> None:
    is_long = side_or_pos in ("buy", "long")
    if sl is not None and ((is_long and sl >= ref_price) or (not is_long and sl <= ref_price)):
        raise HTTPException(status_code=400, detail="Long stop-loss must be below entry/reference price" if is_long else "Short stop-loss must be above entry/reference price")
    if tp is not None and ((is_long and tp <= ref_price) or (not is_long and tp >= ref_price)):
        raise HTTPException(status_code=400, detail="Long take-profit must be above entry/reference price" if is_long else "Short take-profit must be below entry/reference price")


def _record_order(
    conn: Any, *, symbol: str, side: str, order_type: str, qty: float, status: str, now_ts: int,
    limit_price: float | None = None, stop_loss: float | None = None, take_profit: float | None = None,
    filled_price: float | None = None, realized_pnl: float | None = None, filled_at: int | None = None,
) -> None:
    conn.execute(
        "INSERT INTO paper_orders (id, account_id, symbol, side, order_type, qty, limit_price, stop_loss, take_profit, status, filled_price, realized_pnl, created_at, filled_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        (str(uuid.uuid4()), DEFAULT_ACCOUNT_ID, symbol, side, order_type, qty, limit_price, stop_loss, take_profit, status, filled_price, realized_pnl, now_ts, filled_at),
    )


def _build_snapshot(conn: Any, account_id: str = DEFAULT_ACCOUNT_ID, events: list[str] | None = None) -> PaperAccountSnapshot:
    acc = _ensure_account(conn, account_id)
    pos_rows = conn.execute("SELECT * FROM paper_positions WHERE account_id = ? ORDER BY opened_at DESC", (account_id,)).fetchall()
    ord_rows = conn.execute("SELECT * FROM paper_orders WHERE account_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 100", (account_id,)).fetchall()
    opt_f = lambda v: float(v) if v is not None else None
    return PaperAccountSnapshot(
        account=PaperAccountModel(id=str(acc["id"]), name=str(acc["name"]), initial_cash=float(acc["initial_cash"]), cash=float(acc["cash"]), updated_at=int(acc["updated_at"])),
        positions=[PaperPositionModel(id=str(r["id"]), account_id=str(r["account_id"]), symbol=str(r["symbol"]), side=str(r["side"]), qty=float(r["qty"]), avg_price=float(r["avg_price"]), stop_loss=opt_f(r["stop_loss"]), take_profit=opt_f(r["take_profit"]), opened_at=int(r["opened_at"])) for r in pos_rows],
        orders=[PaperOrderModel(id=str(r["id"]), account_id=str(r["account_id"]), symbol=str(r["symbol"]), side=str(r["side"]), order_type=str(r["order_type"]), qty=float(r["qty"]), limit_price=opt_f(r["limit_price"]), stop_loss=opt_f(r["stop_loss"]), take_profit=opt_f(r["take_profit"]), status=str(r["status"]), filled_price=opt_f(r["filled_price"]), realized_pnl=opt_f(r["realized_pnl"]), created_at=int(r["created_at"]), filled_at=int(r["filled_at"]) if r["filled_at"] is not None else None) for r in ord_rows],
        triggered_events=events or [],
    )


async def _resolve_market_price(request: Request, symbol: str, ref_price: float | None) -> float:
    if ref_price is not None and ref_price > 0:
        return float(ref_price)
    try:
        if (q := await request.app.state.provider.fetch_quote(symbol)).price is not None and q.price > 0:
            return float(q.price)
    except Exception:
        pass
    bar_store = request.app.state.bar_store
    for iv in ("5m", "1d"):
        if (bars := bar_store.read_cached_bars(symbol, iv, limit=1)[0]):
            return float(bars[-1].close)
    raise HTTPException(status_code=400, detail=f"Unable to fetch current price for {symbol}. Please retry or provide reference_price.")


def _execute_fill(conn: Any, symbol: str, side: str, qty: float, fill_price: float, stop_loss: float | None, take_profit: float | None, now_ts: int) -> float | None:
    """Match fills against a Decimal-exact signed cash ledger with cash and margin checks."""
    cash = _d(_ensure_account(conn, DEFAULT_ACCOUNT_ID)["cash"])
    d_price = _d(fill_price)
    signed_order_qty = _d(qty) if side == "buy" else -_d(qty)
    next_cash = cash - signed_order_qty * d_price

    pos_row = conn.execute("SELECT * FROM paper_positions WHERE account_id = ? AND symbol = ?", (DEFAULT_ACCOUNT_ID, symbol)).fetchone()
    cur_signed = (_d(pos_row["qty"]) if pos_row["side"] == "long" else -_d(pos_row["qty"])) if pos_row is not None else Decimal("0")
    next_signed = cur_signed + signed_order_qty

    if not (abs(next_signed) < abs(cur_signed) and (cur_signed * next_signed >= 0)):
        if next_signed > 0 and next_cash < Decimal("0"):
            raise HTTPException(status_code=400, detail="Insufficient cash to open or add to long position")
        if next_signed < 0:
            all_pos = conn.execute("SELECT symbol, side, qty, avg_price FROM paper_positions WHERE account_id = ?", (DEFAULT_ACCOUNT_ID,)).fetchall()
            est_equity = cash + sum(((_d(r["qty"]) if r["side"] == "long" else -_d(r["qty"])) * (d_price if r["symbol"] == symbol else _d(r["avg_price"]))) for r in all_pos)
            if est_equity <= Decimal("0") or abs(next_signed) * d_price > est_equity:
                raise HTTPException(status_code=400, detail="Insufficient equity/margin to open short position")

    realized_pnl: float | None = None
    if pos_row is None:
        conn.execute(
            "INSERT INTO paper_positions (id, account_id, symbol, side, qty, avg_price, stop_loss, take_profit, opened_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (str(uuid.uuid4()), DEFAULT_ACCOUNT_ID, symbol, "long" if signed_order_qty > 0 else "short", float(abs(signed_order_qty)), fill_price, stop_loss, take_profit, now_ts),
        )
    else:
        cur_avg = _d(pos_row["avg_price"])
        if (cur_signed > 0 and signed_order_qty > 0) or (cur_signed < 0 and signed_order_qty < 0):
            total_abs = abs(cur_signed) + abs(signed_order_qty)
            new_avg = (abs(cur_signed) * cur_avg + abs(signed_order_qty) * d_price) / total_abs
            conn.execute(
                "UPDATE paper_positions SET qty = ?, avg_price = ?, stop_loss = ?, take_profit = ? WHERE id = ?",
                (float(total_abs), _q6(new_avg), stop_loss if stop_loss is not None else pos_row["stop_loss"], take_profit if take_profit is not None else pos_row["take_profit"], pos_row["id"]),
            )
        else:
            closed_abs = min(abs(cur_signed), abs(signed_order_qty))
            realized_pnl = _q4((d_price - cur_avg) * closed_abs if cur_signed > 0 else (cur_avg - d_price) * closed_abs)
            if abs(next_signed) < Decimal("1e-8"):
                conn.execute("DELETE FROM paper_positions WHERE id = ?", (pos_row["id"],))
            elif (cur_signed > 0 and next_signed > 0) or (cur_signed < 0 and next_signed < 0):
                conn.execute("UPDATE paper_positions SET qty = ? WHERE id = ?", (float(abs(next_signed)), pos_row["id"]))
            else:
                conn.execute(
                    "UPDATE paper_positions SET side = ?, qty = ?, avg_price = ?, stop_loss = ?, take_profit = ?, opened_at = ? WHERE id = ?",
                    ("long" if next_signed > 0 else "short", float(abs(next_signed)), fill_price, stop_loss, take_profit, now_ts, pos_row["id"]),
                )

    conn.execute("UPDATE paper_accounts SET cash = ?, updated_at = ? WHERE id = ?", (_q4(next_cash), now_ts, DEFAULT_ACCOUNT_ID))
    return realized_pnl


@router.get("/account", response_model=PaperAccountSnapshot)
def get_paper_account(request: Request):
    with get_db(request.app.state.db_path) as conn:
        return _build_snapshot(conn)


@router.post("/reset", response_model=PaperAccountSnapshot)
def reset_paper_account(request: Request, body: PaperResetRequest | None = None):
    cash, now_ts = float(body.initial_cash) if body else 100000.0, int(time.time())
    with get_db(request.app.state.db_path, write=True) as conn:
        _ensure_account(conn)
        conn.execute("DELETE FROM paper_positions WHERE account_id = ?", (DEFAULT_ACCOUNT_ID,))
        conn.execute("DELETE FROM paper_orders WHERE account_id = ?", (DEFAULT_ACCOUNT_ID,))
        conn.execute("UPDATE paper_accounts SET initial_cash = ?, cash = ?, updated_at = ? WHERE id = ?", (cash, cash, now_ts, DEFAULT_ACCOUNT_ID))
        return _build_snapshot(conn)


@router.get("/orders", response_model=list[PaperOrderModel])
def list_paper_orders(request: Request):
    with get_db(request.app.state.db_path) as conn:
        return _build_snapshot(conn).orders


@router.post("/orders", response_model=PaperAccountSnapshot)
async def create_paper_order(request: Request, body: PaperOrderCreateRequest):
    sym, now_ts = body.symbol.strip().upper(), int(time.time())
    if body.order_type == "limit":
        if body.limit_price is None:
            raise HTTPException(status_code=400, detail="Limit orders require limit_price")
        _validate_sl_tp(body.side, body.limit_price, body.stop_loss, body.take_profit)
        with get_db(request.app.state.db_path, write=True) as conn:
            _ensure_account(conn)
            _record_order(conn, symbol=sym, side=body.side, order_type="limit", qty=body.qty, status="pending", now_ts=now_ts, limit_price=body.limit_price, stop_loss=body.stop_loss, take_profit=body.take_profit)
            return _build_snapshot(conn)
    fill_price = await _resolve_market_price(request, sym, body.reference_price)
    _validate_sl_tp(body.side, fill_price, body.stop_loss, body.take_profit)
    with get_db(request.app.state.db_path, write=True) as conn:
        realized = _execute_fill(conn, sym, body.side, body.qty, fill_price, body.stop_loss, body.take_profit, now_ts)
        _record_order(conn, symbol=sym, side=body.side, order_type="market", qty=body.qty, status="filled", now_ts=now_ts, stop_loss=body.stop_loss, take_profit=body.take_profit, filled_price=fill_price, realized_pnl=realized, filled_at=now_ts)
        return _build_snapshot(conn)


@router.delete("/orders/{order_id}", response_model=PaperAccountSnapshot)
def cancel_paper_order(request: Request, order_id: str):
    with get_db(request.app.state.db_path, write=True) as conn:
        if (row := conn.execute("SELECT * FROM paper_orders WHERE id = ? AND account_id = ?", (order_id, DEFAULT_ACCOUNT_ID)).fetchone()) is None:
            raise HTTPException(status_code=404, detail="Order not found")
        if row["status"] != "pending":
            raise HTTPException(status_code=400, detail="Only pending limit orders can be cancelled")
        conn.execute("UPDATE paper_orders SET status = 'cancelled' WHERE id = ?", (order_id,))
        return _build_snapshot(conn)


@router.post("/positions/{symbol}/close", response_model=PaperAccountSnapshot)
async def close_paper_position(request: Request, symbol: str, body: PaperCloseRequest | None = None):
    sym = symbol.strip().upper()
    with get_db(request.app.state.db_path) as conn:
        if conn.execute("SELECT id FROM paper_positions WHERE account_id = ? AND symbol = ?", (DEFAULT_ACCOUNT_ID, sym)).fetchone() is None:
            raise HTTPException(status_code=404, detail=f"No open paper position for {sym}")
    fill_price = await _resolve_market_price(request, sym, body.reference_price if body else None)
    now_ts = int(time.time())
    with get_db(request.app.state.db_path, write=True) as conn:
        if (pos := conn.execute("SELECT * FROM paper_positions WHERE account_id = ? AND symbol = ?", (DEFAULT_ACCOUNT_ID, sym)).fetchone()) is None:
            raise HTTPException(status_code=404, detail=f"Paper position for {sym} has already been closed")
        close_side, qty = ("sell" if pos["side"] == "long" else "buy"), float(pos["qty"])
        realized = _execute_fill(conn, sym, close_side, qty, fill_price, None, None, now_ts)
        _record_order(conn, symbol=sym, side=close_side, order_type="market", qty=qty, status="filled", now_ts=now_ts, filled_price=fill_price, realized_pnl=realized, filled_at=now_ts)
        return _build_snapshot(conn)


@router.patch("/positions/{symbol}", response_model=PaperAccountSnapshot)
def update_paper_position(request: Request, symbol: str, body: PaperPositionPatchRequest):
    sym = symbol.strip().upper()
    with get_db(request.app.state.db_path, write=True) as conn:
        if (pos := conn.execute("SELECT * FROM paper_positions WHERE account_id = ? AND symbol = ?", (DEFAULT_ACCOUNT_ID, sym)).fetchone()) is None:
            raise HTTPException(status_code=404, detail=f"No open paper position for {sym}")
        next_sl = None if body.clear_stop_loss else (body.stop_loss if body.stop_loss is not None else pos["stop_loss"])
        next_tp = None if body.clear_take_profit else (body.take_profit if body.take_profit is not None else pos["take_profit"])
        _validate_sl_tp(pos["side"], float(pos["avg_price"]), next_sl, next_tp)
        conn.execute("UPDATE paper_positions SET stop_loss = ?, take_profit = ? WHERE id = ?", (next_sl, next_tp, pos["id"]))
        return _build_snapshot(conn)


@router.post("/evaluate", response_model=PaperAccountSnapshot)
def evaluate_paper_price(request: Request, body: PaperEvaluateRequest):
    sym, price, now_ts, events, just_filled_limit = body.symbol.strip().upper(), float(body.price), int(time.time()), [], False
    with get_db(request.app.state.db_path, write=True) as conn:
        for ord_row in conn.execute("SELECT * FROM paper_orders WHERE account_id = ? AND symbol = ? AND status = 'pending' ORDER BY created_at ASC", (DEFAULT_ACCOUNT_ID, sym)).fetchall():
            lp = float(ord_row["limit_price"] or 0)
            if lp <= 0 or not ((ord_row["side"] == "buy" and price <= lp) or (ord_row["side"] == "sell" and price >= lp)):
                continue
            try:
                realized = _execute_fill(conn, sym, ord_row["side"], float(ord_row["qty"]), lp, float(ord_row["stop_loss"]) if ord_row["stop_loss"] is not None else None, float(ord_row["take_profit"]) if ord_row["take_profit"] is not None else None, now_ts)
            except HTTPException:
                continue
            conn.execute("UPDATE paper_orders SET status = 'filled', filled_price = ?, realized_pnl = ?, filled_at = ? WHERE id = ?", (lp, realized, now_ts, ord_row["id"]))
            just_filled_limit = True
            events.append(f"{sym} limit {ord_row['side']} filled at {lp:.2f}")

        if not just_filled_limit and (pos := conn.execute("SELECT * FROM paper_positions WHERE account_id = ? AND symbol = ?", (DEFAULT_ACCOUNT_ID, sym)).fetchone()) is not None:
            sl, tp = (float(pos["stop_loss"]) if pos["stop_loss"] is not None else None), (float(pos["take_profit"]) if pos["take_profit"] is not None else None)
            is_long = pos["side"] == "long"
            reason = ("long stop-loss" if is_long else "short stop-loss") if (sl is not None and (price <= sl if is_long else price >= sl)) else (("long take-profit" if is_long else "short take-profit") if (tp is not None and (price >= tp if is_long else price <= tp)) else "")
            if reason:
                close_side, qty = ("sell" if is_long else "buy"), float(pos["qty"])
                realized = _execute_fill(conn, sym, close_side, qty, price, None, None, now_ts)
                _record_order(conn, symbol=sym, side=close_side, order_type="market", qty=qty, status="filled", now_ts=now_ts, filled_price=price, realized_pnl=realized, filled_at=now_ts)
                events.append(f"{sym} triggered {reason} @ {price:.2f} (PnL {realized or 0:+.2f})")
        return _build_snapshot(conn, events=events)
