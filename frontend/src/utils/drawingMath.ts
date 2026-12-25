import type { Bar, DrawingPoint, DrawingTool, MagnetMode } from "../types/market";

const TOOL_SPECS: Record<DrawingTool, [string, number]> = {
  crosshair: ["Crosshair", 0], measure: ["Measure", 2], zoom_box: ["Zoom Box", 2],
  trend_line: ["Trend Line", 2], ray: ["Ray", 2], info_line: ["Info Line", 2], extended_line: ["Extended Line", 2],
  horizontal_line: ["Horizontal Line", 1], horizontal_ray: ["Horizontal Ray", 1], vertical_line: ["Vertical Line", 1],
  parallel_channel: ["Parallel Channel", 3], pitchfork: ["Pitchfork", 3],
  fib_retracement: ["Fib Retracement", 2], fib_extension: ["Trend-Based Fib Extension", 3], fib_channel: ["Fib Channel", 3],
  fib_time_zone: ["Fib Time Zone", 2], fib_speed_fan: ["Fib Speed Resistance Fan", 2], fib_trend_time: ["Trend-Based Fib Time", 3],
  fib_circles: ["Fib Circles", 2], fib_spiral: ["Fib Spiral", 2], fib_speed_arcs: ["Fib Speed Resistance Arcs", 2],
  fib_wedge: ["Fib Wedge", 3], pitchfan: ["Pitchfan", 3],
  gann_box: ["Gann Box", 2], gann_square_fixed: ["Gann Square Fixed", 2], gann_square: ["Gann Square", 2], gann_fan: ["Gann Fan", 2],
  brush: ["Brush", -2], highlighter: ["Highlighter", -2], rectangle: ["Rectangle", 2], ellipse: ["Ellipse", 2], triangle: ["Triangle", 3],
  path: ["Path", -1], arrow_line: ["Arrow", 2], arrow_up: ["Arrow Up", 1], arrow_down: ["Arrow Down", 1],
  text_note: ["Text", 1], price_label: ["Price Label", 1], callout: ["Callout", 2],
  long_position: ["Long Position", 1], short_position: ["Short Position", 1],
  price_range: ["Price Range", 2], date_range: ["Date Range", 2], date_price_range: ["Date & Price Range", 2],
  frvp: ["Fixed Range Volume Profile", 2], anchored_vwap: ["Anchored VWAP", 1], anchored_vp: ["Anchored Volume Profile", 1],
  forecast: ["Forecast", 2], bars_pattern: ["Bars Pattern", 2], ghost_feed: ["Ghost Feed", 2], projection: ["Projection", 3],
  elliott_wave: ["Elliott Impulse Wave (1·2·3·4·5)", 6], elliott_correction: ["Elliott Correction Wave (A·B·C)", 4],
  elliott_triangle: ["Elliott Triangle Wave (A·B·C·D·E)", 6], elliott_double_combo: ["Elliott Double Combo (W·X·Y)", 4],
  elliott_triple_combo: ["Elliott Triple Combo (W·X·Y·X·Z)", 6],
  harmonic_xabcd: ["XABCD Pattern", 5], cypher_pattern: ["Cypher Pattern", 5], head_shoulders: ["Head & Shoulders", 7],
  abcd_pattern: ["ABCD Pattern", 4], triangle_pattern: ["Triangle Pattern", 4], three_drives: ["Three Drives Pattern", 7],
  cyclic_lines: ["Cyclic Lines", 2], time_cycles: ["Time Cycles", 2], sine_line: ["Sine Line", 2],
};

export const DRAWING_TOOL_LABELS = Object.fromEntries(
  Object.entries(TOOL_SPECS).map(([k, [label]]) => [k, label])
) as Record<DrawingTool, string>;

export const getRequiredPoints = (tool: DrawingTool): number => TOOL_SPECS[tool]?.[1] ?? 0;

export function findNearestBar(bars: Bar[], targetTime: number): Bar | null {
  if (!bars.length) return null;
  let lo = 0, hi = bars.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (bars[mid].ts < targetTime) lo = mid + 1;
    else hi = mid;
  }
  return lo > 0 && Math.abs(bars[lo - 1].ts - targetTime) < Math.abs(bars[lo].ts - targetTime) ? bars[lo - 1] : bars[lo];
}

