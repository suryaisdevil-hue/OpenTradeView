/** US 23/5 market session classification and auto ETH/RTH mode selection (aligned with backend sessions.py). */

export type UsMarketSession = "regular" | "pre" | "post" | "overnight" | "closed";
export type MarketSessionPreference = "auto" | "eth" | "rth";

const ET_FORMATTER = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const WEEKDAY_MAP: Record<string, number> = {
  Mon: 0,
  Tue: 1,
  Wed: 2,
  Thu: 3,
  Fri: 4,
  Sat: 5,
  Sun: 6,
};

const SESSION_LABELS: Record<UsMarketSession, string> = {
  regular: "Regular",
  pre: "Pre-Market",
  post: "After-Hours",
  overnight: "Overnight",
  closed: "Closed",
};

/** Maps any timestamp into its US 23/5 market session in Eastern Time. */
export function classifyUsMarketSession(date: Date = new Date()): UsMarketSession {
  const parts = ET_FORMATTER.formatToParts(date);
  let weekday = 0;
  let hour = 0;
  let minute = 0;
  for (const part of parts) {
    if (part.type === "weekday") weekday = WEEKDAY_MAP[part.value] ?? 0;
    else if (part.type === "hour") {
      const h = Number(part.value);
      hour = Number.isFinite(h) ? (h === 24 ? 0 : h) : 0;
    } else if (part.type === "minute") {
      const m = Number(part.value);
      minute = Number.isFinite(m) ? m : 0;
    }
  }
  const mins = hour * 60 + minute;

  if (weekday === 5) return "closed";
  if (weekday === 6) return mins >= 20 * 60 ? "overnight" : "closed";
  if (weekday === 4 && mins >= 20 * 60) return "closed";
  if (weekday >= 0 && weekday <= 3 && mins >= 20 * 60) return "overnight";
  if (mins < 4 * 60) return "overnight";
  if (mins < 9 * 60 + 30) return "pre";
  if (mins < 16 * 60) return "regular";
  return "post";
}

/** Resolves the effective session_mode (eth/rth) from user preference and current US market session. */
export function resolveEffectiveSessionMode(
  preference: MarketSessionPreference,
  session: UsMarketSession
): "eth" | "rth" {
  if (preference === "eth" || preference === "rth") return preference;
  return session === "pre" || session === "post" || session === "overnight" ? "eth" : "rth";
}

export function getUsMarketSessionLabel(session: UsMarketSession): string {
  return SESSION_LABELS[session];
}
