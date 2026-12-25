import type { IndicatorKind } from "../types/market";

export type IndicatorCategory = "technical" | "pattern" | "volume_fund";
export type IndicatorTag = "indicator" | "trend" | "oscillator" | "volatility" | "volume" | "pattern";

export interface IndicatorMeta {
  kind: IndicatorKind;
  name: string;
  enName: string;
  pane: "main" | "sub";
  category: IndicatorCategory;
  tags: IndicatorTag[];
  params: Record<string, number>;
  desc: string;
}

export const INDICATOR_CATALOG: IndicatorMeta[] = [
  { kind: "MA", name: "Moving Average (MA)", enName: "Moving average simple (SMA)", pane: "main", category: "technical", tags: ["indicator", "trend"], params: { p1: 5, p2: 10, p3: 20, p4: 60 }, desc: "Multi-period simple moving averages on main chart (5/10/20/60)" },
  { kind: "EMA", name: "Exponential MA (EMA)", enName: "Moving average exponential (EMA)", pane: "main", category: "technical", tags: ["indicator", "trend"], params: { p1: 12, p2: 26, p3: 200 }, desc: "Exponential moving averages on main chart (12/26/200)" },
  { kind: "ALMA", name: "ALMA Moving Average", enName: "Arnaud Legoux moving average", pane: "main", category: "technical", tags: ["indicator", "trend"], params: { window: 9, offset: 0.85, sigma: 6 }, desc: "Gaussian-weighted moving average balancing low lag and smoothness" },
  { kind: "WMA", name: "Weighted MA (WMA)", enName: "Moving average weighted", pane: "main", category: "technical", tags: ["indicator", "trend"], params: { period: 20 }, desc: "Linearly weighted moving average emphasizing recent bars" },
  { kind: "HMA", name: "Hull MA (HMA)", enName: "Hull moving average", pane: "main", category: "technical", tags: ["indicator", "trend"], params: { period: 20 }, desc: "Ultra-low-lag smooth trend moving average" },
  { kind: "DEMA", name: "Double EMA (DEMA)", enName: "Double EMA", pane: "main", category: "technical", tags: ["indicator", "trend"], params: { period: 20 }, desc: "Fast-tracking moving average: 2×EMA - EMA(EMA)" },
  { kind: "TEMA", name: "Triple EMA (TEMA)", enName: "Triple EMA", pane: "main", category: "technical", tags: ["indicator", "trend"], params: { period: 20 }, desc: "Triple exponential smoothing to further reduce lag" },
  { kind: "VWMA", name: "Volume Weighted MA (VWMA)", enName: "Volume weighted moving average", pane: "main", category: "technical", tags: ["indicator", "trend", "volume"], params: { period: 20 }, desc: "Moving average weighted by bar volume" },
  { kind: "VWAP", name: "VWAP", enName: "Volume weighted average price", pane: "main", category: "volume_fund", tags: ["indicator", "volume", "trend"], params: {}, desc: "Intraday institutional cost basis resetting each trading session" },
  { kind: "BOLL", name: "Bollinger Bands (BOLL)", enName: "Bollinger bands", pane: "main", category: "technical", tags: ["indicator", "volatility"], params: { period: 20, mult: 2 }, desc: "Standard deviation volatility envelope (20, 2)" },
  { kind: "KC", name: "Keltner Channels (KC)", enName: "Keltner channels", pane: "main", category: "technical", tags: ["indicator", "volatility", "trend"], params: { period: 20, mult: 2 }, desc: "EMA midline with ATR-based volatility bands" },
  { kind: "DC", name: "Donchian Channels (DC)", enName: "Donchian channels", pane: "main", category: "technical", tags: ["indicator", "volatility", "trend"], params: { period: 20 }, desc: "N-period highest high / lowest low breakout channel" },
  { kind: "SUPERTREND", name: "Supertrend", enName: "Supertrend", pane: "main", category: "technical", tags: ["indicator", "trend"], params: { period: 10, mult: 3 }, desc: "ATR-based directional trailing stop and trend flip band" },
  { kind: "SAR", name: "Parabolic SAR", enName: "Parabolic SAR", pane: "main", category: "technical", tags: ["indicator", "trend"], params: { step: 0.02, max: 0.2 }, desc: "Parabolic stop-and-reverse tracking dots" },
  { kind: "ICHIMOKU", name: "Ichimoku Cloud", enName: "Ichimoku cloud", pane: "main", category: "technical", tags: ["indicator", "trend"], params: { tenkan: 9, kijun: 26, senkouB: 52 }, desc: "Tenkan, Kijun, and Senkou Span cloud trend system" },
  { kind: "PIVOT", name: "Pivot Points Standard", enName: "Pivot points standard", pane: "main", category: "pattern", tags: ["indicator", "pattern"], params: { lookback: 20 }, desc: "Calculates P/R1/R2/S1/S2 support and resistance from prior HLC" },
  { kind: "AUTO_FIB", name: "Auto Fib Retracement", enName: "Auto fib retracement", pane: "main", category: "pattern", tags: ["pattern", "trend"], params: { lookback: 120 }, desc: "Detects swing range highs/lows and projects 0–1 Fibonacci levels" },
  { kind: "AUTO_TREND", name: "Auto Trendlines", enName: "Auto trendlines", pane: "main", category: "pattern", tags: ["pattern", "trend"], params: { lookback: 80 }, desc: "Automatically connects recent swing peaks and troughs into trend boundaries" },
  { kind: "ZIGZAG", name: "Zig Zag", enName: "Zig Zag", pane: "main", category: "pattern", tags: ["pattern", "trend"], params: { deviation: 3 }, desc: "Filters minor noise below threshold to connect major swing reversals" },

  { kind: "VOL", name: "Volume (VOL)", enName: "Volume", pane: "sub", category: "volume_fund", tags: ["indicator", "volume"], params: {}, desc: "Standalone volume histogram colored by bar direction" },
  { kind: "VOL_24H", name: "24h Rolling Volume", enName: "24-hour volume", pane: "sub", category: "volume_fund", tags: ["indicator", "volume"], params: { bars: 24 }, desc: "Rolling cumulative volume over the last N bars" },
  { kind: "AD", name: "Accumulation/Distribution (A/D)", enName: "Accumulation/distribution", pane: "sub", category: "volume_fund", tags: ["indicator", "volume"], params: {}, desc: "Measures volume flow from close location within the bar range" },
  { kind: "OBV", name: "On-Balance Volume (OBV)", enName: "On balance volume", pane: "sub", category: "volume_fund", tags: ["indicator", "volume"], params: {}, desc: "Cumulative volume trend line signed by bar close direction" },
  { kind: "CMF", name: "Chaikin Money Flow (CMF)", enName: "Chaikin money flow", pane: "sub", category: "volume_fund", tags: ["indicator", "volume", "oscillator"], params: { period: 20 }, desc: "Measures net buying/selling pressure over a period (-1 to +1)" },
  { kind: "MFI", name: "Money Flow Index (MFI)", enName: "Money flow index", pane: "sub", category: "volume_fund", tags: ["indicator", "volume", "oscillator"], params: { period: 14 }, desc: "Volume-weighted overbought/oversold oscillator (0–100)" },

  { kind: "MACD", name: "MACD", enName: "MACD", pane: "sub", category: "technical", tags: ["indicator", "trend", "oscillator"], params: { fast: 12, slow: 26, signal: 9 }, desc: "DIF / DEA lines and momentum histogram (12, 26, 9)" },
  { kind: "RSI", name: "RSI", enName: "Relative strength index", pane: "sub", category: "technical", tags: ["indicator", "oscillator"], params: { period: 14 }, desc: "Wilder-smoothed overbought/oversold momentum oscillator (14)" },
  { kind: "KDJ", name: "KDJ Stochastic", enName: "KDJ stochastic", pane: "sub", category: "technical", tags: ["indicator", "oscillator"], params: { n: 9, m1: 3, m2: 3 }, desc: "Three-line K/D/J stochastic oscillator (9, 3, 3)" },
  { kind: "ATR", name: "ATR", enName: "Average true range", pane: "sub", category: "technical", tags: ["indicator", "volatility"], params: { period: 14 }, desc: "Measures expansion and contraction in true bar volatility (14)" },
  { kind: "AROON", name: "Aroon", enName: "Aroon", pane: "sub", category: "technical", tags: ["indicator", "trend", "oscillator"], params: { period: 14 }, desc: "Tracks bars since recent highs/lows to gauge trend strength" },
  { kind: "ADX", name: "ADX", enName: "Average directional index", pane: "sub", category: "technical", tags: ["indicator", "trend"], params: { period: 14 }, desc: "ADX with +DI / -DI directional trend strength system" },
  { kind: "AO", name: "Awesome Oscillator (AO)", enName: "Awesome oscillator", pane: "sub", category: "technical", tags: ["indicator", "oscillator"], params: { fast: 5, slow: 34 }, desc: "Difference between fast and slow SMAs of median price" },
  { kind: "CCI", name: "CCI", enName: "Commodity channel index", pane: "sub", category: "technical", tags: ["indicator", "oscillator"], params: { period: 20 }, desc: "Measures price deviation from its statistical mean" },
  { kind: "STOCH", name: "Stochastic (Stoch)", enName: "Stochastic", pane: "sub", category: "technical", tags: ["indicator", "oscillator"], params: { k: 14, d: 3, smooth: 3 }, desc: "Classic %K / %D stochastic oscillator (14, 3, 3)" },
  { kind: "STOCH_RSI", name: "Stochastic RSI", enName: "Stochastic RSI", pane: "sub", category: "technical", tags: ["indicator", "oscillator"], params: { rsiPeriod: 14, stochPeriod: 14, k: 3, d: 3 }, desc: "High-sensitivity oscillator applying stochastic normalization to RSI" },
  { kind: "WILLR", name: "Williams %R", enName: "Williams %R", pane: "sub", category: "technical", tags: ["indicator", "oscillator"], params: { period: 14 }, desc: "Inverse range-based overbought/oversold oscillator (-100 to 0)" },
  { kind: "MOM", name: "Momentum (MOM)", enName: "Momentum", pane: "sub", category: "technical", tags: ["indicator", "oscillator"], params: { period: 10 }, desc: "Price difference between current close and N bars ago" },
  { kind: "ROC", name: "Rate of Change (ROC)", enName: "Rate of change", pane: "sub", category: "technical", tags: ["indicator", "oscillator"], params: { period: 12 }, desc: "Percentage price change over N periods" },
  { kind: "CHOP", name: "Choppiness Index", enName: "Choppiness index", pane: "sub", category: "technical", tags: ["indicator", "volatility", "oscillator"], params: { period: 14 }, desc: "Distinguishes choppy consolidation (>61.8) from trending regimes (<38.2)" },
  { kind: "TRIX", name: "TRIX", enName: "TRIX", pane: "sub", category: "technical", tags: ["indicator", "trend", "oscillator"], params: { period: 15 }, desc: "First-order rate of change of a triple-smoothed log EMA" },
  { kind: "BBW", name: "Bollinger Bands Width (BBW)", enName: "Bollinger bands width", pane: "sub", category: "technical", tags: ["indicator", "volatility"], params: { period: 20, mult: 2 }, desc: "(Upper - Lower) / Middle squeeze and expansion gauge" },
  { kind: "STDDEV", name: "Standard Deviation (StdDev)", enName: "Standard deviation", pane: "sub", category: "technical", tags: ["indicator", "volatility"], params: { period: 20 }, desc: "N-period sample standard deviation of closing prices" },
];

export const INDICATOR_META_MAP = Object.fromEntries(
  INDICATOR_CATALOG.map((item) => [item.kind, item])
) as Record<IndicatorKind, IndicatorMeta>;

export const INDICATOR_TEMPLATES = Object.fromEntries(
  INDICATOR_CATALOG.map((item) => [item.kind, { name: item.name, pane: item.pane, params: item.params }])
) as Record<IndicatorKind, { name: string; pane: "main" | "sub"; params: Record<string, number> }>;
