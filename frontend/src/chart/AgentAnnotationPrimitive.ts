import type {
  IChartApi,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  PrimitivePaneViewZOrder,
  SeriesAttachedParameter,
  SeriesType,
  Time,
} from "lightweight-charts";
import type { AgentAnnotation, AgentAnnotationKind, Bar } from "../types/market";

interface ResolvedBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  fill: string;
  border: string;
  label: string;
  textColor: string;
  dashed?: boolean;
}

interface ResolvedLine {
  x1: number;
  x2: number;
  y: number;
  color: string;
  label: string;
  dashed?: boolean;
  width?: number;
}

interface ResolvedMarker {
  x: number;
  y: number;
  kind: AgentAnnotationKind;
  color: string;
  label: string;
  above: boolean;
}

interface Bundle {
  boxes: ResolvedBox[];
  lines: ResolvedLine[];
  markers: ResolvedMarker[];
}

const EMPTY_BUNDLE = (): Bundle => ({ boxes: [], lines: [], markers: [] });
const toSec = (ts: number) => (ts > 1e12 ? Math.floor(ts / 1000) : Math.floor(ts));

const DEFAULT_COLORS: Record<AgentAnnotationKind, string> = {
  fvg: "#38bdf8",
  order_block: "#a855f7",
  liquidity_sweep: "#f59e0b",
  swing_high: "#ef5350",
  swing_low: "#26a69a",
  poc: "#facc15",
  vah: "#60a5fa",
  val: "#60a5fa",
  rr_box: "#f59e0b",
  scan: "#22d3ee",
  trademuv_alert: "#38bdf8",
  regime: "#a855f7",
  proposal: "#f59e0b",
  approved: "#10b981",
  rejected: "#ef4444",
  error: "#f43f5e",
  evolved: "#eab308",
};

function withAlpha(hex: string, alpha: number): string {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex.trim());
  if (!m) return hex;
  return `rgba(${parseInt(m[1], 16)}, ${parseInt(m[2], 16)}, ${parseInt(m[3], 16)}, ${alpha})`;
}

function findNearestBar(bars: Bar[], targetSec: number): Bar | null {
  if (!bars.length) return null;
  let lo = 0;
  let hi = bars.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (bars[mid].ts < targetSec) lo = mid + 1;
    else hi = mid;
  }
  const cand =
    lo > 0 && Math.abs(bars[lo - 1].ts - targetSec) < Math.abs(bars[lo].ts - targetSec)
      ? bars[lo - 1]
      : bars[lo];
  return cand;
}

class AgentBottomRenderer implements IPrimitivePaneRenderer {
  constructor(private bundle: Bundle) {}
  draw(): void {}
  drawBackground(target: Parameters<NonNullable<IPrimitivePaneRenderer["drawBackground"]>>[0]): void {
    if (!this.bundle.boxes.length) return;
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize: { width } }) => {
      for (const b of this.bundle.boxes) {
        const l = Math.min(b.x1, b.x2);
        const r = Math.max(b.x1, b.x2);
        const t = Math.min(b.y1, b.y2);
        const bt = Math.max(b.y1, b.y2);
        if (r < -40 || l > width + 40) continue;
        const w = Math.max(8, r - l);
        const h = Math.max(3, bt - t);
        ctx.save();
        ctx.fillStyle = b.fill;
        ctx.fillRect(l, t, w, h);
        ctx.strokeStyle = b.border;
        ctx.lineWidth = 1;
        ctx.setLineDash(b.dashed ? [5, 3] : []);
        ctx.strokeRect(l, t, w, h);
        if (b.label) {
          ctx.setLineDash([]);
          ctx.font = "600 10px -apple-system, BlinkMacSystemFont, sans-serif";
          ctx.fillStyle = b.textColor;
          ctx.textAlign = "left";
          ctx.textBaseline = h > 16 ? "top" : "bottom";
          ctx.fillText(b.label, l + 4, h > 16 ? t + 3 : t - 2);
        }
        ctx.restore();
      }
    });
  }
}

