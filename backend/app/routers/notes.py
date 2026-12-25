"""Symbol trade journal notes CRUD routes."""

import time
import uuid

from fastapi import APIRouter, HTTPException, Query, Request

from app.core.repo import SqliteTableRepo
from app.db import get_db
from app.models import SymbolNoteCreateRequest, SymbolNoteModel, SymbolNoteUpdateRequest

router = APIRouter(prefix="/api/notes", tags=["notes"])
_REPO = SqliteTableRepo("symbol_notes", not_found_msg="Note not found")


def _row_to_note(r) -> SymbolNoteModel:
    return SymbolNoteModel(
        id=str(r["id"]), symbol=str(r["symbol"]), title=str(r["title"]),
        content=str(r["content"]), created_at=int(r["created_at"]), updated_at=int(r["updated_at"]),
    )


@router.get("", response_model=list[SymbolNoteModel])
def list_notes(request: Request, symbol: str | None = Query(default=None), q: str | None = Query(default=None)):
    clauses: list[str] = []
    params: list[str] = []
    if symbol and symbol.strip():
        clauses.append("symbol = ?")
        params.append(symbol.strip().upper())
    if q and q.strip():
        like_q = f"%{q.strip()}%"
        clauses.append("(title LIKE ? OR content LIKE ? OR symbol LIKE ?)")
        params.extend([like_q, like_q, like_q])
    return _REPO.map_list(
        request.app.state.db_path, _row_to_note,
        where_sql=" AND ".join(clauses), params=params, order_by="updated_at DESC, rowid DESC",
    )


@router.post("", response_model=SymbolNoteModel)
def create_note(request: Request, payload: SymbolNoteCreateRequest):
    nid, now_ts, sym = f"note-{uuid.uuid4().hex[:10]}", int(time.time()), payload.symbol.strip().upper()
    title = payload.title.strip() or f"{sym} Trade Note"
    with get_db(request.app.state.db_path, write=True) as conn:
        conn.execute(
            "INSERT INTO symbol_notes (id, symbol, title, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
            (nid, sym, title, payload.content, now_ts, now_ts),
        )
    return SymbolNoteModel(id=nid, symbol=sym, title=title, content=payload.content, created_at=now_ts, updated_at=now_ts)


@router.put("/{note_id}", response_model=SymbolNoteModel)
def update_note(request: Request, note_id: str, payload: SymbolNoteUpdateRequest):
    now_ts = int(time.time())
    with get_db(request.app.state.db_path, write=True) as conn:
        row = conn.execute("SELECT * FROM symbol_notes WHERE id = ?", (note_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Note not found")
        new_title = payload.title.strip() if payload.title is not None else str(row["title"])
        if not new_title:
            raise HTTPException(status_code=400, detail="Note title cannot be empty")
        new_content = payload.content if payload.content is not None else str(row["content"])
        conn.execute(
            "UPDATE symbol_notes SET title = ?, content = ?, updated_at = ? WHERE id = ?",
            (new_title, new_content, now_ts, note_id),
        )
    return SymbolNoteModel(
        id=note_id, symbol=str(row["symbol"]), title=new_title, content=new_content,
        created_at=int(row["created_at"]), updated_at=now_ts,
    )


@router.delete("/{note_id}")
def delete_note(request: Request, note_id: str):
    return _REPO.delete_by_id(request.app.state.db_path, note_id)
