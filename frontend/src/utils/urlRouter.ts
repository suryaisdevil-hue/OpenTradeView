import type { Interval, Quote, SessionMode, SplitMode } from "../types/market";
import { formatPrice } from "./time";

export type AppViewMode = "chart" | "heatmap" | "quant";

export interface AppRouteState {
  view: AppViewMode;
  symbol: string;
  interval: Interval;
  sessionMode: SessionMode;
  overview: boolean;
  splitMode: SplitMode;
}

export interface ParsedAppRoute {
  hasExplicitRoute: boolean;
  view?: AppViewMode;
  symbol?: string;
  interval?: Interval;
  sessionMode?: SessionMode;
  overview?: boolean;
  splitMode?: SplitMode;
}

const VALID_INTERVALS = new Set<Interval>([
  "1m", "2m", "3m", "5m", "10m", "15m", "30m", "1h", "2h", "4h", "6h", "12h", "1d", "1wk", "1mo",
]);
const VALID_SPLIT_MODES = new Set<SplitMode>(["1", "2h", "2v", "3", "4", "6", "8"]);

function parseIntervalParam(raw: string | null): Interval | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim() as Interval;
  return VALID_INTERVALS.has(trimmed) ? trimmed : undefined;
}

function parseSplitParam(raw: string | null): SplitMode | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim() as SplitMode;
  return VALID_SPLIT_MODES.has(trimmed) ? trimmed : undefined;
}

function parseSessionParam(raw: string | null): SessionMode | undefined {
  if (raw === "eth" || raw === "rth") return raw;
  return undefined;
}

/**
 * Parses the current browser pathname and search params into app route state (supports back/forward and direct links).
 */
export function parseUrlToRoute(pathname: string, search: string): ParsedAppRoute {
  const cleanPath = (pathname || "/").replace(/\/+$/, "") || "/";
  const params = new URLSearchParams(search || "");

  if (cleanPath === "/heatmap") {
    return {
      hasExplicitRoute: true,
      view: "heatmap",
      overview: params.get("overview") === "1",
    };
  }

  if (cleanPath === "/quant") {
    return {
      hasExplicitRoute: true,
      view: "quant",
    };
  }

  if (cleanPath.startsWith("/chart/")) {
    const rawSym = cleanPath.slice("/chart/".length);
    let decoded = rawSym;
    try {
      decoded = decodeURIComponent(rawSym);
    } catch {
      decoded = rawSym;
    }
    const cleanSym = decoded.trim().toUpperCase();
    const interval = parseIntervalParam(params.get("tf"));
    const sessionMode = parseSessionParam(params.get("session"));
    const splitMode = parseSplitParam(params.get("split"));
    const hasOverview = params.has("overview");

    return {
      hasExplicitRoute: true,
      view: "chart",
      ...(cleanSym ? { symbol: cleanSym } : {}),
      ...(interval ? { interval } : {}),
      ...(sessionMode ? { sessionMode } : {}),
      ...(hasOverview ? { overview: params.get("overview") === "1" } : {}),
      ...(splitMode ? { splitMode } : {}),
    };
  }

  if (cleanPath === "/" && search) {
    const rawSym = params.get("symbol")?.trim().toUpperCase();
    const interval = parseIntervalParam(params.get("tf"));
    const sessionMode = parseSessionParam(params.get("session"));
    const splitMode = parseSplitParam(params.get("split"));
    const hasOverview = params.has("overview");
    if (rawSym || interval || sessionMode || splitMode || hasOverview) {
      return {
        hasExplicitRoute: true,
        view: "chart",
        ...(rawSym ? { symbol: rawSym } : {}),
        ...(interval ? { interval } : {}),
        ...(sessionMode ? { sessionMode } : {}),
        ...(hasOverview ? { overview: params.get("overview") === "1" } : {}),
        ...(splitMode ? { splitMode } : {}),
      };
    }
  }

  return { hasExplicitRoute: false };
}

/**
 * Serializes current app state into a clean browser History URL (omitting default params).
 */
export function buildRouteUrl(state: AppRouteState): string {
  if (state.view === "heatmap") {
    return state.overview ? "/heatmap?overview=1" : "/heatmap";
  }
  if (state.view === "quant") {
    return "/quant";
  }
  const cleanSym = (state.symbol || "AAPL").trim().toUpperCase() || "AAPL";
  const params = new URLSearchParams();
  params.set("tf", state.interval);
  if (state.sessionMode === "rth") params.set("session", "rth");
  if (state.overview) params.set("overview", "1");
  if (state.splitMode !== "1") params.set("split", state.splitMode);
  return `/chart/${encodeURIComponent(cleanSym)}?${params.toString()}`;
}

/**
 * Generates a concise browser tab title from the active view and live quote.
 */
export function buildDocumentTitle(state: AppRouteState, quote?: Quote | null): string {
  if (state.view === "heatmap") return "Market Heatmap · OpenTradeView";
  if (state.view === "quant") return "Quant Console · OpenTradeView";
  const cleanSym = (state.symbol || "AAPL").trim().toUpperCase() || "AAPL";
  if (quote && quote.symbol.toUpperCase() === cleanSym && quote.price !== null && Number.isFinite(quote.price)) {
    const pct = quote.change_percent ?? 0;
    const sign = pct >= 0 ? "+" : "";
    return `${cleanSym} ${formatPrice(quote.price)} (${sign}${pct.toFixed(2)}%) · ${state.interval} · OpenTradeView`;
  }
  return `${cleanSym} · ${state.interval} · OpenTradeView`;
}
