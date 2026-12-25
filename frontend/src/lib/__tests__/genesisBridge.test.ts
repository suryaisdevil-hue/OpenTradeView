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

  it("supports structured annotations & all 8 GENESIS event markers separately from user drawings", async () => {
    const setRes = await executeGenesisCommand("set_annotations", {
      symbol: "AAPL",
      annotations: [
        { id: "a-fvg", kind: "fvg", time: 1700000000, high: 103, low: 101, label: "Bull FVG" },
        { id: "a-ob", kind: "order_block", time: 1700000000, high: 100, low: 98.5, label: "Demand OB" },
        { id: "a-rr", kind: "rr_box", time: 1700000000, entry: 101, stopLoss: 98, takeProfit: 107, side: "long" },
        { id: "a-poc", kind: "poc", time: 1700000000, price: 100.5 },
        { id: "a-sw", kind: "liquidity_sweep", time: 1700000000, price: 99 },
        { id: "a-sh", kind: "swing_high", time: 1700000000, price: 104 },
        { id: "e-1", kind: "scan", time: 1700000000 },
        { id: "e-2", kind: "trademuv_alert", time: 1700000000 },
        { id: "e-3", kind: "regime", time: 1700000000 },
        { id: "e-4", kind: "proposal", time: 1700000000 },
        { id: "e-5", kind: "approved", time: 1700000000 },
        { id: "e-6", kind: "rejected", time: 1700000000 },
        { id: "e-7", kind: "error", time: 1700000000 },
        { id: "e-8", kind: "evolved", time: 1700000000 },
      ],
    });
    expect(setRes.ok).toBe(true);
    expect(useAppStore.getState().agentAnnotations.length).toBe(14);
    expect(useAppStore.getState().panes[0].drawings.length).toBe(0);

    const addRes = await executeGenesisCommand("add_annotation", {
      annotation: { id: "a-val", symbol: "BTC-USDT", kind: "val", time: 1700000000000, price: 95000 },
    });
    expect(addRes.ok).toBe(true);
    const added = useAppStore.getState().agentAnnotations.find((a) => a.id === "a-val");
    expect(added?.time).toBe(1700000000); // ms normalized to seconds

    const badAnn = await executeGenesisCommand("add_annotation", { kind: "rr_box", time: 1700000000 });
    expect(badAnn.ok).toBe(false);

    const clearAapl = await executeGenesisCommand("clear_annotations", { symbol: "AAPL" });
    expect(clearAapl.ok).toBe(true);
    expect(useAppStore.getState().agentAnnotations.map((a) => a.id)).toEqual(["a-val"]);

    const clearAll = await executeGenesisCommand("clear_annotations");
    expect(clearAll.ok).toBe(true);
    expect(useAppStore.getState().agentAnnotations.length).toBe(0);
  });

  it("opens a synced multi-chart War Room up to 4 panes and validates inputs", async () => {
    const bad = await executeGenesisCommand("open_war_room", { symbols: [] });
    expect(bad.ok).toBe(false);

    const badInd = await executeGenesisCommand("open_war_room", {
      symbols: ["BTC-USDT"],
      indicators: ["NONEXISTENT"],
    });
    expect(badInd.ok).toBe(false);

    useAppStore.getState().setSyncOption("symbol", true);
    const ok = await executeGenesisCommand("open_war_room", {
      symbols: ["BTC-USDT-SWAP", "ETH-USDT-SWAP", "XAUUSD", "QQQ", "EXTRA-IGNORED"],
      timeframe: "15m",
      chartStyle: "footprint",
      indicators: ["RSI"],
    });
    expect(ok.ok).toBe(true);
    const st = useAppStore.getState();
    expect(st.splitMode).toBe("4");
    expect(st.syncOptions.symbol).toBe(false);
    expect(st.syncOptions.interval).toBe(true);
    expect(st.panes.map((p) => p.symbol)).toEqual(["BTC-USDT-SWAP", "ETH-USDT-SWAP", "XAUUSD", "QQQ"]);
    expect(st.panes.every((p) => p.interval === "15m")).toBe(true);
    expect(st.panes.every((p) => p.chartStyle === "volume_footprint")).toBe(true);
    expect(st.panes.every((p) => p.indicators.some((i) => i.kind === "RSI"))).toBe(true);
  });

  it("exports strictly secret-free workspace snapshots and validates imports", async () => {
    const { api } = await import("../../services/api");
    const { stripSecretsDeep } = await import("../genesisBridge");

    const scrubbed = stripSecretsDeep({
      name: "ok",
      apiKey: "sk-1234567890abcdef",
      passphrase: "secret-pass",
      nested: {
        password: "pw",
        token: "tok",
        feishu_webhook_url: "https://hook.example",
        note: "Bearer eyJhbGciOiJIUzI1NiJ9.abcdef",
        safeField: 42,
      },
    }) as Record<string, unknown>;
    expect(scrubbed).not.toHaveProperty("apiKey");
    expect(scrubbed).not.toHaveProperty("passphrase");
    expect((scrubbed.nested as Record<string, unknown>)).not.toHaveProperty("password");
    expect((scrubbed.nested as Record<string, unknown>)).not.toHaveProperty("token");
    expect((scrubbed.nested as Record<string, unknown>)).not.toHaveProperty("feishu_webhook_url");
    expect((scrubbed.nested as { note: string }).note).toBe("[REDACTED]");
    expect((scrubbed.nested as { safeField: number }).safeField).toBe(42);

    vi.spyOn(api, "getDrawings").mockResolvedValue([]);
    useAppStore.setState({
      agentAnnotations: [
        { id: "ann-1", symbol: "AAPL", kind: "poc", time: 1700000000, price: 100, note: "token sk-abcdefghijklmnop" },
      ],
      scripts: [
        {
          id: "sc-1",
          name: "My Strat",
          engine: "pine",
          code: "//@version=5\nindicator('Test')",
          params: { api_key: "SHOULD_DROP", len: 14 },
          inputs: { password: "DROP_ME", mult: 2 },
          updated_at: 1700000000,
        },
      ],
    });

    const exp = await executeGenesisCommand("export_workspace_snapshot");
    expect(exp.ok).toBe(true);
    if (exp.ok) {
      const json = JSON.stringify(exp.data);
      expect(json).not.toContain("SHOULD_DROP");
      expect(json).not.toContain("DROP_ME");
      expect(json).not.toContain("sk-abcdefghijklmnop");
    }

    const badImport = await executeGenesisCommand("import_workspace_snapshot", { snapshot: { version: 99 } });
    expect(badImport.ok).toBe(false);

    const saveLayoutSpy = vi.spyOn(api, "saveLayout").mockResolvedValue({
      id: "l-1",
      name: "Restored",
      config: { splitMode: "1", syncOptions: { symbol: false, interval: false, crosshair: true, timeRange: false }, activePaneId: "pane-1", panes: [] },
      updated_at: 1700000000,
    });
    const addWlSpy = vi.spyOn(api, "addWatchlist").mockResolvedValue({
      symbol: "SOL-USDT-SWAP", name: "SOL", category: "Watchlist", sort_order: 0, group_id: "default", flag_color: null, added_at: 1700000000,
    });
    const createDrawSpy = vi.spyOn(api, "createDrawing").mockResolvedValue({
      id: "d-1", symbol: "AAPL", layout_id: "default", tool_type: "horizontal_line",
      points: [{ time: 1700000000, price: 100 }], style: { color: "#2962ff", lineWidth: 2, lineStyle: "solid" },
      locked: false, visible: true, created_at: 1700000000, updated_at: 1700000000,
    });
    vi.spyOn(useAppStore.getState(), "loadLayoutsList").mockResolvedValue(undefined);
    vi.spyOn(useAppStore.getState(), "loadWatchlist").mockResolvedValue(undefined);

    const imp = await executeGenesisCommand("import_workspace_snapshot", {
      snapshot: {
        version: 1,
        layouts: [{ id: "l-1", name: "Restored", config: { splitMode: "1", syncOptions: { symbol: false, interval: false, crosshair: true, timeRange: false }, activePaneId: "pane-1", panes: [] }, updated_at: 1 }],
        watchlist: [{ symbol: "SOL-USDT-SWAP", name: "SOL" }],
        drawings: [{ symbol: "AAPL", tool_type: "horizontal_line", points: [{ time: 1700000000, price: 100 }] }],
        agentAnnotations: [{ id: "imp-ann", kind: "poc", time: 1700000000, price: 101 }],
      },
    });
    expect(imp.ok).toBe(true);
    expect(saveLayoutSpy).toHaveBeenCalledTimes(1);
    expect(addWlSpy).toHaveBeenCalledTimes(1);
    expect(createDrawSpy).toHaveBeenCalledTimes(1);
    expect(useAppStore.getState().agentAnnotations.map((a) => a.id)).toEqual(["imp-ann"]);
  });

  it("controls Quant Console tabs, hides secrets in get_quant_bots, runs real backtest, and refuses live bot starts", async () => {
    const { api } = await import("../../services/api");

    const openWorkshop = await executeGenesisCommand("open_quant_tab", { tab: "workshop" });
    expect(openWorkshop.ok).toBe(true);
    expect(useAppStore.getState().quantFullscreen).toBe(true);
    expect(useAppStore.getState().quantActiveTab).toBe("workshop");

    const openFills = await executeGenesisCommand("open_quant_tab", { tab: "fills" });
    expect(openFills.ok).toBe(true);
    expect(useAppStore.getState().quantActiveTab).toBe("orders");

    const openAlerts = await executeGenesisCommand("open_quant_tab", { tab: "alerts" });
    expect(openAlerts.ok).toBe(true);
    expect(useAppStore.getState().quantFullscreen).toBe(false);
    expect(useAppStore.getState().bottomTab).toBe("alerts");

    const openChart = await executeGenesisCommand("open_quant_tab", { tab: "chart" });
    expect(openChart.ok).toBe(true);
    expect(useAppStore.getState().quantFullscreen).toBe(false);

    vi.spyOn(api, "getQuantDashboard").mockResolvedValue({
      global_config: {
        active_env: "simulated",
        live_unlocked: false,
        feishu_enabled: true,
        feishu_webhook_url: "https://secret-feishu.example/hook",
        has_feishu_secret: true,
        telegram_enabled: true,
        telegram_chat_id: "123456",
        has_telegram_token: true,
        telegram_api_base: "",
        daily_report_enabled: false,
        max_spread_bps: 15,
      },
      credentials: {
        simulated: { env: "simulated", has_credentials: true, api_key_mask: "abcd****9999", verified: true, last_verified_at: 1, last_balance_usdt: 500, updated_at: 1 },
        live: { env: "live", has_credentials: false, api_key_mask: "", verified: false, last_verified_at: null, last_balance_usdt: null, updated_at: 1 },
      },
      baskets: [],
      bots: [
        {
          id: "bot-1",
          name: "Demo Breakout",
          env: "simulated",
          strategy_type: "trend_breakout",
          instrument_mode: "swap",
          basket_id: "b",
          symbols: ["BTC-USDT-SWAP"],
          interval: "15m",
          budget_usdt: 100,
          leverage_mode: "volatility_target",
          max_leverage: 5,
          risk_per_trade_pct: 2,
          max_daily_loss_pct: 8,
          max_drawdown_pct: 15,
          params: {},
          status: "paused",
          halt_reason: "",
          state: {},
          equity_curve: [{ ts: 1700000000, equity_usdt: 106.5, realized_pnl_usdt: 6.5, unrealized_pnl_usdt: 0 }],
          created_at: 1,
          updated_at: 2,
        },
      ],
      recent_orders: [],
    });

    const botsRes = await executeGenesisCommand("get_quant_bots");
    expect(botsRes.ok).toBe(true);
    if (botsRes.ok) {
      const json = JSON.stringify(botsRes.data);
      expect(json).not.toContain("secret-feishu");
      expect(json).not.toContain("abcd****9999");
      expect((botsRes.data as { bots: Array<{ mode: string; currentEquityUsdt: number }> }).bots[0]).toMatchObject({
        mode: "demo",
        currentEquityUsdt: 106.5,
      });
    }

    // Empty backtest honesty
    useAppStore.setState({ lastQuantBacktest: null, lastBacktestRun: null });
    vi.spyOn(api, "listBacktestRuns").mockResolvedValue([]);
    const emptyBt = await executeGenesisCommand("get_backtest_results");
    expect(emptyBt.ok).toBe(false);

    // Real quant backtest
    vi.spyOn(api, "runQuantBacktest").mockResolvedValue({
      strategy_type: "trend_breakout",
      symbols: ["BTC-USDT-SWAP"],
      interval: "15m",
      budget_usdt: 100,
      start_time: 1700000000,
      end_time: 1700100000,
      bar_count: 112,
      metrics: {
        total_return_pct: 8.4,
        annual_return_pct: 42.1,
        win_rate_pct: 58.3,
        profit_factor: 1.72,
        max_drawdown_pct: 4.1,
        sharpe_ratio: 1.85,
        total_trades: 12,
        final_equity: 108.4,
      },
      trades: [
        { symbol: "BTC-USDT-SWAP", side: "long", leverage: 2, qty: 0.01, notional_usdt: 100, entry_time: 1700001000, exit_time: 1700005000, entry_price: 35000, exit_price: 36000, fee_usdt: 0.1, pnl_usdt: 2.8, return_pct: 2.8, reason: "tp" },
      ],
      equity_curve: [],
      warnings: [],
    });

    const btRes = await executeGenesisCommand("run_strategy_backtest", {
      engine: "quant",
      strategyType: "trend_breakout",
      symbols: ["BTC-USDT-SWAP"],
      interval: "15m",
      budgetUsdt: 100,
    });
    expect(btRes.ok).toBe(true);
    if (btRes.ok) {
      expect(btRes.data).toMatchObject({
        engine: "quant",
        winRate: 58.3,
        profitFactor: 1.72,
        sharpe: 1.85,
        maxDrawdown: 4.1,
        totalTrades: 12,
        netReturn: 8.4,
      });
    }

    const latestBt = await executeGenesisCommand("get_backtest_results");
    expect(latestBt.ok).toBe(true);

    // Hard refusal of autonomous live real-money bot commands
    for (const cmd of ["start_quant_bot", "start_live_bot", "unlock_live", "create_live_bot"]) {
      const refused = await executeGenesisCommand(cmd, { botId: "bot-1" });
      expect(refused.ok).toBe(false);
      if (!refused.ok) expect(refused.error).toContain("Refused");
    }
  });
});
