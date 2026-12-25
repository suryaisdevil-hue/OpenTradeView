"""Chart drawing object CRUD persistence routes."""

import time
import uuid

from fastapi import APIRouter, HTTPException, Query, Request

from app.core.repo import SqliteTableRepo, dumps_json, loads_json
from app.db import get_db
from app.models import DrawingCreateRequest, DrawingModel, DrawingUpdateRequest

router = APIRouter(prefix="/api/drawings", tags=["drawings"])
_REPO = SqliteTableRepo("drawings", not_found_msg="Drawing not found")


def _row_to_drawing(r) -> DrawingModel:
    return DrawingModel(
        id=str(r["id"]), symbol=str(r["symbol"]), layout_id=str(r["layout_id"]),
        tool_type=str(r["tool_type"]), points=loads_json(r["points_json"], list),
        style=loads_json(r["style_json"], dict), locked=bool(r["locked"]),
        visible=bool(r["visible"]), created_at=int(r["created_at"]), updated_at=int(r["updated_at"]),
    )


@router.get("", response_model=list[DrawingModel])
def list_drawings(
    request: Request,
    symbol: str = Query(..., min_length=1, max_length=32),
    layout_id: str = Query(default="default", max_length=64),
):
    return _REPO.map_list(
        request.app.state.db_path, _row_to_drawing,
        where_sql="symbol = ? AND layout_id = ?", params=(symbol.strip().upper(), layout_id),
        order_by="created_at ASC",
    )


@router.post("", response_model=DrawingModel)
def create_drawing(request: Request, payload: DrawingCreateRequest):
    did, sym, now_ts = payload.id or str(uuid.uuid4()), payload.symbol.strip().upper(), int(time.time())
    with get_db(request.app.state.db_path, write=True) as conn:
        conn.execute(
            "INSERT INTO drawings (id, symbol, layout_id, tool_type, points_json, style_json, locked, visible, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (did, sym, payload.layout_id, payload.tool_type, dumps_json(payload.points), dumps_json(payload.style), int(payload.locked), int(payload.visible), now_ts, now_ts),
        )
    return DrawingModel(
        id=did, symbol=sym, layout_id=payload.layout_id, tool_type=payload.tool_type,
        points=payload.points, style=payload.style, locked=payload.locked,
        visible=payload.visible, created_at=now_ts, updated_at=now_ts,
    )


@router.put("/{drawing_id}", response_model=DrawingModel)
def update_drawing(request: Request, drawing_id: str, payload: DrawingUpdateRequest):
    with get_db(request.app.state.db_path, write=True) as conn:
        ex = conn.execute("SELECT * FROM drawings WHERE id = ?", (drawing_id,)).fetchone()
        if ex is None:
            raise HTTPException(status_code=404, detail="Drawing not found")
        cur = _row_to_drawing(ex)
        pts = payload.points if payload.points is not None else cur.points
        style = payload.style if payload.style is not None else cur.style
        locked = payload.locked if payload.locked is not None else cur.locked
        visible = payload.visible if payload.visible is not None else cur.visible
        now_ts = int(time.time())
        conn.execute(
            "UPDATE drawings SET points_json = ?, style_json = ?, locked = ?, visible = ?, updated_at = ? WHERE id = ?",
            (dumps_json(pts), dumps_json(style), int(locked), int(visible), now_ts, drawing_id),
        )
    return cur.model_copy(update={"points": pts, "style": style, "locked": locked, "visible": visible, "updated_at": now_ts})


@router.delete("")
def clear_drawings(
    request: Request,
    symbol: str = Query(..., min_length=1, max_length=32),
    layout_id: str = Query(default="default", max_length=64),
):
    with get_db(request.app.state.db_path, write=True) as conn:
        cur = conn.execute("DELETE FROM drawings WHERE symbol = ? AND layout_id = ?", (symbol.strip().upper(), layout_id))
    return {"deleted_count": int(cur.rowcount)}


@router.delete("/{drawing_id}")
def delete_drawing(request: Request, drawing_id: str):
    return _REPO.delete_by_id(request.app.state.db_path, drawing_id)
