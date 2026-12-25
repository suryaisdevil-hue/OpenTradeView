import {
  Activity, AlertTriangle, ArrowLeft, Bot, CheckCircle2, Coins, Database, ExternalLink, FlaskConical,
  KeyRound, Lock, OctagonAlert, Pause, Play, RefreshCw, ShieldAlert, ShieldCheck,
  Sparkles, Trash2, TrendingUp, Unlock, Wallet, Wrench, X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { api } from "../services/api";
import { useAppStore } from "../store/useAppStore";
import { isTabHidden } from "../utils/tabVisibility";
import type {
  BacktestEquityPoint,
  BacktestGate,
  Interval,
  MacroShieldResponse,
  QuantBacktestResponse,
  QuantBot,
  QuantDashboardSnapshot,
  QuantEnv,
  QuantEquityPoint,
  QuantExecutionMode,
  QuantHistorySyncStatus,
  QuantInstrumentMode,
  QuantInstrumentRule,
  QuantLeverageMode,
  QuantStrategyType,
  QuantWalkForwardResponse,
  ScriptTradeMarker,
} from "../types/market";
import { formatPrice, formatUnixTime } from "../utils/time";

type ConsoleTab = "bots" | "workshop" | "orders" | "settings";

const STRATEGY_CARDS: Array<{
  id: QuantStrategyType;
  title: string;
  subtitle: string;
  badge: string;
  desc: string;
  defaultInterval: Interval;
  defaultMode: QuantInstrumentMode;
}> = [
  {
    id: "trend_breakout",
    title: "Trend Breakout + Trailing SL/TP",
    subtitle: "Long/short trend following · 1–50x isolated dynamic leverage",
    badge: "Swing",
    desc: "Enters on MA alignment and volume breakout of recent highs/lows, sets server-side hard stop-loss on OKX immediately, and trails stops to lock in profits.",
    defaultInterval: "15m",
    defaultMode: "swap",
  },
  {
    id: "spot_grid",
    title: "Range-Bound Auto Grid",
    subtitle: "24/7 buy-low sell-high spread capture · No liquidation risk",
    badge: "Arbitrage",
    desc: "Divides a price range into equal grid levels, automatically buying each drop and selling each rebound. Ideal for sideways markets or long-term tech swings.",
    defaultInterval: "15m",
    defaultMode: "spot",
  },
  {
    id: "momentum_rotation",
    title: "US Equity + Crypto Momentum Rotation",
    subtitle: "Ranks US stocks and crypto momentum · Moves to cash on broad downtrend",
    badge: "Low-Freq",
    desc: "Periodically scores basket assets and holds only the strongest above their moving average. Rotates to USDT cash when the entire basket turns bearish.",
    defaultInterval: "1h",
    defaultMode: "spot",
  },
];

const STRATEGY_LABEL: Record<QuantStrategyType, string> = {
  trend_breakout: "Trend Breakout",
  spot_grid: "Auto Grid",
  momentum_rotation: "Momentum Rotation",
};

const ACTION_LABEL: Record<string, string> = {
  open_long: "Open Long / Buy",
  open_short: "Open Short",
  close: "Close / Sell",
  update_sl: "Trail SL",
};

type BacktestDatePreset = "7d" | "30d" | "90d" | "1y" | "3y" | "10y" | "custom";

function toLocalDateInputValue(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function shiftDaysDateInput(daysBack: number): string {
  const dt = new Date();
  dt.setDate(dt.getDate() - daysBack);
  return toLocalDateInputValue(dt);
}

const INTERVAL_SEC_MAP: Record<string, number> = {
  "1m": 60,
  "2m": 120,
  "3m": 180,
  "5m": 300,
  "10m": 600,
  "15m": 900,
  "30m": 1800,
  "1h": 3600,
  "2h": 7200,
  "4h": 14400,
  "6h": 21600,
  "12h": 43200,
  "1d": 86400,
  "1wk": 604800,
  "1mo": 2592000,
};

function MiniEquitySparkline({ points, base }: { points: Array<QuantEquityPoint | BacktestEquityPoint>; base: number }) {
  if (!points || points.length < 2) {
    return <div className="h-14 flex items-center justify-center text-[11px] text-[var(--tv-text-muted)]">Waiting for equity samples...</div>;
  }
  const vals = points.map((p) => ("equity_usdt" in p ? p.equity_usdt : p.equity));
  const minV = Math.min(base, ...vals);
  const maxV = Math.max(base, ...vals);
  const span = Math.max(1e-6, maxV - minV);
  const W = 280;
  const H = 56;
  const P = 4;
  const toY = (v: number) => P + (1 - (v - minV) / span) * (H - P * 2);
  const pts = vals.map((v, i) => `${(P + (i / (vals.length - 1)) * (W - P * 2)).toFixed(1)},${toY(v).toFixed(1)}`).join(" ");
  const up = vals[vals.length - 1] >= base;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-14">
      <line x1={P} y1={toY(base)} x2={W - P} y2={toY(base)} stroke="var(--tv-border)" strokeDasharray="3 3" strokeWidth={1} />
      <polyline fill="none" stroke={up ? "#26a69a" : "#ef5350"} strokeWidth={2} points={pts} />
    </svg>
  );
}

function OverfitGateBanner({ gate }: { gate?: BacktestGate | null }) {
  if (!gate) return null;
  const badgeCls =
    gate.grade === "PASS"
      ? "bg-[#26a69a]/15 text-[#26a69a] border-[#26a69a]/40"
      : gate.grade === "WARN"
        ? "bg-[#f59e0b]/15 text-[#f59e0b] border-[#f59e0b]/40"
        : "bg-[#ef5350]/15 text-[#ef5350] border-[#ef5350]/40";
  const badgeText = gate.grade === "PASS" ? "Passed Overfit Gate" : gate.grade === "WARN" ? "Marginal Risk (Monitor Small)" : "Failed Overfit Gate";
  return (
    <div data-testid="quant-overfit-gate" className="p-2.5 rounded-lg bg-[var(--tv-bg)] border border-[var(--tv-border)] space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className={`px-2 py-0.5 rounded border text-[11px] font-bold ${badgeCls}`}>{badgeText}</span>
          <span className="text-[11px] text-[var(--tv-text-muted)]">{gate.summary}</span>
        </div>
        <span className="text-[10px] font-mono text-[var(--tv-text-muted)]">Total trials N={gate.n_trials}</span>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
        {gate.checks.map((c) => {
          const cls = c.severity === "pass" ? "border-[#26a69a]/35 text-[#26a69a]" : c.severity === "warn" ? "border-[#f59e0b]/35 text-[#f59e0b]" : "border-[#ef5350]/35 text-[#ef5350]";
          return (
            <div key={c.name} className={`px-2 py-1 rounded border bg-[var(--tv-panel)]/60 ${cls}`}>
              <div className="text-[9.5px] text-[var(--tv-text-muted)] flex items-center justify-between">
                <span>{c.name}</span>
                <span>{c.threshold}</span>
              </div>
              <div className="text-xs font-mono font-bold mt-0.5">{c.value}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function QuantConsoleView() {
  const {
    timezone, quantUpdateSeq, quantActiveTab, setQuantActiveTab, setLastQuantBacktest,
    setQuantFullscreen, setQuantRunningCount, jumpToChartWithMarkers, showToast,
  } = useAppStore(
    useShallow((s) => ({
      timezone: s.timezone,
      quantUpdateSeq: s.quantUpdateSeq,
      quantActiveTab: s.quantActiveTab,
      setQuantActiveTab: s.setQuantActiveTab,
      setLastQuantBacktest: s.setLastQuantBacktest,
      setQuantFullscreen: s.setQuantFullscreen,
      setQuantRunningCount: s.setQuantRunningCount,
      jumpToChartWithMarkers: s.jumpToChartWithMarkers,
      showToast: s.showToast,
    }))
  );

  const tab = quantActiveTab as ConsoleTab;
  const setTab = (next: ConsoleTab) => setQuantActiveTab(next);
  const [snapshot, setSnapshot] = useState<QuantDashboardSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  // Live mode confirmation modal
  const [unlockModalOpen, setUnlockModalOpen] = useState(false);
  const [unlockPhrase, setUnlockPhrase] = useState("");

  // Strategy workshop state
  const [botName, setBotName] = useState("$10 Trend Breakout #1");
  const [botEnv, setBotEnv] = useState<QuantEnv>("simulated");
  const [strategyType, setStrategyType] = useState<QuantStrategyType>("trend_breakout");
  const [instMode, setInstMode] = useState<QuantInstrumentMode>("swap");
  const [basketId, setBasketId] = useState("balanced_allstar");
  const [selectedSymbols, setSelectedSymbols] = useState<string[]>(["NVDA-USDT-SWAP", "QQQ-USDT-SWAP", "SOL-USDT-SWAP"]);
  const [interval, setInterval] = useState<Interval>("15m");
  const [budgetUsdt, setBudgetUsdt] = useState("10");
  const [leverageMode, setLeverageMode] = useState<QuantLeverageMode>("volatility_target");
  const [maxLeverage, setMaxLeverage] = useState(20);
  const [riskPerTradePct, setRiskPerTradePct] = useState("3");
  const [maxDailyLossPct, setMaxDailyLossPct] = useState("8");
  const [maxDrawdownPct, setMaxDrawdownPct] = useState("15");
  const [gridLower, setGridLower] = useState("");
  const [gridUpper, setGridUpper] = useState("");
  const [gridCount, setGridCount] = useState("8");
  const [autoStartOnCreate, setAutoStartOnCreate] = useState(false);
  const [instruments, setInstruments] = useState<QuantInstrumentRule[]>([]);
  const [instLoading, setInstLoading] = useState(false);
  const [backtestRes, setBacktestRes] = useState<QuantBacktestResponse | null>(null);
  const [backtestLoading, setBacktestLoading] = useState(false);
  const [wfRes, setWfRes] = useState<QuantWalkForwardResponse | null>(null);
  const [wfLoading, setWfLoading] = useState(false);
  const [backtestPreset, setBacktestPreset] = useState<BacktestDatePreset>("30d");
  const [backtestStartDate, setBacktestStartDate] = useState(() => shiftDaysDateInput(30));
  const [backtestEndDate, setBacktestEndDate] = useState(() => toLocalDateInputValue(new Date()));
  const [executionMode, setExecutionMode] = useState<QuantExecutionMode>("taker_market");
  const [includeFunding, setIncludeFunding] = useState(true);
  const [regimeFilter, setRegimeFilter] = useState(true);
  const [historyStatus, setHistoryStatus] = useState<QuantHistorySyncStatus | null>(null);
  const [historySyncBusy, setHistorySyncBusy] = useState(false);

  // API key & Feishu/Telegram settings form
  const [simKey, setSimKey] = useState({ apiKey: "", secretKey: "", passphrase: "" });
  const [liveKey, setLiveKey] = useState({ apiKey: "", secretKey: "", passphrase: "" });
  const [feishuEnabled, setFeishuEnabled] = useState(true);
  const [feishuUrl, setFeishuUrl] = useState("");
  const [feishuSecret, setFeishuSecret] = useState("");
  const [telegramEnabled, setTelegramEnabled] = useState(false);
  const [telegramToken, setTelegramToken] = useState("");
  const [telegramChatId, setTelegramChatId] = useState("");
  const [telegramApiBase, setTelegramApiBase] = useState("");
  const [dailyReportEnabled, setDailyReportEnabled] = useState(true);
  const [maxSpreadBps, setMaxSpreadBps] = useState("25");
  const [macroShieldEnabled, setMacroShieldEnabled] = useState(true);
  const [macroShield, setMacroShield] = useState<MacroShieldResponse | null>(null);

  const loadDashboard = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [data, shRes] = await Promise.all([
        api.getQuantDashboard(),
        api.getMacroShield(false).catch(() => null),
      ]);
      setSnapshot(data);
      if (shRes) setMacroShield(shRes);
      setQuantRunningCount(data.bots.filter((b) => b.status === "running").length);
      setFeishuEnabled(data.global_config.feishu_enabled);
      setFeishuUrl(data.global_config.feishu_webhook_url);
      setTelegramEnabled(data.global_config.telegram_enabled);
      setTelegramChatId(data.global_config.telegram_chat_id);
      setTelegramApiBase(data.global_config.telegram_api_base);
      setDailyReportEnabled(data.global_config.daily_report_enabled);
      setMaxSpreadBps(String(data.global_config.max_spread_bps));
      setMacroShieldEnabled(data.global_config.macro_shield_enabled ?? true);
      setErrMsg(null);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "Failed to load quant console data");
    } finally {
      if (!silent) setLoading(false);
    }
  }, [setQuantRunningCount]);

  useEffect(() => {
    void loadDashboard(false);
  }, [loadDashboard]);

  useEffect(() => {
    if (quantUpdateSeq > 0) void loadDashboard(true);
  }, [quantUpdateSeq, loadDashboard]);

  const loadInstruments = useCallback(async (env: QuantEnv) => {
    setInstLoading(true);
    try {
      const list = await api.listQuantInstruments(env);
      setInstruments(list);
    } catch {
      setInstruments([]);
    } finally {
      setInstLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tab === "workshop") void loadInstruments(botEnv);
  }, [tab, botEnv, loadInstruments]);

  const loadHistoryStatus = useCallback(async (syms: string[], iv: string) => {
    if (!syms.length) return;
    try {
      const st = await api.getQuantHistoryStatus(syms, iv);
      setHistoryStatus(st);
    } catch {
      // Ignore transient query failure
    }
  }, []);

  useEffect(() => {
    if (tab !== "workshop") return;
    void loadHistoryStatus(selectedSymbols, interval);
  }, [tab, selectedSymbols, interval, loadHistoryStatus]);

  useEffect(() => {
    if (tab !== "workshop" || historyStatus?.status !== "running") return;
    const timer = window.setInterval(() => {
      if (isTabHidden()) return;
      void loadHistoryStatus(selectedSymbols, interval);
    }, 1500);
    return () => window.clearInterval(timer);
  }, [tab, historyStatus?.status, selectedSymbols, interval, loadHistoryStatus]);

  const cfg = snapshot?.global_config;
  const creds = snapshot?.credentials;
  const baskets = snapshot?.baskets ?? [];
  const bots = snapshot?.bots ?? [];
  const orders = snapshot?.recent_orders ?? [];

  const activeBalance = useMemo(() => {
    if (!creds || !cfg) return null;
    return creds[cfg.active_env]?.last_balance_usdt ?? null;
  }, [creds, cfg]);

  const totalBotSummary = useMemo(() => {
    let budget = 0;
    let equity = 0;
    for (const b of bots) {
      budget += b.budget_usdt;
      equity += Number(b.state?.equity_usdt ?? b.budget_usdt);
    }
    const pnl = equity - budget;
    return { budget, equity, pnl, pct: budget > 0 ? (pnl / budget) * 100 : 0 };
  }, [bots]);

  const filteredInstruments = useMemo(() => {
    return instruments.filter((it) => (instMode === "swap" ? it.inst_type === "SWAP" : it.inst_type === "SPOT"));
  }, [instruments, instMode]);

  const estimatedBacktestBars = useMemo(() => {
    if (!backtestStartDate || !backtestEndDate) return 0;
    const startMs = new Date(`${backtestStartDate}T00:00:00`).getTime();
    const endMs = Math.min(Date.now(), new Date(`${backtestEndDate}T23:59:59`).getTime());
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return 0;
    const stepSec = INTERVAL_SEC_MAP[interval] ?? 900;
    return Math.max(1, Math.round((endMs - startMs) / 1000 / stepSec));
  }, [backtestStartDate, backtestEndDate, interval]);

  const handleSelectBacktestPreset = (preset: Exclude<BacktestDatePreset, "custom">) => {
    const daysMap: Record<Exclude<BacktestDatePreset, "custom">, number> = {
      "7d": 7,
      "30d": 30,
      "90d": 90,
      "1y": 365,
      "3y": 1095,
      "10y": 3650,
    };
    setBacktestPreset(preset);
    setBacktestStartDate(shiftDaysDateInput(daysMap[preset]));
    setBacktestEndDate(toLocalDateInputValue(new Date()));
  };

  const applyBasket = (bid: string, targetMode: QuantInstrumentMode = instMode) => {
    setBasketId(bid);
    const b = baskets.find((x) => x.id === bid);
    if (!b) return;
    setSelectedSymbols(targetMode === "swap" ? [...b.swap_symbols] : [...b.spot_symbols]);
  };

  const selectStrategyPreset = (card: (typeof STRATEGY_CARDS)[number]) => {
    setStrategyType(card.id);
    setInstMode(card.defaultMode);
    setInterval(card.defaultInterval);
    setBotName(`$10 ${STRATEGY_LABEL[card.id]}`);
    setExecutionMode(card.id === "spot_grid" ? "maker_limit" : "taker_market");
    if (card.id === "spot_grid") {
      setSelectedSymbols(card.defaultMode === "spot" ? ["SOL-USDT"] : ["SOL-USDT-SWAP"]);
    } else {
      applyBasket(basketId, card.defaultMode);
    }
    setBacktestRes(null);
    setWfRes(null);
  };

  const toggleSymbol = (instId: string) => {
    setSelectedSymbols((prev) => {
      if (strategyType === "spot_grid") return [instId];
      if (prev.includes(instId)) return prev.length > 1 ? prev.filter((s) => s !== instId) : prev;
      return [...prev, instId];
    });
  };

  const handleRecommendGrid = async () => {
    const sym = selectedSymbols[0];
    if (!sym) return;
    setBusyAction("grid_rec");
    try {
      const rec = await api.recommendQuantGrid({ symbol: sym, interval, grid_count: Number(gridCount) || 8 });
      setGridLower(String(rec.lower_price));
      setGridUpper(String(rec.upper_price));
      showToast(`Recommended range for ${sym}: ${rec.lower_price} ~ ${rec.upper_price} (~${rec.profit_per_grid_pct}% profit/grid)`);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "Failed to recommend grid range");
    } finally {
      setBusyAction(null);
    }
  };

  const buildParamsPayload = (): Record<string, unknown> => {
    const base: Record<string, unknown> = {
      execution_mode: executionMode,
      regime_filter: regimeFilter,
      include_funding: includeFunding,
    };
    if (strategyType !== "spot_grid") return base;
    return {
      ...base,
      grid_count: Math.max(3, Math.min(30, Number(gridCount) || 8)),
      ...(Number(gridLower) > 0 ? { lower_price: Number(gridLower) } : {}),
      ...(Number(gridUpper) > 0 ? { upper_price: Number(gridUpper) } : {}),
    };
  };

  const resolveBacktestTimestamps = (): { startSec: number; endSec: number } | null => {
    if (!backtestStartDate || !backtestEndDate) {
      setErrMsg("Please select backtest start and end dates");
      return null;
    }
    const startSec = Math.floor(new Date(`${backtestStartDate}T00:00:00`).getTime() / 1000);
    const rawEndSec = Math.floor(new Date(`${backtestEndDate}T23:59:59`).getTime() / 1000);
    const endSec = Math.min(Math.floor(Date.now() / 1000), rawEndSec);
    if (!Number.isFinite(startSec) || !Number.isFinite(endSec) || endSec <= startSec) {
      setErrMsg("Backtest end date must be after start date");
      return null;
    }
    return { startSec, endSec };
  };

  const handleSyncHistory = async () => {
    const range = resolveBacktestTimestamps();
    if (!range) return;
    setHistorySyncBusy(true);
    setErrMsg(null);
    try {
      const st = await api.syncQuantHistory({
        symbols: selectedSymbols,
        interval,
        start_time: range.startSec,
        end_time: range.endSec,
        include_funding: includeFunding,
      });
      setHistoryStatus(st);
      showToast("Started resumable background historical bar sync; watch progress below");
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "Failed to start historical data sync");
    } finally {
      setHistorySyncBusy(false);
    }
  };

  const handleCancelHistorySync = async () => {
    setHistorySyncBusy(true);
    try {
      const st = await api.cancelQuantHistorySync();
      setHistoryStatus(st);
      showToast("Sync paused; downloaded bars are saved locally");
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "Failed to cancel sync");
    } finally {
      setHistorySyncBusy(false);
    }
  };

  const handleRunBacktest = async () => {
    const range = resolveBacktestTimestamps();
    if (!range) return;
    setBacktestLoading(true);
    setErrMsg(null);
    try {
      const res = await api.runQuantBacktest({
        strategy_type: strategyType,
        instrument_mode: instMode,
        symbols: selectedSymbols,
        interval,
        budget_usdt: Math.max(1, Number(budgetUsdt) || 10),
        leverage_mode: leverageMode,
        max_leverage: instMode === "spot" ? 1 : maxLeverage,
        risk_per_trade_pct: Math.max(0.5, Number(riskPerTradePct) || 3),
        max_daily_loss_pct: Math.max(1, Number(maxDailyLossPct) || 8),
        max_drawdown_pct: Math.max(2, Number(maxDrawdownPct) || 15),
        execution_mode: executionMode,
        include_funding: includeFunding,
        regime_filter: regimeFilter,
        start_time: range.startSec,
        end_time: range.endSec,
        params: buildParamsPayload(),
      });
      setBacktestRes(res);
      setLastQuantBacktest(res);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "Backtest execution failed");
    } finally {
      setBacktestLoading(false);
    }
  };

  const handleRunWalkForward = async () => {
    const range = resolveBacktestTimestamps();
    if (!range) return;
    setWfLoading(true);
    setErrMsg(null);
    try {
      const res = await api.runQuantWalkForward({
        strategy_type: strategyType,
        instrument_mode: instMode,
        symbols: selectedSymbols,
        interval,
        budget_usdt: Math.max(1, Number(budgetUsdt) || 10),
        leverage_mode: leverageMode,
        max_leverage: instMode === "spot" ? 1 : maxLeverage,
        risk_per_trade_pct: Math.max(0.5, Number(riskPerTradePct) || 3),
        max_daily_loss_pct: Math.max(1, Number(maxDailyLossPct) || 8),
        max_drawdown_pct: Math.max(2, Number(maxDrawdownPct) || 15),
        execution_mode: executionMode,
        include_funding: includeFunding,
        regime_filter: regimeFilter,
        start_time: range.startSec,
        end_time: range.endSec,
        folds: 4,
        train_ratio: 0.7,
        params: buildParamsPayload(),
      });
      setWfRes(res);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "Walk-forward validation failed");
    } finally {
      setWfLoading(false);
    }
  };

  const handleCreateBot = async () => {
    setBusyAction("create_bot");
    setErrMsg(null);
    try {
      await api.createQuantBot({
        name: botName.trim() || "OKX Quant Bot",
        env: botEnv,
        strategy_type: strategyType,
        instrument_mode: instMode,
        basket_id: basketId,
        symbols: selectedSymbols,
        interval,
        budget_usdt: Math.max(1, Number(budgetUsdt) || 10),
        leverage_mode: leverageMode,
        max_leverage: instMode === "spot" ? 1 : maxLeverage,
        risk_per_trade_pct: Math.max(0.5, Number(riskPerTradePct) || 3),
        max_daily_loss_pct: Math.max(1, Number(maxDailyLossPct) || 8),
        max_drawdown_pct: Math.max(2, Number(maxDrawdownPct) || 15),
        params: buildParamsPayload(),
        auto_start: autoStartOnCreate,
      });
      await loadDashboard(true);
      setTab("bots");
      showToast(autoStartOnCreate ? "Bot created and started" : "Bot saved to dashboard");
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "Failed to create bot");
    } finally {
      setBusyAction(null);
    }
  };

  const handleBotAction = async (bot: QuantBot, act: "start" | "pause" | "close" | "delete") => {
    if (act === "close" && !window.confirm(`Market-close all positions for "${bot.name}" immediately?`)) return;
    if (act === "delete" && !window.confirm(`Delete bot "${bot.name}" and its local records?`)) return;
    setBusyAction(`${act}:${bot.id}`);
    setErrMsg(null);
    try {
      if (act === "start") await api.startQuantBot(bot.id);
      else if (act === "pause") await api.pauseQuantBot(bot.id);
      else if (act === "close") await api.closeQuantBotAll(bot.id);
      else await api.deleteQuantBot(bot.id);
      await loadDashboard(true);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "Action failed");
    } finally {
      setBusyAction(null);
    }
  };

  const handleEmergencyStop = async () => {
    if (!window.confirm("⚠️ Emergency Stop: Market-close ALL running bot positions, halt all strategies, and re-lock live trading. Continue?")) return;
    setBusyAction("emergency_stop");
    setErrMsg(null);
    try {
      const res = await api.emergencyStopQuant();
      await loadDashboard(true);
      showToast(`Emergency stop complete (${res.stopped_count} bot(s) halted)`);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "Emergency stop failed");
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleEnv = async (target: QuantEnv) => {
    if (target === "live" && !cfg?.live_unlocked) {
      setUnlockPhrase("");
      setUnlockModalOpen(true);
      return;
    }
    setBusyAction("switch_env");
    try {
      await api.patchQuantConfig(target === "simulated" ? { lock_live: true } : { active_env: "live" });
      await loadDashboard(true);
      showToast(target === "simulated" ? "Switched to demo mode and re-locked live trading" : "Switched to live mode view");
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "Failed to switch environment");
    } finally {
      setBusyAction(null);
    }
  };

  const handleConfirmLiveUnlock = async () => {
    setBusyAction("unlock_live");
    setErrMsg(null);
    try {
      await api.patchQuantConfig({ active_env: "live", unlock_confirm_phrase: unlockPhrase.trim() });
      setUnlockModalOpen(false);
      setBotEnv("live");
      await loadDashboard(true);
      showToast("Live safety lock unlocked; review budgets and risk limits carefully");
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "Failed to unlock live mode");
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveAndVerifyCred = async (env: QuantEnv) => {
    const form = env === "simulated" ? simKey : liveKey;
    setBusyAction(`cred:${env}`);
    setErrMsg(null);
    try {
      if (form.apiKey.trim() || form.secretKey.trim() || form.passphrase.trim()) {
        await api.saveQuantCredentials({
          env,
          api_key: form.apiKey.trim(),
          secret_key: form.secretKey.trim(),
          passphrase: form.passphrase.trim(),
        });
      }
      const status = await api.verifyQuantCredentials(env);
      if (env === "simulated") setSimKey({ apiKey: "", secretKey: "", passphrase: "" });
      else setLiveKey({ apiKey: "", secretKey: "", passphrase: "" });
      await loadDashboard(true);
      showToast(`${env === "simulated" ? "Demo" : "Live"} connection verified. Available balance: ${status.last_balance_usdt ?? 0} USDT`);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "Failed to save or verify credentials");
    } finally {
      setBusyAction(null);
    }
  };

  const handleJumpBotToChart = (bot: QuantBot) => {
    const targetSym = Object.keys((bot.state?.positions as Record<string, unknown>) || {})[0] || bot.symbols[0];
    if (!targetSym) return;
    const markers: ScriptTradeMarker[] = orders
      .filter((o) => o.bot_id === bot.id && o.symbol === targetSym && o.status === "filled")
      .map((o) => ({
        time: o.created_at,
        position: o.side === "buy" ? ("belowBar" as const) : ("aboveBar" as const),
        shape: o.side === "buy" ? ("arrowUp" as const) : ("arrowDown" as const),
        color: o.side === "buy" ? "#26a69a" : "#ef5350",
        text: ACTION_LABEL[o.action] || o.action,
      }))
      .sort((a, b) => a.time - b.time);
    jumpToChartWithMarkers(targetSym, bot.interval as Interval, {
      name: `Bot Fills (${bot.name})`,
      visible: true,
      plots: [],
      markers,
    });
  };

  const handleJumpBacktestToChart = () => {
    if (!backtestRes || !backtestRes.symbols.length) return;
    const sym = backtestRes.symbols[0];
    const markers: ScriptTradeMarker[] = [];
    for (const tr of backtestRes.trades.filter((t) => t.symbol === sym)) {
      markers.push({
        time: tr.entry_time,
        position: tr.side === "long" ? "belowBar" : "aboveBar",
        shape: tr.side === "long" ? "arrowUp" : "arrowDown",
        color: tr.side === "long" ? "#26a69a" : "#ef5350",
        text: tr.side === "long" ? `Long ${tr.leverage}x` : `Short ${tr.leverage}x`,
      });
      markers.push({
        time: tr.exit_time,
        position: tr.side === "long" ? "aboveBar" : "belowBar",
        shape: tr.side === "long" ? "arrowDown" : "arrowUp",
        color: tr.pnl_usdt >= 0 ? "#26a69a" : "#f59e0b",
        text: `${tr.pnl_usdt >= 0 ? "+" : ""}${tr.pnl_usdt.toFixed(2)}`,
      });
    }
    markers.sort((a, b) => a.time - b.time);
    jumpToChartWithMarkers(sym, backtestRes.interval as Interval, {
      name: `Quant Backtest (${STRATEGY_LABEL[backtestRes.strategy_type]})`,
      visible: true,
      plots: [],
      markers,
    });
  };

  const hasAnyVerified = Boolean(creds?.simulated?.verified || creds?.live?.verified);

  return (
    <div className="fixed inset-0 z-50 bg-[var(--tv-bg)] text-[var(--tv-text)] flex flex-col overflow-hidden select-none">
      {/* Top safety status bar */}
      <header className="shrink-0 border-b border-[var(--tv-border)] bg-[var(--tv-panel)] px-3 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setQuantFullscreen(false)}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--tv-border)] hover:bg-[var(--tv-panel-hover)] text-xs cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Chart</span>
          </button>
          <div className="flex items-center gap-2">
            <Bot className="w-5 h-5 text-[var(--tv-accent)]" />
            <div>
              <div className="text-sm font-bold leading-tight">OKX Automated Quant Console</div>
              <div className="text-[10px] text-[var(--tv-text-muted)]">US Equity Spot/Perps + Crypto · 24/7 Automated Risk Guard</div>
            </div>
          </div>

          <div className="hidden md:flex items-center gap-1 ml-2 p-0.5 rounded-lg bg-[var(--tv-bg)] border border-[var(--tv-border)] text-xs">
            <button
              type="button"
              onClick={() => void handleToggleEnv("simulated")}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-md cursor-pointer transition ${
                cfg?.active_env !== "live" ? "bg-[#26a69a] text-white font-semibold" : "text-[var(--tv-text-muted)] hover:text-[var(--tv-text)]"
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Demo Mode (Safe)</span>
            </button>
            <button
              type="button"
              onClick={() => void handleToggleEnv("live")}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-md cursor-pointer transition ${
                cfg?.active_env === "live" && cfg?.live_unlocked
                  ? "bg-[#ef5350] text-white font-semibold"
                  : "text-[var(--tv-text-muted)] hover:text-[var(--tv-text)]"
              }`}
            >
              {cfg?.live_unlocked ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
              <span>{cfg?.live_unlocked ? "Live (Unlocked)" : "Switch to Live"}</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {macroShield && (
            <div
              data-testid="quant-macro-shield-pill"
              className={`hidden md:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border font-medium ${
                !macroShieldEnabled
                  ? "bg-[var(--tv-bg)] border-[var(--tv-border)] text-[var(--tv-text-muted)]"
                  : macroShield.regime === "OFFENSIVE"
                    ? "bg-[#26a69a]/12 border-[#26a69a]/40 text-[#26a69a]"
                    : macroShield.regime === "NEUTRAL"
                      ? "bg-[#f59e0b]/12 border-[#f59e0b]/40 text-[#f59e0b]"
                      : "bg-[#ef5350]/12 border-[#ef5350]/40 text-[#ef5350]"
              }`}
              title={macroShield.summary}
            >
              {macroShield.regime === "DEFENSIVE" ? <ShieldAlert className="w-3.5 h-3.5" /> : <ShieldCheck className="w-3.5 h-3.5" />}
              <span>{macroShieldEnabled ? `Macro Shield: ${macroShield.label} (${macroShield.score.toFixed(0)} pts · ${macroShield.size_multiplier}x)` : "Macro Shield Off"}</span>
            </div>
          )}
          <div className="hidden sm:flex items-center gap-3 px-3 py-1.5 rounded-lg bg-[var(--tv-bg)] border border-[var(--tv-border)]">
            <span className="flex items-center gap-1 text-[var(--tv-text-muted)]">
              <Wallet className="w-3.5 h-3.5 text-[var(--tv-accent)]" />
              <span>OKX Avail:</span>
              <strong className="font-mono text-[var(--tv-text)]">
                {activeBalance !== null ? `${activeBalance.toFixed(2)} USDT` : "Not Tested"}
              </strong>
            </span>
            <span className="h-3.5 w-px bg-[var(--tv-border)]" />
            <span className="text-[var(--tv-text-muted)]">
              Bot Equity:
              <strong className="ml-1 font-mono text-[var(--tv-text)]">{totalBotSummary.equity.toFixed(2)}</strong>
              <span className={`ml-1 font-mono ${totalBotSummary.pnl >= 0 ? "text-[#26a69a]" : "text-[#ef5350]"}`}>
                ({totalBotSummary.pct >= 0 ? "+" : ""}{totalBotSummary.pct.toFixed(2)}%)
              </span>
            </span>
          </div>

          <button
            type="button"
            onClick={() => void loadDashboard(false)}
            className="p-2 rounded-lg border border-[var(--tv-border)] hover:bg-[var(--tv-panel-hover)] text-[var(--tv-text-muted)] cursor-pointer"
            title="Refresh latest status"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin text-[var(--tv-accent)]" : ""}`} />
          </button>

          <button
            type="button"
            disabled={busyAction === "emergency_stop"}
            onClick={() => void handleEmergencyStop()}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#ef5350] hover:bg-[#e53935] text-white font-semibold shadow-sm cursor-pointer disabled:opacity-60"
          >
            <OctagonAlert className="w-4 h-4" />
            <span>Close All / Emergency Stop</span>
          </button>
        </div>
      </header>

      {/* Secondary tab bar */}
      <nav className="shrink-0 border-b border-[var(--tv-border)] bg-[var(--tv-panel)]/70 px-3 sm:px-5 flex items-center gap-1 overflow-x-auto no-scrollbar text-xs">
        {([
          { id: "bots", icon: TrendingUp, label: `Bots (${bots.length})` },
          { id: "workshop", icon: Wrench, label: "Strategy Workshop · New & Backtest" },
          { id: "orders", icon: Activity, label: `Fills & Risk Logs (${orders.length})` },
          { id: "settings", icon: KeyRound, label: "API Keys & Alerts" },
        ] as const).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`flex items-center gap-1.5 px-3.5 py-2.5 border-b-2 shrink-0 cursor-pointer transition ${
              tab === item.id
                ? "border-[var(--tv-accent)] text-[var(--tv-accent)] font-semibold"
                : "border-transparent text-[var(--tv-text-muted)] hover:text-[var(--tv-text)]"
            }`}
          >
            <item.icon className="w-3.5 h-3.5" />
            <span>{item.label}</span>
          </button>
        ))}
      </nav>

      {/* Error banner */}
      {errMsg && (
        <div className="shrink-0 mx-4 mt-3 px-3.5 py-2 rounded-lg border border-[#ef5350]/40 bg-[#ef5350]/12 text-[#ef5350] text-xs flex items-center justify-between gap-2">
          <span className="flex items-center gap-2"><AlertTriangle className="w-4 h-4 shrink-0" /><span>{errMsg}</span></span>
          <button type="button" onClick={() => setErrMsg(null)} className="p-0.5 cursor-pointer"><X className="w-3.5 h-3.5" /></button>
        </div>
      )}

      {/* Main scroll area */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-5 select-text">
        {/* ==================== TAB 1: Bots Dashboard ==================== */}
        {tab === "bots" && (
          <div className="max-w-7xl mx-auto space-y-4">
            {!hasAnyVerified && (
              <div className="rounded-xl border border-[#2962ff]/40 bg-[#2962ff]/8 p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="text-sm font-semibold text-[var(--tv-text)] flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-[var(--tv-accent)]" />
                    <span>Quick Start in 3 Steps (Demo First, Zero Risk)</span>
                  </div>
                  <div className="text-xs text-[var(--tv-text-muted)] leading-relaxed">
                    ① Switch to Demo Trading on OKX and create a Demo API Key (enable only "Read" + "Trade", never "Withdraw") →
                    ② Enter credentials on the right and verify connection → ③ Backtest with $10 in Strategy Workshop, then launch all three strategies side by side.
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setTab("settings")}
                    className="px-3 py-1.5 rounded-lg bg-[var(--tv-accent)] text-white text-xs font-medium cursor-pointer"
                  >
                    Enter Demo Keys
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab("workshop")}
                    className="px-3 py-1.5 rounded-lg border border-[var(--tv-border)] bg-[var(--tv-panel)] text-xs cursor-pointer"
                  >
                    Try Backtest First
                  </button>
                </div>
              </div>
            )}

            {bots.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--tv-border)] bg-[var(--tv-panel)]/50 p-10 text-center space-y-3">
                <Bot className="w-10 h-10 text-[var(--tv-text-muted)] mx-auto opacity-60" />
                <div className="text-sm font-medium">No quant bots created yet</div>
                <div className="text-xs text-[var(--tv-text-muted)]">
                  Open Strategy Workshop to pick Trend Breakout, Auto Grid, or Momentum Rotation, allocate 10 USDT per bot, and compare performance.
                </div>
                <button
                  type="button"
                  onClick={() => setTab("workshop")}
                  className="px-4 py-2 rounded-lg bg-[var(--tv-accent)] text-white text-xs font-medium cursor-pointer"
                >
                  Open Strategy Workshop
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {bots.map((bot) => {
                  const eq = Number(bot.state?.equity_usdt ?? bot.budget_usdt);
                  const pnl = eq - bot.budget_usdt;
                  const pct = bot.budget_usdt > 0 ? (pnl / bot.budget_usdt) * 100 : 0;
                  const positions = Object.entries((bot.state?.positions as Record<string, Record<string, unknown>>) || {});
                  const gridCountHolding = Object.keys((bot.state?.grid_lots as Record<string, unknown>) || {}).length;
                  const statusBadge =
                    bot.status === "running"
                      ? { txt: "Running", cls: "bg-[#26a69a]/20 text-[#26a69a]" }
                      : bot.status === "halted"
                        ? { txt: "Halted (Risk)", cls: "bg-[#ef5350]/20 text-[#ef5350]" }
                        : { txt: "Paused", cls: "bg-[var(--tv-bg)] text-[var(--tv-text-muted)]" };

                  return (
                    <div key={bot.id} className="rounded-xl border border-[var(--tv-border)] bg-[var(--tv-panel)] p-4 flex flex-col gap-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${bot.env === "live" ? "bg-[#ef5350]/20 text-[#ef5350]" : "bg-[#26a69a]/20 text-[#26a69a]"}`}>
                              {bot.env === "live" ? "Live" : "Demo"}
                            </span>
                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${statusBadge.cls}`}>
                              {statusBadge.txt}
                            </span>
                            <span className="px-1.5 py-0.5 rounded text-[10px] bg-[var(--tv-bg)] border border-[var(--tv-border)]">
                              {STRATEGY_LABEL[bot.strategy_type]}
                            </span>
                          </div>
                          <h3 className="mt-1.5 text-sm font-bold truncate">{bot.name}</h3>
                          <div className="text-[11px] text-[var(--tv-text-muted)] truncate">
                            {bot.interval} · {bot.instrument_mode === "swap" ? `Perp Isolated (≤${bot.max_leverage}x)` : "Spot 1x"} · {bot.symbols.join(", ")}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-base font-mono font-bold">{eq.toFixed(2)} <span className="text-[10px] font-normal text-[var(--tv-text-muted)]">USDT</span></div>
                          <div className={`text-xs font-mono font-medium ${pnl >= 0 ? "text-[#26a69a]" : "text-[#ef5350]"}`}>
                            {pnl >= 0 ? "+" : ""}{pnl.toFixed(2)} ({pct >= 0 ? "+" : ""}{pct.toFixed(2)}%)
                          </div>
                        </div>
                      </div>

                      <div className="rounded-lg bg-[var(--tv-bg)]/60 border border-[var(--tv-border)]/60 px-2 py-1">
                        <MiniEquitySparkline points={bot.equity_curve} base={bot.budget_usdt} />
                      </div>

                      <div className="text-[11px] space-y-1">
                        <div className="flex justify-between text-[var(--tv-text-muted)]">
                          <span>Budget: {bot.budget_usdt.toFixed(2)} USDT</span>
                          <span>Limits: Day -{bot.max_daily_loss_pct}% / DD -{bot.max_drawdown_pct}%</span>
                        </div>
                        {positions.length > 0 ? (
                          <div className="space-y-1 pt-1">
                            {positions.map(([sym, pos]) => (
                              <div key={sym} className="px-2 py-1 rounded bg-[var(--tv-bg)] border border-[var(--tv-border)] flex items-center justify-between text-[11px]">
                                <span className="font-mono font-medium">
                                  {sym} <span className={pos.side === "long" ? "text-[#26a69a]" : "text-[#ef5350]"}>{pos.side === "long" ? "Long" : "Short"} {String(pos.leverage ?? 1)}x</span>
                                </span>
                                <span className="font-mono text-[var(--tv-text-muted)]">
                                  Entry {formatPrice(Number(pos.entry_px ?? 0))} · SL {pos.stop_loss ? formatPrice(Number(pos.stop_loss)) : "--"}
                                </span>
                              </div>
                            ))}
                          </div>
                        ) : gridCountHolding > 0 ? (
                          <div className="px-2 py-1 rounded bg-[var(--tv-bg)] border border-[var(--tv-border)] text-[11px] text-[var(--tv-text-muted)]">
                            Grid currently holds <strong className="text-[var(--tv-text)]">{gridCountHolding}</strong> spot lot(s), awaiting sell triggers
                          </div>
                        ) : (
                          <div className="text-[var(--tv-text-muted)] truncate">
                            Note: {bot.halt_reason || String(bot.state?.last_note || "Flat / Standing by")}
                          </div>
                        )}
                      </div>

                      <div className="pt-2 border-t border-[var(--tv-border)] flex flex-wrap items-center justify-between gap-1.5 text-xs">
                        <div className="flex items-center gap-1.5">
                          {bot.status === "running" ? (
                            <button
                              type="button"
                              disabled={busyAction === `pause:${bot.id}`}
                              onClick={() => void handleBotAction(bot, "pause")}
                              className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#f59e0b]/18 text-[#f59e0b] hover:bg-[#f59e0b]/28 cursor-pointer"
                            >
                              <Pause className="w-3.5 h-3.5" /><span>Pause</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={busyAction === `start:${bot.id}`}
                              onClick={() => void handleBotAction(bot, "start")}
                              className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#26a69a] text-white hover:opacity-90 cursor-pointer"
                            >
                              <Play className="w-3.5 h-3.5" /><span>Start</span>
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busyAction === `close:${bot.id}`}
                            onClick={() => void handleBotAction(bot, "close")}
                            className="px-2.5 py-1 rounded border border-[#ef5350]/40 text-[#ef5350] hover:bg-[#ef5350]/12 cursor-pointer"
                          >
                            Close
                          </button>
                        </div>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleJumpBotToChart(bot)}
                            className="flex items-center gap-1 px-2 py-1 rounded border border-[var(--tv-border)] hover:border-[var(--tv-accent)] text-[11px] cursor-pointer"
                            title="Jump to chart to view live price and trade markers"
                          >
                            <ExternalLink className="w-3 h-3" /><span>Chart</span>
                          </button>
                          {bot.status !== "running" && (
                            <button
                              type="button"
                              disabled={busyAction === `delete:${bot.id}`}
                              onClick={() => void handleBotAction(bot, "delete")}
                              className="p-1.5 rounded text-[var(--tv-text-muted)] hover:text-[#ef5350] cursor-pointer"
                              title="Delete bot"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ==================== TAB 2: Strategy Workshop ==================== */}
        {tab === "workshop" && (
          <div className="max-w-7xl mx-auto space-y-5">
            {/* Step 1: Select strategy card */}
            <section className="space-y-2">
              <div className="text-xs font-semibold text-[var(--tv-text-muted)]">Step 1: Choose a no-code strategy template (run multiple bots simultaneously to compare)</div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {STRATEGY_CARDS.map((card) => {
                  const active = strategyType === card.id;
                  return (
                    <button
                      key={card.id}
                      type="button"
                      onClick={() => selectStrategyPreset(card)}
                      className={`text-left rounded-xl border p-3.5 cursor-pointer transition ${
                        active
                          ? "border-[var(--tv-accent)] bg-[#2962ff]/10 shadow-sm"
                          : "border-[var(--tv-border)] bg-[var(--tv-panel)] hover:border-[var(--tv-accent)]/50"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-sm">{card.title}</span>
                        <span className="px-2 py-0.5 rounded-full bg-[var(--tv-bg)] border border-[var(--tv-border)] text-[10px] text-[var(--tv-accent)] shrink-0">
                          {card.badge}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#26a69a] mt-1">{card.subtitle}</div>
                      <p className="text-[11px] text-[var(--tv-text-muted)] mt-2 leading-relaxed">{card.desc}</p>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Step 2 & 3: Parameters and symbol basket */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* Left: Parameter settings */}
              <div className="lg:col-span-5 rounded-xl border border-[var(--tv-border)] bg-[var(--tv-panel)] p-4 space-y-3.5 text-xs">
                <div className="font-bold text-sm">Step 2: Capital, Dynamic Leverage & Risk Limits</div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-[11px] text-[var(--tv-text-muted)]">Bot Name</label>
                    <input
                      value={botName}
                      onChange={(e) => setBotName(e.target.value)}
                      className="mt-1 w-full px-2.5 py-1.5 rounded bg-[var(--tv-bg)] border border-[var(--tv-border)] outline-none focus:border-[var(--tv-accent)]"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-[var(--tv-text-muted)]">Environment</label>
                    <div className="mt-1 grid grid-cols-2 gap-1 p-0.5 rounded bg-[var(--tv-bg)] border border-[var(--tv-border)]">
                      <button
                        type="button"
                        onClick={() => setBotEnv("simulated")}
                        className={`py-1 rounded cursor-pointer ${botEnv === "simulated" ? "bg-[#26a69a] text-white font-medium" : "text-[var(--tv-text-muted)]"}`}
                      >
                        Demo
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (!cfg?.live_unlocked) {
                            setUnlockPhrase("");
                            setUnlockModalOpen(true);
                          } else {
                            setBotEnv("live");
                          }
                        }}
                        className={`py-1 rounded cursor-pointer ${botEnv === "live" ? "bg-[#ef5350] text-white font-medium" : "text-[var(--tv-text-muted)]"}`}
                      >
                        Live
                      </button>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label className="text-[11px] text-[var(--tv-text-muted)]">Budget (USDT)</label>
                    <input
                      type="number"
                      min="1"
                      step="1"
                      value={budgetUsdt}
                      onChange={(e) => setBudgetUsdt(e.target.value)}
                      className="mt-1 w-full px-2.5 py-1.5 rounded bg-[var(--tv-bg)] border border-[var(--tv-border)] font-mono outline-none focus:border-[var(--tv-accent)]"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-[var(--tv-text-muted)]">Instrument Type</label>
                    <select
                      value={instMode}
                      onChange={(e) => {
                        const next = e.target.value as QuantInstrumentMode;
                        setInstMode(next);
                        applyBasket(basketId, next);
                      }}
                      className="mt-1 w-full px-2 py-1.5 rounded bg-[var(--tv-bg)] border border-[var(--tv-border)] outline-none"
                    >
                      <option value="swap">Perpetual Swap (Shortable)</option>
                      <option value="spot">Spot (1x, No Liq.)</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] text-[var(--tv-text-muted)]">Timeframe</label>
                    <select
                      value={interval}
                      onChange={(e) => setInterval(e.target.value as Interval)}
                      className="mt-1 w-full px-2 py-1.5 rounded bg-[var(--tv-bg)] border border-[var(--tv-border)] outline-none"
                    >
                      <option value="5m">5m</option>
                      <option value="15m">15m (Recommended)</option>
                      <option value="1h">1h (Recommended)</option>
                      <option value="4h">4h</option>
                      <option value="1d">1d</option>
                    </select>
                  </div>
                </div>

                {instMode === "swap" && (
                  <div className="rounded-lg border border-[var(--tv-border)] bg-[var(--tv-bg)]/60 p-3 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold">Dynamic Leverage (Isolated Only)</span>
                      <span className="font-mono text-[var(--tv-accent)] font-bold">Max {maxLeverage}x</span>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => setLeverageMode("volatility_target")}
                        className={`p-2 rounded border text-left cursor-pointer ${
                          leverageMode === "volatility_target" ? "border-[var(--tv-accent)] bg-[#2962ff]/12" : "border-[var(--tv-border)]"
                        }`}
                      >
                        <div className="font-semibold">Vol-Targeted (Default)</div>
                        <div className="text-[10px] text-[var(--tv-text-muted)]">Higher leverage on tight stops; cuts leverage in high vol</div>
                      </button>
                      <button
                        type="button"
                        onClick={() => setLeverageMode("signal_strength")}
                        className={`p-2 rounded border text-left cursor-pointer ${
                          leverageMode === "signal_strength" ? "border-[var(--tv-accent)] bg-[#2962ff]/12" : "border-[var(--tv-border)]"
                        }`}
                      >
                        <div className="font-semibold">Signal-Scaled (Aggressive)</div>
                        <div className="text-[10px] text-[var(--tv-text-muted)]">Boosts leverage on strong MA + volume confluence breakouts</div>
                      </button>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={50}
                      value={maxLeverage}
                      onChange={(e) => setMaxLeverage(Number(e.target.value))}
                      className="w-full accent-[#2962ff]"
                    />
                    <div className="flex justify-between text-[10px] text-[var(--tv-text-muted)]">
                      <span>1x Safe</span>
                      <span>10x</span>
                      <span>25x</span>
                      <span>50x Max (capped by OKX tier)</span>
                    </div>
                  </div>
                )}

                {strategyType === "spot_grid" && (
                  <div className="rounded-lg border border-[var(--tv-border)] bg-[var(--tv-bg)]/60 p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold">Grid Price Range (leave blank for auto)</span>
                      <button
                        type="button"
                        disabled={busyAction === "grid_rec"}
                        onClick={() => void handleRecommendGrid()}
                        className="px-2 py-1 rounded bg-[var(--tv-accent)]/20 text-[var(--tv-accent)] hover:bg-[var(--tv-accent)]/30 text-[11px] cursor-pointer"
                      >
                        {busyAction === "grid_rec" ? "Calculating..." : "Auto-Recommend Range"}
                      </button>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className="text-[10px] text-[var(--tv-text-muted)]">Lower Bound</label>
                        <input value={gridLower} onChange={(e) => setGridLower(e.target.value)} placeholder="Auto" className="mt-0.5 w-full px-2 py-1 rounded bg-[var(--tv-panel)] border border-[var(--tv-border)] font-mono" />
                      </div>
                      <div>
                        <label className="text-[10px] text-[var(--tv-text-muted)]">Upper Bound</label>
                        <input value={gridUpper} onChange={(e) => setGridUpper(e.target.value)} placeholder="Auto" className="mt-0.5 w-full px-2 py-1 rounded bg-[var(--tv-panel)] border border-[var(--tv-border)] font-mono" />
                      </div>
                      <div>
                        <label className="text-[10px] text-[var(--tv-text-muted)]">Grid Count</label>
                        <input type="number" min={3} max={30} value={gridCount} onChange={(e) => setGridCount(e.target.value)} className="mt-0.5 w-full px-2 py-1 rounded bg-[var(--tv-panel)] border border-[var(--tv-border)] font-mono" />
                      </div>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="text-[10px] text-[var(--tv-text-muted)]">Risk / Trade (%)</label>
                    <input type="number" step="0.5" value={riskPerTradePct} onChange={(e) => setRiskPerTradePct(e.target.value)} className="mt-0.5 w-full px-2 py-1 rounded bg-[var(--tv-bg)] border border-[var(--tv-border)] font-mono" />
                  </div>
                  <div>
                    <label className="text-[10px] text-[var(--tv-text-muted)]">Max Daily Loss (%)</label>
                    <input type="number" step="1" value={maxDailyLossPct} onChange={(e) => setMaxDailyLossPct(e.target.value)} className="mt-0.5 w-full px-2 py-1 rounded bg-[var(--tv-bg)] border border-[var(--tv-border)] font-mono" />
                  </div>
                  <div>
                    <label className="text-[10px] text-[var(--tv-text-muted)]">Max Drawdown (%)</label>
                    <input type="number" step="1" value={maxDrawdownPct} onChange={(e) => setMaxDrawdownPct(e.target.value)} className="mt-0.5 w-full px-2 py-1 rounded bg-[var(--tv-bg)] border border-[var(--tv-border)] font-mono" />
                  </div>
                </div>

                <div className="text-[11px] text-[var(--tv-text-muted)] bg-[var(--tv-bg)]/50 px-2.5 py-2 rounded border border-[var(--tv-border)]/70">
                  Risk Guard: {instMode === "swap" ? "Perp bots auto-close all positions and halt on limit breach to prevent liquidation." : "Spot bots halt new buys on limit breach while holding existing spot positions without panic-selling."}
                </div>

                {/* Institutional execution & risk options */}
                <div className="rounded-lg border border-[var(--tv-border)] bg-[var(--tv-bg)]/60 p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold">Execution Options (Synced: Backtest & Live)</span>
                    <div className="flex items-center gap-1 p-0.5 rounded bg-[var(--tv-panel)] border border-[var(--tv-border)] text-[10px]">
                      <button
                        type="button"
                        onClick={() => setExecutionMode("maker_limit")}
                        className={`px-2 py-0.5 rounded cursor-pointer ${executionMode === "maker_limit" ? "bg-[#26a69a] text-white font-semibold" : "text-[var(--tv-text-muted)]"}`}
                      >
                        Maker Limit (0.02% Fee)
                      </button>
                      <button
                        type="button"
                        onClick={() => setExecutionMode("taker_market")}
                        className={`px-2 py-0.5 rounded cursor-pointer ${executionMode === "taker_market" ? "bg-[var(--tv-accent)] text-white font-semibold" : "text-[var(--tv-text-muted)]"}`}
                      >
                        Taker Market
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-4 text-[11px]">
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input type="checkbox" checked={includeFunding} onChange={(e) => setIncludeFunding(e.target.checked)} />
                      <span>Simulate 8h Perp Funding</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input type="checkbox" checked={regimeFilter} onChange={(e) => setRegimeFilter(e.target.checked)} />
                      <span>Regime Filter (ADX+EMA)</span>
                    </label>
                  </div>
                </div>

                {/* Backtest date range & local historical store */}
                <div className="rounded-lg border border-[var(--tv-border)] bg-[var(--tv-bg)]/60 p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold">Backtest Range (supports 1–10y local 5m store)</span>
                    <div className="flex flex-wrap items-center gap-1">
                      {([
                        { id: "7d", label: "7D" },
                        { id: "30d", label: "30D" },
                        { id: "90d", label: "90D" },
                        { id: "1y", label: "1Y" },
                        { id: "3y", label: "3Y" },
                        { id: "10y", label: "10Y" },
                      ] as const).map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleSelectBacktestPreset(item.id)}
                          className={`px-2 py-0.5 rounded text-[10px] border cursor-pointer transition ${
                            backtestPreset === item.id
                              ? "border-[var(--tv-accent)] bg-[#2962ff]/15 text-[var(--tv-accent)] font-semibold"
                              : "border-[var(--tv-border)] text-[var(--tv-text-muted)] hover:text-[var(--tv-text)]"
                          }`}
                        >
                          {item.label}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => setBacktestPreset("custom")}
                        className={`px-2 py-0.5 rounded text-[10px] border cursor-pointer transition ${
                          backtestPreset === "custom"
                            ? "border-[var(--tv-accent)] bg-[#2962ff]/15 text-[var(--tv-accent)] font-semibold"
                            : "border-[var(--tv-border)] text-[var(--tv-text-muted)] hover:text-[var(--tv-text)]"
                        }`}
                      >
                        Custom
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-[10px] text-[var(--tv-text-muted)]">Start Date</label>
                      <input
                        type="date"
                        max={toLocalDateInputValue(new Date())}
                        value={backtestStartDate}
                        onChange={(e) => {
                          setBacktestStartDate(e.target.value);
                          setBacktestPreset("custom");
                        }}
                        className="mt-0.5 w-full px-2 py-1 rounded bg-[var(--tv-panel)] border border-[var(--tv-border)] font-mono text-[11px] outline-none focus:border-[var(--tv-accent)]"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-[var(--tv-text-muted)]">End Date</label>
                      <input
                        type="date"
                        max={toLocalDateInputValue(new Date())}
                        value={backtestEndDate}
                        onChange={(e) => {
                          setBacktestEndDate(e.target.value);
                          setBacktestPreset("custom");
                        }}
                        className="mt-0.5 w-full px-2 py-1 rounded bg-[var(--tv-panel)] border border-[var(--tv-border)] font-mono text-[11px] outline-none focus:border-[var(--tv-accent)]"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-[var(--tv-text-muted)]">
                    <span>
                      Est. <strong className="font-mono text-[var(--tv-text)]">{estimatedBacktestBars.toLocaleString("en-US")}</strong> {interval} bars
                      {estimatedBacktestBars > 3500 ? " · >3500 bars requires local sync first" : " · Ready for instant backtest"}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {historyStatus?.status === "running" ? (
                        <button
                          type="button"
                          disabled={historySyncBusy}
                          onClick={() => void handleCancelHistorySync()}
                          className="px-2 py-1 rounded border border-[#f59e0b]/50 text-[#f59e0b] hover:bg-[#f59e0b]/10 cursor-pointer"
                        >
                          Pause Sync (Resumable)
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={historySyncBusy}
                          onClick={() => void handleSyncHistory()}
                          className="flex items-center gap-1 px-2 py-1 rounded bg-[var(--tv-panel)] border border-[var(--tv-border)] hover:border-[var(--tv-accent)] text-[var(--tv-text)] cursor-pointer"
                        >
                          <Database className="w-3 h-3 text-[var(--tv-accent)]" />
                          <span>Sync Range to Local DB</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {historyStatus && (historyStatus.status === "running" || historyStatus.message || historyStatus.coverage.length > 0) && (
                    <div className="rounded bg-[var(--tv-panel)]/80 border border-[var(--tv-border)]/70 p-2 space-y-1.5 text-[10px]">
                      {historyStatus.status === "running" && (
                        <div className="space-y-1">
                          <div className="flex justify-between text-[var(--tv-accent)] font-medium">
                            <span>{historyStatus.message || "Syncing historical data..."}</span>
                            <span className="font-mono">{historyStatus.progress_pct.toFixed(1)}%</span>
                          </div>
                          <div className="w-full h-1.5 rounded bg-[var(--tv-bg)] overflow-hidden">
                            <div className="h-full bg-[var(--tv-accent)] transition-all" style={{ width: `${Math.min(100, historyStatus.progress_pct)}%` }} />
                          </div>
                        </div>
                      )}
                      {historyStatus.status !== "running" && historyStatus.message && (
                        <div className={historyStatus.status === "error" ? "text-[#ef5350]" : "text-[#26a69a]"}>
                          {historyStatus.message}
                        </div>
                      )}
                      {historyStatus.coverage.length > 0 && (
                        <div className="flex flex-wrap gap-x-3 gap-y-1 text-[var(--tv-text-muted)]">
                          {historyStatus.coverage.slice(0, 4).map((cov) => (
                            <span key={cov.symbol} className="font-mono">
                              {cov.symbol}: <strong className="text-[var(--tv-text)]">{cov.bar_count.toLocaleString("en-US")}</strong> bars
                              {cov.min_ts && cov.max_ts ? ` (${formatUnixTime(cov.min_ts, timezone).split(" ")[0]}~${formatUnixTime(cov.max_ts, timezone).split(" ")[0]})` : " (Not synced)"}
                              {cov.funding_count > 0 ? ` · ${cov.funding_count} funding` : ""}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <label className="flex items-center gap-1.5 text-[11px] cursor-pointer">
                    <input type="checkbox" checked={autoStartOnCreate} onChange={(e) => setAutoStartOnCreate(e.target.checked)} />
                    <span>Start immediately after creating</span>
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={backtestLoading}
                      onClick={() => void handleRunBacktest()}
                      className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[var(--tv-accent)] text-[var(--tv-accent)] hover:bg-[#2962ff]/10 font-medium cursor-pointer disabled:opacity-50"
                    >
                      <FlaskConical className="w-3.5 h-3.5" />
                      <span>{backtestLoading ? "Calculating..." : `Backtest $${budgetUsdt || 10}`}</span>
                    </button>
                    <button
                      type="button"
                      disabled={wfLoading}
                      onClick={() => void handleRunWalkForward()}
                      className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#26a69a] text-[#26a69a] hover:bg-[#26a69a]/10 font-medium cursor-pointer disabled:opacity-50"
                      title="Runs multi-fold in-sample optimization + out-of-sample blind tests to detect overfitting"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>{wfLoading ? "Validating..." : "Walk-Forward OOS Check"}</span>
                    </button>
                    <button
                      type="button"
                      disabled={busyAction === "create_bot"}
                      onClick={() => void handleCreateBot()}
                      className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--tv-accent)] text-white font-semibold hover:opacity-90 cursor-pointer disabled:opacity-50"
                    >
                      <Coins className="w-3.5 h-3.5" />
                      <span>Save & Create Bot</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Right: Quick baskets + live symbol rule picker */}
              <div className="lg:col-span-7 rounded-xl border border-[var(--tv-border)] bg-[var(--tv-panel)] p-4 flex flex-col gap-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-bold text-sm">Step 3: Apply a Symbol Basket or Customize ({selectedSymbols.length} selected)</div>
                  <span className="text-[11px] text-[var(--tv-text-muted)]">
                    {instLoading ? "Syncing live OKX min order rules..." : `Showing ${botEnv === "simulated" ? "demo" : "live"} tradable ${instMode === "swap" ? "perps" : "spot"}`}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {baskets.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => applyBasket(b.id, instMode)}
                      className={`p-2.5 rounded-lg border text-left cursor-pointer transition ${
                        basketId === b.id ? "border-[var(--tv-accent)] bg-[#2962ff]/10" : "border-[var(--tv-border)] bg-[var(--tv-bg)] hover:border-[var(--tv-accent)]/50"
                      }`}
                    >
                      <div className="font-semibold">{b.name}</div>
                      <div className="text-[10px] text-[var(--tv-text-muted)] mt-0.5 line-clamp-2">{b.description}</div>
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {selectedSymbols.map((sym) => (
                    <span key={sym} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--tv-accent)]/15 text-[var(--tv-accent)] font-mono text-[11px]">
                      <span>{sym}</span>
                      <button type="button" onClick={() => toggleSymbol(sym)} className="hover:text-[#ef5350] cursor-pointer"><X className="w-3 h-3" /></button>
                    </span>
                  ))}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-72 overflow-y-auto pr-1">
                  {filteredInstruments.map((rule) => {
                    const checked = selectedSymbols.includes(rule.inst_id);
                    const budgetNum = Math.max(1, Number(budgetUsdt) || 10);
                    const maxNotional = budgetNum * (rule.inst_type === "SWAP" ? Math.min(maxLeverage, rule.max_lever) : 1);
                    const overBudget = rule.min_notional_usdt !== null && rule.min_notional_usdt > maxNotional;
                    return (
                      <button
                        key={rule.inst_id}
                        type="button"
                        onClick={() => toggleSymbol(rule.inst_id)}
                        className={`p-2 rounded-lg border text-left cursor-pointer transition ${
                          checked ? "border-[var(--tv-accent)] bg-[#2962ff]/12" : "border-[var(--tv-border)] bg-[var(--tv-bg)]/60 hover:bg-[var(--tv-panel-hover)]"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-mono font-semibold truncate">{rule.inst_id}</span>
                          {rule.inst_type === "SWAP" && <span className="text-[10px] text-[var(--tv-text-muted)]">≤{rule.max_lever}x</span>}
                        </div>
                        <div className="text-[10px] text-[var(--tv-text-muted)] truncate mt-0.5">{rule.display_name}</div>
                        <div className="flex items-center justify-between mt-1 text-[10px] font-mono">
                          <span>{rule.last_price ? `$${formatPrice(rule.last_price)}` : "--"}</span>
                          <span className={overBudget ? "text-[#f59e0b]" : "text-[#26a69a]"}>
                            Min {rule.min_notional_usdt !== null ? `${rule.min_notional_usdt.toFixed(2)}U` : "--"}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Walk-Forward OOS Report */}
            {wfRes && (
              <div className="rounded-xl border border-[#26a69a]/40 bg-[var(--tv-panel)] p-4 space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-bold text-sm flex items-center gap-2">
                      <span>Walk-Forward OOS Anti-Overfit Report · {STRATEGY_LABEL[wfRes.strategy_type]}</span>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                        wfRes.overfit_risk === "low"
                          ? "bg-[#26a69a]/20 text-[#26a69a]"
                          : wfRes.overfit_risk === "medium"
                            ? "bg-[#f59e0b]/20 text-[#f59e0b]"
                            : "bg-[#ef5350]/20 text-[#ef5350]"
                      }`}>
                        Overfit Risk: {wfRes.overfit_risk === "low" ? "Low (Robust)" : wfRes.overfit_risk === "medium" ? "Medium (Watch)" : "High (Caution)"}
                      </span>
                    </div>
                    <div className="text-[11px] text-[var(--tv-text-muted)] mt-0.5">{wfRes.summary}</div>
                  </div>
                  <div className="text-[11px] font-mono text-[var(--tv-text-muted)]">
                    {(wfRes.bar_count ?? 0).toLocaleString("en-US")} {wfRes.interval} bars · {wfRes.folds.length} OOS folds
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {[
                    { k: "OOS Total Return", v: `${wfRes.oos_metrics.total_return_pct >= 0 ? "+" : ""}${wfRes.oos_metrics.total_return_pct.toFixed(2)}%`, cls: wfRes.oos_metrics.total_return_pct >= 0 ? "text-[#26a69a]" : "text-[#ef5350]" },
                    { k: "Avg OOS Return", v: `${wfRes.avg_out_sample_return_pct >= 0 ? "+" : ""}${wfRes.avg_out_sample_return_pct.toFixed(2)}%`, cls: "" },
                    { k: "Avg IS Return", v: `${wfRes.avg_in_sample_return_pct >= 0 ? "+" : ""}${wfRes.avg_in_sample_return_pct.toFixed(2)}%`, cls: "" },
                    { k: "WFE Ratio", v: wfRes.wfe_ratio.toFixed(2), cls: wfRes.wfe_ratio >= 0.5 ? "text-[#26a69a]" : "text-[#f59e0b]" },
                    { k: "OOS Max DD", v: `-${wfRes.oos_metrics.max_drawdown_pct.toFixed(2)}%`, cls: "text-[#ef5350]" },
                  ].map((item) => (
                    <div key={item.k} className="p-2 rounded-lg bg-[var(--tv-bg)] border border-[var(--tv-border)]">
                      <div className="text-[10px] text-[var(--tv-text-muted)]">{item.k}</div>
                      <div className={`text-sm font-mono font-bold mt-0.5 ${item.cls}`}>{item.v}</div>
                    </div>
                  ))}
                </div>

                <OverfitGateBanner gate={wfRes.oos_metrics.overfit_gate} />

                <div className="rounded-lg bg-[var(--tv-bg)] border border-[var(--tv-border)] p-2">
                  <MiniEquitySparkline points={wfRes.oos_equity_curve} base={wfRes.budget_usdt} />
                </div>

                <div className="overflow-x-auto border border-[var(--tv-border)] rounded-lg">
                  <table className="w-full text-left border-collapse text-[11px]">
                    <thead className="bg-[var(--tv-bg)] text-[var(--tv-text-muted)]">
                      <tr>
                        <th className="p-2">Fold</th>
                        <th className="p-2">In-Sample Window</th>
                        <th className="p-2">Out-of-Sample Window</th>
                        <th className="p-2">Best IS Params</th>
                        <th className="p-2">IS Return</th>
                        <th className="p-2">OOS Return</th>
                        <th className="p-2">OOS DD / Trades</th>
                      </tr>
                    </thead>
                    <tbody>
                      {wfRes.folds.map((f) => (
                        <tr key={f.fold_index} className="border-t border-[var(--tv-border)]/60">
                          <td className="p-2 font-mono font-semibold">Fold {f.fold_index}</td>
                          <td className="p-2 font-mono text-[var(--tv-text-muted)]">{formatUnixTime(f.train_start, timezone).split(" ")[0]} ~ {formatUnixTime(f.train_end, timezone).split(" ")[0]}</td>
                          <td className="p-2 font-mono text-[var(--tv-text-muted)]">{formatUnixTime(f.test_start, timezone).split(" ")[0]} ~ {formatUnixTime(f.test_end, timezone).split(" ")[0]}</td>
                          <td className="p-2 font-mono text-[10px] text-[var(--tv-text-muted)] max-w-xs truncate">{JSON.stringify(f.best_params)}</td>
                          <td className={`p-2 font-mono ${f.in_sample_return_pct >= 0 ? "text-[#26a69a]" : "text-[#ef5350]"}`}>{f.in_sample_return_pct >= 0 ? "+" : ""}{f.in_sample_return_pct.toFixed(2)}%</td>
                          <td className={`p-2 font-mono font-semibold ${f.out_sample_return_pct >= 0 ? "text-[#26a69a]" : "text-[#ef5350]"}`}>{f.out_sample_return_pct >= 0 ? "+" : ""}{f.out_sample_return_pct.toFixed(2)}%</td>
                          <td className="p-2 font-mono">-{f.out_sample_max_dd_pct.toFixed(2)}% / {f.out_sample_trades} trades</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Backtest Report Panel */}
            {backtestRes && (
              <div className="rounded-xl border border-[var(--tv-border)] bg-[var(--tv-panel)] p-4 space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-bold text-sm">
                      Historical Backtest Report · {STRATEGY_LABEL[backtestRes.strategy_type]} (Initial {backtestRes.budget_usdt} USDT · incl. fees & slippage)
                    </div>
                    {backtestRes.start_time && backtestRes.end_time && (
                      <div className="text-[11px] text-[var(--tv-text-muted)] mt-0.5">
                        Range: {formatUnixTime(backtestRes.start_time, timezone)} ~ {formatUnixTime(backtestRes.end_time, timezone)} · {(backtestRes.bar_count ?? 0).toLocaleString("en-US")} {backtestRes.interval} bars
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={handleJumpBacktestToChart}
                    className="flex items-center gap-1 px-2.5 py-1 rounded border border-[var(--tv-accent)] text-[var(--tv-accent)] hover:bg-[#2962ff]/10 cursor-pointer"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Plot Trades on Chart</span>
                  </button>
                </div>

                {backtestRes.warnings.length > 0 && (
                  <div className="p-2.5 rounded-lg bg-[#f59e0b]/12 border border-[#f59e0b]/35 text-[#f59e0b] space-y-1">
                    {backtestRes.warnings.map((w, idx) => (
                      <div key={idx}>• {w}</div>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2">
                  {[
                    { k: "Total Return", v: `${backtestRes.metrics.total_return_pct >= 0 ? "+" : ""}${backtestRes.metrics.total_return_pct.toFixed(2)}%`, cls: backtestRes.metrics.total_return_pct >= 0 ? "text-[#26a69a]" : "text-[#ef5350]" },
                    { k: "Final Equity", v: `${backtestRes.metrics.final_equity.toFixed(2)} U`, cls: "text-[var(--tv-accent)]" },
                    { k: "Win Rate", v: `${backtestRes.metrics.win_rate_pct.toFixed(1)}%`, cls: "" },
                    { k: "Profit Factor", v: backtestRes.metrics.profit_factor.toFixed(2), cls: "" },
                    { k: "Max Drawdown", v: `-${backtestRes.metrics.max_drawdown_pct.toFixed(2)}%`, cls: "text-[#ef5350]" },
                    { k: "Sharpe", v: backtestRes.metrics.sharpe_ratio.toFixed(2), cls: "" },
                    { k: "CAGR", v: `${backtestRes.metrics.annual_return_pct.toFixed(1)}%`, cls: "" },
                    { k: "Trades", v: String(backtestRes.metrics.total_trades), cls: "" },
                    { k: "Execution", v: backtestRes.execution_mode === "maker_limit" ? "Maker Limit" : "Taker Market", cls: "" },
                    { k: "Total Fees", v: `-${(backtestRes.total_fee_usdt ?? 0).toFixed(4)} U`, cls: "text-[#f59e0b]" },
                    { k: "8h Funding Net", v: `${(backtestRes.total_funding_usdt ?? 0) >= 0 ? "+" : ""}${(backtestRes.total_funding_usdt ?? 0).toFixed(4)} U`, cls: (backtestRes.total_funding_usdt ?? 0) >= 0 ? "text-[#26a69a]" : "text-[#ef5350]" },
                    { k: "Regime Skips", v: `${backtestRes.regime_skips ?? 0}`, cls: "" },
                  ].map((item) => (
                    <div key={item.k} className="p-2 rounded-lg bg-[var(--tv-bg)] border border-[var(--tv-border)]">
                      <div className="text-[10px] text-[var(--tv-text-muted)]">{item.k}</div>
                      <div className={`text-sm font-mono font-bold mt-0.5 ${item.cls}`}>{item.v}</div>
                    </div>
                  ))}
                </div>

                <OverfitGateBanner gate={backtestRes.metrics.overfit_gate} />

                <div className="rounded-lg bg-[var(--tv-bg)] border border-[var(--tv-border)] p-2">
                  <MiniEquitySparkline points={backtestRes.equity_curve} base={backtestRes.budget_usdt} />
                </div>

                {backtestRes.trades.length > 0 && (
                  <div className="max-h-52 overflow-y-auto border border-[var(--tv-border)] rounded-lg">
                    <table className="w-full text-left border-collapse text-[11px]">
                      <thead className="bg-[var(--tv-bg)] text-[var(--tv-text-muted)] sticky top-0">
                        <tr>
                          <th className="p-2">Symbol</th>
                          <th className="p-2">Exit Time</th>
                          <th className="p-2">Side / Lev</th>
                          <th className="p-2">Entry Price</th>
                          <th className="p-2">Exit Price</th>
                          <th className="p-2">Fee</th>
                          <th className="p-2">Funding</th>
                          <th className="p-2">Net P&L</th>
                          <th className="p-2">Reason</th>
                        </tr>
                      </thead>
                      <tbody>
                        {backtestRes.trades.slice(-20).reverse().map((tr, i) => (
                          <tr key={i} className="border-t border-[var(--tv-border)]/60">
                            <td className="p-2 font-mono font-medium">{tr.symbol}</td>
                            <td className="p-2 font-mono text-[var(--tv-text-muted)] whitespace-nowrap">{formatUnixTime(tr.exit_time, timezone)}</td>
                            <td className={`p-2 ${tr.side === "long" ? "text-[#26a69a]" : "text-[#ef5350]"}`}>{tr.side === "long" ? "Long" : "Short"} {tr.leverage}x</td>
                            <td className="p-2 font-mono">{formatPrice(tr.entry_price)}</td>
                            <td className="p-2 font-mono">{formatPrice(tr.exit_price)}</td>
                            <td className="p-2 font-mono text-[var(--tv-text-muted)]">{tr.fee_usdt.toFixed(4)}</td>
                            <td className={`p-2 font-mono ${(tr.funding_usdt ?? 0) >= 0 ? "text-[#26a69a]" : "text-[#ef5350]"}`}>
                              {(tr.funding_usdt ?? 0) >= 0 ? "+" : ""}{(tr.funding_usdt ?? 0).toFixed(4)}
                            </td>
                            <td className={`p-2 font-mono font-medium ${tr.pnl_usdt >= 0 ? "text-[#26a69a]" : "text-[#ef5350]"}`}>
                              {tr.pnl_usdt >= 0 ? "+" : ""}{tr.pnl_usdt.toFixed(3)} ({tr.return_pct >= 0 ? "+" : ""}{tr.return_pct.toFixed(1)}%)
                            </td>
                            <td className="p-2 text-[var(--tv-text-muted)]">{tr.reason}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* ==================== TAB 3: Fills & Risk Logs ==================== */}
        {tab === "orders" && (
          <div className="max-w-7xl mx-auto rounded-xl border border-[var(--tv-border)] bg-[var(--tv-panel)] overflow-hidden text-xs">
            {orders.length === 0 ? (
              <div className="p-10 text-center text-[var(--tv-text-muted)]">No automated trade orders yet</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[11px]">
                  <thead className="bg-[var(--tv-bg)] text-[var(--tv-text-muted)]">
                    <tr>
                      <th className="p-2.5">Time</th>
                      <th className="p-2.5">Env</th>
                      <th className="p-2.5">Symbol</th>
                      <th className="p-2.5">Action</th>
                      <th className="p-2.5">Size / Lev</th>
                      <th className="p-2.5">Fill Price</th>
                      <th className="p-2.5">P&L (USDT)</th>
                      <th className="p-2.5">OKX Order ID</th>
                      <th className="p-2.5">Status / Detail</th>
                    </tr>
                  </thead>
                  <tbody>
                    {orders.map((o) => (
                      <tr key={o.id} className="border-t border-[var(--tv-border)]/60 hover:bg-[var(--tv-panel-hover)]/40">
                        <td className="p-2.5 font-mono text-[var(--tv-text-muted)] whitespace-nowrap">{formatUnixTime(o.created_at, timezone)}</td>
                        <td className="p-2.5">{o.env === "live" ? <span className="text-[#ef5350] font-medium">Live</span> : <span className="text-[#26a69a]">Demo</span>}</td>
                        <td className="p-2.5 font-mono font-medium">{o.symbol}</td>
                        <td className="p-2.5">{ACTION_LABEL[o.action] || o.action}</td>
                        <td className="p-2.5 font-mono">{o.sz} ({o.leverage}x)</td>
                        <td className="p-2.5 font-mono">{o.fill_price ? formatPrice(o.fill_price) : "--"}</td>
                        <td className={`p-2.5 font-mono ${o.realized_pnl_usdt === null ? "" : o.realized_pnl_usdt >= 0 ? "text-[#26a69a]" : "text-[#ef5350]"}`}>
                          {o.realized_pnl_usdt === null ? "--" : `${o.realized_pnl_usdt >= 0 ? "+" : ""}${o.realized_pnl_usdt.toFixed(4)}`}
                        </td>
                        <td className="p-2.5 font-mono text-[var(--tv-text-muted)]">{o.okx_ord_id || "--"}</td>
                        <td className="p-2.5 max-w-xs truncate" title={o.error_msg || o.reason}>
                          {o.status === "error" ? <span className="text-[#ef5350]">{o.error_msg || "Failed"}</span> : <span className="text-[var(--tv-text-muted)]">{o.reason}</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* ==================== TAB 4: API Keys & Alerts ==================== */}
        {tab === "settings" && (
          <div className="max-w-5xl mx-auto space-y-5 text-xs">
            <div className="rounded-xl border border-[#f59e0b]/40 bg-[#f59e0b]/8 p-3.5 text-[#f59e0b] flex items-start gap-2.5">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="leading-relaxed">
                <strong>OKX API Security Reminder:</strong> ① Demo and Live API keys on OKX are separate and cannot be interchanged; ② Grant <strong>only "Read" and "Trade"</strong> permissions — <strong>NEVER enable "Withdraw"</strong>; ③ Bind live keys to a static IP where possible; ④ Credentials are encrypted in the backend database and never echoed in plaintext.
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {([
                { env: "simulated" as const, title: "Demo API Key (Zero-Risk Practice)", form: simKey, setForm: setSimKey },
                { env: "live" as const, title: "Live API Key (Real Funds)", form: liveKey, setForm: setLiveKey },
              ]).map(({ env, title, form, setForm }) => {
                const st = creds?.[env];
                return (
                  <div key={env} className="rounded-xl border border-[var(--tv-border)] bg-[var(--tv-panel)] p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-sm">{title}</span>
                      {st?.verified ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#26a69a]/20 text-[#26a69a] text-[10px] font-medium">
                          <CheckCircle2 className="w-3 h-3" /><span>Connected</span>
                        </span>
                      ) : st?.has_credentials ? (
                        <span className="px-2 py-0.5 rounded-full bg-[#f59e0b]/20 text-[#f59e0b] text-[10px]">Unverified</span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full bg-[var(--tv-bg)] text-[var(--tv-text-muted)] text-[10px]">Not Set</span>
                      )}
                    </div>

                    {st?.has_credentials && (
                      <div className="px-2.5 py-2 rounded bg-[var(--tv-bg)] border border-[var(--tv-border)] flex items-center justify-between text-[11px]">
                        <span>Saved Key: <strong className="font-mono">{st.api_key_mask}</strong></span>
                        <span>Balance: <strong className="font-mono">{st.last_balance_usdt !== null ? `${st.last_balance_usdt.toFixed(2)} USDT` : "--"}</strong></span>
                      </div>
                    )}

                    <div className="space-y-2">
                      <input
                        value={form.apiKey}
                        onChange={(e) => setForm({ ...form, apiKey: e.target.value })}
                        placeholder={st?.has_credentials ? "Enter new API Key to replace (leave blank to test saved key)" : "Paste OKX API Key"}
                        className="w-full px-2.5 py-1.5 rounded bg-[var(--tv-bg)] border border-[var(--tv-border)] font-mono outline-none focus:border-[var(--tv-accent)]"
                      />
                      <input
                        type="password"
                        value={form.secretKey}
                        onChange={(e) => setForm({ ...form, secretKey: e.target.value })}
                        placeholder="Paste Secret Key"
                        className="w-full px-2.5 py-1.5 rounded bg-[var(--tv-bg)] border border-[var(--tv-border)] font-mono outline-none focus:border-[var(--tv-accent)]"
                      />
                      <input
                        type="password"
                        value={form.passphrase}
                        onChange={(e) => setForm({ ...form, passphrase: e.target.value })}
                        placeholder="Enter API Passphrase"
                        className="w-full px-2.5 py-1.5 rounded bg-[var(--tv-bg)] border border-[var(--tv-border)] font-mono outline-none focus:border-[var(--tv-accent)]"
                      />
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        disabled={busyAction === `cred:${env}`}
                        onClick={() => void handleSaveAndVerifyCred(env)}
                        className="px-3 py-1.5 rounded-lg bg-[var(--tv-accent)] text-white font-medium hover:opacity-90 cursor-pointer disabled:opacity-50"
                      >
                        {busyAction === `cred:${env}` ? "Connecting to OKX..." : "Save & Test Connection"}
                      </button>
                      {st?.has_credentials && (
                        <button
                          type="button"
                          onClick={async () => {
                            if (!window.confirm(`Delete saved ${env === "simulated" ? "demo" : "live"} credentials?`)) return;
                            await api.deleteQuantCredentials(env);
                            await loadDashboard(true);
                          }}
                          className="px-2.5 py-1.5 rounded border border-[#ef5350]/40 text-[#ef5350] hover:bg-[#ef5350]/10 cursor-pointer"
                        >
                          Clear Keys
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Feishu & slippage guard */}
            <div className="rounded-xl border border-[var(--tv-border)] bg-[var(--tv-panel)] p-4 space-y-3">
              <div className="font-bold text-sm">Feishu Bot Alerts & Spread Guard</div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] text-[var(--tv-text-muted)]">Feishu Webhook URL (leave blank for server default)</label>
                  <input
                    value={feishuUrl}
                    onChange={(e) => setFeishuUrl(e.target.value)}
                    placeholder="https://open.feishu.cn/open-apis/bot/v2/hook/..."
                    className="mt-1 w-full px-2.5 py-1.5 rounded bg-[var(--tv-bg)] border border-[var(--tv-border)] font-mono outline-none focus:border-[var(--tv-accent)]"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-[var(--tv-text-muted)]">Feishu Signing Secret ({cfg?.has_feishu_secret ? "encrypted & saved; leave blank to keep" : "optional"})</label>
                  <input
                    type="password"
                    value={feishuSecret}
                    onChange={(e) => setFeishuSecret(e.target.value)}
                    placeholder="Signing secret from Feishu security settings"
                    className="mt-1 w-full px-2.5 py-1.5 rounded bg-[var(--tv-bg)] border border-[var(--tv-border)] font-mono outline-none focus:border-[var(--tv-accent)]"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-5 pt-1">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={feishuEnabled} onChange={(e) => setFeishuEnabled(e.target.checked)} />
                  <span>Send trade fills & risk halts to Feishu</span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={dailyReportEnabled} onChange={(e) => setDailyReportEnabled(e.target.checked)} />
                  <span>Send daily P&L digest at 08:00</span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={macroShieldEnabled} onChange={(e) => setMacroShieldEnabled(e.target.checked)} />
                  <span>Enable 5D Macro Shield (pauses new longs in Defensive regime)</span>
                </label>
                <div className="flex items-center gap-1.5">
                  <span className="text-[var(--tv-text-muted)]">Max Spread Guard (bps):</span>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={maxSpreadBps}
                    onChange={(e) => setMaxSpreadBps(e.target.value)}
                    className="w-16 px-2 py-1 rounded bg-[var(--tv-bg)] border border-[var(--tv-border)] font-mono"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await api.patchQuantConfig({
                        feishu_enabled: feishuEnabled,
                        feishu_webhook_url: feishuUrl,
                        ...(feishuSecret.trim() ? { feishu_webhook_secret: feishuSecret.trim() } : {}),
                        daily_report_enabled: dailyReportEnabled,
                        max_spread_bps: Math.max(1, Number(maxSpreadBps) || 25),
                        macro_shield_enabled: macroShieldEnabled,
                      });
                      setFeishuSecret("");
                      await loadDashboard(true);
                      showToast("Alert & risk settings saved");
                    } catch (err) {
                      setErrMsg(err instanceof Error ? err.message : "Failed to save settings");
                    }
                  }}
                  className="px-3.5 py-1.5 rounded-lg bg-[var(--tv-accent)] text-white font-medium cursor-pointer"
                >
                  Save Alert & Risk Settings
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const r = await api.testQuantFeishu();
                      showToast(r.detail);
                    } catch (err) {
                      setErrMsg(err instanceof Error ? err.message : "Feishu test failed");
                    }
                  }}
                  className="px-3.5 py-1.5 rounded-lg border border-[var(--tv-border)] hover:bg-[var(--tv-panel-hover)] cursor-pointer"
                >
                  Send Feishu Test Card
                </button>
              </div>
            </div>

            {/* Telegram bot notifications */}
            <div className="rounded-xl border border-[var(--tv-border)] bg-[var(--tv-panel)] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-bold text-sm">Telegram Bot Notifications</div>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-medium ${
                    cfg?.has_telegram_token && cfg?.telegram_chat_id
                      ? cfg.telegram_enabled
                        ? "bg-[#26a69a]/15 text-[#26a69a]"
                        : "bg-amber-500/15 text-amber-300"
                      : "bg-white/5 text-[var(--tv-text-muted)]"
                  }`}
                >
                  {cfg?.has_telegram_token && cfg?.telegram_chat_id
                    ? cfg.telegram_enabled
                      ? "Configured & Active"
                      : "Configured (Disabled)"
                    : "Not Set"}
                </span>
              </div>
              <p className="text-[11px] text-[var(--tv-text-muted)] leading-relaxed">
                Message <span className="font-mono text-[var(--tv-text)]">@BotFather</span> with <span className="font-mono text-[var(--tv-text)]">/newbot</span> to obtain a Bot Token. Send <span className="font-mono text-[var(--tv-text)]">/start</span> to your bot, then fetch your Chat ID via <span className="font-mono text-[var(--tv-text)]">@userinfobot</span> (DM) or a group utility (groups usually start with <span className="font-mono text-[var(--tv-text)]">-100...</span>).
              </p>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="text-[11px] text-[var(--tv-text-muted)]">
                    Bot Token ({cfg?.has_telegram_token ? "encrypted & saved; leave blank to keep" : "required"})
                  </label>
                  <input
                    type="password"
                    value={telegramToken}
                    onChange={(e) => setTelegramToken(e.target.value)}
                    placeholder={cfg?.has_telegram_token ? "Leave blank to keep existing token, or enter new" : "e.g., 1234567890:AAH..."}
                    className="mt-1 w-full px-2.5 py-1.5 rounded bg-[var(--tv-bg)] border border-[var(--tv-border)] font-mono outline-none focus:border-[var(--tv-accent)]"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-[var(--tv-text-muted)]">Chat ID (DM or Group)</label>
                  <input
                    value={telegramChatId}
                    onChange={(e) => setTelegramChatId(e.target.value)}
                    placeholder="e.g., 123456789 or group -1001234567890"
                    className="mt-1 w-full px-2.5 py-1.5 rounded bg-[var(--tv-bg)] border border-[var(--tv-border)] font-mono outline-none focus:border-[var(--tv-accent)]"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-[var(--tv-text-muted)]">Custom API Base URL (optional)</label>
                  <input
                    value={telegramApiBase}
                    onChange={(e) => setTelegramApiBase(e.target.value)}
                    placeholder="https://api.telegram.org"
                    className="mt-1 w-full px-2.5 py-1.5 rounded bg-[var(--tv-bg)] border border-[var(--tv-border)] font-mono outline-none focus:border-[var(--tv-accent)]"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-5 pt-1">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={telegramEnabled}
                    onChange={(e) => setTelegramEnabled(e.target.checked)}
                  />
                  <span>Send fills, risk halts & daily digests to Telegram</span>
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={busyAction === "tg:save" || busyAction === "tg:test"}
                  onClick={async () => {
                    setBusyAction("tg:save");
                    try {
                      await api.patchQuantConfig({
                        telegram_enabled: telegramEnabled,
                        telegram_chat_id: telegramChatId.trim(),
                        telegram_api_base: telegramApiBase.trim(),
                        ...(telegramToken.trim() ? { telegram_bot_token: telegramToken.trim() } : {}),
                      });
                      setTelegramToken("");
                      await loadDashboard(true);
                      showToast("Telegram settings saved");
                    } catch (err) {
                      setErrMsg(err instanceof Error ? err.message : "Failed to save Telegram settings");
                    } finally {
                      setBusyAction(null);
                    }
                  }}
                  className="px-3.5 py-1.5 rounded-lg bg-[var(--tv-accent)] text-white font-medium cursor-pointer disabled:opacity-50"
                >
                  {busyAction === "tg:save" ? "Saving..." : "Save Telegram Settings"}
                </button>
                <button
                  type="button"
                  disabled={busyAction === "tg:test" || busyAction === "tg:save"}
                  onClick={async () => {
                    setBusyAction("tg:test");
                    try {
                      const hasUnsavedChanges =
                        telegramToken.trim() !== "" ||
                        telegramChatId.trim() !== (cfg?.telegram_chat_id ?? "") ||
                        telegramApiBase.trim() !== (cfg?.telegram_api_base ?? "") ||
                        telegramEnabled !== (cfg?.telegram_enabled ?? false);
                      if (hasUnsavedChanges) {
                        await api.patchQuantConfig({
                          telegram_enabled: telegramEnabled,
                          telegram_chat_id: telegramChatId.trim(),
                          telegram_api_base: telegramApiBase.trim(),
                          ...(telegramToken.trim() ? { telegram_bot_token: telegramToken.trim() } : {}),
                        });
                        setTelegramToken("");
                        await loadDashboard(true);
                      }
                      const r = await api.testQuantTelegram();
                      showToast(r.detail);
                    } catch (err) {
                      setErrMsg(err instanceof Error ? err.message : "Failed to send Telegram test");
                    } finally {
                      setBusyAction(null);
                    }
                  }}
                  className="px-3.5 py-1.5 rounded-lg border border-[var(--tv-border)] hover:bg-[var(--tv-panel-hover)] cursor-pointer disabled:opacity-50"
                >
                  {busyAction === "tg:test" ? "Sending test..." : "Send Telegram Test"}
                </button>
                {cfg?.has_telegram_token && (
                  <button
                    type="button"
                    disabled={busyAction === "tg:clear"}
                    onClick={async () => {
                      if (!window.confirm("Clear saved Telegram Bot Token?")) return;
                      setBusyAction("tg:clear");
                      try {
                        await api.patchQuantConfig({ telegram_bot_token: "" });
                        setTelegramToken("");
                        await loadDashboard(true);
                        showToast("Telegram Bot Token cleared");
                      } catch (err) {
                        setErrMsg(err instanceof Error ? err.message : "Failed to clear token");
                      } finally {
                        setBusyAction(null);
                      }
                    }}
                    className="px-2.5 py-1.5 rounded-lg border border-[#ef5350]/40 text-[#ef5350] hover:bg-[#ef5350]/10 cursor-pointer disabled:opacity-50"
                  >
                    Clear Token
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Live trading unlock confirmation modal */}
      {unlockModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[1px] flex items-center justify-center p-4" onClick={() => setUnlockModalOpen(false)}>
          <div className="w-full max-w-md rounded-xl border border-[#ef5350]/50 bg-[var(--tv-panel)] p-5 space-y-3.5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-2 text-[#ef5350] font-bold text-sm">
              <ShieldAlert className="w-5 h-5" />
              <span>Unlock Live Trading Mode (Real Funds Confirmation)</span>
            </div>
            <p className="text-xs text-[var(--tv-text-muted)] leading-relaxed">
              Once unlocked, bots created in Live mode will place real orders on OKX using actual funds. We recommend testing in Demo mode for 1–2 weeks and starting with 10 USDT.
            </p>
            <div>
              <label className="text-[11px] text-[var(--tv-text-muted)]">Type the exact backend confirmation phrase <strong className="text-[var(--tv-text)]">CONFIRM LIVE</strong> to continue:</label>
              <input
                value={unlockPhrase}
                onChange={(e) => setUnlockPhrase(e.target.value)}
                placeholder="Type: CONFIRM LIVE"
                className="mt-1.5 w-full px-3 py-2 rounded-lg bg-[var(--tv-bg)] border border-[var(--tv-border)] text-xs outline-none focus:border-[#ef5350]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1 text-xs">
              <button type="button" onClick={() => setUnlockModalOpen(false)} className="px-3 py-1.5 rounded-lg border border-[var(--tv-border)] cursor-pointer">Cancel</button>
              <button
                type="button"
                disabled={busyAction === "unlock_live"}
                onClick={() => void handleConfirmLiveUnlock()}
                className="px-3.5 py-1.5 rounded-lg bg-[#ef5350] text-white font-semibold cursor-pointer disabled:opacity-50"
              >
                Confirm Unlock Live
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
