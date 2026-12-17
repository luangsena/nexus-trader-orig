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
    const diff2 = values[i] - values[i - 1];
    if (diff2 >= 0) gain += diff2;
    else loss -= diff2;
  }
  let avgGain = gain / period;
  let avgLoss = loss / period;
  out[period] = calcRsi(avgGain, avgLoss);
  for (let i = period + 1; i < values.length; i++) {
    const diff2 = values[i] - values[i - 1];
    const g = diff2 > 0 ? diff2 : 0;
    const l = diff2 < 0 ? -diff2 : 0;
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
function trueRange(highs, lows, closes) {
  const out = [];
  for (let i = 0; i < highs.length; i++) {
    if (i === 0) {
      out.push(highs[i] - lows[i]);
      continue;
    }
    const hl = highs[i] - lows[i];
    const hc = Math.abs(highs[i] - closes[i - 1]);
    const lc = Math.abs(lows[i] - closes[i - 1]);
    out.push(Math.max(hl, hc, lc));
  }
  return out;
}
function atr(highs, lows, closes, period = 14) {
  const tr = trueRange(highs, lows, closes);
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
function adx(highs, lows, closes, period = 14) {
  const len = highs.length;
  const out = Array(len).fill(null);
  if (len < period * 2) return out;
  const plusDM = [0];
  const minusDM = [0];
  for (let i = 1; i < len; i++) {
    const upMove = highs[i] - highs[i - 1];
    const downMove = lows[i - 1] - lows[i];
    plusDM.push(upMove > downMove && upMove > 0 ? upMove : 0);
    minusDM.push(downMove > upMove && downMove > 0 ? downMove : 0);
  }
  const tr = trueRange(highs, lows, closes);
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
function stochastic(highs, lows, closes, period = 14, smoothK = 3, smoothD = 3) {
  const out = Array(closes.length).fill(null);
  if (closes.length < period) return out;
  const rawK = Array(closes.length).fill(null);
  for (let i = period - 1; i < closes.length; i++) {
    let hh = -Infinity;
    let ll = Infinity;
    for (let j = i - period + 1; j <= i; j++) {
      if (highs[j] > hh) hh = highs[j];
      if (lows[j] < ll) ll = lows[j];
    }
    const denom = hh - ll;
    rawK[i] = denom === 0 ? 50 : (closes[i] - ll) / denom * 100;
  }
  const kSmoothed = Array(closes.length).fill(null);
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

// src/__test_ta_cross__.ts
function diff(a, b) {
  if (a == null && b == null) return 0;
  if (a == null || b == null) return Number.POSITIVE_INFINITY;
  return Math.abs(a - b);
}
async function main() {
  let ti;
  try {
    ti = await import("technicalindicators");
  } catch {
    console.log("SKIP test:ta:cross - biblioteca `technicalindicators` n\xE3o instalada (teste offline opcional).");
    console.log("Como executar:");
    console.log("  npm i -D technicalindicators");
    console.log("  npm run test:ta:cross");
    console.log("");
    console.log("Diverg\xEAncias esperadas/documentadas:");
    console.log("- Bollinger: stdDev populacional (nosso) vs amostral (algumas libs) => pequena diferen\xE7a num\xE9rica.");
    console.log("- RSI/ATR/ADX: inicializa\xE7\xE3o Wilder pode variar entre libs; diferen\xE7a pequena no in\xEDcio da s\xE9rie.");
    console.log("- MACD: alinhamento da s\xE9rie de sinal pode variar conforme implementa\xE7\xE3o.");
    console.log("- Stochastic: conven\xE7\xE3o de suaviza\xE7\xE3o (%K/%D) pode variar (SMA vs EMA).");
    process.exit(0);
  }
  const closes = [44.34, 44.09, 44.15, 43.61, 44.33, 44.83, 45.1, 45.42, 45.84, 46.08, 45.89, 46.03, 45.61, 46.28, 46.28, 46, 46.03, 46.41, 46.22, 45.64, 46.21, 46.25, 45.71, 46.45, 45.78, 45.35, 44.03, 44.18, 44.22, 44.57, 43.42, 42.66, 43.13];
  const highs = [48.7, 48.72, 48.9, 48.87, 48.82, 49.05, 49.2, 49.35, 49.92, 50.19, 50.12, 49.66, 49.88, 50.19, 50.36, 50.57, 50.65, 50.43, 49.63, 50.33, 50.29, 50.17, 49.32, 48.5, 48.32, 46.8, 47.8, 48.39, 48.66, 48.79];
  const lows = [47.79, 48.14, 48.39, 48.37, 48.24, 48.64, 48.94, 48.86, 49.5, 49.87, 49.2, 48.9, 49.43, 49.73, 49.26, 50.09, 50.3, 49.21, 48.98, 49.61, 49.2, 49.43, 48.08, 47.64, 41.55, 44.28, 47.31, 47.2, 47.9, 47.73];
  const closes2 = [48.16, 48.61, 48.75, 48.63, 48.74, 49.03, 49.07, 49.32, 49.91, 50.13, 49.53, 49.5, 49.75, 50.03, 50.31, 50.52, 50.41, 49.34, 49.37, 50.23, 49.24, 49.93, 48.43, 48.18, 46.57, 45.41, 47.77, 47.72, 48.62, 47.85];
  const report = [];
  if (ti.SMA) {
    const ours = sma(closes, 14);
    const ext = ti.SMA.calculate({ period: 14, values: closes });
    const ourLast = ours[ours.length - 1];
    const extLast = ext[ext.length - 1];
    report.push(`SMA(14) last ours=${ourLast} ext=${extLast} diff=${diff(ourLast, extLast)}`);
  }
  if (ti.EMA) {
    const ours = ema(closes, 14);
    const ext = ti.EMA.calculate({ period: 14, values: closes });
    const ourLast = ours[ours.length - 1];
    const extLast = ext[ext.length - 1];
    report.push(`EMA(14) last ours=${ourLast} ext=${extLast} diff=${diff(ourLast, extLast)}`);
  }
  if (ti.RSI) {
    const ours = rsi(closes, 14);
    const ext = ti.RSI.calculate({ period: 14, values: closes });
    const ourLast = ours[ours.length - 1];
    const extLast = ext[ext.length - 1];
    report.push(`RSI(14) last ours=${ourLast} ext=${extLast} diff=${diff(ourLast, extLast)}`);
  }
  if (ti.BollingerBands) {
    const ours = bollingerBands(closes, 20, 2);
    const ext = ti.BollingerBands.calculate({ period: 20, values: closes, stdDev: 2 });
    const ourLast = ours[ours.length - 1];
    const extLast = ext[ext.length - 1];
    report.push(`BB(20,2) last middle ours=${ourLast?.middle} ext=${extLast?.middle} diff=${diff(ourLast?.middle ?? null, extLast?.middle ?? null)}`);
    report.push(`BB(20,2) last upper ours=${ourLast?.upper} ext=${extLast?.upper} diff=${diff(ourLast?.upper ?? null, extLast?.upper ?? null)}`);
    report.push(`BB(20,2) last lower ours=${ourLast?.lower} ext=${extLast?.lower} diff=${diff(ourLast?.lower ?? null, extLast?.lower ?? null)}`);
    report.push("Nota: diverg\xEAncia de BB pode ocorrer por stdDev populacional (nosso) vs amostral (lib).");
  }
  if (ti.ATR) {
    const ours = atr(highs, lows, closes2, 14);
    const ext = ti.ATR.calculate({ period: 14, high: highs, low: lows, close: closes2 });
    report.push(`ATR(14) last ours=${ours[ours.length - 1]} ext=${ext[ext.length - 1]} diff=${diff(ours[ours.length - 1], ext[ext.length - 1])}`);
  }
  if (ti.ADX) {
    const ours = adx(highs, lows, closes2, 14);
    const ext = ti.ADX.calculate({ period: 14, high: highs, low: lows, close: closes2 });
    const ourLast = ours[ours.length - 1];
    const extLast = ext[ext.length - 1]?.adx ?? null;
    report.push(`ADX(14) last ours=${ourLast} ext=${extLast} diff=${diff(ourLast, extLast)}`);
  }
  if (ti.MACD) {
    const ours = macd(closes, 12, 26, 9);
    const ext = ti.MACD.calculate({ values: closes, fastPeriod: 12, slowPeriod: 26, signalPeriod: 9, SimpleMAOscillator: false, SimpleMASignal: false });
    const ourLast = [...ours].reverse().find(Boolean);
    const extLast = ext[ext.length - 1];
    report.push(`MACD last ours=${JSON.stringify(ourLast)} ext=${JSON.stringify(extLast)}`);
  }
  if (ti.Stochastic) {
    const ours = stochastic(highs, lows, closes2, 14, 3, 3);
    const ext = ti.Stochastic.calculate({ high: highs, low: lows, close: closes2, period: 14, signalPeriod: 3 });
    const ourLast = [...ours].reverse().find(Boolean);
    const extLast = ext[ext.length - 1];
    report.push(`Stoch last ours=${JSON.stringify(ourLast)} ext=${JSON.stringify(extLast)}`);
  }
  console.log("CROSS-VALIDATION REPORT (technicalindicators)");
  for (const line of report) console.log("- " + line);
  console.log("\nDiverg\xEAncias esperadas: stdDev BB (pop vs sample), inicializa\xE7\xE3o Wilder (RSI/ATR/ADX), alinhamento MACD/Stoch.");
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
