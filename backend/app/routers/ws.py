"""WebSocket real-time market data subscription routes."""

from fastapi import APIRouter, WebSocket, WebSocketDisconnect, status

from app.auth import is_websocket_authenticated

router = APIRouter(tags=["ws"])


@router.websocket("/ws/quotes")
async def ws_quotes(websocket: WebSocket):
    if not is_websocket_authenticated(websocket):
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
        return

    streamer = websocket.app.state.streamer
    await streamer.register(websocket)
    try:
        while True:
            msg = await websocket.receive_json()
            action = msg.get("action")
            if action == "subscribe":
                raw_panes = msg.get("active_panes") or []
                active_panes = [
                    (str(p["symbol"]), str(p.get("interval") or "5m"))
                    for p in raw_panes
                    if isinstance(p, dict) and p.get("symbol")
                ] if isinstance(raw_panes, list) else []
                streamer.update_subscription(
                    websocket,
                    symbols=msg.get("symbols") or [],
                    active_symbol=msg.get("active_symbol"),
                    interval=msg.get("interval"),
                    active_panes=active_panes or None,
                )
            elif action == "ping":
                await websocket.send_json({"type": "pong"})
    except (WebSocketDisconnect, Exception):
        streamer.unregister(websocket)
