import type { Bar, IndicatorConfig } from "../types/market";
import { calcATR, calcBollinger, calcEMA, calcRSI, calcSMA } from "./indicators";

export interface IndicatorPoint { time: number; value: number; color?: string; }
export interface ComputedIndicatorOutput {
  label: string;
  color: string;
  style?: "line" | "histogram" | "stepline" | "dots";
  lineWidth?: 1 | 2;
  data: IndicatorPoint[];
}

function calcWMA(values: number[], bars: Bar[], period: number): IndicatorPoint[] {
  const p = Math.max(1, Math.round(period)), denom = (p * (p + 1)) / 2;
  const out: IndicatorPoint[] = [];
  if (bars.length < p) return out;
  for (let i = p - 1; i < bars.length; i++) {
    let acc = 0;
    for (let k = 0; k < p; k++) acc += values[i - p + 1 + k] * (k + 1);
    out.push({ time: bars[i].ts, value: acc / denom });
  }
  return out;
}

function emaRaw(values: number[], period: number): number[] {
  const k = 2 / (Math.max(1, period) + 1), res: number[] = new Array(values.length);
  for (let i = 0; i < values.length; i++) res[i] = i === 0 ? values[0] : values[i] * k + res[i - 1] * (1 - k);
  return res;
}

function trAt(bars: Bar[], i: number): number {
  if (i === 0) return bars[0].high - bars[0].low;
  const pc = bars[i - 1].close;
  return Math.max(bars[i].high - bars[i].low, Math.abs(bars[i].high - pc), Math.abs(bars[i].low - pc));
}

