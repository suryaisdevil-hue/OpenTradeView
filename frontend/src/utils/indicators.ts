import type { Bar, IndicatorConfig } from "../types/market";

export interface PointValue { time: number; value: number; }

export interface TailIndicatorSnapshot {
  ma: Record<string, PointValue[]>;
  ema: Record<string, PointValue[]>;
  boll: Record<string, { upper: PointValue; middle: PointValue; lower: PointValue } | null>;
  vwap: Record<string, PointValue | null>;
  macd: Record<string, { dif: PointValue; dea: PointValue; hist: PointValue } | null>;
  rsi: Record<string, PointValue | null>;
  kdj: Record<string, { k: PointValue; d: PointValue; j: PointValue } | null>;
  atr: Record<string, PointValue | null>;
}

const barDay = (b: Bar) => b.trade_date || new Date(b.ts * 1000).toISOString().slice(0, 10);
const toRsiVal = (g: number, l: number) => (l === 0 ? (g > 0 ? 100 : 50) : 100 - 100 / (1 + g / l));
const barTR = (cur: Bar, prevClose: number) => Math.max(cur.high - cur.low, Math.abs(cur.high - prevClose), Math.abs(cur.low - prevClose));

export function calcSMA(bars: Bar[], period: number): PointValue[] {
  const out: PointValue[] = [];
  if (period <= 0) return out;
  let sum = 0;
  for (let i = 0; i < bars.length; i++) {
    sum += bars[i].close;
    if (i >= period) sum -= bars[i - period].close;
    if (i >= period - 1) out.push({ time: bars[i].ts, value: sum / period });
  }
  return out;
}

export function calcEMA(bars: Bar[], period: number): PointValue[] {
  const out: PointValue[] = [];
  if (!bars.length || period <= 0) return out;
  const k = 2 / (period + 1);
  let ema = bars[0].close;
  for (let i = 0; i < bars.length; i++) {
    ema = i === 0 ? bars[0].close : bars[i].close * k + ema * (1 - k);
    if (i >= period - 1) out.push({ time: bars[i].ts, value: ema });
  }
  return out;
}

export function calcBollinger(bars: Bar[], period = 20, mult = 2) {
  const upper: PointValue[] = [], middle: PointValue[] = [], lower: PointValue[] = [];
  if (period <= 0 || bars.length < period) return { upper, middle, lower };
  const anchor = bars[0].close;
  let sum = 0, sumSq = 0;
  for (let i = 0; i < bars.length; i++) {
    const x = bars[i].close - anchor;
    sum += x; sumSq += x * x;
    if (i >= period) { const old = bars[i - period].close - anchor; sum -= old; sumSq -= old * old; }
    if (i >= period - 1) {
      const mRel = sum / period, mean = anchor + mRel;
      const std = Math.sqrt(Math.max(0, sumSq / period - mRel * mRel));
      const t = bars[i].ts;
      middle.push({ time: t, value: mean });
      upper.push({ time: t, value: mean + mult * std });
      lower.push({ time: t, value: mean - mult * std });
    }
  }
  return { upper, middle, lower };
}

export function calcVWAP(bars: Bar[]): PointValue[] {
  const out: PointValue[] = [];
  let curDay = "", cumPV = 0, cumVol = 0;
  for (const b of bars) {
    const dk = barDay(b);
    if (dk !== curDay) { curDay = dk; cumPV = 0; cumVol = 0; }
    const tp = (b.high + b.low + b.close) / 3, v = b.volume > 0 ? b.volume : 1;
    cumPV += tp * v; cumVol += v;
    out.push({ time: b.ts, value: cumVol > 0 ? cumPV / cumVol : tp });
  }
  return out;
}

