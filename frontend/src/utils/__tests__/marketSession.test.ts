import { describe, expect, it } from "vitest";
import { classifyUsMarketSession, getUsMarketSessionLabel, resolveEffectiveSessionMode } from "../marketSession";

describe("marketSession", () => {
  it("classifies ET weekday pre, regular, post, overnight, and weekend closed sessions", () => {
    // 2026-12-16 is a Wednesday (EST = UTC-5)
    expect(classifyUsMarketSession(new Date("2026-12-16T08:00:00Z"))).toBe("overnight"); // 03:00 ET
    expect(classifyUsMarketSession(new Date("2026-12-16T09:00:00Z"))).toBe("pre");       // 04:00 ET
    expect(classifyUsMarketSession(new Date("2026-12-16T14:29:00Z"))).toBe("pre");       // 09:29 ET
    expect(classifyUsMarketSession(new Date("2026-12-16T14:30:00Z"))).toBe("regular");   // 09:30 ET
    expect(classifyUsMarketSession(new Date("2026-12-16T20:59:00Z"))).toBe("regular");   // 15:59 ET
    expect(classifyUsMarketSession(new Date("2026-12-16T21:00:00Z"))).toBe("post");      // 16:00 ET
    expect(classifyUsMarketSession(new Date("2026-12-17T01:00:00Z"))).toBe("overnight"); // 20:00 ET

    // Closed from Fri 20:00 ET, all Sat, reopens Sun 20:00 ET for overnight
    expect(classifyUsMarketSession(new Date("2026-12-19T01:00:00Z"))).toBe("closed");    // Fri 20:00 ET
    expect(classifyUsMarketSession(new Date("2026-12-19T18:00:00Z"))).toBe("closed");    // Sat 13:00 ET
    expect(classifyUsMarketSession(new Date("2026-12-21T00:59:00Z"))).toBe("closed");    // Sun 19:59 ET
    expect(classifyUsMarketSession(new Date("2026-12-21T01:00:00Z"))).toBe("overnight"); // Sun 20:00 ET
  });

  it("maps auto mode to eth/rth by session while preserving manual overrides", () => {
    expect(resolveEffectiveSessionMode("auto", "regular")).toBe("rth");
    expect(resolveEffectiveSessionMode("auto", "closed")).toBe("rth");
    expect(resolveEffectiveSessionMode("auto", "pre")).toBe("eth");
    expect(resolveEffectiveSessionMode("auto", "post")).toBe("eth");
    expect(resolveEffectiveSessionMode("auto", "overnight")).toBe("eth");

    expect(resolveEffectiveSessionMode("eth", "regular")).toBe("eth");
    expect(resolveEffectiveSessionMode("rth", "overnight")).toBe("rth");
    expect(getUsMarketSessionLabel("regular")).toBe("Regular");
  });
});
