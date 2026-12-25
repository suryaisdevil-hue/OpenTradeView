import type { IChartApi, ISeriesApi, SeriesType, Time } from "lightweight-charts";
import type { Bar, DrawingObject, DrawingPoint, DrawingStyle, DrawingTool } from "../types/market";
import {
  computeAbcdRatios, computeAnchoredVWAP, computeCypherRatios, computeFibSpiralPoints, computeFibTimeZoneOffsets,
  computeFRVP, computeHarmonicRatios, computeInfoLineMetrics, computeMeasureMetrics, computePositionMetrics, generateGhostBars,
} from "../utils/drawingMath";
import { formatPrice } from "../utils/time";

export interface ScreenPoint { x: number; y: number; }
export interface RenderedDrawing {
  id: string; tool_type: DrawingTool; points: DrawingPoint[]; screenPoints: ScreenPoint[];
  style: DrawingStyle; selected: boolean; locked: boolean; isDraft?: boolean; bounds?: { x1: number; y1: number; x2: number; y2: number };
}

const FIB_RET_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1], FIB_RET_COLORS = ["#787b86", "#ef5350", "#f59e0b", "#22c55e", "#2962ff", "#a855f7", "#787b86"];
const FIB_EXT_LEVELS = [0, 0.618, 1, 1.272, 1.618, 2.618], FIB_CH_RATIOS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1.0, 1.618];
const FIB_FAN_RATIOS = [0.236, 0.382, 0.5, 0.618, 0.786, 1.0], FIB_ARC_RATIOS = [0.382, 0.5, 0.618, 0.786, 1.0, 1.618];
const GANN_FAN_SLOPES = [
  { label: "8×1", kx: 1, ky: 8, color: "#64748b" }, { label: "4×1", kx: 1, ky: 4, color: "#0ea5e9" }, { label: "3×1", kx: 1, ky: 3, color: "#22c55e" },
  { label: "2×1", kx: 1, ky: 2, color: "#eab308" }, { label: "1×1", kx: 1, ky: 1, color: "#ef5350" }, { label: "1×2", kx: 2, ky: 1, color: "#f97316" },
  { label: "1×3", kx: 3, ky: 1, color: "#a855f7" }, { label: "1×4", kx: 4, ky: 1, color: "#3b82f6" }, { label: "1×8", kx: 8, ky: 1, color: "#64748b" },
];

export const setDash = (ctx: CanvasRenderingContext2D, ls?: "solid" | "dashed" | "dotted") => ctx.setLineDash(ls === "dashed" ? [6, 4] : ls === "dotted" ? [2, 3] : []);
export function withAlpha(hex: string, alpha: number): string {
  if (!hex.startsWith("#") || (hex.length !== 7 && hex.length !== 4)) return `rgba(41, 98, 255, ${alpha})`;
  const f = hex.length === 4 ? `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}` : hex;
  return `rgba(${parseInt(f.slice(1, 3), 16)}, ${parseInt(f.slice(3, 5), 16)}, ${parseInt(f.slice(5, 7), 16)}, ${alpha})`;
}
export function drawBadge(ctx: CanvasRenderingContext2D, x: number, y: number, text: string, bg: string, fg = "#ffffff") {
  ctx.save(); ctx.font = "11px -apple-system, BlinkMacSystemFont, sans-serif";
  const w = ctx.measureText(text).width + 12;
  ctx.fillStyle = bg; ctx.beginPath(); ctx.roundRect(x, y - 9, w, 18, 3); ctx.fill();
  ctx.fillStyle = fg; ctx.textBaseline = "middle"; ctx.fillText(text, x + 6, y); ctx.restore();
}
export function drawAnchor(ctx: CanvasRenderingContext2D, x: number, y: number, color: string) {
  ctx.save(); ctx.setLineDash([]); ctx.fillStyle = "#ffffff"; ctx.strokeStyle = color; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(x, y, 4.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); ctx.restore();
}
const strokeLine = (ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number) => { ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); };
const extendRay = (ctx: CanvasRenderingContext2D, x0: number, y0: number, dx: number, dy: number, w: number, h: number) => {
  if (Math.abs(dx) < 0.001 && Math.abs(dy) < 0.001) return;
  const s = (Math.max(w, h) * 2.5) / Math.hypot(dx, dy);
  strokeLine(ctx, x0, y0, x0 + dx * s, y0 + dy * s);
};
const strokePoly = (ctx: CanvasRenderingContext2D, pts: ScreenPoint[], close = false) => {
  if (pts.length < 2) return;
  ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y); for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y); if (close) ctx.closePath(); ctx.stroke();
};
const fillTri = (ctx: CanvasRenderingContext2D, a: ScreenPoint, b: ScreenPoint, c: ScreenPoint, color: string) => {
  ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c.x, c.y); ctx.closePath(); ctx.fill();
};
const drawArrowHead = (ctx: CanvasRenderingContext2D, fx: number, fy: number, tx: number, ty: number, color: string, len = 11) => {
  const ang = Math.atan2(ty - fy, tx - fx);
  ctx.save(); ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(tx, ty);
  ctx.lineTo(tx - len * Math.cos(ang - Math.PI / 6), ty - len * Math.sin(ang - Math.PI / 6));
  ctx.lineTo(tx - len * Math.cos(ang + Math.PI / 6), ty - len * Math.sin(ang + Math.PI / 6));
  ctx.closePath(); ctx.fill(); ctx.restore();
};
const timeToX = (tsApi: ReturnType<IChartApi["timeScale"]>, time: number, w: number): number => {
  const x = tsApi.timeToCoordinate(time as Time); if (x !== null) return Number(x);
  const r = tsApi.getVisibleRange();
  return r && typeof r.from === "number" && typeof r.to === "number" && r.to > r.from ? ((time - r.from) / (r.to - r.from)) * w : 80;
};

export function projectDrawing(d: Pick<DrawingObject, "id" | "points" | "style" | "locked"> & { tool_type: DrawingTool; isDraft?: boolean }, chart: IChartApi, series: ISeriesApi<SeriesType, Time>, selected: boolean): RenderedDrawing | null {
  if (!d.points.length) return null;
  const tsApi = chart.timeScale(), w = tsApi.width(), screenPoints: ScreenPoint[] = [];
  for (const pt of d.points) { const y = series.priceToCoordinate(pt.price); if (y === null) return null; screenPoints.push({ x: timeToX(tsApi, pt.time, w), y: Number(y) }); }
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const p of screenPoints) { x1 = Math.min(x1, p.x); y1 = Math.min(y1, p.y); x2 = Math.max(x2, p.x); y2 = Math.max(y2, p.y); }
  return { id: d.id, tool_type: d.tool_type, points: d.points, screenPoints, style: d.style, selected, locked: d.locked, isDraft: d.isDraft, bounds: { x1, y1, x2, y2 } };
}

