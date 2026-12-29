"""24/7 background alert monitoring engine (in-memory stream first, pure NumPy indicators, atomic transitions, SSRF validation)."""

from __future__ import annotations

import asyncio
import base64
import hashlib
import hmac
import json
import logging
import time
import uuid
from datetime import datetime, timezone
from typing import Any

from app.config import settings
from app.core.http_safe import get_http_client, validate_safe_url
from app.core.indicators import macd_last2, rsi_wilder_last, sma_last2
from app.core.periodic import PeriodicTask
from app.core.repo import loads_json
from app.db import get_db
from app.models import AlertChannelsModel, AlertConditionModel, AlertLogModel, AlertModel, BarModel
from app.services.bar_store import BarStoreService
from app.services.streamer import QuoteStreamer

logger = logging.getLogger("openview.alerts")


def build_feishu_sign(timestamp: int, secret: str) -> str:
    return base64.b64encode(hmac.new(f"{timestamp}\n{secret}".encode("utf-8"), digestmod=hashlib.sha256).digest()).decode("utf-8")


def build_feishu_card(symbol: str, interval: str, price: float | None, title: str, message: str, triggered_at: int) -> dict[str, Any]:
    ts_str = datetime.fromtimestamp(triggered_at, tz=timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")
    price_str = f"{price:.4f}".rstrip("0").rstrip(".") if price is not None else "--"
    fields = [{"is_short": True, "text": {"tag": "lark_md", "content": f"**{k}**: {v}"}} for k, v in (("Symbol", symbol), ("Interval", interval), ("Trigger Price", price_str), ("Triggered At", ts_str))]
    return {"msg_type": "interactive", "card": {"header": {"title": {"tag": "plain_text", "content": title}, "template": "red"}, "elements": [{"tag": "div", "fields": fields}, {"tag": "div", "text": {"tag": "lark_md", "content": f"**Details**: {message}"}}]}}


async def send_feishu_notification(webhook_url: str, secret: str, card_payload: dict[str, Any]) -> tuple[bool, str]:
    if not (url := (webhook_url or "").strip()):
        return False, "FEISHU_WEBHOOK_URL is not configured"
    try:
        safe_url = validate_safe_url(url, require_https=True)
    except Exception as exc:
        return False, f"Unsafe webhook URL: {getattr(exc, 'detail', str(exc))}"
    payload = dict(card_payload)
    if (clean_secret := (secret or "").strip()):
        ts = int(time.time())
        payload.update({"timestamp": str(ts), "sign": build_feishu_sign(ts, clean_secret)})
    try:
        resp = await get_http_client().post(safe_url, json=payload, timeout=8.0)
        if resp.status_code >= 400:
            return False, f"Feishu API returned HTTP {resp.status_code}"
        try:
            body = resp.json()
            if (code := body.get("code", body.get("StatusCode", 0))) not in (0, None):
                return False, f"Feishu error code {code}: {str(body.get('msg', ''))[:80]}"
        except Exception:
            pass
        return True, "Sent successfully"
    except Exception as exc:
        return False, f"Request failed: {exc}"


def clean_telegram_bot_token(bot_token: str) -> str:
    """Sanitize and validate a Telegram Bot Token, stripping accidental 'bot' prefix and blocking path injection."""
    token = (bot_token or "").strip()
    if token.lower().startswith("bot") and ":" in token[3:]:
        token = token[3:]
    if not token:
        return ""
    if any(ch.isspace() or ch in "/?#@" for ch in token):
        raise ValueError("Invalid Telegram Bot Token format (cannot contain spaces, slashes, or URL special chars)")
    return token


async def send_telegram_notification(
    bot_token: str,
    chat_id: str,
    text_html: str,
    *,
    api_base: str = "https://api.telegram.org",
    disable_web_page_preview: bool = True,
) -> tuple[bool, str]:
    """Send an HTML notification via Telegram Bot API sendMessage, redacting the token from any error."""
    try:
        clean_token = clean_telegram_bot_token(bot_token)
    except ValueError as exc:
        return False, str(exc)
    if not clean_token:
        return False, "Telegram Bot Token is not configured"
    clean_chat_id = (chat_id or "").strip()
    if not clean_chat_id:
        return False, "Telegram Chat ID is not configured"

    base = (api_base or "").strip().rstrip("/") or "https://api.telegram.org"
    try:
        safe_base = validate_safe_url(base, require_https=True).rstrip("/")
    except Exception as exc:
        return False, f"Unsafe Telegram API URL: {getattr(exc, 'detail', str(exc))}"

    endpoint = f"{safe_base}/bot{clean_token}/sendMessage"
    payload = {
        "chat_id": clean_chat_id,
        "text": text_html,
        "parse_mode": "HTML",
        "disable_web_page_preview": disable_web_page_preview,
    }
    try:
        resp = await get_http_client().post(endpoint, json=payload, timeout=8.0)
        try:
            body = resp.json()
        except Exception:
            body = {}
        if resp.status_code >= 400 or body.get("ok") is not True:
            desc = str(body.get("description") or "").replace(clean_token, "***")
            if desc:
                return False, f"Telegram API error: {desc[:120]}"
            return False, f"Telegram API returned HTTP {resp.status_code}"
        return True, "Telegram test message sent"
    except Exception as exc:
        masked_err = str(exc).replace(clean_token, "***")
        return False, f"Telegram request error: {masked_err}"


def compute_drawing_price_at(tool_type: str, points: list[dict[str, Any]], ts: int) -> float | None:
    if not points:
        return None
    if tool_type == "horizontal_line" or len(points) == 1:
        try:
            return float(points[0]["price"])
        except (KeyError, TypeError, ValueError):
            return None
    try:
        t1, p1, t2, p2 = float(points[0]["time"]), float(points[0]["price"]), float(points[1]["time"]), float(points[1]["price"])
    except (KeyError, TypeError, ValueError):
        return None
    if tool_type not in ("ray", "extended_line") and (ts < min(t1, t2) or ts > max(t1, t2)):
        return None
    return p2 if abs(t2 - t1) < 1e-9 else p1 + (p2 - p1) * ((ts - t1) / (t2 - t1))


def evaluate_condition(cond: AlertConditionModel, bars: list[BarModel], drawing_row: dict[str, Any] | None = None) -> tuple[bool, str, float | None]:
    """Evaluate a single alert condition (pure NumPy/scalar computation, no Pandas overhead)."""
    if not bars:
        return False, "", None
    cur, prev, kind = bars[-1], (bars[-2] if len(bars) >= 2 else None), cond.kind
    cur_p = float(cur.close)

    if kind == "price_above": return (True, f"Price {cur_p:.2f} >= {cond.value:.2f}", cur_p) if cur_p >= cond.value else (False, "", cur_p)
    if kind == "price_below": return (True, f"Price {cur_p:.2f} <= {cond.value:.2f}", cur_p) if cur_p <= cond.value else (False, "", cur_p)
    if kind == "price_cross_up": return (True, f"Price crossed above {cond.value:.2f} (prev {prev.close:.2f} -> {cur_p:.2f})", cur_p) if (prev and float(prev.close) < cond.value <= cur_p) else (False, "", cur_p)
    if kind == "price_cross_down": return (True, f"Price crossed below {cond.value:.2f} (prev {prev.close:.2f} -> {cur_p:.2f})", cur_p) if (prev and float(prev.close) > cond.value >= cur_p) else (False, "", cur_p)
    if kind in ("pct_change_above", "pct_change_below"):
        if not prev or float(prev.close) <= 0:
            return False, "", cur_p
        pct = ((cur_p - float(prev.close)) / float(prev.close)) * 100.0
        if kind == "pct_change_above" and pct >= cond.value: return True, f"Bar gain +{pct:.2f}% reached +{cond.value:.2f}%", cur_p
        if kind == "pct_change_below" and pct <= -abs(cond.value): return True, f"Bar drop {pct:.2f}% reached -{abs(cond.value):.2f}%", cur_p
        return False, "", cur_p
    if kind in ("drawing_cross_up", "drawing_cross_down"):
        if not prev or not drawing_row:
            return False, "", cur_p
        pts, tt = drawing_row.get("points") or [], drawing_row.get("tool_type", "trend_line")
        prev_l, cur_l = compute_drawing_price_at(tt, pts, prev.ts), compute_drawing_price_at(tt, pts, cur.ts)
        if prev_l is None or cur_l is None:
            return False, "", cur_p
        if kind == "drawing_cross_up" and float(prev.close) < prev_l and cur_p >= cur_l: return True, f"Price crossed above drawing {cur_l:.2f} (last {cur_p:.2f})", cur_p
        if kind == "drawing_cross_down" and float(prev.close) > prev_l and cur_p <= cur_l: return True, f"Price crossed below drawing {cur_l:.2f} (last {cur_p:.2f})", cur_p
        return False, "", cur_p

    closes = [float(b.close) for b in bars]
    if kind in ("rsi_above", "rsi_below"):
        if (cur_rsi := rsi_wilder_last(closes, cond.period)) is not None:
            if kind == "rsi_above" and cur_rsi >= cond.value: return True, f"RSI({cond.period})={cur_rsi:.1f} >= {cond.value:.1f}", cur_p
            if kind == "rsi_below" and cur_rsi <= cond.value: return True, f"RSI({cond.period})={cur_rsi:.1f} <= {cond.value:.1f}", cur_p
        return False, "", cur_p
    if kind in ("ma_cross_up", "ma_cross_down"):
        fn = max(2, cond.fast); sn = max(fn + 1, cond.slow)
        if len(closes) >= sn + 2 and (fp := sma_last2(closes, fn)) and (sp := sma_last2(closes, sn)):
            if kind == "ma_cross_up" and fp[0] <= sp[0] and fp[1] > sp[1]: return True, f"Golden cross: SMA({fn}) crossed above SMA({sn})", cur_p
            if kind == "ma_cross_down" and fp[0] >= sp[0] and fp[1] < sp[1]: return True, f"Death cross: SMA({fn}) crossed below SMA({sn})", cur_p
        return False, "", cur_p
    if kind in ("macd_cross_up", "macd_cross_down") and (pair := macd_last2(closes, cond.fast, cond.slow, cond.signal)):
        p_dif, p_dea, dif, dea = pair
        if kind == "macd_cross_up" and p_dif <= p_dea and dif > dea: return True, f"MACD({cond.fast},{cond.slow},{cond.signal}) bullish crossover", cur_p
        if kind == "macd_cross_down" and p_dif >= p_dea and dif < dea: return True, f"MACD({cond.fast},{cond.slow},{cond.signal}) bearish crossover", cur_p
    return False, "", cur_p


def row_to_alert(row: Any) -> AlertModel:
    return AlertModel(
        id=row["id"], symbol=row["symbol"], interval=row["interval"],
        condition=AlertConditionModel(**loads_json(row["condition_json"], dict)),
        channels=AlertChannelsModel(**loads_json(row["channels_json"], dict)),
        status=row["status"], last_triggered_at=row["last_triggered_at"], created_at=row["created_at"],
    )


class AlertEngine(PeriodicTask):
    """24/7 background alert engine: reads live in-memory streams and local cache first to avoid redundant polling."""
    task_name = "openview-alert-engine"

    def __init__(self, bar_store: BarStoreService, streamer: QuoteStreamer, db_path: str | None = None, interval_sec: int = 5) -> None:
        super().__init__()
        self.bar_store, self.streamer, self.db_path, self.interval_sec = bar_store, streamer, db_path, max(2, interval_sec)

    def _load_drawings_batch(self, drawing_ids: set[str]) -> dict[str, dict[str, Any]]:
        if not drawing_ids:
            return {}
        ph = ",".join("?" for _ in drawing_ids)
        with get_db(self.db_path) as conn:
            rows = conn.execute(f"SELECT id, symbol, tool_type, points_json FROM drawings WHERE id IN ({ph})", tuple(drawing_ids)).fetchall()
        return {r["id"]: {"id": r["id"], "symbol": r["symbol"], "tool_type": r["tool_type"], "points": loads_json(r["points_json"], list)} for r in rows}

    async def _get_bars_for_alert(self, symbol: str, interval: str) -> list[BarModel]:
        bars = list((await self.bar_store.get_bars(symbol=symbol, interval=interval, session_mode="eth", limit=120, refresh=False)).bars)
        if (live_bar := self.streamer._latest_bars.get((symbol, interval))) is not None:
            if not bars: bars = [live_bar]
            elif live_bar.ts == bars[-1].ts: bars[-1] = live_bar
            elif live_bar.ts > bars[-1].ts: bars.append(live_bar)
        elif (live_q := self.streamer._latest_quotes.get(symbol)) is not None and live_q.price and bars:
            last = bars[-1]
            bars[-1] = last.model_copy(update={"high": max(last.high, live_q.price), "low": min(last.low, live_q.price), "close": live_q.price})
        return bars

    @staticmethod
    async def send_genesis_alert_webhook(
        webhook_url: str,
        secret: str,
        alert_payload: dict[str, Any],
    ) -> tuple[bool, str]:
        """POST a triggered alert to GENESIS OS (`X-OpenTradeView-Secret`), SSRF-checked, zero Telegram tokens on HF."""
        clean_url = (webhook_url or "").strip()
        clean_secret = (secret or "").strip()
        if not clean_url or not clean_secret:
            return False, "GENESIS alert webhook not configured"
        try:
            safe_url = validate_safe_url(clean_url, require_https=True)
        except Exception as exc:
            return False, f"Unsafe GENESIS webhook URL: {getattr(exc, 'detail', str(exc))}"
        try:
            resp = await get_http_client().post(
                safe_url,
                json=alert_payload,
                headers={"X-OpenTradeView-Secret": clean_secret},
                timeout=8.0,
            )
            if resp.status_code >= 400:
                return False, f"GENESIS webhook returned HTTP {resp.status_code}"
            return True, "Forwarded to GENESIS OS"
        except Exception as exc:
            masked = str(exc).replace(clean_secret, "***")
            return False, f"GENESIS webhook request failed: {masked}"

    async def _dispatch_trigger(self, alert: AlertModel, message: str, trigger_price: float | None) -> AlertLogModel | None:
        now, new_status = int(time.time()), ("triggered" if alert.condition.once else alert.status)
        with get_db(self.db_path, write=True) as conn:
            if alert.condition.once:
                if conn.execute("UPDATE alerts SET last_triggered_at = ?, status = 'triggered' WHERE id = ? AND status = 'active'", (now, alert.id)).rowcount == 0:
                    return None
            else:
                conn.execute("UPDATE alerts SET last_triggered_at = ? WHERE id = ?", (now, alert.id))

        full_msg = f"[{alert.symbol} {alert.interval}] {message}" + (f" (Note: {alert.condition.note})" if alert.condition.note else "")
        feishu_result: dict[str, Any] = {"enabled": alert.channels.feishu, "sent": False, "detail": "Disabled"}
        if alert.channels.feishu:
            if getattr(settings, "openview_headless_only", False):
                feishu_result = {"enabled": True, "sent": False, "detail": "Blocked by OPENVIEW_HEADLESS_ONLY"}
            else:
                card = build_feishu_card(symbol=alert.symbol, interval=alert.interval, price=trigger_price, title=f"OpenView Market Alert: {alert.symbol}", message=full_msg, triggered_at=now)
                ok, detail = await send_feishu_notification(alert.channels.feishu_webhook_url or settings.feishu_webhook_url, alert.channels.feishu_webhook_secret or settings.feishu_webhook_secret, card)
                feishu_result = {"enabled": True, "sent": ok, "detail": detail}

        genesis_result: dict[str, Any] = {"enabled": bool(settings.genesis_alert_webhook_url and settings.genesis_alert_webhook_secret), "sent": False, "detail": "Not configured"}
        if genesis_result["enabled"]:
            g_ok, g_detail = await self.send_genesis_alert_webhook(
                settings.genesis_alert_webhook_url,
                settings.genesis_alert_webhook_secret,
                {
                    "alert_id": alert.id,
                    "symbol": alert.symbol,
                    "interval": alert.interval,
                    "condition_kind": alert.condition.kind,
                    "trigger_price": trigger_price,
                    "message": message,
                    "note": alert.condition.note,
                    "triggered_at": now,
                },
            )
            genesis_result = {"enabled": True, "sent": g_ok, "detail": g_detail}

        payload = {"interval": alert.interval, "price": trigger_price, "kind": alert.condition.kind, "channels": alert.channels.model_dump(exclude={"feishu_webhook_secret"}), "feishu": feishu_result, "genesis_webhook": genesis_result}
        log_id = str(uuid.uuid4())
        with get_db(self.db_path, write=True) as conn:
            conn.execute("INSERT INTO alert_logs (id, alert_id, symbol, message, payload_json, triggered_at) VALUES (?, ?, ?, ?, ?, ?)", (log_id, alert.id, alert.symbol, full_msg, json.dumps(payload, ensure_ascii=False), now))
        log_model = AlertLogModel(id=log_id, alert_id=alert.id, symbol=alert.symbol, message=full_msg, payload=payload, triggered_at=now)
        if alert.channels.popup:
            await self.streamer.broadcast_all({"type": "alert", "data": {"id": log_model.id, "alert_id": alert.id, "symbol": alert.symbol, "interval": alert.interval, "message": full_msg, "price": trigger_price, "sound": alert.channels.sound, "triggered_at": now, "new_status": new_status}})
        return log_model

    async def evaluate_all_once(self) -> list[AlertLogModel]:
        with get_db(self.db_path) as conn:
            alerts = [row_to_alert(r) for r in conn.execute("SELECT * FROM alerts WHERE status = 'active'").fetchall()]
        now = int(time.time())
        eligible = [a for a in alerts if not (a.last_triggered_at is not None and a.condition.cooldown_sec > 0 and now - a.last_triggered_at < a.condition.cooldown_sec)]
        if not eligible:
            return []
        drawings_map = await asyncio.to_thread(self._load_drawings_batch, {a.condition.drawing_id for a in eligible if a.condition.drawing_id})
        sem, bars_cache = asyncio.Semaphore(4), {}

        async def _load_key(sym: str, iv: str) -> None:
            async with sem:
                try: bars_cache[(sym, iv)] = await self._get_bars_for_alert(sym, iv)
                except Exception as exc: logger.debug("Alert bar fetch failed for %s %s: %s", sym, iv, exc); bars_cache[(sym, iv)] = []

        await asyncio.gather(*(_load_key(s, iv) for s, iv in {(a.symbol, a.interval) for a in eligible}))
        triggered_logs: list[AlertLogModel] = []
        for alert in eligible:
            if not (bars := bars_cache.get((alert.symbol, alert.interval))): continue
            d_row = drawings_map.get(alert.condition.drawing_id) if alert.condition.drawing_id else None
            if d_row and str(d_row.get("symbol", "")).upper() != alert.symbol: d_row = None
            hit, msg, price = evaluate_condition(alert.condition, bars, drawing_row=d_row)
            if hit and (log_item := await self._dispatch_trigger(alert, msg, price)) is not None:
                triggered_logs.append(log_item)
        return triggered_logs

    async def evaluate_single(self, alert_id: str, ignore_cooldown: bool = True) -> tuple[bool, AlertLogModel | None, str]:
        with get_db(self.db_path) as conn:
            if not (row := conn.execute("SELECT * FROM alerts WHERE id = ?", (alert_id,)).fetchone()):
                raise KeyError(alert_id)
        alert = row_to_alert(row)
        if not ignore_cooldown and alert.last_triggered_at is not None and int(time.time()) - alert.last_triggered_at < alert.condition.cooldown_sec:
            return False, None, "In cooldown period"
        bars = await self._get_bars_for_alert(alert.symbol, alert.interval)
        d_map = self._load_drawings_batch({alert.condition.drawing_id} if alert.condition.drawing_id else set())
        d_row = d_map.get(alert.condition.drawing_id) if alert.condition.drawing_id else None
        if d_row and str(d_row.get("symbol", "")).upper() != alert.symbol: d_row = None
        hit, msg, price = evaluate_condition(alert.condition, bars, drawing_row=d_row)
        if not hit:
            return False, None, f"Condition not met (last {price:.2f})" if price is not None else "Condition not met"
        if (log_item := await self._dispatch_trigger(alert, msg, price)) is None:
            return False, None, "Alert already triggered concurrently"
        return True, log_item, log_item.message

    async def _run_loop(self) -> None:
        while not self._stop_event.is_set():
            try:
                await self.evaluate_all_once()
            except Exception as exc:
                logger.warning("Alert monitor loop error: %s", exc)
            if await self._sleep_or_stop(self.interval_sec):
                break
