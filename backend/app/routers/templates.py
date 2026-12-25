"""Indicator preset template persistence routes."""

import time
import uuid

from fastapi import APIRouter, Request

from app.core.repo import SqliteTableRepo, dumps_json, loads_json
from app.db import get_db
from app.models import IndicatorTemplateCreateRequest, IndicatorTemplateModel

router = APIRouter(prefix="/api/indicator-templates", tags=["indicator-templates"])
_REPO = SqliteTableRepo("indicator_templates", not_found_msg="Indicator template not found")


def _row_to_template(r) -> IndicatorTemplateModel:
    inds = loads_json(r["indicators_json"], list)
    return IndicatorTemplateModel(
        id=str(r["id"]), name=str(r["name"]),
        indicators=inds if isinstance(inds, list) else [], updated_at=int(r["updated_at"]),
    )


@router.get("", response_model=list[IndicatorTemplateModel])
def list_indicator_templates(request: Request):
    return _REPO.map_list(request.app.state.db_path, _row_to_template, order_by="updated_at DESC, name ASC")


@router.post("", response_model=IndicatorTemplateModel)
def create_indicator_template(request: Request, body: IndicatorTemplateCreateRequest):
    tid, now, name = str(uuid.uuid4()), int(time.time()), body.name.strip()
    with get_db(request.app.state.db_path, write=True) as conn:
        conn.execute(
            "INSERT INTO indicator_templates (id, name, indicators_json, updated_at) VALUES (?, ?, ?, ?)",
            (tid, name, dumps_json(body.indicators), now),
        )
    return IndicatorTemplateModel(id=tid, name=name, indicators=body.indicators, updated_at=now)


@router.delete("/{template_id}")
def delete_indicator_template(request: Request, template_id: str):
    return _REPO.delete_by_id(request.app.state.db_path, template_id)
