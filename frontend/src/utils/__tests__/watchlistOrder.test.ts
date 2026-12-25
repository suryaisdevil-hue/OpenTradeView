import { describe, expect, it } from "vitest";
import type { Quote, WatchlistItem } from "../../types/market";
import {
  moveSymbolByStep,
  moveSymbolRelative,
  reorderSubsetInWatchlist,
  sortWatchlistByQuotes,
} from "../watchlistOrder";

function makeQuote(symbol: string, change: number | null, change_percent: number | null): Quote {
  return {
    symbol,
    name: symbol,
    price: 100,
    prev_close: 100,
    change,
    change_percent,
    market_type: "us_equity",
    session: "regular",
    session_label: "Regular",
    currency: "USD",
    updated_at: 1700000000,
  };
}

function makeItem(symbol: string, group_id: string, sort_order: number): WatchlistItem {
  return {
    symbol,
    name: symbol,
    category: group_id,
    sort_order,
    added_at: 1700000000 + sort_order,
    group_id,
    flag_color: null,
  };
}

describe("watchlistOrder", () => {
  const sample: WatchlistItem[] = [
    makeItem("QQQ", "g1", 0),
    makeItem("NVDA", "g2", 1),
    makeItem("SPY", "g1", 2),
    makeItem("TSLA", "g2", 3),
    makeItem("SOXL", "g1", 4),
  ];

  it("reorders only within the active group subset without shifting other groups", () => {
    const g1Visible = ["QQQ", "SPY", "SOXL"];

    // Drag up: place SOXL before QQQ
    const movedUp = moveSymbolRelative(sample, g1Visible, "SOXL", "QQQ", "before");
    expect(movedUp.map((w) => w.symbol)).toEqual(["SOXL", "NVDA", "QQQ", "TSLA", "SPY"]);
    expect(movedUp.map((w) => w.sort_order)).toEqual([0, 1, 2, 3, 4]);

    // Drag down: place QQQ after SOXL
    const movedDown = moveSymbolRelative(sample, g1Visible, "QQQ", "SOXL", "after");
    expect(movedDown.map((w) => w.symbol)).toEqual(["SPY", "NVDA", "SOXL", "TSLA", "QQQ"]);

    // Dropping onto self returns the original array reference
    expect(moveSymbolRelative(sample, g1Visible, "QQQ", "QQQ", "before")).toBe(sample);
    expect(moveSymbolRelative(sample, g1Visible, "QQQ", "SPY", "before")).toBe(sample);
  });

  it("supports top, up, and down step moves respecting list boundaries", () => {
    const g1Visible = ["QQQ", "SPY", "SOXL"];

    const upRes = moveSymbolByStep(sample, g1Visible, "SOXL", "up");
    expect(upRes.filter((w) => w.group_id === "g1").map((w) => w.symbol)).toEqual(["QQQ", "SOXL", "SPY"]);

    const downRes = moveSymbolByStep(sample, g1Visible, "QQQ", "down");
    expect(downRes.filter((w) => w.group_id === "g1").map((w) => w.symbol)).toEqual(["SPY", "QQQ", "SOXL"]);

    const topRes = moveSymbolByStep(sample, g1Visible, "SOXL", "top");
    expect(topRes.filter((w) => w.group_id === "g1").map((w) => w.symbol)).toEqual(["SOXL", "QQQ", "SPY"]);
    expect(topRes.filter((w) => w.group_id === "g2").map((w) => w.symbol)).toEqual(["NVDA", "TSLA"]);

    // Moving first item up/top or last item down stays within bounds
    expect(moveSymbolByStep(sample, g1Visible, "QQQ", "up")).toBe(sample);
    expect(moveSymbolByStep(sample, g1Visible, "QQQ", "top")).toBe(sample);
    expect(moveSymbolByStep(sample, g1Visible, "SOXL", "down")).toBe(sample);
  });

  it("returns original array safely for invalid subset arguments", () => {
    expect(reorderSubsetInWatchlist(sample, ["QQQ"], ["QQQ", "SPY"])).toBe(sample);
    expect(reorderSubsetInWatchlist(sample, [], [])).toBe(sample);
  });

  it("sorts by % change and change amount without mutating input, placing unquoted items last", () => {
    const quotes: Record<string, Quote> = {
      QQQ: makeQuote("QQQ", 8.1, 1.21),
      NVDA: makeQuote("NVDA", -2.5, -1.5),
      SPY: makeQuote("SPY", 0.5, 0.08),
      SOXL: makeQuote("SOXL", 6.26, 14.87),
      // TSLA intentionally lacks a quote
    };

    expect(sortWatchlistByQuotes(sample, quotes, "manual")).toBe(sample);

    const byPctDesc = sortWatchlistByQuotes(sample, quotes, "change_percent_desc");
    expect(byPctDesc.map((w) => w.symbol)).toEqual(["SOXL", "QQQ", "SPY", "NVDA", "TSLA"]);

    const byPctAsc = sortWatchlistByQuotes(sample, quotes, "change_percent_asc");
    expect(byPctAsc.map((w) => w.symbol)).toEqual(["NVDA", "SPY", "QQQ", "SOXL", "TSLA"]);

    const byChgDesc = sortWatchlistByQuotes(sample, quotes, "change_desc");
    expect(byChgDesc.map((w) => w.symbol)).toEqual(["QQQ", "SOXL", "SPY", "NVDA", "TSLA"]);

    const byChgAsc = sortWatchlistByQuotes(sample, quotes, "change_asc");
    expect(byChgAsc.map((w) => w.symbol)).toEqual(["NVDA", "SPY", "SOXL", "QQQ", "TSLA"]);

    // Confirm original array order is untouched
    expect(sample.map((w) => w.symbol)).toEqual(["QQQ", "NVDA", "SPY", "TSLA", "SOXL"]);
  });
});
