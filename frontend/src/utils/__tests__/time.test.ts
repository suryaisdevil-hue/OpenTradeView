import { describe, expect, it } from "vitest";
import { computeBarCountdown, formatAxisTickMark, formatBarVolume, formatPrice, formatVolume, isVolumeUnavailable } from "../time";

describe("M8 time and formatting utilities", () => {
  it("computes exact bar close countdown across intervals", () => {
    // 25s into a 3m bar (155s left until close = 02:35)
    expect(computeBarCountdown("3m", 1700000100_000 + 180_000 - 155_000)).toMatch(/^\d{2}:\d{2}$/);
    const aligned3m = 180_000 * 10000;
    expect(computeBarCountdown("3m", aligned3m + 25_000)).toBe("02:35");
    expect(computeBarCountdown("5m", 300_000 * 10000 + 60_000)).toBe("04:00");
    expect(computeBarCountdown("1h", 3600_000 * 5000 + 5_000)).toBe("59:55");
    expect(computeBarCountdown("4h", 14400_000 * 1000 + 3600_000)).toBe("03:00:00");
    expect(computeBarCountdown("1wk", Date.now())).toBeNull();
  });

  it("formats prices and volumes", () => {
    expect(formatPrice(1234.56)).toBe("1,234.56");
    expect(formatPrice(18.234)).toBe("18.23");
    expect(formatVolume(2_500_000)).toBe("2.50M");
  });

  it("returns N/A for missing extended-hours volume and 0 for regular session zero", () => {
    expect(isVolumeUnavailable({ volume: 0, session: "pre" })).toBe(true);
    expect(formatBarVolume({ volume: 0, session: "pre" })).toBe("N/A");
    expect(formatBarVolume({ volume: 0, session: "post" })).toBe("N/A");
    expect(formatBarVolume({ volume: 0, session: "overnight" })).toBe("N/A");

    expect(isVolumeUnavailable({ volume: 0, session: "regular" })).toBe(false);
    expect(formatBarVolume({ volume: 0, session: "regular" })).toBe("0");

    expect(isVolumeUnavailable({ volume: 1500, session: "pre" })).toBe(false);
    expect(formatBarVolume({ volume: 1500, session: "pre" })).toBe("1.50K");
  });

  it("formatAxisTickMark formats ticks in the selected timezone instead of hardcoded UTC", () => {
    // 2026-12-04 00:59:00 UTC = 2026-12-03 19:59:00 ET (EST UTC-5) = 2026-12-04 08:59:00 Asia/Shanghai
    const tsUtcMidnightPlus59 = Math.floor(Date.UTC(2026, 11, 4, 0, 59, 0) / 1000);
    expect(formatAxisTickMark(tsUtcMidnightPlus59, "America/New_York", 3)).toBe("19:59");
    expect(formatAxisTickMark(tsUtcMidnightPlus59, "Asia/Shanghai", 3)).toBe("08:59");
    expect(formatAxisTickMark(tsUtcMidnightPlus59, "America/New_York", 4)).toBe("19:59:00");
    expect(formatAxisTickMark(tsUtcMidnightPlus59, "America/New_York", 2)).toBe("12/03");
  });
});