function drawVolumeProfileOverlay(
  ctx: CanvasRenderingContext2D, series: ISeriesApi<SeriesType, Time>, bars: Bar[],
  t1: number, t2: number, xL: number, xR: number, fallbackY1: number, fallbackY2: number, color: string
) {
  const rangeW = Math.max(40, xR - xL), frvp = computeFRVP(bars, t1, t2, 24);
  if (!frvp) { ctx.strokeRect(xL, Math.min(fallbackY1, fallbackY2), rangeW, Math.max(12, Math.abs(fallbackY2 - fallbackY1))); return; }
  const yT = series.priceToCoordinate(frvp.maxPrice) ?? Math.min(fallbackY1, fallbackY2), yB = series.priceToCoordinate(frvp.minPrice) ?? Math.max(fallbackY1, fallbackY2);
  ctx.fillStyle = "rgba(41, 98, 255, 0.05)"; ctx.fillRect(xL, yT, rangeW, yB - yT); ctx.strokeStyle = withAlpha(color, 0.5); ctx.lineWidth = 1; ctx.strokeRect(xL, yT, rangeW, yB - yT);
  const maxBarW = rangeW * 0.65, maxVol = Math.max(1, frvp.pocVolume);
  for (const bin of frvp.bins) {
    const by1 = series.priceToCoordinate(bin.priceHigh), by2 = series.priceToCoordinate(bin.priceLow); if (by1 === null || by2 === null) continue;
    const bh = Math.max(1.5, Math.abs(by2 - by1) - 1), yPos = Math.min(by1, by2), upW = (bin.upVolume / maxVol) * maxBarW, dnW = (bin.downVolume / maxVol) * maxBarW, inVA = bin.priceMid >= frvp.valPrice && bin.priceMid <= frvp.vahPrice;
    ctx.fillStyle = inVA ? "rgba(38,166,154,0.65)" : "rgba(38,166,154,0.3)"; ctx.fillRect(xL, yPos, upW, bh);
    ctx.fillStyle = inVA ? "rgba(239,83,80,0.65)" : "rgba(239,83,80,0.3)"; ctx.fillRect(xL + upW, yPos, dnW, bh);
  }
  const pocY = series.priceToCoordinate(frvp.pocPrice);
  if (pocY !== null) { ctx.strokeStyle = "#facc15"; ctx.lineWidth = 2; strokeLine(ctx, xL, pocY, xR, pocY); drawBadge(ctx, xR + 4, pocY, `POC ${formatPrice(frvp.pocPrice)}`, "#ca8a04"); }
  ctx.save(); ctx.setLineDash([4, 3]); ctx.strokeStyle = "#38bdf8"; ctx.lineWidth = 1;
  for (const vp of [frvp.vahPrice, frvp.valPrice]) { const vy = series.priceToCoordinate(vp); if (vy !== null) strokeLine(ctx, xL, vy, xR, vy); }
  ctx.restore();
}

