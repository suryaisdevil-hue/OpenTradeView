/// <reference types="vite/client" />
import { beforeEach, describe, expect, it, vi } from "vitest";
import pineSource from "../../../../scripts/gex_option_walls.pine?raw";
import type { Bar, GexLevelsResponse } from "../../types/market";
import {
  clearGexPineCache,
  fetchGexLevelsCached,
  injectOpenViewGexData,
  needsOpenViewGexData,
} from "../pineGexBridge";
import { extractPineInputs, runPineScript } from "../pineRunner";

function makeBars(count = 40, basePrice = 700): Bar[] {
  const baseTs = 1730000000;
  const bars: Bar[] = [];
  for (let i = 0; i < count; i++) {
    const o = basePrice + Math.sin(i / 4) * 2;
    const c = o + Math.cos(i / 3) * 1.2;
    bars.push({
      ts: baseTs + i * 300,
      open: o,
      high: Math.max(o, c) + 0.8,
      low: Math.min(o, c) - 0.8,
      close: c,
      volume: 10000 + i * 50,
      session: "regular",
      trade_date: "2026-12-14",
    });
  }
  return bars;
}

const SPY_GEX_SAMPLE: GexLevelsResponse = {
  symbol: "SPY",
  resolved_symbol: "SPY",
  supported: true,
  updated_at: 1734180000,
  spot: 710.37,
  spot_source: "cash",
  futures_symbol: null,
  expirations: ["2026-12-18"],
  call_wall: 715.0,
  put_wall: 700.0,
  gamma_flip: 705.25,
  net_gex_m: 12.4,
  regime: "POSITIVE_GAMMA",
  put_call_oi_ratio: 1.18,
  strikes: [
    { strike: 715, call_oi: 50000, put_oi: 5000, call_gex_m: 8.2, put_gex_m: -0.4, net_gex_m: 7.8 },
    { strike: 710, call_oi: 40000, put_oi: 20000, call_gex_m: 6.1, put_gex_m: -1.9, net_gex_m: 4.2 },
    { strike: 700, call_oi: 4000, put_oi: 60000, call_gex_m: 0.3, put_gex_m: -6.5, net_gex_m: -6.2 },
  ],
  note: "Estimated from nearest 3 SPY expirations",
};

