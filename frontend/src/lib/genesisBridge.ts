import { api } from "../services/api";
import { useAppStore } from "../store/useAppStore";
import type {
  AgentAnnotation,
  AgentAnnotationKind,
  AlertConditionKind,
  BacktestMetrics,
  ChartPaneState,
  ChartStyle,
  DrawingPoint,
  DrawingStyle,
  IndicatorKind,
  Interval,
  LayoutRecord,
  PersistableDrawingTool,
  QuantBacktestResponse,
  QuantConsoleTab,
  QuantExecutionMode,
  QuantInstrumentMode,
  QuantLeverageMode,
  QuantStrategyType,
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
  agentAnnotationsCount: number;
  mountedScriptsCount: number;
  alertsCount: number;
  barsCount: number;
  lastBarTime: number | null;
  lastClose: number | null;
  quantView: {
    open: boolean;
    tab: QuantConsoleTab;
  };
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

const VALID_ANNOTATION_KINDS = new Set<AgentAnnotationKind>([
  "fvg", "order_block", "liquidity_sweep", "swing_high", "swing_low", "poc", "vah", "val", "rr_box",
  "scan", "trademuv_alert", "regime", "proposal", "approved", "rejected", "error", "evolved",
]);

const VALID_QUANT_STRATEGIES = new Set<QuantStrategyType>([
  "trend_breakout",
  "spot_grid",
  "momentum_rotation",
]);

const BLOCKED_LIVE_BOT_COMMANDS = new Set<string>([
  "start_quant_bot",
  "start_live_bot",
  "unlock_live",
  "create_live_bot",
  "enable_live_trading",
  "place_live_order",
]);

const SECRET_KEY_RE =
  /(secret|token|password|passwd|passphrase|api_?key|apikey|cookie|authorization|bearer|private_?key|webhook_url|webhook_secret|credential|session_id|x-api-key)/i;

const SECRET_STRING_RE =
  /(Bearer\s+[A-Za-z0-9._\-+/=]{8,}|sk-[A-Za-z0-9_-]{12,}|ghp_[A-Za-z0-9]{16,}|xox[baprs]-[A-Za-z0-9-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/gi;

export const MAX_SNAPSHOT_BYTES = 512 * 1024;
const MAX_SNAPSHOT_ITEMS = 200;

export function stripSecretsDeep<T>(value: T, depth = 0): T {
  if (depth > 8 || value === null || value === undefined) return value;
  if (typeof value === "string") {
    return value.replace(SECRET_STRING_RE, "[REDACTED]") as unknown as T;
  }
  if (typeof value !== "object") return value;
  if (Array.isArray(value)) {
    return value.map((item) => stripSecretsDeep(item, depth + 1)) as unknown as T;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (SECRET_KEY_RE.test(k)) continue;
    out[k] = stripSecretsDeep(v, depth + 1);
  }
  return out as T;
}

function toFiniteNumber(raw: unknown): number | undefined {
  if (raw === undefined || raw === null || raw === "") return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
}

function toUnixSec(raw: unknown): number | null {
  const n = toFiniteNumber(raw);
  if (n === undefined || n <= 0) return null;
  return n > 1e12 ? Math.floor(n / 1000) : Math.floor(n);
}

function parseAgentAnnotation(
  raw: unknown,
  fallbackSymbol?: string
): { ok: true; annotation: AgentAnnotation } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object") {
    return { ok: false, error: "Annotation must be an object" };
  }
  const obj = raw as Record<string, unknown>;
  const rawKind = typeof obj.kind === "string" ? obj.kind.trim().toLowerCase().replace(/-/g, "_") : "";
  if (!VALID_ANNOTATION_KINDS.has(rawKind as AgentAnnotationKind)) {
    return { ok: false, error: `Unsupported annotation kind: ${rawKind || "(empty)"}` };
  }
  const kind = rawKind as AgentAnnotationKind;
  const time = toUnixSec(obj.time);
  if (time === null) {
    return { ok: false, error: `Annotation (${kind}) requires a valid positive numeric time` };
  }
  const endTime = obj.endTime !== undefined ? toUnixSec(obj.endTime) ?? undefined : undefined;
  const price = toFiniteNumber(obj.price);
  const high = toFiniteNumber(obj.high);
  const low = toFiniteNumber(obj.low);
  const entry = toFiniteNumber(obj.entry);
  const stopLoss = toFiniteNumber(obj.stopLoss ?? obj.stop_loss ?? obj.sl);
  const takeProfit = toFiniteNumber(obj.takeProfit ?? obj.take_profit ?? obj.tp);

  if (kind === "rr_box" && entry === undefined && price === undefined) {
    return { ok: false, error: "rr_box annotation requires numeric entry (or price)" };
  }
  if ((kind === "fvg" || kind === "order_block") && high === undefined && low === undefined && price === undefined) {
    return { ok: false, error: `${kind} annotation requires high/low (or price)` };
  }

  const rawSide = typeof obj.side === "string" ? obj.side.trim().toLowerCase() : undefined;
  const side =
    rawSide === "long" || rawSide === "short" || rawSide === "bull" || rawSide === "bear" || rawSide === "neutral"
      ? rawSide
      : undefined;

  const symbolRaw = typeof obj.symbol === "string" && obj.symbol.trim()
    ? obj.symbol.trim().toUpperCase()
    : fallbackSymbol?.trim().toUpperCase();

  const id = typeof obj.id === "string" && obj.id.trim()
    ? obj.id.trim().slice(0, 80)
    : `ann-${kind}-${time}-${Math.random().toString(36).slice(2, 7)}`;

  const safeColor =
    typeof obj.color === "string" && /^(#[0-9a-fA-F]{3,8}|rgba?\([0-9.,\s]+\))$/.test(obj.color.trim())
      ? obj.color.trim()
      : undefined;

  return {
    ok: true,
    annotation: {
      id,
      ...(symbolRaw ? { symbol: symbolRaw } : {}),
      kind,
      time,
      ...(endTime !== undefined ? { endTime } : {}),
      ...(price !== undefined ? { price } : {}),
      ...(high !== undefined ? { high } : {}),
      ...(low !== undefined ? { low } : {}),
      ...(entry !== undefined ? { entry } : {}),
      ...(stopLoss !== undefined ? { stopLoss } : {}),
      ...(takeProfit !== undefined ? { takeProfit } : {}),
      ...(side ? { side } : {}),
      ...(typeof obj.label === "string" ? { label: stripSecretsDeep(obj.label.slice(0, 80)) } : {}),
      ...(typeof obj.note === "string" ? { note: stripSecretsDeep(obj.note.slice(0, 300)) } : {}),
      ...(safeColor ? { color: safeColor } : {}),
    },
  };
}

function formatMetricsSummary(metrics: BacktestMetrics, totalTrades: number) {
  return {
    winRate: metrics.win_rate_pct,
    profitFactor: metrics.profit_factor,
    sharpe: metrics.sharpe_ratio,
    maxDrawdown: metrics.max_drawdown_pct,
    totalTrades: metrics.total_trades ?? totalTrades,
    netReturn: metrics.total_return_pct,
    finalEquity: metrics.final_equity,
  };
}

function formatQuantBacktestReport(run: QuantBacktestResponse) {
  const winners = run.trades.filter((t) => t.pnl_usdt > 0).length;
  const losers = run.trades.filter((t) => t.pnl_usdt < 0).length;
  return {
    engine: "quant" as const,
    strategyType: run.strategy_type,
    symbols: run.symbols,
    interval: run.interval,
    budgetUsdt: run.budget_usdt,
    period: {
      startTime: run.start_time ?? null,
      endTime: run.end_time ?? null,
      barCount: run.bar_count ?? null,
    },
    ...formatMetricsSummary(run.metrics, run.trades.length),
    tradesSummary: {
      total: run.trades.length,
      winners,
      losers,
      totalFeesUsdt: run.total_fee_usdt ?? 0,
      totalFundingUsdt: run.total_funding_usdt ?? 0,
      regimeSkips: run.regime_skips ?? 0,
      recent: run.trades.slice(-10).map((t) => ({
        symbol: t.symbol,
        side: t.side,
        entryTime: t.entry_time,
        exitTime: t.exit_time,
        entryPrice: t.entry_price,
        exitPrice: t.exit_price,
        pnlUsdt: t.pnl_usdt,
        returnPct: t.return_pct,
        reason: t.reason,
      })),
    },
    warnings: run.warnings ?? [],
    rawMetrics: run.metrics,
  };
}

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
    agentAnnotationsCount: s.agentAnnotations.length,
    mountedScriptsCount: s.mountedScripts.length,
    alertsCount: s.alerts.length,
    barsCount: pane?.bars.length ?? 0,
    lastBarTime: lastBar?.ts ?? null,
    lastClose: lastBar?.close ?? null,
    quantView: {
      open: s.quantFullscreen,
      tab: s.quantActiveTab,
    },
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

    case "set_annotations": {
      const items = Array.isArray(payload.annotations) ? payload.annotations : null;
      if (!items) return { ok: false, error: "payload.annotations array is required" };
      if (items.length > MAX_SNAPSHOT_ITEMS) {
        return { ok: false, error: `Too many annotations (${items.length}); max is ${MAX_SNAPSHOT_ITEMS}` };
      }
      const filterSym =
        typeof payload.symbol === "string" && payload.symbol.trim()
          ? payload.symbol.trim().toUpperCase()
          : undefined;
      const parsed: AgentAnnotation[] = [];
      for (const raw of items) {
        const res = parseAgentAnnotation(raw, filterSym ?? pane?.symbol);
        if (!res.ok) return { ok: false, error: res.error };
        parsed.push(res.annotation);
      }
      const cur = useAppStore.getState().agentAnnotations;
      const next = filterSym
        ? [...cur.filter((a) => !a.symbol || a.symbol.trim().toUpperCase() !== filterSym), ...parsed]
        : parsed;
      useAppStore.getState().setAgentAnnotations(next);
      return {
        ok: true,
        data: { count: parsed.length, total: useAppStore.getState().agentAnnotations.length, state: buildStateSnapshot() },
      };
    }

    case "add_annotation": {
      const rawAnn = payload.annotation && typeof payload.annotation === "object" ? payload.annotation : payload;
      const res = parseAgentAnnotation(rawAnn, pane?.symbol);
      if (!res.ok) return { ok: false, error: res.error };
      useAppStore.getState().addAgentAnnotation(res.annotation);
      return {
        ok: true,
        data: { annotation: res.annotation, total: useAppStore.getState().agentAnnotations.length, state: buildStateSnapshot() },
      };
    }

    case "clear_annotations": {
      const sym = typeof payload.symbol === "string" && payload.symbol.trim() ? payload.symbol.trim().toUpperCase() : undefined;
      useAppStore.getState().clearAgentAnnotations(sym);
      return {
        ok: true,
        data: { clearedSymbol: sym ?? null, remaining: useAppStore.getState().agentAnnotations.length, state: buildStateSnapshot() },
      };
    }

    case "open_war_room": {
      const rawSyms = Array.isArray(payload.symbols) ? payload.symbols : [];
      const symbols = Array.from(
        new Set(
          rawSyms
            .map((x) => (typeof x === "string" ? x.trim().toUpperCase() : ""))
            .filter(Boolean)
        )
      ).slice(0, 4);
      if (symbols.length === 0) {
        return { ok: false, error: "open_war_room requires at least 1 symbol in payload.symbols" };
      }
      const timeframe = payload.timeframe !== undefined || payload.interval !== undefined
        ? normalizeInterval(payload.timeframe ?? payload.interval)
        : (pane?.interval ?? "15m");
      if (!timeframe) {
        return { ok: false, error: "Unsupported timeframe for open_war_room" };
      }
      const chartStyle = payload.chartStyle ?? payload.style
        ? normalizeChartStyle(payload.chartStyle ?? payload.style)
        : null;
      if ((payload.chartStyle ?? payload.style) !== undefined && !chartStyle) {
        return { ok: false, error: "Unsupported chartStyle for open_war_room" };
      }
      const requestedIndicators: IndicatorKind[] = [];
      if (Array.isArray(payload.indicators)) {
        for (const rawInd of payload.indicators) {
          const k = typeof rawInd === "string" ? rawInd.trim().toUpperCase() : "";
          if (!k || !(k in INDICATOR_TEMPLATES)) {
            return { ok: false, error: `Unsupported indicator in open_war_room: ${k || "(empty)"}` };
          }
          requestedIndicators.push(k as IndicatorKind);
        }
      }

      const targetMode: SplitMode =
        symbols.length === 1 ? "1" : symbols.length === 2 ? "2h" : symbols.length === 3 ? "3" : "4";
      useAppStore.setState({ quantFullscreen: false, heatmapFullscreen: false, mobileSheet: "none" });
      useAppStore.getState().setSplitMode(targetMode);
      useAppStore.getState().setSyncOption("symbol", false);
      if (payload.syncInterval !== false) useAppStore.getState().setSyncOption("interval", true);
      if (payload.syncCrosshair !== false) useAppStore.getState().setSyncOption("crosshair", true);

      const panesAfter = useAppStore.getState().panes.slice(0, symbols.length);
      for (let idx = 0; idx < panesAfter.length; idx += 1) {
        const p = panesAfter[idx];
        useAppStore.getState().setActivePane(p.id);
        useAppStore.getState().setSymbol(symbols[idx], p.id);
        useAppStore.getState().setInterval(timeframe, p.id);
        if (chartStyle) useAppStore.getState().setChartStyle(chartStyle);
        for (const indKind of requestedIndicators) {
          const curPane = useAppStore.getState().panes.find((x) => x.id === p.id);
          if (!curPane?.indicators.some((i) => i.kind === indKind)) {
            useAppStore.getState().addIndicator(indKind);
          }
        }
      }
      if (panesAfter[0]) useAppStore.getState().setActivePane(panesAfter[0].id);
      const finalPanes = useAppStore.getState().panes;
      return {
        ok: true,
        data: {
          splitMode: useAppStore.getState().splitMode,
          timeframe,
          panes: finalPanes.map((p) => ({
            id: p.id,
            symbol: p.symbol,
            interval: p.interval,
            chartStyle: p.chartStyle,
            indicators: p.indicators.map((i) => i.kind),
          })),
          state: buildStateSnapshot(),
        },
      };
    }

    case "export_workspace_snapshot": {
      const st = useAppStore.getState();
      const layoutSymbols = Array.from(
        new Set([
          ...st.panes.map((p) => p.symbol),
          ...(Array.isArray(payload.symbols)
            ? payload.symbols.map((x) => (typeof x === "string" ? x.trim().toUpperCase() : "")).filter(Boolean)
            : []),
        ])
      ).slice(0, 20);

      const drawingsMap = new Map<string, unknown>();
      for (const p of st.panes) {
        for (const d of p.drawings) drawingsMap.set(d.id, d);
      }
      for (const sym of layoutSymbols) {
        try {
          const rows = await api.getDrawings(sym, st.layoutId);
          for (const d of rows) drawingsMap.set(d.id, d);
        } catch {
          // Best-effort offline/test fallback to in-memory drawings
        }
      }

      const rawSnapshot = {
        version: 1,
        exportedAt: Math.floor(Date.now() / 1000),
        layoutId: st.layoutId,
        layoutName: st.layoutName,
        splitMode: st.splitMode,
        syncOptions: { ...st.syncOptions },
        drawings: Array.from(drawingsMap.values()).slice(0, MAX_SNAPSHOT_ITEMS),
        agentAnnotations: st.agentAnnotations.slice(0, MAX_SNAPSHOT_ITEMS),
        scripts: st.scripts.slice(0, 100).map((sc) => ({
          id: sc.id,
          name: sc.name,
          engine: sc.engine,
          code: sc.code,
          params: sc.params ?? {},
          inputs: sc.inputs ?? {},
          mounted: Boolean(sc.mounted),
          mount_order: sc.mount_order ?? 0,
          updated_at: sc.updated_at,
        })),
        layouts: st.savedLayouts.slice(0, 50).map((ly) => ({
          id: ly.id,
          name: ly.name,
          config: ly.config,
          updated_at: ly.updated_at,
        })),
        watchlist: st.watchlist.slice(0, MAX_SNAPSHOT_ITEMS).map((w) => ({
          symbol: w.symbol,
          name: w.name,
          category: w.category,
          group_id: w.group_id,
          flag_color: w.flag_color ?? null,
        })),
        watchlistGroups: st.watchlistGroups.slice(0, 50).map((g) => ({ id: g.id, name: g.name })),
        indicatorTemplates: st.indicatorTemplates.slice(0, 50),
        lastBacktestRun: st.lastBacktestRun
          ? {
              id: st.lastBacktestRun.id,
              script_id: st.lastBacktestRun.script_id,
              symbol: st.lastBacktestRun.symbol,
              interval: st.lastBacktestRun.interval,
              metrics: st.lastBacktestRun.metrics,
              tradesCount: st.lastBacktestRun.trades.length,
              created_at: st.lastBacktestRun.created_at,
            }
          : null,
        lastQuantBacktest: st.lastQuantBacktest ? formatQuantBacktestReport(st.lastQuantBacktest) : null,
      };

      const sanitized = stripSecretsDeep(rawSnapshot);
      const serialized = JSON.stringify(sanitized);
      if (serialized.length > MAX_SNAPSHOT_BYTES) {
        return {
          ok: false,
          error: `Workspace snapshot exceeds maximum size (${serialized.length} > ${MAX_SNAPSHOT_BYTES} bytes)`,
        };
      }
      return { ok: true, data: { snapshot: sanitized, byteLength: serialized.length } };
    }

    case "import_workspace_snapshot": {
      const candidate =
        payload.snapshot && typeof payload.snapshot === "object"
          ? (payload.snapshot as Record<string, unknown>)
          : payload;
      const rawJson = JSON.stringify(candidate);
      if (rawJson.length > MAX_SNAPSHOT_BYTES) {
        return { ok: false, error: `Snapshot too large (${rawJson.length} > ${MAX_SNAPSHOT_BYTES} bytes)` };
      }
      if (candidate.version !== 1) {
        return { ok: false, error: "Invalid or missing snapshot.version (expected 1)" };
      }
      const clean = stripSecretsDeep(candidate) as Record<string, unknown>;
      const restored = { layouts: 0, watchlists: 0, scripts: 0, drawings: 0, annotations: 0 };
      const skipped = { layouts: 0, watchlists: 0, scripts: 0, drawings: 0, annotations: 0 };
      const errors: string[] = [];

      if (Array.isArray(clean.layouts)) {
        for (const rawLy of clean.layouts.slice(0, 50)) {
          const ly = rawLy as Partial<LayoutRecord>;
          if (!ly || typeof ly.id !== "string" || typeof ly.name !== "string" || !ly.config || !Array.isArray(ly.config.panes)) {
            skipped.layouts += 1;
            continue;
          }
          try {
            await api.saveLayout(ly.id, ly.name, ly.config);
            restored.layouts += 1;
          } catch (err) {
            errors.push(`layout:${ly.id}: ${err instanceof Error ? err.message : "save failed"}`);
          }
        }
        try { await useAppStore.getState().loadLayoutsList(); } catch { /* ignore */ }
      }

      if (Array.isArray(clean.watchlist)) {
        const existingSyms = new Set(useAppStore.getState().watchlist.map((w) => w.symbol.toUpperCase()));
        for (const rawW of clean.watchlist.slice(0, MAX_SNAPSHOT_ITEMS)) {
          const w = rawW as { symbol?: unknown; name?: unknown; category?: unknown; group_id?: unknown };
          const sym = typeof w?.symbol === "string" ? w.symbol.trim().toUpperCase() : "";
          if (!sym || existingSyms.has(sym)) {
            skipped.watchlists += 1;
            continue;
          }
          try {
            await api.addWatchlist(
              sym,
              typeof w.name === "string" ? w.name : "",
              typeof w.category === "string" ? w.category : "Watchlist",
              typeof w.group_id === "string" ? w.group_id : "default"
            );
            existingSyms.add(sym);
            restored.watchlists += 1;
          } catch (err) {
            errors.push(`watchlist:${sym}: ${err instanceof Error ? err.message : "add failed"}`);
          }
        }
        try { await useAppStore.getState().loadWatchlist(); } catch { /* ignore */ }
      }

      if (Array.isArray(clean.scripts)) {
        for (const rawSc of clean.scripts.slice(0, 100)) {
          const sc = rawSc as { id?: unknown; name?: unknown; engine?: unknown; code?: unknown; params?: unknown; inputs?: unknown; mounted?: unknown; mount_order?: unknown };
          if (typeof sc?.name !== "string" || typeof sc?.code !== "string" || !sc.code.trim()) {
            skipped.scripts += 1;
            continue;
          }
          const engine = sc.engine === "python" ? "python" : "pine";
          const match = useAppStore.getState().scripts.find(
            (cur) => (typeof sc.id === "string" && cur.id === sc.id) || (cur.engine === engine && cur.name === sc.name)
          );
          try {
            if (match) {
              await useAppStore.getState().saveScript(match.id, {
                name: sc.name,
                code: sc.code,
                inputs: sc.inputs && typeof sc.inputs === "object" ? (sc.inputs as Record<string, unknown>) : undefined,
                mounted: typeof sc.mounted === "boolean" ? sc.mounted : undefined,
                mount_order: typeof sc.mount_order === "number" ? sc.mount_order : undefined,
              });
            } else {
              await useAppStore.getState().createScript(sc.name, engine, sc.code, {
                inputs: sc.inputs && typeof sc.inputs === "object" ? (sc.inputs as Record<string, unknown>) : undefined,
                mounted: typeof sc.mounted === "boolean" ? sc.mounted : undefined,
                mount_order: typeof sc.mount_order === "number" ? sc.mount_order : undefined,
              });
            }
            restored.scripts += 1;
          } catch (err) {
            errors.push(`script:${sc.name}: ${err instanceof Error ? err.message : "save failed"}`);
          }
        }
      }

      if (Array.isArray(clean.drawings)) {
        const targetLayout = typeof clean.layoutId === "string" && clean.layoutId.trim() ? clean.layoutId.trim() : useAppStore.getState().layoutId;
        for (const rawD of clean.drawings.slice(0, MAX_SNAPSHOT_ITEMS)) {
          const d = rawD as {
            id?: unknown;
            symbol?: unknown;
            layout_id?: unknown;
            tool_type?: unknown;
            points?: unknown;
            style?: unknown;
            locked?: unknown;
            visible?: unknown;
          };
          const sym = typeof d?.symbol === "string" ? d.symbol.trim().toUpperCase() : "";
          const tool = typeof d?.tool_type === "string" ? DRAWING_TOOL_ALIASES[d.tool_type.toLowerCase()] : undefined;
          if (!sym || !tool || !Array.isArray(d.points) || d.points.length === 0) {
            skipped.drawings += 1;
            continue;
          }
          const validPts: DrawingPoint[] = [];
          for (const rp of d.points) {
            const pObj = rp as Record<string, unknown>;
            const t = toFiniteNumber(pObj?.time);
            const p = toFiniteNumber(pObj?.price);
            if (t !== undefined && p !== undefined) validPts.push({ time: t, price: p });
          }
          if (validPts.length === 0) {
            skipped.drawings += 1;
            continue;
          }
          try {
            await api.createDrawing({
              ...(typeof d.id === "string" && d.id.trim() ? { id: d.id.trim() } : {}),
              symbol: sym,
              layout_id: typeof d.layout_id === "string" && d.layout_id.trim() ? d.layout_id.trim() : targetLayout,
              tool_type: tool,
              points: validPts,
              style: d.style && typeof d.style === "object" ? (d.style as DrawingStyle) : { color: "#2962ff", lineWidth: 2, lineStyle: "solid" },
              locked: Boolean(d.locked),
              visible: d.visible !== false,
            });
            restored.drawings += 1;
          } catch (err) {
            errors.push(`drawing:${sym}: ${err instanceof Error ? err.message : "create failed"}`);
          }
        }
      }

      if (Array.isArray(clean.agentAnnotations)) {
        const parsed: AgentAnnotation[] = [];
        for (const rawAnn of clean.agentAnnotations.slice(0, MAX_SNAPSHOT_ITEMS)) {
          const res = parseAgentAnnotation(rawAnn, pane?.symbol);
          if (res.ok) parsed.push(res.annotation);
          else skipped.annotations += 1;
        }
        useAppStore.getState().setAgentAnnotations(parsed);
        restored.annotations = parsed.length;
      }

      return { ok: true, data: { restored, skipped, errors, state: buildStateSnapshot() } };
    }

    case "open_quant_tab": {
      const rawTab = typeof payload.tab === "string" ? payload.tab.trim().toLowerCase() : "";
      if (rawTab === "chart") {
        useAppStore.getState().setQuantFullscreen(false);
        return { ok: true, data: { view: "chart", state: buildStateSnapshot() } };
      }
      if (rawTab === "alerts") {
        useAppStore.getState().setQuantFullscreen(false);
        useAppStore.getState().setBottomDrawer(true, "alerts");
        return { ok: true, data: { view: "alerts", state: buildStateSnapshot() } };
      }
      const mapped: QuantConsoleTab | null =
        rawTab === "bots"
          ? "bots"
          : rawTab === "workshop"
            ? "workshop"
            : rawTab === "fills" || rawTab === "orders"
              ? "orders"
              : rawTab === "settings"
                ? "settings"
                : null;
      if (!mapped) {
        return { ok: false, error: "Unsupported tab. Valid values: chart, bots, workshop, fills, alerts" };
      }
      useAppStore.getState().setQuantActiveTab(mapped);
      useAppStore.getState().setQuantFullscreen(true);
      return { ok: true, data: { view: rawTab, tab: mapped, state: buildStateSnapshot() } };
    }

    case "get_quant_bots": {
      const dash = await api.getQuantDashboard();
      const safeBots = dash.bots.map((b) => {
        const lastEq = b.equity_curve.length > 0 ? b.equity_curve[b.equity_curve.length - 1] : null;
        return {
          id: b.id,
          name: b.name,
          mode: b.env === "live" ? "live" : "demo",
          env: b.env,
          strategyType: b.strategy_type,
          instrumentMode: b.instrument_mode,
          symbols: b.symbols,
          interval: b.interval,
          budgetUsdt: b.budget_usdt,
          leverageMode: b.leverage_mode,
          maxLeverage: b.max_leverage,
          riskPerTradePct: b.risk_per_trade_pct,
          maxDailyLossPct: b.max_daily_loss_pct,
          maxDrawdownPct: b.max_drawdown_pct,
          status: b.status,
          haltReason: b.halt_reason,
          currentEquityUsdt: lastEq?.equity_usdt ?? b.budget_usdt,
          realizedPnlUsdt: lastEq?.realized_pnl_usdt ?? 0,
          unrealizedPnlUsdt: lastEq?.unrealized_pnl_usdt ?? 0,
          updatedAt: b.updated_at,
        };
      });
      const safeOrders = dash.recent_orders.slice(0, 30).map((o) => ({
        id: o.id,
        botId: o.bot_id,
        mode: o.env === "live" ? "live" : "demo",
        symbol: o.symbol,
        instType: o.inst_type,
        side: o.side,
        action: o.action,
        ordType: o.ord_type,
        leverage: o.leverage,
        sz: o.sz,
        notionalUsdt: o.notional_usdt,
        fillPrice: o.fill_price,
        feeUsdt: o.fee_usdt,
        realizedPnlUsdt: o.realized_pnl_usdt,
        status: o.status,
        reason: o.reason,
        errorMsg: o.error_msg,
        createdAt: o.created_at,
      }));
      return {
        ok: true,
        data: stripSecretsDeep({
          bots: safeBots,
          recentFills: safeOrders,
          globalConfig: {
            activeEnv: dash.global_config.active_env,
            liveUnlocked: dash.global_config.live_unlocked,
            dailyReportEnabled: dash.global_config.daily_report_enabled,
            maxSpreadBps: dash.global_config.max_spread_bps,
          },
          credentialsSummary: {
            simulated: {
              hasCredentials: dash.credentials.simulated?.has_credentials ?? false,
              verified: dash.credentials.simulated?.verified ?? false,
              lastBalanceUsdt: dash.credentials.simulated?.last_balance_usdt ?? null,
            },
            live: {
              hasCredentials: dash.credentials.live?.has_credentials ?? false,
              verified: dash.credentials.live?.verified ?? false,
              lastBalanceUsdt: dash.credentials.live?.last_balance_usdt ?? null,
            },
          },
        }),
      };
    }

    case "run_strategy_backtest": {
      const rawStrat = typeof (payload.strategyType ?? payload.strategy) === "string"
        ? String(payload.strategyType ?? payload.strategy).trim().toLowerCase()
        : "";
      const isQuantRun = payload.engine === "quant" || VALID_QUANT_STRATEGIES.has(rawStrat as QuantStrategyType);

      if (isQuantRun) {
        if (!VALID_QUANT_STRATEGIES.has(rawStrat as QuantStrategyType)) {
          return { ok: false, error: "Unsupported quant strategy. Valid values: trend_breakout, spot_grid, momentum_rotation" };
        }
        const symbols = Array.isArray(payload.symbols)
          ? payload.symbols.map((x) => (typeof x === "string" ? x.trim().toUpperCase() : "")).filter(Boolean)
          : pane?.symbol
            ? [pane.symbol]
            : [];
        if (symbols.length === 0) return { ok: false, error: "Provide payload.symbols for quant backtest" };
        const iv = normalizeInterval(payload.interval ?? payload.timeframe) ?? pane?.interval ?? "15m";
        const instMode: QuantInstrumentMode = payload.instrumentMode === "spot" ? "spot" : "swap";
        const levMode: QuantLeverageMode =
          payload.leverageMode === "fixed" || payload.leverageMode === "signal_strength"
            ? payload.leverageMode
            : "volatility_target";
        const execMode: QuantExecutionMode = payload.executionMode === "maker_limit" ? "maker_limit" : "taker_market";
        const budget = toFiniteNumber(payload.budgetUsdt ?? payload.initialCash) ?? 100;
        if (budget < 10) return { ok: false, error: "budgetUsdt must be >= 10" };

        const run = await api.runQuantBacktest({
          strategy_type: rawStrat as QuantStrategyType,
          instrument_mode: instMode,
          symbols,
          interval: iv,
          budget_usdt: budget,
          leverage_mode: levMode,
          max_leverage: Math.max(1, Math.min(20, toFiniteNumber(payload.maxLeverage) ?? 5)),
          risk_per_trade_pct: Math.max(0.1, toFiniteNumber(payload.riskPerTradePct) ?? 2),
          max_daily_loss_pct: Math.max(0.5, toFiniteNumber(payload.maxDailyLossPct) ?? 8),
          max_drawdown_pct: Math.max(1, toFiniteNumber(payload.maxDrawdownPct) ?? 15),
          execution_mode: execMode,
          ...(typeof payload.startTime === "number" ? { start_time: toUnixSec(payload.startTime) ?? undefined } : {}),
          ...(typeof payload.endTime === "number" ? { end_time: toUnixSec(payload.endTime) ?? undefined } : {}),
          ...(payload.params && typeof payload.params === "object" ? { params: payload.params as Record<string, unknown> } : {}),
        });
        useAppStore.getState().setLastQuantBacktest(run);
        return { ok: true, data: formatQuantBacktestReport(run) };
      }

      // Pine / Python backtest on active pane using real backtest engines
      const res = await executeGenesisCommand("run_backtest", payload);
      if (!res.ok) return res;
      const run = useAppStore.getState().lastBacktestRun;
      if (!run) return { ok: false, error: "Backtest completed without a stored result" };
      const winners = run.trades.filter((t) => t.pnl > 0).length;
      const losers = run.trades.filter((t) => t.pnl < 0).length;
      return {
        ok: true,
        data: {
          id: run.id,
          engine: payload.engine === "python" ? "python" : "pine",
          symbol: run.symbol,
          interval: run.interval,
          period: {
            startTime: pane?.bars[0]?.ts ?? null,
            endTime: pane?.bars[pane.bars.length - 1]?.ts ?? null,
            barCount: pane?.bars.length ?? 0,
          },
          ...formatMetricsSummary(run.metrics, run.trades.length),
          tradesSummary: {
            total: run.trades.length,
            winners,
            losers,
            recent: run.trades.slice(-10),
          },
          rawMetrics: run.metrics,
        },
      };
    }

    case "get_backtest_results": {
      const st = useAppStore.getState();
      const pref = typeof payload.engine === "string" ? payload.engine.trim().toLowerCase() : "";
      if (pref !== "pine" && pref !== "python" && st.lastQuantBacktest) {
        return { ok: true, data: formatQuantBacktestReport(st.lastQuantBacktest) };
      }
      if (st.lastBacktestRun) {
        const r = st.lastBacktestRun;
        return {
          ok: true,
          data: {
            id: r.id,
            engine: r.id.startsWith("pine-") ? "pine" : "python",
            symbol: r.symbol,
            interval: r.interval,
            period: { createdAt: r.created_at },
            ...formatMetricsSummary(r.metrics, r.trades.length),
            tradesSummary: {
              total: r.trades.length,
              winners: r.trades.filter((t) => t.pnl > 0).length,
              losers: r.trades.filter((t) => t.pnl < 0).length,
              recent: r.trades.slice(-10),
            },
            rawMetrics: r.metrics,
          },
        };
      }
      try {
        const runs = await api.listBacktestRuns(1);
        if (runs.length > 0) {
          const r = runs[0];
          useAppStore.getState().setLastBacktestRun(r);
          return {
            ok: true,
            data: {
              id: r.id,
              engine: "python",
              symbol: r.symbol,
              interval: r.interval,
              period: { createdAt: r.created_at },
              ...formatMetricsSummary(r.metrics, r.trades.length),
              tradesSummary: {
                total: r.trades.length,
                winners: r.trades.filter((t) => t.pnl > 0).length,
                losers: r.trades.filter((t) => t.pnl < 0).length,
                recent: r.trades.slice(-10),
              },
              rawMetrics: r.metrics,
            },
          };
        }
      } catch {
        // Fall through to honest empty response
      }
      return { ok: false, error: "No real backtest results available yet" };
    }

    default:
      if (BLOCKED_LIVE_BOT_COMMANDS.has(command)) {
        return {
          ok: false,
          error: `Refused: bridge cannot autonomously execute live real-money command (${command})`,
        };
      }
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
    const key = `${snap.paneId}|${snap.symbol}|${snap.interval}|${snap.chartStyle}|${snap.splitMode}|${snap.quantView.open ? 1 : 0}:${snap.quantView.tab}|${snap.agentAnnotationsCount}`;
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

  // Sync manual symbol / timeframe / style / layout / quant view changes back to allowlisted parent
  const initSnap = buildStateSnapshot();
  lastEmittedKey = `${initSnap.paneId}|${initSnap.symbol}|${initSnap.interval}|${initSnap.chartStyle}|${initSnap.splitMode}|${initSnap.quantView.open ? 1 : 0}:${initSnap.quantView.tab}|${initSnap.agentAnnotationsCount}`;
  const unsubStore = useAppStore.subscribe(() => {
    emitStateChanged();
  });

  return () => {
    window.removeEventListener("message", onMessage);
    unsubStore();
  };
}
