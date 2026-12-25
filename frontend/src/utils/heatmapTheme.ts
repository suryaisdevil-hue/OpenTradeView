import type { ColorScheme, HeatmapPerfPeriod } from "../types/market";

export const FULL_MAP_POOL_OPTIONS: Array<{ id: string; label: string; badge?: string }> = [
  { id: "sp500", label: "S&P 500", badge: "500" },
  { id: "nasdaq100", label: "Nasdaq 100", badge: "100" },
  { id: "dow30", label: "Dow 30", badge: "30" },
  { id: "us_all", label: "US Stocks Top 500", badge: "ALL" },
  { id: "etf", label: "US ETFs Top 120", badge: "ETF" },
];

export const LEGACY_POOL_OPTIONS: Array<{ id: string; label: string }> = [
  { id: "sp_core", label: "S&P Core 59" },
  { id: "nasdaq_core", label: "Nasdaq Core Tech" },
  { id: "watchlist", label: "My Watchlist Map" },
];

export const PERF_PERIOD_OPTIONS: Array<{ id: HeatmapPerfPeriod; label: string; shortLabel: string; maxScale: number }> = [
  { id: "1d", label: "Today 1D", shortLabel: "1D", maxScale: 3 },
  { id: "1w", label: "1 Week 1W", shortLabel: "1W", maxScale: 6 },
  { id: "1m", label: "1 Month 1M", shortLabel: "1M", maxScale: 12 },
  { id: "3m", label: "3 Months 3M", shortLabel: "3M", maxScale: 20 },
  { id: "6m", label: "6 Months 6M", shortLabel: "6M", maxScale: 30 },
  { id: "ytd", label: "YTD", shortLabel: "YTD", maxScale: 30 },
  { id: "1y", label: "1 Year 1Y", shortLabel: "1Y", maxScale: 35 },
];

const SECTOR_LABEL_MAP: Record<string, string> = {
  Technology: "TECHNOLOGY",
  "Communication Services": "COMMUNICATION SERVICES",
  "Consumer Cyclical": "CONSUMER CYCLICAL",
  "Consumer Defensive": "CONSUMER DEFENSIVE",
  Financial: "FINANCIAL",
  Healthcare: "HEALTHCARE",
  Industrials: "INDUSTRIALS",
  Energy: "ENERGY",
  Utilities: "UTILITIES",
  "Real Estate": "REAL ESTATE",
  "Basic Materials": "BASIC MATERIALS",
  Equity: "EQUITY ETF",
  "Fixed Income": "FIXED INCOME ETF",
  Commodities: "COMMODITIES ETF",
  Currency: "CURRENCY ETF",
  Alternatives: "ALTERNATIVES ETF",
  "Multi-Asset": "MULTI-ASSET ETF",
};

export function formatSectorTitle(name: string): string {
  return SECTOR_LABEL_MAP[name] ?? name;
}

export function getPeriodMaxScale(period: HeatmapPerfPeriod): number {
  return PERF_PERIOD_OPTIONS.find((p) => p.id === period)?.maxScale ?? 3;
}

/** High-contrast 7-step Finviz palette: adapts to period scale and supports intl (green up) or cn (red up) schemes. */
export function getHeatmapTileColor(pct: number, scheme: ColorScheme, maxScale = 3): string {
  const neutralThreshold = maxScale * 0.04;
  const ratio = Math.abs(pct) / Math.max(maxScale, 1);
  if (Math.abs(pct) < neutralThreshold) return "#363a45";
  const isGreen = (scheme === "intl" && pct >= 0) || (scheme === "cn" && pct < 0);
  if (isGreen) {
    if (ratio >= 0.92) return "#16b34a";
    if (ratio >= 0.55) return "#22914b";
    if (ratio >= 0.24) return "#2b6f47";
    return "#2f4e3d";
  }
  if (ratio >= 0.92) return "#ea2d2d";
  if (ratio >= 0.55) return "#bf3030";
  if (ratio >= 0.24) return "#8d3436";
  return "#5f3236";
}

export function formatCapShort(v: number): string {
  if (!v || v <= 0) return "--";
  if (v >= 1e12) return `${(v / 1e12).toFixed(2)}T`;
  if (v >= 1e9) return `${(v / 1e9).toFixed(1)}B`;
  return `${(v / 1e6).toFixed(0)}M`;
}
