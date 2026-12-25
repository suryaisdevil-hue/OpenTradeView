"""Generic SQLite CRUD repository and safe JSON codecs."""

from __future__ import annotations

import json
import sqlite3
from typing import Any, Callable, TypeVar

from fastapi import HTTPException

from app.db import get_db

T = TypeVar("T")


def loads_json(raw: Any, default: Any) -> Any:
    if raw is None or raw == "":
        return default() if callable(default) else default
    try:
        val = json.loads(raw)
        return val
    except Exception:
        return default() if callable(default) else default


def dumps_json(val: Any) -> str:
    return json.dumps(val, ensure_ascii=False)


class SqliteTableRepo:
    """Encapsulates common single-table lookup, delete, and conflict handling."""

    def __init__(self, table: str, id_col: str = "id", not_found_msg: str = "Record not found") -> None:
        self.table = table
        self.id_col = id_col
        self.not_found_msg = not_found_msg

    def list_rows(
        self,
        db_path: str | None,
        *,
        columns: str = "*",
        where_sql: str = "",
        params: tuple[Any, ...] | list[Any] = (),
        order_by: str = "",
        limit: int | None = None,
    ) -> list[sqlite3.Row]:
        sql = f"SELECT {columns} FROM {self.table}"
        if where_sql:
            sql += f" WHERE {where_sql}"
        if order_by:
            sql += f" ORDER BY {order_by}"
        if limit is not None:
            sql += f" LIMIT {int(limit)}"
        with get_db(db_path) as conn:
            return conn.execute(sql, tuple(params)).fetchall()

    def get_row(self, db_path: str | None, row_id: str, *, columns: str = "*") -> sqlite3.Row:
        with get_db(db_path) as conn:
            row = conn.execute(
                f"SELECT {columns} FROM {self.table} WHERE {self.id_col} = ?",
                (row_id,),
            ).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail=self.not_found_msg)
        return row

    def delete_by_id(self, db_path: str | None, row_id: str) -> dict[str, str]:
        with get_db(db_path, write=True) as conn:
            cur = conn.execute(f"DELETE FROM {self.table} WHERE {self.id_col} = ?", (row_id,))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail=self.not_found_msg)
        return {"deleted": row_id}

    def map_list(
        self,
        db_path: str | None,
        mapper: Callable[[sqlite3.Row], T],
        **query_kwargs: Any,
    ) -> list[T]:
        return [mapper(r) for r in self.list_rows(db_path, **query_kwargs)]
