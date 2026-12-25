import { describe, expect, it } from "vitest";
import type { Bar, DrawingPoint, DrawingTool } from "../../types/market";
import {
  DRAWING_TOOL_LABELS,
  computeAbcdRatios,
  computeAnchoredVWAP,
  computeFRVP,
  computeFibSpiralPoints,
  computeFibTimeZoneOffsets,
  computeHarmonicRatios,
  computeInfoLineMetrics,
  computeMeasureMetrics,
  computePositionMetrics,
  getRequiredPoints,
  snapToBar,
} from "../drawingMath";

function makeSampleBars(): Bar[] {
  return [
    { ts: 1000, open: 100, high: 105, low: 98, close: 103, volume: 1000, session: "regular", trade_date: "2026-12-07" },
    { ts: 1300, open: 103, high: 110, low: 102, close: 108, volume: 3000, session: "regular", trade_date: "2026-12-07" },
    { ts: 1600, open: 108, high: 112, low: 106, close: 107, volume: 1500, session: "regular", trade_date: "2026-12-07" },
    { ts: 1900, open: 107, high: 109, low: 101, close: 102, volume: 2500, session: "regular", trade_date: "2026-12-07" },
  ];
}

describe("drawingMath algorithms", () => {
  it("snaps points in strong and weak magnet modes", () => {
    const bars = makeSampleBars();
    const strongPt = snapToBar(bars, 1310, 109.6, "strong");
    expect(strongPt).toEqual({ time: 1300, price: 110 });

    // weak mode does not snap beyond pixel threshold
    const noSnap = snapToBar(bars, 1310, 109.6, "weak", (p) => 200 - p, 40, 10);
    expect(noSnap).toEqual({ time: 1310, price: 109.6 });

    // weak mode snaps within pixel threshold
    const yesSnap = snapToBar(bars, 1310, 109.6, "weak", (p) => 200 - p, 200 - 109.6, 10);
    expect(yesSnap).toEqual({ time: 1300, price: 110 });
  });

  it("computes FRVP POC and 70% Value Area", () => {
    const bars = makeSampleBars();
    const frvp = computeFRVP(bars, 1000, 1900, 10);
    expect(frvp).not.toBeNull();
    expect(frvp!.bins).toHaveLength(10);
    expect(frvp!.totalVolume).toBeCloseTo(8000, 3);
    expect(frvp!.vahPrice).toBeGreaterThanOrEqual(frvp!.pocPrice);
    expect(frvp!.pocPrice).toBeGreaterThanOrEqual(frvp!.valPrice);
  });

  it("computes Anchored VWAP and standard deviation bands", () => {
    const bars = makeSampleBars();
    const avwap = computeAnchoredVWAP(bars, 1300);
    expect(avwap).toHaveLength(3);
    expect(avwap[0].time).toBe(1300);
    const tp1 = (110 + 102 + 108) / 3;
    expect(avwap[0].vwap).toBeCloseTo(tp1, 5);
    expect(avwap[2].upper).toBeGreaterThanOrEqual(avwap[2].vwap);
    expect(avwap[2].lower).toBeLessThanOrEqual(avwap[2].vwap);
  });

  it("computes long and short position risk-reward metrics", () => {
    const longM = computePositionMetrics("long_position", 100, 115, 95);
    expect(longM.rewardPct).toBeCloseTo(15, 4);
    expect(longM.riskPct).toBeCloseTo(5, 4);
    expect(longM.riskRewardRatio).toBeCloseTo(3, 4);

    const shortM = computePositionMetrics("short_position", 100, 90, 105);
    expect(shortM.rewardPct).toBeCloseTo(10, 4);
    expect(shortM.riskPct).toBeCloseTo(5, 4);
    expect(shortM.riskRewardRatio).toBeCloseTo(2, 4);
  });

  it("identifies Gartley harmonic ratios and measure metrics", () => {
    const gartley: DrawingPoint[] = [
      { time: 100, price: 100 },
      { time: 200, price: 200 },      // XA = 100
      { time: 300, price: 138.2 },    // AB = 61.8 (0.618)
      { time: 400, price: 180 },      // BC = 41.8
      { time: 500, price: 121.4 },    // AD = 78.6 (0.786)
    ];
    const ratios = computeHarmonicRatios(gartley);
    expect(ratios).not.toBeNull();
    expect(ratios!.abXa).toBeCloseTo(0.618, 2);
    expect(ratios!.adXa).toBeCloseTo(0.786, 2);
    expect(ratios!.patternName).toContain("Gartley");

    const bars = makeSampleBars();
    const meas = computeMeasureMetrics(bars, { time: 1000, price: 100 }, { time: 1900, price: 110 });
    expect(meas.priceDiff).toBeCloseTo(10, 4);
    expect(meas.pctChange).toBeCloseTo(10, 4);
    expect(meas.barCount).toBe(4);
    expect(meas.durationLabel).toBe("15m");
  });

  it("M7: supports all 65 drawing labels, Fib time/spiral, ABCD ratios and InfoLine metrics", () => {
    const tools = Object.keys(DRAWING_TOOL_LABELS) as DrawingTool[];
    expect(tools.length).toBe(65);
    for (const tool of tools) {
      expect(DRAWING_TOOL_LABELS[tool].length).toBeGreaterThan(0);
      if (tool !== "crosshair") {
        expect(getRequiredPoints(tool)).not.toBe(0);
      }
    }

    const tz = computeFibTimeZoneOffsets(1000, 1300);
    expect(tz.map((x) => x.ratio)).toEqual([0, 1, 2, 3, 5, 8, 13, 21, 34]);
    expect(tz[4].time).toBe(2500);

    const spiral = computeFibSpiralPoints(100, 100, 50, 0, 60);
    expect(spiral.length).toBeGreaterThan(20);

    const abcd = computeAbcdRatios(
      { time: 1, price: 100 },
      { time: 2, price: 120 },
      { time: 3, price: 107.64 },
      { time: 4, price: 132.36 }
    );
    expect(abcd.bcAb).toBeCloseTo(0.618, 2);
    expect(abcd.cdBc).toBeCloseTo(2.0, 2);

    const bars = makeSampleBars();
    const info = computeInfoLineMetrics(bars, { time: 1000, price: 100 }, { time: 1900, price: 110 }, 100, -100);
    expect(info.angleDeg).toBeCloseTo(45, 1);
    expect(info.barCount).toBe(4);
  });
});