export function snapToBar(
  bars: Bar[], rawTime: number, rawPrice: number, magnetMode: MagnetMode,
  priceToCoord?: (p: number) => number | null, mouseY?: number, thresholdPx = 16
): DrawingPoint {
  if (magnetMode === "off" || !bars.length) return { time: rawTime, price: rawPrice };
  const bar = findNearestBar(bars, rawTime);
  if (!bar) return { time: rawTime, price: rawPrice };
  let best = bar.high, minD = Math.abs(rawPrice - best);
  for (const p of [bar.low, bar.open, bar.close]) {
    const d = Math.abs(rawPrice - p);
    if (d < minD) { minD = d; best = p; }
  }
  if (magnetMode === "strong") return { time: bar.ts, price: best };
  if (priceToCoord && mouseY !== undefined) {
    const y = priceToCoord(best);
    return y !== null && Math.abs(y - mouseY) <= thresholdPx ? { time: bar.ts, price: best } : { time: rawTime, price: rawPrice };
  }
  return rawPrice !== 0 && Math.abs(best - rawPrice) / Math.abs(rawPrice) <= 0.015 ? { time: bar.ts, price: best } : { time: rawTime, price: rawPrice };
}

export interface FrvpBin { priceLow: number; priceHigh: number; priceMid: number; upVolume: number; downVolume: number; totalVolume: number; }
export interface FrvpResult { bins: FrvpBin[]; pocPrice: number; pocVolume: number; vahPrice: number; valPrice: number; totalVolume: number; minPrice: number; maxPrice: number; }

export function computeFRVP(bars: Bar[], t1: number, t2: number, numBins = 24): FrvpResult | null {
  const s = Math.min(t1, t2), e = Math.max(t1, t2);
  const slice = bars.filter((b) => b.ts >= s && b.ts <= e);
  if (!slice.length) return null;
  let minP = Infinity, maxP = -Infinity;
  for (const b of slice) { if (b.low < minP) minP = b.low; if (b.high > maxP) maxP = b.high; }
  if (!Number.isFinite(minP) || !Number.isFinite(maxP)) return null;
  if (maxP <= minP) maxP = minP + Math.max(0.01, minP * 0.001);

  const step = (maxP - minP) / numBins;
  const bins: FrvpBin[] = Array.from({ length: numBins }, (_, i) => ({
    priceLow: minP + i * step, priceHigh: minP + (i + 1) * step, priceMid: minP + (i + 0.5) * step,
    upVolume: 0, downVolume: 0, totalVolume: 0,
  }));
  let totalVolume = 0;
  for (const b of slice) {
    const v = b.volume > 0 ? b.volume : 1;
    totalVolume += v;
    const lo = Math.max(0, Math.min(numBins - 1, Math.floor((b.low - minP) / step)));
    const hi = Math.max(0, Math.min(numBins - 1, Math.floor((b.high - minP) / step)));
    const share = v / (hi - lo + 1), isUp = b.close >= b.open;
    for (let i = lo; i <= hi; i++) {
      if (isUp) bins[i].upVolume += share; else bins[i].downVolume += share;
      bins[i].totalVolume += share;
    }
  }
  let pocIdx = 0;
  for (let i = 1; i < bins.length; i++) if (bins[i].totalVolume > bins[pocIdx].totalVolume) pocIdx = i;
  const targetVol = totalVolume * 0.7;
  let accVol = bins[pocIdx].totalVolume, lo = pocIdx, hi = pocIdx;
  while (accVol < targetVol && (lo > 0 || hi < numBins - 1)) {
    const dv = lo > 0 ? bins[lo - 1].totalVolume : -1, uv = hi < numBins - 1 ? bins[hi + 1].totalVolume : -1;
    if (uv >= dv && hi < numBins - 1) accVol += bins[++hi].totalVolume;
    else if (lo > 0) accVol += bins[--lo].totalVolume;
    else break;
  }
  return { bins, pocPrice: bins[pocIdx].priceMid, pocVolume: bins[pocIdx].totalVolume, vahPrice: bins[hi].priceHigh, valPrice: bins[lo].priceLow, totalVolume, minPrice: minP, maxPrice: maxP };
}