export function calcMACD(bars: Bar[], fast = 12, slow = 26, signal = 9) {
  const dif: PointValue[] = [], dea: PointValue[] = [], hist: PointValue[] = [];
  if (!bars.length) return { dif, dea, hist };
  const kf = 2 / (fast + 1), ks = 2 / (slow + 1), ksig = 2 / (signal + 1);
  let ef = bars[0].close, es = bars[0].close, sv = 0;
  for (let i = 0; i < bars.length; i++) {
    const c = bars[i].close;
    ef = i === 0 ? c : c * kf + ef * (1 - kf);
    es = i === 0 ? c : c * ks + es * (1 - ks);
    const macd = ef - es;
    sv = i === 0 ? macd : macd * ksig + sv * (1 - ksig);
    const t = bars[i].ts;
    dif.push({ time: t, value: macd }); dea.push({ time: t, value: sv }); hist.push({ time: t, value: macd - sv });
  }
  return { dif, dea, hist };
}

export function calcRSI(bars: Bar[], period = 14): PointValue[] {
  const out: PointValue[] = [];
  if (bars.length <= period || period <= 0) return out;
  let g = 0, l = 0;
  for (let i = 1; i <= period; i++) { const d = bars[i].close - bars[i - 1].close; if (d >= 0) g += d; else l -= d; }
  g /= period; l /= period;
  out.push({ time: bars[period].ts, value: toRsiVal(g, l) });
  for (let i = period + 1; i < bars.length; i++) {
    const d = bars[i].close - bars[i - 1].close;
    g = (g * (period - 1) + (d > 0 ? d : 0)) / period;
    l = (l * (period - 1) + (d < 0 ? -d : 0)) / period;
    out.push({ time: bars[i].ts, value: toRsiVal(g, l) });
  }
  return out;
}

export function calcKDJ(bars: Bar[], n = 9, m1 = 3, m2 = 3) {
  const kArr: PointValue[] = [], dArr: PointValue[] = [], jArr: PointValue[] = [];
  if (!bars.length) return { k: kArr, d: dArr, j: jArr };
  const minQ: number[] = [], maxQ: number[] = [];
  let minH = 0, maxH = 0, k = 50, d = 50;
  for (let i = 0; i < bars.length; i++) {
    const exp = i - n;
    if (minH < minQ.length && minQ[minH] <= exp) minH++;
    if (maxH < maxQ.length && maxQ[maxH] <= exp) maxH++;
    while (minQ.length > minH && bars[minQ[minQ.length - 1]].low >= bars[i].low) minQ.pop();
    while (maxQ.length > maxH && bars[maxQ[maxQ.length - 1]].high <= bars[i].high) maxQ.pop();
    minQ.push(i); maxQ.push(i);
    const lo = bars[minQ[minH]].low, hi = bars[maxQ[maxH]].high;
    const rsv = hi === lo ? 50 : ((bars[i].close - lo) / (hi - lo)) * 100;
    k = ((m1 - 1) * k + rsv) / m1;
    d = ((m2 - 1) * d + k) / m2;
    kArr.push({ time: bars[i].ts, value: k }); dArr.push({ time: bars[i].ts, value: d }); jArr.push({ time: bars[i].ts, value: 3 * k - 2 * d });
  }
  return { k: kArr, d: dArr, j: jArr };
}

export function calcATR(bars: Bar[], period = 14): PointValue[] {
  const out: PointValue[] = [];
  if (bars.length <= period || period <= 0) return out;
  let sum = 0;
  for (let i = 1; i <= period; i++) sum += barTR(bars[i], bars[i - 1].close);
  let atr = sum / period;
  out.push({ time: bars[period].ts, value: atr });
  for (let i = period + 1; i < bars.length; i++) {
    atr = (atr * (period - 1) + barTR(bars[i], bars[i - 1].close)) / period;
    out.push({ time: bars[i].ts, value: atr });
  }
  return out;
}