export function computeIndicatorOutputs(
  ind: IndicatorConfig, bars: Bar[], upColor = "#26a69a", downColor = "#ef5350"
): ComputedIndicatorOutput[] {
  if (!bars.length) return [];
  const closes = bars.map((b) => b.close);
  const p = ind.params;

  switch (ind.kind) {
    case "ALMA": {
      const win = Math.max(2, Math.round(p.window ?? 9)), off = Math.min(1, Math.max(0, p.offset ?? 0.85)), sig = Math.max(0.5, p.sigma ?? 6);
      const m = off * (win - 1), s = win / sig;
      const weights = Array.from({ length: win }, (_, k) => Math.exp(-((k - m) ** 2) / (2 * s * s)));
      const wSum = weights.reduce((a, b) => a + b, 0) || 1;
      const data: IndicatorPoint[] = [];
      for (let i = win - 1; i < bars.length; i++) {
        let val = 0; for (let k = 0; k < win; k++) val += closes[i - win + 1 + k] * weights[k];
        data.push({ time: bars[i].ts, value: val / wSum });
      }
      return [{ label: "ALMA", color: "#38bdf8", data }];
    }
    case "WMA":
      return [{ label: "WMA", color: "#f59e0b", data: calcWMA(closes, bars, p.period ?? 20) }];
    case "HMA": {
      const per = Math.max(2, Math.round(p.period ?? 20)), half = Math.max(1, Math.floor(per / 2)), sqrtP = Math.max(1, Math.round(Math.sqrt(per)));
      const wHalf = calcWMA(closes, bars, half), wFull = calcWMA(closes, bars, per);
      const mapHalf = new Map(wHalf.map((pt) => [pt.time, pt.value]));
      const diffSeries: number[] = [], diffBars: Bar[] = [];
      for (let i = 0; i < wFull.length; i++) {
        const hv = mapHalf.get(wFull[i].time);
        if (hv !== undefined) {
          diffSeries.push(2 * hv - wFull[i].value);
          diffBars.push({ ...bars[0], ts: wFull[i].time, close: 2 * hv - wFull[i].value });
        }
      }
      return [{ label: "HMA", color: "#a855f7", lineWidth: 2, data: calcWMA(diffSeries, diffBars, sqrtP) }];
    }
    case "DEMA": {
      const per = Math.max(2, Math.round(p.period ?? 20)), e1 = emaRaw(closes, per), e2 = emaRaw(e1, per);
      return [{ label: "DEMA", color: "#22c55e", data: bars.slice(per - 1).map((b, idx) => ({ time: b.ts, value: 2 * e1[idx + per - 1] - e2[idx + per - 1] })) }];
    }
    case "TEMA": {
      const per = Math.max(2, Math.round(p.period ?? 20)), e1 = emaRaw(closes, per), e2 = emaRaw(e1, per), e3 = emaRaw(e2, per);
      return [{ label: "TEMA", color: "#ec4899", data: bars.slice(per - 1).map((b, idx) => { const i = idx + per - 1; return { time: b.ts, value: 3 * e1[i] - 3 * e2[i] + e3[i] }; }) }];
    }
    case "VWMA": {
      const per = Math.max(2, Math.round(p.period ?? 20)), data: IndicatorPoint[] = [];
      for (let i = per - 1; i < bars.length; i++) {
        let pv = 0, vol = 0;
        for (let k = i - per + 1; k <= i; k++) { const v = bars[k].volume > 0 ? bars[k].volume : 1; pv += bars[k].close * v; vol += v; }
        data.push({ time: bars[i].ts, value: vol > 0 ? pv / vol : bars[i].close });
      }
      return [{ label: "VWMA", color: "#06b6d4", data }];
    }
    case "KC": {
      const per = Math.max(2, Math.round(p.period ?? 20)), mult = p.mult ?? 2;
      const emaPts = calcEMA(bars, per), atrPts = calcATR(bars, per), atrMap = new Map(atrPts.map((pt) => [pt.time, pt.value]));
      const up: IndicatorPoint[] = [], mid: IndicatorPoint[] = [], lo: IndicatorPoint[] = [];
      for (const pt of emaPts) {
        const av = atrMap.get(pt.time); if (av === undefined) continue;
        mid.push(pt); up.push({ time: pt.time, value: pt.value + mult * av }); lo.push({ time: pt.time, value: pt.value - mult * av });
      }
      return [{ label: "KC Upper", color: "#38bdf8", data: up }, { label: "KC Mid", color: "#f59e0b", data: mid }, { label: "KC Lower", color: "#38bdf8", data: lo }];
    }
    case "DC": {
      const per = Math.max(2, Math.round(p.period ?? 20)), up: IndicatorPoint[] = [], mid: IndicatorPoint[] = [], lo: IndicatorPoint[] = [];
      for (let i = per - 1; i < bars.length; i++) {
        let hi = -Infinity, low = Infinity;
        for (let k = i - per + 1; k <= i; k++) { if (bars[k].high > hi) hi = bars[k].high; if (bars[k].low < low) low = bars[k].low; }
        up.push({ time: bars[i].ts, value: hi }); lo.push({ time: bars[i].ts, value: low }); mid.push({ time: bars[i].ts, value: (hi + low) / 2 });
      }
      return [{ label: "DC Upper", color: "#26a69a", data: up }, { label: "DC Mid", color: "#94a3b8", data: mid }, { label: "DC Lower", color: "#ef5350", data: lo }];
    }
    case "SUPERTREND": {
      const per = Math.max(2, Math.round(p.period ?? 10)), mult = p.mult ?? 3;
      const atrPts = calcATR(bars, per), atrMap = new Map(atrPts.map((pt) => [pt.time, pt.value]));
      const data: IndicatorPoint[] = [];
      let dir = 1, upperBand = 0, lowerBand = 0;
      for (let i = 0; i < bars.length; i++) {
        const av = atrMap.get(bars[i].ts); if (av === undefined) continue;
        const hl2 = (bars[i].high + bars[i].low) / 2, rawUp = hl2 + mult * av, rawLo = hl2 - mult * av;
        if (!data.length) { upperBand = rawUp; lowerBand = rawLo; dir = bars[i].close >= hl2 ? 1 : -1; }
        else {
          const prevC = bars[i - 1].close;
          upperBand = rawUp < upperBand || prevC > upperBand ? rawUp : upperBand;
          lowerBand = rawLo > lowerBand || prevC < lowerBand ? rawLo : lowerBand;
          if (dir === -1 && bars[i].close > upperBand) dir = 1;
          else if (dir === 1 && bars[i].close < lowerBand) dir = -1;
        }
        data.push({ time: bars[i].ts, value: dir === 1 ? lowerBand : upperBand, color: dir === 1 ? upColor : downColor });
      }
      return [{ label: "Supertrend", color: upColor, style: "stepline", lineWidth: 2, data }];
    }
    case "SAR": {
      if (bars.length < 3) return [];
      const step = Math.max(0.005, p.step ?? 0.02), maxAf = Math.max(step, p.max ?? 0.2);
      let isLong = bars[1].close >= bars[0].close, sar = isLong ? bars[0].low : bars[0].high;
      let ep = isLong ? bars[1].high : bars[1].low, af = step;
      const data: IndicatorPoint[] = [];
      for (let i = 2; i < bars.length; i++) {
        const b = bars[i], prev = bars[i - 1];
        sar = sar + af * (ep - sar);
        if (isLong) {
          sar = Math.min(sar, prev.low, bars[i - 2].low);
          if (b.low < sar) { isLong = false; sar = ep; ep = b.low; af = step; }
          else if (b.high > ep) { ep = b.high; af = Math.min(maxAf, af + step); }
        } else {
          sar = Math.max(sar, prev.high, bars[i - 2].high);
          if (b.high > sar) { isLong = true; sar = ep; ep = b.high; af = step; }
          else if (b.low < ep) { ep = b.low; af = Math.min(maxAf, af + step); }
        }
        data.push({ time: b.ts, value: sar, color: isLong ? upColor : downColor });
      }
      return [{ label: "SAR", color: "#f59e0b", style: "dots", data }];
    }
    case "ICHIMOKU": {
      const tP = Math.max(2, Math.round(p.tenkan ?? 9)), kP = Math.max(2, Math.round(p.kijun ?? 26)), bP = Math.max(2, Math.round(p.senkouB ?? 52));
      const midHL = (idx: number, len: number) => {
        let hi = -Infinity, lo = Infinity;
        for (let k = Math.max(0, idx - len + 1); k <= idx; k++) { if (bars[k].high > hi) hi = bars[k].high; if (bars[k].low < lo) lo = bars[k].low; }
        return (hi + lo) / 2;
      };
      const tenkan: IndicatorPoint[] = [], kijun: IndicatorPoint[] = [], spanA: IndicatorPoint[] = [], spanB: IndicatorPoint[] = [];
      for (let i = 0; i < bars.length; i++) {
        const tv = midHL(i, tP), kv = midHL(i, kP), sb = midHL(i, bP);
        if (i >= tP - 1) tenkan.push({ time: bars[i].ts, value: tv });
        if (i >= kP - 1) kijun.push({ time: bars[i].ts, value: kv });
        if (i >= bP - 1) { spanA.push({ time: bars[i].ts, value: (tv + kv) / 2 }); spanB.push({ time: bars[i].ts, value: sb }); }
      }
      return [
        { label: "Tenkan", color: "#38bdf8", data: tenkan }, { label: "Kijun", color: "#ef5350", data: kijun },
        { label: "Span A", color: "#26a69a", data: spanA }, { label: "Span B", color: "#f59e0b", data: spanB },
      ];
    }
    case "PIVOT": {
      const lb = Math.max(5, Math.min(bars.length, Math.round(p.lookback ?? 20)));
      const slice = bars.slice(-lb), refSlice = bars.slice(-Math.min(bars.length, lb * 2), -lb);
      const calcBase = refSlice.length >= 2 ? refSlice : slice;
      let hi = -Infinity, lo = Infinity;
      for (const b of calcBase) { if (b.high > hi) hi = b.high; if (b.low < lo) lo = b.low; }
      const c = calcBase[calcBase.length - 1].close, pp = (hi + lo + c) / 3;
      const r1 = 2 * pp - lo, s1 = 2 * pp - hi, r2 = pp + (hi - lo), s2 = pp - (hi - lo);
      const mk = (val: number) => slice.map((b) => ({ time: b.ts, value: val }));
      return [
        { label: "R2", color: "#ef5350", style: "stepline", data: mk(r2) }, { label: "R1", color: "#f97316", style: "stepline", data: mk(r1) },
        { label: "P", color: "#facc15", style: "stepline", lineWidth: 2, data: mk(pp) },
        { label: "S1", color: "#22c55e", style: "stepline", data: mk(s1) }, { label: "S2", color: "#26a69a", style: "stepline", data: mk(s2) },
      ];
    }
    case "AUTO_FIB": {
      const lb = Math.max(10, Math.min(bars.length, Math.round(p.lookback ?? 120))), slice = bars.slice(-lb);
      let hi = -Infinity, lo = Infinity;
      for (const b of slice) { if (b.high > hi) hi = b.high; if (b.low < lo) lo = b.low; }
      const diff = hi - lo;
      return [
        { r: 0, c: "#64748b" }, { r: 0.236, c: "#ef5350" }, { r: 0.382, c: "#f59e0b" },
        { r: 0.5, c: "#22c55e" }, { r: 0.618, c: "#2962ff" }, { r: 0.786, c: "#a855f7" }, { r: 1, c: "#64748b" },
      ].map(({ r, c }) => ({ label: `Fib ${r}`, color: c, style: "stepline" as const, data: slice.map((b) => ({ time: b.ts, value: hi - diff * r })) }));
    }
    case "AUTO_TREND": {
      const lb = Math.max(12, Math.min(bars.length, Math.round(p.lookback ?? 80))), slice = bars.slice(-lb), half = Math.floor(slice.length / 2);
      if (half < 2) return [];
      let hi1 = 0, hi2 = half, lo1 = 0, lo2 = half;
      for (let i = 1; i < half; i++) { if (slice[i].high > slice[hi1].high) hi1 = i; if (slice[i].low < slice[lo1].low) lo1 = i; }
      for (let i = half + 1; i < slice.length; i++) { if (slice[i].high > slice[hi2].high) hi2 = i; if (slice[i].low < slice[lo2].low) lo2 = i; }
      const slopeH = (slice[hi2].high - slice[hi1].high) / Math.max(1, hi2 - hi1);
      const slopeL = (slice[lo2].low - slice[lo1].low) / Math.max(1, lo2 - lo1);
      return [
        { label: "Resistance Trendline", color: "#ef5350", lineWidth: 2, data: slice.slice(hi1).map((b, k) => ({ time: b.ts, value: slice[hi1].high + slopeH * k })) },
        { label: "Support Trendline", color: "#26a69a", lineWidth: 2, data: slice.slice(lo1).map((b, k) => ({ time: b.ts, value: slice[lo1].low + slopeL * k })) },
      ];
    }
    case "ZIGZAG": {
      const devPct = Math.max(0.2, p.deviation ?? 3) / 100;
      const pivots: IndicatorPoint[] = [{ time: bars[0].ts, value: bars[0].close }];
      let dir = 0, lastVal = bars[0].close;
      for (let i = 1; i < bars.length; i++) {
        const b = bars[i];
        if (dir === 0) {
          if (b.high >= lastVal * (1 + devPct)) { dir = 1; lastVal = b.high; pivots.push({ time: b.ts, value: lastVal }); }
          else if (b.low <= lastVal * (1 - devPct)) { dir = -1; lastVal = b.low; pivots.push({ time: b.ts, value: lastVal }); }
        } else if (dir === 1) {
          if (b.high > lastVal) { lastVal = b.high; pivots[pivots.length - 1] = { time: b.ts, value: lastVal }; }
          else if (b.low <= lastVal * (1 - devPct)) { dir = -1; lastVal = b.low; pivots.push({ time: b.ts, value: lastVal }); }
        } else {
          if (b.low < lastVal) { lastVal = b.low; pivots[pivots.length - 1] = { time: b.ts, value: lastVal }; }
          else if (b.high >= lastVal * (1 + devPct)) { dir = 1; lastVal = b.high; pivots.push({ time: b.ts, value: lastVal }); }
        }
      }
      return [{ label: "ZigZag", color: "#f59e0b", lineWidth: 2, data: pivots }];
    }
    case "VOL_24H": {
      const win = Math.max(2, Math.round(p.bars ?? 24));
      let acc = 0; const data: IndicatorPoint[] = [];
      for (let i = 0; i < bars.length; i++) {
        acc += Math.max(0, bars[i].volume);
        if (i >= win) acc -= Math.max(0, bars[i - win].volume);
        if (i >= win - 1) data.push({ time: bars[i].ts, value: acc });
      }
      return [{ label: "24h Vol", color: "#38bdf8", style: "histogram", data }];
    }
    case "AD": {
      let ad = 0; const data: IndicatorPoint[] = [];
      for (const b of bars) {
        const hl = b.high - b.low, mfm = hl > 0 ? ((b.close - b.low) - (b.high - b.close)) / hl : 0;
        ad += mfm * Math.max(0, b.volume);
        data.push({ time: b.ts, value: ad });
      }
      return [{ label: "A/D", color: "#38bdf8", lineWidth: 2, data }];
    }
    case "OBV": {
      let obv = 0; const data: IndicatorPoint[] = [{ time: bars[0].ts, value: 0 }];
      for (let i = 1; i < bars.length; i++) {
        if (bars[i].close > bars[i - 1].close) obv += Math.max(0, bars[i].volume);
        else if (bars[i].close < bars[i - 1].close) obv -= Math.max(0, bars[i].volume);
        data.push({ time: bars[i].ts, value: obv });
      }
      return [{ label: "OBV", color: "#22c55e", lineWidth: 2, data }];
    }
    case "CMF": {
      const per = Math.max(2, Math.round(p.period ?? 20)), data: IndicatorPoint[] = [];
      for (let i = per - 1; i < bars.length; i++) {
        let mfvSum = 0, vSum = 0;
        for (let k = i - per + 1; k <= i; k++) {
          const b = bars[k], hl = b.high - b.low, mfm = hl > 0 ? ((b.close - b.low) - (b.high - b.close)) / hl : 0, v = Math.max(0, b.volume);
          mfvSum += mfm * v; vSum += v;
        }
        const val = vSum > 0 ? mfvSum / vSum : 0;
        data.push({ time: bars[i].ts, value: val, color: val >= 0 ? upColor : downColor });
      }
      return [{ label: "CMF", color: "#38bdf8", style: "histogram", data }];
    }
    case "MFI": {
      const per = Math.max(2, Math.round(p.period ?? 14)), data: IndicatorPoint[] = [];
      for (let i = per; i < bars.length; i++) {
        let pos = 0, neg = 0;
        for (let k = i - per + 1; k <= i; k++) {
          const tpCur = (bars[k].high + bars[k].low + bars[k].close) / 3, tpPrev = (bars[k - 1].high + bars[k - 1].low + bars[k - 1].close) / 3;
          const mf = tpCur * Math.max(0, bars[k].volume);
          if (tpCur >= tpPrev) pos += mf; else neg += mf;
        }
        const val = neg === 0 ? (pos > 0 ? 100 : 50) : 100 - 100 / (1 + pos / neg);
        data.push({ time: bars[i].ts, value: val });
      }
      return [{ label: "MFI", color: "#a855f7", lineWidth: 2, data }];
    }
    case "AROON": {
      const per = Math.max(2, Math.round(p.period ?? 14)), up: IndicatorPoint[] = [], dn: IndicatorPoint[] = [];
      for (let i = per; i < bars.length; i++) {
        let hiIdx = i - per, loIdx = i - per;
        for (let k = i - per + 1; k <= i; k++) { if (bars[k].high >= bars[hiIdx].high) hiIdx = k; if (bars[k].low <= bars[loIdx].low) loIdx = k; }
        up.push({ time: bars[i].ts, value: ((per - (i - hiIdx)) / per) * 100 });
        dn.push({ time: bars[i].ts, value: ((per - (i - loIdx)) / per) * 100 });
      }
      return [{ label: "Aroon Up", color: "#26a69a", data: up }, { label: "Aroon Down", color: "#ef5350", data: dn }];
    }
    case "ADX": {
      const per = Math.max(2, Math.round(p.period ?? 14));
      if (bars.length <= per * 2) return [];
      const trs: number[] = [0], pdm: number[] = [0], mdm: number[] = [0];
      for (let i = 1; i < bars.length; i++) {
        trs.push(trAt(bars, i));
        const upMove = bars[i].high - bars[i - 1].high, dnMove = bars[i - 1].low - bars[i].low;
        pdm.push(upMove > dnMove && upMove > 0 ? upMove : 0);
        mdm.push(dnMove > upMove && dnMove > 0 ? dnMove : 0);
      }
      let str = trs.slice(1, per + 1).reduce((a, b) => a + b, 0);
      let spdm = pdm.slice(1, per + 1).reduce((a, b) => a + b, 0);
      let smdm = mdm.slice(1, per + 1).reduce((a, b) => a + b, 0);
      const dxArr: Array<{ ts: number; dx: number; pdi: number; mdi: number }> = [];
      for (let i = per; i < bars.length; i++) {
        if (i > per) { str = str - str / per + trs[i]; spdm = spdm - spdm / per + pdm[i]; smdm = smdm - smdm / per + mdm[i]; }
        const pdi = str > 0 ? (spdm / str) * 100 : 0, mdi = str > 0 ? (smdm / str) * 100 : 0;
        const dx = pdi + mdi > 0 ? (Math.abs(pdi - mdi) / (pdi + mdi)) * 100 : 0;
        dxArr.push({ ts: bars[i].ts, dx, pdi, mdi });
      }
      if (dxArr.length < per) return [];
      let adx = dxArr.slice(0, per).reduce((a, b) => a + b.dx, 0) / per;
      const adxOut: IndicatorPoint[] = [], pdiOut: IndicatorPoint[] = [], mdiOut: IndicatorPoint[] = [];
      for (let i = per - 1; i < dxArr.length; i++) {
        if (i > per - 1) adx = (adx * (per - 1) + dxArr[i].dx) / per;
        adxOut.push({ time: dxArr[i].ts, value: adx });
        pdiOut.push({ time: dxArr[i].ts, value: dxArr[i].pdi });
        mdiOut.push({ time: dxArr[i].ts, value: dxArr[i].mdi });
      }
      return [{ label: "ADX", color: "#facc15", lineWidth: 2, data: adxOut }, { label: "+DI", color: "#26a69a", data: pdiOut }, { label: "-DI", color: "#ef5350", data: mdiOut }];
    }
    case "AO": {
      const fast = Math.max(2, Math.round(p.fast ?? 5)), slow = Math.max(fast + 1, Math.round(p.slow ?? 34));
      const hl2Bars = bars.map((b) => ({ ...b, close: (b.high + b.low) / 2 }));
      const fMap = new Map(calcSMA(hl2Bars, fast).map((pt) => [pt.time, pt.value]));
      const sPts = calcSMA(hl2Bars, slow), data: IndicatorPoint[] = [];
      for (let i = 0; i < sPts.length; i++) {
        const fv = fMap.get(sPts[i].time); if (fv === undefined) continue;
        const v = fv - sPts[i].value, prev = data[data.length - 1]?.value ?? 0;
        data.push({ time: sPts[i].time, value: v, color: v >= prev ? upColor : downColor });
      }
      return [{ label: "AO", color: upColor, style: "histogram", data }];
    }
    case "CCI": {
      const per = Math.max(2, Math.round(p.period ?? 20)), tps = bars.map((b) => (b.high + b.low + b.close) / 3), data: IndicatorPoint[] = [];
      for (let i = per - 1; i < bars.length; i++) {
        let sum = 0; for (let k = i - per + 1; k <= i; k++) sum += tps[k];
        const ma = sum / per;
        let md = 0; for (let k = i - per + 1; k <= i; k++) md += Math.abs(tps[k] - ma);
        md /= per;
        data.push({ time: bars[i].ts, value: md > 0 ? (tps[i] - ma) / (0.015 * md) : 0 });
      }
      return [{ label: "CCI", color: "#38bdf8", lineWidth: 2, data }];
    }
    case "STOCH": {
      const kP = Math.max(2, Math.round(p.k ?? 14)), sm = Math.max(1, Math.round(p.smooth ?? 3)), dP = Math.max(1, Math.round(p.d ?? 3));
      const rawK: IndicatorPoint[] = [];
      for (let i = kP - 1; i < bars.length; i++) {
        let hi = -Infinity, lo = Infinity;
        for (let k = i - kP + 1; k <= i; k++) { if (bars[k].high > hi) hi = bars[k].high; if (bars[k].low < lo) lo = bars[k].low; }
        rawK.push({ time: bars[i].ts, value: hi > lo ? ((bars[i].close - lo) / (hi - lo)) * 100 : 50 });
      }
      const kSmoothed = calcSMA(rawK.map((pt) => ({ ...bars[0], ts: pt.time, close: pt.value })), sm);
      const dSmoothed = calcSMA(kSmoothed.map((pt) => ({ ...bars[0], ts: pt.time, close: pt.value })), dP);
      return [{ label: "%K", color: "#38bdf8", data: kSmoothed }, { label: "%D", color: "#f59e0b", data: dSmoothed }];
    }
    case "STOCH_RSI": {
      const rP = Math.max(2, Math.round(p.rsiPeriod ?? 14)), sP = Math.max(2, Math.round(p.stochPeriod ?? 14)), kP = Math.max(1, Math.round(p.k ?? 3)), dP = Math.max(1, Math.round(p.d ?? 3));
      const rsi = calcRSI(bars, rP), raw: IndicatorPoint[] = [];
      for (let i = sP - 1; i < rsi.length; i++) {
        let hi = -Infinity, lo = Infinity;
        for (let k = i - sP + 1; k <= i; k++) { if (rsi[k].value > hi) hi = rsi[k].value; if (rsi[k].value < lo) lo = rsi[k].value; }
        raw.push({ time: rsi[i].time, value: hi > lo ? ((rsi[i].value - lo) / (hi - lo)) * 100 : 50 });
      }
      const kOut = calcSMA(raw.map((pt) => ({ ...bars[0], ts: pt.time, close: pt.value })), kP);
      const dOut = calcSMA(kOut.map((pt) => ({ ...bars[0], ts: pt.time, close: pt.value })), dP);
      return [{ label: "StochRSI K", color: "#38bdf8", data: kOut }, { label: "StochRSI D", color: "#f59e0b", data: dOut }];
    }
    case "WILLR": {
      const per = Math.max(2, Math.round(p.period ?? 14)), data: IndicatorPoint[] = [];
      for (let i = per - 1; i < bars.length; i++) {
        let hi = -Infinity, lo = Infinity;
        for (let k = i - per + 1; k <= i; k++) { if (bars[k].high > hi) hi = bars[k].high; if (bars[k].low < lo) lo = bars[k].low; }
        data.push({ time: bars[i].ts, value: hi > lo ? ((hi - bars[i].close) / (hi - lo)) * -100 : -50 });
      }
      return [{ label: "%R", color: "#a855f7", data }];
    }
    case "MOM": {
      const per = Math.max(1, Math.round(p.period ?? 10));
      return [{ label: "MOM", color: "#38bdf8", data: bars.slice(per).map((b, idx) => ({ time: b.ts, value: b.close - bars[idx].close })) }];
    }
    case "ROC": {
      const per = Math.max(1, Math.round(p.period ?? 12));
      return [{ label: "ROC", color: "#22c55e", data: bars.slice(per).map((b, idx) => ({ time: b.ts, value: bars[idx].close !== 0 ? ((b.close - bars[idx].close) / bars[idx].close) * 100 : 0 })) }];
    }
    case "CHOP": {
      const per = Math.max(2, Math.round(p.period ?? 14)), data: IndicatorPoint[] = [];
      const denom = Math.log10(per) || 1;
      for (let i = per - 1; i < bars.length; i++) {
        let trSum = 0, hi = -Infinity, lo = Infinity;
        for (let k = i - per + 1; k <= i; k++) { trSum += trAt(bars, k); if (bars[k].high > hi) hi = bars[k].high; if (bars[k].low < lo) lo = bars[k].low; }
        const val = hi > lo && trSum > 0 ? (100 * Math.log10(trSum / (hi - lo))) / denom : 50;
        data.push({ time: bars[i].ts, value: val });
      }
      return [{ label: "CHOP", color: "#f97316", data }];
    }
    case "TRIX": {
      const per = Math.max(2, Math.round(p.period ?? 15)), e1 = emaRaw(closes, per), e2 = emaRaw(e1, per), e3 = emaRaw(e2, per), data: IndicatorPoint[] = [];
      for (let i = Math.max(1, per); i < bars.length; i++) {
        data.push({ time: bars[i].ts, value: e3[i - 1] !== 0 ? ((e3[i] - e3[i - 1]) / e3[i - 1]) * 100 : 0 });
      }
      return [{ label: "TRIX", color: "#ec4899", data }];
    }
    case "BBW": {
      const per = Math.max(2, Math.round(p.period ?? 20)), mult = p.mult ?? 2, b = calcBollinger(bars, per, mult), data: IndicatorPoint[] = [];
      for (let i = 0; i < b.middle.length; i++) {
        const m = b.middle[i].value;
        data.push({ time: b.middle[i].time, value: m !== 0 ? ((b.upper[i].value - b.lower[i].value) / m) * 100 : 0 });
      }
      return [{ label: "BBW", color: "#38bdf8", data }];
    }
    case "STDDEV": {
      const per = Math.max(2, Math.round(p.period ?? 20)), data: IndicatorPoint[] = [];
      for (let i = per - 1; i < bars.length; i++) {
        let sum = 0; for (let k = i - per + 1; k <= i; k++) sum += closes[k];
        const mean = sum / per;
        let sq = 0; for (let k = i - per + 1; k <= i; k++) sq += (closes[k] - mean) ** 2;
        data.push({ time: bars[i].ts, value: Math.sqrt(sq / per) });
      }
      return [{ label: "StdDev", color: "#f59e0b", data }];
    }
    default:
      return [];
  }
}