export interface AnchoredVwapPoint { time: number; vwap: number; upper: number; lower: number; }
export function computeAnchoredVWAP(bars: Bar[], anchorTime: number): AnchoredVwapPoint[] {
  const res: AnchoredVwapPoint[] = [];
  let pv = 0, vol = 0, p2v = 0;
  for (const b of bars) {
    if (b.ts < anchorTime) continue;
    const tp = (b.high + b.low + b.close) / 3, v = b.volume > 0 ? b.volume : 1;
    pv += tp * v; p2v += tp * tp * v; vol += v;
    const vwap = pv / vol, std = Math.sqrt(Math.max(0, p2v / vol - vwap * vwap));
    res.push({ time: b.ts, vwap, upper: vwap + std, lower: vwap - std });
  }
  return res;
}

export interface PositionMetrics { rewardDiff: number; rewardPct: number; riskDiff: number; riskPct: number; riskRewardRatio: number; }
export function computePositionMetrics(toolType: "long_position" | "short_position", entry: number, target: number, stop: number): PositionMetrics {
  const isLong = toolType === "long_position";
  const rewardDiff = isLong ? target - entry : entry - target;
  const riskDiff = isLong ? entry - stop : stop - entry;
  const safe = entry === 0 ? 1 : Math.abs(entry);
  return { rewardDiff, rewardPct: (rewardDiff / safe) * 100, riskDiff, riskPct: (riskDiff / safe) * 100, riskRewardRatio: riskDiff > 0 ? rewardDiff / riskDiff : 0 };
}

export interface HarmonicRatios { abXa: number; bcAb: number; cdBc: number; adXa: number; patternName: string; }
export function computeHarmonicRatios(points: DrawingPoint[]): HarmonicRatios | null {
  if (points.length < 5) return null;
  const [x, a, b, c, d] = points;
  const xa = Math.abs(a.price - x.price), ab = Math.abs(b.price - a.price), bc = Math.abs(c.price - b.price), cd = Math.abs(d.price - c.price), ad = Math.abs(d.price - a.price);
  const abXa = xa > 0 ? ab / xa : 0, bcAb = ab > 0 ? bc / ab : 0, cdBc = bc > 0 ? cd / bc : 0, adXa = xa > 0 ? ad / xa : 0;
  let patternName = "XABCD";
  if (Math.abs(abXa - 0.618) <= 0.08 && Math.abs(adXa - 0.786) <= 0.08) patternName = "Gartley";
  else if (abXa >= 0.35 && abXa <= 0.55 && Math.abs(adXa - 0.886) <= 0.07) patternName = "Bat";
  else if (Math.abs(abXa - 0.786) <= 0.08 && adXa >= 1.2 && adXa <= 1.68) patternName = "Butterfly";
  else if (abXa >= 0.38 && abXa <= 0.65 && Math.abs(adXa - 1.618) <= 0.15) patternName = "Crab";
  return { abXa, bcAb, cdBc, adXa, patternName };
}

export interface MeasureMetrics { priceDiff: number; pctChange: number; barCount: number; durationLabel: string; }
export function computeMeasureMetrics(bars: Bar[], p1: DrawingPoint, p2: DrawingPoint): MeasureMetrics {
  const priceDiff = p2.price - p1.price, pctChange = p1.price !== 0 ? (priceDiff / Math.abs(p1.price)) * 100 : 0;
  const s = Math.min(p1.time, p2.time), e = Math.max(p1.time, p2.time);
  const barCount = bars.filter((b) => b.ts >= s && b.ts <= e).length;
  const sec = Math.abs(p2.time - p1.time);
  const durationLabel = sec >= 86400
    ? `${Math.floor(sec / 86400)}d${Math.floor((sec % 86400) / 3600) ? ` ${Math.floor((sec % 86400) / 3600)}h` : ""}`
    : sec >= 3600 ? (Math.floor((sec % 3600) / 60) ? `${Math.floor(sec / 3600)}h ${Math.floor((sec % 3600) / 60)}m` : `${Math.floor(sec / 3600)}h`)
    : sec >= 60 ? `${Math.floor(sec / 60)}m` : `${sec}s`;
  return { priceDiff, pctChange, barCount, durationLabel };
}

export const computeFibTimeZoneOffsets = (t1: number, t2: number) => [0, 1, 2, 3, 5, 8, 13, 21, 34].map((ratio) => ({ ratio, time: t1 + (t2 - t1) * ratio }));