class AgentTopRenderer implements IPrimitivePaneRenderer {
  constructor(private bundle: Bundle) {}
  draw(target: Parameters<IPrimitivePaneRenderer["draw"]>[0]): void {
    if (!this.bundle.lines.length && !this.bundle.markers.length) return;
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize: { width, height } }) => {
      for (const ln of this.bundle.lines) {
        ctx.save();
        ctx.strokeStyle = ln.color;
        ctx.lineWidth = ln.width ?? 1.2;
        ctx.setLineDash(ln.dashed ? [5, 4] : []);
        ctx.beginPath();
        ctx.moveTo(ln.x1, ln.y);
        ctx.lineTo(ln.x2, ln.y);
        ctx.stroke();
        if (ln.label) {
          ctx.setLineDash([]);
          ctx.font = "600 10px -apple-system, BlinkMacSystemFont, sans-serif";
          const tw = ctx.measureText(ln.label).width;
          const lx = Math.max(4, Math.min(width - tw - 8, ln.x2 - tw - 6));
          ctx.fillStyle = "rgba(11,13,19,0.78)";
          ctx.fillRect(lx - 3, ln.y - 13, tw + 6, 12);
          ctx.fillStyle = ln.color;
          ctx.textAlign = "left";
          ctx.textBaseline = "bottom";
          ctx.fillText(ln.label, lx, ln.y - 2);
        }
        ctx.restore();
      }

      for (const mk of this.bundle.markers) {
        if (mk.x < -30 || mk.x > width + 30 || mk.y < -30 || mk.y > height + 30) continue;
        ctx.save();
        ctx.fillStyle = mk.color;
        ctx.strokeStyle = mk.color;
        ctx.lineWidth = 1.6;
        const r = 5;
        if (mk.kind === "proposal" || mk.kind === "approved" || mk.kind === "swing_high" || mk.kind === "swing_low") {
          const pointUp = mk.kind === "swing_low" || (!mk.above && mk.kind !== "swing_high");
          ctx.beginPath();
          if (pointUp) {
            ctx.moveTo(mk.x, mk.y - r - 1);
            ctx.lineTo(mk.x - r, mk.y + r);
            ctx.lineTo(mk.x + r, mk.y + r);
          } else {
            ctx.moveTo(mk.x, mk.y + r + 1);
            ctx.lineTo(mk.x - r, mk.y - r);
            ctx.lineTo(mk.x + r, mk.y - r);
          }
          ctx.closePath();
          if (mk.kind === "proposal") ctx.stroke();
          else ctx.fill();
        } else if (mk.kind === "trademuv_alert" || mk.kind === "error") {
          ctx.beginPath();
          ctx.moveTo(mk.x, mk.y - r - 1);
          ctx.lineTo(mk.x + r + 1, mk.y);
          ctx.lineTo(mk.x, mk.y + r + 1);
          ctx.lineTo(mk.x - r - 1, mk.y);
          ctx.closePath();
          ctx.fill();
        } else if (mk.kind === "rejected") {
          const d = r * 0.85;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(mk.x - d, mk.y - d);
          ctx.lineTo(mk.x + d, mk.y + d);
          ctx.moveTo(mk.x + d, mk.y - d);
          ctx.lineTo(mk.x - d, mk.y + d);
          ctx.stroke();
        } else if (mk.kind === "evolved") {
          ctx.beginPath();
          for (let i = 0; i < 6; i++) {
            const ang = (Math.PI / 3) * i - Math.PI / 6;
            const px = mk.x + Math.cos(ang) * (r + 1);
            const py = mk.y + Math.sin(ang) * (r + 1);
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.arc(mk.x, mk.y, mk.kind === "scan" ? 3.5 : 4.5, 0, Math.PI * 2);
          ctx.fill();
        }

        if (mk.label) {
          ctx.font = "600 9.5px -apple-system, BlinkMacSystemFont, sans-serif";
          ctx.fillStyle = mk.color;
          ctx.textAlign = "center";
          ctx.textBaseline = mk.above ? "bottom" : "top";
          ctx.fillText(mk.label, mk.x, mk.above ? mk.y - r - 3 : mk.y + r + 3);
        }
        ctx.restore();
      }
    });
  }
}

class AgentView<T extends "bottom" | "top"> implements IPrimitivePaneView {
  private bundle: Bundle = EMPTY_BUNDLE();
  constructor(private layer: T) {}
  setBundle(b: Bundle) { this.bundle = b; }
  zOrder(): PrimitivePaneViewZOrder { return this.layer; }
  renderer(): IPrimitivePaneRenderer | null {
    if (this.layer === "bottom") return this.bundle.boxes.length ? new AgentBottomRenderer(this.bundle) : null;
    return this.bundle.lines.length || this.bundle.markers.length ? new AgentTopRenderer(this.bundle) : null;
  }
}

export class AgentAnnotationPrimitive implements ISeriesPrimitive<Time> {
  private chart: IChartApi | null = null;
  private series: ISeriesApi<SeriesType, Time> | null = null;
  private requestUpdate: (() => void) | null = null;
  private bottomView = new AgentView("bottom");
  private topView = new AgentView("top");
  private bars: Bar[] = [];
  private symbol = "";
  private annotations: AgentAnnotation[] = [];

  attached(param: SeriesAttachedParameter<Time, SeriesType>): void {
    this.chart = param.chart;
    this.series = param.series;
    this.requestUpdate = param.requestUpdate;
    this.updateAllViews();
  }

  detached(): void {
    this.chart = null;
    this.series = null;
    this.requestUpdate = null;
  }

  setState(bars: Bar[], symbol: string, annotations: AgentAnnotation[]): void {
    this.bars = bars;
    this.symbol = symbol.trim().toUpperCase();
    this.annotations = annotations;
    this.updateAllViews();
    this.requestUpdate?.();
  }

