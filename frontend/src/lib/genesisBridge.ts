import { api } from "../services/api";
import { useAppStore } from "../store/useAppStore";
import type {
  AlertConditionKind,
  ChartPaneState,
  ChartStyle,
  DrawingPoint,
  DrawingStyle,
  IndicatorKind,
  Interval,
  PersistableDrawingTool,
  ScriptTradeMarker,
  SplitMode,
} from "../types/market";
import { INDICATOR_TEMPLATES } from "../utils/indicatorCatalog";
import { runPineScript } from "../utils/pineRunner";
import { simulateIndicatorSignalBacktest } from "../utils/pineSignalBacktest";

export const ALLOWED_GENESIS_ORIGINS = new Set<string>([
  "https://genesis-v2-ten.vercel.app",
  "http://localhost:3000",
  "http://127.0.0.1:3000",
]);

export interface GenesisCommandMessage {
  source: "GENESIS_OS";
  requestId: string;
  command: string;
  payload?: Record<string, unknown>;
}

export interface GenesisBridgeReply {
  source: "OPENTRADEVIEW";
  requestId: string;
  ok: boolean;
  data?: unknown;
  error?: string;
}

export interface GenesisStateSnapshot {
  paneId: string;
  symbol: string;
  interval: Interval;
  sessionMode: string;
  chartStyle: ChartStyle;
  splitMode: SplitMode;
  layoutId: string;
  layoutName: string;
  theme: string;
  timezone: string;
  indicators: Array<{
    id: string;
    kind: IndicatorKind;
    name: string;
    pane: "main" | "sub";
    visible: boolean;
    params: Record<string, number>;
  }>;
  drawingsCount: number;
  mountedScriptsCount: number;
  alertsCount: number;
  barsCount: number;
  lastBarTime: number | null;
  lastClose: number | null;
  replay: {
    active: boolean;
    selectingCutPoint: boolean;
    playing: boolean;
    speed: number;
    cutoffIndex: number | null;
  };
}

const INTERVAL_ALIASES: Record<string, Interval> = {
  "1m": "1m", "2m": "2m", "3m": "3m", "5m": "5m", "10m": "10m", "15m": "15m", "30m": "30m",
  "1h": "1h", "60m": "1h", "2h": "2h", "4h": "4h", "6h": "6h", "12h": "12h",
  "1d": "1d", "d": "1d", "day": "1d", "daily": "1d",
  "1w": "1wk", "1wk": "1wk", "w": "1wk", "week": "1wk", "weekly": "1wk",
  "1mo": "1mo", "mo": "1mo", "month": "1mo", "monthly": "1mo",
};

const CHART_STYLE_ALIASES: Record<string, ChartStyle> = {
  bars: "bars",
  bar: "bars",
  candles: "candles",
  candle: "candles",
  candlestick: "candles",
  candlesticks: "candles",
  hollow: "hollow",
  hollow_candles: "hollow",
  "hollow candles": "hollow",
  volume_candles: "volume_candles",
  line: "line",
  line_markers: "line_markers",
  step_line: "step_line",
  area: "area",
  hlc_area: "hlc_area",
  baseline: "baseline",
  columns: "columns",
  high_low: "high_low",
  footprint: "volume_footprint",
  volume_footprint: "volume_footprint",
  "volume footprint": "volume_footprint",
  tpo: "tpo",
  volume_profile: "session_vp",
  "volume profile": "session_vp",
  session_vp: "session_vp",
  vp: "session_vp",
  heikin_ashi: "heikin_ashi",
  "heikin ashi": "heikin_ashi",
  heikinashi: "heikin_ashi",
  renko: "renko",
  line_break: "line_break",
  "line break": "line_break",
  kagi: "kagi",
  point_figure: "point_figure",
  "point & figure": "point_figure",
  pnf: "point_figure",
  range: "range_bars",
  range_bars: "range_bars",
  "range bars": "range_bars",
};

const LAYOUT_ALIASES: Record<string, SplitMode> = {
  "1": "1", single: "1",
  "2": "2h", "2h": "2h", "2-split": "2h", "2split": "2h", "2side": "2h", "side": "2h",
  "2v": "2v", "2stack": "2v", "stack": "2v",
  "3": "3", "3-split": "3",
  "4": "4", "4-split": "4", "4split": "4", "4grid": "4",
  "6": "6", "6-split": "6", "6grid": "6",
  "8": "8", "8-split": "8", "8grid": "8",
};