export function computeFibSpiralPoints(cx: number, cy: number, r0: number, startAngle = 0, steps = 120): Array<{ x: number; y: number }> {
  const b = (2 * Math.log(1.61803398875)) / Math.PI, base = Math.max(4, r0 * 0.16), out: Array<{ x: number; y: number }> = [];
  for (let i = 0; i <= steps; i++) {
    const th = (i / steps) * Math.PI * 3.5, r = base * Math.exp(b * th);
    if (r > 2400) break;
    out.push({ x: cx + r * Math.cos(startAngle + th), y: cy + r * Math.sin(startAngle + th) });
  }
  return out;
}

export interface AbcdRatios { bcAb: number; cdBc: number; }
export function computeAbcdRatios(a: DrawingPoint, b: DrawingPoint, c: DrawingPoint, d: DrawingPoint): AbcdRatios {
  const ab = Math.abs(b.price - a.price), bc = Math.abs(c.price - b.price), cd = Math.abs(d.price - c.price);
  return { bcAb: ab > 0 ? bc / ab : 0, cdBc: bc > 0 ? cd / bc : 0 };
}

export interface InfoLineMetrics extends MeasureMetrics { angleDeg: number; }
export function computeInfoLineMetrics(bars: Bar[], p1: DrawingPoint, p2: DrawingPoint, dxPx = 100, dyPx = 0): InfoLineMetrics {
  return { ...computeMeasureMetrics(bars, p1, p2), angleDeg: dxPx === 0 && dyPx === 0 ? 0 : (-Math.atan2(dyPx, Math.abs(dxPx) < 1 ? 1 : dxPx) * 180) / Math.PI };
}

export interface CypherRatios { abXa: number; xcXa: number; cdXc: number; }
export function computeCypherRatios(points: DrawingPoint[]): CypherRatios | null {
  if (points.length < 5) return null;
  const [x, a, b, c, d] = points;
  const xa = Math.abs(a.price - x.price), ab = Math.abs(b.price - a.price), xc = Math.abs(c.price - x.price), cd = Math.abs(d.price - c.price);
  return { abXa: xa > 0 ? ab / xa : 0, xcXa: xa > 0 ? xc / xa : 0, cdXc: xc > 0 ? cd / xc : 0 };
}

export interface GhostBarItem { ts: number; open: number; high: number; low: number; close: number; }
export function generateGhostBars(bars: Bar[], p1: DrawingPoint, p2: DrawingPoint): GhostBarItem[] {
  const tStart = Math.min(p1.time, p2.time), tEnd = Math.max(p1.time, p2.time);
  const startPrice = p1.time <= p2.time ? p1.price : p2.price, endPrice = p1.time <= p2.time ? p2.price : p1.price;
  const stepSec = bars.length >= 2 ? Math.max(60, bars[bars.length - 1].ts - bars[bars.length - 2].ts) : 300;
  const count = Math.max(8, Math.min(28, Math.round(Math.max(stepSec, tEnd - tStart) / stepSec)));
  const recent = bars.slice(-20);
  const avgRange = recent.length > 0
    ? recent.reduce((acc, b) => acc + Math.max(0, b.high - b.low), 0) / recent.length
    : Math.max(0.01, Math.abs(endPrice - startPrice) * 0.12);
  const amp = Math.max(avgRange * 0.65, Math.abs(endPrice - startPrice) * 0.08);
  const out: GhostBarItem[] = [];
  let prevClose = startPrice;
  for (let i = 0; i < count; i++) {
    const ratio = (i + 1) / count, ts = Math.round(tStart + Math.max(stepSec, tEnd - tStart) * ratio);
    const wave = Math.sin((i + 1) * 1.15) * amp * 0.45 + Math.cos((i + 1) * 0.55) * amp * 0.25;
    const close = i === count - 1 ? endPrice : startPrice + (endPrice - startPrice) * ratio + wave * (1 - ratio * 0.35);
    const bodyMax = Math.max(prevClose, close), bodyMin = Math.min(prevClose, close);
    const wick = Math.max(avgRange * 0.28, Math.abs(close - prevClose) * 0.45);
    out.push({ ts, open: prevClose, high: bodyMax + wick * 0.7, low: bodyMin - wick * 0.7, close });
    prevClose = close;
  }
  return out;
}
