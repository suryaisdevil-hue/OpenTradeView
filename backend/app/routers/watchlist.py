"""Watchlist CRUD, reordering, group, and flag management routes."""

import time
import uuid

from fastapi import APIRouter, HTTPException, Query, Request

from app.core.repo import SqliteTableRepo
from app.core.timeframes import CATEGORY_BY_MARKET
from app.db import get_db
from app.models import (
    WatchlistCreateRequest,
    WatchlistGroupCreateRequest,
    WatchlistGroupModel,
    WatchlistGroupUpdateRequest,
    WatchlistItemModel,
    WatchlistReorderRequest,
    WatchlistUpdateRequest,
)
from app.sessions import detect_market_type

router = APIRouter(prefix="/api/watchlist", tags=["watchlist"])
_WL_REPO = SqliteTableRepo("watchlist", id_col="symbol")
_GRP_REPO = SqliteTableRepo("watchlist_groups")


def _row_to_item(r) -> WatchlistItemModel:
    keys = set(r.keys())
    flag = r["flag_color"] if "flag_color" in keys else None
    group_id = r["group_id"] if "group_id" in keys and r["group_id"] else "default"
    return WatchlistItemModel(
        symbol=str(r["symbol"]), name=str(r["name"]), category=str(r["category"]),
        sort_order=int(r["sort_order"]), added_at=int(r["added_at"]),
        group_id=str(group_id), flag_color=flag if flag in {"red", "orange", "green", "blue"} else None,
    )


def _row_to_group(r) -> WatchlistGroupModel:
    return WatchlistGroupModel(id=str(r["id"]), name=str(r["name"]), sort_order=int(r["sort_order"]), created_at=int(r["created_at"]))


@router.get("", response_model=list[WatchlistItemModel])
def list_watchlist(request: Request, group_id: str | None = Query(default=None), flag_color: str | None = Query(default=None)):
    clauses, params = [], []
    if group_id and group_id != "all":
        clauses.append("group_id = ?")
        params.append(group_id)
    if flag_color and flag_color != "all":
        clauses.append("flag_color = ?")
        params.append(flag_color)
    return _WL_REPO.map_list(
        request.app.state.db_path, _row_to_item,
        columns="symbol, name, category, sort_order, added_at, group_id, flag_color",
        where_sql=" AND ".join(clauses), params=params, order_by="sort_order ASC, added_at ASC",
    )


@router.get("/groups", response_model=list[WatchlistGroupModel])
def list_watchlist_groups(request: Request):
    return _GRP_REPO.map_list(request.app.state.db_path, _row_to_group, order_by="sort_order ASC, created_at ASC")


@router.post("/groups", response_model=WatchlistGroupModel)
def create_watchlist_group(request: Request, payload: WatchlistGroupCreateRequest):
    gid, now_ts, name = f"grp-{uuid.uuid4().hex[:8]}", int(time.time()), payload.name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="Group name cannot be empty")
    with get_db(request.app.state.db_path, write=True) as conn:
        max_row = conn.execute("SELECT COALESCE(MAX(sort_order), 0) AS m FROM watchlist_groups").fetchone()
        next_order = int(max_row["m"]) + 1 if max_row else 1
        conn.execute("INSERT INTO watchlist_groups (id, name, sort_order, created_at) VALUES (?, ?, ?, ?)", (gid, name, next_order, now_ts))
    return WatchlistGroupModel(id=gid, name=name, sort_order=next_order, created_at=now_ts)


@router.put("/groups/{group_id}", response_model=WatchlistGroupModel)
def update_watchlist_group(request: Request, group_id: str, payload: WatchlistGroupUpdateRequest):
    name = payload.name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="Group name cannot be empty")
    with get_db(request.app.state.db_path, write=True) as conn:
        row = conn.execute("SELECT sort_order, created_at FROM watchlist_groups WHERE id = ?", (group_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail=f"Group {group_id} not found")
        conn.execute("UPDATE watchlist_groups SET name = ? WHERE id = ?", (name, group_id))
    return WatchlistGroupModel(id=group_id, name=name, sort_order=int(row["sort_order"]), created_at=int(row["created_at"]))


@router.delete("/groups/{group_id}")
def delete_watchlist_group(request: Request, group_id: str):
    if group_id == "default":
        raise HTTPException(status_code=400, detail="Default watchlist group cannot be deleted")
    with get_db(request.app.state.db_path, write=True) as conn:
        conn.execute("UPDATE watchlist SET group_id = 'default' WHERE group_id = ?", (group_id,))
        cur = conn.execute("DELETE FROM watchlist_groups WHERE id = ?", (group_id,))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail=f"Group {group_id} not found")
    return {"deleted": group_id}