const DRAWING_TOOL_ALIASES: Record<string, PersistableDrawingTool> = {
  horizontal_line: "horizontal_line",
  hline: "horizontal_line",
  horizontal: "horizontal_line",
  horizontal_ray: "horizontal_ray",
  hray: "horizontal_ray",
  vertical_line: "vertical_line",
  vline: "vertical_line",
  trend_line: "trend_line",
  trendline: "trend_line",
  ray: "ray",
  extended_line: "extended_line",
  rectangle: "rectangle",
  box: "rectangle",
  text_note: "text_note",
  text: "text_note",
  label: "text_note",
  price_label: "price_label",
  callout: "callout",
  arrow_up: "arrow_up",
  arrow_down: "arrow_down",
  arrow_line: "arrow_line",
  parallel_channel: "parallel_channel",
  fib_retracement: "fib_retracement",
  long_position: "long_position",
  short_position: "short_position",
  ellipse: "ellipse",
  triangle: "triangle",
};

const VALID_ALERT_KINDS = new Set<AlertConditionKind>([
  "price_above",
  "price_below",
  "price_cross_up",
  "price_cross_down",
  "pct_change_above",
  "pct_change_below",
  "drawing_cross_up",
  "drawing_cross_down",
  "rsi_above",
  "rsi_below",
  "ma_cross_up",
  "ma_cross_down",
  "macd_cross_up",
  "macd_cross_down",
]);

function getActivePane(): ChartPaneState | undefined {
  const s = useAppStore.getState();
  return s.panes.find((p) => p.id === s.activePaneId) ?? s.panes[0];
}

function normalizeInterval(raw: unknown): Interval | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (trimmed === "1M") return "1mo";
  return INTERVAL_ALIASES[trimmed.toLowerCase()] ?? null;
}

function normalizeChartStyle(raw: unknown): ChartStyle | null {
  if (typeof raw !== "string") return null;
  const key = raw.trim().toLowerCase().replace(/-/g, "_");
  return CHART_STYLE_ALIASES[key] ?? CHART_STYLE_ALIASES[raw.trim().toLowerCase()] ?? null;
}

function normalizeLayout(raw: unknown): SplitMode | null {
  if (typeof raw === "number") return LAYOUT_ALIASES[String(raw)] ?? null;
  if (typeof raw !== "string") return null;
  return LAYOUT_ALIASES[raw.trim().toLowerCase()] ?? null;
}

function buildStateSnapshot(): GenesisStateSnapshot {
  const s = useAppStore.getState();
  const pane = getActivePane();
  const lastBar = pane && pane.bars.length > 0 ? pane.bars[pane.bars.length - 1] : null;
  return {
    paneId: pane?.id ?? "",
    symbol: pane?.symbol ?? "",
    interval: pane?.interval ?? "5m",
    sessionMode: pane?.sessionMode ?? "eth",
    chartStyle: pane?.chartStyle ?? "candles",
    splitMode: s.splitMode,
    layoutId: s.layoutId,
    layoutName: s.layoutName,
    theme: s.theme,
    timezone: s.timezone,
    indicators: (pane?.indicators ?? []).map((i) => ({
      id: i.id,
      kind: i.kind,
      name: i.name,
      pane: i.pane,
      visible: i.visible,
      params: { ...i.params },
    })),
    drawingsCount: pane?.drawings.length ?? 0,
    mountedScriptsCount: s.mountedScripts.length,
    alertsCount: s.alerts.length,
    barsCount: pane?.bars.length ?? 0,
    lastBarTime: lastBar?.ts ?? null,
    lastClose: lastBar?.close ?? null,
    replay: {
      active: s.replay.active,
      selectingCutPoint: s.replay.selectingCutPoint,
      playing: s.replay.playing,
      speed: s.replay.speed,
      cutoffIndex: s.replay.cutoffIndex,
    },
  };
}

function resolveReferrerOrigin(): string | null {
  try {
    if (!document.referrer) return null;
    const origin = new URL(document.referrer).origin;
    return ALLOWED_GENESIS_ORIGINS.has(origin) ? origin : null;
  } catch {
    return null;
  }
}

