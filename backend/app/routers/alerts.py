"""Alert rule management, trigger log queries, and Feishu test push routes."""

import time
import uuid

from fastapi import APIRouter, HTTPException, Query, Request

from app.config import settings
from app.core.repo import SqliteTableRepo, loads_json
from app.db import get_db
from app.models import (
    AlertCreateRequest,
    AlertLogModel,
    AlertModel,
    AlertUpdateRequest,
    FeishuTestRequest,
)
from app.services.alert_engine import build_feishu_card, row_to_alert, send_feishu_notification

router = APIRouter(prefix="/api/alerts", tags=["alerts"])
_ALERT_REPO = SqliteTableRepo("alerts", not_found_msg="Alert rule not found")
_LOG_REPO = SqliteTableRepo("alert_logs")


def _row_to_log(r) -> AlertLogModel:
    return AlertLogModel(
        id=r["id"], alert_id=r["alert_id"], symbol=r["symbol"], message=r["message"],
        payload=loads_json(r["payload_json"], dict), triggered_at=r["triggered_at"],
    )


@router.get("", response_model=list[AlertModel])
def list_alerts(request: Request):
    return _ALERT_REPO.map_list(request.app.state.db_path, row_to_alert, order_by="created_at DESC")


@router.get("/logs", response_model=list[AlertLogModel])
def list_alert_logs(request: Request, limit: int = Query(default=50, ge=1, le=200)):
    return _LOG_REPO.map_list(request.app.state.db_path, _row_to_log, order_by="triggered_at DESC", limit=limit)


@router.post("", response_model=AlertModel)
def create_alert(request: Request, body: AlertCreateRequest):
    aid, now, sym = str(uuid.uuid4()), int(time.time()), body.symbol.strip().upper()
    with get_db(request.app.state.db_path, write=True) as conn:
        conn.execute(
            "INSERT INTO alerts (id, symbol, interval, condition_json, channels_json, status, last_triggered_at, created_at) VALUES (?, ?, ?, ?, ?, 'active', NULL, ?)",
            (aid, sym, body.interval, body.condition.model_dump_json(), body.channels.model_dump_json(), now),
        )
    return AlertModel(
        id=aid, symbol=sym, interval=body.interval, condition=body.condition,
        channels=body.channels, status="active", last_triggered_at=None, created_at=now,
    )


@router.put("/{alert_id}", response_model=AlertModel)
def update_alert(request: Request, alert_id: str, body: AlertUpdateRequest):
    with get_db(request.app.state.db_path, write=True) as conn:
        ex = conn.execute("SELECT * FROM alerts WHERE id = ?", (alert_id,)).fetchone()
        if not ex:
            raise HTTPException(status_code=404, detail="Alert rule not found")
        cur = row_to_alert(ex)
        next_status = body.status if body.status is not None else cur.status
        next_cond = body.condition if body.condition is not None else cur.condition
        next_chan = body.channels if body.channels is not None else cur.channels
        conn.execute(
            "UPDATE alerts SET status = ?, condition_json = ?, channels_json = ? WHERE id = ?",
            (next_status, next_cond.model_dump_json(), next_chan.model_dump_json(), alert_id),
        )
    return AlertModel(
        id=alert_id, symbol=cur.symbol, interval=cur.interval, condition=next_cond,
        channels=next_chan, status=next_status, last_triggered_at=cur.last_triggered_at, created_at=cur.created_at,
    )


@router.delete("/{alert_id}")
def delete_alert(request: Request, alert_id: str):
    return _ALERT_REPO.delete_by_id(request.app.state.db_path, alert_id)


@router.post("/{alert_id}/evaluate")
async def evaluate_alert_now(request: Request, alert_id: str):
    try:
        hit, log_item, detail = await request.app.state.alert_engine.evaluate_single(alert_id, ignore_cooldown=True)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail="Alert rule not found") from exc
    return {"triggered": hit, "detail": detail, "log": log_item.model_dump() if log_item else None}


@router.post("/test-feishu")
async def test_feishu_webhook(body: FeishuTestRequest):
    url = body.webhook_url.strip() or settings.feishu_webhook_url
    secret = body.secret.strip() or settings.feishu_webhook_secret
    card = build_feishu_card("TEST", "5m", 100.0, "OpenView Feishu Alert Test", body.message, int(time.time()))
    ok, detail = await send_feishu_notification(url, secret, card)
    return {"ok": ok, "detail": detail}
