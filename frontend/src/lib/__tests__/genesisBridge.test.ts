import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAppStore } from "../../store/useAppStore";
import {
  ALLOWED_GENESIS_ORIGINS,
  executeGenesisCommand,
  installGenesisBridge,
} from "../genesisBridge";

function createFakeWindow(parentOrigin = "https://genesis-v2-ten.vercel.app") {
  const listeners = new Map<string, Set<(ev: unknown) => void>>();
  const parentPosted: Array<{ data: unknown; origin: string }> = [];
  const fakeParent = {
    postMessage: vi.fn((data: unknown, origin: string) => {
      parentPosted.push({ data, origin });
    }),
  };
  const fakeWin = {
    parent: fakeParent,
    addEventListener: vi.fn((type: string, cb: (ev: unknown) => void) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(cb);
    }),
    removeEventListener: vi.fn((type: string, cb: (ev: unknown) => void) => {
      listeners.get(type)?.delete(cb);
    }),
    dispatchMessage(origin: string, data: unknown, source = fakeParent) {
      for (const cb of listeners.get("message") ?? []) {
        cb({ origin, data, source });
      }
    },
  };
  return { fakeWin, fakeParent, parentPosted, parentOrigin };
}

describe("genesisBridge", () => {
  beforeEach(() => {
    const s = useAppStore.getState();
    const firstPane = s.panes[0];
    useAppStore.setState({
      splitMode: "1",
      activePaneId: firstPane.id,
      replay: { ...s.replay, active: false, selectingCutPoint: false, playing: false, paneId: null, cutoffIndex: null },
      panes: [
        {
          ...firstPane,
          symbol: "AAPL",
          interval: "5m",
          chartStyle: "candles",
          bars: [
            { ts: 1700000000, open: 100, high: 102, low: 99, close: 101, volume: 1000, session: "regular", trade_date: "2023-11-14" },
          ],
          indicators: [
            { id: "vol-1", kind: "VOL", name: "Volume (VOL)", pane: "sub", visible: true, params: {} },
          ],
          drawings: [],
        },
      ],
    });
    vi.spyOn(useAppStore.getState(), "loadPaneData").mockResolvedValue(undefined);
  });

  it("allowlists only exact GENESIS origins (never wildcard)", () => {
    expect(ALLOWED_GENESIS_ORIGINS.has("https://genesis-v2-ten.vercel.app")).toBe(true);
    expect(ALLOWED_GENESIS_ORIGINS.has("http://localhost:3000")).toBe(true);
    expect(ALLOWED_GENESIS_ORIGINS.has("http://127.0.0.1:3000")).toBe(true);
    expect(ALLOWED_GENESIS_ORIGINS.has("*")).toBe(false);
    expect(ALLOWED_GENESIS_ORIGINS.has("https://evil.example.com")).toBe(false);
  });

  it("executes core commands against real store state and rejects invalid inputs honestly", async () => {
    const initial = await executeGenesisCommand("get_state");
    expect(initial.ok).toBe(true);
    if (initial.ok) {
      expect((initial.data as { symbol: string }).symbol).toBe("AAPL");
    }

    const symRes = await executeGenesisCommand("set_symbol", { symbol: "xauusd" });
    expect(symRes.ok).toBe(true);
    expect(useAppStore.getState().panes[0].symbol).toBe("XAUUSD");

    const tfRes = await executeGenesisCommand("set_timeframe", { timeframe: "15m" });
    expect(tfRes.ok).toBe(true);
    expect(useAppStore.getState().panes[0].interval).toBe("15m");

    const styleRes = await executeGenesisCommand("set_chart_style", { style: "footprint" });
    expect(styleRes.ok).toBe(true);
    expect(useAppStore.getState().panes[0].chartStyle).toBe("volume_footprint");

    const layoutRes = await executeGenesisCommand("set_layout", { layout: "2-split" });
    expect(layoutRes.ok).toBe(true);
    expect(useAppStore.getState().splitMode).toBe("2h");

    const addInd = await executeGenesisCommand("add_indicator", { kind: "RSI", params: { period: 21 } });
    expect(addInd.ok).toBe(true);
    const rsi = useAppStore.getState().panes[0].indicators.find((i) => i.kind === "RSI");
    expect(rsi).toBeTruthy();
    expect(rsi?.params.period).toBe(21);

    const remInd = await executeGenesisCommand("remove_indicator", { kind: "RSI" });
    expect(remInd.ok).toBe(true);
    expect(useAppStore.getState().panes[0].indicators.some((i) => i.kind === "RSI")).toBe(false);

    const badInd = await executeGenesisCommand("remove_indicator", { kind: "RSI" });
    expect(badInd.ok).toBe(false);

    const replayStart = await executeGenesisCommand("toggle_replay", { action: "start" });
    expect(replayStart.ok).toBe(true);
    expect(useAppStore.getState().replay.selectingCutPoint).toBe(true);

    const replayExit = await executeGenesisCommand("toggle_replay", { action: "exit" });
    expect(replayExit.ok).toBe(true);
    expect(useAppStore.getState().replay.selectingCutPoint).toBe(false);

    const badCmd = await executeGenesisCommand("do_magic_order");
    expect(badCmd.ok).toBe(false);
    if (!badCmd.ok) expect(badCmd.error).toContain("Unsupported command");

    const badTf = await executeGenesisCommand("set_timeframe", { timeframe: "7y" });
    expect(badTf.ok).toBe(false);
  });

  it("ignores untrusted origins, scopes replies to event.origin, and emits OPENTRADEVIEW_STATE_CHANGED", async () => {
    const prevWindow = (globalThis as Record<string, unknown>).window;
    const prevDoc = (globalThis as Record<string, unknown>).document;
    const { fakeWin, parentPosted } = createFakeWindow();
    (globalThis as Record<string, unknown>).window = fakeWin;
    (globalThis as Record<string, unknown>).document = { referrer: "https://genesis-v2-ten.vercel.app/chart" };

    const cleanup = installGenesisBridge();
    try {
      // Untrusted origin MUST be ignored silently
      fakeWin.dispatchMessage("https://evil.example.com", {
        source: "GENESIS_OS",
        requestId: "req-evil",
        command: "set_symbol",
        payload: { symbol: "SCAM" },
      });
      await Promise.resolve();
      expect(useAppStore.getState().panes[0].symbol).toBe("AAPL");
      expect(parentPosted.length).toBe(0);

      // Trusted origin succeeds and reply is strictly scoped to event.origin
      fakeWin.dispatchMessage("https://genesis-v2-ten.vercel.app", {
        source: "GENESIS_OS",
        requestId: "req-1",
        command: "get_state",
      });
      await Promise.resolve();
      await Promise.resolve();
      expect(parentPosted.length).toBe(1);
      expect(parentPosted[0].origin).toBe("https://genesis-v2-ten.vercel.app");
      expect(parentPosted[0].data).toMatchObject({
        source: "OPENTRADEVIEW",
        requestId: "req-1",
        ok: true,
      });

      // Manual symbol change emits OPENTRADEVIEW_STATE_CHANGED strictly to allowlisted parent
      useAppStore.getState().setSymbol("NVDA");
      const stateEvent = parentPosted.find(
        (m) => (m.data as Record<string, unknown>).event === "OPENTRADEVIEW_STATE_CHANGED"
      );
      expect(stateEvent).toBeTruthy();
      expect(stateEvent?.origin).toBe("https://genesis-v2-ten.vercel.app");
      expect((stateEvent?.data as { data: { symbol: string } }).data.symbol).toBe("NVDA");
    } finally {
      cleanup();
      (globalThis as Record<string, unknown>).window = prevWindow;
      (globalThis as Record<string, unknown>).document = prevDoc;
    }
  });
});