export function toHeikinAshi(bars: Bar[]): Bar[] {
  if (!bars.length) return [];
  const res: Bar[] = new Array(bars.length);
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i], c = (b.open + b.high + b.low + b.close) / 4;
    const o = i === 0 ? (b.open + b.close) / 2 : (res[i - 1].open + res[i - 1].close) / 2;
    res[i] = { ...b, open: o, high: Math.max(b.high, o, c), low: Math.min(b.low, o, c), close: c };
  }
  return res;
}

/**
 * Stateful O(1) incremental indicator engine: O(N) init, single-step tick updates matching full recalculation precision.
 */
export class IncrementalIndicatorSession {
  private bars: Bar[];
  private indicators: IndicatorConfig[];
  private emaSt = new Map<string, number>();
  private macdSt = new Map<string, { ef: number; es: number; sig: number }>();
  private rsiSt = new Map<string, { g: number; l: number }>();
  private kdjSt = new Map<string, { k: number; d: number }>();
  private atrSt = new Map<string, number>();
  private vwapSt = new Map<string, { day: string; pv: number; vol: number }>();

  constructor(bars: Bar[], indicators: IndicatorConfig[]) {
    this.bars = bars.slice();
    this.indicators = indicators;
    for (let i = 0; i < this.bars.length - 1; i++) this.stepAt(i);
  }

