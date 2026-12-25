import { describe, expect, it } from "vitest";
import type { Bar, IndicatorKind } from "../../types/market";
import { toKagiPoints, toLineBreakBars, toPointFigureColumns, toRangeBars, toRenkoBars } from "../chartTransforms";
import { computeCypherRatios, DRAWING_TOOL_LABELS, generateGhostBars, getRequiredPoints } from "../drawingMath";
import { computeIndicatorOutputs } from "../extendedIndicators";
import { INDICATOR_CATALOG, INDICATOR_TEMPLATES } from "../indicatorCatalog";

function sampleBars(count = 160): Bar[] {
  const out: Bar[] = [];
  let price = 100;
  for (let i = 0; i < count; i++) {
    const wave = Math.sin(i * 0.25) * 2.4 + Math.cos(i * 0.11) * 1.1;
    const open = price;
    const close = Math.max(20, price + wave + (i % 3 === 0 ? 0.6 : -0.3));
    const high = Math.max(open, close) + 1.2;
    const low = Math.min(open, close) - 1.1;
    out.push({
      ts: 1700000000 + i * 300,
      open, high, low, close,
      volume: 1000 + (i % 7) * 350,
      session: "regular",
      trade_date: i < 80 ? "2024-01-02" : "2024-01-03",
    });
    price = close;
  }
  return out;
}

describe("TradingView parity: drawings, 21 chart styles, and 42 indicators", () => {
  it("registers all 15 new pattern/wave/cycle/forecast/volume drawing tools accurately", () => {
    const newTools = [
      "cypher_pattern", "triangle_pattern", "three_drives",
      "elliott_correction", "elliott_triangle", "elliott_double_combo", "elliott_triple_combo",
      "cyclic_lines", "time_cycles", "sine_line",
      "forecast", "bars_pattern", "ghost_feed", "projection", "anchored_vp",
    ] as const;

    for (const t of newTools) {
      expect(DRAWING_TOOL_LABELS[t]).toBeTruthy();
      expect(getRequiredPoints(t)).toBeGreaterThanOrEqual(1);
    }

    const cypher = computeCypherRatios([
      { time: 1, price: 100 }, { time: 2, price: 120 }, { time: 3, price: 110 },
      { time: 4, price: 126 }, { time: 5, price: 106 },
    ]);
    expect(cypher).not.toBeNull();
    expect(cypher!.abXa).toBeCloseTo(0.5, 4);
    expect(cypher!.xcXa).toBeCloseTo(1.3, 4);

    const bars = sampleBars(40);
    const ghost = generateGhostBars(bars, { time: bars[10].ts, price: 100 }, { time: bars[30].ts, price: 115 });
    expect(ghost.length).toBeGreaterThanOrEqual(8);
    expect(ghost[ghost.length - 1].close).toBeCloseTo(115, 4);
  });

  it("produces strictly increasing timestamps for 5 advanced chart styles", () => {
    const bars = sampleBars(150);
    const renko = toRenkoBars(bars);
    const lb = toLineBreakBars(bars);
    const kagi = toKagiPoints(bars);
    const pf = toPointFigureColumns(bars);
    const rng = toRangeBars(bars);

    expect(renko.length).toBeGreaterThan(0);
    expect(lb.length).toBeGreaterThan(0);
    expect(kagi.length).toBeGreaterThan(0);
    expect(pf.length).toBeGreaterThan(0);
    expect(rng.length).toBeGreaterThan(0);

    const checkMono = (tsArr: number[]) => {
      for (let i = 1; i < tsArr.length; i++) expect(tsArr[i]).toBeGreaterThan(tsArr[i - 1]);
    };
    checkMono(renko.map((b) => b.ts));
    checkMono(lb.map((b) => b.ts));
    checkMono(kagi.map((k) => k.time));
    checkMono(pf.map((c) => c.ts));
    checkMono(rng.map((b) => b.ts));
  });

  it("covers 42 indicators with finite valid output for all 33 extended indicators", () => {
    expect(INDICATOR_CATALOG.length).toBe(42);
    const bars = sampleBars(160);
    const core = new Set<IndicatorKind>(["MA", "EMA", "BOLL", "VWAP", "VOL", "MACD", "RSI", "KDJ", "ATR"]);
    const extended = INDICATOR_CATALOG.filter((it) => !core.has(it.kind));
    expect(extended.length).toBe(33);

    for (const meta of extended) {
      const tpl = INDICATOR_TEMPLATES[meta.kind];
      const outputs = computeIndicatorOutputs(
        { id: `test-${meta.kind}`, kind: meta.kind, name: tpl.name, pane: tpl.pane, visible: true, params: { ...tpl.params } },
        bars
      );
      expect(outputs.length, `indicator ${meta.kind} produced no output`).toBeGreaterThan(0);
      for (const line of outputs) {
        expect(line.data.length, `${meta.kind}:${line.label} empty`).toBeGreaterThan(0);
        for (const pt of line.data) {
          expect(Number.isFinite(pt.value), `${meta.kind}:${line.label} non-finite`).toBe(true);
        }
      }
    }
  });
});