describe("Pine-GEX live data bridge & .pine execution", () => {
  beforeEach(() => {
    clearGexPineCache();
  });

  it("needsOpenViewGexData / injectOpenViewGexData / fetchGexLevelsCached work properly", async () => {
    expect(needsOpenViewGexData(pineSource)).toBe(true);
    expect(needsOpenViewGexData('//@version=5\nindicator("Plain")')).toBe(false);

    const injected = injectOpenViewGexData(pineSource, {
      ...SPY_GEX_SAMPLE,
      note: 'quote "test"\nline2 \\ tail',
    });
    expect(injected).toContain("bool gexSupported = true");
    expect(injected).toContain("float gexCallWall = 715");
    expect(injected).toContain('string gexNote = "quote \\"test\\" line2 \\\\ tail"');
    expect(injected).toContain('string gexS0 = "715"');
    expect(injected).toContain("float gexV0 = 7.8");

    const nullInjected = injectOpenViewGexData(pineSource, null);
    expect(nullInjected).toContain("bool gexSupported = false");
    expect(nullInjected).toContain("float gexCallWall = na");

    const fetcher = vi.fn().mockResolvedValue(SPY_GEX_SAMPLE);
    const a = await fetchGexLevelsCached("spy", fetcher, 60_000);
    const b = await fetchGexLevelsCached("SPY", fetcher, 60_000);
    expect(a?.call_wall).toBe(715);
    expect(b?.call_wall).toBe(715);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("gex_option_walls.pine runs cleanly with injected SPY GEX data and outputs 3 plots + HUD table", async () => {
    const metas = extractPineInputs(pineSource);
    expect(metas.length).toBe(10);
    const byVar = new Map(metas.map((m) => [m.varId, m]));
    expect(byVar.get("showCallWall")?.title).toBe("显示 Call 墙 · 阻力位");
    expect(byVar.get("showCallWall")?.group).toBe("关键位与手动覆盖");
    expect(byVar.get("showGammaFlip")?.title).toBe("显示 Gamma Flip · 多空分界");
    expect(byVar.get("showGammaFlip")?.group).toBe("关键位与手动覆盖");
    expect(byVar.get("showPutWall")?.title).toBe("显示 Put 墙 · 支撑位");
    expect(byVar.get("showPutWall")?.group).toBe("关键位与手动覆盖");

    const injected = injectOpenViewGexData(pineSource, SPY_GEX_SAMPLE);
    const res = await runPineScript(injected, makeBars(), "SPY", "5m");

    expect(res.shortTitle).toBe("GEX");
    expect(res.overlay).toBe(true);
    expect(res.plots.length).toBe(3);

    const plotByTitle = new Map(res.plots.map((p) => [p.title, p]));
    expect(plotByTitle.get("Call墙")?.data.at(-1)?.value).toBe(715);
    expect(plotByTitle.get("G-Flip")?.data.at(-1)?.value).toBe(705.25);
    expect(plotByTitle.get("Put墙")?.data.at(-1)?.value).toBe(700);
    expect(plotByTitle.get("Call墙")?.lineStyle).toBe("dashed");
    expect(plotByTitle.get("G-Flip")?.lineStyle).toBe("dotted");

    expect(res.tables.length).toBe(1);
    const flatText = res.tables[0].cells.flat().map((c) => c.text).join(" | ");
    expect(flatText).toContain("GEX");
    expect(flatText).toContain("+Gamma");
    expect(flatText).toContain("715");
    expect(flatText).toContain("705.25");
    expect(flatText).toContain("700");
  });

  it("gex_option_walls.pine gracefully shows unsupported message for BTC-USD", async () => {
    const unsupported: GexLevelsResponse = {
      symbol: "BTC-USD",
      resolved_symbol: "BTC-USD",
      supported: false,
      updated_at: 1734180000,
      spot: null,
      spot_source: "unavailable",
      futures_symbol: null,
      expirations: [],
      call_wall: null,
      put_wall: null,
      gamma_flip: null,
      net_gex_m: 0,
      regime: "NEUTRAL",
      put_call_oi_ratio: null,
      strikes: [],
      note: "US equities and ETF options GEX only",
    };
    const injected = injectOpenViewGexData(pineSource, unsupported);
    const res = await runPineScript(injected, makeBars(), "BTC-USD", "5m");

    expect(res.plots.length).toBe(0);
    expect(res.tables.length).toBe(1);
    const flatText = res.tables[0].cells.flat().map((c) => c.text).join(" | ");
    expect(flatText).toContain("无美股期权链");
    expect(flatText).toContain("US equities and ETF options GEX only");
  });

  it("gex_option_walls.pine supports manual level overrides when autoFetch is disabled", async () => {
    const res = await runPineScript(pineSource, makeBars(), "AAPL", "5m", {
      inputs: {
        "自动拉取实时期权链 GEX": false,
        "手动 Call 墙价格": 240,
        "手动 G-Flip 价格": 230,
        "手动 Put 墙价格": 220,
      },
    });

    expect(res.plots.length).toBe(3);
    const plotByTitle = new Map(res.plots.map((p) => [p.title, p]));
    expect(plotByTitle.get("Call墙")?.data.at(-1)?.value).toBe(240);
    expect(plotByTitle.get("G-Flip")?.data.at(-1)?.value).toBe(230);
    expect(plotByTitle.get("Put墙")?.data.at(-1)?.value).toBe(220);
    expect(res.tables.length).toBe(1);
    const flatText = res.tables[0].cells.flat().map((c) => c.text).join(" | ");
    expect(flatText).toContain("手动价位覆盖");
  });
});