function parseDrawingPoints(
  toolType: PersistableDrawingTool,
  payload: Record<string, unknown>,
  pane: ChartPaneState
): DrawingPoint[] | null {
  if (Array.isArray(payload.points) && payload.points.length > 0) {
    const pts: DrawingPoint[] = [];
    for (const raw of payload.points) {
      if (!raw || typeof raw !== "object") return null;
      const t = Number((raw as Record<string, unknown>).time);
      const p = Number((raw as Record<string, unknown>).price);
      if (!Number.isFinite(t) || !Number.isFinite(p)) return null;
      pts.push({ time: t, price: p });
    }
    return pts;
  }

  const lastBar = pane.bars.length > 0 ? pane.bars[pane.bars.length - 1] : null;
  const fallbackTime = lastBar?.ts ?? Math.floor(Date.now() / 1000);
  const prevBarTime = pane.bars.length > 20 ? pane.bars[pane.bars.length - 20].ts : fallbackTime - 3600;

  const price = Number(payload.price);
  const time = payload.time !== undefined ? Number(payload.time) : fallbackTime;

  if (toolType === "horizontal_line" || toolType === "horizontal_ray" || toolType === "text_note" || toolType === "price_label" || toolType === "vertical_line") {
    if (!Number.isFinite(price) || !Number.isFinite(time)) return null;
    return [{ time, price }];
  }

  const startPrice = payload.startPrice !== undefined ? Number(payload.startPrice) : price;
  const endPrice = payload.endPrice !== undefined ? Number(payload.endPrice) : price;
  const startTime = payload.startTime !== undefined ? Number(payload.startTime) : prevBarTime;
  const endTime = payload.endTime !== undefined ? Number(payload.endTime) : fallbackTime;
  if (![startTime, endTime, startPrice, endPrice].every(Number.isFinite)) return null;
  return [
    { time: startTime, price: startPrice },
    { time: endTime, price: endPrice },
  ];
}

