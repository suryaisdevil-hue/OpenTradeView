import type { GexLevelsResponse } from "../types/market";

const GEX_BEGIN_MARKER = "// @openview:gex-begin";
const GEX_END_MARKER = "// @openview:gex-end";
const MAX_BRIDGE_STRIKES = 8;

const gexBridgeCache = new Map<string, { ts: number; promise: Promise<GexLevelsResponse | null> }>();

const escapePineStr = (raw: unknown): string =>
  String(raw ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/[\r\n]+/g, " ")
    .trim();

const fmtNum = (val: number | null | undefined, digits = 2): string =>
  typeof val === "number" && Number.isFinite(val) ? Number(val.toFixed(digits)).toString() : "na";

/**
 * 判断 Pine 脚本是否声明了 OpenView 实时 GEX 期权链数据注入。
 */
export function needsOpenViewGexData(code: string): boolean {
  return /\/\/\s*@openview-data\s+gex\b/i.test(code) || code.includes(GEX_BEGIN_MARKER);
}

/**
 * 清空 Pine-GEX 桥接内存缓存（用于测试或切换数据源后强制刷新）。
 */
export function clearGexPineCache(): void {
  gexBridgeCache.clear();
}

/**
 * 按标的缓存拉取 GEX 期权链数据，防止高频实时推送静默重跑脚本时重复打后端。
 */
export async function fetchGexLevelsCached(
  symbol: string,
  fetcher: (sym: string) => Promise<GexLevelsResponse>,
  ttlMs = 60_000,
): Promise<GexLevelsResponse | null> {
  const sym = symbol.trim().toUpperCase();
  if (!sym) return null;
  const now = Date.now();
  const cached = gexBridgeCache.get(sym);
  if (cached && now - cached.ts < ttlMs) {
    return cached.promise;
  }
  const promise = fetcher(sym).catch(() => {
    gexBridgeCache.delete(sym);
    return null;
  });
  gexBridgeCache.set(sym, { ts: now, promise });
  return promise;
}

/**
 * 将后端实时 GEX 数据以标准 Pine v5 字面量注入脚本的 `@openview:gex-begin`..`end` 区块。
 */
export function injectOpenViewGexData(code: string, gex: GexLevelsResponse | null): string {
  const startIdx = code.indexOf(GEX_BEGIN_MARKER);
  const endIdx = startIdx >= 0 ? code.indexOf(GEX_END_MARKER, startIdx) : -1;
  if (startIdx < 0 || endIdx < 0) return code;

  const supported = Boolean(gex?.supported);
  const topStrikes = supported && gex ? gex.strikes.slice(0, MAX_BRIDGE_STRIKES) : [];
  const note = gex
    ? gex.note || (supported ? `${gex.resolved_symbol} 期权链` : `${gex.symbol} 暂不支持美股期权链 GEX`)
    : "暂未获取到实时 GEX 期权链（可在参数中切换手动模式）";

  const lines: string[] = [
    GEX_BEGIN_MARKER,
    `bool gexSupported = ${supported ? "true" : "false"}`,
    `float gexCallWall = ${supported ? fmtNum(gex?.call_wall) : "na"}`,
    `float gexGammaFlip = ${supported ? fmtNum(gex?.gamma_flip) : "na"}`,
    `float gexPutWall = ${supported ? fmtNum(gex?.put_wall) : "na"}`,
    `float gexNetM = ${supported ? fmtNum(gex?.net_gex_m, 2) : "0.0"}`,
    `float gexPcOi = ${supported ? fmtNum(gex?.put_call_oi_ratio, 2) : "na"}`,
    `float gexSpot = ${supported ? fmtNum(gex?.spot) : "na"}`,
    `string gexRegime = "${escapePineStr(gex?.regime ?? "NEUTRAL")}"`,
    `string gexSpotSrc = "${escapePineStr(gex?.spot_source ?? "unavailable")}"`,
    `string gexFutSym = "${escapePineStr(gex?.futures_symbol ?? "")}"`,
    `string gexNote = "${escapePineStr(note)}"`,
    `int gexStrikeCount = ${topStrikes.length}`,
  ];

  for (let i = 0; i < MAX_BRIDGE_STRIKES; i++) {
    const st = topStrikes[i];
    lines.push(`string gexS${i} = "${st ? fmtNum(st.strike, 2) : ""}"`);
    lines.push(`float gexV${i} = ${st ? fmtNum(st.net_gex_m, 2) : "0.0"}`);
  }
  lines.push(GEX_END_MARKER);

  return `${code.slice(0, startIdx)}${lines.join("\n")}${code.slice(endIdx + GEX_END_MARKER.length)}`;
}
