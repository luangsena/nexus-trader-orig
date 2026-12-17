// src/lib/engine/utils.ts
function avg(values) {
  if (values.length === 0) return 0;
  return values.reduce((a, b) => a + b, 0) / values.length;
}
function stdDev(values) {
  if (values.length < 2) return 0;
  const m = avg(values);
  const variance = values.reduce((acc, v) => acc + (v - m) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}
function sum(values) {
  return values.reduce((a, b) => a + b, 0);
}

// src/lib/engine/ta.ts
function sma(values, period) {
  const out = Array(values.length).fill(null);
  if (period <= 0) return out;
  for (let i = period - 1; i < values.length; i++) {
    const slice = values.slice(i - period + 1, i + 1);
    out[i] = avg(slice);
  }
  return out;
}
function ema(values, period) {
  const out = Array(values.length).fill(null);
  if (period <= 0 || values.length < period) return out;
  const k = 2 / (period + 1);
  let prev = avg(values.slice(0, period));
  out[period - 1] = prev;
  for (let i = period; i < values.length; i++) {
    prev = values[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}
function rsi(values, period = 14) {
  const out = Array(values.length).fill(null);
  if (values.length < period + 1 || period <= 0) return out;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const diff = values[i] - values[i - 1];
    if (diff >= 0) gain += diff;
    else loss -= diff;
  }
  let avgGain = gain / period;
  let avgLoss = loss / period;
  out[period] = calcRsi(avgGain, avgLoss);
  for (let i = period + 1; i < values.length; i++) {
    const diff = values[i] - values[i - 1];
    const g = diff > 0 ? diff : 0;
    const l = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (period - 1) + g) / period;
    avgLoss = (avgLoss * (period - 1) + l) / period;
    out[i] = calcRsi(avgGain, avgLoss);
  }
  return out;
}
function calcRsi(avgGain, avgLoss) {
  if (avgLoss === 0 && avgGain === 0) return 50;
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}
function bollingerBands(values, period = 20, mult = 2) {
  const out = Array(values.length).fill(null);
  if (period <= 0 || values.length < period) return out;
  for (let i = period - 1; i < values.length; i++) {
    const slice = values.slice(i - period + 1, i + 1);
    const middle = avg(slice);
    const sd = stdDev(slice);
    const upper = middle + mult * sd;
    const lower = middle - mult * sd;
    const bandwidth = middle === 0 ? 0 : (upper - lower) / middle * 100;
    const denom = upper - lower;
    const percentB = denom === 0 ? 0.5 : (values[i] - lower) / denom;
    out[i] = { upper, middle, lower, bandwidth, percentB, stdDev: sd };
  }
  return out;
}
function trueRange(highs2, lows2, closes2) {
  const out = [];
  for (let i = 0; i < highs2.length; i++) {
    if (i === 0) {
      out.push(highs2[i] - lows2[i]);
      continue;
    }
    const hl = highs2[i] - lows2[i];
    const hc = Math.abs(highs2[i] - closes2[i - 1]);
    const lc = Math.abs(lows2[i] - closes2[i - 1]);
    out.push(Math.max(hl, hc, lc));
  }
  return out;
}
function atr(highs2, lows2, closes2, period = 14) {
  const tr = trueRange(highs2, lows2, closes2);
  const out = Array(tr.length).fill(null);
  if (tr.length < period) return out;
  let prev = avg(tr.slice(0, period));
  out[period - 1] = prev;
  for (let i = period; i < tr.length; i++) {
    prev = (prev * (period - 1) + tr[i]) / period;
    out[i] = prev;
  }
  return out;
}
function adx(highs2, lows2, closes2, period = 14) {
  const len = highs2.length;
  const out = Array(len).fill(null);
  if (len < period * 2) return out;
  const plusDM = [0];
  const minusDM = [0];
  for (let i = 1; i < len; i++) {
    const upMove = highs2[i] - highs2[i - 1];
    const downMove = lows2[i - 1] - lows2[i];
    plusDM.push(upMove > downMove && upMove > 0 ? upMove : 0);
    minusDM.push(downMove > upMove && downMove > 0 ? downMove : 0);
  }
  const tr = trueRange(highs2, lows2, closes2);
  let trSmooth = sum(tr.slice(1, period + 1));
  let plusSmooth = sum(plusDM.slice(1, period + 1));
  let minusSmooth = sum(minusDM.slice(1, period + 1));
  const dxValues = [];
  for (let i = period + 1; i < len; i++) {
    trSmooth = trSmooth - trSmooth / period + tr[i];
    plusSmooth = plusSmooth - plusSmooth / period + plusDM[i];
    minusSmooth = minusSmooth - minusSmooth / period + minusDM[i];
    const plusDI = trSmooth === 0 ? 0 : 100 * plusSmooth / trSmooth;
    const minusDI = trSmooth === 0 ? 0 : 100 * minusSmooth / trSmooth;
    const denom = plusDI + minusDI;
    const dx = denom === 0 ? 0 : 100 * Math.abs(plusDI - minusDI) / denom;
    dxValues.push(dx);
    if (dxValues.length >= period) {
      const slice = dxValues.slice(-period);
      out[i] = avg(slice);
    }
  }
  return out;
}
function macd(values, fastPeriod = 12, slowPeriod = 26, signalPeriod = 9) {
  const out = Array(values.length).fill(null);
  if (values.length < slowPeriod + signalPeriod) return out;
  const fast = ema(values, fastPeriod);
  const slow = ema(values, slowPeriod);
  const macdLine = Array(values.length).fill(null);
  for (let i = 0; i < values.length; i++) {
    const f = fast[i];
    const s = slow[i];
    if (f === null || s === null) continue;
    macdLine[i] = f - s;
  }
  const validMacd = [];
  const validIdx = [];
  for (let i = 0; i < macdLine.length; i++) {
    if (macdLine[i] !== null) {
      validMacd.push(macdLine[i]);
      validIdx.push(i);
    }
  }
  if (validMacd.length < signalPeriod) return out;
  const signalEma = ema(validMacd, signalPeriod);
  for (let j = 0; j < validIdx.length; j++) {
    const sig = signalEma[j];
    const m = validMacd[j];
    if (sig === null) continue;
    out[validIdx[j]] = { macd: m, signal: sig, histogram: m - sig };
  }
  return out;
}
function stochastic(highs2, lows2, closes2, period = 14, smoothK = 3, smoothD = 3) {
  const out = Array(closes2.length).fill(null);
  if (closes2.length < period) return out;
  const rawK = Array(closes2.length).fill(null);
  for (let i = period - 1; i < closes2.length; i++) {
    let hh = -Infinity;
    let ll = Infinity;
    for (let j = i - period + 1; j <= i; j++) {
      if (highs2[j] > hh) hh = highs2[j];
      if (lows2[j] < ll) ll = lows2[j];
    }
    const denom = hh - ll;
    rawK[i] = denom === 0 ? 50 : (closes2[i] - ll) / denom * 100;
  }
  const kSmoothed = Array(closes2.length).fill(null);
  for (let i = 0; i < rawK.length; i++) {
    if (i < smoothK - 1) continue;
    const window = [];
    for (let j = i - smoothK + 1; j <= i; j++) {
      const v = rawK[j];
      if (v === null) {
        window.length = 0;
        break;
      }
      window.push(v);
    }
    if (window.length === smoothK) kSmoothed[i] = avg(window);
  }
  for (let i = 0; i < kSmoothed.length; i++) {
    if (i < smoothD - 1) continue;
    const window = [];
    for (let j = i - smoothD + 1; j <= i; j++) {
      const v = kSmoothed[j];
      if (v === null) {
        window.length = 0;
        break;
      }
      window.push(v);
    }
    if (window.length === smoothD && kSmoothed[i] !== null) {
      out[i] = { k: kSmoothed[i], d: avg(window) };
    }
  }
  return out;
}
function vwapProxy(highs2, lows2, closes2, period = 20) {
  const out = Array(closes2.length).fill(null);
  if (closes2.length < period) return out;
  const typical = closes2.map((c, i) => (highs2[i] + lows2[i] + c) / 3);
  const weights = closes2.map((_, i) => Math.max(1e-4, highs2[i] - lows2[i]));
  for (let i = period - 1; i < closes2.length; i++) {
    let num = 0;
    let den = 0;
    for (let j = i - period + 1; j <= i; j++) {
      num += typical[j] * weights[j];
      den += weights[j];
    }
    out[i] = den === 0 ? typical[i] : num / den;
  }
  return out;
}
function obvProxy(closes2, ranges) {
  const out = Array(closes2.length).fill(null);
  if (closes2.length < 2) return out;
  let acc = 0;
  out[0] = 0;
  for (let i = 1; i < closes2.length; i++) {
    const vol = Math.max(1e-4, ranges[i] || 1e-4);
    if (closes2[i] > closes2[i - 1]) acc += vol;
    else if (closes2[i] < closes2[i - 1]) acc -= vol;
    out[i] = acc;
  }
  return out;
}

// src/__test_ta__.ts
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}
function isNum(v) {
  return typeof v === "number" && Number.isFinite(v);
}
function approx(actual, expected, tol, label) {
  assert(isNum(actual), `${label}: esperado n\xFAmero, recebido ${String(actual)}`);
  const diff = Math.abs(actual - expected);
  assert(diff <= tol, `${label}: esperado ${expected} \xB1 ${tol}, recebido ${actual} (diff ${diff})`);
}
function approxSeries(actual, expected, tol, label) {
  assert(actual.length === expected.length, `${label}: tamanhos diferentes ${actual.length} vs ${expected.length}`);
  for (let i = 0; i < expected.length; i++) {
    const e = expected[i];
    const a = actual[i];
    if (e === null) {
      assert(a === null || a === void 0, `${label}[${i}]: esperado null, recebido ${String(a)}`);
      continue;
    }
    approx(a, e, tol, `${label}[${i}]`);
  }
}
function refSma(values, period) {
  const out = Array(values.length).fill(null);
  for (let i = period - 1; i < values.length; i++) {
    let s = 0;
    for (let j = i - period + 1; j <= i; j++) s += values[j];
    out[i] = s / period;
  }
  return out;
}
function refEma(values, period) {
  const out = Array(values.length).fill(null);
  if (values.length < period) return out;
  let seed = 0;
  for (let i = 0; i < period; i++) seed += values[i];
  let prev = seed / period;
  out[period - 1] = prev;
  const k = 2 / (period + 1);
  for (let i = period; i < values.length; i++) {
    prev = values[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}
function refRsiWilder(values, period) {
  const out = Array(values.length).fill(null);
  if (values.length < period + 1) return out;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const d = values[i] - values[i - 1];
    if (d >= 0) gain += d;
    else loss -= d;
  }
  let avgGain = gain / period;
  let avgLoss = loss / period;
  const rsiCalc = (ag, al) => {
    if (al === 0 && ag === 0) return 50;
    if (al === 0) return 100;
    const rs = ag / al;
    return 100 - 100 / (1 + rs);
  };
  out[period] = rsiCalc(avgGain, avgLoss);
  for (let i = period + 1; i < values.length; i++) {
    const d = values[i] - values[i - 1];
    const g = d > 0 ? d : 0;
    const l = d < 0 ? -d : 0;
    avgGain = (avgGain * (period - 1) + g) / period;
    avgLoss = (avgLoss * (period - 1) + l) / period;
    out[i] = rsiCalc(avgGain, avgLoss);
  }
  return out;
}
function refStdDevPopulation(values) {
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance = values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}
function refBollinger(values, period, mult) {
  const out = Array(values.length).fill(null);
  for (let i = period - 1; i < values.length; i++) {
    const slice = values.slice(i - period + 1, i + 1);
    const middle = slice.reduce((a, b) => a + b, 0) / period;
    const sd = refStdDevPopulation(slice);
    const upper = middle + mult * sd;
    const lower = middle - mult * sd;
    const bandwidth = middle === 0 ? 0 : (upper - lower) / middle * 100;
    const denom = upper - lower;
    const percentB = denom === 0 ? 0.5 : (values[i] - lower) / denom;
    out[i] = { upper, middle, lower, bandwidth, percentB, stdDev: sd };
  }
  return out;
}
function refAtr(highs2, lows2, closes2, period) {
  const tr = [];
  for (let i = 0; i < highs2.length; i++) {
    if (i === 0) {
      tr.push(highs2[i] - lows2[i]);
      continue;
    }
    const hl = highs2[i] - lows2[i];
    const hc = Math.abs(highs2[i] - closes2[i - 1]);
    const lc = Math.abs(lows2[i] - closes2[i - 1]);
    tr.push(Math.max(hl, hc, lc));
  }
  const out = Array(tr.length).fill(null);
  if (tr.length < period) return out;
  let prev = tr.slice(0, period).reduce((a, b) => a + b, 0) / period;
  out[period - 1] = prev;
  for (let i = period; i < tr.length; i++) {
    prev = (prev * (period - 1) + tr[i]) / period;
    out[i] = prev;
  }
  return out;
}
function refStochastic(highs2, lows2, closes2, period, smoothK, smoothD) {
  const out = Array(closes2.length).fill(null);
  const rawK = Array(closes2.length).fill(null);
  for (let i = period - 1; i < closes2.length; i++) {
    let hh = -Infinity;
    let ll = Infinity;
    for (let j = i - period + 1; j <= i; j++) {
      hh = Math.max(hh, highs2[j]);
      ll = Math.min(ll, lows2[j]);
    }
    const denom = hh - ll;
    rawK[i] = denom === 0 ? 50 : (closes2[i] - ll) / denom * 100;
  }
  const kSmoothed = Array(closes2.length).fill(null);
  for (let i = 0; i < rawK.length; i++) {
    if (i < smoothK - 1) continue;
    const window = [];
    for (let j = i - smoothK + 1; j <= i; j++) {
      const v = rawK[j];
      if (v === null) {
        window.length = 0;
        break;
      }
      window.push(v);
    }
    if (window.length === smoothK) kSmoothed[i] = window.reduce((a, b) => a + b, 0) / smoothK;
  }
  for (let i = 0; i < kSmoothed.length; i++) {
    if (i < smoothD - 1) continue;
    const window = [];
    for (let j = i - smoothD + 1; j <= i; j++) {
      const v = kSmoothed[j];
      if (v === null) {
        window.length = 0;
        break;
      }
      window.push(v);
    }
    if (window.length === smoothD && kSmoothed[i] !== null) out[i] = { k: kSmoothed[i], d: window.reduce((a, b) => a + b, 0) / smoothD };
  }
  return out;
}
function refMacd(values, fast, slow, signal) {
  const out = Array(values.length).fill(null);
  const fastE = refEma(values, fast);
  const slowE = refEma(values, slow);
  const macdLine = Array(values.length).fill(null);
  for (let i = 0; i < values.length; i++) {
    const f = fastE[i];
    const s = slowE[i];
    if (f === null || s === null) continue;
    macdLine[i] = f - s;
  }
  const valid = [];
  const idx = [];
  for (let i = 0; i < macdLine.length; i++) {
    if (macdLine[i] !== null) {
      valid.push(macdLine[i]);
      idx.push(i);
    }
  }
  const sig = refEma(valid, signal);
  for (let j = 0; j < idx.length; j++) {
    const sv = sig[j];
    const mv = valid[j];
    if (sv === null) continue;
    out[idx[j]] = { macd: mv, signal: sv, histogram: mv - sv };
  }
  return out;
}
var closesWilder = [
  44.34,
  44.09,
  44.15,
  43.61,
  44.33,
  44.83,
  45.1,
  45.42,
  45.84,
  46.08,
  45.89,
  46.03,
  45.61,
  46.28,
  46.28,
  46,
  46.03,
  46.41,
  46.22,
  45.64,
  46.21,
  46.25,
  45.71,
  46.45,
  45.78,
  45.35,
  44.03,
  44.18,
  44.22,
  44.57,
  43.42,
  42.66,
  43.13
];
var closesSimple = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
var highs = [48.7, 48.72, 48.9, 48.87, 48.82, 49.05, 49.2, 49.35, 49.92, 50.19, 50.12, 49.66, 49.88, 50.19, 50.36, 50.57, 50.65, 50.43, 49.63, 50.33, 50.29, 50.17, 49.32, 48.5, 48.32, 46.8, 47.8, 48.39, 48.66, 48.79];
var lows = [47.79, 48.14, 48.39, 48.37, 48.24, 48.64, 48.94, 48.86, 49.5, 49.87, 49.2, 48.9, 49.43, 49.73, 49.26, 50.09, 50.3, 49.21, 48.98, 49.61, 49.2, 49.43, 48.08, 47.64, 41.55, 44.28, 47.31, 47.2, 47.9, 47.73];
var closes = [48.16, 48.61, 48.75, 48.63, 48.74, 49.03, 49.07, 49.32, 49.91, 50.13, 49.53, 49.5, 49.75, 50.03, 50.31, 50.52, 50.41, 49.34, 49.37, 50.23, 49.24, 49.93, 48.43, 48.18, 46.57, 45.41, 47.77, 47.72, 48.62, 47.85];
function testSMA() {
  const out = sma(closesSimple, 5);
  approxSeries(out, [null, null, null, null, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13], 1e-12, "SMA(5)");
  const ref = refSma(closesSimple, 5);
  approxSeries(out, ref, 1e-12, "SMA(5) vs ref");
}
function testEMA() {
  const out = ema(closesSimple, 5);
  approx(out[4], 3, 1e-12, "EMA(5) seed");
  approx(out[5], 4, 1e-12, "EMA(5) index 5");
  approx(out[6], 5, 1e-12, "EMA(5) index 6");
  approx(out[14], 13, 1e-12, "EMA(5) index 14");
  const ref = refEma(closesSimple, 5);
  approxSeries(out, ref, 1e-12, "EMA(5) vs ref");
  const ema10 = ema(closesWilder, 10);
  const ref10 = refEma(closesWilder, 10);
  approxSeries(ema10, ref10, 1e-9, "EMA(10) Wilder vs ref");
}
function testRSI() {
  const out = rsi(closesWilder, 14);
  const ref = refRsiWilder(closesWilder, 14);
  approxSeries(out, ref, 1e-9, "RSI(14) Wilder vs ref");
  approx(out[14], 70.46413502109705, 1e-6, "RSI(14) index 14 (Wilder)");
  approx(out[15], 66.24961855337536, 1e-6, "RSI(14) index 15 (Wilder)");
  approx(out[16], 66.48094227504292, 1e-6, "RSI(14) index 16 (Wilder)");
  const short = rsi([1, 2, 3], 14);
  assert(short.every((v) => v === null), "RSI curto deve retornar nulls");
}
function testBollinger() {
  const period = 5;
  const mult = 2;
  const out = bollingerBands(closesSimple, period, mult);
  const ref = refBollinger(closesSimple, period, mult);
  for (let i = 0; i < ref.length; i++) {
    const e = ref[i];
    const a = out[i];
    if (e === null) {
      assert(a === null, `BB[${i}] esperado null`);
      continue;
    }
    approx(a?.middle, e.middle, 1e-9, `BB middle[${i}]`);
    approx(a?.upper, e.upper, 1e-9, `BB upper[${i}]`);
    approx(a?.lower, e.lower, 1e-9, `BB lower[${i}]`);
    approx(a?.stdDev, e.stdDev, 1e-9, `BB stdDev[${i}]`);
    approx(a?.percentB, e.percentB, 1e-9, `BB %B[${i}]`);
    approx(a?.bandwidth, e.bandwidth, 1e-9, `BB bandwidth[${i}]`);
  }
  const last = out[14];
  approx(last.middle, 13, 1e-9, "BB last middle");
  approx(last.stdDev, Math.sqrt(2), 1e-9, "BB last stdDev (population)");
  approx(last.upper, 13 + 2 * Math.sqrt(2), 1e-9, "BB last upper");
  approx(last.lower, 13 - 2 * Math.sqrt(2), 1e-9, "BB last lower");
}
function testATR() {
  const out = atr(highs, lows, closes, 14);
  const ref = refAtr(highs, lows, closes, 14);
  approxSeries(out, ref, 1e-9, "ATR(14) vs ref");
  assert(out[12] === null, "ATR antes do per\xEDodo deve ser null");
  assert(isNum(out[13]), "ATR no per\xEDodo deve existir");
}
function testADX() {
  const out = adx(highs, lows, closes, 14);
  assert(out.length === closes.length, "ADX tamanho");
  for (let i = 0; i < 20; i++) {
    if (i < 14) assert(out[i] === null || isNum(out[i]), `ADX[${i}] tipo ok`);
  }
  const last = out[out.length - 1];
  assert(isNum(last), "ADX \xFAltimo deve ser n\xFAmero");
  assert(last >= 0 && last <= 100, `ADX range 0-100, got ${last}`);
  assert(last > 5 && last < 80, `ADX valor razo\xE1vel ${last}`);
}
function testMACD() {
  const macdCloses = [
    45.15,
    46.26,
    46.5,
    46.23,
    46.08,
    46.03,
    46.83,
    47.69,
    47.54,
    49.25,
    49.23,
    48.2,
    47.57,
    47.61,
    48.08,
    47.21,
    46.76,
    46.8,
    47.07,
    47.52,
    47.47,
    47.69,
    48.15,
    48.38,
    48.18,
    48.01,
    48.69,
    49.09,
    49.32,
    49.15,
    48.1,
    47.35,
    47.37,
    47.18,
    47.14,
    46.86,
    46.75,
    46.33,
    45.85,
    46.26,
    46.05,
    46.54,
    46.67,
    47.24,
    48.07,
    48.72,
    49.2,
    49.57,
    49.49,
    49.41
  ];
  const out = macd(macdCloses, 12, 26, 9);
  const ref = refMacd(macdCloses, 12, 26, 9);
  assert(out.length === ref.length, "MACD length");
  let compared = 0;
  for (let i = 0; i < ref.length; i++) {
    const e = ref[i];
    const a = out[i];
    if (e === null) {
      assert(a === null, `MACD[${i}] esperado null`);
      continue;
    }
    approx(a?.macd, e.macd, 1e-9, `MACD.macd[${i}]`);
    approx(a?.signal, e.signal, 1e-9, `MACD.signal[${i}]`);
    approx(a?.histogram, e.histogram, 1e-9, `MACD.histogram[${i}]`);
    compared++;
  }
  assert(compared > 0, "MACD deve produzir valores compar\xE1veis");
  const last = [...out].reverse().find(Boolean);
  assert(!!last && isNum(last?.macd) && isNum(last?.signal) && isNum(last?.histogram), "MACD \xFAltimo valor v\xE1lido");
}
function testStochastic() {
  const out = stochastic(highs, lows, closes, 14, 3, 3);
  const ref = refStochastic(highs, lows, closes, 14, 3, 3);
  assert(out.length === ref.length, "Stoch length");
  let compared = 0;
  for (let i = 0; i < ref.length; i++) {
    const e = ref[i];
    const a = out[i];
    if (e === null) {
      assert(a === null, `Stoch[${i}] esperado null`);
      continue;
    }
    approx(a?.k, e.k, 1e-9, `Stoch.K[${i}]`);
    approx(a?.d, e.d, 1e-9, `Stoch.D[${i}]`);
    compared++;
  }
  assert(compared > 0, "Stochastic deve produzir valores compar\xE1veis");
  for (const v of out) {
    if (!v) continue;
    assert(v.k >= -1e-3 && v.k <= 100.001, `Stoch K range ${v.k}`);
    assert(v.d >= -1e-3 && v.d <= 100.001, `Stoch D range ${v.d}`);
  }
}
function testVwapProxy() {
  const out = vwapProxy(highs, lows, closes, 5);
  assert(out.length === closes.length, "VWAP length");
  for (let i = 0; i < 4; i++) assert(out[i] === null, `VWAP[${i}] null`);
  assert(isNum(out[4]), "VWAP[4] deve existir");
  const last = out[out.length - 1];
  const minL = Math.min(...lows);
  const maxH = Math.max(...highs);
  assert(last >= minL && last <= maxH, `VWAP dentro do range ${last}`);
}
function testObvProxy() {
  const ranges = highs.map((h, i) => h - lows[i]);
  const out = obvProxy(closes, ranges);
  assert(out.length === closes.length, "OBV length");
  assert(out[0] === 0, "OBV[0] = 0");
  assert(isNum(out[out.length - 1]), "OBV last number");
}
function main() {
  const tests = [
    ["SMA", testSMA],
    ["EMA", testEMA],
    ["RSI (Wilder)", testRSI],
    ["Bollinger Bands", testBollinger],
    ["ATR (Wilder)", testATR],
    ["ADX (Wilder)", testADX],
    ["MACD (EMA 12/26/9)", testMACD],
    ["Stochastic (14,3,3)", testStochastic],
    ["VWAP Proxy", testVwapProxy],
    ["OBV Proxy", testObvProxy]
  ];
  let passed = 0;
  const failures = [];
  for (const [name, fn] of tests) {
    try {
      fn();
      passed++;
      console.log(`PASS ${name}`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      failures.push(`${name}: ${msg}`);
      console.log(`FAIL ${name}: ${msg}`);
    }
  }
  console.log(`
TA tests: ${passed}/${tests.length} passed`);
  if (failures.length > 0) {
    console.error("Failures:");
    for (const f of failures) console.error(`- ${f}`);
    process.exit(1);
  }
}
main();
