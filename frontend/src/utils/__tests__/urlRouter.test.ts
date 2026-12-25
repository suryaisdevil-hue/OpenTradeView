import { describe, expect, it } from "vitest";
import type { Quote } from "../../types/market";
import { buildDocumentTitle, buildRouteUrl, parseUrlToRoute } from "../urlRouter";

describe("History API router utilities (urlRouter)", () => {
  it("parseUrlToRoute parses chart, heatmap, quant, and encoded ticker symbols", () => {
    expect(parseUrlToRoute("/", "")).toEqual({ hasExplicitRoute: false });

    expect(parseUrlToRoute("/heatmap", "?overview=1")).toEqual({
      hasExplicitRoute: true,
      view: "heatmap",
      overview: true,
    });
    expect(parseUrlToRoute("/heatmap/", "")).toEqual({
      hasExplicitRoute: true,
      view: "heatmap",
      overview: false,
    });
    expect(parseUrlToRoute("/quant", "")).toEqual({
      hasExplicitRoute: true,
      view: "quant",
    });

    expect(parseUrlToRoute("/chart/NVDA", "?tf=15m&session=rth&overview=1&split=4")).toEqual({
      hasExplicitRoute: true,
      view: "chart",
      symbol: "NVDA",
      interval: "15m",
      sessionMode: "rth",
      overview: true,
      splitMode: "4",
    });

    expect(parseUrlToRoute("/chart/GC%3DF", "?tf=1h")).toEqual({
      hasExplicitRoute: true,
      view: "chart",
      symbol: "GC=F",
      interval: "1h",
    });
    expect(parseUrlToRoute("/chart/%5EGSPC", "?tf=invalid&split=bad&session=xxx")).toEqual({
      hasExplicitRoute: true,
      view: "chart",
      symbol: "^GSPC",
    });
  });

  it("buildRouteUrl keeps only non-default params and encodes special symbols", () => {
    expect(
      buildRouteUrl({
        view: "chart",
        symbol: "AAPL",
        interval: "5m",
        sessionMode: "eth",
        overview: false,
        splitMode: "1",
      })
    ).toBe("/chart/AAPL?tf=5m");

    expect(
      buildRouteUrl({
        view: "chart",
        symbol: "BTC-USD",
        interval: "15m",
        sessionMode: "rth",
        overview: true,
        splitMode: "2h",
      })
    ).toBe("/chart/BTC-USD?tf=15m&session=rth&overview=1&split=2h");

    expect(
      buildRouteUrl({
        view: "chart",
        symbol: "^GSPC",
        interval: "1d",
        sessionMode: "eth",
        overview: false,
        splitMode: "1",
      })
    ).toBe("/chart/%5EGSPC?tf=1d");

    expect(
      buildRouteUrl({
        view: "heatmap",
        symbol: "AAPL",
        interval: "5m",
        sessionMode: "eth",
        overview: false,
        splitMode: "1",
      })
    ).toBe("/heatmap");

    expect(
      buildRouteUrl({
        view: "heatmap",
        symbol: "AAPL",
        interval: "5m",
        sessionMode: "eth",
        overview: true,
        splitMode: "1",
      })
    ).toBe("/heatmap?overview=1");

    expect(
      buildRouteUrl({
        view: "quant",
        symbol: "AAPL",
        interval: "5m",
        sessionMode: "eth",
        overview: false,
        splitMode: "1",
      })
    ).toBe("/quant");
  });

  it("buildDocumentTitle builds dynamic tab titles from view and live quote", () => {
    expect(
      buildDocumentTitle({
        view: "heatmap",
        symbol: "AAPL",
        interval: "5m",
        sessionMode: "eth",
        overview: false,
        splitMode: "1",
      })
    ).toBe("Market Heatmap · OpenTradeView");

    expect(
      buildDocumentTitle({
        view: "quant",
        symbol: "AAPL",
        interval: "5m",
        sessionMode: "eth",
        overview: false,
        splitMode: "1",
      })
    ).toBe("Quant Console · OpenTradeView");

    const q: Quote = {
      symbol: "NVDA",
      name: "NVIDIA",
      price: 126.23,
      prev_close: 125.0,
      change: 1.23,
      change_percent: 0.98,
      market_type: "us_equity",
      session: "regular",
      session_label: "Regular",
      currency: "USD",
      updated_at: 1764700000,
    };
    expect(
      buildDocumentTitle(
        {
          view: "chart",
          symbol: "NVDA",
          interval: "15m",
          sessionMode: "eth",
          overview: false,
          splitMode: "1",
        },
        q
      )
    ).toBe("NVDA 126.23 (+0.98%) · 15m · OpenTradeView");

    expect(
      buildDocumentTitle(
        {
          view: "chart",
          symbol: "AAPL",
          interval: "5m",
          sessionMode: "eth",
          overview: false,
          splitMode: "1",
        },
        q
      )
    ).toBe("AAPL · 5m · OpenTradeView");
  });
});