export async function executeGenesisCommand(
  command: string,
  payload: Record<string, unknown> = {}
): Promise<{ ok: true; data: unknown } | { ok: false; error: string }> {
  const s = useAppStore.getState();
  const pane = getActivePane();

  switch (command) {
    case "get_state":
      return { ok: true, data: buildStateSnapshot() };

    case "set_symbol": {
      const symbol = typeof payload.symbol === "string" ? payload.symbol.trim().toUpperCase() : "";
      if (!symbol) return { ok: false, error: "Invalid or missing payload.symbol" };
      const targetPaneId = typeof payload.paneId === "string" ? payload.paneId : undefined;
      s.setSymbol(symbol, targetPaneId);
      return { ok: true, data: buildStateSnapshot() };
    }

    case "set_timeframe": {
      const interval = normalizeInterval(payload.timeframe ?? payload.interval);
      if (!interval) return { ok: false, error: "Unsupported timeframe. Valid values: 1m, 2m, 3m, 5m, 10m, 15m, 30m, 1h, 2h, 4h, 6h, 12h, 1d, 1wk, 1mo" };
      const targetPaneId = typeof payload.paneId === "string" ? payload.paneId : undefined;
      s.setInterval(interval, targetPaneId);
      return { ok: true, data: buildStateSnapshot() };
    }

    case "set_chart_style": {
      const style = normalizeChartStyle(payload.style ?? payload.chartStyle);
      if (!style) return { ok: false, error: "Unsupported chart style" };
      s.setChartStyle(style);
      return { ok: true, data: buildStateSnapshot() };
    }

    case "set_layout": {
      const mode = normalizeLayout(payload.layout ?? payload.splitMode ?? payload.mode);
      if (!mode) return { ok: false, error: "Unsupported layout. Valid values: 1, 2h, 2v, 3, 4, 6, 8" };
      s.setSplitMode(mode);
      return { ok: true, data: buildStateSnapshot() };
    }

    case "add_indicator": {
      const rawKind = typeof payload.kind === "string" ? payload.kind.trim().toUpperCase() : "";
      if (!rawKind || !(rawKind in INDICATOR_TEMPLATES)) {
        return { ok: false, error: `Unsupported indicator kind: ${rawKind || "(empty)"}` };
      }
      const kind = rawKind as IndicatorKind;
      s.addIndicator(kind);
      if (payload.params && typeof payload.params === "object") {
        const updatedPane = getActivePane();
        const match = updatedPane?.indicators.find((i) => i.kind === kind);
        if (match) {
          const cleanParams: Record<string, number> = {};
          for (const [k, v] of Object.entries(payload.params as Record<string, unknown>)) {
            const num = Number(v);
            if (Number.isFinite(num) && num > 0) cleanParams[k] = num;
          }
          if (Object.keys(cleanParams).length > 0) {
            useAppStore.getState().updateIndicatorParams(match.id, cleanParams);
          }
        }
      }
      return { ok: true, data: buildStateSnapshot() };
    }

    case "remove_indicator": {
      if (!pane) return { ok: false, error: "No active chart pane" };
      const id = typeof payload.id === "string" ? payload.id.trim() : "";
      const kind = typeof payload.kind === "string" ? payload.kind.trim().toUpperCase() : "";
      if (!id && !kind) return { ok: false, error: "Provide payload.id or payload.kind to remove an indicator" };
      const targets = pane.indicators.filter((i) => (id && i.id === id) || (kind && i.kind.toUpperCase() === kind));
      if (targets.length === 0) return { ok: false, error: `Indicator not found on active pane: ${id || kind}` };
      targets.forEach((t) => useAppStore.getState().removeIndicator(t.id));
      return { ok: true, data: { removed: targets.map((t) => t.id), state: buildStateSnapshot() } };
    }

    case "add_drawing": {
      if (!pane) return { ok: false, error: "No active chart pane" };
      const rawTool = typeof payload.tool === "string"
        ? payload.tool.trim().toLowerCase().replace(/-/g, "_")
        : typeof payload.toolType === "string"
          ? payload.toolType.trim().toLowerCase().replace(/-/g, "_")
          : "";
      const toolType = DRAWING_TOOL_ALIASES[rawTool];
      if (!toolType) return { ok: false, error: `Unsupported drawing tool: ${rawTool || "(empty)"}` };
      const points = parseDrawingPoints(toolType, payload, pane);
      if (!points) return { ok: false, error: "Valid points (or real price/time fields) are required for add_drawing" };
      const style: DrawingStyle = {
        color: typeof payload.color === "string" ? payload.color : "#2962ff",
        lineWidth: typeof payload.lineWidth === "number" && Number.isFinite(payload.lineWidth) ? payload.lineWidth : 2,
        lineStyle: payload.lineStyle === "dashed" || payload.lineStyle === "dotted" ? payload.lineStyle : "solid",
        ...(typeof payload.text === "string" ? { text: payload.text } : {}),
        ...(typeof payload.fillColor === "string" ? { fillColor: payload.fillColor } : {}),
      };
      await s.addDrawing(pane.id, toolType, points, style);
      return { ok: true, data: buildStateSnapshot() };
    }

    case "clear_drawings": {
      if (!pane) return { ok: false, error: "No active chart pane" };
      await s.clearPaneDrawings(pane.id);
      return { ok: true, data: buildStateSnapshot() };
    }

    case "set_pine_script": {
      const code = typeof payload.code === "string" ? payload.code : "";
      if (!code.trim()) return { ok: false, error: "Missing payload.code" };
      const name = typeof payload.name === "string" && payload.name.trim() ? payload.name.trim() : "GENESIS Pine Script";
      const existingId = typeof payload.scriptId === "string" ? payload.scriptId.trim() : "";
      const existing = existingId
        ? s.scripts.find((sc) => sc.id === existingId)
        : s.scripts.find((sc) => sc.engine === "pine" && sc.name === name);
      const record = existing
        ? await s.saveScript(existing.id, { name, code })
        : await s.createScript(name, "pine", code);
      const shouldMount = payload.mount !== false;
      if (shouldMount) {
        await useAppStore.getState().mountScript(record.id, {
          code,
          name: record.name,
          persist: true,
        });
      }
      return {
        ok: true,
        data: { scriptId: record.id, name: record.name, mounted: shouldMount, state: buildStateSnapshot() },
      };
    }

    case "run_backtest": {
      if (!pane) return { ok: false, error: "No active chart pane" };
      const engine = payload.engine === "python" ? "python" : "pine";
      const cash = typeof payload.initialCash === "number" && payload.initialCash >= 100 ? payload.initialCash : 100000;
      const comm = typeof payload.commissionPct === "number" && payload.commissionPct >= 0 ? payload.commissionPct / 100 : 0.001;
      const slip = typeof payload.slippageBps === "number" && payload.slippageBps >= 0 ? payload.slippageBps : 2;
      const scriptId = typeof payload.scriptId === "string" ? payload.scriptId.trim() : undefined;
      const code = typeof payload.code === "string" ? payload.code : undefined;

      if (engine === "python") {
        const run = await api.runBacktest({
          symbol: pane.symbol,
          interval: pane.interval,
          session_mode: pane.sessionMode,
          script_id: scriptId,
          code,
          initial_cash: cash,
          commission: comm,
          slippage_bps: slip,
        });
        useAppStore.getState().setLastBacktestRun(run);
        const markers: ScriptTradeMarker[] = [];
        for (const tr of run.trades) {
          markers.push({
            time: tr.entry_time,
            position: tr.side === "long" ? "belowBar" : "aboveBar",
            shape: tr.side === "long" ? "arrowUp" : "arrowDown",
            color: tr.side === "long" ? "#26a69a" : "#ef5350",
            text: tr.side === "long" ? "BUY" : "SHORT",
          });
          markers.push({
            time: tr.exit_time,
            position: tr.side === "long" ? "aboveBar" : "belowBar",
            shape: tr.side === "long" ? "arrowDown" : "arrowUp",
            color: tr.pnl >= 0 ? "#26a69a" : "#f59e0b",
            text: "EXIT",
          });
        }
        markers.sort((a, b) => a.time - b.time);
        useAppStore.getState().setScriptOverlay({
          name: `Backtest Trades (${run.symbol})`,
          visible: true,
          plots: [],
          markers,
        });
        return { ok: true, data: { id: run.id, metrics: run.metrics, tradesCount: run.trades.length } };
      }

      if (pane.bars.length === 0) {
        return { ok: false, error: "Active chart pane has no loaded bars to backtest" };
      }
      const targetScript = scriptId
        ? s.scripts.find((sc) => sc.id === scriptId)
        : s.scripts.find((sc) => sc.engine === "pine");
      const pineCode = code?.trim() ? code : targetScript?.code;
      if (!pineCode) {
        return { ok: false, error: "Provide payload.code or save a Pine script first" };
      }
      const pineRes = await runPineScript(pineCode, pane.bars, pane.symbol, pane.interval, {
        fetchBars: async (sym, iv) => (await api.getBars(sym, iv, pane.sessionMode, false, { limit: 1500 })).bars,
      });
      let { metrics, trades, equityCurve, markers } = pineRes;
      if (!metrics) {
        const sim = simulateIndicatorSignalBacktest({
          bars: pane.bars,
          shapes: pineRes.shapes,
          labels: pineRes.labels,
          code: pineCode,
          initialCash: cash,
          commissionRate: comm,
          slippageBps: slip,
        });
        if (!sim) {
          return { ok: false, error: "Pine script emitted no BUY/SELL trade signals for backtesting" };
        }
        ({ metrics, trades, equityCurve, markers } = sim);
      }
      const runRecord = {
        id: `pine-${Date.now()}`,
        script_id: scriptId ?? targetScript?.id ?? null,
        symbol: pane.symbol,
        interval: pane.interval,
        metrics,
        trades,
        equity_curve: equityCurve,
        created_at: Math.floor(Date.now() / 1000),
      };
      useAppStore.getState().setLastBacktestRun(runRecord);
      useAppStore.getState().setScriptOverlay({
        name: pineRes.title,
        visible: true,
        plots: pineRes.plots,
        markers,
      });
      return { ok: true, data: { id: runRecord.id, metrics: runRecord.metrics, tradesCount: runRecord.trades.length } };
    }

    case "create_alert": {
      if (!pane) return { ok: false, error: "No active chart pane" };
      const symbol = typeof payload.symbol === "string" && payload.symbol.trim()
        ? payload.symbol.trim().toUpperCase()
        : pane.symbol;
      const interval = normalizeInterval(payload.interval ?? payload.timeframe) ?? pane.interval;
      const rawKind = typeof payload.kind === "string" ? payload.kind.trim() : "price_cross_up";
      if (!VALID_ALERT_KINDS.has(rawKind as AlertConditionKind)) {
        return { ok: false, error: `Unsupported alert condition kind: ${rawKind}` };
      }
      const value = Number(payload.value ?? payload.price);
      if (!Number.isFinite(value)) {
        return { ok: false, error: "Valid numeric payload.value (or payload.price) is required for create_alert" };
      }
      const created = await s.createAlert({
        symbol,
        interval,
        condition: {
          kind: rawKind as AlertConditionKind,
          value,
          drawing_id: typeof payload.drawingId === "string" ? payload.drawingId : null,
          period: typeof payload.period === "number" ? payload.period : 14,
          fast: typeof payload.fast === "number" ? payload.fast : 12,
          slow: typeof payload.slow === "number" ? payload.slow : 26,
          signal: typeof payload.signal === "number" ? payload.signal : 9,
          once: payload.once !== false,
          cooldown_sec: typeof payload.cooldownSec === "number" ? payload.cooldownSec : 60,
          note: typeof payload.note === "string" ? payload.note : "",
        },
        channels: {
          popup: payload.popup !== false,
          sound: payload.sound !== false,
          feishu: payload.feishu === true,
        },
      });
      return { ok: true, data: created };
    }

    case "toggle_replay": {
      const action = typeof payload.action === "string" ? payload.action.toLowerCase() : "toggle";
      if (action === "start") {
        s.startReplaySelection();
      } else if (action === "exit" || action === "stop") {
        s.exitReplay();
      } else if (action === "play" || action === "pause") {
        if (!s.replay.active) {
          return { ok: false, error: "Replay is not active yet — select a cut point first" };
        }
        if ((action === "play" && !s.replay.playing) || (action === "pause" && s.replay.playing)) {
          s.toggleReplayPlay();
        }
      } else if (action === "step") {
        if (!s.replay.active) {
          return { ok: false, error: "Replay is not active yet — select a cut point first" };
        }
        s.stepReplay();
      } else {
        if (s.replay.active || s.replay.selectingCutPoint) s.exitReplay();
        else s.startReplaySelection();
      }
      return { ok: true, data: buildStateSnapshot() };
    }

    default:
      return { ok: false, error: `Unsupported command: ${command}` };
  }
}