  private evalAt(idx: number, commit: boolean): TailIndicatorSnapshot | null {
    const cur = this.bars[idx], prev = idx > 0 ? this.bars[idx - 1] : null, t = cur.ts;
    const snap: TailIndicatorSnapshot | null = commit ? null : { ma: {}, ema: {}, boll: {}, vwap: {}, macd: {}, rsi: {}, kdj: {}, atr: {} };

    for (const ind of this.indicators) {
      if (!ind.visible) continue;
      if (ind.kind === "MA" && snap) {
        snap.ma[ind.id] = Object.values(ind.params).map((p) => {
          if (p <= 0 || idx + 1 < p) return { time: t, value: NaN };
          let s = 0; for (let i = idx + 1 - p; i <= idx; i++) s += this.bars[i].close;
          return { time: t, value: s / p };
        });
      } else if (ind.kind === "EMA") {
        const vals = Object.entries(ind.params).map(([k, p]) => {
          if (p <= 0) return { time: t, value: NaN };
          const key = `${ind.id}:${k}`, st = this.emaSt.get(key), a = 2 / (p + 1);
          const v = st === undefined ? cur.close : cur.close * a + st * (1 - a);
          if (commit) this.emaSt.set(key, v);
          return idx + 1 >= p ? { time: t, value: v } : { time: t, value: NaN };
        });
        if (snap) snap.ema[ind.id] = vals;
      } else if (ind.kind === "BOLL" && snap) {
        const p = ind.params.period ?? 20, mult = ind.params.mult ?? 2;
        if (idx + 1 < p) snap.boll[ind.id] = null;
        else {
          let sum = 0, sq = 0;
          for (let i = idx + 1 - p; i <= idx; i++) sum += this.bars[i].close;
          const mean = sum / p;
          for (let i = idx + 1 - p; i <= idx; i++) { const d = this.bars[i].close - mean; sq += d * d; }
          const std = Math.sqrt(sq / p);
          snap.boll[ind.id] = { middle: { time: t, value: mean }, upper: { time: t, value: mean + mult * std }, lower: { time: t, value: mean - mult * std } };
        }
      } else if (ind.kind === "VWAP") {
        const st = this.vwapSt.get(ind.id), dk = barDay(cur), tp = (cur.high + cur.low + cur.close) / 3, v = cur.volume > 0 ? cur.volume : 1;
        const pv = (st && st.day === dk ? st.pv : 0) + tp * v, vol = (st && st.day === dk ? st.vol : 0) + v;
        if (commit) this.vwapSt.set(ind.id, { day: dk, pv, vol });
        else snap!.vwap[ind.id] = { time: t, value: pv / vol };
      } else if (ind.kind === "MACD") {
        const kf = 2 / ((ind.params.fast ?? 12) + 1), ks = 2 / ((ind.params.slow ?? 26) + 1), ksig = 2 / ((ind.params.signal ?? 9) + 1);
        const st = this.macdSt.get(ind.id);
        const ef = st ? cur.close * kf + st.ef * (1 - kf) : cur.close;
        const es = st ? cur.close * ks + st.es * (1 - ks) : cur.close;
        const dif = ef - es, dea = st ? dif * ksig + st.sig * (1 - ksig) : dif;
        if (commit) this.macdSt.set(ind.id, { ef, es, sig: dea });
        else snap!.macd[ind.id] = { dif: { time: t, value: dif }, dea: { time: t, value: dea }, hist: { time: t, value: dif - dea } };
      } else if (ind.kind === "RSI") {
        const p = ind.params.period ?? 14;
        let nextSt: { g: number; l: number } | null = null;
        if (idx === p) {
          let g = 0, l = 0;
          for (let i = 1; i <= p; i++) { const d = this.bars[i].close - this.bars[i - 1].close; if (d >= 0) g += d; else l -= d; }
          nextSt = { g: g / p, l: l / p };
        } else if (idx > p && prev) {
          const st = this.rsiSt.get(ind.id);
          if (st) { const d = cur.close - prev.close; nextSt = { g: (st.g * (p - 1) + (d > 0 ? d : 0)) / p, l: (st.l * (p - 1) + (d < 0 ? -d : 0)) / p }; }
        }
        if (commit && nextSt) this.rsiSt.set(ind.id, nextSt);
        else if (snap) snap.rsi[ind.id] = nextSt ? { time: t, value: toRsiVal(nextSt.g, nextSt.l) } : null;
      } else if (ind.kind === "KDJ") {
        const nW = ind.params.n ?? 9, m1 = ind.params.m1 ?? 3, m2 = ind.params.m2 ?? 3;
        const st = this.kdjSt.get(ind.id) ?? { k: 50, d: 50 };
        let lo = Infinity, hi = -Infinity;
        for (let i = Math.max(0, idx + 1 - nW); i <= idx; i++) { if (this.bars[i].low < lo) lo = this.bars[i].low; if (this.bars[i].high > hi) hi = this.bars[i].high; }
        const rsv = hi === lo ? 50 : ((cur.close - lo) / (hi - lo)) * 100;
        const k = ((m1 - 1) * st.k + rsv) / m1, d = ((m2 - 1) * st.d + k) / m2;
        if (commit) this.kdjSt.set(ind.id, { k, d });
        else snap!.kdj[ind.id] = { k: { time: t, value: k }, d: { time: t, value: d }, j: { time: t, value: 3 * k - 2 * d } };
      } else if (ind.kind === "ATR") {
        const p = ind.params.period ?? 14;
        let nextAtr: number | null = null;
        if (idx === p) {
          let sum = 0; for (let i = 1; i <= p; i++) sum += barTR(this.bars[i], this.bars[i - 1].close);
          nextAtr = sum / p;
        } else if (idx > p && prev) {
          const st = this.atrSt.get(ind.id);
          if (st !== undefined) nextAtr = (st * (p - 1) + barTR(cur, prev.close)) / p;
        }
        if (commit && nextAtr !== null) this.atrSt.set(ind.id, nextAtr);
        else if (snap) snap.atr[ind.id] = nextAtr !== null ? { time: t, value: nextAtr } : null;
      }
    }
    return snap;
  }

  private stepAt(idx: number) { this.evalAt(idx, true); }

  updateTail(nextBar: Bar): TailIndicatorSnapshot {
    const n = this.bars.length;
    if (n === 0 || nextBar.ts > this.bars[n - 1].ts) {
      this.bars.push(nextBar);
      if (this.bars.length >= 2) this.stepAt(this.bars.length - 2);
    } else if (nextBar.ts === this.bars[n - 1].ts) {
      this.bars[n - 1] = nextBar;
    }
    return this.evalAt(this.bars.length - 1, false)!;
  }
}
