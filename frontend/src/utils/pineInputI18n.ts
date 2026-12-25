import type { PineInputMeta } from "../types/market";

interface LocalizedInputEntry {
  label: string;
  tooltip: string;
}

const SCRIPT_TITLE_MAP: Record<string, string> = {
  "apex signal matrix pro": "ASM Pro Signal Matrix",
  "asm pro": "ASM Pro Signal Matrix",
  "gex option walls": "GEX Option Gamma Walls",
  gex: "GEX Option Gamma Walls",
};

const GROUP_MAP: Record<string, string> = {
  engine: "Core Engine",
  "signal thresholds": "Signal Thresholds",
  filters: "Filters",
  "risk model": "Risk Model",
  "scoring weights": "Scoring Weights",
  zones: "Support & Resistance Zones",
  visual: "Visuals",
  dashboard: "Dashboard",
  alerts: "Alerts",
};

// [normalizedTitleKey, varId, English label, English tooltip]
const INPUT_DEFS: Array<[string, string, string, string]> = [
  ["core lookback", "inputLookback", "Core Lookback", "Number of bars to look back when scoring. Higher values are smoother and slower; lower values react faster."],
  ["swing confirmation length", "inputSwingLen", "Swing Confirmation Length", "Number of bars on each side required to confirm a swing high or low. Higher values detect only major pivots."],
  ["atr length", "inputATRLen", "ATR Length", "Period for Average True Range used to size stop-losses and offset signal labels from candles."],
  ["fast ema", "inputEMAFast", "Fast EMA", "Length of the fast (blue) EMA tracking immediate price momentum and short-term shifts."],
  ["mid ema", "inputEMAMid", "Mid EMA", "Length of the middle (orange) EMA paired with the fast EMA to form the swing ribbon."],
  ["slow ema", "inputEMASlow", "Slow EMA", "Length of the slow (gray) baseline EMA separating bullish (above) and bearish (below) regimes."],
  ["adx length", "inputADXLen", "ADX Length", "Lookback period for ADX trend strength to distinguish trending moves from sideways chop (default 14)."],
  ["score smoothing", "inputSmooth", "Score Smoothing", "Smoothing factor applied to the composite score curve to reduce whipsaws (1 = raw, higher = smoother)."],
  ["entry threshold", "inputEntryThreshold", "Entry Threshold", "Minimum directional score (0–100) to trigger a standard BUY/SELL signal. Higher = fewer, higher-conviction signals."],
  ["strong entry threshold", "inputStrongThreshold", "Strong Entry Threshold", "Score required to upgrade a signal to BUY+ / SELL+, indicating multi-factor confluence."],
  ["exit threshold", "inputExitThreshold", "Exit Threshold", "Score below which the active directional bias weakens enough to trigger an EXIT alert."],
  ["bias edge", "inputBiasEdge", "Bias Edge", "Minimum spread between bull and bear scores before the dashboard labels a clear bullish or bearish bias."],
  ["signal cooldown (bars)", "inputCooldown", "Signal Cooldown (Bars)", "Minimum bars required between consecutive signals to prevent duplicate alerts during the same move."],
  ["use higher-timeframe alignment", "inputUseHTF", "Higher-Timeframe Alignment", "When enabled, only fires signals aligned with the higher-timeframe trend direction."],
  ["higher-timeframe", "inputHTF", "Higher Timeframe", "Reference timeframe used when HTF alignment is enabled (e.g., 240 = 4-hour chart)."],
  ["avoid choppy regime", "inputAvoidChop", "Avoid Choppy Regime", "Suppresses entry signals during low-ADX, range-bound market conditions."],
  ["use session filter", "inputUseSessionFilter", "Use Session Filter", "When enabled, restricts signals strictly to the trading session window below."],
  ["allowed session", "inputSession", "Allowed Session", "Trading window for allowed signals (e.g., 0700-1700), active only when the session filter is on."],
  ["minimum r:r", "inputMinRR", "Minimum R:R", "Minimum reward-to-risk ratio required to accept a trade (1.2 means targeting at least 1.2R per 1R risked)."],
  ["base stop atr", "inputStopATR", "Base Stop (ATR)", "Initial stop-loss distance expressed as an ATR multiple. Larger values resist noise but increase per-trade risk."],
  ["trail atr", "inputTrailATR", "Trailing Stop (ATR)", "Distance of the yellow trailing stop from price once a trade moves in your favor."],
  ["trail lookback", "inputTrailLookback", "Trailing Lookback", "Number of recent bars whose highs/lows anchor the trailing stop ratchet."],
  ["tp1 r multiple", "inputRR1", "TP1 R-Multiple", "First green take-profit target expressed as a multiple of initial risk (default 1R)."],
  ["tp2 r multiple", "inputRR2", "TP2 R-Multiple", "Second green primary take-profit target expressed as a multiple of initial risk (default 2R)."],
  ["tp3 r multiple", "inputRR3", "TP3 R-Multiple", "Third green runner take-profit target expressed as a multiple of initial risk (default 3R)."],
  ["clear trade map on exit", "inputResetPlanOnExit", "Clear Trade Map on Exit", "Recommended: removes old entry/stop/target lines immediately upon exit so stale levels do not compress the price scale."],
  ["trend", "inputWeightTrend", "Trend Weight", "Weight of EMA alignment and trend strength in the composite score (5 weights typically sum to 1.0)."],
  ["momentum", "inputWeightMomentum", "Momentum Weight", "Weight of price acceleration and momentum oscillators in the composite score."],
  ["structure", "inputWeightStructure", "Structure Weight", "Weight of swing breaks and support/resistance structure in the composite score."],
  ["participation", "inputWeightParticipation", "Volume Participation Weight", "Weight of volume expansion and confirmation in the composite score."],
  ["risk/reward", "inputWeightRisk", "Risk/Reward Weight", "Weight of current reward-to-risk attractiveness in the composite score."],
  ["show demand/supply zones", "inputShowZones", "Show Demand/Supply Zones", "Draws green demand (support) zones below and red supply (resistance) zones above price."],
  ["zone memory", "inputZoneDepth", "Zone Memory", "Maximum number of historical swing pivots retained to build demand and supply zones."],
  ["zone width (atr)", "inputZoneWidthATR", "Zone Width (ATR)", "Thickness of each demand/supply band expressed as an ATR multiple."],
  ["show liquidity sweep marks", "inputShowSweepMarks", "Show Liquidity Sweep Marks", "Plots an orange 'S' marker when price wicks past a swing level and sharply reclaims it."],
  ["show ema ribbon", "inputShowRibbon", "Show EMA Ribbon", "Overlays fast, mid, and slow EMAs with a translucent directional ribbon."],
  ["show trade map", "inputShowTradeMap", "Show Trade Map", "Plots entry (blue), stop-loss (red), take-profit (green), and trailing stop (yellow) levels."],
  ["color candles by bias", "inputShowBarColor", "Color Candles by Bias", "Tints candles teal during bullish bias and rose during bearish bias; off restores standard candles."],
  ["show bias background", "inputShowBackground", "Show Bias Background", "Shades the chart background lightly green/red to reflect overall directional bias."],
  ["show marker shapes", "inputShowSignalMarkers", "Show Marker Shapes", "Displays clean arrow and cross markers next to signal bars."],
  ["show detailed signal tags", "inputShowSignalTags", "Show Detailed Signal Tags", "Displays callout labels showing signal score, probability, and R:R next to entry bars."],
  ["show dashboard", "inputShowDashboard", "Show Dashboard", "Master toggle for the corner status table and bar-anchored floating HUD."],
  ["dashboard mode", "inputDashMode", "Dashboard Mode", "Choose between a fixed corner table, a bar-anchored floating HUD, or both."],
  ["position", "inputDashPosition", "Dashboard Position", "Corner anchor position for the fixed status table (e.g., Top Right, Bottom Left)."],
  ["text size", "inputDashSize", "Text Size", "Adjusts font size inside the dashboard table and floating HUD."],
  ["hud bar offset", "inputHudBarsOffset", "HUD Bar Offset", "Shifts the floating HUD right by this many bars so it does not obstruct the latest candle."],
  ["entry alerts", "inputAlertEntries", "Entry Alerts", "Enables alert conditions on standard BUY / SELL signals."],
  ["strong signal alerts", "inputAlertStrong", "Strong Signal Alerts", "Enables alert conditions on strong BUY+ / SELL+ signals."],
  ["exit alerts", "inputAlertExits", "Exit Alerts", "Enables alert conditions on EXIT signals."],
  ["sweep alerts", "inputAlertSweeps", "Liquidity Sweep Alerts", "Enables alert conditions when an 'S' liquidity sweep marker fires."],
];