export function renderDrawingItem(ctx: CanvasRenderingContext2D, item: RenderedDrawing, width: number, height: number, chart: IChartApi, series: ISeriesApi<SeriesType, Time>, bars: Bar[]): void {
  const pts = item.screenPoints; if (!pts.length) return;
  const color = item.style.color || "#2962ff", lw = item.style.lineWidth || 2, p0 = pts[0], p1 = pts[1], p2 = pts[2];
  ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = lw; setDash(ctx, item.style.lineStyle);

  switch (item.tool_type) {
    case "horizontal_line":
    case "horizontal_ray":
      strokeLine(ctx, item.tool_type === "horizontal_ray" ? p0.x : 0, p0.y, width, p0.y);
      drawBadge(ctx, Math.max(8, width - 92), p0.y, formatPrice(item.points[0].price), color);
      if (item.selected && item.tool_type === "horizontal_line") drawAnchor(ctx, Math.min(width - 110, Math.max(40, p0.x)), p0.y, color);
      break;
    case "vertical_line":
      strokeLine(ctx, p0.x, 0, p0.x, height);
      if (item.selected) drawAnchor(ctx, p0.x, Math.min(height - 30, Math.max(30, p0.y)), color);
      break;
    case "trend_line":
    case "info_line":
    case "arrow_line":
      if (p1) {
        strokeLine(ctx, p0.x, p0.y, p1.x, p1.y);
        if (item.tool_type === "arrow_line") drawArrowHead(ctx, p0.x, p0.y, p1.x, p1.y, color);
        if (item.tool_type === "info_line" && item.points.length >= 2) {
          const m = computeInfoLineMetrics(bars, item.points[0], item.points[1], p1.x - p0.x, p1.y - p0.y), sgn = m.priceDiff >= 0 ? "+" : "";
          drawBadge(ctx, (p0.x + p1.x) / 2 + 8, (p0.y + p1.y) / 2 - 12, `${sgn}${formatPrice(m.priceDiff)} (${sgn}${m.pctChange.toFixed(2)}%) | ${m.barCount} bars ${m.durationLabel} | ${m.angleDeg.toFixed(1)}°`, color);
        }
      }
      break;
    case "ray": if (p1) extendRay(ctx, p0.x, p0.y, p1.x - p0.x, p1.y - p0.y, width, height); break;
    case "extended_line":
      if (p1) {
        const dx = p1.x - p0.x, dy = p1.y - p0.y, len = Math.hypot(dx, dy);
        if (len > 0.5) { const s = (Math.max(width, height) * 2) / len; strokeLine(ctx, p0.x - dx * s, p0.y - dy * s, p0.x + dx * s, p0.y + dy * s); }
      }
      break;
    case "parallel_channel":
      if (p1) {
        strokeLine(ctx, p0.x, p0.y, p1.x, p1.y);
        if (p2) {
          const dx = p1.x - p0.x, dy = p1.y - p0.y, offY = p2.y - (p0.y + (dx !== 0 ? ((p2.x - p0.x) / dx) * dy : 0));
          ctx.fillStyle = withAlpha(color, 0.12); ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.lineTo(p1.x, p1.y + offY); ctx.lineTo(p0.x, p0.y + offY); ctx.closePath(); ctx.fill();
          strokeLine(ctx, p0.x, p0.y + offY, p1.x, p1.y + offY);
          ctx.save(); ctx.setLineDash([4, 4]); ctx.strokeStyle = withAlpha(color, 0.7); strokeLine(ctx, p0.x, p0.y + offY / 2, p1.x, p1.y + offY / 2); ctx.restore();
        }
      }
      break;
    case "rectangle":
    case "zoom_box":
    case "measure":
    case "price_range":
    case "date_range":
    case "date_price_range":
      if (p1) {
        const x = Math.min(p0.x, p1.x), y = Math.min(p0.y, p1.y), w = Math.max(item.tool_type === "rectangle" ? 0 : 4, Math.abs(p1.x - p0.x)), h = Math.max(item.tool_type === "rectangle" ? 0 : 4, Math.abs(p1.y - p0.y));
        if (item.tool_type === "rectangle") { ctx.fillStyle = withAlpha(color, 0.14); ctx.fillRect(x, y, w, h); ctx.strokeRect(x, y, w, h); }
        else if (item.tool_type === "zoom_box") { ctx.fillStyle = "rgba(41, 98, 255, 0.18)"; ctx.fillRect(x, y, w, h); ctx.strokeStyle = "#2962ff"; ctx.lineWidth = 1.5; ctx.setLineDash([5, 4]); ctx.strokeRect(x, y, w, h); drawBadge(ctx, x + 6, y + 12, "Release to zoom", "#2962ff"); }
        else if (item.points.length >= 2) {
          const m = computeMeasureMetrics(bars, item.points[0], item.points[1]), isUp = m.priceDiff >= 0, col = item.tool_type === "date_range" ? "#3b82f6" : isUp ? "#26a69a" : "#ef5350", sgn = isUp ? "+" : "";
          ctx.fillStyle = item.tool_type === "measure" ? (isUp ? "rgba(38,166,154,0.22)" : "rgba(239,83,80,0.22)") : withAlpha(col, 0.16);
          ctx.fillRect(x, y, w, h); ctx.strokeStyle = col; ctx.lineWidth = 1.5; ctx.strokeRect(x, y, w, h);
          const txt = item.tool_type === "price_range" ? `${sgn}${formatPrice(m.priceDiff)} (${sgn}${m.pctChange.toFixed(2)}%)`
            : item.tool_type === "date_range" ? `${m.barCount} bars · ${m.durationLabel}`
            : item.tool_type === "measure" ? `${sgn}${formatPrice(m.priceDiff)} (${sgn}${m.pctChange.toFixed(2)}%) | ${m.barCount} bars | ${m.durationLabel}`
            : `${sgn}${formatPrice(m.priceDiff)} (${sgn}${m.pctChange.toFixed(2)}%) · ${m.barCount} bars · ${m.durationLabel}`;
          drawBadge(ctx, x + 6, y + h / 2, txt, col);
        }
      }
      break;
    case "ellipse":
      if (p1) { ctx.fillStyle = withAlpha(color, 0.14); ctx.beginPath(); ctx.ellipse((p0.x + p1.x) / 2, (p0.y + p1.y) / 2, Math.max(4, Math.abs(p1.x - p0.x) / 2), Math.max(4, Math.abs(p1.y - p0.y) / 2), 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
      break;
    case "triangle": if (p1) { ctx.fillStyle = withAlpha(color, 0.14); strokePoly(ctx, pts, pts.length >= 3); if (pts.length >= 3) ctx.fill(); } break;
    case "fib_retracement":
    case "fib_extension":
      if (p1) {
        ctx.save(); ctx.setLineDash([4, 4]); ctx.strokeStyle = withAlpha(color, 0.55); strokePoly(ctx, p2 ? [p0, p1, p2] : [p0, p1]); ctx.restore();
        if (item.tool_type === "fib_retracement") {
          const xL = Math.min(p0.x, p1.x), xR = Math.max(Math.max(p0.x, p1.x), xL + 180), diff = item.points[1].price - item.points[0].price;
          let prevY: number | null = null;
          FIB_RET_LEVELS.forEach((lv, idx) => {
            const p = item.points[1].price - diff * lv, y = series.priceToCoordinate(p); if (y === null) return;
            const c = FIB_RET_COLORS[idx % FIB_RET_COLORS.length];
            if (prevY !== null) { ctx.fillStyle = withAlpha(c, 0.06); ctx.fillRect(xL, Math.min(prevY, y), xR - xL, Math.abs(y - prevY)); }
            prevY = y; ctx.strokeStyle = c; ctx.lineWidth = 1; strokeLine(ctx, xL, y, xR, y); ctx.fillStyle = c; ctx.font = "11px monospace"; ctx.fillText(`${lv} (${formatPrice(p)})`, xL + 4, y - 3);
          });
        } else if (p2) {
          const move = item.points[1].price - item.points[0].price, base = item.points[2].price, xL = p2.x, xR = Math.max(xL + 200, width * 0.85);
          for (const lv of FIB_EXT_LEVELS) { const p = base + move * lv, y = series.priceToCoordinate(p); if (y !== null) { ctx.strokeStyle = color; ctx.lineWidth = 1; strokeLine(ctx, xL, y, xR, y); ctx.fillStyle = color; ctx.font = "11px monospace"; ctx.fillText(`Ext ${lv} (${formatPrice(p)})`, xL + 4, y - 3); } }
        }
      }
      break;
    case "fib_channel":
      if (p1) {
        const ref = p2 ?? { x: p1.x, y: p1.y - 45 }, offX = ref.x - p0.x, offY = ref.y - p0.y, dx = p1.x - p0.x, dy = p1.y - p0.y, ext = Math.max(1, (Math.abs(dx) > 1 ? width / Math.abs(dx) + 1 : 2) * 0.5);
        FIB_CH_RATIOS.forEach((r, idx) => {
          const sx = p0.x + offX * r, sy = p0.y + offY * r;
          ctx.strokeStyle = r === 0.618 || r === 1 ? "#f59e0b" : color; ctx.lineWidth = r === 0 || r === 1 ? 1.8 : 1; ctx.setLineDash(r === 0 || r === 1 ? [] : [4, 3]);
          strokeLine(ctx, sx, sy, sx + dx * ext, sy + dy * ext);
          if (idx % 2 === 0 || r === 0.618) drawBadge(ctx, sx + 6, sy, r.toFixed(3), "rgba(30,34,45,0.85)");
        });
      }
      break;
    case "fib_time_zone":
      if (p1 && item.points.length >= 2) {
        const tsApi = chart.timeScale();
        for (const { ratio, time } of computeFibTimeZoneOffsets(item.points[0].time, item.points[1].time)) {
          const x = timeToX(tsApi, time, width); if (x < -20 || x > width + 20) continue;
          ctx.strokeStyle = ratio === 1 || ratio === 5 || ratio === 13 ? "#f59e0b" : color; ctx.lineWidth = ratio <= 1 ? 1.8 : 1; ctx.setLineDash(ratio <= 1 ? [] : [4, 4]);
          strokeLine(ctx, x, 0, x, height); drawBadge(ctx, x + 4, 24, String(ratio), "rgba(30,34,45,0.85)");
        }
      }
      break;
    case "fib_trend_time":
      if (p1) {
        const ref = p2 ?? p1, unitX = p1.x - p0.x;
        ctx.strokeStyle = withAlpha(color, 0.55); ctx.setLineDash([4, 3]); strokePoly(ctx, [p0, p1, ref]);
        for (const r of [0, 0.382, 0.5, 0.618, 1.0, 1.618, 2.618]) {
          const x = ref.x + unitX * r; if (x < -20 || x > width + 20) continue;
          ctx.strokeStyle = r === 0.618 || r === 1.618 ? "#f59e0b" : color; ctx.lineWidth = 1.2; ctx.setLineDash([4, 3]); strokeLine(ctx, x, 0, x, height); drawBadge(ctx, x + 4, 40, r.toFixed(3), "rgba(30,34,45,0.85)");
        }
      }
      break;
    case "fib_speed_fan":
      if (p1) {
        ctx.strokeStyle = withAlpha(color, 0.35); ctx.setLineDash([3, 3]); ctx.strokeRect(Math.min(p0.x, p1.x), Math.min(p0.y, p1.y), Math.abs(p1.x - p0.x), Math.abs(p1.y - p0.y));
        const dx = p1.x - p0.x, dy = p1.y - p0.y;
        for (const r of FIB_FAN_RATIOS) {
          ctx.strokeStyle = r === 0.618 || r === 0.5 ? "#f59e0b" : color; ctx.lineWidth = r === 1 ? 1.8 : 1.1; ctx.setLineDash(r === 1 ? [] : [4, 3]);
          extendRay(ctx, p0.x, p0.y, dx, dy * r, width, height); extendRay(ctx, p0.x, p0.y, dx * r, dy, width, height); drawBadge(ctx, p0.x + dx * r, p0.y + dy, r.toFixed(3), "rgba(30,34,45,0.85)");
        }
      }
      break;
    case "fib_circles":
    case "fib_speed_arcs":
      if (p1) {
        const isCircle = item.tool_type === "fib_circles", baseR = Math.max(8, Math.hypot(p1.x - p0.x, p1.y - p0.y));
        ctx.strokeStyle = withAlpha(color, 0.45); ctx.setLineDash([3, 3]); strokeLine(ctx, p0.x, p0.y, p1.x, p1.y);
        const ratios = isCircle ? FIB_ARC_RATIOS : FIB_FAN_RATIOS, cx = isCircle ? p0.x : p1.x, cy = isCircle ? p0.y : p1.y;
        const a0 = isCircle ? 0 : p1.y <= p0.y ? 0 : Math.PI, a1 = isCircle ? Math.PI * 2 : p1.y <= p0.y ? Math.PI : Math.PI * 2;
        for (const r of ratios) {
          ctx.strokeStyle = r === 0.618 || (isCircle ? r === 1 : r === 0.5) ? "#f59e0b" : color; ctx.lineWidth = isCircle ? (r === 1 ? 1.8 : 1.1) : 1.3; ctx.setLineDash([]);
          ctx.beginPath(); ctx.arc(cx, cy, baseR * r, a0, a1); ctx.stroke();
          if (isCircle) drawBadge(ctx, cx + baseR * r - 14, cy, r.toFixed(3), "rgba(30,34,45,0.8)");
        }
      }
      break;
    case "fib_spiral":
      if (p1) {
        const sp = computeFibSpiralPoints(p0.x, p0.y, Math.max(12, Math.hypot(p1.x - p0.x, p1.y - p0.y)), Math.atan2(p1.y - p0.y, p1.x - p0.x), 140);
        ctx.strokeStyle = "#f59e0b"; ctx.lineWidth = lw; ctx.setLineDash([]); strokePoly(ctx, sp);
        ctx.strokeStyle = withAlpha(color, 0.45); ctx.setLineDash([4, 3]); strokeLine(ctx, p0.x, p0.y, p1.x, p1.y);
      }
      break;
    case "fib_wedge":
      if (p1) {
        const ref = p2 ?? { x: p1.x, y: p0.y + (p0.y - p1.y) * 0.6 }, a1 = Math.atan2(p1.y - p0.y, p1.x - p0.x), a2 = Math.atan2(ref.y - p0.y, ref.x - p0.x);
        const r = Math.max(16, Math.hypot(p1.x - p0.x, p1.y - p0.y), Math.hypot(ref.x - p0.x, ref.y - p0.y));
        ctx.setLineDash([]); strokePoly(ctx, [p1, p0, ref]);
        for (const ratio of FIB_FAN_RATIOS) { ctx.strokeStyle = ratio === 0.618 ? "#f59e0b" : withAlpha(color, 0.75); ctx.lineWidth = 1.1; ctx.beginPath(); ctx.arc(p0.x, p0.y, r * ratio, Math.min(a1, a2), Math.max(a1, a2)); ctx.stroke(); }
      }
      break;
    case "pitchfan":
    case "pitchfork":
      if (p1) {
        const isFork = item.tool_type === "pitchfork", ref = p2 ?? (isFork ? { x: p1.x + 25, y: p1.y + 35 } : { x: p1.x + 40, y: p1.y + 30 }), mx = (p1.x + ref.x) / 2, my = (p1.y + ref.y) / 2;
        ctx.strokeStyle = withAlpha(color, 0.5); ctx.setLineDash([3, 3]); strokeLine(ctx, p1.x, p1.y, ref.x, ref.y);
        if (isFork) {
          const dx = mx - p0.x, dy = my - p0.y, s = (Math.max(width, height) * 1.8) / (Math.hypot(dx, dy) || 1);
          for (const rail of [{ ox: mx, oy: my, dash: false, w: 1.8, c: color }, { ox: p1.x, oy: p1.y, dash: false, w: 1.4, c: color }, { ox: ref.x, oy: ref.y, dash: false, w: 1.4, c: color }, { ox: (p1.x + mx) / 2, oy: (p1.y + my) / 2, dash: true, w: 1, c: withAlpha(color, 0.65) }, { ox: (ref.x + mx) / 2, oy: (ref.y + my) / 2, dash: true, w: 1, c: withAlpha(color, 0.65) }]) {
            ctx.strokeStyle = rail.c; ctx.lineWidth = rail.w; ctx.setLineDash(rail.dash ? [4, 4] : []); strokeLine(ctx, rail.ox, rail.oy, rail.ox + dx * s, rail.oy + dy * s);
          }
        } else {
          for (const r of [0, 0.25, 0.5, 0.75, 1.0]) { ctx.strokeStyle = r === 0.5 ? "#ef5350" : color; ctx.lineWidth = r === 0.5 ? 1.8 : 1.1; ctx.setLineDash(r === 0.5 ? [] : [4, 3]); extendRay(ctx, p0.x, p0.y, p1.x + (ref.x - p1.x) * r - p0.x, p1.y + (ref.y - p1.y) * r - p0.y, width, height); }
          extendRay(ctx, p0.x, p0.y, mx - p0.x, my - p0.y, width, height);
        }
      }
      break;
    case "gann_box":
    case "gann_square":
    case "gann_square_fixed":
      if (p1) {
        const x = Math.min(p0.x, p1.x), y = Math.min(p0.y, p1.y), rw = Math.abs(p1.x - p0.x), rh = Math.abs(p1.y - p0.y), isBox = item.tool_type === "gann_box", sz = Math.max(16, rw, rh);
        const w = item.tool_type === "gann_square_fixed" ? sz : isBox ? rw : Math.max(16, rw), h = item.tool_type === "gann_square_fixed" ? sz : isBox ? rh : Math.max(16, rh);
        ctx.fillStyle = withAlpha(color, 0.06); ctx.fillRect(x, y, w, h); ctx.lineWidth = isBox ? lw : 1.6; if (!isBox) ctx.setLineDash([]); ctx.strokeRect(x, y, w, h);
        if (isBox) {
          ctx.save(); ctx.lineWidth = 1; ctx.strokeStyle = withAlpha(color, 0.55); ctx.setLineDash([3, 3]);
          for (const r of [0.25, 0.382, 0.5, 0.618, 0.75]) { strokeLine(ctx, x, y + h * r, x + w, y + h * r); strokeLine(ctx, x + w * r, y, x + w * r, y + h); }
          ctx.setLineDash([]); ctx.strokeStyle = "#f59e0b"; strokeLine(ctx, x, y + h, x + w, y); strokeLine(ctx, x, y + h, x + w * 0.5, y); strokeLine(ctx, x, y + h, x + w, y + h * 0.5); ctx.restore();
        } else {
          ctx.strokeStyle = withAlpha(color, 0.35); ctx.lineWidth = 1;
          for (let i = 1; i < 8; i++) { ctx.setLineDash(i === 4 ? [] : [3, 3]); strokeLine(ctx, x + w * (i / 8), y, x + w * (i / 8), y + h); strokeLine(ctx, x, y + h * (i / 8), x + w, y + h * (i / 8)); }
          ctx.strokeStyle = withAlpha("#f59e0b", 0.75); ctx.setLineDash([]); strokeLine(ctx, x, y, x + w, y + h); strokeLine(ctx, x, y + h, x + w, y);
          ctx.strokeStyle = withAlpha("#26a69a", 0.65); ctx.beginPath(); ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2); ctx.stroke();
          const pMax = series.coordinateToPrice(y);
          if (pMax !== null && series.coordinateToPrice(y + h) !== null) drawBadge(ctx, x + 4, y + 10, `${item.tool_type === "gann_square_fixed" ? "Fixed " : ""}Gann Square ${formatPrice(pMax)}`, color);
        }
      }
      break;
    case "gann_fan":
      if (p1) {
        const dx = Math.abs(p1.x - p0.x) < 8 ? 40 : p1.x - p0.x, dy = Math.abs(p1.y - p0.y) < 8 ? -40 : p1.y - p0.y;
        for (const f of GANN_FAN_SLOPES) {
          ctx.strokeStyle = f.color; ctx.lineWidth = f.label === "1×1" ? 2 : 1.1; ctx.setLineDash(f.label === "1×1" ? [] : [4, 3]);
          const rx = dx * f.kx, ry = dy * f.ky, len = Math.hypot(rx, ry);
          extendRay(ctx, p0.x, p0.y, rx, ry, width, height);
          if (len > 0) drawBadge(ctx, p0.x + (rx / len) * 90, p0.y + (ry / len) * 90, f.label, withAlpha(f.color, 0.85));
        }
      }
      break;
    case "long_position":
    case "short_position":
      if (p2) {
        const x2 = Math.abs(p1.x - p0.x) > 40 ? p1.x : p0.x + 150, left = Math.min(p0.x, x2), boxW = Math.max(90, Math.abs(x2 - p0.x));
        ctx.fillStyle = "rgba(38, 166, 154, 0.24)"; ctx.fillRect(left, Math.min(p0.y, p1.y), boxW, Math.abs(p1.y - p0.y));
        ctx.strokeStyle = "#26a69a"; ctx.lineWidth = 1; ctx.strokeRect(left, Math.min(p0.y, p1.y), boxW, Math.abs(p1.y - p0.y));
        ctx.fillStyle = "rgba(239, 83, 80, 0.24)"; ctx.fillRect(left, Math.min(p0.y, p2.y), boxW, Math.abs(p2.y - p0.y));
        ctx.strokeStyle = "#ef5350"; ctx.strokeRect(left, Math.min(p0.y, p2.y), boxW, Math.abs(p2.y - p0.y));
        ctx.strokeStyle = "#d1d4dc"; ctx.lineWidth = 1.5; strokeLine(ctx, left, p0.y, left + boxW, p0.y);
        const m = computePositionMetrics(item.tool_type, item.points[0].price, item.points[1].price, item.points[2].price);
        drawBadge(ctx, left + 6, p1.y, `TP ${formatPrice(item.points[1].price)} (${m.rewardPct >= 0 ? "+" : ""}${m.rewardPct.toFixed(2)}%)`, "#26a69a");
        drawBadge(ctx, left + 6, p0.y, `R:R 1:${m.riskRewardRatio.toFixed(2)}`, "#1e222d");
        drawBadge(ctx, left + 6, p2.y, `SL ${formatPrice(item.points[2].price)} (-${Math.abs(m.riskPct).toFixed(2)}%)`, "#ef5350");
      }
      break;
    case "frvp":
      if (p1) drawVolumeProfileOverlay(ctx, series, bars, item.points[0].time, item.points[1].time, Math.min(p0.x, p1.x), Math.max(p0.x, p1.x), p0.y, p1.y, color);
      break;
    case "anchored_vp": {
      const lastT = bars[bars.length - 1]?.ts ?? item.points[0].time;
      const xR = Math.max(p0.x + 140, timeToX(chart.timeScale(), lastT, width));
      ctx.save(); ctx.strokeStyle = "#f59e0b"; ctx.setLineDash([4, 3]); strokeLine(ctx, p0.x, 0, p0.x, height); ctx.restore();
      drawVolumeProfileOverlay(ctx, series, bars, item.points[0].time, Math.max(item.points[0].time, lastT), p0.x, xR, Math.max(40, p0.y - 90), Math.min(height - 40, p0.y + 90), color);
      drawBadge(ctx, p0.x + 6, 18, "Anchored VP", "#d97706");
      break;
    }
    case "forecast":
      if (p1 && item.points.length >= 2) {
        const m = computeMeasureMetrics(bars, item.points[0], item.points[1]), isUp = m.priceDiff >= 0, fc = isUp ? "#26a69a" : "#ef5350", sgn = isUp ? "+" : "";
        const x = Math.min(p0.x, p1.x), y = Math.min(p0.y, p1.y), w = Math.max(8, Math.abs(p1.x - p0.x)), h = Math.max(8, Math.abs(p1.y - p0.y));
        ctx.fillStyle = withAlpha(fc, 0.16); ctx.fillRect(x, y, w, h);
        ctx.strokeStyle = fc; ctx.lineWidth = 1.5; ctx.setLineDash([5, 4]); strokeLine(ctx, p0.x, p0.y, p1.x, p1.y); ctx.setLineDash([]);
        ctx.strokeRect(x, y, w, h);
        drawBadge(ctx, p1.x + 6, p1.y, `Target ${formatPrice(item.points[1].price)} (${sgn}${m.pctChange.toFixed(2)}% · ${m.durationLabel})`, fc);
      }
      break;
    case "bars_pattern":
      if (p1 && item.points.length >= 2) {
        const tA = Math.min(item.points[0].time, item.points[1].time), tB = Math.max(item.points[0].time, item.points[1].time);
        const srcBars = bars.filter((b) => b.ts >= tA && b.ts <= tB), tsApi = chart.timeScale();
        ctx.save(); ctx.setLineDash([4, 3]); ctx.strokeStyle = withAlpha("#a855f7", 0.6); ctx.strokeRect(Math.min(p0.x, p1.x), Math.min(p0.y, p1.y), Math.abs(p1.x - p0.x), Math.abs(p1.y - p0.y)); ctx.restore();
        if (srcBars.length >= 2) {
          const dtShift = tB - tA, dpShift = item.points[1].price - srcBars[0].open, baseCw = Math.max(3, Math.min(10, Math.abs(p1.x - p0.x) / srcBars.length * 0.72));
          for (const b of srcBars) {
            const gx = timeToX(tsApi, b.ts + dtShift, width), gyO = series.priceToCoordinate(b.open + dpShift), gyC = series.priceToCoordinate(b.close + dpShift), gyH = series.priceToCoordinate(b.high + dpShift), gyL = series.priceToCoordinate(b.low + dpShift);
            if (gyO === null || gyC === null || gyH === null || gyL === null) continue;
            const c = b.close >= b.open ? "rgba(168,85,247,0.72)" : "rgba(236,72,153,0.72)";
            ctx.strokeStyle = c; ctx.lineWidth = 1; strokeLine(ctx, gx, gyH, gx, gyL);
            ctx.fillStyle = c; ctx.fillRect(gx - baseCw / 2, Math.min(gyO, gyC), baseCw, Math.max(1.5, Math.abs(gyC - gyO)));
          }
          drawBadge(ctx, p1.x + 8, p1.y - 12, `Bars Pattern (${srcBars.length} bars)`, "#7c3aed");
        }
      }
      break;
    case "ghost_feed":
      if (p1 && item.points.length >= 2) {
        const ghost = generateGhostBars(bars, item.points[0], item.points[1]), tsApi = chart.timeScale();
        const cw = Math.max(3, Math.min(10, Math.abs(p1.x - p0.x) / Math.max(1, ghost.length) * 0.65));
        for (const gb of ghost) {
          const gx = timeToX(tsApi, gb.ts, width), gyO = series.priceToCoordinate(gb.open), gyC = series.priceToCoordinate(gb.close), gyH = series.priceToCoordinate(gb.high), gyL = series.priceToCoordinate(gb.low);
          if (gyO === null || gyC === null || gyH === null || gyL === null) continue;
          const gc = gb.close >= gb.open ? "rgba(38,166,154,0.65)" : "rgba(239,83,80,0.65)";
          ctx.strokeStyle = gc; ctx.lineWidth = 1; strokeLine(ctx, gx, gyH, gx, gyL);
          ctx.fillStyle = gc; ctx.fillRect(gx - cw / 2, Math.min(gyO, gyC), cw, Math.max(1.5, Math.abs(gyC - gyO)));
        }
        drawBadge(ctx, p1.x + 6, p1.y - 12, "Ghost Feed", "#0284c7");
      }
      break;
    case "projection":
      if (p1) {
        const ref = p2 ?? { x: p1.x, y: p0.y - (p1.y - p0.y) * 0.6 }, a1 = Math.atan2(p1.y - p0.y, p1.x - p0.x), a2 = Math.atan2(ref.y - p0.y, ref.x - p0.x);
        const r = Math.max(20, Math.hypot(p1.x - p0.x, p1.y - p0.y), Math.hypot(ref.x - p0.x, ref.y - p0.y));
        let sweep = a2 - a1; while (sweep > Math.PI) sweep -= Math.PI * 2; while (sweep < -Math.PI) sweep += Math.PI * 2;
        ctx.fillStyle = withAlpha(color, 0.14); ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.arc(p0.x, p0.y, r, a1, a1 + sweep, sweep < 0); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = color; ctx.lineWidth = lw; strokeLine(ctx, p0.x, p0.y, p1.x, p1.y); strokeLine(ctx, p0.x, p0.y, ref.x, ref.y);
        ctx.beginPath(); ctx.arc(p0.x, p0.y, r, a1, a1 + sweep, sweep < 0); ctx.stroke();
        ctx.save(); ctx.setLineDash([4, 3]); ctx.strokeStyle = withAlpha(color, 0.7); const mid = a1 + sweep / 2; strokeLine(ctx, p0.x, p0.y, p0.x + r * Math.cos(mid), p0.y + r * Math.sin(mid)); ctx.restore();
      }
      break;
    case "cyclic_lines":
      if (p1) {
        const step = Math.max(14, Math.abs(p1.x - p0.x)), minN = -Math.ceil(p0.x / step) - 1, maxN = Math.ceil((width - p0.x) / step) + 1;
        for (let k = minN; k <= maxN; k++) {
          const x = p0.x + k * step; if (x < -10 || x > width + 10) continue;
          ctx.strokeStyle = k === 0 || k === 1 ? color : withAlpha(color, 0.55); ctx.lineWidth = k === 0 || k === 1 ? 1.6 : 1; ctx.setLineDash(k === 0 || k === 1 ? [] : [4, 4]);
          strokeLine(ctx, x, 0, x, height); if (k >= 0 && k <= 8) drawBadge(ctx, x + 3, 22, `${k}T`, "rgba(30,34,45,0.82)");
        }
      }
      break;
    case "time_cycles":
      if (p1) {
        const span = Math.max(18, Math.abs(p1.x - p0.x)), baseY = Math.min(height - 14, Math.max(p0.y, p1.y)), minN = -Math.ceil(p0.x / span) - 1, maxN = Math.ceil((width - p0.x) / span) + 1;
        for (let k = minN; k <= maxN; k++) {
          const sx = p0.x + k * span, cx = sx + span / 2; if (sx > width + span || sx + span < -span) continue;
          ctx.strokeStyle = k === 0 ? "#f59e0b" : color; ctx.lineWidth = k === 0 ? 1.8 : 1.2; ctx.setLineDash([]);
          ctx.beginPath(); ctx.arc(cx, baseY, span / 2, Math.PI, Math.PI * 2); ctx.stroke();
          ctx.save(); ctx.setLineDash([3, 3]); ctx.strokeStyle = withAlpha(color, 0.4); strokeLine(ctx, sx, 0, sx, baseY); ctx.restore();
        }
      }
      break;
    case "sine_line":
      if (p1) {
        const halfPeriod = Math.max(16, Math.abs(p1.x - p0.x)), amp = p1.y - p0.y;
        ctx.save(); ctx.strokeStyle = withAlpha(color, 0.4); ctx.setLineDash([4, 4]); strokeLine(ctx, 0, p0.y, width, p0.y); ctx.restore();
        ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.setLineDash([]); ctx.beginPath();
        for (let px = 0; px <= width; px += 4) {
          const py = p0.y + amp * Math.sin(((px - p0.x) / halfPeriod) * Math.PI);
          if (px === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.stroke();
      }
      break;
    case "anchored_vwap": {
      const avwap = computeAnchoredVWAP(bars, item.points[0].time), tsApi = chart.timeScale();
      const plot = (get: (pt: (typeof avwap)[0]) => number, col: string, dash: boolean) => {
        ctx.save(); ctx.strokeStyle = col; ctx.lineWidth = dash ? 1 : 2; if (dash) ctx.setLineDash([4, 4]); ctx.beginPath();
        let started = false;
        for (const pt of avwap) { const px = tsApi.timeToCoordinate(pt.time as Time), py = series.priceToCoordinate(get(pt)); if (px !== null && py !== null) { if (!started) { ctx.moveTo(px, py); started = true; } else ctx.lineTo(px, py); } }
        ctx.stroke(); ctx.restore();
      };
      if (avwap.length > 0) { plot((p) => p.vwap, color === "#2962ff" ? "#f59e0b" : color, false); plot((p) => p.upper, withAlpha("#f59e0b", 0.55), true); plot((p) => p.lower, withAlpha("#f59e0b", 0.55), true); }
      drawBadge(ctx, p0.x + 8, p0.y - 12, "AVWAP", "#d97706");
      break;
    }
    case "path":
    case "elliott_wave":
    case "elliott_correction":
    case "elliott_triangle":
    case "elliott_double_combo":
    case "elliott_triple_combo":
    case "harmonic_xabcd":
    case "cypher_pattern":
    case "head_shoulders":
    case "abcd_pattern":
    case "triangle_pattern":
    case "three_drives": {
      if (item.tool_type === "harmonic_xabcd" || item.tool_type === "cypher_pattern") { if (p2) fillTri(ctx, p0, p1, p2, withAlpha(color, 0.14)); if (pts.length >= 5) fillTri(ctx, p2, pts[3], pts[4], withAlpha("#a855f7", 0.16)); }
      else if (item.tool_type === "abcd_pattern") { if (p2) fillTri(ctx, p0, p1, p2, withAlpha(color, 0.14)); if (pts.length >= 4) fillTri(ctx, p1, p2, pts[3], withAlpha("#7c3aed", 0.14)); }
      else if (item.tool_type === "triangle_pattern" && pts.length >= 4) { ctx.fillStyle = withAlpha(color, 0.1); ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p2.x, p2.y); ctx.lineTo(pts[3].x, pts[3].y); ctx.lineTo(p1.x, p1.y); ctx.closePath(); ctx.fill(); }
      else if (item.tool_type === "three_drives") { if (p2) fillTri(ctx, p0, p1, p2, withAlpha(color, 0.1)); if (pts.length >= 5) fillTri(ctx, p2, pts[3], pts[4], withAlpha("#f59e0b", 0.1)); if (pts.length >= 7) fillTri(ctx, pts[4], pts[5], pts[6], withAlpha("#26a69a", 0.12)); }
      strokePoly(ctx, pts);
      if (item.tool_type === "path" && p1) {
        const last = pts[pts.length - 1], prev = pts[pts.length - 2], ang = Math.atan2(last.y - prev.y, last.x - prev.x);
        strokeLine(ctx, last.x, last.y, last.x - 10 * Math.cos(ang - Math.PI / 6), last.y - 10 * Math.sin(ang - Math.PI / 6));
        strokeLine(ctx, last.x, last.y, last.x - 10 * Math.cos(ang + Math.PI / 6), last.y - 10 * Math.sin(ang + Math.PI / 6));
      } else if (item.tool_type === "harmonic_xabcd") {
        const r = computeHarmonicRatios(item.points);
        if (r && pts.length >= 5) { ctx.save(); ctx.setLineDash([3, 3]); ctx.strokeStyle = withAlpha(color, 0.65); strokeLine(ctx, p0.x, p0.y, p2.x, p2.y); strokeLine(ctx, p1.x, p1.y, pts[3].x, pts[3].y); strokeLine(ctx, p0.x, p0.y, pts[4].x, pts[4].y); ctx.restore(); drawBadge(ctx, pts[4].x + 8, pts[4].y, `${r.patternName} (${r.adXa.toFixed(3)})`, "#7c3aed"); }
      } else if (item.tool_type === "cypher_pattern") {
        const r = computeCypherRatios(item.points);
        if (r && pts.length >= 5) { ctx.save(); ctx.setLineDash([3, 3]); ctx.strokeStyle = withAlpha(color, 0.65); strokeLine(ctx, p0.x, p0.y, pts[3].x, pts[3].y); strokeLine(ctx, p1.x, p1.y, pts[3].x, pts[3].y); strokeLine(ctx, p0.x, p0.y, pts[4].x, pts[4].y); ctx.restore(); drawBadge(ctx, pts[4].x + 8, pts[4].y, `Cypher CD/XC=${r.cdXc.toFixed(3)}`, "#0284c7"); }
      } else if (item.tool_type === "head_shoulders" && pts.length >= 5) {
        const dx = pts[4].x - p2.x, dy = pts[4].y - p2.y; ctx.strokeStyle = "#f59e0b"; ctx.setLineDash([5, 4]); strokeLine(ctx, p2.x - dx * 0.4, p2.y - dy * 0.4, pts[4].x + dx * 1.2, pts[4].y + dy * 1.2);
      } else if (item.tool_type === "abcd_pattern" && pts.length >= 4 && item.points.length >= 4) {
        const r = computeAbcdRatios(item.points[0], item.points[1], item.points[2], item.points[3]); drawBadge(ctx, pts[3].x + 8, pts[3].y, `ABCD (${r.bcAb.toFixed(2)} / ${r.cdBc.toFixed(2)})`, "#7c3aed");
      } else if (item.tool_type === "triangle_pattern" && pts.length >= 4) {
        ctx.save(); ctx.setLineDash([5, 3]); ctx.strokeStyle = "#f59e0b"; strokeLine(ctx, p0.x, p0.y, p2.x, p2.y); strokeLine(ctx, p1.x, p1.y, pts[3].x, pts[3].y); ctx.restore();
      } else if (item.tool_type === "elliott_triangle" && pts.length >= 5) {
        ctx.save(); ctx.setLineDash([4, 3]); ctx.strokeStyle = "#38bdf8"; strokeLine(ctx, p1.x, p1.y, pts[3].x, pts[3].y); strokeLine(ctx, p2.x, p2.y, pts[4].x, pts[4].y); ctx.restore();
      }
      const labelSets: Partial<Record<DrawingTool, string[]>> = {
        harmonic_xabcd: ["X", "A", "B", "C", "D"], cypher_pattern: ["X", "A", "B", "C", "D"],
        head_shoulders: ["L.Base", "L.Shldr", "Neck 1", "Head", "Neck 2", "R.Shldr", "R.Base"],
        abcd_pattern: ["A", "B", "C", "D"], triangle_pattern: ["A", "B", "C", "D"],
        three_drives: ["0", "1", "A", "2", "B", "3", "C"],
        elliott_correction: ["0", "A", "B", "C"], elliott_triangle: ["0", "A", "B", "C", "D", "E"],
        elliott_double_combo: ["0", "W", "X", "Y"], elliott_triple_combo: ["0", "W", "X", "Y", "X", "Z"],
      };
      if (item.tool_type === "elliott_wave") pts.forEach((p, idx) => drawBadge(ctx, p.x - 10, p.y - 16, `(${idx})`, color));
      else if (labelSets[item.tool_type]) { const ls = labelSets[item.tool_type]!; pts.forEach((p, idx) => drawBadge(ctx, p.x - 8, p.y - 16, ls[idx] ?? String(idx), "#1e222d")); }
      break;
    }
    case "brush":
    case "highlighter":
      if (p1) {
        const isHi = item.tool_type === "highlighter";
        ctx.strokeStyle = isHi ? withAlpha(item.style.color || "#facc15", 0.35) : color; ctx.lineWidth = isHi ? Math.max(12, item.style.lineWidth || 14) : lw;
        ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.setLineDash([]); ctx.beginPath(); ctx.moveTo(p0.x, p0.y);
        for (let i = 1; i < pts.length - 1; i++) ctx.quadraticCurveTo(pts[i].x, pts[i].y, (pts[i].x + pts[i + 1].x) / 2, (pts[i].y + pts[i + 1].y) / 2);
        ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y); ctx.stroke();
      }
      break;
    case "arrow_up":
    case "arrow_down": {
      const s = item.tool_type === "arrow_up" ? -1 : 1; ctx.fillStyle = item.style.color || (s < 0 ? "#26a69a" : "#ef5350");
      ctx.beginPath(); ctx.moveTo(p0.x, p0.y + s * 12); ctx.lineTo(p0.x + 9, p0.y); ctx.lineTo(p0.x + 3.5, p0.y); ctx.lineTo(p0.x + 3.5, p0.y - s * 10); ctx.lineTo(p0.x - 3.5, p0.y - s * 10); ctx.lineTo(p0.x - 3.5, p0.y); ctx.lineTo(p0.x - 9, p0.y); ctx.closePath(); ctx.fill();
      break;
    }
    case "text_note": drawBadge(ctx, p0.x, p0.y, item.style.text?.trim() || "Double-click or edit above", color); break;
    case "price_label": drawBadge(ctx, p0.x + 8, p0.y, `▸ ${formatPrice(item.points[0].price)}`, color); break;
    case "callout": { const ep = p1 ?? { x: p0.x + 70, y: p0.y - 36 }; ctx.lineWidth = 1.5; strokeLine(ctx, p0.x, p0.y, ep.x, ep.y); drawBadge(ctx, ep.x, ep.y, item.style.text || "Key note", color); break; }
  }
  const freehand = item.tool_type === "brush" || item.tool_type === "highlighter";
  if (item.selected && item.tool_type !== "horizontal_line" && item.tool_type !== "vertical_line") {
    if (!freehand) for (const pt of pts) drawAnchor(ctx, pt.x, pt.y, color);
    else if (pts.length >= 2) { drawAnchor(ctx, p0.x, p0.y, color); drawAnchor(ctx, pts[pts.length - 1].x, pts[pts.length - 1].y, color); }
  }
  ctx.restore();
}
