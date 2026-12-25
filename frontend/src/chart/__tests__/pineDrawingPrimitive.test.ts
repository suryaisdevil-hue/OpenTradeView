import { describe, expect, it } from "vitest";
import { computeLabelDrawRect } from "../PineDrawingPrimitive";

describe("computeLabelDrawRect", () => {
  const width = 1200;
  const height = 600;
  const bw = 120;
  const bh = 36;

  it("skips off-screen historical signal labels instead of clamping them to edges", () => {
    expect(
      computeLabelDrawRect({ x: -1200, y: 260, style: "style_label_down" }, bw, bh, width, height)
    ).toBeNull();
    expect(
      computeLabelDrawRect({ x: 1800, y: 260, style: "style_label_up" }, bw, bh, width, height)
    ).toBeNull();
    expect(
      computeLabelDrawRect({ x: 500, y: 900, style: "style_label_up" }, bw, bh, width, height)
    ).toBeNull();
  });

  it("preserves exact anchor coordinates for visible signal labels", () => {
    const up = computeLabelDrawRect(
      { x: 420, y: 200, style: "style_label_up" },
      bw,
      bh,
      width,
      height
    );
    expect(up).toEqual({ bx: 420 - bw / 2, by: 206 });

    const down = computeLabelDrawRect(
      { x: 420, y: 200, style: "style_label_down" },
      bw,
      bh,
      width,
      height
    );
    expect(down).toEqual({ bx: 420 - bw / 2, by: 200 - bh - 6 });
  });

  it("keeps edge-clamping protection for floating HUD near right edge", () => {
    const hud = computeLabelDrawRect(
      { x: 1180, y: 120, style: "style_label_left" },
      bw,
      bh,
      width,
      height
    );
    expect(hud).not.toBeNull();
    expect(hud!.bx).toBe(width - bw - 6);
    expect(hud!.bx + bw).toBeLessThanOrEqual(width - 6);
  });
});