@router.put("/reorder")
def reorder_watchlist(request: Request, payload: WatchlistReorderRequest):
    with get_db(request.app.state.db_path, write=True) as conn:
        conn.executemany(
            "UPDATE watchlist SET sort_order = ? WHERE symbol = ?",
            [(idx, sym.strip().upper()) for idx, sym in enumerate(payload.symbols)],
        )
    return {"updated": len(payload.symbols)}


@router.post("", response_model=WatchlistItemModel)
def add_watchlist_item(request: Request, payload: WatchlistCreateRequest):
    sym = payload.symbol.strip().upper()
    name = payload.name.strip() or sym
    raw_cat = payload.category.strip()
    now_ts = int(time.time())
    with get_db(request.app.state.db_path, write=True) as conn:
        grp_id = payload.group_id.strip() or "default"
        grp_row = conn.execute("SELECT id, name FROM watchlist_groups WHERE id = ?", (grp_id,)).fetchone()
        if not grp_row:
            grp_id = "default"
        if raw_cat and raw_cat not in ("Watchlist", "自选"):
            category = raw_cat
        elif grp_id != "default" and grp_row:
            category = str(grp_row["name"])
        else:
            category = CATEGORY_BY_MARKET.get(detect_market_type(sym), "US Stocks / ETF")
        existing = conn.execute("SELECT sort_order, added_at FROM watchlist WHERE symbol = ?", (sym,)).fetchone()
        if existing:
            sort_order, added_at = int(existing["sort_order"]), int(existing["added_at"])
        else:
            max_row = conn.execute("SELECT COALESCE(MAX(sort_order), -1) AS m FROM watchlist").fetchone()
            sort_order, added_at = (int(max_row["m"]) + 1 if max_row else 0), now_ts
        conn.execute(
            """
            INSERT INTO watchlist (symbol, name, category, sort_order, added_at, group_id, flag_color)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(symbol) DO UPDATE SET
                name = excluded.name, category = excluded.category,
                group_id = excluded.group_id, flag_color = COALESCE(excluded.flag_color, watchlist.flag_color)
            """,
            (sym, name, category, sort_order, added_at, grp_id, payload.flag_color),
        )
    if (streamer := getattr(request.app.state, "streamer", None)) is not None and streamer.record_watchlist:
        streamer.reload_watchlist_symbols()
    return WatchlistItemModel(
        symbol=sym, name=name, category=category, sort_order=sort_order,
        added_at=added_at, group_id=grp_id, flag_color=payload.flag_color,
    )


@router.patch("/{symbol}", response_model=WatchlistItemModel)
def update_watchlist_item(request: Request, symbol: str, payload: WatchlistUpdateRequest):
    sym = symbol.strip().upper()
    fields = payload.model_fields_set
    with get_db(request.app.state.db_path, write=True) as conn:
        row = conn.execute("SELECT * FROM watchlist WHERE symbol = ?", (sym,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail=f"Watchlist symbol {sym} not found")
        cur = _row_to_item(row)
        new_gid, new_cat = cur.group_id, cur.category
        if "group_id" in fields and payload.group_id is not None:
            cand = payload.group_id.strip() or "default"
            grp = conn.execute("SELECT id, name FROM watchlist_groups WHERE id = ?", (cand,)).fetchone()
            if not grp:
                raise HTTPException(status_code=404, detail=f"Group {cand} not found")
            new_gid = cand
            new_cat = CATEGORY_BY_MARKET.get(detect_market_type(sym), "US Stocks / ETF") if cand == "default" else str(grp["name"])
        new_flag = (None if not payload.flag_color else payload.flag_color) if "flag_color" in fields else cur.flag_color
        conn.execute("UPDATE watchlist SET group_id = ?, category = ?, flag_color = ? WHERE symbol = ?", (new_gid, new_cat, new_flag, sym))
    return cur.model_copy(update={"group_id": new_gid, "category": new_cat, "flag_color": new_flag})


@router.delete("/{symbol}")
def delete_watchlist_item(request: Request, symbol: str):
    sym = symbol.strip().upper()
    with get_db(request.app.state.db_path, write=True) as conn:
        if conn.execute("DELETE FROM watchlist WHERE symbol = ?", (sym,)).rowcount == 0:
            raise HTTPException(status_code=404, detail=f"Watchlist symbol {sym} not found")
    if (streamer := getattr(request.app.state, "streamer", None)) is not None and streamer.record_watchlist:
        streamer.reload_watchlist_symbols()
    return {"deleted": sym}
