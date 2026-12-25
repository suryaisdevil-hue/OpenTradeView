import { describe, expect, it } from "vitest";
import { PINE_LINE_BREAK_COLOR, toPineSeriesPoints } from "../pineSeriesPoints";

describe("toPineSeriesPoints", () => {
  it("sets transparent color on the last valid point before a null gap for style=linebr", () => {
    const pts = [
      { time: 1, value: 91 },
      { time: 2, value: 93 },
      { time: 3, value: null },
      { time: 4, value: null },
      { time: 5, value: 92 }, // isolated single point
      { time: 6, value: null },
      { time: 7, value: 94 },
      { time: 8, value: 95 },
    ];
    expect(toPineSeriesPoints("linebr", pts)).toEqual([
      { time: 1, value: 91 },
      { time: 2, value: 93, color: PINE_LINE_BREAK_COLOR },
      { time: 3 },
      { time: 4 },
      { time: 5, value: 92, color: PINE_LINE_BREAK_COLOR },
      { time: 6 },
      { time: 7, value: 94 },
      { time: 8, value: 95 },
    ]);
  });

  it("filters out null points for style=circles/cross", () => {
    const pts = [
      { time: 1, value: null },
      { time: 2, value: 87 },
      { time: 3, value: null },
    ];
    expect(toPineSeriesPoints("circles", pts)).toEqual([{ time: 2, value: 87 }]);
    expect(toPineSeriesPoints("cross", pts)).toEqual([{ time: 2, value: 87 }]);
  });

  it("does not inject transparent color for plain style=line", () => {
    const pts = [
      { time: 1, value: 10 },
      { time: 2, value: null },
      { time: 3, value: 12 },
    ];
    expect(toPineSeriesPoints("line", pts)).toEqual([
      { time: 1, value: 10 },
      { time: 2 },
      { time: 3, value: 12 },
    ]);
  });
});
