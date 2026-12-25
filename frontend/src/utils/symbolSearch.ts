import type { SearchResult } from "../types/market";

/** Checks whether the current key event is confirming CJK IME composition input. */
export function isImeConfirmEvent(
  e: { keyCode?: number; nativeEvent?: { isComposing?: boolean } },
  isComposing: boolean,
  lastCompositionEndAt: number,
  now = Date.now()
): boolean {
  return Boolean(
    isComposing ||
      e.nativeEvent?.isComposing ||
      e.keyCode === 229 ||
      now - lastCompositionEndAt < 80
  );
}

/**
 * Safely picks the target symbol when pressing Enter in search.
 * Only uses filtered results when `resolvedQuery` matches `query` to avoid stale hits,
 * preferring an exact symbol match when present.
 */
export function pickSearchEnterSymbol(
  query: string,
  resolvedQuery: string,
  filtered: SearchResult[]
): string | null {
  const q = query.trim();
  if (q !== resolvedQuery.trim() || filtered.length === 0) return null;
  const upper = q.toUpperCase();
  const exact = filtered.find((item) => item.symbol.trim().toUpperCase() === upper);
  return exact ? exact.symbol : filtered[0].symbol;
}
