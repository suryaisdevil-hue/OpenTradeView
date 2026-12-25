import { describe, expect, it } from "vitest";
import type { Bar } from "../../types/market";
import {
  closeReplayPosition,
  computeReplayStats,
  createInitialReplayAccount,
  evaluateBarStopTake,
  openReplayPosition,
  sliceReplayBars,
} from "../replayEngine";

function makeReplayBars(): Bar[] {
  return [
    { ts: 1000, open: 100, high: 102, low: 99, close: 100, volume: 1000, session: "regular", trade_date: "2026-12-07" },
    { ts: 1300, open: 100, high: 106, low: 99.5, close: 105, volume: 1200, session: "regular", trade_date: "2026-12-07" },
    { ts: 1600, open: 105, high: 107, low: 97, close: 98, volume: 1500, session: "regular", trade_date: "2026-12-07" },
    { ts: 1900, open: 98, high: 100, low: 92, close: 94, volume: 1400, session: "regular", trade_date: "2026-12-07" },
  ];
}

describe("replayEngine", () => {
  it("strictly slices bars with zero future leakage", () => {
    const all = makeReplayBars();
    expect(sliceReplayBars(all, 1).map((b) => b.ts)).toEqual([1000, 1300]);
    expect(sliceReplayBars(all, -1)).toEqual([]);
    expect(sliceReplayBars(all, 999)).toHaveLength(4);
  });

  it("handles long TP trigger and short manual close with accurate stats", () => {
    const bars = makeReplayBars();
    let acc = createInitialReplayAccount(10000);

    // Open long 10 shares at bar[0] (close=100), SL 3% (97), TP 5% (105)
    acc = openReplayPosition(acc, "long", 10, bars[0], 3, 5);
    expect(acc.position?.takeProfit).toBeCloseTo(105, 5);
    expect(acc.position?.stopLoss).toBeCloseTo(97, 5);

    // Stepping to bar[1] (high=106 >= 105) triggers TP for +50
    acc = evaluateBarStopTake(acc, bars[1]);
    expect(acc.position).toBeNull();
    expect(acc.balance).toBeCloseTo(10050, 4);
    expect(acc.trades[0].reason).toBe("tp");

    // Reverse short 10 at bar[2] (close=98), close manually at bar[3] (94) for +40
    acc = openReplayPosition(acc, "short", 10, bars[2], 5, 10);
    acc = closeReplayPosition(acc, bars[3], bars[3].close, "manual");
    expect(acc.balance).toBeCloseTo(10090, 4);

    const stats = computeReplayStats(acc, bars[3].close);
    expect(stats.totalTrades).toBe(2);
    expect(stats.winRate).toBe(100);
    expect(stats.realizedPnl).toBeCloseTo(90, 4);
  });

  it("triggers stop loss conservatively before take profit on same bar", () => {
    const bars = makeReplayBars();
    let acc = createInitialReplayAccount(10000);
    acc = openReplayPosition(acc, "long", 10, bars[1], 5, 1); // close=105, sl=99.75, tp=106.05
    // bar[2] hits both low=97 <= 99.75 and high=107 >= 106.05 -> conservatively trigger SL first
    acc = evaluateBarStopTake(acc, bars[2]);
    expect(acc.position).toBeNull();
    expect(acc.trades[0].reason).toBe("sl");
    expect(acc.trades[0].pnl).toBeLessThan(0);
  });
});
