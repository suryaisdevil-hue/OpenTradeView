import { describe, expect, it } from "vitest";
import type { Bar } from "../../types/market";
import {
  aggregateBarsByMinutes,
  extractPineInputs,
  formatPineError,
  mapPineTimeframeToOpenView,
  runPineScript,
} from "../pineRunner";

function makeSyntheticBars(count = 120, stepSec = 3600): Bar[] {
  const base = 1700000000;
  const out: Bar[] = [];
  let p = 150;
  for (let i = 0; i < count; i++) {
    const o = p;
    const delta = Math.sin(i / 6) * 2.8 + Math.cos(i / 13) * 1.4;
    const c = Math.max(40, o + delta);
    p = c;
    out.push({
      ts: base + i * stepSec,
      open: o,
      high: Math.max(o, c) + 1.5,
      low: Math.min(o, c) - 1.5,
      close: c,
      volume: 10000 + (i % 7) * 2000,
      session: "regular",
      trade_date: "2024-01-01",
    });
  }
  return out;
}

describe("PineTS script runner (M4 + M6)", () => {
  it("executes Pine v5 indicator and emits overlay plots", async () => {
    const bars = makeSyntheticBars(60, 86400);
    const code = `
//@version=5
indicator("Dual EMA", overlay=true)
e1 = ta.ema(close, 5)
e2 = ta.ema(close, 15)
plot(e1, title="EMA5", color=color.orange)
plot(e2, title="EMA15", color=color.blue)
`;
    const res = await runPineScript(code, bars, "AAPL", "1d");
    expect(res.plots.length).toBe(2);
    expect(res.plots[0].pane).toBe("main");
    expect(res.plots[0].data.length).toBeGreaterThan(40);
    expect(Number(res.plots[0].data[0].time)).toBeLessThan(2e10);
  });

  it("executes Pine v5 strategy and produces trade markers and metrics", async () => {
    const bars = makeSyntheticBars(80, 86400);
    const code = `
//@version=5
strategy("SMA Cross", overlay=true, initial_capital=100000, default_qty_type=strategy.percent_of_equity, default_qty_value=95)
fast = ta.sma(close, 5)
slow = ta.sma(close, 15)
plot(fast, title="Fast")
plot(slow, title="Slow")
if ta.crossover(fast, slow)
    strategy.entry("Long", strategy.long)
if ta.crossunder(fast, slow)
    strategy.close("Long")
`;
    const res = await runPineScript(code, bars, "AAPL", "1d");
    expect(res.metrics).not.toBeNull();
    expect(res.trades.length).toBeGreaterThanOrEqual(1);
    expect(res.markers.length).toBeGreaterThanOrEqual(2);
    expect(res.equityCurve.length).toBe(80);
  });

  it("M6: parses grouped input.*, request.security HTF data, drawing objects, and 9-grid tables", async () => {
    const bars1h = makeSyntheticBars(160, 3600);
    const bars4h = aggregateBarsByMinutes(bars1h, 240);

    const code = `//@version=6
indicator("M6 Full Test", shorttitle="M6TEST", overlay=true)
string GRP_A = "Engine"
int fastLen = input.int(10, "Fast EMA", minval=2, maxval=100, group=GRP_A, tooltip="Fast length")
string dashMode = input.string("Both", "Dashboard Mode", options=["Chart Anchored", "Fixed Table", "Both"], group="Dashboard")
bool showFill = input.bool(true, "Show Fill", group="Visual")

f = ta.ema(close, fastLen)
s = ta.ema(close, 30)
htfClose = request.security(syminfo.tickerid, "240", close[1], barmerge.gaps_off, barmerge.lookahead_off)

p1 = plot(f, "Fast", color=color.aqua)
p2 = plot(s, "Slow", color=color.orange)
fill(p1, p2, color=color.new(color.teal, 82), title="Ribbon Fill")
plot(f > s ? f : na, "Cond Line", style=plot.style_linebr, color=color.lime)
plot(htfClose, "HTF Close", display=display.data_window)

bgcolor(f > s ? color.new(color.green, 90) : na)
barcolor(f > s ? color.new(color.green, 10) : color.new(color.red, 10))
plotshape(ta.crossover(f, s), title="Bull", style=shape.triangleup, location=location.belowbar, color=color.green, text="BUY")
plotchar(bar_index == 50, title="Star", char="★", location=location.abovebar, color=color.yellow)

if bar_index == 80
    line.new(40, low[1], 80, high, color=color.blue, width=2, style=line.style_dashed)
    box.new(60, high + 1, 75, low - 1, border_color=color.red, bgcolor=color.new(color.red, 85), text="Zone")
    label.new(80, high + 2, "Peak", style=label.style_label_down, color=color.red, textcolor=color.white)

var table hud = table.new(position.top_right, 2, 2, bgcolor=color.new(#0F172A, 10), border_width=1)
if barstate.islast and dashMode == "Both"
    table.cell(hud, 0, 0, "HUD", text_color=color.white)
    table.cell(hud, 1, 0, str.tostring(math.round(htfClose)), text_color=color.lime)
    table.cell(hud, 0, 1, "MODE", text_color=color.gray)
    table.cell(hud, 1, 1, dashMode, text_color=color.aqua)
`;

    const metas = extractPineInputs(code);
    expect(metas.length).toBe(3);
    expect(metas[0].group).toBe("Engine");
    expect(metas[0].tooltip).toBe("Fast length");
    expect(metas[1].options).toEqual(["Chart Anchored", "Fixed Table", "Both"]);

    let fetchCount = 0;
    const res = await runPineScript(code, bars1h, "AAPL", "1h", {
      inputs: { "Fast EMA": 14, "Dashboard Mode": "Both" },
      fetchBars: async (_sym, iv) => {
        fetchCount++;
        if (iv === "4h") return bars4h;
        return bars1h;
      },
    });

    expect(fetchCount).toBeGreaterThanOrEqual(1);
    expect(res.shortTitle).toBe("M6TEST");
    expect(res.overlay).toBe(true);
    expect(res.fills.length).toBe(1);
    expect(res.bgcolors.length).toBeGreaterThan(0);
    expect(res.barcolors.length).toBe(160);
    expect(res.shapes.some((sh) => sh.char === "★")).toBe(true);
    expect(res.lines.length).toBe(1);
    expect(res.boxes.length).toBe(1);
    expect(res.labels.length).toBe(1);
    expect(res.tables.length).toBe(1);
    expect(res.tables[0].cells[0][1].text).not.toBe("NaN");

    const condLine = res.plots.find((p) => p.title === "Cond Line");
    expect(condLine?.style).toBe("linebr");
    expect(condLine?.data.some((d) => d.value === null)).toBe(true);

    const htfPlot = res.plots.find((p) => p.title === "HTF Close");
    expect(htfPlot?.display).toBe("data_window");
  });

  it("M6: extracts exact line number in error diagnostics and maps timeframes", () => {
    expect(mapPineTimeframeToOpenView("240")).toEqual({ interval: "4h", minutes: 240 });
    expect(mapPineTimeframeToOpenView("D")).toEqual({ interval: "1d", minutes: 1440 });
    const badCode = `//@version=5\nindicator("Err")\nx = unknown_fn(close`;
    const errInfo = formatPineError(new Error("Syntax error at line 3"), badCode);
    expect(errInfo.line).toBe(3);
    expect(errInfo.message).toContain("Line 3");
    expect(errInfo.snippet).toContain("unknown_fn");
  });
});