const INPUT_BY_KEY: Record<string, LocalizedInputEntry> = {};
const INPUT_BY_VAR_ID: Record<string, LocalizedInputEntry> = {};
for (const [key, varId, label, tooltip] of INPUT_DEFS) {
  const entry = { label, tooltip };
  INPUT_BY_KEY[key] = entry;
  INPUT_BY_VAR_ID[varId] = entry;
}

const OPTION_MAP: Record<string, string> = {
  "chart anchored": "Chart Anchored", "fixed table": "Fixed Table", both: "Both",
  "top right": "Top Right", "top left": "Top Left", "bottom right": "Bottom Right", "bottom left": "Bottom Left",
  "middle right": "Middle Right", "middle left": "Middle Left", tiny: "Tiny", small: "Small", normal: "Normal", large: "Large",
};

const normKey = (raw?: string) => String(raw || "").trim().replace(/\s+/g, " ").toLowerCase();

export const localizePineScriptTitle = (title: string) => SCRIPT_TITLE_MAP[normKey(title)] ?? title;
export const localizePineGroup = (group: string) => GROUP_MAP[normKey(group)] ?? group;
export const localizePineOption = (option: string | number) => OPTION_MAP[normKey(String(option))] ?? String(option);

export function localizePineInput(meta: Pick<PineInputMeta, "title" | "name" | "varId" | "tooltip">): { label: string; tooltip?: string } {
  return (
    INPUT_BY_KEY[normKey(meta.title)] ||
    INPUT_BY_KEY[normKey(meta.name)] ||
    (meta.varId ? INPUT_BY_VAR_ID[meta.varId] : undefined) || {
      label: meta.title || meta.name,
      tooltip: meta.tooltip,
    }
  );
}
