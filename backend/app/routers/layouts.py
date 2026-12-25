"""Multi-chart layout persistence routes."""

import time

from fastapi import APIRouter, HTTPException, Request

from app.core.repo import SqliteTableRepo, dumps_json, loads_json
from app.db import get_db
from app.models import LayoutModel, LayoutSaveRequest

router = APIRouter(prefix="/api/layouts", tags=["layouts"])
_REPO = SqliteTableRepo("layouts")


def _row_to_layout(r) -> LayoutModel:
    return LayoutModel(id=str(r["id"]), name=str(r["name"]), config=loads_json(r["config_json"], dict), updated_at=int(r["updated_at"]))


@router.get("", response_model=list[LayoutModel])
def list_layouts(request: Request):
    return _REPO.map_list(request.app.state.db_path, _row_to_layout, order_by="updated_at DESC")


@router.get("/{layout_id}", response_model=LayoutModel)
def get_layout(request: Request, layout_id: str):
    with get_db(request.app.state.db_path) as conn:
        row = conn.execute("SELECT id, name, config_json, updated_at FROM layouts WHERE id = ?", (layout_id,)).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail=f"Layout {layout_id} not found")
    return _row_to_layout(row)


@router.put("/{layout_id}", response_model=LayoutModel)
def save_layout(request: Request, layout_id: str, payload: LayoutSaveRequest):
    clean_id = layout_id.strip()
    if not clean_id:
        raise HTTPException(status_code=400, detail="Layout ID cannot be empty")
    name, now_ts = payload.name.strip(), int(time.time())
    with get_db(request.app.state.db_path, write=True) as conn:
        conn.execute(
            """
            INSERT INTO layouts (id, name, config_json, updated_at) VALUES (?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET name = excluded.name, config_json = excluded.config_json, updated_at = excluded.updated_at
            """,
            (clean_id, name, dumps_json(payload.config), now_ts),
        )
    return LayoutModel(id=clean_id, name=name, config=payload.config, updated_at=now_ts)


@router.delete("/{layout_id}")
def delete_layout(request: Request, layout_id: str):
    if layout_id == "default":
        raise HTTPException(status_code=400, detail="Default layout cannot be deleted")
    with get_db(request.app.state.db_path, write=True) as conn:
        cur = conn.execute("DELETE FROM layouts WHERE id = ?", (layout_id,))
    if cur.rowcount == 0:
        raise HTTPException(status_code=404, detail=f"Layout {layout_id} not found")
    return {"deleted": layout_id}
