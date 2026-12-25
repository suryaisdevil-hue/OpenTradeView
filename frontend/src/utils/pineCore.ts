import type {
  BacktestEquityPoint, BacktestMetrics, BacktestTrade, Bar, PineBarColorPoint, PineBgColorPoint,
  PineBoxDrawing, PineFillPoint, PineFillSpec, PineInputMeta, PineLabelDrawing, PineLineDrawing,
  PinePlotStyle, PineShapePoint, PineTableCell, PineTableDrawing, ScriptPlotSeries, ScriptTradeMarker,
} from "../types/market";

export interface PineExecutionResult {
  title: string; shortTitle: string; overlay: boolean; inputMetas: PineInputMeta[];
  plots: ScriptPlotSeries[]; fills: PineFillSpec[]; bgcolors: PineBgColorPoint[];
  barcolors: PineBarColorPoint[]; shapes: PineShapePoint[]; lines: PineLineDrawing[];
  labels: PineLabelDrawing[]; boxes: PineBoxDrawing[]; tables: PineTableDrawing[];
  markers: ScriptTradeMarker[]; trades: BacktestTrade[]; equityCurve: BacktestEquityPoint[];
  metrics: BacktestMetrics | null; warnings: string[];
}
export interface RunPineOptions { inputs?: Record<string, unknown>; fetchBars?: (symbol: string, interval: string) => Promise<Bar[]>; }
export interface PineErrorDetail { message: string; line: number | null; snippet?: string; }

const DEFAULT_PLOT_COLORS = ["#f59e0b", "#38bdf8", "#a855f7", "#26a69a", "#ec4899", "#ef5350"];
const INTERVAL_TO_PINE: Record<string, string> = {
  "1m": "1", "2m": "2", "3m": "3", "5m": "5", "10m": "10", "15m": "15", "30m": "30",
  "1h": "60", "2h": "120", "4h": "240", "6h": "360", "12h": "720", "1d": "D", "1wk": "W", "1mo": "M",
};
const PLOT_STYLE_MAP: Record<string, PinePlotStyle> = {
  style_linebr: "linebr", style_stepline: "stepline", style_stepline_diamond: "stepline",
  style_histogram: "histogram", style_columns: "columns", style_circles: "circles",
  style_cross: "cross", style_area: "area", style_areabr: "area", hline: "hline",
};