  updateAllViews(): void {
    const bundle = EMPTY_BUNDLE();
    if (!this.chart || !this.series || !this.bars.length || !this.annotations.length) {
      this.bottomView.setBundle(bundle);
      this.topView.setBundle(bundle);
      return;
    }

    const tsApi = this.chart.timeScale();
    const chartWidth = this.chart.chartElement().clientWidth || 1200;
    const rightEdge = Math.max(80, chartWidth - 68);
    const activeSym = this.symbol.toUpperCase();

    const filtered = this.annotations.filter((a) => !a.symbol || a.symbol.trim().toUpperCase() === activeSym);
    const slotAbove = new Map<number, number>();
    const slotBelow = new Map<number, number>();

    for (const ann of filtered) {
      const color = ann.color || DEFAULT_COLORS[ann.kind] || "#38bdf8";
      const tSec = toSec(ann.time);
      const nearest = findNearestBar(this.bars, tSec);
      if (!nearest) continue;
      const x1 = tsApi.timeToCoordinate(nearest.ts as Time);
      if (x1 === null) continue;

      if (ann.kind === "fvg" || ann.kind === "order_block") {
        const hi = ann.high ?? ann.price ?? nearest.high;
        const lo = ann.low ?? ann.price ?? nearest.low;
        const y1 = this.series.priceToCoordinate(hi);
        const y2 = this.series.priceToCoordinate(lo);
        if (y1 === null || y2 === null) continue;
        let x2 = rightEdge;
        if (ann.endTime) {
          const endBar = findNearestBar(this.bars, toSec(ann.endTime));
          const ex = endBar ? tsApi.timeToCoordinate(endBar.ts as Time) : null;
          if (ex !== null) x2 = Math.max(x1 + 24, ex);
        }
        bundle.boxes.push({
          x1, y1, x2, y2,
          fill: withAlpha(color, 0.16),
          border: withAlpha(color, 0.65),
          label: ann.label || (ann.kind === "fvg" ? "FVG" : "OB"),
          textColor: color,
          dashed: ann.kind === "fvg",
        });
      } else if (ann.kind === "rr_box") {
        const entry = ann.entry ?? ann.price;
        if (entry === undefined) continue;
        const x2 = ann.endTime
          ? Math.max(x1 + 40, tsApi.timeToCoordinate((findNearestBar(this.bars, toSec(ann.endTime))?.ts ?? nearest.ts) as Time) ?? rightEdge)
          : Math.min(rightEdge, x1 + 140);
        const ye = this.series.priceToCoordinate(entry);
        if (ye === null) continue;
        bundle.lines.push({ x1, x2, y: ye, color: "#f59e0b", label: ann.label || `Entry ${entry}`, width: 1.4 });
        if (ann.stopLoss !== undefined) {
          const ysl = this.series.priceToCoordinate(ann.stopLoss);
          if (ysl !== null) {
            bundle.boxes.push({
              x1, y1: ye, x2, y2: ysl,
              fill: "rgba(239,68,68,0.16)", border: "rgba(239,68,68,0.7)",
              label: `SL ${ann.stopLoss}`, textColor: "#fca5a5",
            });
          }
        }
        if (ann.takeProfit !== undefined) {
          const ytp = this.series.priceToCoordinate(ann.takeProfit);
          if (ytp !== null) {
            bundle.boxes.push({
              x1, y1: ytp, x2, y2: ye,
              fill: "rgba(16,185,129,0.16)", border: "rgba(16,185,129,0.7)",
              label: `TP ${ann.takeProfit}`, textColor: "#6ee7b7",
            });
          }
        }
      } else if (ann.kind === "poc" || ann.kind === "vah" || ann.kind === "val" || ann.kind === "liquidity_sweep") {
        const price = ann.price ?? (ann.side === "bear" || ann.side === "short" ? nearest.high : nearest.low);
        const y = this.series.priceToCoordinate(price);
        if (y === null) continue;
        bundle.lines.push({
          x1: Math.max(0, x1),
          x2: rightEdge,
          y,
          color,
          label: ann.label || ann.kind.toUpperCase().replace("_", " "),
          dashed: ann.kind !== "poc",
          width: ann.kind === "poc" ? 1.8 : 1.2,
        });
      } else {
        const above =
          ann.kind === "swing_high" ||
          ann.kind === "rejected" ||
          ann.kind === "error" ||
          ann.side === "short" ||
          ann.side === "bear";
        const anchorPrice = ann.price ?? (above ? nearest.high : nearest.low);
        const baseY = this.series.priceToCoordinate(anchorPrice);
        if (baseY === null) continue;
        const map = above ? slotAbove : slotBelow;
        const slot = map.get(nearest.ts) ?? 0;
        map.set(nearest.ts, slot + 1);
        const y = above ? baseY - 12 - slot * 18 : baseY + 12 + slot * 18;
        bundle.markers.push({
          x: x1,
          y,
          kind: ann.kind,
          color,
          label: ann.label ?? "",
          above,
        });
      }
    }

    this.bottomView.setBundle(bundle);
    this.topView.setBundle(bundle);
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return [this.bottomView, this.topView];
  }
}