export function installGenesisBridge(): () => void {
  let verifiedParentOrigin: string | null = resolveReferrerOrigin();
  let lastEmittedKey = "";

  const sendReply = (target: MessageEventSource | null, origin: string, reply: GenesisBridgeReply) => {
    if (!target || typeof (target as Window).postMessage !== "function") return;
    if (!ALLOWED_GENESIS_ORIGINS.has(origin)) return;
    (target as Window).postMessage(reply, origin);
  };

  const emitStateChanged = () => {
    if (window.parent === window) return;
    const origin = verifiedParentOrigin ?? resolveReferrerOrigin();
    if (!origin || !ALLOWED_GENESIS_ORIGINS.has(origin)) return;
    const snap = buildStateSnapshot();
    const key = `${snap.paneId}|${snap.symbol}|${snap.interval}|${snap.chartStyle}|${snap.splitMode}`;
    if (key === lastEmittedKey) return;
    lastEmittedKey = key;
    window.parent.postMessage(
      {
        source: "OPENTRADEVIEW",
        event: "OPENTRADEVIEW_STATE_CHANGED",
        type: "OPENTRADEVIEW_STATE_CHANGED",
        data: snap,
      },
      origin
    );
  };

  const onMessage = (event: MessageEvent) => {
    if (!ALLOWED_GENESIS_ORIGINS.has(event.origin)) return;
    const msg = event.data as Partial<GenesisCommandMessage> | null;
    if (!msg || typeof msg !== "object" || msg.source !== "GENESIS_OS") return;
    if (typeof msg.requestId !== "string" || !msg.requestId.trim()) return;
    if (typeof msg.command !== "string" || !msg.command.trim()) return;

    verifiedParentOrigin = event.origin;
    const payload = msg.payload && typeof msg.payload === "object" ? msg.payload : {};

    void executeGenesisCommand(msg.command.trim(), payload)
      .then((res) => {
        sendReply(event.source, event.origin, {
          source: "OPENTRADEVIEW",
          requestId: msg.requestId!,
          ok: res.ok,
          ...(res.ok ? { data: res.data } : { error: res.error }),
        });
      })
      .catch((err) => {
        sendReply(event.source, event.origin, {
          source: "OPENTRADEVIEW",
          requestId: msg.requestId!,
          ok: false,
          error: err instanceof Error ? err.message : "Bridge command failed",
        });
      });
  };

  window.addEventListener("message", onMessage);

  // Sync manual symbol / timeframe / style / layout changes back to allowlisted parent
  const initSnap = buildStateSnapshot();
  lastEmittedKey = `${initSnap.paneId}|${initSnap.symbol}|${initSnap.interval}|${initSnap.chartStyle}|${initSnap.splitMode}`;
  const unsubStore = useAppStore.subscribe(() => {
    emitStateChanged();
  });

  return () => {
    window.removeEventListener("message", onMessage);
    unsubStore();
  };
}