const toSec = (msOrSec: number) => (msOrSec > 1e12 ? Math.floor(msOrSec / 1000) : Math.floor(msOrSec));
const unquote = (s: string) => s.trim().replace(/^["']|["']$/g, "");
export const preprocessPineCode = (code: string) => code.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
export const mapOpenViewIntervalToPine = (interval: string) => INTERVAL_TO_PINE[interval] ?? "D";

export function mapPineTimeframeToOpenView(tf: string): { interval: string; minutes: number } {
  const clean = String(tf || "").trim().toUpperCase();
  if (!clean || clean === "D" || clean === "1D") return { interval: "1d", minutes: 1440 };
  if (clean === "W" || clean === "1W" || clean === "1WK") return { interval: "1wk", minutes: 10080 };
  if (clean === "M" || clean === "1M" || clean === "1MO") return { interval: "1mo", minutes: 43200 };
  const m = /^(\d+)(H)?$/.exec(clean);
  if (!m) return { interval: "1d", minutes: 1440 };
  const mins = parseInt(m[1], 10) * (m[2] ? 60 : 1);
  const table: Array<[number, string]> = [[1, "1m"], [5, "5m"], [15, "15m"], [30, "30m"], [60, "1h"], [240, "4h"]];
  const hit = table.find(([limit]) => mins <= limit);
  return { interval: hit ? hit[1] : "1d", minutes: mins };
}

export function aggregateBarsByMinutes(bars: Bar[], targetMinutes: number): Bar[] {
  if (bars.length === 0 || targetMinutes <= 1) return bars;
  const bucketSec = Math.max(60, Math.round(targetMinutes * 60));
  const out: Bar[] = [];
  let curBucket = -1, cur: Bar | null = null;
  for (const b of bars) {
    const bucket = Math.floor(b.ts / bucketSec) * bucketSec;
    if (cur && bucket === curBucket) {
      cur.high = Math.max(cur.high, b.high); cur.low = Math.min(cur.low, b.low);
      cur.close = b.close; cur.volume += b.volume; cur.session = b.session; cur.trade_date = b.trade_date;
    } else {
      if (cur) out.push(cur);
      curBucket = bucket; cur = { ...b, ts: bucket };
    }
  }
  if (cur) out.push(cur);
  return out;
}

function barsToKlines(bars: Bar[], intervalMinutes = 60) {
  const stepMs = Math.max(1, intervalMinutes) * 60_000;
  return bars.map((b, idx) => {
    const openMs = b.ts * 1000;
    const nextMs = idx + 1 < bars.length ? bars[idx + 1].ts * 1000 : openMs + stepMs;
    return {
      openTime: openMs, closeTime: Math.max(openMs + 999, Math.min(nextMs - 1, openMs + stepMs - 1)),
      open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume,
      quoteAssetVolume: b.close * b.volume, numberOfTrades: 1,
      takerBuyBaseAssetVolume: b.volume * 0.5, takerBuyQuoteAssetVolume: b.close * b.volume * 0.5, ignore: 0,
    };
  });
}

function splitTopArgs(raw: string): string[] {
  const parts: string[] = [];
  let cur = "", depth = 0, quote = "";
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (quote) { cur += ch; if (ch === quote && raw[i - 1] !== "\\") quote = ""; continue; }
    if (ch === '"' || ch === "'") { quote = ch; cur += ch; continue; }
    if (ch === "(" || ch === "[") depth++;
    else if (ch === ")" || ch === "]") depth = Math.max(0, depth - 1);
    else if (ch === "," && depth === 0) { if (cur.trim()) parts.push(cur.trim()); cur = ""; continue; }
    cur += ch;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

export function extractPineInputs(code: string): PineInputMeta[] {
  const cleanCode = preprocessPineCode(code);
  if (!cleanCode.trim()) return [];
  const strVars: Record<string, string> = {};
  for (const m of cleanCode.matchAll(/^(?:(?:var|const|string)\s+)?(\w+)\s*=\s*(["'])([^"'\n]+)\2\s*$/gm)) strVars[m[1]] = m[3];
  const resolveStr = (v: string) => (/^["'].*["']$/.test(v.trim()) ? unquote(v) : (strVars[v.trim()] ?? unquote(v)));
  const out: PineInputMeta[] = [];
  const re = /(?:^|\s)(\w+)\s*=\s*input\.(int|float|bool|string|color|source|timeframe|session)\s*\(([^)\n]+)\)/gm;
  let match: RegExpExecArray | null, idx = 0;
  while ((match = re.exec(cleanCode)) !== null) {
    const [, varId, kind, rawArgs] = match;
    const args = splitTopArgs(rawArgs);
    const kv: Record<string, string> = {};
    const pos: string[] = [];
    for (const a of args) {
      const eq = /^(\w+)\s*=\s*(.+)$/.exec(a);
      if (eq) kv[eq[1]] = eq[2].trim(); else pos.push(a);
    }
    const rawDef = kv.defval ?? pos[0] ?? "";
    const defval = kind === "int" ? (parseInt(rawDef, 10) || 0) : kind === "float" ? (parseFloat(rawDef) || 0) : kind === "bool" ? rawDef === "true" : resolveStr(rawDef);
    const title = kv.title ? resolveStr(kv.title) : pos[1] ? resolveStr(pos[1]) : varId;
    const numOrUndef = (k: string) => (kv[k] !== undefined && Number.isFinite(Number(kv[k])) ? Number(kv[k]) : undefined);
    const opts = kv.options?.startsWith("[") && kv.options.endsWith("]")
      ? splitTopArgs(kv.options.slice(1, -1)).map((x) => (/^-?\d+(?:\.\d+)?$/.test(x.trim()) ? Number(x) : resolveStr(x))) : undefined;
    out.push({
      id: `in_${idx++}`, name: title, title, varId, type: kind, defval,
      group: kv.group ? resolveStr(kv.group) : undefined, inline: kv.inline ? resolveStr(kv.inline) : undefined,
      tooltip: kv.tooltip ? resolveStr(kv.tooltip) : undefined, minval: numOrUndef("minval"), maxval: numOrUndef("maxval"), step: numOrUndef("step"), options: opts,
    });
  }
  return out;
}

export function formatPineError(err: unknown, code: string): PineErrorDetail {
  const rawMessage = err instanceof Error ? err.message : String(err || "Pine script execution failed");
  const errObj = err as { line?: unknown; loc?: { line?: unknown } } | null;
  let line: number | null = typeof errObj?.line === "number" && Number.isFinite(errObj.line) ? errObj.line : typeof errObj?.loc?.line === "number" ? errObj.loc.line : null;
  if (line === null) {
    const m = /(?:line|行)\s*[:#]?\s*(\d+)/i.exec(rawMessage) || /\((\d+):\d+\)/.exec(rawMessage);
    if (m) line = parseInt(m[1], 10);
  }
  const lines = line !== null && line >= 1 ? preprocessPineCode(code).split("\n") : [];
  const snippet = line !== null && line >= 1 && line <= lines.length ? lines[line - 1].trim() : undefined;
  return { message: line !== null ? `Line ${line} error: ${rawMessage}${snippet ? `\nSource: ${snippet}` : ""}` : rawMessage, line, snippet };
}

function createPineProvider(baseBars: Bar[], baseSymbol: string, baseInterval: string, fetchBars?: (s: string, iv: string) => Promise<Bar[]>) {
  const normSym = (id: string) => { const c = String(id || "").trim(), idx = c.indexOf(":"); return idx >= 0 ? c.slice(idx + 1).trim() || baseSymbol : c || baseSymbol; };
  const basePineTf = mapOpenViewIntervalToPine(baseInterval).toUpperCase();
  const mappedBase = mapPineTimeframeToOpenView(basePineTf);
  const diffMin = baseBars.length >= 2 ? Math.max(1, Math.round((baseBars[baseBars.length - 1].ts - baseBars[baseBars.length - 2].ts) / 60)) : mappedBase.minutes;
  const baseMinutes = diffMin <= 43200 ? Math.min(mappedBase.minutes, diffMin) : mappedBase.minutes;
  const cache = new Map<string, Promise<ReturnType<typeof barsToKlines>>>();
  const zeroFields = { employees: 0, shareholders: 0, shares_outstanding_float: 0, shares_outstanding_total: 0, expiration_date: 0, recommendations_buy: 0, recommendations_buy_strong: 0, recommendations_date: 0, recommendations_hold: 0, recommendations_sell: 0, recommendations_sell_strong: 0, recommendations_total: 0, target_price_average: 0, target_price_date: 0, target_price_estimates: 0, target_price_high: 0, target_price_low: 0, target_price_median: 0 };

  return {
    configure() {},
    async getSymbolInfo(tickerId: string) {
      const s = normSym(tickerId), isCrypto = s.includes("-USD") || s.endsWith("-SWAP") || s.endsWith("-BTC") || s.endsWith("-ETH");
      return { current_contract: "", description: s, isin: "", main_tickerid: s, prefix: isCrypto ? "CRYPTO" : "NASDAQ", root: s, ticker: s, tickerid: s, type: isCrypto ? "crypto" : "stock", basecurrency: "USD", country: "US", currency: "USD", timezone: isCrypto ? "UTC" : "America/New_York", industry: "", sector: "", session: isCrypto ? "24x7" : "0930-1600", volumetype: "base", mincontract: 1, minmove: 1, mintick: 0.01, pointvalue: 1, pricescale: 100, ...zeroFields };
    },
    async getMarketData(tickerId: string, timeframe: string) {
      const sym = normSym(tickerId), tfUpper = String(timeframe || basePineTf).trim().toUpperCase(), key = `${sym}::${tfUpper}`;
      let task = cache.get(key);
      if (!task) {
        task = (async () => {
          if (sym === baseSymbol && (tfUpper === basePineTf || tfUpper === baseInterval.toUpperCase())) return barsToKlines(baseBars, baseMinutes);
          const mapped = mapPineTimeframeToOpenView(tfUpper);
          let fetched: Bar[] = [];
          if (fetchBars) { try { fetched = await fetchBars(sym, mapped.interval); } catch { fetched = []; } }
          if (fetched.length > 0) {
            if ((mapped.interval === "1h" && mapped.minutes > 60) || (mapped.interval === "5m" && mapped.minutes > 5)) fetched = aggregateBarsByMinutes(fetched, mapped.minutes);
            return barsToKlines(fetched, mapped.minutes);
          }
          if (sym === baseSymbol && mapped.minutes >= baseMinutes) return barsToKlines(aggregateBarsByMinutes(baseBars, mapped.minutes), mapped.minutes);
          return barsToKlines(baseBars, baseMinutes);
        })();
        cache.set(key, task);
      }
      return (await task).map((item) => ({ ...item }));
    },
  };
}

function getLatestDrawingArray<T>(rawPlot: unknown): T[] {
  const arr = (rawPlot as { data?: Array<{ value?: unknown }> } | undefined)?.data;
  if (!Array.isArray(arr)) return [];
  for (let i = arr.length - 1; i >= 0; i--) {
    const val = arr[i]?.value;
    if (Array.isArray(val)) return val.filter((it): it is T => Boolean(it) && !(it as { _deleted?: boolean })._deleted);
  }
  return [];
}

export async function executePineCore(code: string, bars: Bar[], symbol = "AAPL", interval = "1d", options?: RunPineOptions): Promise<PineExecutionResult> {
  if (bars.length === 0) throw new Error("No bar data available on chart — wait for market data to load");
  const cleanCode = preprocessPineCode(code), inputMetas = extractPineInputs(cleanCode);
  const mergedInputs: Record<string, unknown> = {};
  if (options?.inputs) Object.entries(options.inputs).forEach(([k, v]) => { if (v !== undefined) mergedInputs[k] = v; });

  let ctx;
  try {
    const { Indicator, PineTS } = await import("pinets");
    ctx = await new PineTS(createPineProvider(bars, symbol, interval, options?.fetchBars), symbol, mapOpenViewIntervalToPine(interval)).run(new Indicator(cleanCode, mergedInputs));
  } catch (err) { throw new Error(formatPineError(err, cleanCode).message); }

  const isOverlay = Boolean(ctx.strategy?.config?.overlay) || Boolean(ctx.indicator?.overlay) || /overlay\s*=\s*true/i.test(cleanCode);
  const title = String(ctx.strategy?.config?.title || ctx.indicator?.title || "Custom Pine Script").trim();
  const shortTitle = String(ctx.strategy?.config?.shorttitle || ctx.indicator?.shorttitle || title).trim();
  const rawPlots = (ctx.plots ?? {}) as Record<string, { title?: string; data?: Array<{ time: number; value: unknown; options?: Record<string, unknown> }>; options?: Record<string, unknown> }>;
  const plots: ScriptPlotSeries[] = [], fills: PineFillSpec[] = [], bgcolors: PineBgColorPoint[] = [], barcolors: PineBarColorPoint[] = [], shapes: PineShapePoint[] = [];
  const seriesByKey = new Map<string, Map<number, number>>();
  let colorIdx = 0;

  for (const [key, seriesObj] of Object.entries(rawPlots)) {
    if ((key.startsWith("__") && key.endsWith("__")) || !Array.isArray(seriesObj?.data)) continue;
    const opts = seriesObj.options ?? {}, rawStyle = typeof opts.style === "string" ? opts.style : "", rawData = seriesObj.data;
    if (rawStyle === "background") {
      for (const pt of rawData) { const c = pt.value ? ((pt.options?.color as string | undefined) ?? (opts.color as string | undefined)) : undefined; if (c && c !== "na") bgcolors.push({ time: toSec(pt.time), color: c }); }
      continue;
    }
    if (rawStyle === "barcolor") {
      for (const pt of rawData) { const c = (pt.options?.color as string | undefined) ?? (pt.value as string | undefined); if (typeof c === "string" && c.startsWith("#")) barcolors.push({ time: toSec(pt.time), color: c }); }
      continue;
    }
    if (rawStyle === "shape" || rawStyle === "char") {
      for (const pt of rawData) {
        if (!pt.value) continue;
        const p = pt.options ?? {};
        shapes.push({ title: key, time: toSec(pt.time), location: String(p.location ?? opts.location ?? "AboveBar"), shape: String(p.shape ?? opts.shape ?? (rawStyle === "char" ? "char" : "shape_triangle_up")), char: typeof p.char === "string" ? p.char : typeof opts.char === "string" ? opts.char : undefined, color: String(p.color ?? opts.color ?? "#2962ff"), text: String(p.text ?? opts.text ?? ""), textcolor: String(p.textcolor ?? opts.textcolor ?? "#ffffff"), size: String(p.size ?? opts.size ?? "small") });
      }
      continue;
    }
    if (rawStyle === "fill") continue;

    const mappedStyle = PLOT_STYLE_MAP[rawStyle] ?? "line", valMap = new Map<number, number>(), rawPoints: Array<{ time: number; value: number | null }> = [];
    let firstValid = -1, lastValid = -1;
    rawData.forEach((pt, idx) => {
      const sec = toSec(pt.time), isNum = typeof pt.value === "number" && Number.isFinite(pt.value);
      if (isNum) { valMap.set(sec, pt.value as number); if (firstValid === -1) firstValid = idx; lastValid = idx; }
      rawPoints.push({ time: sec, value: isNum ? (pt.value as number) : null });
    });
    seriesByKey.set(key, valMap); if (seriesObj.title) seriesByKey.set(seriesObj.title, valMap);
    if (firstValid === -1) continue;
    const finalPoints = mappedStyle === "linebr" ? rawPoints.slice(firstValid, lastValid + 1) : rawPoints.filter((p): p is { time: number; value: number } => p.value !== null);
    if (finalPoints.length === 0) continue;
    const ls = typeof opts.linestyle === "string" ? opts.linestyle : "";
    plots.push({
      title: seriesObj.title || key, color: (typeof opts.color === "string" && opts.color) || DEFAULT_PLOT_COLORS[colorIdx++ % DEFAULT_PLOT_COLORS.length],
      pane: isOverlay || opts.overlay === true ? "main" : "sub", style: mappedStyle, lineWidth: typeof opts.linewidth === "number" ? opts.linewidth : 2,
      lineStyle: ls.includes("dashed") ? "dashed" : ls.includes("dotted") ? "dotted" : "solid", display: typeof opts.display === "string" ? opts.display : "all", data: finalPoints,
    });
  }

  for (const [key, seriesObj] of Object.entries(rawPlots)) {
    const opts = seriesObj?.options ?? {};
    if (opts.style !== "fill" || !Array.isArray(seriesObj.data)) continue;
    const plot1 = String(opts.plot1 ?? ""), plot2 = String(opts.plot2 ?? ""), m1 = seriesByKey.get(plot1), m2 = seriesByKey.get(plot2);
    if (!m1 || !m2) continue;
    const defColor = typeof opts.color === "string" ? opts.color : "#2962ff26", fillPoints: PineFillPoint[] = [];
    for (const pt of seriesObj.data) {
      const sec = toSec(pt.time), v1 = m1.get(sec), v2 = m2.get(sec);
      if (v1 === undefined || v2 === undefined) continue;
      const color = String(pt.options?.color ?? defColor);
      if (color && color !== "na") fillPoints.push({ time: sec, top: Math.max(v1, v2), bottom: Math.min(v1, v2), color });
    }
    if (fillPoints.length > 0) fills.push({ title: seriesObj.title || key, plot1, plot2, color: defColor, points: fillPoints });
  }

  const lines = getLatestDrawingArray<PineLineDrawing>(rawPlots["__lines__"]);
  const labels = getLatestDrawingArray<PineLabelDrawing>(rawPlots["__labels__"]);
  const boxes = getLatestDrawingArray<PineBoxDrawing>(rawPlots["__boxes__"]);
  const tables = getLatestDrawingArray<PineTableDrawing>(rawPlots["__tables__"]).filter((t) => Array.isArray(t.cells) && t.cells.some((r) => Array.isArray(r) && r.some((c: PineTableCell) => Boolean(c?.text?.trim()))));
  const trades: BacktestTrade[] = [], markers: ScriptTradeMarker[] = [], equityCurve: BacktestEquityPoint[] = [];
  let metrics: BacktestMetrics | null = null;

  if (ctx.strategy) {
    const st = ctx.strategy;
    for (const tr of [...(st.closedtrades ?? []), ...(st.opentrades ?? [])]) {
      const side: "long" | "short" = tr.size >= 0 ? "long" : "short", entrySec = toSec(tr.entry_time), exitSec = tr.exit_time ? toSec(tr.exit_time) : bars[bars.length - 1].ts;
      const exitPrice = tr.exit_price ?? bars[bars.length - 1].close, pnl = typeof tr.profit === "number" ? tr.profit : (exitPrice - tr.entry_price) * tr.size, notional = Math.abs(tr.entry_price * tr.size);
      trades.push({ side, size: Math.abs(tr.size), entry_time: entrySec, exit_time: exitSec, entry_price: tr.entry_price, exit_price: exitPrice, pnl: Number(pnl.toFixed(2)), return_pct: Number((notional > 0 ? (pnl / notional) * 100 : 0).toFixed(2)) });
      markers.push({ time: entrySec, position: side === "long" ? "belowBar" : "aboveBar", shape: side === "long" ? "arrowUp" : "arrowDown", color: side === "long" ? "#26a69a" : "#ef5350", text: side === "long" ? "Pine Buy" : "Pine Short" });
      if (tr.status === "closed" && tr.exit_time) markers.push({ time: exitSec, position: side === "long" ? "aboveBar" : "belowBar", shape: side === "long" ? "arrowDown" : "arrowUp", color: pnl >= 0 ? "#26a69a" : "#f59e0b", text: "Pine Exit" });
    }
    const initCap = st.initial_capital || 100000, closedByExit = [...(st.closedtrades ?? [])].sort((a, b) => (a.exit_time ?? 0) - (b.exit_time ?? 0));
    let running = initCap, cursor = 0;
    for (const b of bars) { while (cursor < closedByExit.length && toSec(closedByExit[cursor].exit_time ?? 0) <= b.ts) running += closedByExit[cursor++].profit ?? 0; equityCurve.push({ time: b.ts, equity: Number(running.toFixed(2)) }); }
    const totalTrades = closedByExit.length, grossLoss = Math.abs(st.grossloss ?? 0), grossProfit = st.grossprofit ?? 0;
    metrics = {
      total_return_pct: Number((initCap > 0 ? (((st.equity ?? initCap) - initCap) / initCap) * 100 : 0).toFixed(2)),
      annual_return_pct: Number((st.cagr ?? 0).toFixed(2)), win_rate_pct: Number((totalTrades > 0 ? ((st.wintrades ?? 0) / totalTrades) * 100 : 0).toFixed(2)),
      profit_factor: Number((grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? 99 : 0).toFixed(2)),
      max_drawdown_pct: Number(Math.abs(st.max_drawdown_percent_value ?? 0).toFixed(2)), sharpe_ratio: Number((st.sharpe_ratio ?? 0).toFixed(2)),
      total_trades: totalTrades, final_equity: Number((st.equity ?? initCap).toFixed(2)),
    };
  }
  markers.sort((a, b) => a.time - b.time);
  return { title, shortTitle, overlay: isOverlay, inputMetas, plots, fills, bgcolors, barcolors, shapes, lines, labels, boxes, tables, markers, trades, equityCurve, metrics, warnings: (ctx.warnings ?? []).map((w) => w.message) };
}
