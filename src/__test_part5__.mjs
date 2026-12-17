// src/lib/engine/utils.ts
function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}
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
function formatNum(value, digits = 2) {
  if (value === null || value === void 0 || !Number.isFinite(value)) return "N/D";
  return value.toLocaleString("pt-BR", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

// src/lib/engine/ta.ts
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
function lastValue(values) {
  for (let i = values.length - 1; i >= 0; i--) {
    const v = values[i];
    if (v !== null && Number.isFinite(v)) return v;
  }
  return null;
}
function prevValue(values, lookback = 1) {
  let seen = 0;
  for (let i = values.length - 1; i >= 0; i--) {
    const v = values[i];
    if (v !== null && Number.isFinite(v)) {
      if (seen === lookback) return v;
      seen++;
    }
  }
  return null;
}
function linearRegressionSlope(values, period) {
  if (values.length < period || period < 2) return null;
  const slice = values.slice(-period);
  const n = slice.length;
  const meanX = (n - 1) / 2;
  const meanY = avg(slice);
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (i - meanX) * (slice[i] - meanY);
    den += (i - meanX) ** 2;
  }
  if (den === 0) return 0;
  return num / den;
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
function roc(values, period = 5) {
  const out = Array(values.length).fill(null);
  for (let i = period; i < values.length; i++) {
    const base = values[i - period];
    if (base === 0) {
      out[i] = 0;
      continue;
    }
    out[i] = (values[i] - base) / Math.abs(base) * 100;
  }
  return out;
}
function cci(highs, lows, closes, period = 20) {
  const out = Array(closes.length).fill(null);
  if (closes.length < period) return out;
  const tp = closes.map((c, i) => (highs[i] + lows[i] + c) / 3);
  for (let i = period - 1; i < closes.length; i++) {
    const slice = tp.slice(i - period + 1, i + 1);
    const mean2 = avg(slice);
    const meanDev = avg(slice.map((v) => Math.abs(v - mean2)));
    out[i] = meanDev === 0 ? 0 : (tp[i] - mean2) / (0.015 * meanDev);
  }
  return out;
}
function williamsR(highs, lows, closes, period = 14) {
  const out = Array(closes.length).fill(null);
  if (closes.length < period) return out;
  for (let i = period - 1; i < closes.length; i++) {
    let hh = -Infinity;
    let ll = Infinity;
    for (let j = i - period + 1; j <= i; j++) {
      if (highs[j] > hh) hh = highs[j];
      if (lows[j] < ll) ll = lows[j];
    }
    const denom = hh - ll;
    out[i] = denom === 0 ? -50 : (hh - closes[i]) / denom * -100;
  }
  return out;
}
function vwapProxy(highs, lows, closes, period = 20) {
  const out = Array(closes.length).fill(null);
  if (closes.length < period) return out;
  const typical = closes.map((c, i) => (highs[i] + lows[i] + c) / 3);
  const weights = closes.map((_, i) => Math.max(1e-4, highs[i] - lows[i]));
  for (let i = period - 1; i < closes.length; i++) {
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

// src/lib/engine/advancedMomentum.ts
function analyzeAdvancedMomentum(candles) {
  const highs = candles.map((c) => c.high);
  const lows = candles.map((c) => c.low);
  const closes = candles.map((c) => c.close);
  const cciSeries = cci(highs, lows, closes, 20);
  const wrSeries = williamsR(highs, lows, closes, 14);
  const vwapSeries = vwapProxy(highs, lows, closes, 20);
  const roc5 = roc(closes, 5);
  const cciLast = lastValue(cciSeries);
  const cciPrev = prevValue(cciSeries, 1);
  const wrLast = lastValue(wrSeries);
  const wrPrev = prevValue(wrSeries, 1);
  const vwapLast = lastValue(vwapSeries);
  const vwapPrev = prevValue(vwapSeries, 1);
  const rocLast = lastValue(roc5);
  const rocPrev = prevValue(roc5, 1);
  const price = closes[closes.length - 1];
  const evidences = [];
  const missing = [];
  const reasons = [];
  let bull = 0;
  let bear = 0;
  let momFamilyBull = 0;
  let momFamilyBear = 0;
  const MOM_FAMILY_CAP = 2.5;
  if (cciLast == null) missing.push("CCI(20) indispon\xEDvel.");
  else {
    evidences.push({ label: "CCI (20)", value: formatNum(cciLast, 2) });
    if (cciLast > 100) {
      momFamilyBull += 0.8;
      reasons.push("CCI acima de +100 (for\xE7a compradora).");
    }
    if (cciLast < -100) {
      momFamilyBear += 0.8;
      reasons.push("CCI abaixo de -100 (for\xE7a vendedora).");
    }
    if (cciPrev != null) {
      if (cciPrev <= -100 && cciLast > cciPrev) {
        momFamilyBull += 1;
        reasons.push("CCI saindo de zona vendida extrema.");
      }
      if (cciPrev >= 100 && cciLast < cciPrev) {
        momFamilyBear += 1;
        reasons.push("CCI saindo de zona comprada extrema.");
      }
      if (cciPrev <= 0 && cciLast > 0) {
        momFamilyBull += 0.6;
        reasons.push("CCI cruzou acima de zero.");
      }
      if (cciPrev >= 0 && cciLast < 0) {
        momFamilyBear += 0.6;
        reasons.push("CCI cruzou abaixo de zero.");
      }
    }
  }
  if (wrLast == null) missing.push("Williams %R indispon\xEDvel.");
  else {
    evidences.push({ label: "Williams %R (14)", value: formatNum(wrLast, 2) });
    if (wrLast < -80) {
      momFamilyBull += 0.5;
      reasons.push("Williams %R em sobrevenda (potencial rea\xE7\xE3o).");
    }
    if (wrLast > -20) {
      momFamilyBear += 0.5;
      reasons.push("Williams %R em sobrecompra (potencial rea\xE7\xE3o).");
    }
    if (wrPrev != null) {
      if (wrPrev <= -80 && wrLast > wrPrev) {
        momFamilyBull += 0.8;
        reasons.push("Williams %R saindo de sobrevenda.");
      }
      if (wrPrev >= -20 && wrLast < wrPrev) {
        momFamilyBear += 0.8;
        reasons.push("Williams %R saindo de sobrecompra.");
      }
    }
  }
  if (rocLast == null) missing.push("ROC(5) indispon\xEDvel.");
  else {
    evidences.push({ label: "ROC (5)", value: `${formatNum(rocLast, 3)}%` });
    if (rocLast > 0.05) {
      momFamilyBull += 0.4;
      reasons.push("ROC positivo (momentum de alta).");
    }
    if (rocLast < -0.05) {
      momFamilyBear += 0.4;
      reasons.push("ROC negativo (momentum de baixa).");
    }
    if (rocPrev != null) {
      if (rocLast > rocPrev) momFamilyBull += 0.15;
      if (rocLast < rocPrev) momFamilyBear += 0.15;
    }
  }
  const famBullApplied = clamp(momFamilyBull, 0, MOM_FAMILY_CAP);
  const famBearApplied = clamp(momFamilyBear, 0, MOM_FAMILY_CAP);
  bull += famBullApplied;
  bear += famBearApplied;
  evidences.push({
    label: "Fam\xEDlia momentum (CCI/W%R/ROC)",
    value: `\u2191${formatNum(famBullApplied, 2)} / \u2193${formatNum(famBearApplied, 2)} (cap ${MOM_FAMILY_CAP})`,
    detail: `Bruto \u2191${formatNum(momFamilyBull, 2)} \u2193${formatNum(momFamilyBear, 2)} \u2014 teto aplicado para evitar redund\xE2ncia.`
  });
  let vwapBull = 0;
  let vwapBear = 0;
  const VWAP_PROXY_CAP = 0.35;
  if (vwapLast == null || price == null) {
    missing.push("VWAP proxy indispon\xEDvel.");
  } else {
    evidences.push({ label: "VWAP proxy (20, sem volume real)", value: formatNum(vwapLast, 5) });
    evidences.push({ label: "Pre\xE7o vs VWAP proxy", value: price >= vwapLast ? "Acima (proxy)" : "Abaixo (proxy)" });
    if (price > vwapLast) {
      vwapBull += 0.25;
      reasons.push("Pre\xE7o acima do VWAP proxy (sinal fraco, sem volume real).");
    } else {
      vwapBear += 0.25;
      reasons.push("Pre\xE7o abaixo do VWAP proxy (sinal fraco, sem volume real).");
    }
    if (vwapPrev != null) {
      if (vwapLast > vwapPrev) vwapBull += 0.1;
      else if (vwapLast < vwapPrev) vwapBear += 0.1;
    }
    vwapBull = clamp(vwapBull, 0, VWAP_PROXY_CAP);
    vwapBear = clamp(vwapBear, 0, VWAP_PROXY_CAP);
    bull += vwapBull;
    bear += vwapBear;
    evidences.push({
      label: "Peso VWAP proxy (limitado)",
      value: `\u2191${formatNum(vwapBull, 2)} / \u2193${formatNum(vwapBear, 2)} (cap ${VWAP_PROXY_CAP})`,
      detail: "VWAP sem volume real da corretora; n\xE3o recebe peso alto."
    });
  }
  const diff = Math.abs(bull - bear);
  let direction = "WAIT";
  if (diff < 0.7) {
    direction = "WAIT";
    reasons.push("Momentum avan\xE7ado sem vantagem clara.");
  } else if (bull > bear) direction = "CALL";
  else direction = "PUT";
  const dataQuality = clamp(Math.round(candles.length >= 60 ? 95 : candles.length >= 30 ? 75 : 45) - missing.length * 8, 0, 100);
  const technicalConfidence = clamp(Math.round(45 + diff * 11 + (dataQuality - 50) * 0.1), 0, 94);
  return {
    result: {
      id: "advancedMomentum",
      name: "IA 13 \u2014 Momentum Avan\xE7ado",
      role: "CCI, Williams %R, ROC (fam\xEDlia momentum) + VWAP proxy (peso limitado, sem volume real)",
      status: missing.length >= 3 ? "blocked" : "ok",
      direction,
      technicalConfidence,
      dataQuality,
      evidences,
      missing,
      justification: reasons.join(" "),
      meta: {
        cci: cciLast,
        williamsR: wrLast,
        vwap: vwapLast,
        vwapProxy: vwapLast,
        vwapIsProxy: true,
        roc5: rocLast,
        bull,
        bear,
        familyMomentum: {
          rawBull: momFamilyBull,
          rawBear: momFamilyBear,
          appliedBull: famBullApplied,
          appliedBear: famBearApplied,
          cap: MOM_FAMILY_CAP
        },
        vwapContribution: { bull: vwapBull, bear: vwapBear, cap: VWAP_PROXY_CAP, proxy: true }
      }
    }
  };
}

// src/lib/engine/scalper.ts
function analyzeScalper(candles, context = {}) {
  const evidences = [];
  const missing = [];
  const reasons = [];
  const mode = context.mode ?? "conservador";
  const minDiff = mode === "agressivo" ? 0.6 : 0.8;
  const minAlignedDiff = mode === "agressivo" ? 0.8 : 1;
  if (candles.length < 12) {
    return {
      result: {
        id: "scalper",
        name: "IA 11 \u2014 Scalper R\xE1pido",
        role: "Leitura r\xE1pida de micro-tend\xEAncia (EMA 9/21, RSI 7, momentum e candle atual) \u2014 apenas confirma setup alinhado",
        status: "blocked",
        direction: "WAIT",
        technicalConfidence: 0,
        dataQuality: 20,
        evidences,
        missing: ["Poucos candles para an\xE1lise r\xE1pida."],
        justification: "Dados insuficientes para o m\xF3dulo scalper.",
        meta: { mode, isolated: true }
      }
    };
  }
  const closes = candles.map((c) => c.close);
  const highs = candles.map((c) => c.high);
  const lows = candles.map((c) => c.low);
  const last = candles[candles.length - 1];
  const prev = candles[candles.length - 2];
  const prev2 = candles[candles.length - 3];
  const recent3 = candles.slice(-3);
  const recent5 = candles.slice(-5);
  const ema9 = ema(closes, 9);
  const ema21 = ema(closes, 21);
  const rsi7 = rsi(closes, 7);
  const bb = bollingerBands(closes, 20, 2);
  const e9 = lastValue(ema9);
  const e9Prev = prevValue(ema9, 1);
  const e21 = lastValue(ema21);
  const e21Prev = prevValue(ema21, 1);
  const r7 = lastValue(rsi7);
  const r7Prev = prevValue(rsi7, 1);
  const bbLast = bb[bb.length - 1] ?? null;
  const microSlope = linearRegressionSlope(closes, Math.min(8, closes.length));
  const roc3 = roc(closes, 3);
  const roc3Last = lastValue(roc3);
  const adx14 = lastValue(adx(highs, lows, closes, 14));
  const effWindow = closes.slice(-10);
  let pathSum = 0;
  for (let i = 1; i < effWindow.length; i++) pathSum += Math.abs(effWindow[i] - effWindow[i - 1]);
  const netMove = effWindow.length > 1 ? Math.abs(effWindow[effWindow.length - 1] - effWindow[0]) : 0;
  const localEfficiency = pathSum > 0 ? netMove / pathSum : 0;
  const efficiency = typeof context.efficiency === "number" ? context.efficiency : localEfficiency;
  const last6 = candles.slice(-6);
  let localAlternations = 0;
  for (let i = 1; i < last6.length; i++) {
    const a = last6[i - 1].color;
    const b = last6[i].color;
    if (a === "green" && b === "red" || a === "red" && b === "green") localAlternations++;
  }
  const alternations = typeof context.alternations === "number" ? context.alternations : localAlternations;
  const adxVal = typeof context.adx14 === "number" ? context.adx14 : adx14;
  const chopByEfficiency = efficiency < 0.2;
  const chopByAlternation = alternations >= 4;
  const chopByAdx = adxVal !== null ? adxVal < 18 : false;
  const isChoppy = context.regimeChopStrong === true || chopByEfficiency || chopByAlternation && chopByAdx || alternations >= 4 && chopByEfficiency;
  evidences.push({ label: "Modo scalper", value: mode.toUpperCase() });
  evidences.push({ label: "Efici\xEAncia direcional (10)", value: `${formatNum(efficiency * 100, 1)}%` });
  evidences.push({ label: "Altern\xE2ncia recente (6 candles)", value: String(alternations) });
  if (adxVal !== null) evidences.push({ label: "ADX 14 (contexto)", value: formatNum(adxVal, 2) });
  if (isChoppy) {
    reasons.push(`Scalper bloqueado em chop: efici\xEAncia ${formatNum(efficiency * 100, 1)}%, altern\xE2ncia ${alternations}${adxVal !== null ? `, ADX ${formatNum(adxVal, 1)}` : ""}.`);
  }
  let bull = 0;
  let bear = 0;
  if (e9 !== null && e21 !== null) {
    evidences.push({ label: "EMA 9", value: formatNum(e9, 4) });
    evidences.push({ label: "EMA 21", value: formatNum(e21, 4) });
    if (e9 > e21) {
      bull += 1;
      reasons.push("EMA 9 acima da EMA 21 (micro-tend\xEAncia de alta).");
    } else if (e9 < e21) {
      bear += 1;
      reasons.push("EMA 9 abaixo da EMA 21 (micro-tend\xEAncia de baixa).");
    }
    if (e9Prev !== null && e21Prev !== null) {
      if (e9Prev <= e21Prev && e9 > e21) {
        bull += 1.8;
        reasons.push("Cruzamento r\xE1pido bullish EMA 9 x EMA 21 (gatilho de CALL).");
      }
      if (e9Prev >= e21Prev && e9 < e21) {
        bear += 1.8;
        reasons.push("Cruzamento r\xE1pido bearish EMA 9 x EMA 21 (gatilho de PUT).");
      }
    }
    if (last.close > e9 && e9 > e21) {
      bull += 0.5;
      reasons.push("Pre\xE7o acima da EMA 9 em alinhamento comprador.");
    }
    if (last.close < e9 && e9 < e21) {
      bear += 0.5;
      reasons.push("Pre\xE7o abaixo da EMA 9 em alinhamento vendedor.");
    }
  } else {
    missing.push("EMA 9/21 indispon\xEDvel para leitura r\xE1pida.");
  }
  if (r7 !== null) {
    evidences.push({ label: "RSI 7", value: formatNum(r7, 2) });
    if (r7Prev !== null) {
      if (r7Prev < 35 && r7 > r7Prev) {
        bull += 1.4;
        reasons.push("RSI 7 saindo de zona baixa (recupera\xE7\xE3o r\xE1pida para CALL).");
      }
      if (r7Prev > 65 && r7 < r7Prev) {
        bear += 1.4;
        reasons.push("RSI 7 saindo de zona alta (queda r\xE1pida para PUT).");
      }
      if (r7 > r7Prev && r7 >= 45 && r7 <= 70) {
        bull += 0.4;
        reasons.push("RSI 7 subindo em zona favor\xE1vel.");
      }
      if (r7 < r7Prev && r7 <= 55 && r7 >= 30) {
        bear += 0.4;
        reasons.push("RSI 7 caindo em zona favor\xE1vel.");
      }
    }
    if (r7 > 75) {
      reasons.push("RSI 7 em sobrecompra extrema (cautela para CALL).");
      if (directionHint(r7, r7Prev) !== "up") bear += 0.3;
    }
    if (r7 < 25) {
      reasons.push("RSI 7 em sobrevenda extrema (cautela para PUT).");
      if (directionHint(r7, r7Prev) !== "down") bull += 0.3;
    }
  } else {
    missing.push("RSI 7 indispon\xEDvel.");
  }
  if (microSlope !== null) {
    evidences.push({ label: "Inclina\xE7\xE3o micro (8 candles)", value: formatNum(microSlope, 6) });
    if (microSlope > 4e-4) {
      bull += 0.7;
      reasons.push("Micro-tend\xEAncia inclinada para cima.");
    } else if (microSlope < -4e-4) {
      bear += 0.7;
      reasons.push("Micro-tend\xEAncia inclinada para baixo.");
    }
  }
  if (roc3Last !== null) {
    evidences.push({ label: "ROC 3", value: `${formatNum(roc3Last, 3)}%` });
    if (roc3Last > 0.05) {
      bull += 0.5;
      reasons.push("ROC(3) positivo (press\xE3o compradora recente).");
    }
    if (roc3Last < -0.05) {
      bear += 0.5;
      reasons.push("ROC(3) negativo (press\xE3o vendedora recente).");
    }
  }
  const lastBodyPct = last.range > 0 ? last.body / last.range : 0;
  evidences.push({ label: "\xDAltimo candle", value: `${last.color.toUpperCase()} corpo ${formatNum(lastBodyPct * 100, 1)}%` });
  if (last.color === "green" && lastBodyPct >= 0.55) {
    bull += 0.8;
    reasons.push("\xDAltimo candle verde de for\xE7a (corpo dominante).");
  }
  if (last.color === "red" && lastBodyPct >= 0.55) {
    bear += 0.8;
    reasons.push("\xDAltimo candle vermelho de for\xE7a (corpo dominante).");
  }
  if (last.color === "green" && last.lowerWick > last.body * 0.8) {
    bull += 0.5;
    reasons.push("Rejei\xE7\xE3o inferior no \xFAltimo candle (pavio comprador).");
  }
  if (last.color === "red" && last.upperWick > last.body * 0.8) {
    bear += 0.5;
    reasons.push("Rejei\xE7\xE3o superior no \xFAltimo candle (pavio vendedor).");
  }
  const green3 = recent3.filter((c) => c.color === "green").length;
  const red3 = recent3.filter((c) => c.color === "red").length;
  evidences.push({ label: "\xDAltimos 3 candles", value: `${green3} verdes / ${red3} vermelhos` });
  if (green3 >= 2 && last.color === "green") {
    bull += 0.6;
    reasons.push("Sequ\xEAncia recente favor\xE1vel a CALL (maioria verde).");
  }
  if (red3 >= 2 && last.color === "red") {
    bear += 0.6;
    reasons.push("Sequ\xEAncia recente favor\xE1vel a PUT (maioria vermelha).");
  }
  const green5 = recent5.filter((c) => c.color === "green").length;
  const red5 = recent5.filter((c) => c.color === "red").length;
  if (green5 >= 4) {
    bull += 0.4;
    reasons.push("Press\xE3o compradora dominante nos \xFAltimos 5 candles.");
  }
  if (red5 >= 4) {
    bear += 0.4;
    reasons.push("Press\xE3o vendedora dominante nos \xFAltimos 5 candles.");
  }
  if (bbLast) {
    const pb = bbLast.percentB;
    evidences.push({ label: "BB %B (r\xE1pido)", value: formatNum(pb, 3) });
    if (pb <= 0.15 && last.close > prev.close) {
      bull += 0.8;
      reasons.push("Pre\xE7o reagindo na regi\xE3o inferior da Bollinger (%B baixo) \u2014 oportunidade de CALL.");
    }
    if (pb >= 0.85 && last.close < prev.close) {
      bear += 0.8;
      reasons.push("Pre\xE7o reagindo na regi\xE3o superior da Bollinger (%B alto) \u2014 oportunidade de PUT.");
    }
  }
  if (prev2) {
    if (prev.color === "red" && last.color === "green" && last.close >= prev.open && last.open <= prev.close) {
      bull += 1;
      reasons.push("Engolfo de alta no candle atual/anterior (gatilho r\xE1pido).");
    }
    if (prev.color === "green" && last.color === "red" && last.close <= prev.open && last.open >= prev.close) {
      bear += 1;
      reasons.push("Engolfo de baixa no candle atual/anterior (gatilho r\xE1pido).");
    }
  }
  if (mode === "conservador") {
    const noisePenalty = (alternations >= 3 ? 0.15 : 0) + (efficiency < 0.35 ? 0.1 : 0);
    if (noisePenalty > 0) {
      bull = Math.max(0, bull - noisePenalty);
      bear = Math.max(0, bear - noisePenalty);
      reasons.push(`Modo conservador: penalidade de ru\xEDdo aplicada (${formatNum(noisePenalty, 2)}).`);
    }
  }
  const diff = Math.abs(bull - bear);
  let rawDirection = "WAIT";
  if (diff < minDiff) {
    rawDirection = "WAIT";
    reasons.push("Micro-sinal insuficiente para entrada r\xE1pida.");
  } else if (bull > bear) {
    rawDirection = "CALL";
  } else {
    rawDirection = "PUT";
  }
  const trendDir = context.trendDirection ?? "WAIT";
  const structureDir = context.structureDirection ?? "WAIT";
  const hasContext = context.trendDirection !== void 0 || context.structureDirection !== void 0 || context.regimeAvoid !== void 0 || context.regimeChopStrong !== void 0;
  const alignedByTrend = rawDirection !== "WAIT" && trendDir === rawDirection;
  const alignedByStructure = rawDirection !== "WAIT" && structureDir === rawDirection;
  const conflictingByTrend = rawDirection !== "WAIT" && trendDir !== "WAIT" && trendDir !== rawDirection;
  const conflictingByStructure = rawDirection !== "WAIT" && structureDir !== "WAIT" && structureDir !== rawDirection;
  const hasAlignment = alignedByTrend || alignedByStructure;
  const hasConflict = conflictingByTrend || conflictingByStructure;
  const regimeBad = context.regimeAvoid === true || context.regimeChopStrong === true;
  let direction = rawDirection;
  let blockedByIsolation = false;
  if (rawDirection !== "WAIT") {
    if (!hasContext) {
      direction = "WAIT";
      blockedByIsolation = true;
      reasons.push("Scalper isolado sem contexto de tend\xEAncia/estrutura/regime: WAIT (n\xE3o decide sozinho).");
    } else if (regimeBad) {
      direction = "WAIT";
      blockedByIsolation = true;
      reasons.push("Regime desfavor\xE1vel/chop: scalper n\xE3o confirma entrada.");
    } else if (isChoppy) {
      direction = "WAIT";
      blockedByIsolation = true;
      reasons.push("Contexto de chop detectado: scalper retorna NEUTRAL.");
    } else if (!hasAlignment) {
      direction = "WAIT";
      blockedByIsolation = true;
      reasons.push("Sem alinhamento com tend\xEAncia/estrutura: scalper n\xE3o confirma setup isolado.");
    } else if (hasConflict && mode === "conservador") {
      direction = "WAIT";
      blockedByIsolation = true;
      reasons.push("Conflito com tend\xEAncia/estrutura em modo conservador: scalper aguarda.");
    } else if (diff < minAlignedDiff && mode === "conservador") {
      direction = "WAIT";
      blockedByIsolation = true;
      reasons.push(`Sinal r\xE1pido insuficiente para confirma\xE7\xE3o no modo conservador (diff ${formatNum(diff, 2)} < ${minAlignedDiff}).`);
    }
  }
  if (isChoppy && rawDirection !== "WAIT") {
    direction = "WAIT";
    blockedByIsolation = true;
  }
  const dataQuality = clamp(Math.round(candles.length >= 40 ? 95 : candles.length >= 20 ? 75 : 50), 0, 100);
  const technicalConfidence = direction === "WAIT" ? clamp(Math.round(35 + Math.min(diff, 1.2) * 8), 0, 55) : clamp(Math.round(48 + diff * 10 + (dataQuality - 50) * 0.1), 0, 94);
  return {
    result: {
      id: "scalper",
      name: "IA 11 \u2014 Scalper R\xE1pido",
      role: "Detec\xE7\xE3o r\xE1pida de micro-sinal (EMA 9/21, RSI 7, ROC, sequ\xEAncia) \u2014 confirma apenas setup alinhado",
      status: "ok",
      direction,
      technicalConfidence,
      dataQuality,
      evidences,
      missing,
      justification: reasons.join(" "),
      meta: {
        bull,
        bear,
        ema9: e9,
        ema21: e21,
        rsi7: r7,
        microSlope,
        roc3: roc3Last,
        mode,
        rawDirection,
        alignedByTrend,
        alignedByStructure,
        hasAlignment,
        hasContext,
        regimeBad,
        isChoppy,
        efficiency,
        alternations,
        adx14: adxVal,
        blockedByIsolation
      }
    }
  };
}
function directionHint(curr, prev) {
  if (prev === null) return "flat";
  if (curr > prev + 0.2) return "up";
  if (curr < prev - 0.2) return "down";
  return "flat";
}

// src/lib/engine/masterDecision.ts
function analyzeMasterDecision(candles, context = {}) {
  const evidences = [];
  const missing = [];
  const reasons = [];
  if (candles.length < 15) {
    return {
      expirationMinutes: null,
      expirationAlt: null,
      signalSpeed: "LENTO",
      opportunityScore: 0,
      result: {
        id: "master",
        name: "IA 12 \u2014 Master Decision (Resumo de Contexto)",
        role: "IA mestre de resumo/contexto (n\xE3o decide sozinha; o Consenso \xE9 a decis\xE3o final)",
        status: "blocked",
        direction: "WAIT",
        technicalConfidence: 0,
        dataQuality: 20,
        evidences,
        missing: ["Poucos candles para resumo mestre."],
        justification: "Dados insuficientes para o motor mestre.",
        meta: { roleType: "context_summary", opportunityLabel: "Qualidade do setup (n\xE3o \xE9 probabilidade de acerto)" }
      }
    };
  }
  const closes = candles.map((c) => c.close);
  const highs = candles.map((c) => c.high);
  const lows = candles.map((c) => c.low);
  const last = candles[candles.length - 1];
  const prev = candles[candles.length - 2];
  const ema9 = ema(closes, 9);
  const ema20 = ema(closes, 20);
  const ema50 = ema(closes, 50);
  const e9 = lastValue(ema9);
  const e20 = lastValue(ema20);
  const e50 = lastValue(ema50);
  const rsi14 = rsi(closes, 14);
  const r7series = rsi(closes, 7);
  const r14 = lastValue(rsi14);
  const r14p = prevValue(rsi14, 1);
  const r7 = lastValue(r7series);
  const r7p = prevValue(r7series, 1);
  const macdSeries = macd(closes, 12, 26, 9);
  const m = macdSeries[macdSeries.length - 1] ?? null;
  const mp = macdSeries[macdSeries.length - 2] ?? null;
  const stoch = stochastic(highs, lows, closes, 14, 3, 3);
  const st = stoch[stoch.length - 1] ?? null;
  const stp = stoch[stoch.length - 2] ?? null;
  const bb = bollingerBands(closes, 20, 2);
  const bbLast = bb[bb.length - 1] ?? null;
  const atr14 = lastValue(atr(highs, lows, closes, 14));
  const adx14 = lastValue(adx(highs, lows, closes, 14));
  const slope8 = linearRegressionSlope(closes, Math.min(8, closes.length));
  const slope20 = linearRegressionSlope(closes, Math.min(20, closes.length));
  let bull = 0;
  let bear = 0;
  const tags = [];
  if (e9 !== null && e20 !== null && e50 !== null) {
    if (e9 > e20 && e20 > e50) {
      bull += 1.5;
      tags.push("tend\xEAncia alta alinhada (EMA9>20>50)");
    } else if (e9 < e20 && e20 < e50) {
      bear += 1.5;
      tags.push("tend\xEAncia baixa alinhada (EMA9<20<50)");
    } else if (e9 > e20) {
      bull += 0.5;
      tags.push("micro-alta EMA9>20");
    } else if (e9 < e20) {
      bear += 0.5;
      tags.push("micro-baixa EMA9<20");
    }
    evidences.push({ label: "Alinhamento EMAs", value: e9 > e20 && e20 > e50 ? "Alta" : e9 < e20 && e20 < e50 ? "Baixa" : "Misto" });
  } else {
    missing.push("EMAs insuficientes para alinhamento completo.");
  }
  if (e20 !== null) {
    if (last.close > e20) bull += 0.4;
    else bear += 0.4;
  }
  if (slope8 !== null) {
    if (slope8 > 3e-4) {
      bull += 0.6;
      reasons.push("Inclina\xE7\xE3o curta para cima.");
    } else if (slope8 < -3e-4) {
      bear += 0.6;
      reasons.push("Inclina\xE7\xE3o curta para baixo.");
    }
  }
  if (slope20 !== null) {
    if (slope20 > 4e-4) {
      bull += 0.4;
    } else if (slope20 < -4e-4) {
      bear += 0.4;
    }
  }
  if (r14 !== null) {
    evidences.push({ label: "RSI 14", value: formatNum(r14, 2) });
    if (r14p !== null) {
      if (r14p <= 35 && r14 > r14p) {
        bull += 1.2;
        reasons.push("RSI 14 recuperando de zona baixa.");
        tags.push("RSI recuperando");
      }
      if (r14p >= 65 && r14 < r14p) {
        bear += 1.2;
        reasons.push("RSI 14 caindo de zona alta.");
        tags.push("RSI rejeitando");
      }
    }
    if (r14 >= 50 && r14 <= 70) {
      bull += 0.3;
    }
    if (r14 <= 50 && r14 >= 30) {
      bear += 0.3;
    }
  }
  if (r7 !== null && r7p !== null) {
    if (r7 > r7p && r7 < 75) {
      bull += 0.4;
    }
    if (r7 < r7p && r7 > 25) {
      bear += 0.4;
    }
  }
  if (m) {
    evidences.push({ label: "MACD histograma", value: formatNum(m.histogram, 5) });
    if (m.histogram > 0) bull += 0.5;
    else bear += 0.5;
    if (mp) {
      if (mp.histogram <= 0 && m.histogram > 0) {
        bull += 1.4;
        reasons.push("Cruzamento MACD bullish.");
        tags.push("MACD cruzou pra cima");
      }
      if (mp.histogram >= 0 && m.histogram < 0) {
        bear += 1.4;
        reasons.push("Cruzamento MACD bearish.");
        tags.push("MACD cruzou pra baixo");
      }
      if (m.histogram > mp.histogram) bull += 0.3;
      if (m.histogram < mp.histogram) bear += 0.3;
    }
  } else {
    missing.push("MACD indispon\xEDvel.");
  }
  if (st) {
    evidences.push({ label: "Estoc\xE1stico %K/%D", value: `${formatNum(st.k, 1)} / ${formatNum(st.d, 1)}` });
    if (stp) {
      if (stp.k <= stp.d && st.k > st.d && st.k < 85) {
        bull += 1;
        reasons.push("Cruzamento estoc\xE1stico bullish.");
        tags.push("stoch cruzou pra cima");
      }
      if (stp.k >= stp.d && st.k < st.d && st.k > 15) {
        bear += 1;
        reasons.push("Cruzamento estoc\xE1stico bearish.");
        tags.push("stoch cruzou pra baixo");
      }
    }
    if (st.k < 20 && st.k > (stp?.k ?? st.k - 1)) {
      bull += 0.6;
      reasons.push("Estoc\xE1stico saindo de sobrevenda.");
    }
    if (st.k > 80 && st.k < (stp?.k ?? st.k + 1)) {
      bear += 0.6;
      reasons.push("Estoc\xE1stico saindo de sobrecompra.");
    }
  } else {
    missing.push("Estoc\xE1stico indispon\xEDvel.");
  }
  if (bbLast) {
    evidences.push({ label: "BB %B", value: formatNum(bbLast.percentB, 3) });
    if (bbLast.percentB <= 0.15 && last.close > prev.close) {
      bull += 0.9;
      reasons.push("Rea\xE7\xE3o na banda inferior de Bollinger.");
      tags.push("rea\xE7\xE3o banda inferior");
    }
    if (bbLast.percentB >= 0.85 && last.close < prev.close) {
      bear += 0.9;
      reasons.push("Rejei\xE7\xE3o na banda superior de Bollinger.");
      tags.push("rejei\xE7\xE3o banda superior");
    }
    if (bbLast.percentB > 0.55 && bbLast.percentB < 0.95 && last.close > prev.close) bull += 0.2;
    if (bbLast.percentB < 0.45 && bbLast.percentB > 0.05 && last.close < prev.close) bear += 0.2;
  }
  const lastBodyPct = last.range > 0 ? last.body / last.range : 0;
  if (last.color === "green" && lastBodyPct > 0.55) {
    bull += 0.7;
    reasons.push("Candle atual verde de for\xE7a.");
  }
  if (last.color === "red" && lastBodyPct > 0.55) {
    bear += 0.7;
    reasons.push("Candle atual vermelho de for\xE7a.");
  }
  if (prev.color === "red" && last.color === "green" && last.close >= prev.open) {
    bull += 0.9;
    reasons.push("Engolfo de alta recente.");
    tags.push("engolfo alta");
  }
  if (prev.color === "green" && last.color === "red" && last.close <= prev.open) {
    bear += 0.9;
    reasons.push("Engolfo de baixa recente.");
    tags.push("engolfo baixa");
  }
  if (last.lowerWick > last.body * 1.5 && last.close > last.open) {
    bull += 0.5;
    reasons.push("Rejei\xE7\xE3o inferior no candle atual.");
  }
  if (last.upperWick > last.body * 1.5 && last.close < last.open) {
    bear += 0.5;
    reasons.push("Rejei\xE7\xE3o superior no candle atual.");
  }
  const last3 = candles.slice(-3);
  const green3 = last3.filter((c) => c.color === "green").length;
  const red3 = last3.filter((c) => c.color === "red").length;
  if (green3 >= 2 && last.close > candles[candles.length - 3].close) {
    bull += 0.5;
    reasons.push("Sequ\xEAncia de 3 candles favorece alta.");
  }
  if (red3 >= 2 && last.close < candles[candles.length - 3].close) {
    bear += 0.5;
    reasons.push("Sequ\xEAncia de 3 candles favorece baixa.");
  }
  if (green3 === 3) {
    bull += 0.3;
    tags.push("3 candles verdes");
  }
  if (red3 === 3) {
    bear += 0.3;
    tags.push("3 candles vermelhos");
  }
  let regimeLabel = "Indefinido";
  if (adx14 !== null) {
    evidences.push({ label: "ADX 14", value: formatNum(adx14, 2) });
    if (adx14 >= 25) {
      reasons.push(`ADX ${formatNum(adx14, 1)} indica tend\xEAncia com for\xE7a.`);
      regimeLabel = "Tend\xEAncia";
    } else if (adx14 < 18) {
      reasons.push(`ADX ${formatNum(adx14, 1)} indica mercado lateral/fraco.`);
      regimeLabel = "Lateral";
    } else {
      regimeLabel = "Transi\xE7\xE3o";
    }
  }
  const atrPct = atr14 !== null ? atr14 / Math.max(Math.abs(last.close), 1e-4) * 100 : null;
  if (atr14 !== null) {
    evidences.push({ label: "ATR 14 (%)", value: `${formatNum(atrPct ?? 0, 3)}%` });
  }
  if (last.color === "green" && prev.color === "green" && last.close > prev.close) {
    bull += 0.5;
    reasons.push("Continuidade de 2 candles verdes com fechamento ascendente favorece pr\xF3ximo candle de alta.");
  }
  if (last.color === "red" && prev.color === "red" && last.close < prev.close) {
    bear += 0.5;
    reasons.push("Continuidade de 2 candles vermelhos com fechamento descendente favorece pr\xF3ximo candle de baixa.");
  }
  if (r7 !== null && r7p !== null && r14 !== null && r14p !== null) {
    if (r7 > r7p && r14 >= r14p && r7 > 50) {
      bull += 0.3;
      reasons.push("RSI 7/14 em acelera\xE7\xE3o conjunta para cima (vi\xE9s do pr\xF3ximo candle: CALL).");
    }
    if (r7 < r7p && r14 <= r14p && r7 < 50) {
      bear += 0.3;
      reasons.push("RSI 7/14 em acelera\xE7\xE3o conjunta para baixo (vi\xE9s do pr\xF3ximo candle: PUT).");
    }
  }
  const total = bull + bear;
  const diff = Math.abs(bull - bear);
  const dominance = total > 0 ? diff / total : 0;
  let direction = "WAIT";
  if (diff < 0.8) {
    direction = "WAIT";
    reasons.push("Conflu\xEAncia insuficiente para sinal mestre.");
  } else if (bull > bear) {
    direction = "CALL";
  } else {
    direction = "PUT";
  }
  const rawOpportunity = 28 + diff * 7 + dominance * 18 + tags.length * 2;
  let opportunityScore = clamp(Math.round(rawOpportunity), 0, 95);
  const dataPartial = context.dataPartial === true || context.qualityScore !== void 0 && context.qualityScore < 45;
  const regimeBad = context.regimeAvoid === true || context.regimeChopStrong === true || regimeLabel === "Lateral";
  const conflictStructural = context.conflictStructural === true;
  let opportunityCap = 88;
  if (dataPartial) opportunityCap = Math.min(opportunityCap, 50);
  if (regimeBad) opportunityCap = Math.min(opportunityCap, 48);
  if (conflictStructural) opportunityCap = Math.min(opportunityCap, 45);
  if (direction === "WAIT") opportunityCap = Math.min(opportunityCap, 50);
  opportunityScore = Math.min(opportunityScore, opportunityCap);
  if (opportunityCap < 88) {
    reasons.push(`Score heuristico limitado por contexto (cap ${opportunityCap}; regime=${regimeBad ? "desfavoravel" : "ok"}, conflito=${conflictStructural ? "sim" : "nao"}, dados=${dataPartial ? "parciais" : "ok"}).`);
  }
  let signalSpeed = "MODERADO";
  const hasFastTrigger = tags.some((t) => /cruzou|engolfo|reação banda|rejeição banda|RSI recuperando|RSI rejeitando/.test(t));
  if (hasFastTrigger && diff >= 2 && !regimeBad) signalSpeed = "RAPIDO";
  else if (diff < 1.5 || regimeBad) signalSpeed = "LENTO";
  let expirationMinutes = null;
  let expirationAlt = null;
  const strongSignal = diff >= 2.5 && dominance >= 0.35;
  const mediumSignal = diff >= 1.2;
  const tf = context.timeframe ?? "UNKNOWN";
  const tfLabel = tf === "M1" ? "M1" : tf === "M5" ? "M5" : "TF desconhecido";
  evidences.push({ label: "Timeframe (contexto)", value: tfLabel });
  evidences.push({ label: "Regime (contexto)", value: context.regimeLabel ?? regimeLabel });
  evidences.push({ label: "ATR % (evid\xEAncia)", value: atrPct !== null ? `${formatNum(atrPct, 3)}%` : "N/D" });
  if (direction !== "WAIT") {
    if (tf === "UNKNOWN") {
      expirationMinutes = null;
      if (strongSignal && !regimeBad) {
        expirationAlt = "curta (1-2 min) | m\xE9dia (3-5 min) \u2014 confirmar timeframe antes de operar";
        reasons.push("Expira\xE7\xE3o sugerida em faixa (TF desconhecido): curta/m\xE9dia conforme confirma\xE7\xE3o.");
      } else {
        expirationAlt = "curta/m\xE9dia (1-5 min) \u2014 aguardar confirma\xE7\xE3o e validar timeframe";
        reasons.push("Expira\xE7\xE3o sugerida em faixa curta/m\xE9dia (TF desconhecido/sinal moderado).");
      }
    } else {
      const base = tf === "M1" ? 1 : 5;
      const atrHigh = (atrPct ?? 0) >= 0.08;
      if (strongSignal && signalSpeed === "RAPIDO" && !regimeBad && atrHigh) {
        expirationMinutes = base;
        expirationAlt = tf === "M1" ? "2 minutos (conservadora)" : "3 minutos (agressiva)";
        reasons.push(`Expira\xE7\xE3o sugerida: ${base} min (TF ${tf}, sinal forte, ATR suficiente, regime ok).`);
      } else if (strongSignal && !regimeBad) {
        expirationMinutes = tf === "M1" ? 2 : 5;
        expirationAlt = tf === "M1" ? "1 minuto (agressiva) / 5 minutos (conservadora)" : "3 minutos (agressiva) / 10 minutos (conservadora)";
        reasons.push(`Expira\xE7\xE3o sugerida: ${expirationMinutes} min (TF ${tf}, sinal forte, volatilidade/regime moderados).`);
      } else if (mediumSignal) {
        expirationMinutes = tf === "M1" ? 3 : 5;
        expirationAlt = "Aguardar confirma\xE7\xE3o adicional";
        reasons.push(`Expira\xE7\xE3o sugerida: ${expirationMinutes} min (TF ${tf}, sinal moderado).`);
      } else {
        expirationMinutes = tf === "M1" ? 5 : 5;
        expirationAlt = "Aguardar confirma\xE7\xE3o";
        reasons.push(`Expira\xE7\xE3o sugerida: ${expirationMinutes} min (TF ${tf}, sinal fraco; priorizar confirma\xE7\xE3o).`);
      }
    }
  }
  evidences.push({ label: "Pontua\xE7\xE3o CALL", value: formatNum(bull, 2) });
  evidences.push({ label: "Pontua\xE7\xE3o PUT", value: formatNum(bear, 2) });
  evidences.push({ label: "Oportunidade (heur\xEDstica)", value: `${opportunityScore}/100 (n\xE3o \xE9 probabilidade de acerto)` });
  evidences.push({ label: "Velocidade", value: signalSpeed });
  evidences.push({ label: "Tags de conflu\xEAncia", value: tags.length > 0 ? tags.slice(0, 6).join(", ") : "nenhuma" });
  if (expirationAlt) evidences.push({ label: "Expira\xE7\xE3o (faixa/alternativa)", value: expirationAlt });
  const dataQuality = clamp(Math.round(candles.length >= 60 ? 96 : candles.length >= 30 ? 78 : 55) - missing.length * 6, 0, 100);
  const technicalConfidence = clamp(Math.round(48 + diff * 9 + dominance * 15 + (dataQuality - 50) * 0.1), 0, 96);
  return {
    expirationMinutes,
    expirationAlt,
    signalSpeed,
    opportunityScore,
    result: {
      id: "master",
      name: "IA 12 \u2014 Master Decision (Resumo de Contexto)",
      role: "IA mestre de resumo/contexto (n\xE3o decide sozinha; o Consenso \xE9 a decis\xE3o final)",
      status: "ok",
      direction,
      technicalConfidence,
      dataQuality,
      evidences,
      missing,
      justification: reasons.join(" "),
      meta: {
        bull,
        bear,
        diff,
        dominance,
        regimeLabel,
        tags,
        adx14,
        atr14,
        atrPct,
        slope8,
        slope20,
        expirationMinutes,
        expirationAlt,
        signalSpeed,
        opportunityScore,
        opportunityCap,
        opportunityLabel: "Qualidade do setup (n\xE3o \xE9 probabilidade de acerto)",
        roleType: "context_summary",
        timeframe: tf,
        blockedByRegime: regimeBad,
        blockedByConflict: conflictStructural,
        blockedByData: dataPartial
      }
    }
  };
}

// src/lib/engine/nextCandle.ts
function avg2(values) {
  if (values.length === 0) return 0;
  return values.reduce((a, b) => a + b, 0) / values.length;
}
function bodyPct(c) {
  return c.range > 0 ? c.body / c.range : 0;
}
function signedStrength(c) {
  const dir = c.color === "green" ? 1 : c.color === "red" ? -1 : 0;
  const dominance = clamp(bodyPct(c) * 1.2 + (c.range > 0 ? Math.max(c.upperWick, c.lowerWick) / c.range * -0.1 : 0), 0, 1);
  return dir * dominance;
}
function momentumLabel(score) {
  if (score >= 68) return "FORTE";
  if (score >= 48) return "MODERADA";
  return "FRACA";
}
function makeUnavailableProjection(reason) {
  return {
    direction: "WAIT",
    bias: "WAIT",
    biasConfidence: 0,
    confidenceRange: { min: 0, max: 20 },
    triggerConfirmed: false,
    outputLabel: "SCORE_HEURISTICO",
    confidence: 0,
    projectedClose: null,
    projectedHigh: null,
    projectedLow: null,
    projectedColor: "doji",
    magnitude: "FRACA",
    reasoning: [reason],
    scenarios: {
      bull: {
        probability: 33.3,
        target: null,
        description: "Continuidade/recupera\xE7\xE3o compradora s\xF3 pode ser avaliada com dados v\xE1lidos.",
        confirmation: "Fechamento acima da m\xE1xima do \xFAltimo candle com corpo comprador e sem rejei\xE7\xE3o superior forte.",
        invalidation: "Perda da m\xEDnima de refer\xEAncia ou rejei\xE7\xE3o superior clara."
      },
      bear: {
        probability: 33.3,
        target: null,
        description: "Continuidade/press\xE3o vendedora s\xF3 pode ser avaliada com dados v\xE1lidos.",
        confirmation: "Fechamento abaixo da m\xEDnima do \xFAltimo candle com corpo vendedor e sem rejei\xE7\xE3o inferior forte.",
        invalidation: "Rejei\xE7\xE3o inferior clara ou recupera\xE7\xE3o acima da m\xE1xima de refer\xEAncia."
      },
      neutral: {
        probability: 33.4,
        description: "Aguardar mais dados/confirma\xE7\xE3o; sem base confi\xE1vel para projetar.",
        confirmation: "Novo candle fechar com range pequeno e pavios em ambos os lados.",
        invalidation: "Rompimento com corpo forte e fechamento fora da faixa de consolida\xE7\xE3o."
      }
    },
    candles: [],
    basis: ["Insufici\xEAncia de dados"],
    observed: ["Dados insuficientes ou qualidade baixa para leitura confi\xE1vel do \xFAltimo candle."],
    interpretation: ["Sem interpreta\xE7\xE3o t\xE9cnica confi\xE1vel no estado atual."],
    hypothesis: ["Hip\xF3tese suspensa at\xE9 haver candles/dados v\xE1lidos."],
    whatConfirms: ["Aguardar novo candle fechado com leitura v\xE1lida."],
    whatInvalidates: ["Qualquer conclus\xE3o for\xE7ada sem dados v\xE1lidos (deve permanecer WAIT)."]
  };
}
function analyzeNextCandle(candles, context = {}) {
  const evidences = [];
  const missing = [];
  const reasons = [];
  const basis = [];
  const qualityScore = typeof context.qualityScore === "number" ? context.qualityScore : null;
  const lastCandleForming = context.lastCandleForming === true || !!candles[candles.length - 1]?.possiblyForming;
  const dataBlocked = context.dataIntegrityAction === "NO_TRADE";
  if (candles.length < 12 || dataBlocked || qualityScore !== null && qualityScore < 25) {
    const reason = dataBlocked ? "Integridade dos dados bloqueou proje\xE7\xE3o (NO_TRADE)." : qualityScore !== null && qualityScore < 25 ? `Qualidade visual insuficiente (${qualityScore}%) para proje\xE7\xE3o confi\xE1vel.` : "Poucos candles para projetar o pr\xF3ximo candle com seguran\xE7a.";
    const projection2 = makeUnavailableProjection(reason);
    return {
      projection: projection2,
      result: {
        id: "nextCandle",
        name: "IA 15 \u2014 Pr\xF3ximo Candle (Proje\xE7\xE3o)",
        role: "Projeta vi\xE9s e gatilho do pr\xF3ximo candle (score heur\xEDstico, n\xE3o probabilidade real calibrada)",
        status: "blocked",
        direction: "WAIT",
        technicalConfidence: 0,
        dataQuality: Math.round(Math.min(candles.length, 12) / 12 * 100),
        evidences,
        missing: ["Dados insuficientes/baixa qualidade para proje\xE7\xE3o."],
        justification: reason,
        meta: { projection: projection2, outputLabel: "SCORE_HEURISTICO" }
      }
    };
  }
  const closes = candles.map((c) => c.close);
  const highs = candles.map((c) => c.high);
  const lows = candles.map((c) => c.low);
  const last = candles[candles.length - 1];
  const prev = candles[candles.length - 2];
  const prev2 = candles[candles.length - 3];
  const lastN = candles.slice(-Math.min(8, candles.length));
  const last5 = candles.slice(-5);
  const last3 = candles.slice(-3);
  let bull = 0;
  let bear = 0;
  const lastSigned = signedStrength(last);
  const prevSigned = signedStrength(prev);
  const microSlope3 = linearRegressionSlope(closes, Math.min(3, closes.length));
  const microSlope5 = linearRegressionSlope(closes, Math.min(5, closes.length));
  const microSlope8 = linearRegressionSlope(closes, Math.min(8, closes.length));
  if (lastSigned > 0.15) {
    bull += 1.2 * lastSigned;
    reasons.push("\xDAltimo candle fechou em for\xE7a compradora.");
  }
  if (lastSigned < -0.15) {
    bear += 1.2 * Math.abs(lastSigned);
    reasons.push("\xDAltimo candle fechou em for\xE7a vendedora.");
  }
  if (microSlope3 !== null) {
    if (microSlope3 > 0) {
      bull += clamp(microSlope3 * 1200, 0.1, 1.1);
      reasons.push("Micro-inclina\xE7\xE3o de 3 candles aponta para cima.");
    }
    if (microSlope3 < 0) {
      bear += clamp(Math.abs(microSlope3) * 1200, 0.1, 1.1);
      reasons.push("Micro-inclina\xE7\xE3o de 3 candles aponta para baixo.");
    }
  }
  if (microSlope5 !== null) {
    if (microSlope5 > 0) {
      bull += clamp(microSlope5 * 1e3, 0.05, 0.9);
      basis.push("Slope 5 positivo");
    }
    if (microSlope5 < 0) {
      bear += clamp(Math.abs(microSlope5) * 1e3, 0.05, 0.9);
      basis.push("Slope 5 negativo");
    }
  }
  if (microSlope8 !== null) {
    evidences.push({ label: "Inclina\xE7\xE3o micro (8)", value: formatNum(microSlope8, 6) });
  }
  const greenStreak = (() => {
    let n = 0;
    for (let i = candles.length - 1; i >= 0; i--) {
      if (candles[i].color === "green") n++;
      else break;
    }
    return n;
  })();
  const redStreak = (() => {
    let n = 0;
    for (let i = candles.length - 1; i >= 0; i--) {
      if (candles[i].color === "red") n++;
      else break;
    }
    return n;
  })();
  evidences.push({ label: "Sequ\xEAncia atual", value: greenStreak > 0 ? `${greenStreak} verde(s)` : redStreak > 0 ? `${redStreak} vermelha(s)` : "neutra" });
  if (greenStreak >= 3) {
    bull += 0.7;
    reasons.push(`Sequ\xEAncia de ${greenStreak} candles verdes favorece continua\xE7\xE3o compradora.`);
  }
  if (redStreak >= 3) {
    bear += 0.7;
    reasons.push(`Sequ\xEAncia de ${redStreak} candles vermelhos favorece continua\xE7\xE3o vendedora.`);
  }
  if (greenStreak === 1 && prev?.color === "red") {
    bull += 0.2;
    reasons.push("\xDAltimo candle virou para verde ap\xF3s candle vermelho (poss\xEDvel in\xEDcio de rea\xE7\xE3o).");
  }
  if (redStreak === 1 && prev?.color === "green") {
    bear += 0.2;
    reasons.push("\xDAltimo candle virou para vermelho ap\xF3s candle verde (poss\xEDvel in\xEDcio de press\xE3o vendedora).");
  }
  const ema9 = ema(closes, 9);
  const ema20 = ema(closes, 20);
  const ema50 = ema(closes, 50);
  const e9 = lastValue(ema9);
  const e20 = lastValue(ema20);
  const e50 = lastValue(ema50);
  const e9p = prevValue(ema9, 1);
  const e20p = prevValue(ema20, 1);
  if (e9 !== null && e20 !== null) {
    if (last.close > e9 && e9 > e20) {
      bull += 0.9;
      reasons.push("Pre\xE7o acima da EMA9 e EMA9 acima da EMA20 (continua\xE7\xE3o de alta prov\xE1vel).");
    }
    if (last.close < e9 && e9 < e20) {
      bear += 0.9;
      reasons.push("Pre\xE7o abaixo da EMA9 e EMA9 abaixo da EMA20 (continua\xE7\xE3o de baixa prov\xE1vel).");
    }
    if (e9p !== null && e20p !== null) {
      if (e9p <= e20p && e9 > e20) {
        bull += 0.8;
        reasons.push("Cruzamento recente EMA9 acima da EMA20 favorece pr\xF3ximo candle comprador.");
      }
      if (e9p >= e20p && e9 < e20) {
        bear += 0.8;
        reasons.push("Cruzamento recente EMA9 abaixo da EMA20 favorece pr\xF3ximo candle vendedor.");
      }
    }
  }
  if (e20 !== null && e50 !== null) {
    if (e20 > e50) bull += 0.3;
    if (e20 < e50) bear += 0.3;
    evidences.push({ label: "EMA 20/50", value: `${e20 > e50 ? "Alta" : e20 < e50 ? "Baixa" : "Neutra"} (${formatNum(e20, 4)} / ${formatNum(e50, 4)})` });
  } else {
    missing.push("EMA20/EMA50 incompletas para proje\xE7\xE3o completa.");
  }
  const rsi7 = rsi(closes, 7);
  const rsi14 = rsi(closes, 14);
  const r7 = lastValue(rsi7);
  const r7p = prevValue(rsi7, 1);
  const r14 = lastValue(rsi14);
  const r14p = prevValue(rsi14, 1);
  if (r7 !== null) {
    evidences.push({ label: "RSI 7", value: formatNum(r7, 2) });
    if (r7 > 55 && r7 < 75) {
      bull += 0.6;
      reasons.push("RSI 7 em zona de for\xE7a compradora.");
    }
    if (r7 < 45 && r7 > 25) {
      bear += 0.6;
      reasons.push("RSI 7 em zona de for\xE7a vendedora.");
    }
    if (r7p !== null && r7 > r7p) bull += 0.25;
    if (r7p !== null && r7 < r7p) bear += 0.25;
    if (r7 <= 25 && r7p !== null && r7 > r7p) {
      bull += 0.8;
      reasons.push("RSI 7 saindo de sobrevenda (rea\xE7\xE3o prov\xE1vel no pr\xF3ximo candle).");
    }
    if (r7 >= 75 && r7p !== null && r7 < r7p) {
      bear += 0.8;
      reasons.push("RSI 7 saindo de sobrecompra (corre\xE7\xE3o prov\xE1vel no pr\xF3ximo candle).");
    }
  } else {
    missing.push("RSI 7 indispon\xEDvel.");
  }
  if (r14 !== null) {
    evidences.push({ label: "RSI 14", value: formatNum(r14, 2) });
    if (r14p !== null) {
      if (r14 > r14p && r14 >= 45 && r14 <= 68) bull += 0.35;
      if (r14 < r14p && r14 <= 55 && r14 >= 32) bear += 0.35;
    }
  }
  const macdSeries = macd(closes, 12, 26, 9);
  const m = macdSeries[macdSeries.length - 1] ?? null;
  const mp = macdSeries[macdSeries.length - 2] ?? null;
  if (m) {
    evidences.push({ label: "MACD hist", value: formatNum(m.histogram, 5) });
    if (m.histogram > 0) bull += 0.35;
    if (m.histogram < 0) bear += 0.35;
    if (mp) {
      const delta = m.histogram - mp.histogram;
      if (delta > 0) {
        bull += 0.45;
        basis.push("Histograma MACD acelerando para cima");
      }
      if (delta < 0) {
        bear += 0.45;
        basis.push("Histograma MACD acelerando para baixo");
      }
      if (mp.histogram <= 0 && m.histogram > 0) {
        bull += 0.9;
        reasons.push("Cruzamento MACD para cima favorece pr\xF3ximo candle de alta.");
      }
      if (mp.histogram >= 0 && m.histogram < 0) {
        bear += 0.9;
        reasons.push("Cruzamento MACD para baixo favorece pr\xF3ximo candle de baixa.");
      }
    }
  } else {
    missing.push("MACD indispon\xEDvel.");
  }
  const st = stochastic(highs, lows, closes, 14, 3, 3);
  const stLast = st[st.length - 1] ?? null;
  const stPrev = st[st.length - 2] ?? null;
  if (stLast) {
    evidences.push({ label: "Stoch %K/%D", value: `${formatNum(stLast.k, 1)} / ${formatNum(stLast.d, 1)}` });
    if (stLast.k > stLast.d && stLast.k < 85) bull += 0.35;
    if (stLast.k < stLast.d && stLast.k > 15) bear += 0.35;
    if (stPrev) {
      if (stPrev.k <= stPrev.d && stLast.k > stLast.d) {
        bull += 0.7;
        reasons.push("Estoc\xE1stico cruzando para cima (gatilho de compra para o pr\xF3ximo candle).");
      }
      if (stPrev.k >= stPrev.d && stLast.k < stLast.d) {
        bear += 0.7;
        reasons.push("Estoc\xE1stico cruzando para baixo (gatilho de venda para o pr\xF3ximo candle).");
      }
    }
    if (stLast.k < 20 && stLast.k > (stPrev?.k ?? stLast.k)) {
      bull += 0.4;
      reasons.push("Estoc\xE1stico em sobrevenda reagindo para cima.");
    }
    if (stLast.k > 80 && stLast.k < (stPrev?.k ?? stLast.k)) {
      bear += 0.4;
      reasons.push("Estoc\xE1stico em sobrecompra reagindo para baixo.");
    }
  }
  const bb = bollingerBands(closes, 20, 2);
  const bbLast = bb[bb.length - 1] ?? null;
  let bbPbForChop = null;
  if (bbLast) {
    evidences.push({ label: "BB %B", value: formatNum(bbLast.percentB, 3) });
    bbPbForChop = bbLast.percentB;
    const pb = bbLast.percentB;
    const lastC = last.close;
    if (pb <= 0.05 && lastC > prev.close) {
      bull += 1;
      reasons.push("Pre\xE7o rejeitou banda inferior (rea\xE7\xE3o compradora prov\xE1vel).");
    }
    if (pb >= 0.95 && lastC < prev.close) {
      bear += 1;
      reasons.push("Pre\xE7o rejeitou banda superior (rea\xE7\xE3o vendedora prov\xE1vel).");
    }
    if (pb > 0.55 && pb < 0.95 && last.color === "green" && e20 !== null && last.close > e20) {
      bull += 0.4;
      reasons.push("Pre\xE7o caminhando na parte superior da Bollinger com for\xE7a compradora (continua\xE7\xE3o).");
    }
    if (pb < 0.45 && pb > 0.05 && last.color === "red" && e20 !== null && last.close < e20) {
      bear += 0.4;
      reasons.push("Pre\xE7o caminhando na parte inferior da Bollinger com for\xE7a vendedora (continua\xE7\xE3o).");
    }
    if (pb > 1.05 && bodyPct(last) < 0.35) {
      bear += 0.5;
      reasons.push("Sobre-extens\xE3o acima da banda superior com candle fraco (risco de pullback).");
    }
    if (pb < -0.05 && bodyPct(last) < 0.35) {
      bull += 0.5;
      reasons.push("Sobre-extens\xE3o abaixo da banda inferior com candle fraco (risco de pullback).");
    }
  }
  const lastBody = bodyPct(last);
  const upperWickPct = last.range > 0 ? last.upperWick / last.range : 0;
  const lowerWickPct = last.range > 0 ? last.lowerWick / last.range : 0;
  evidences.push({ label: "Corpo \xFAltimo candle", value: `${formatNum(lastBody * 100, 1)}%` });
  if (lowerWickPct >= 0.45 && last.close >= last.open) {
    bull += 0.8;
    reasons.push("Pavio inferior forte no \xFAltimo candle (rejei\xE7\xE3o de baixa).");
  }
  if (upperWickPct >= 0.45 && last.close <= last.open) {
    bear += 0.8;
    reasons.push("Pavio superior forte no \xFAltimo candle (rejei\xE7\xE3o de alta).");
  }
  if (last.color === "green" && lastBody >= 0.6 && last.close > last.open) {
    bull += 0.5;
    reasons.push("Corpo comprador dominante no \xFAltimo candle.");
  }
  if (last.color === "red" && lastBody >= 0.6 && last.close < last.open) {
    bear += 0.5;
    reasons.push("Corpo vendedor dominante no \xFAltimo candle.");
  }
  if (lastBody <= 0.15 && Math.abs(upperWickPct - lowerWickPct) < 0.15) {
    reasons.push("\xDAltimo candle mostra indecis\xE3o (doji/pequeno). O pr\xF3ximo candle precisa de confirma\xE7\xE3o.");
    bull *= 0.9;
    bear *= 0.9;
  }
  if (prev && last) {
    if (prev.color === "red" && last.color === "green" && last.close >= prev.open && last.open <= prev.close) {
      bull += 1.1;
      reasons.push("Engolfo de alta recente: pr\xF3ximo candle tende a confirmar alta.");
    }
    if (prev.color === "green" && last.color === "red" && last.close <= prev.open && last.open >= prev.close) {
      bear += 1.1;
      reasons.push("Engolfo de baixa recente: pr\xF3ximo candle tende a confirmar baixa.");
    }
    if (prev2) {
      const lows3 = [prev2.low, prev.low, last.low];
      const highs3 = [prev2.high, prev.high, last.high];
      const minLow = Math.min(...lows3);
      const maxHigh = Math.max(...highs3);
      if (last.low === minLow && lowerWickPct > 0.35 && last.color === "green") {
        bull += 0.4;
        reasons.push("\xDAltimo candle fez m\xEDnima local com rejei\xE7\xE3o e fechou verde (poss\xEDvel revers\xE3o de curto prazo).");
      }
      if (last.high === maxHigh && upperWickPct > 0.35 && last.color === "red") {
        bear += 0.4;
        reasons.push("\xDAltimo candle fez m\xE1xima local com rejei\xE7\xE3o e fechou vermelho (poss\xEDvel revers\xE3o de curto prazo).");
      }
    }
  }
  const seqBias = computeSequenceBias(candles);
  if (seqBias.samples >= 4) {
    evidences.push({ label: "Vi\xE9s por sequ\xEAncia (amostras)", value: `${seqBias.samples}x (\u2191${seqBias.up} / \u2193${seqBias.down})` });
    if (seqBias.bias === "CALL") {
      bull += clamp(0.4 + seqBias.edge * 1.2, 0.4, 1.2);
      reasons.push(`Padr\xE3o de sequ\xEAncia semelhante neste gr\xE1fico favoreceu ALTA em ${seqBias.up}/${seqBias.samples} casos.`);
      basis.push("Sequ\xEAncia hist\xF3rica local");
    }
    if (seqBias.bias === "PUT") {
      bear += clamp(0.4 + seqBias.edge * 1.2, 0.4, 1.2);
      reasons.push(`Padr\xE3o de sequ\xEAncia semelhante neste gr\xE1fico favoreceu BAIXA em ${seqBias.down}/${seqBias.samples} casos.`);
      basis.push("Sequ\xEAncia hist\xF3rica local");
    }
  } else {
    evidences.push({ label: "Vi\xE9s por sequ\xEAncia", value: "Amostras insuficientes" });
  }
  const atr14 = atr(highs, lows, closes, 14);
  const atrLast = lastValue(atr14);
  const avgRange = avg2(last5.map((c) => c.range));
  const projRange = atrLast ?? avgRange ?? last.range;
  evidences.push({ label: "Range projetado (ATR/ref)", value: formatNum(projRange, 5) });
  const range5 = Math.max(...last5.map((c) => c.high)) - Math.min(...last5.map((c) => c.low));
  const flat = microSlope5 !== null && Math.abs(microSlope5) < avgRange * 0.03;
  if (flat && Math.abs(bull - bear) < 1) {
    reasons.push("Mercado lateral/compacto: pr\xF3xima vela pode oscilar sem dire\xE7\xE3o clara.");
    bull *= 0.9;
    bear *= 0.9;
  }
  const last6 = candles.slice(-6);
  let alternations = 0;
  for (let i = 1; i < last6.length; i++) {
    const a = last6[i - 1].color;
    const b = last6[i].color;
    if (a === "green" && b === "red" || a === "red" && b === "green") alternations++;
  }
  const overlapCount = last5.filter((c) => {
    const mid = (c.high + c.low) / 2;
    return Math.abs(c.close - mid) / Math.max(c.range, 1e-4) < 0.2;
  }).length;
  const isChoppy = alternations >= 3 || alternations >= 2 && overlapCount >= 2;
  if (isChoppy) {
    const penalty = alternations >= 4 ? 0.62 : 0.75;
    bull *= penalty;
    bear *= penalty;
    reasons.push(`Mercado com altern\xE2ncia/indecis\xE3o (${alternations} altern\xE2ncias recentes): reduzir confian\xE7a da proje\xE7\xE3o.`);
    basis.push("Penalidade por chop/altern\xE2ncia");
  }
  const erWindow = closes.slice(-10);
  let pathSum = 0;
  for (let i = 1; i < erWindow.length; i++) pathSum += Math.abs(erWindow[i] - erWindow[i - 1]);
  const netMove = erWindow.length > 1 ? Math.abs(erWindow[erWindow.length - 1] - erWindow[0]) : 0;
  const efficiency = pathSum > 0 ? netMove / pathSum : 0;
  if (efficiency < 0.2) {
    bull *= 0.68;
    bear *= 0.68;
    reasons.push(`Baixa efici\xEAncia direcional (${formatNum(efficiency * 100, 1)}%): mercado choppy, pr\xF3xima vela incerta.`);
    basis.push("Efici\xEAncia direcional baixa");
  } else if (efficiency < 0.35) {
    bull *= 0.82;
    bear *= 0.82;
    reasons.push(`Efici\xEAncia direcional moderada (${formatNum(efficiency * 100, 1)}%): poss\xEDvel ru\xEDdo.`);
  }
  evidences.push({ label: "Efici\xEAncia direcional (10)", value: `${formatNum(efficiency * 100, 1)}%` });
  const adxSeries = adx(highs, lows, closes, 14);
  const adx14 = lastValue(adxSeries);
  if (adx14 !== null) evidences.push({ label: "ADX 14", value: formatNum(adx14, 2) });
  const contradiction = bull > 0 && bear > 0 ? Math.min(bull, bear) / Math.max(bull, bear) : 0;
  if (contradiction > 0.72) {
    bull *= 0.9;
    bear *= 0.9;
    reasons.push("Sinais mistos entre alta e baixa: proje\xE7\xE3o menos confi\xE1vel.");
  }
  const macroBull = e20 !== null && e50 !== null && e20 > e50 || microSlope8 !== null && microSlope8 > 0;
  const macroBear = e20 !== null && e50 !== null && e20 < e50 || microSlope8 !== null && microSlope8 < 0;
  let macroConflict = false;
  if (bull > bear && macroBear && !(e20 !== null && e50 !== null && e20 > e50)) {
    bull *= 0.85;
    macroConflict = true;
    reasons.push("Proje\xE7\xE3o de alta vai contra contexto macro (EMAs/slope 8) \u2014 poss\xEDvel corre\xE7\xE3o curta, n\xE3o revers\xE3o confirmada.");
    basis.push("Conflito macro x micro");
  }
  if (bear > bull && macroBull && !(e20 !== null && e50 !== null && e20 < e50)) {
    bear *= 0.85;
    macroConflict = true;
    reasons.push("Proje\xE7\xE3o de baixa vai contra contexto macro (EMAs/slope 8) \u2014 poss\xEDvel corre\xE7\xE3o curta, n\xE3o revers\xE3o confirmada.");
    basis.push("Conflito macro x micro");
  }
  const diff = Math.abs(bull - bear);
  const total = bull + bear;
  let direction = "WAIT";
  if (diff >= 1 && bull > bear) direction = "CALL";
  else if (diff >= 1 && bear > bull) direction = "PUT";
  else direction = "WAIT";
  let bias = bull === bear ? "WAIT" : bull > bear ? "CALL" : "PUT";
  const biasConfidenceRaw = Math.round(38 + diff * 9 + (total > 0 ? diff / total * 28 : 0) + Math.min(candles.length, 80) * 0.1);
  if (efficiency < 0.15 && diff < 2.2) {
    direction = "WAIT";
  }
  const bbMiddle = bbPbForChop !== null && bbPbForChop >= 0.4 && bbPbForChop <= 0.6;
  const adxLow = adx14 !== null ? adx14 < 20 : true;
  const adxVeryLow = adx14 !== null ? adx14 < 15 : false;
  const chopByAdxBb = bbMiddle && adxLow && (alternations >= 4 || adxVeryLow && efficiency < 0.45 || alternations >= 3 && efficiency < 0.35);
  const hardChopBlock = efficiency < 0.2 || chopByAdxBb;
  if (efficiency < 0.2) {
    direction = "WAIT";
    bias = "WAIT";
    reasons.push("Pr\xF3ximo candle: bloco por baixa efici\xEAncia direcional (mercado choppy).");
    basis.push("Bloqueio P0: efici\xEAncia < 20%");
  }
  if (chopByAdxBb) {
    direction = "WAIT";
    bias = "WAIT";
    reasons.push(`Pr\xF3ximo candle: bloco por chop (altern\xE2ncia ${alternations}, BB meio=${bbMiddle ? "sim" : "n\xE3o"}, ADX ${adx14 !== null ? formatNum(adx14, 1) : "N/D"}, efici\xEAncia ${formatNum(efficiency * 100, 1)}%).`);
    basis.push("Bloqueio P0: chop (BB meio + ADX baixo + altern\xE2ncia/efici\xEAncia fraca)");
  }
  if (isChoppy && bbMiddle && adxLow && diff < 1.8) {
    direction = "WAIT";
    reasons.push("Pr\xF3ximo candle: lateral/chop com ADX baixo e pre\xE7o no meio da banda \u2014 sem gatilho.");
    basis.push("Bloqueio chop refor\xE7ado (BB meio + ADX baixo)");
  }
  if (adxVeryLow && bbMiddle && efficiency < 0.45) {
    direction = "WAIT";
    bias = "WAIT";
    reasons.push("Pr\xF3ximo candle: ADX muito baixo + pre\xE7o no meio da Bollinger + efici\xEAncia insuficiente => neutro.");
    basis.push("Bloqueio P0 refor\xE7ado: ADX muito baixo + BB meio + efici\xEAncia insuficiente");
  }
  const qualityLow = typeof context.qualityScore === "number" ? context.qualityScore < 40 : false;
  if (lastCandleForming) {
    direction = "WAIT";
    reasons.push("\xDAltimo candle possivelmente em forma\xE7\xE3o: proje\xE7\xE3o acion\xE1vel bloqueada (aguardar fechamento).");
    basis.push("Candle em forma\xE7\xE3o");
  }
  if (qualityLow) {
    reasons.push(`Qualidade visual baixa (${context.qualityScore}%) reduz confiabilidade da proje\xE7\xE3o.`);
    basis.push("Qualidade visual baixa");
  }
  const dominance = total > 0 ? diff / total : 0;
  let confidence = Math.round(38 + diff * 9 + dominance * 28 + Math.min(candles.length, 80) * 0.1);
  const lowEff = efficiency < 0.2;
  if (isChoppy || lowEff) confidence -= alternations >= 4 || lowEff ? 18 : 10;
  else if (efficiency < 0.35) confidence -= 6;
  if (contradiction > 0.72) confidence -= 6;
  if (macroConflict) confidence -= 8;
  if (lastCandleForming) confidence -= 12;
  if (qualityLow) confidence -= 10;
  confidence = clamp(confidence, 15, 95);
  if (direction === "WAIT") confidence = Math.min(confidence, 55);
  if (efficiency < 0.2) confidence = Math.min(confidence, 45);
  if (chopByAdxBb) confidence = Math.min(confidence, 45);
  if (lastCandleForming) confidence = Math.min(confidence, 45);
  const triggerConfirmed = direction !== "WAIT" && !lastCandleForming && !qualityLow && confidence >= 55 && diff >= 1.2 && !(macroConflict && contradiction > 0.6);
  if (!triggerConfirmed) {
    if (direction !== "WAIT") {
      reasons.push(`Vi\xE9s ${direction} detectado, mas sem gatilho confirmado para a\xE7\xE3o (dire\xE7\xE3o acion\xE1vel = WAIT).`);
    }
    direction = "WAIT";
  }
  let bullProb = 50 + (bull - bear) * 6 + (r7 !== null ? (r7 - 50) * 0.15 : 0);
  bullProb = clamp(bullProb, 12, 88);
  let bearProb = 100 - bullProb;
  const indecision = lastBody < 0.2 ? 12 : lastBody < 0.35 ? 7 : 4;
  const neutralProb = clamp(indecision + (direction === "WAIT" ? 10 : 0), 4, 28);
  const rem = 100 - neutralProb;
  bullProb = clamp(bullProb / 100 * rem, 5, 95);
  bearProb = clamp(rem - bullProb, 5, 95);
  const sumP = bullProb + bearProb + neutralProb;
  const nBull = bullProb / sumP * 100;
  const nBear = bearProb / sumP * 100;
  const nNeutral = neutralProb / sumP * 100;
  const projectedColor = (triggerConfirmed ? bias : direction) === "CALL" ? "green" : (triggerConfirmed ? bias : direction) === "PUT" ? "red" : "doji";
  const magnitude = momentumLabel(confidence);
  const uncertainty = clamp(
    6 + (isChoppy ? 6 : 0) + (contradiction > 0.72 ? 4 : 0) + (macroConflict ? 3 : 0) + (lastCandleForming ? 6 : 0) + (qualityLow ? 5 : 0) + (efficiency < 0.35 ? 4 : 0),
    4,
    18
  );
  const confidenceRange = { min: clamp(confidence - uncertainty, 5, 95), max: clamp(confidence + uncertainty, 5, 99) };
  const lastClose = last.close;
  const directionSign = bias === "CALL" ? 1 : bias === "PUT" ? -1 : 0;
  const move = projRange * (0.35 + dominance * 0.45) * directionSign;
  const projectedClose = clamp(lastClose + move, 0, 1);
  const projectedHigh = clamp(Math.max(lastClose, projectedClose) + projRange * 0.18, 0, 1);
  const projectedLow = clamp(Math.min(lastClose, projectedClose) - projRange * 0.18, 0, 1);
  const candlesProjection = buildNextCandles({
    baseClose: projectedClose,
    baseRange: projRange,
    direction: bias,
    confidence,
    bullProb: nBull,
    bearProb: nBear,
    slope: microSlope5 ?? microSlope3 ?? 0
  });
  const horizons = buildHorizons({
    direction: bias,
    confidence,
    bullProb: nBull,
    bearProb: nBear,
    neutralProb: nNeutral,
    baseRange: projRange,
    dominance,
    contradiction,
    isChoppy,
    efficiency,
    macroConflict,
    reasons
  });
  const refClose = last.close;
  const refHigh = last.high;
  const refLow = last.low;
  const observed = [
    `\xDAltimo candle ${last.color === "green" ? "verde" : last.color === "red" ? "vermelho" : "doji"} (abertura/fechamento relativos no range visual): corpo ${formatNum(bodyPct(last) * 100, 1)}%, pavio superior ${formatNum(upperWickPct * 100, 1)}%, pavio inferior ${formatNum(lowerWickPct * 100, 1)}%.`,
    `Sequ\xEAncia recente: ${greenStreak > 0 ? `${greenStreak} candle(s) verde(s)` : redStreak > 0 ? `${redStreak} candle(s) vermelho(s)` : "sem sequ\xEAncia dominante"}.`,
    `Efici\xEAncia direcional (10): ${formatNum(efficiency * 100, 1)}% | Altern\xE2ncias recentes: ${alternations} | ADX14: ${adx14 !== null ? formatNum(adx14, 2) : "N/D"}.`,
    `Momentum observado: RSI7 ${r7 !== null ? formatNum(r7, 1) : "N/D"} / RSI14 ${r14 !== null ? formatNum(r14, 1) : "N/D"}${m ? ` | MACD hist ${formatNum(m.histogram, 5)}` : ""}${stLast ? ` | Stoch %K ${formatNum(stLast.k, 1)}` : ""}.`
  ];
  const interpretation = [
    `Vi\xE9s heur\xEDstico: ${bias}${triggerConfirmed ? " (gatilho m\xEDnimo presente)" : " (sem gatilho acion\xE1vel; dire\xE7\xE3o final WAIT)"}.`,
    macroConflict ? "Conflito macro x micro: poss\xEDvel corre\xE7\xE3o curta, n\xE3o revers\xE3o confirmada." : "Sem conflito macro x micro dominante detectado.",
    isChoppy ? "Contexto com altern\xE2ncia/chop: proje\xE7\xE3o de continuidade perde confiabilidade." : "Contexto sem chop extremo dominante.",
    lastCandleForming ? "\xDAltimo candle possivelmente em forma\xE7\xE3o: leitura sujeita a mudan\xE7a." : "\xDAltimo candle tratado como fechado para a proje\xE7\xE3o."
  ];
  const hypothesis = [
    `Cen\xE1rio de continuidade (${bias === "CALL" ? "alta" : bias === "PUT" ? "baixa" : "neutro"}): pr\xF3ximo candle segue o lado dominante se romper a refer\xEAncia com corpo e sem rejei\xE7\xE3o imediata.`,
    `Cen\xE1rio de corre\xE7\xE3o: retorno \xE0 m\xE9dia/Bollinger m\xE9dia ap\xF3s estiramento, sem romper estrutura.`,
    `Cen\xE1rio de revers\xE3o: falha no rompimento + rejei\xE7\xE3o (pavio) + fechamento contra o movimento anterior.`
  ];
  const whatConfirms = [];
  const whatInvalidates = [];
  if (bias === "CALL") {
    whatConfirms.push(`Fechamento do pr\xF3ximo candle acima da m\xE1xima de refer\xEAncia (${formatNum(refHigh, 5)}) com corpo comprador e sem pavio superior dominante.`);
    whatInvalidates.push(`Fechamento abaixo da m\xEDnima de refer\xEAncia (${formatNum(refLow, 5)}) ou rejei\xE7\xE3o superior forte que negue o rompimento.`);
  } else if (bias === "PUT") {
    whatConfirms.push(`Fechamento do pr\xF3ximo candle abaixo da m\xEDnima de refer\xEAncia (${formatNum(refLow, 5)}) com corpo vendedor e sem pavio inferior dominante.`);
    whatInvalidates.push(`Fechamento acima da m\xE1xima de refer\xEAncia (${formatNum(refHigh, 5)}) ou rejei\xE7\xE3o inferior forte que negue o rompimento.`);
  } else {
    whatConfirms.push("Aguardar candle fechado rompendo um lado do range com corpo e confirma\xE7\xE3o.");
    whatInvalidates.push("Entrar sem rompimento confirmado em contexto neutro/choppy.");
  }
  whatInvalidates.push("Se o candle atual ainda estiver em forma\xE7\xE3o, aguardar fechamento antes de validar qualquer cen\xE1rio.");
  const bullScenario = {
    probability: Number(nBull.toFixed(1)),
    heuristicScore: Number(nBull.toFixed(1)),
    target: clamp(refClose + projRange * (0.4 + dominance * 0.4), 0, 1),
    description: bias === "CALL" ? "Continuidade compradora: expans\xE3o acima da m\xE1xima de refer\xEAncia com corpo verde." : "Corre\xE7\xE3o/revers\xE3o compradora: rejei\xE7\xE3o de baixa e recupera\xE7\xE3o acima da refer\xEAncia.",
    confirmation: `Fechamento acima de ${formatNum(refHigh, 5)} com corpo comprador.`,
    invalidation: `Perda de ${formatNum(refLow, 5)} ou pavio superior forte com fechamento fraco.`
  };
  const bearScenario = {
    probability: Number(nBear.toFixed(1)),
    heuristicScore: Number(nBear.toFixed(1)),
    target: clamp(refClose - projRange * (0.4 + dominance * 0.4), 0, 1),
    description: bias === "PUT" ? "Continuidade vendedora: expans\xE3o abaixo da m\xEDnima de refer\xEAncia com corpo vermelho." : "Corre\xE7\xE3o/revers\xE3o vendedora: rejei\xE7\xE3o de alta e perda da refer\xEAncia.",
    confirmation: `Fechamento abaixo de ${formatNum(refLow, 5)} com corpo vendedor.`,
    invalidation: `Recupera\xE7\xE3o acima de ${formatNum(refHigh, 5)} ou pavio inferior forte com fechamento forte.`
  };
  const neutralScenario = {
    probability: Number(nNeutral.toFixed(1)),
    heuristicScore: Number(nNeutral.toFixed(1)),
    description: "Consolida\xE7\xE3o/indecis\xE3o: candle pequeno, pavios em ambos os lados ou perman\xEAncia dentro do range.",
    confirmation: "Candle fechar dentro do range anterior com corpo reduzido.",
    invalidation: "Rompimento com corpo forte e fechamento fora do range."
  };
  const projection = {
    direction,
    bias,
    biasConfidence: clamp(biasConfidenceRaw, 15, 95),
    confidenceRange,
    triggerConfirmed,
    outputLabel: "SCORE_HEURISTICO",
    confidence,
    projectedClose,
    projectedHigh,
    projectedLow,
    projectedColor,
    magnitude,
    reasoning: reasons.slice(0, 12),
    scenarios: {
      bull: bullScenario,
      bear: bearScenario,
      neutral: neutralScenario
    },
    candles: candlesProjection,
    horizons,
    basis: (basis.length ? basis : ["Momentum + indicadores + estrutura + sequ\xEAncia local"]).concat(["Sa\xEDda heur\xEDstica (n\xE3o calibrada como probabilidade real)"]),
    observed,
    interpretation,
    hypothesis,
    whatConfirms,
    whatInvalidates
  };
  evidences.push({ label: "Vi\xE9s heur\xEDstico", value: bias });
  evidences.push({ label: "Dire\xE7\xE3o acion\xE1vel (gatilho)", value: direction });
  evidences.push({ label: "Score heur\xEDstico da proje\xE7\xE3o", value: `${confidence}% (faixa ${confidenceRange.min}-${confidenceRange.max}%)` });
  evidences.push({ label: "For\xE7a", value: magnitude });
  evidences.push({ label: "Score heur\xEDstico Alta/Baixa/Neutra", value: `${nBull.toFixed(1)}% / ${nBear.toFixed(1)}% / ${nNeutral.toFixed(1)}%` });
  evidences.push({ label: "Confirma cen\xE1rio principal", value: whatConfirms[0] || "N/D" });
  evidences.push({ label: "Invalida cen\xE1rio principal", value: whatInvalidates[0] || "N/D" });
  if (microSlope5 !== null) evidences.push({ label: "Inclina\xE7\xE3o 5 candles", value: formatNum(microSlope5, 6) });
  if (microSlope3 !== null) evidences.push({ label: "Inclina\xE7\xE3o 3 candles", value: formatNum(microSlope3, 6) });
  const result = {
    id: "nextCandle",
    name: "IA 15 \u2014 Pr\xF3ximo Candle (Proje\xE7\xE3o)",
    role: "Projeta vi\xE9s e gatilho do pr\xF3ximo candle (score heur\xEDstico, n\xE3o probabilidade real calibrada)",
    status: "ok",
    direction,
    technicalConfidence: confidence,
    dataQuality: clamp(Math.round(Math.min(candles.length, 80) / 80 * 100), 25, 100),
    evidences,
    missing,
    justification: [
      `Pr\xF3ximo candle (heur\xEDstico): vi\xE9s ${bias}, dire\xE7\xE3o acion\xE1vel ${direction} (${confidence}%, faixa ${confidenceRange.min}-${confidenceRange.max}%, for\xE7a ${magnitude.toLowerCase()}).`,
      ...reasons.slice(0, 4)
    ].join(" "),
    meta: {
      bullScore: bull,
      bearScore: bear,
      diff,
      dominance,
      projection,
      nextCandleDirection: direction,
      nextCandleBias: bias,
      nextCandleConfidence: confidence,
      confidenceRange,
      triggerConfirmed,
      outputLabel: "SCORE_HEURISTICO",
      adx14,
      efficiency,
      alternations,
      lastCandleForming
    }
  };
  return { result, projection };
}
function computeSequenceBias(candles) {
  const n = candles.length;
  if (n < 20) return { samples: 0, up: 0, down: 0, bias: "WAIT", edge: 0 };
  const sig = signatureOf(candles.slice(-3));
  let up = 0;
  let down = 0;
  let samples = 0;
  for (let i = 3; i < n - 1; i++) {
    const window = candles.slice(i - 3, i);
    if (signatureOf(window) === sig) {
      const next = candles[i];
      if (next.color === "green") up++;
      else if (next.color === "red") down++;
      samples++;
    }
  }
  if (samples < 4) return { samples, up, down, bias: "WAIT", edge: 0 };
  const upRate = up / samples;
  const downRate = down / samples;
  const edge = Math.abs(upRate - downRate);
  let bias = "WAIT";
  if (upRate >= 0.62 && up >= down + 2) bias = "CALL";
  else if (downRate >= 0.62 && down >= up + 2) bias = "PUT";
  return { samples, up, down, bias, edge };
}
function signatureOf(candles) {
  return candles.map((c) => {
    const dir = c.color === "green" ? "G" : c.color === "red" ? "R" : "D";
    const b = c.range > 0 ? c.body / c.range : 0;
    const bucket = b >= 0.6 ? "L" : b >= 0.3 ? "M" : "S";
    return `${dir}${bucket}`;
  }).join("-");
}
function buildNextCandles(params) {
  const out = [];
  const { baseClose, baseRange, direction, confidence, bullProb, bearProb, slope } = params;
  for (let i = 1; i <= 3; i++) {
    const decay = i === 1 ? 1 : i === 2 ? 0.78 : 0.62;
    const localConf = clamp(Math.round(confidence * decay - (i - 1) * 4), 20, 95);
    let dir = direction;
    if (i > 1) {
      const gap = Math.abs(bullProb - bearProb);
      if (gap < 8) dir = "WAIT";
      else if (direction === "WAIT") dir = bullProb > bearProb ? "CALL" : "PUT";
      else dir = direction;
      if (i === 3 && Math.abs(slope) < baseRange * 0.01 && localConf < 55) dir = "WAIT";
    }
    const color = dir === "CALL" ? "green" : dir === "PUT" ? "red" : "doji";
    const estRange = baseRange * (i === 1 ? 1 : i === 2 ? 0.92 : 0.85);
    const note = i === 1 ? dir === "WAIT" ? "Pr\xF3ximo candle tende a indecis\xE3o/pequena oscila\xE7\xE3o." : `Pr\xF3ximo candle tende a ${dir === "CALL" ? "alta" : "baixa"} com base na conflu\xEAncia atual.` : i === 2 ? dir === "WAIT" ? "Segundo candle pode consolidar antes de definir dire\xE7\xE3o." : `Segundo candle pode manter ${dir === "CALL" ? "press\xE3o compradora" : "press\xE3o vendedora"} se o primeiro confirmar.` : dir === "WAIT" ? "Terceiro candle com maior incerteza; use confirma\xE7\xE3o." : `Terceiro candle projeta continua\xE7\xE3o ${dir === "CALL" ? "altista" : "baixista"}, por\xE9m com incerteza maior.`;
    out.push({
      index: i,
      direction: dir,
      color,
      confidence: localConf,
      estimatedRange: Number(estRange.toFixed(6)),
      note
    });
  }
  return out;
}
function buildHorizons(params) {
  const { direction, confidence, bullProb, bearProb, neutralProb, baseRange, dominance, contradiction, isChoppy, efficiency, macroConflict, reasons } = params;
  const horizons = [1, 2, 3, 5];
  return horizons.map((h) => {
    const decay = h === 1 ? 1 : h === 2 ? 0.84 : h === 3 ? 0.7 : 0.52;
    const uncertaintyBoost = h === 1 ? 0 : h === 2 ? 4 : h === 3 ? 8 : 14;
    let pBull = bullProb;
    let pBear = bearProb;
    let pNeutral = neutralProb;
    pBull = 33.34 + (pBull - 33.34) * decay;
    pBear = 33.34 + (pBear - 33.34) * decay;
    pNeutral = 100 - pBull - pBear;
    pNeutral = clamp(pNeutral + uncertaintyBoost + (isChoppy ? 4 : 0) + (contradiction > 0.72 ? 3 : 0) + (efficiency < 0.2 ? 4 : 0), 5, 60);
    const rem = 100 - pNeutral;
    const bullShare = pBull + pBear > 0 ? pBull / (pBull + pBear) : 0.5;
    pBull = clamp(rem * bullShare, 5, 90);
    pBear = clamp(rem - pBull, 5, 90);
    const sum2 = pBull + pBear + pNeutral;
    pBull = pBull / sum2 * 100;
    pBear = pBear / sum2 * 100;
    pNeutral = pNeutral / sum2 * 100;
    let dir = direction;
    const top = Math.max(pBull, pBear, pNeutral);
    const gap = Math.abs(pBull - pBear);
    if (pNeutral === top || gap < (h <= 2 ? 6 : 10)) dir = "WAIT";
    else dir = pBull > pBear ? "CALL" : "PUT";
    const conf = clamp(Math.round(confidence * decay - (isChoppy ? 8 : 0) - (macroConflict ? 4 : 0) - (contradiction > 0.72 ? 4 : 0)), 15, 95);
    const magnitude = conf >= 68 ? "FORTE" : conf >= 48 ? "MODERADA" : "FRACA";
    const rangeEstimate = Number((baseRange * (h === 1 ? 1 : h === 2 ? 1.25 : h === 3 ? 1.55 : 2.1)).toFixed(6));
    const rationale = [];
    if (dir === "CALL") rationale.push("Score heur\xEDstico de alta supera baixa no horizonte, com base no contexto atual.");
    else if (dir === "PUT") rationale.push("Score heur\xEDstico de baixa supera alta no horizonte, com base no contexto atual.");
    else rationale.push("Sem vantagem heur\xEDstica clara no horizonte (scores pr\xF3ximos ou neutralidade elevada).");
    if (h >= 3) rationale.push("Incerteza aumenta com o horizonte; usar confirma\xE7\xE3o de candles fechados.");
    if (dominance > 0.35 && dir !== "WAIT") rationale.push("Domin\xE2ncia direcional presente no curto prazo.");
    if (reasons.length > 0) rationale.push(reasons[Math.min(2, reasons.length - 1)]);
    const risks = [];
    if (isChoppy) risks.push("Mercado lateral/choppy pode invalidar a proje\xE7\xE3o.");
    if (contradiction > 0.72) risks.push("Sinais contradit\xF3rios entre indicadores.");
    if (macroConflict) risks.push("Conflito entre micro e macro tend\xEAncia.");
    if (efficiency < 0.2) risks.push("Baixa efici\xEAncia direcional (ru\xEDdo alto).");
    if (h >= 3) risks.push("Horizonte maior reduz confiabilidade da estimativa.");
    if (risks.length === 0) risks.push("Mesmo com conflu\xEAncia, eventos externos/ru\xEDdo podem alterar o pr\xF3ximo candle.");
    return {
      horizon: h,
      direction: dir,
      confidence: conf,
      probabilityUp: Number(pBull.toFixed(1)),
      probabilityDown: Number(pBear.toFixed(1)),
      probabilityNeutral: Number(pNeutral.toFixed(1)),
      expectedMagnitude: magnitude,
      rangeEstimate,
      rationale: rationale.slice(0, 4),
      risks: risks.slice(0, 4)
    };
  });
}

// src/lib/engine/confirmation.ts
function getMeta(s) {
  return s?.meta && typeof s.meta === "object" ? s.meta : {};
}
function risk(type, severity, message, code) {
  return { type, severity, message, code };
}
function profileThresholds(profile) {
  switch (profile) {
    case "agressivo":
      return {
        minAgreement: 0.35,
        maxContradictions: 3,
        maxRiskFlags: 6,
        minConfluence: 2,
        minRR: 0.8,
        qualityNoTrade: 15,
        chopAdxMax: 14,
        chopBandwidthMax: 8e-3
      };
    case "moderado":
      return {
        minAgreement: 0.4,
        maxContradictions: 2,
        maxRiskFlags: 5,
        minConfluence: 2,
        minRR: 1,
        qualityNoTrade: 18,
        chopAdxMax: 16,
        chopBandwidthMax: 0.01
      };
    case "conservador":
    default:
      return {
        minAgreement: 0.45,
        maxContradictions: 2,
        maxRiskFlags: 4,
        minConfluence: 3,
        minRR: 1.2,
        qualityNoTrade: 20,
        chopAdxMax: 18,
        chopBandwidthMax: 0.012
      };
  }
}
function analyzeConfirmation(input) {
  const { specialists, candles, extraction, dataIntegrity } = input;
  const riskProfile = input.riskProfile ?? "conservador";
  const th = profileThresholds(riskProfile);
  const evidences = [];
  const missing = [];
  const reasons = [];
  const riskFlags = [];
  const confirmations = [];
  const contradictions = [];
  const riskItems = [];
  const checklist = [];
  const usable = specialists.filter((s) => s.status === "ok" && !["visual", "confirmation", "dataIntegrity"].includes(s.id));
  const calls = usable.filter((s) => s.direction === "CALL");
  const puts = usable.filter((s) => s.direction === "PUT");
  const waits = usable.filter((s) => s.direction === "WAIT");
  evidences.push({ label: "Especialistas utiliz\xE1veis", value: String(usable.length) });
  evidences.push({ label: "CALL / PUT / WAIT", value: `${calls.length} / ${puts.length} / ${waits.length}` });
  evidences.push({ label: "Perfil de risco", value: riskProfile });
  const dominant = calls.length > puts.length ? "CALL" : puts.length > calls.length ? "PUT" : "WAIT";
  const dominantCount = dominant === "CALL" ? calls.length : dominant === "PUT" ? puts.length : 0;
  const oppositeCount = dominant === "CALL" ? puts.length : dominant === "PUT" ? calls.length : Math.max(calls.length, puts.length);
  const agreementRatio = usable.length > 0 ? dominantCount / usable.length : 0;
  if (dominant !== "WAIT") {
    evidences.push({ label: "Dire\xE7\xE3o dominante", value: `${dominant} (${dominantCount}/${usable.length})` });
    evidences.push({ label: "Concord\xE2ncia", value: `${formatNum(agreementRatio * 100, 1)}%` });
  } else {
    evidences.push({ label: "Dire\xE7\xE3o dominante", value: "Sem domin\xE2ncia" });
  }
  if (dataIntegrity.recommendedAction === "NO_TRADE" || dataIntegrity.dataClass === "corrompido" || dataIntegrity.status === "critical") {
    const msg = `Integridade dos dados cr\xEDtica (${dataIntegrity.score}/100, a\xE7\xE3o=${dataIntegrity.recommendedAction}, classe=${dataIntegrity.dataClass}).`;
    riskFlags.push(msg);
    contradictions.push("Dados insuficientes/corrompidos para confirmar qualquer sinal.");
    riskItems.push(risk("RISCO_DADO", "BLOQUEIA", msg, "DATA_INTEGRITY_CRITICAL"));
  } else if (dataIntegrity.status === "warning" || dataIntegrity.recommendedAction === "TRADE_COM_CAUTELA") {
    const msg = `Integridade dos dados com alertas (${dataIntegrity.score}/100, a\xE7\xE3o=${dataIntegrity.recommendedAction}).`;
    riskFlags.push(msg);
    riskItems.push(risk("RISCO_DADO", "ALERTA", msg, "DATA_INTEGRITY_WARNING"));
  } else {
    confirmations.push(`Integridade dos dados aceit\xE1vel (${dataIntegrity.score}/100).`);
  }
  if (dataIntegrity.anomalies?.length) {
    for (const a of dataIntegrity.anomalies.slice(0, 4)) {
      const msg = `Anomalia [${a.severity}] ${a.type}: ${a.detail}`;
      riskFlags.push(msg);
      riskItems.push(risk("RISCO_DADO", a.severity, msg, `ANOMALY_${a.type.toUpperCase()}`));
    }
  }
  const blockedModules = (dataIntegrity.moduleReadiness ?? []).filter((m) => !m.ready);
  if (blockedModules.length > 0) {
    missing.push(...blockedModules.slice(0, 6).map((m) => `M\xF3dulo ${m.module} sem dados m\xEDnimos: ${m.reason}`));
    const msg = `M\xF3dulos sem prontid\xE3o: ${blockedModules.map((m) => m.module).join(", ")}`;
    riskFlags.push(msg);
    riskItems.push(risk("RISCO_DADO", "ALERTA", msg, "MODULES_NOT_READY"));
  }
  if (extraction.qualityScore < 35) {
    const msg = `Qualidade visual baixa (${extraction.qualityScore}%).`;
    riskFlags.push(msg);
    riskItems.push(risk("RISCO_DADO", extraction.qualityScore < th.qualityNoTrade ? "BLOQUEIA" : "ALERTA", msg, "LOW_IMAGE_QUALITY"));
  }
  if (candles.length < 20) {
    const msg = `Amostra curta (${candles.length} candles).`;
    riskFlags.push(msg);
    riskItems.push(risk("RISCO_DADO", candles.length < 12 ? "BLOQUEIA" : "ALERTA", msg, "SHORT_SAMPLE"));
  }
  if (extraction.timeframe === "UNKNOWN") {
    const msg = "Timeframe n\xE3o identificado (expira\xE7\xE3o/entrada devem ser confirmadas manualmente).";
    riskFlags.push(msg);
    riskItems.push(risk("RISCO_EXECUCAO", "ALERTA", msg, "UNKNOWN_TIMEFRAME"));
  }
  if (extraction.marketType === "otc") {
    const msg = "Mercado OTC: maior ru\xEDdo/manipula\xE7\xE3o potencial.";
    riskFlags.push(msg);
    riskItems.push(risk("RISCO_MERCADO", "ALERTA", msg, "OTC_MARKET"));
  }
  const last = candles[candles.length - 1];
  const candleClosed = !last?.possiblyForming;
  if (last?.possiblyForming) {
    const msg = "\xDAltimo candle possivelmente em forma\xE7\xE3o.";
    riskFlags.push(msg);
    contradictions.push("Sinal sem confirma\xE7\xE3o do fechamento do candle atual.");
    riskItems.push(risk("RISCO_EXECUCAO", "ALERTA", msg, "CANDLE_FORMING"));
  } else {
    confirmations.push("\xDAltimo candle aparenta estar fechado (sem flag de forma\xE7\xE3o).");
  }
  if (dominant !== "WAIT" && oppositeCount > 0) {
    const ratioOpp = oppositeCount / Math.max(1, dominantCount);
    if (ratioOpp >= 0.7) {
      const msg = `Alta contradi\xE7\xE3o: ${oppositeCount} especialista(s) contra ${dominantCount} a favor.`;
      contradictions.push(msg);
      riskItems.push(risk("RISCO_CONFLITO", "BLOQUEIA", msg, "HIGH_CONTRADICTION"));
    } else if (ratioOpp >= 0.4) {
      const msg = `Contradi\xE7\xE3o moderada: ${oppositeCount} especialista(s) na dire\xE7\xE3o oposta.`;
      contradictions.push(msg);
      riskItems.push(risk("RISCO_CONFLITO", "ALERTA", msg, "MODERATE_CONTRADICTION"));
    }
  }
  const regime = specialists.find((s) => s.id === "regime");
  const regimeMeta = getMeta(regime);
  const regimeAvoid = input.regimeAvoid ?? !!regimeMeta.avoid;
  const regimeLabel = input.regimeLabel ?? String(regimeMeta.regimeLabel ?? "");
  const adx14 = input.adx14 ?? (typeof regimeMeta.adx14 === "number" ? regimeMeta.adx14 : null);
  if (regime?.status === "ok" && regimeAvoid) {
    const msg = `Regime desfavor\xE1vel: ${String(regimeMeta.avoidReason ?? regimeMeta.regimeLabel ?? "evitar")}.`;
    riskFlags.push(msg);
    riskItems.push(risk("RISCO_MERCADO", "BLOQUEIA", msg, "REGIME_AVOID"));
  } else if (regime?.status === "ok") {
    confirmations.push(`Regime n\xE3o bloqueante (${regimeLabel || "ok"}).`);
  }
  const trend = specialists.find((s) => s.id === "trend");
  const pa = specialists.find((s) => s.id === "priceAction");
  const structure = specialists.find((s) => s.id === "structure");
  if (trend?.status === "ok" && pa?.status === "ok" && trend.direction !== "WAIT" && pa.direction !== "WAIT" && trend.direction !== pa.direction) {
    const msg = `Tend\xEAncia (${trend.direction}) e Price Action (${pa.direction}) em conflito.`;
    contradictions.push(msg);
    riskItems.push(risk("RISCO_CONFLITO", "ALERTA", msg, "TREND_PA_CONFLICT"));
  }
  if (trend?.status === "ok" && structure?.status === "ok" && trend.direction !== "WAIT" && structure.direction !== "WAIT" && trend.direction !== structure.direction) {
    const msg = `Tend\xEAncia (${trend.direction}) e Estrutura (${structure.direction}) em conflito.`;
    contradictions.push(msg);
    riskItems.push(risk("RISCO_CONFLITO", "ALERTA", msg, "TREND_STRUCTURE_CONFLICT"));
  }
  const momentum = specialists.find((s) => s.id === "momentum");
  const mMeta = getMeta(momentum);
  const rsi14 = typeof mMeta.rsi14 === "number" ? mMeta.rsi14 : null;
  const rsi14Prev = typeof mMeta.rsi14Prev === "number" ? mMeta.rsi14Prev : null;
  if (rsi14 !== null) {
    if (rsi14 > 70 && dominant === "CALL" && !(rsi14Prev !== null && rsi14 < rsi14Prev)) {
      const msg = "RSI em sobrecompra sem confirma\xE7\xE3o de queda; CALL pode estar atrasado.";
      riskFlags.push(msg);
      riskItems.push(risk("RISCO_MERCADO", "ALERTA", msg, "RSI_OVERBOUGHT_NO_TURN"));
    }
    if (rsi14 < 30 && dominant === "PUT" && !(rsi14Prev !== null && rsi14 > rsi14Prev)) {
      const msg = "RSI em sobrevenda sem confirma\xE7\xE3o de alta; PUT pode estar atrasado.";
      riskFlags.push(msg);
      riskItems.push(risk("RISCO_MERCADO", "ALERTA", msg, "RSI_OVERSOLD_NO_TURN"));
    }
  }
  const boll = specialists.find((s) => s.id === "bollinger");
  const bMeta = getMeta(boll);
  const touchedUpper = !!bMeta.touchedUpper;
  const touchedLower = !!bMeta.touchedLower;
  const upperRejection = !!bMeta.upperRejection;
  const lowerRejection = !!bMeta.lowerRejection;
  if (dominant === "CALL" && touchedUpper && !lowerRejection) {
    const msg = "Pre\xE7o tocou banda superior; CALL sem rejei\xE7\xE3o inferior/retorno claro.";
    riskFlags.push(msg);
    riskItems.push(risk("RISCO_MERCADO", "ALERTA", msg, "UPPER_TOUCH_NO_REJECTION"));
  }
  if (dominant === "PUT" && touchedLower && !upperRejection) {
    const msg = "Pre\xE7o tocou banda inferior; PUT sem rejei\xE7\xE3o superior/retorno claro.";
    riskFlags.push(msg);
    riskItems.push(risk("RISCO_MERCADO", "ALERTA", msg, "LOWER_TOUCH_NO_REJECTION"));
  }
  const paMeta = getMeta(pa);
  const patterns = Array.isArray(paMeta.patterns) ? paMeta.patterns : [];
  const directionalPatterns = patterns.filter((p) => p?.direction === dominant && dominant !== "WAIT");
  const confirmedDirectional = directionalPatterns.filter((p) => p?.confirmed);
  if (dominant !== "WAIT" && directionalPatterns.length > 0 && confirmedDirectional.length === 0) {
    const msg = `Padr\xF5es de ${dominant} detectados, mas sem confirma\xE7\xE3o forte.`;
    riskFlags.push(msg);
    riskItems.push(risk("RISCO_CONFLITO", "ALERTA", msg, "PA_UNCONFIRMED"));
  }
  if (confirmedDirectional.length > 0) confirmations.push(`Price Action com ${confirmedDirectional.length} padr\xE3o(\xF5es) confirmado(s) a favor de ${dominant}.`);
  if (trend?.status === "ok" && trend.direction === dominant && dominant !== "WAIT") {
    confirmations.push(`Tend\xEAncia alinhada com ${dominant}.`);
  }
  if (structure?.status === "ok" && structure.direction === dominant && dominant !== "WAIT") {
    confirmations.push(`Estrutura alinhada com ${dominant}.`);
  }
  const next = specialists.find((s) => s.id === "nextCandle");
  if (next?.status === "ok" && dominant !== "WAIT" && next.direction !== "WAIT" && next.direction !== dominant) {
    const msg = `Pr\xF3ximo candle projetado (${next.direction}) diverge da dire\xE7\xE3o dominante (${dominant}).`;
    contradictions.push(msg);
    riskItems.push(risk("RISCO_CONFLITO", "ALERTA", msg, "NEXT_CANDLE_DIVERGENCE"));
  } else if (next?.status === "ok" && dominant !== "WAIT" && next.direction === dominant) {
    confirmations.push(`Proje\xE7\xE3o do pr\xF3ximo candle concorda com ${dominant}.`);
  }
  const tMeta = getMeta(trend);
  const distEma20Pct = typeof tMeta.distEma20Pct === "number" ? tMeta.distEma20Pct : null;
  if (distEma20Pct !== null) {
    if (dominant === "CALL" && distEma20Pct > 1.5) {
      const msg = "Pre\xE7o esticado acima da EMA 20 (risco de corre\xE7\xE3o).";
      riskFlags.push(msg);
      riskItems.push(risk("RISCO_MERCADO", "ALERTA", msg, "OVEREXTENDED_UP"));
    }
    if (dominant === "PUT" && distEma20Pct < -1.5) {
      const msg = "Pre\xE7o esticado abaixo da EMA 20 (risco de corre\xE7\xE3o).";
      riskFlags.push(msg);
      riskItems.push(risk("RISCO_MERCADO", "ALERTA", msg, "OVEREXTENDED_DOWN"));
    }
  }
  const bbPercentB = input.bbPercentB ?? (typeof bMeta.percentB === "number" ? bMeta.percentB : null);
  const bbBandwidth = input.bbBandwidth ?? (typeof bMeta.bandwidth === "number" ? bMeta.bandwidth : null);
  const hasClearTrigger = input.hasClearTrigger ?? (confirmedDirectional.length > 0 || dominant !== "WAIT" && agreementRatio >= 0.55);
  const inMiddleRange = bbPercentB !== null && bbPercentB >= 0.4 && bbPercentB <= 0.6;
  const lowAdx = adx14 !== null && adx14 < th.chopAdxMax;
  const narrowBands = bbBandwidth !== null && bbBandwidth < th.chopBandwidthMax;
  const noTradeZone = inMiddleRange && lowAdx && narrowBands && !hasClearTrigger;
  if (noTradeZone) {
    const msg = `No-trade zone detectada: pre\xE7o no meio da faixa (BB%B ${bbPercentB !== null ? formatNum(bbPercentB, 2) : "N/D"}), ADX baixo (${adx14 !== null ? formatNum(adx14, 1) : "N/D"}), bandas estreitas (${bbBandwidth !== null ? formatNum(bbBandwidth, 4) : "N/D"}) e sem gatilho claro.`;
    riskFlags.push(msg);
    contradictions.push("Condi\xE7\xE3o de n\xE3o-opera\xE7\xE3o: mercado sem borda estat\xEDstica clara.");
    riskItems.push(risk("RISCO_MERCADO", "BLOQUEIA", msg, "NO_TRADE_ZONE"));
  }
  const rr = typeof input.riskRewardRatio === "number" ? input.riskRewardRatio : null;
  const rrOk = rr === null ? null : rr >= th.minRR;
  const confluenceOk = dominantCount >= th.minConfluence && agreementRatio >= th.minAgreement;
  const noCriticalConflict = !riskItems.some((r) => r.type === "RISCO_CONFLITO" && r.severity === "BLOQUEIA") && !(dominant !== "WAIT" && oppositeCount >= Math.max(2, dominantCount));
  const regimeOk = !regimeAvoid;
  const checklistItems = [
    { id: "candle_closed", label: "Candle fechado (n\xE3o em forma\xE7\xE3o)", ok: candleClosed, detail: candleClosed ? "\xDAltimo candle n\xE3o marcado como em forma\xE7\xE3o." : "\xDAltimo candle possivelmente em forma\xE7\xE3o.", critical: true },
    { id: "regime_ok", label: "Regime de mercado favor\xE1vel", ok: regimeOk, detail: regimeOk ? `Regime ok (${regimeLabel || "n\xE3o bloqueante"}).` : `Regime desfavor\xE1vel (${regimeLabel || "bloqueado"}).`, critical: true },
    { id: "no_critical_conflict", label: "Sem conflito cr\xEDtico entre especialistas", ok: noCriticalConflict, detail: noCriticalConflict ? "Sem conflito cr\xEDtico detectado." : "Conflito cr\xEDtico/domin\xE2ncia fraca detectado.", critical: true },
    { id: "rr_min", label: `Risco/Retorno m\xEDnimo (${th.minRR.toFixed(2)})`, ok: rrOk === null ? false : rrOk, detail: rr === null ? "R/R n\xE3o dispon\xEDvel (marcado como n\xE3o confirmado)." : `R/R estimado ${formatNum(rr, 2)} ${rrOk ? ">= " : "< "}${th.minRR.toFixed(2)}.`, critical: false },
    { id: "confluence_min", label: `Conflu\xEAncia m\xEDnima (${th.minConfluence} especialistas / ${(th.minAgreement * 100).toFixed(0)}%)`, ok: confluenceOk, detail: `Dominante ${dominant} com ${dominantCount}/${usable.length} (${formatNum(agreementRatio * 100, 1)}%).`, critical: true },
    { id: "no_trade_zone", label: "Fora de zona de n\xE3o-opera\xE7\xE3o", ok: !noTradeZone, detail: noTradeZone ? "Pre\xE7o no meio + ADX baixo + bandas estreitas + sem gatilho." : "Sem no-trade zone detectada.", critical: true }
  ];
  checklist.push(...checklistItems);
  const confirmationScore = clamp(Math.round(confirmations.length * 10 - contradictions.length * 12 - riskFlags.length * 6 + agreementRatio * 35), 0, 100);
  let verdict = "OK";
  if (dataIntegrity.recommendedAction === "NO_TRADE" || dataIntegrity.dataClass === "corrompido" || dataIntegrity.status === "critical" || extraction.qualityScore < th.qualityNoTrade || candles.length < 5 || noTradeZone) {
    verdict = "NO_TRADE";
  } else if (contradictions.length >= th.maxContradictions || riskFlags.length >= th.maxRiskFlags || dominant !== "WAIT" && agreementRatio < th.minAgreement || !candleClosed || !noCriticalConflict) {
    verdict = "WAIT_CONFIRMATION";
  } else if (dominant === "WAIT") {
    verdict = "WAIT_CONFIRMATION";
  }
  if (verdict === "NO_TRADE") reasons.push("Condi\xE7\xF5es de dados/contexto insuficientes: N\xC3O OPERAR.");
  else if (verdict === "WAIT_CONFIRMATION") reasons.push("Existem confirma\xE7\xF5es insuficientes ou conflitos relevantes: AGUARDAR CONFIRMA\xC7\xC3O.");
  else reasons.push("Conflu\xEAncia e confirma\xE7\xF5es m\xEDnimas atendidas (ainda sem garantia de resultado).");
  evidences.push({ label: "Confirma\xE7\xF5es", value: String(confirmations.length) });
  evidences.push({ label: "Contradi\xE7\xF5es", value: String(contradictions.length) });
  evidences.push({ label: "Alertas de risco", value: String(riskFlags.length) });
  evidences.push({ label: "Score de confirma\xE7\xE3o", value: `${confirmationScore}/100` });
  evidences.push({ label: "Veredito", value: verdict });
  evidences.push({ label: "Integridade (a\xE7\xE3o)", value: dataIntegrity.recommendedAction });
  evidences.push({ label: "Classe dos dados", value: dataIntegrity.dataClass });
  evidences.push({ label: "No-trade zone", value: noTradeZone ? "SIM" : "N\xC3O" });
  for (const c of confirmations.slice(0, 8)) reasons.push(`Confirma\xE7\xE3o: ${c}`);
  for (const c of contradictions.slice(0, 8)) reasons.push(`Contradi\xE7\xE3o: ${c}`);
  for (const r of riskFlags.slice(0, 10)) reasons.push(`Risco: ${r}`);
  const dataQuality = clamp(Math.round(dataIntegrity.score * 0.5 + extraction.qualityScore * 0.3 + Math.min(candles.length, 80) / 80 * 20), 0, 100);
  const sovereign = verdict === "NO_TRADE" || verdict === "WAIT_CONFIRMATION";
  return {
    id: "confirmation",
    name: "IA 06 - Confirma\xE7\xE3o & Risco",
    role: "Valida conflu\xEAncia, contradi\xE7\xF5es, riscos e no-trade zone (veredito soberano)",
    status: "ok",
    direction: "WAIT",
    technicalConfidence: confirmationScore,
    dataQuality,
    evidences,
    missing,
    justification: reasons.join(" "),
    meta: {
      verdict,
      dominant,
      confirmationScore,
      confirmations,
      contradictions,
      riskFlags,
      agreementRatio,
      riskProfile,
      thresholds: th,
      checklist,
      riskItems,
      noTradeZone,
      candleClosed,
      sovereign,
      // 18.1: sinal explícito para camadas posteriores
      blocksExecution: sovereign
    }
  };
}

// src/lib/engine/consensus.ts
function getModeConfig(mode) {
  switch (mode) {
    case "agressivo":
      return { mode, minFamilies: 2, minQuality: 42, minGap: 0.4, minRR: 0.8, maxOppositeRatio: 0.85, minSupportCountBase: 2 };
    case "moderado":
      return { mode, minFamilies: 3, minQuality: 48, minGap: 0.55, minRR: 1, maxOppositeRatio: 0.75, minSupportCountBase: 2 };
    case "conservador":
    default:
      return { mode: "conservador", minFamilies: 3, minQuality: 55, minGap: 0.75, minRR: 1.2, maxOppositeRatio: 0.65, minSupportCountBase: 2 };
  }
}
function dirToSignal(direction) {
  if (direction === "CALL") return "BUY";
  if (direction === "PUT") return "SELL";
  return "HOLD";
}
function get(name, specialists) {
  return specialists.find((s) => s.id === name);
}
function getMeta2(meta) {
  if (!meta || typeof meta !== "object") return {};
  return meta;
}
function addFactor(factors, factor) {
  factors.push(factor);
}
function weightFor(r, opts) {
  const base = {
    trend: 1.2,
    momentum: 1,
    bollinger: 0.9,
    priceAction: 1.25,
    structure: 1,
    regime: 0.7,
    ml: 0.7,
    smolvlm: 0.35,
    chronos: 0.35,
    visual: 0.25,
    macd: 1.15,
    stochastic: 1.1,
    scalper: 1.25,
    master: 1.6,
    advancedMomentum: 1.1,
    volumeFlow: 1,
    externalAi: 1.3,
    nextCandle: 1.35,
    confirmation: 0,
    dataIntegrity: 0
  };
  let b = base[r.id] ?? 0.5;
  if (r.id === "macd") {
    const tf = opts?.timeframe ?? "UNKNOWN";
    const strongTrend = typeof opts?.adx14 === "number" && opts.adx14 >= 25 && !opts?.regimeAvoid;
    const chop = !!opts?.regimeChopStrong || !!opts?.regimeAvoid;
    if (tf === "M1") b *= 0.75;
    else if (tf === "M5") b *= strongTrend ? 1.1 : 0.95;
    else b *= 0.9;
    if (chop) b *= 0.8;
    if (strongTrend && (tf === "M5" || tf === "M15")) b *= 1.05;
  }
  if (r.id === "stochastic") {
    const strongTrend = typeof opts?.adx14 === "number" && opts.adx14 >= 28;
    const chop = !!opts?.regimeChopStrong;
    if (strongTrend) b *= 0.75;
    if (chop) b *= 0.85;
  }
  if (r.id === "volumeFlow") {
    const inconclusive = !!r.meta?.inconclusiveProxy;
    if (inconclusive) b *= 0.6;
  }
  const qualityFactor = clamp(r.dataQuality / 100, 0.25, 1);
  const confFactor = clamp(r.technicalConfidence / 100, 0.2, 1);
  if (r.status !== "ok") return 0;
  let w = b * qualityFactor * (0.55 + confFactor * 0.45);
  if (r.id === "trend" && opts?.trendPenaltyFactor != null) {
    w *= clamp(opts.trendPenaltyFactor, 0.2, 1);
  }
  if (r.id === "priceAction" && opts?.paCapFactor != null) {
    w *= clamp(opts.paCapFactor, 0.2, 1);
  }
  return w;
}
function familyOf(specialistId) {
  switch (specialistId) {
    case "trend":
      return "trend";
    case "momentum":
    case "macd":
    case "stochastic":
    case "advancedMomentum":
    case "scalper":
      return "momentum";
    case "bollinger":
      return "volatility";
    case "structure":
      return "structure";
    case "priceAction":
      return "priceAction";
    case "volumeFlow":
      return "flow";
    case "regime":
      return "regime";
    case "confirmation":
      return "confirmation";
    // nextCandle/externalAi/ml/smolvlm/chronos/master/visual/dataIntegrity: não contam como família independente de confluência
    default:
      return null;
  }
}
function computeRR(direction, price, support, resistance) {
  if (price === null || support === null || resistance === null) return null;
  if (direction === "CALL") {
    const reward = resistance - price;
    const risk2 = price - support;
    if (risk2 <= 0 || reward <= 0) return null;
    return reward / risk2;
  }
  if (direction === "PUT") {
    const reward = price - support;
    const risk2 = resistance - price;
    if (risk2 <= 0 || reward <= 0) return null;
    return reward / risk2;
  }
  return null;
}
function formatRR(rr) {
  if (rr === null || !Number.isFinite(rr)) return "N/D";
  return `1:${formatNum(rr, 2)}`;
}
function unique(arr) {
  return Array.from(new Set(arr));
}
function mean(values) {
  if (values.length === 0) return 0;
  return values.reduce((a, b) => a + b, 0) / values.length;
}
function isFiniteNumber(v) {
  return typeof v === "number" && Number.isFinite(v);
}
function buildConsensus(input) {
  const { extraction, specialists, candles } = input;
  const modeConfig = getModeConfig(input.riskProfile ?? "conservador");
  const blockReasons = [];
  const reasons = [];
  const conflicts = [];
  if (!extraction.ok || extraction.candles.length < 5) {
    blockReasons.push("Imagem/gr\xE1fico insuficiente: n\xE3o foi poss\xEDvel extrair candles suficientes para an\xE1lise confi\xE1vel.");
  }
  if (extraction.qualityScore < 20) {
    blockReasons.push(`Qualidade da imagem muito baixa (${extraction.qualityScore}%).`);
  }
  const softWarnings = [];
  if (extraction.qualityScore < 35) softWarnings.push(`Qualidade da imagem baixa (${extraction.qualityScore}%).`);
  if (extraction.candles.length < 20) softWarnings.push(`Poucos candles detectados (${extraction.candles.length}) - an\xE1lise com menor confirma\xE7\xE3o hist\xF3rica.`);
  if (extraction.marketType === "otc") softWarnings.push("Mercado OTC: maior imprevisibilidade/manipula\xE7\xE3o poss\xEDvel. Operar com cautela redobrada.");
  if (extraction.timeframe === "UNKNOWN") softWarnings.push("Timeframe n\xE3o identificado automaticamente; confirme o tempo gr\xE1fico antes de executar.");
  const lastCandle = candles[candles.length - 1];
  if (lastCandle?.possiblyForming) {
    softWarnings.push("\xDAltimo candle possivelmente em forma\xE7\xE3o; priorize confirma\xE7\xE3o no fechamento.");
  }
  const trend = get("trend", specialists);
  const momentum = get("momentum", specialists);
  const boll = get("bollinger", specialists);
  const pa = get("priceAction", specialists);
  const structure = get("structure", specialists);
  const regime = get("regime", specialists);
  const ml = get("ml", specialists);
  const macdSpec = get("macd", specialists);
  const stochSpec = get("stochastic", specialists);
  const scalperSpec = get("scalper", specialists);
  const masterSpec = get("master", specialists);
  const advSpec = get("advancedMomentum", specialists);
  const flowSpec = get("volumeFlow", specialists);
  const externalSpec = get("externalAi", specialists);
  const nextCandleSpec = get("nextCandle", specialists);
  const confirmationSpec = get("confirmation", specialists);
  const dataIntegritySpec = get("dataIntegrity", specialists);
  const dataIntegrityMeta = getMeta2(dataIntegritySpec?.meta);
  const integrityReport = dataIntegrityMeta.report || null;
  const integrityAction = String(integrityReport?.recommendedAction ?? "");
  const integrityDataClass = String(integrityReport?.dataClass ?? "");
  if (integrityAction === "NO_TRADE" || integrityDataClass === "corrompido") {
    blockReasons.push(`Integridade dos dados bloqueou opera\xE7\xE3o (${integrityAction || "NO_TRADE"} / ${integrityDataClass || "corrompido"}).`);
  }
  const essentialOk = [trend, momentum, boll, pa, structure, regime, macdSpec, stochSpec, scalperSpec, masterSpec, advSpec, flowSpec, nextCandleSpec].filter((s) => s && s.status === "ok").length;
  if (essentialOk < 3) {
    blockReasons.push("Especialistas essenciais insuficientes com dados v\xE1lidos para formar consenso.");
  }
  const regimeMeta = getMeta2(regime?.meta);
  const regimeAvoid = !!regimeMeta?.avoid;
  const regimeLabel = String(regimeMeta?.regimeLabel ?? "");
  const regimeChopStrong = !!regimeMeta?.chopStrong || /lateral|chop|consolida|baixa volatilidade/i.test(regimeLabel);
  const regimeEfficiency = isFiniteNumber(regimeMeta?.efficiency) ? regimeMeta.efficiency : isFiniteNumber(regimeMeta?.directionalEfficiency) ? regimeMeta.directionalEfficiency : null;
  const regimeAlternations = isFiniteNumber(regimeMeta?.alternations) ? regimeMeta.alternations : null;
  const adx14 = isFiniteNumber(regimeMeta?.adx14) ? regimeMeta.adx14 : null;
  const regimeSlopeNorm = isFiniteNumber(regimeMeta?.slopeNorm) ? regimeMeta.slopeNorm : null;
  const regimeAtrPct = isFiniteNumber(regimeMeta?.atrPct) ? regimeMeta.atrPct : null;
  const regimeZScore = isFiniteNumber(regimeMeta?.priceZScore) ? regimeMeta.priceZScore : null;
  const regimeExtremeZ = !!regimeMeta?.extremeZ || regimeZScore !== null && Math.abs(regimeZScore) >= 2.2;
  const microTrendInMacroRange = !!regimeMeta?.microTrendInMacroRange;
  const regimeTransition = typeof regimeMeta?.regimeTransition === "string" ? regimeMeta.regimeTransition : null;
  if (regimeAvoid) {
    softWarnings.push(`Regime desfavor\xE1vel: ${String(regimeMeta?.avoidReason ?? regimeMeta?.regimeLabel ?? "condi\xE7\xE3o de mercado n\xE3o ideal")}.`);
  }
  if (microTrendInMacroRange) {
    softWarnings.push(`Microtend\xEAncia dentro de macro lateral (${String(regimeMeta?.microTrendDirection ?? "N/D")}): risco maior, exigir confirma\xE7\xE3o extra.`);
  }
  if (regimeTransition && regimeTransition !== "STABLE") {
    softWarnings.push(`Transi\xE7\xE3o de regime: ${regimeTransition}.`);
  }
  const structureMeta = getMeta2(structure?.meta);
  const structureRangeDetected = !!structureMeta?.rangeDetected;
  const structureLabelMeta = typeof structureMeta?.structureLabel === "string" ? structureMeta.structureLabel : null;
  const structureAmbiguousRange = !structureRangeDetected && structureLabelMeta === "RANGE";
  if (structureRangeDetected) {
    softWarnings.push(`Estrutura em RANGE/consolida\xE7\xE3o (${structureLabelMeta ?? "RANGE"}): priorizar WAIT ou rea\xE7\xE3o nos limites com confirma\xE7\xE3o.`);
  } else if (structureAmbiguousRange) {
    softWarnings.push(`Estrutura amb\xEDgua (RANGE sem caixa confirmada): reduzir convic\xE7\xE3o e exigir confirma\xE7\xE3o extra.`);
  }
  const regimeIsRangeOrChop = regimeChopStrong || structureRangeDetected || /lateral|range|chop|consolida/i.test(regimeLabel);
  const adxLow = adx14 !== null ? adx14 < 20 : false;
  const efficiencyLow = regimeEfficiency !== null ? regimeEfficiency < 0.25 : false;
  const alternationHigh = regimeAlternations !== null ? regimeAlternations >= 3 : false;
  const hardChopBlock = regimeIsRangeOrChop && (adxLow || efficiencyLow || alternationHigh);
  if (hardChopBlock) {
    const chopReasons = [];
    if (adxLow) chopReasons.push(`ADX baixo (${formatNum(adx14, 1)})`);
    if (efficiencyLow) chopReasons.push(`efici\xEAncia direcional baixa (${formatNum(regimeEfficiency * 100, 1)}%)`);
    if (alternationHigh) chopReasons.push(`altern\xE2ncia alta (${regimeAlternations})`);
    if (chopReasons.length === 0) chopReasons.push("condi\xE7\xE3o de chop/range detectada");
    blockReasons.push(`Bloqueio P0 (range/chop): regime ${regimeLabel || "range/chop"} com ${chopReasons.join(" + ")}. WAIT/NO_TRADE.`);
  }
  const trendMetaEarly = getMeta2(trend?.meta);
  const trendRegimePenaltyFromTrend = typeof trendMetaEarly?.regimePenaltyFactor === "number" ? trendMetaEarly.regimePenaltyFactor : null;
  const isRegimeChoppyOrRange = regimeChopStrong || regimeAvoid || regimeIsRangeOrChop;
  const trendPenaltyFactor = regimeChopStrong ? Math.min(0.45, trendRegimePenaltyFromTrend ?? 0.45) : isRegimeChoppyOrRange ? Math.min(0.65, trendRegimePenaltyFromTrend ?? 0.65) : 1;
  const paMetaEarly = getMeta2(pa?.meta);
  const paRawBull = isFiniteNumber(paMetaEarly?.rawBullPoints) ? paMetaEarly.rawBullPoints : null;
  const paRawBear = isFiniteNumber(paMetaEarly?.rawBearPoints) ? paMetaEarly.rawBearPoints : null;
  const paBull = isFiniteNumber(paMetaEarly?.bullPoints) ? paMetaEarly.bullPoints : null;
  const paBear = isFiniteNumber(paMetaEarly?.bearPoints) ? paMetaEarly.bearPoints : null;
  const paRawMax = Math.max(paRawBull ?? 0, paRawBear ?? 0);
  const paCappedMax = Math.max(paBull ?? 0, paBear ?? 0);
  const paCapFactor = paRawMax > 0 ? clamp((paCappedMax > 0 ? paCappedMax : 2.5) / paRawMax, 0.2, 1) : 1;
  const evaluable = specialists.filter((s) => s.status === "ok" && !["visual", "confirmation", "dataIntegrity", "master"].includes(s.id));
  const macroTrend = trendMetaEarly?.macroTrend || null;
  const microTrend = trendMetaEarly?.microTrend || null;
  const macroDir = macroTrend?.direction;
  const microDir = microTrend?.direction;
  const macroMicroConflict = !!(macroDir && microDir && macroDir !== "WAIT" && microDir !== "WAIT" && macroDir !== microDir);
  const macroMicroAligned = !!(macroDir && microDir && macroDir !== "WAIT" && macroDir === microDir);
  let trendPenaltyFinal = trendPenaltyFactor;
  if (macroMicroConflict) {
    trendPenaltyFinal = Math.min(trendPenaltyFinal, 0.7);
    reasons.push(`Tend\xEAncia macro (${macroDir}) x micro (${microDir}) em conflito: peso da tend\xEAncia reduzido no consenso.`);
  } else if (macroMicroAligned) {
    reasons.push(`Tend\xEAncia macro/micro alinhadas (${macroDir}).`);
  } else {
    reasons.push(`Tend\xEAncia macro/micro sem alinhamento forte (macro=${macroDir ?? "N/D"}, micro=${microDir ?? "N/D"}).`);
  }
  const weightCtx = { trendPenaltyFactor: trendPenaltyFinal, paCapFactor, timeframe: extraction.timeframe, regimeLabel, regimeAvoid, regimeChopStrong, adx14 };
  if (trendPenaltyFinal < 1) {
    reasons.push(`Peso da tend\xEAncia reduzido no consenso (fator ${formatNum(trendPenaltyFinal, 2)})${isRegimeChoppyOrRange ? " por regime lateral/choppy" : ""}${macroMicroConflict ? " + conflito macro/micro" : ""}.`);
  }
  if (paCapFactor < 1) {
    reasons.push(`Contribui\xE7\xE3o de Price Action limitada no consenso (fator ${formatNum(paCapFactor, 2)}; teto de fam\xEDlia aplicado).`);
  }
  const callVotes = evaluable.filter((s) => s.direction === "CALL");
  const putVotes = evaluable.filter((s) => s.direction === "PUT");
  const waitVotes = evaluable.filter((s) => s.direction === "WAIT");
  function scoreDirectionByFamily(dir) {
    let score = 0;
    const localSeen = {};
    for (const s of evaluable) {
      const fid = familyOf(s.id) || s.id;
      const seen = localSeen[fid] ?? 0;
      const redundancyFactor = seen === 0 ? 1 : seen === 1 ? 0.55 : seen === 2 ? 0.35 : 0.2;
      localSeen[fid] = seen + 1;
      const w = weightFor(s, weightCtx) * redundancyFactor;
      if (s.direction === dir) score += w;
      else if (s.direction === "WAIT") score += w * 0.1;
      else score -= w * 0.18;
    }
    const seenConf = {};
    for (const s of evaluable) {
      const fid = familyOf(s.id) || s.id;
      const seen = seenConf[fid] ?? 0;
      seenConf[fid] = seen + 1;
      const red = seen === 0 ? 1 : seen === 1 ? 0.5 : 0.25;
      if (s.direction === dir) score += s.technicalConfidence / 100 * 0.45 * red;
      else if (s.direction !== "WAIT") score -= s.technicalConfidence / 100 * 0.08 * red;
    }
    return score;
  }
  const callScore = scoreDirectionByFamily("CALL");
  const putScore = scoreDirectionByFamily("PUT");
  let direction = "WAIT";
  if (callScore > putScore + 0.35) direction = "CALL";
  else if (putScore > callScore + 0.35) direction = "PUT";
  let supportScore = 0;
  let opposeScore = 0;
  let neutralScore = 0;
  for (const s of callVotes) {
    if (direction === "CALL") supportScore += weightFor(s, weightCtx);
    else if (direction === "PUT") opposeScore += weightFor(s, weightCtx);
  }
  for (const s of putVotes) {
    if (direction === "PUT") supportScore += weightFor(s, weightCtx);
    else if (direction === "CALL") opposeScore += weightFor(s, weightCtx);
  }
  for (const s of waitVotes) neutralScore += weightFor(s, weightCtx);
  const dominantCount = direction === "CALL" ? callVotes.length : direction === "PUT" ? putVotes.length : 0;
  const oppositeCount = direction === "CALL" ? putVotes.length : direction === "PUT" ? callVotes.length : 0;
  if (oppositeCount > 0 && dominantCount > 0) {
    conflicts.push(`Conflito direcional: ${callVotes.length} especialista(s) apontam CALL, ${putVotes.length} apontam PUT, ${waitVotes.length} aguardam.`);
  }
  const supportingIds = evaluable.filter((s) => s.direction === direction && direction !== "WAIT").map((s) => s.id);
  const hasTrend = supportingIds.includes("trend");
  const hasMomentum = supportingIds.includes("momentum");
  const hasBB = supportingIds.includes("bollinger");
  const hasPA = supportingIds.includes("priceAction");
  const hasStructure = supportingIds.includes("structure");
  const hasMacd = supportingIds.includes("macd");
  const hasStoch = supportingIds.includes("stochastic");
  const hasScalper = supportingIds.includes("scalper");
  const hasAdv = supportingIds.includes("advancedMomentum");
  const hasFlow = supportingIds.includes("volumeFlow");
  const hasExternal = supportingIds.includes("externalAi");
  const hasNextCandle = supportingIds.includes("nextCandle");
  const hasTrendFam = hasTrend;
  const hasMomentumFam = hasMomentum || hasAdv || hasMacd || hasStoch || hasScalper;
  const hasVolBBFam = hasBB;
  const hasStructureFam = hasStructure;
  const hasPAFam = hasPA;
  const hasFlowFam = hasFlow;
  const hasRegimeFam = supportingIds.includes("regime") && direction !== "WAIT" && !regimeAvoid;
  const hasConfFam = confirmationSpec?.status === "ok" && confirmationSpec.direction === direction && direction !== "WAIT";
  const familiesSupporting = [];
  if (hasTrendFam) familiesSupporting.push("trend");
  if (hasMomentumFam) familiesSupporting.push("momentum");
  if (hasVolBBFam) familiesSupporting.push("volatility");
  if (hasStructureFam) familiesSupporting.push("structure");
  if (hasPAFam) familiesSupporting.push("priceAction");
  if (hasFlowFam) familiesSupporting.push("flow");
  if (hasRegimeFam) familiesSupporting.push("regime");
  if (hasConfFam) familiesSupporting.push("confirmation");
  const familyCount = familiesSupporting.length;
  const independentSupportCount = familyCount;
  const trendMeta = getMeta2(trend?.meta);
  const momMeta = getMeta2(momentum?.meta);
  const bbMeta = getMeta2(boll?.meta);
  const paMeta = getMeta2(pa?.meta);
  const masterMeta = getMeta2(masterSpec?.meta);
  const ema20 = isFiniteNumber(trendMeta.ema20) ? trendMeta.ema20 : null;
  const ema50 = isFiniteNumber(trendMeta.ema50) ? trendMeta.ema50 : null;
  const rsi14 = isFiniteNumber(momMeta.rsi14) ? momMeta.rsi14 : null;
  const rsi14Prev = isFiniteNumber(momMeta.rsi14Prev) ? momMeta.rsi14Prev : null;
  const price = candles[candles.length - 1]?.close ?? null;
  const callTrendOk = price !== null && ema20 !== null && ema50 !== null ? price > ema20 && ema20 >= ema50 * 0.999 : false;
  const putTrendOk = price !== null && ema20 !== null && ema50 !== null ? price < ema20 && ema20 <= ema50 * 1.001 : false;
  const callMomentumOk = rsi14 !== null && rsi14Prev !== null ? rsi14 > rsi14Prev && rsi14 < 72 && rsi14 > 28 : false;
  const putMomentumOk = rsi14 !== null && rsi14Prev !== null ? rsi14 < rsi14Prev && rsi14 > 28 && rsi14 < 72 : false;
  const lastClose = candles[candles.length - 1]?.close ?? null;
  const bbLower = isFiniteNumber(bbMeta.lower) ? bbMeta.lower : null;
  const bbUpper = isFiniteNumber(bbMeta.upper) ? bbMeta.upper : null;
  const bbPercentB = isFiniteNumber(bbMeta.percentB) ? bbMeta.percentB : null;
  const bbBandwidth = isFiniteNumber(bbMeta.bandwidth) ? bbMeta.bandwidth : null;
  const callBBok = !!bbMeta.lowerRejection || !!bbMeta.touchedLower && lastClose !== null && bbLower !== null && lastClose >= bbLower || bbPercentB !== null && bbPercentB <= 0.25;
  const putBBok = !!bbMeta.upperRejection || !!bbMeta.touchedUpper && lastClose !== null && bbUpper !== null && lastClose <= bbUpper || bbPercentB !== null && bbPercentB >= 0.75;
  const paPatterns = Array.isArray(paMeta.patterns) ? paMeta.patterns : [];
  const callPAok = paPatterns.some((p) => p.direction === "CALL");
  const putPAok = paPatterns.some((p) => p.direction === "PUT");
  const callPAConfirmed = paPatterns.some((p) => p.direction === "CALL" && p.confirmed);
  const putPAConfirmed = paPatterns.some((p) => p.direction === "PUT" && p.confirmed);
  const macdBull = macdSpec?.direction === "CALL";
  const macdBear = macdSpec?.direction === "PUT";
  const stochBull = stochSpec?.direction === "CALL";
  const stochBear = stochSpec?.direction === "PUT";
  const scalperBull = scalperSpec?.direction === "CALL";
  const scalperBear = scalperSpec?.direction === "PUT";
  const advBull = advSpec?.direction === "CALL";
  const advBear = advSpec?.direction === "PUT";
  const flowBull = flowSpec?.direction === "CALL";
  const flowBear = flowSpec?.direction === "PUT";
  const externalBull = externalSpec?.direction === "CALL";
  const externalBear = externalSpec?.direction === "PUT";
  const nextBull = nextCandleSpec?.direction === "CALL";
  const nextBear = nextCandleSpec?.direction === "PUT";
  const nextMeta = getMeta2(nextCandleSpec?.meta);
  const nextConf = isFiniteNumber(nextMeta?.nextCandleConfidence) ? nextMeta.nextCandleConfidence : nextCandleSpec?.technicalConfidence ?? 0;
  const nextStrongBull = nextBull && nextConf >= 60;
  const nextStrongBear = nextBear && nextConf >= 60;
  const prevCandle = candles.length >= 2 ? candles[candles.length - 2] : null;
  const avgBody = mean(candles.slice(-20).map((c) => c.body));
  const avgRange = mean(candles.slice(-20).map((c) => c.range));
  const lastRange = lastCandle?.range ?? 0;
  const lastBody = lastCandle?.body ?? 0;
  const isExpansion = avgRange > 0 ? lastRange > avgRange * 1.25 : false;
  const isStrongBody = avgBody > 0 ? lastBody > avgBody * 1.1 : lastBody > 0;
  const closedOutsideUpper = lastClose !== null && input.resistance !== null && lastClose > input.resistance;
  const closedOutsideLower = lastClose !== null && input.support !== null && lastClose < input.support;
  const returnedInsideUpper = lastClose !== null && input.resistance !== null && prevCandle !== null ? prevCandle.close > input.resistance && lastClose <= input.resistance : false;
  const returnedInsideLower = lastClose !== null && input.support !== null && prevCandle !== null ? prevCandle.close < input.support && lastClose >= input.support : false;
  const fakeoutDetected = !!structureMeta?.fakeoutDetected;
  const bbSqueeze = !!bbMeta?.squeeze || !!bbMeta?.bandwidthSqueeze;
  const bbExpansion = !!bbMeta?.expansion || bbBandwidth !== null && bbBandwidth > 0.01;
  const breakoutCall = structureRangeDetected && isExpansion && closedOutsideUpper && !returnedInsideUpper && !fakeoutDetected && (macdBull || scalperBull || hasFlow) && (isStrongBody || bbExpansion);
  const breakoutPut = structureRangeDetected && isExpansion && closedOutsideLower && !returnedInsideLower && !fakeoutDetected && (macdBear || scalperBear || hasFlow) && (isStrongBody || bbExpansion);
  const pullbackCall = callTrendOk && !isRegimeChoppyOrRange && (rsi14 !== null ? rsi14 >= 40 && rsi14 <= 60 : true) && (callMomentumOk || macdBull || stochBull) && (callPAConfirmed || callBBok || hasStructure);
  const pullbackPut = putTrendOk && !isRegimeChoppyOrRange && (rsi14 !== null ? rsi14 >= 40 && rsi14 <= 60 : true) && (putMomentumOk || macdBear || stochBear) && (putPAConfirmed || putBBok || hasStructure);
  const rsiOversold = rsi14 !== null && rsi14 <= 32;
  const rsiOverbought = rsi14 !== null && rsi14 >= 68;
  const nearSupport = lastClose !== null && input.support !== null ? Math.abs(lastClose - input.support) <= Math.max(lastRange * 0.8, Math.abs(lastClose) * 15e-4) : !!bbMeta.lowerRejection;
  const nearResistance = lastClose !== null && input.resistance !== null ? Math.abs(lastClose - input.resistance) <= Math.max(lastRange * 0.8, Math.abs(lastClose) * 15e-4) : !!bbMeta.upperRejection;
  const reversalPatternCall = paPatterns.some((p) => p.direction === "CALL" && p.confirmed && /engolfo|martelo|hammer|pin.?bar|morning|estrela.*manh|harami.*alta|piercing/i.test(String(p.name ?? "")));
  const reversalPatternPut = paPatterns.some((p) => p.direction === "PUT" && p.confirmed && /engolfo|shooting|estrela.*cadente|pin.?bar|evening|estrela.*noite|harami.*baixa|dark.?cloud|enforcad/i.test(String(p.name ?? "")));
  const exhaustionCall = rsiOversold || !!bbMeta.lowerRejection || bbPercentB !== null && bbPercentB <= 0.1;
  const exhaustionPut = rsiOverbought || !!bbMeta.upperRejection || bbPercentB !== null && bbPercentB >= 0.9;
  const confirmCall = callMomentumOk || macdBull || stochBull || confirmationSpec?.direction === "CALL";
  const confirmPut = putMomentumOk || macdBear || stochBear || confirmationSpec?.direction === "PUT";
  const reversalCall = exhaustionCall && nearSupport && reversalPatternCall && confirmCall;
  const reversalPut = exhaustionPut && nearResistance && reversalPatternPut && confirmPut;
  const trendFollowCall = callTrendOk && (macdBull || callMomentumOk || hasFlow) && (hasStructure || callBBok || callPAok);
  const trendFollowPut = putTrendOk && (macdBear || putMomentumOk || hasFlow) && (hasStructure || putBBok || putPAok);
  const rsiBbCall = callBBok && (rsiOversold || callMomentumOk) || !!bbMeta.lowerRejection && (rsiOversold || rsi14 !== null && rsi14 < 50);
  const rsiBbPut = putBBok && (rsiOverbought || putMomentumOk) || !!bbMeta.upperRejection && (rsiOverbought || rsi14 !== null && rsi14 > 50);
  const nextCandleCall = nextStrongBull && (scalperBull || macdBull || callMomentumOk || callPAok);
  const nextCandlePut = nextStrongBear && (scalperBear || macdBear || putMomentumOk || putPAok);
  const playbooksCall = unique([
    breakoutCall && "BREAKOUT",
    pullbackCall && "PULLBACK",
    reversalCall && "REVERSAL",
    trendFollowCall && "TREND_FOLLOWING",
    rsiBbCall && "RSI_BB_REVERSION",
    nextCandleCall && "NEXT_CANDLE_CONFIRMED"
  ].filter(Boolean));
  const playbooksPut = unique([
    breakoutPut && "BREAKOUT",
    pullbackPut && "PULLBACK",
    reversalPut && "REVERSAL",
    trendFollowPut && "TREND_FOLLOWING",
    rsiBbPut && "RSI_BB_REVERSION",
    nextCandlePut && "NEXT_CANDLE_CONFIRMED"
  ].filter(Boolean));
  reasons.push(`Especialistas avali\xE1veis: ${evaluable.length}. CALL: ${callVotes.length}, PUT: ${putVotes.length}, WAIT: ${waitVotes.length}.`);
  reasons.push(`Fam\xEDlias independentes suportando (${direction || "WAIT"}): ${independentSupportCount}/8 [${familiesSupporting.join(", ") || "nenhuma"}].`);
  reasons.push(`Score ponderado: CALL ${formatNum(callScore, 2)} x PUT ${formatNum(putScore, 2)} (gap ${formatNum(Math.abs(callScore - putScore), 2)}).`);
  reasons.push(`Modo de opera\xE7\xE3o: ${modeConfig.mode} (m\xEDn. fam\xEDlias=${modeConfig.minFamilies}, m\xEDn. qualidade=${modeConfig.minQuality}, m\xEDn. gap=${modeConfig.minGap}, m\xEDn. R/R=${modeConfig.minRR}).`);
  reasons.push("Calend\xE1rio econ\xF4mico: n\xE3o verificado (sem integra\xE7\xE3o de not\xEDcias nesta an\xE1lise). N\xE3o assumir aus\xEAncia de evento de alto impacto.");
  if (nextCandleSpec && nextCandleSpec.status === "ok") {
    reasons.push(`Pr\xF3ximo candle projetado: ${nextCandleSpec.direction} (${nextConf}% confian\xE7a t\xE9cnica).`);
  }
  const momentumFamilyMembers = evaluable.filter((s) => familyOf(s.id) === "momentum");
  const momentumAgree = momentumFamilyMembers.filter((s) => direction !== "WAIT" && s.direction === direction);
  const momentumOppose = momentumFamilyMembers.filter((s) => direction !== "WAIT" && s.direction !== "WAIT" && s.direction !== direction);
  const momentumRedundant = momentumAgree.length >= 3 && !hasStructureFam && !hasRegimeFam;
  const redundancyPenalty = momentumRedundant ? 8 : momentumAgree.length >= 4 && (!hasStructureFam || !hasRegimeFam) ? 5 : 0;
  if (momentumRedundant) {
    reasons.push(`Penalidade por redund\xE2ncia: ${momentumAgree.length} votos de momentum concordam (${momentumAgree.map((s) => s.id).join(", ")}), mas estrutura/regime n\xE3o confirmam.`);
  }
  if (direction === "CALL") {
    reasons.push(`Conflu\xEAncia CALL: tend\xEAncia=${callTrendOk ? "ok" : "fraca"}, momentum=${callMomentumOk ? "ok" : "fraco"}, BB=${callBBok ? "ok" : "neutra"}, PA=${callPAok ? callPAConfirmed ? "confirmada" : "sinal" : "sem gatilho"}, MACD=${macdBull ? "ok" : "neutro"}, Estoc\xE1stico=${stochBull ? "ok" : "neutro"}, ADV=${advBull ? "ok" : "neutro"}, Fluxo=${flowBull ? "ok" : "neutro"}, Scalper=${scalperBull ? "ok" : "neutro"}, Estrutura=${hasStructure ? "ok" : "neutra"}, Regime=${hasRegimeFam ? "ok" : "neutro"}.`);
  } else if (direction === "PUT") {
    reasons.push(`Conflu\xEAncia PUT: tend\xEAncia=${putTrendOk ? "ok" : "fraca"}, momentum=${putMomentumOk ? "ok" : "fraco"}, BB=${putBBok ? "ok" : "neutra"}, PA=${putPAok ? putPAConfirmed ? "confirmada" : "sinal" : "sem gatilho"}, MACD=${macdBear ? "ok" : "neutro"}, Estoc\xE1stico=${stochBear ? "ok" : "neutro"}, ADV=${advBear ? "ok" : "neutro"}, Fluxo=${flowBear ? "ok" : "neutro"}, Scalper=${scalperBear ? "ok" : "neutro"}, Estrutura=${hasStructure ? "ok" : "neutra"}, Regime=${hasRegimeFam ? "ok" : "neutro"}.`);
  }
  if (playbooksCall.length > 0) reasons.push(`Playbooks CALL detectados (crit\xE9rios completos): ${playbooksCall.join(", ")}.`);
  if (playbooksPut.length > 0) reasons.push(`Playbooks PUT detectados (crit\xE9rios completos): ${playbooksPut.join(", ")}.`);
  const fastBull = callMomentumOk || stochBull || scalperBull || callPAok || nextBull;
  const fastBear = putMomentumOk || stochBear || scalperBear || putPAok || nextBear;
  const macdLagConflict = macdBear && fastBull && !macdBull || macdBull && fastBear && !macdBear;
  if (macdLagConflict) {
    const msg = `MACD atrasado / conflito de lat\xEAncia: MACD (${macdSpec?.direction ?? "N/D"}) diverge de gatilhos r\xE1pidos (${fastBull ? "CALL" : "PUT"}). Em M1, priorizar PA/estrutura/fluxo com confirma\xE7\xE3o.`;
    reasons.push(msg);
    conflicts.push(msg);
    if (macdSpec) {
      macdSpec.evidences = [...macdSpec.evidences || [], { label: "MACD atrasado (lat\xEAncia)", value: "Sim", detail: `MACD ${macdSpec.direction} vs gatilho r\xE1pido ${fastBull ? "CALL" : "PUT"}` }];
      macdSpec.justification = `${macdSpec.justification} ${msg}`;
      macdSpec.meta = { ...macdSpec.meta || {}, latencyConflict: true, latencyConflictSide: fastBull ? "CALL" : "PUT", macdLagging: true };
    }
  } else if (macdSpec) {
    macdSpec.meta = { ...macdSpec.meta || {}, latencyConflict: false, macdLagging: false };
  }
  if (scalperSpec && regimeMeta) {
    scalperSpec.meta = { ...scalperSpec.meta || {}, regimeEfficiency, regimeAlternations };
  }
  let blocked = blockReasons.length > 0;
  let finalDirection = "WAIT";
  let rrRatio = null;
  if (direction === "CALL" || direction === "PUT") {
    rrRatio = computeRR(direction, lastClose, input.support, input.resistance);
  }
  if (!blocked) {
    const confirmationMetaEarly = getMeta2(confirmationSpec?.meta);
    const confirmationVerdictEarly = typeof confirmationMetaEarly.verdict === "string" ? confirmationMetaEarly.verdict : null;
    const confirmationOk = confirmationVerdictEarly === "OK";
    const dirPlaybooks = direction === "CALL" ? playbooksCall : direction === "PUT" ? playbooksPut : [];
    const exceptionalConfluence = dirPlaybooks.length >= 2 && independentSupportCount >= Math.max(4, modeConfig.minFamilies + 1) && confirmationOk && !microTrendInMacroRange && oppositeCount <= 1;
    if (regimeChopStrong && !hardChopBlock) {
      if (!exceptionalConfluence) {
        blockReasons.push("Regime em lateral/chop forte: opera\xE7\xE3o bloqueada (evitar sinais falsos em mercado sem dire\xE7\xE3o).");
      } else {
        softWarnings.push("Regime lateral/chop forte, mas conflu\xEAncia excepcional detectada - apenas com confirma\xE7\xE3o e cautela m\xE1xima.");
      }
    }
    if (structureRangeDetected && !regimeChopStrong && !exceptionalConfluence) {
      blockReasons.push("Estrutura em RANGE (caixa lateral) sem rompimento confirmado: aguardar rea\xE7\xE3o nos limites com confirma\xE7\xE3o.");
    }
    if (microTrendInMacroRange && !regimeChopStrong) {
      softWarnings.push("Microtend\xEAncia em macro lateral: qualidade limitada e confirma\xE7\xE3o obrigat\xF3ria.");
      if (dirPlaybooks.length < 2 || !confirmationOk || independentSupportCount < Math.max(3, modeConfig.minFamilies)) {
        blockReasons.push("Microtend\xEAncia em macro lateral sem conflu\xEAncia/confirma\xE7\xE3o excepcional: aguardar.");
      }
    }
    if (regimeExtremeZ && regimeZScore !== null) {
      softWarnings.push(`Z-score de pre\xE7o extremo (${formatNum(regimeZScore, 2)}): risco de estiramento/mean reversion.`);
    }
    if (regimeSlopeNorm !== null && Math.abs(regimeSlopeNorm) < 0.01 && (adx14 !== null && adx14 < 18)) {
      softWarnings.push(`Slope normalizado muito baixo (${formatNum(regimeSlopeNorm, 4)}%/bar): mercado sem inclina\xE7\xE3o direcional clara.`);
    }
    if (regimeEfficiency !== null && regimeEfficiency < 0.2 && (adx14 !== null && adx14 < 22)) {
      blockReasons.push("Efici\xEAncia direcional muito baixa com ADX baixo: contexto de chop, n\xE3o operar.");
    }
    const callFast = [callMomentumOk, callBBok, callPAok, macdBull, stochBull, scalperBull, advBull, flowBull, externalBull, nextBull].filter(Boolean).length;
    const putFast = [putMomentumOk, putBBok, putPAok, macdBear, stochBear, scalperBear, advBear, flowBear, externalBear, nextBear].filter(Boolean).length;
    const callContext = [callTrendOk, hasStructure, hasBB, hasMacd, hasAdv, hasFlow, hasNextCandle].filter(Boolean).length;
    const putContext = [putTrendOk, hasStructure, hasBB, hasMacd, hasAdv, hasFlow, hasNextCandle].filter(Boolean).length;
    const noTradeChop = bbPercentB !== null && bbPercentB > 0.4 && bbPercentB < 0.6 && !callPAConfirmed && !putPAConfirmed && !macdBull && !macdBear;
    const weakConsensus = Math.abs(callScore - putScore) < 0.35;
    if (direction === "CALL") {
      const hasFastTrigger = callFast >= 2;
      const hasContext = callContext >= 1 || independentSupportCount >= modeConfig.minSupportCountBase;
      const hasPlaybook = playbooksCall.length >= 1;
      const strongContradiction = putTrendOk && putPAConfirmed && putBBok && oppositeCount >= 3;
      const softContradiction = oppositeCount >= Math.max(3, dominantCount) || dominantCount > 0 && oppositeCount / dominantCount > modeConfig.maxOppositeRatio;
      if (!hasFastTrigger && !hasPlaybook) blockReasons.push("CALL sem gatilho r\xE1pido suficiente (m\xEDnimo 2 confirma\xE7\xF5es r\xE1pidas) ou playbook v\xE1lido.");
      if (!hasContext) blockReasons.push("CALL sem contexto m\xEDnimo (tend\xEAncia/estrutura/BB/MACD/pr\xF3ximo candle).");
      if (independentSupportCount < modeConfig.minFamilies) blockReasons.push(`Conflu\xEAncia independente insuficiente para CALL (${independentSupportCount}/${modeConfig.minFamilies} fam\xEDlias m\xEDnimas).`);
      if (strongContradiction) blockReasons.push("Contradi\xE7\xE3o forte contra CALL (tend\xEAncia/PA/BB opostos).");
      if (softContradiction) blockReasons.push("Muitos especialistas/fam\xEDlias em dire\xE7\xE3o oposta para CALL.");
      if (regimeAvoid && !hasFastTrigger && playbooksCall.length < 2) blockReasons.push("Regime desfavor\xE1vel e sem gatilho r\xE1pido forte para CALL.");
      if (noTradeChop && weakConsensus && playbooksCall.length === 0) blockReasons.push("Zona de indecis\xE3o (meio da Bollinger + sem gatilho claro).");
      if (playbooksCall.length === 0 && callFast < 3) blockReasons.push("Nenhum playbook CALL com crit\xE9rios completos detectado (ex.: BREAKOUT, PULLBACK, REVERSAL).");
      if (rrRatio !== null && rrRatio < modeConfig.minRR) blockReasons.push(`R/R insuficiente para CALL (${formatRR(rrRatio)} < 1:${formatNum(modeConfig.minRR, 2)}).`);
      if (rrRatio === null && (input.support === null || input.resistance === null)) softWarnings.push("R/R n\xE3o calcul\xE1vel (suporte/resist\xEAncia ausentes): reduzir convic\xE7\xE3o.");
      if (blockReasons.length === 0) finalDirection = "CALL";
    } else if (direction === "PUT") {
      const hasFastTrigger = putFast >= 2;
      const hasContext = putContext >= 1 || independentSupportCount >= modeConfig.minSupportCountBase;
      const hasPlaybook = playbooksPut.length >= 1;
      const strongContradiction = callTrendOk && callPAConfirmed && callBBok && oppositeCount >= 3;
      const softContradiction = oppositeCount >= Math.max(3, dominantCount) || dominantCount > 0 && oppositeCount / dominantCount > modeConfig.maxOppositeRatio;
      if (!hasFastTrigger && !hasPlaybook) blockReasons.push("PUT sem gatilho r\xE1pido suficiente (m\xEDnimo 2 confirma\xE7\xF5es r\xE1pidas) ou playbook v\xE1lido.");
      if (!hasContext) blockReasons.push("PUT sem contexto m\xEDnimo (tend\xEAncia/estrutura/BB/MACD/pr\xF3ximo candle).");
      if (independentSupportCount < modeConfig.minFamilies) blockReasons.push(`Conflu\xEAncia independente insuficiente para PUT (${independentSupportCount}/${modeConfig.minFamilies} fam\xEDlias m\xEDnimas).`);
      if (strongContradiction) blockReasons.push("Contradi\xE7\xE3o forte contra PUT (tend\xEAncia/PA/BB opostos).");
      if (softContradiction) blockReasons.push("Muitos especialistas/fam\xEDlias em dire\xE7\xE3o oposta para PUT.");
      if (regimeAvoid && !hasFastTrigger && playbooksPut.length < 2) blockReasons.push("Regime desfavor\xE1vel e sem gatilho r\xE1pido forte para PUT.");
      if (noTradeChop && weakConsensus && playbooksPut.length === 0) blockReasons.push("Zona de indecis\xE3o (meio da Bollinger + sem gatilho claro).");
      if (playbooksPut.length === 0 && putFast < 3) blockReasons.push("Nenhum playbook PUT com crit\xE9rios completos detectado (ex.: BREAKOUT, PULLBACK, REVERSAL).");
      if (rrRatio !== null && rrRatio < modeConfig.minRR) blockReasons.push(`R/R insuficiente para PUT (${formatRR(rrRatio)} < 1:${formatNum(modeConfig.minRR, 2)}).`);
      if (rrRatio === null && (input.support === null || input.resistance === null)) softWarnings.push("R/R n\xE3o calcul\xE1vel (suporte/resist\xEAncia ausentes): reduzir convic\xE7\xE3o.");
      if (blockReasons.length === 0) finalDirection = "PUT";
    } else {
      blockReasons.push("Sem dire\xE7\xE3o dominante entre os especialistas.");
    }
  }
  if (finalDirection !== "WAIT" && rrRatio !== null && rrRatio < modeConfig.minRR) {
    const rrMsg = `R/R insuficiente (${formatRR(rrRatio)} < 1:${formatNum(modeConfig.minRR, 2)}).`;
    if (!blockReasons.some((b) => b.includes("R/R insuficiente"))) blockReasons.push(rrMsg);
    finalDirection = "WAIT";
  }
  blocked = blockReasons.length > 0 || finalDirection === "WAIT";
  if (finalDirection === "WAIT" && !reasons.some((r) => r.includes("WAIT"))) {
    reasons.push("Decis\xE3o final: WAIT (aguardar). Melhor n\xE3o operar sem conflu\xEAncia validada.");
  }
  const supportTotal = supportScore + opposeScore + neutralScore;
  const agreementRatio = supportTotal > 0 ? supportScore / supportTotal : 0;
  const conflictPenalty = oppositeCount * 6 + conflicts.length * 4 + (regimeAvoid ? 6 : 0);
  const qualityPenalty = clamp((40 - extraction.qualityScore) * 0.5, 0, 18) + (extraction.candles.length < 20 ? 6 : 0) + (extraction.marketType === "otc" ? 8 : 0);
  const alignmentBonus = (hasTrendFam ? 2 : 0) + (hasMomentumFam ? 1.5 : 0) + (hasVolBBFam ? 0.8 : 0) + (hasStructureFam ? 1.5 : 0) + (hasPAFam ? 1.5 : 0) + (hasFlowFam ? 0.8 : 0) + (hasRegimeFam ? 1 : 0) + (hasConfFam ? 1.2 : 0);
  const scoreGap = Math.abs(callScore - putScore);
  const gapBonus = clamp(scoreGap * 3.2, 0, 10);
  const playbookBonus = finalDirection === "CALL" ? Math.min(12, playbooksCall.length * 6) : finalDirection === "PUT" ? Math.min(12, playbooksPut.length * 6) : 0;
  const noPlaybookNow = finalDirection !== "WAIT" && (finalDirection === "CALL" && playbooksCall.length === 0 || finalDirection === "PUT" && playbooksPut.length === 0);
  const noPlaybookPenalty = noPlaybookNow ? 10 : 0;
  const chopPenalty = adx14 !== null && adx14 < 18 && familyCount <= 3 ? 10 : 0;
  const weakGapPenalty = scoreGap < 0.6 ? 10 : scoreGap < 1 ? 5 : 0;
  let rrPenalty = 0;
  if (rrRatio !== null) {
    if (rrRatio < 1) rrPenalty += 14;
    else if (rrRatio < modeConfig.minRR) rrPenalty += 10;
    else if (rrRatio < 1.5) rrPenalty += 3;
  } else if (finalDirection !== "WAIT") {
    rrPenalty += 5;
  }
  const fakeoutPenalty = fakeoutDetected ? 8 : 0;
  const formingCandlePenalty = lastCandle?.possiblyForming ? 6 : 0;
  const unknownTfPenalty = extraction.timeframe === "UNKNOWN" ? 4 : 0;
  const ambiguousStructurePenalty = structureAmbiguousRange && !structureRangeDetected ? 4 : 0;
  const transitionPenalty = regimeTransition && regimeTransition !== "STABLE" ? 4 : 0;
  const macroMicroConflictPenalty = macroMicroConflict ? 6 : 0;
  const lowFamilyPenalty = independentSupportCount <= 2 ? 6 : independentSupportCount === 3 ? 2 : 0;
  let setupQuality = Math.round(
    16 + agreementRatio * 24 + familyCount * 3.8 + alignmentBonus + gapBonus + playbookBonus + (finalDirection !== "WAIT" ? 6 : 0) - conflictPenalty - qualityPenalty - chopPenalty - weakGapPenalty - noPlaybookPenalty - redundancyPenalty - rrPenalty - fakeoutPenalty - formingCandlePenalty - unknownTfPenalty - ambiguousStructurePenalty - transitionPenalty - macroMicroConflictPenalty - lowFamilyPenalty
  );
  setupQuality = clamp(setupQuality, 0, 99);
  const rawSetupQuality = setupQuality;
  const caps = [];
  const dataPartial = extraction.qualityScore < 40 || extraction.candles.length < 20 || extraction.ok === false;
  caps.push({ code: "DATA_PARTIAL", maxScore: 60, applied: dataPartial, reason: "Dados parciais (qualidade/candles insuficientes)." });
  const conflictStructural = conflicts.length >= 1 || oppositeCount >= Math.max(3, dominantCount) || regimeChopStrong && oppositeCount >= 1 || macroMicroConflict;
  caps.push({ code: "CONFLICT_STRUCTURAL", maxScore: 55, applied: conflictStructural, reason: "Conflito estrutural (dire\xE7\xF5es opostas/macro-micro/regime conflitante)." });
  caps.push({ code: "REGIME_UNFAVORABLE", maxScore: 50, applied: regimeAvoid, reason: "Regime desfavor\xE1vel (chop/lateral/volatilidade hostil)." });
  caps.push({ code: "CANDLE_FORMING", maxScore: 55, applied: !!lastCandle?.possiblyForming, reason: "\xDAltimo candle possivelmente em forma\xE7\xE3o." });
  caps.push({ code: "NO_PLAYBOOK", maxScore: 60, applied: noPlaybookNow, reason: "Sem playbook com crit\xE9rios completos." });
  const ambiguous = dataPartial || conflictStructural || regimeAvoid || !!lastCandle?.possiblyForming || noPlaybookNow || extraction.timeframe === "UNKNOWN" || rrRatio === null || hardChopBlock || structureAmbiguousRange || independentSupportCount < modeConfig.minFamilies;
  caps.push({ code: "AMBIGUOUS_CONTEXT", maxScore: 60, applied: ambiguous && !dataPartial && !conflictStructural && !regimeAvoid && !lastCandle?.possiblyForming && !noPlaybookNow, reason: "Contexto amb\xEDguo (TF desconhecido, R/R ausente, chop, suporte fraco ou estrutura amb\xEDgua)." });
  for (const cap of caps) {
    if (cap.applied) setupQuality = Math.min(setupQuality, cap.maxScore);
  }
  if (hardChopBlock) setupQuality = Math.min(setupQuality, 45);
  if (microTrendInMacroRange) setupQuality = Math.min(setupQuality, 55);
  if (blocked) setupQuality = Math.min(setupQuality, 55);
  const confirmationMeta = getMeta2(confirmationSpec?.meta);
  const confirmationVerdict = typeof confirmationMeta.verdict === "string" ? confirmationMeta.verdict : null;
  const confirmationScore = isFiniteNumber(confirmationMeta.confirmationScore) ? confirmationMeta.confirmationScore : null;
  const confirmationRiskFlags = Array.isArray(confirmationMeta.riskFlags) ? confirmationMeta.riskFlags : [];
  const confirmationContradictions = Array.isArray(confirmationMeta.contradictions) ? confirmationMeta.contradictions : [];
  const confirmationConfirmations = Array.isArray(confirmationMeta.confirmations) ? confirmationMeta.confirmations : [];
  if (confirmationScore !== null) {
    const delta = Math.round((confirmationScore - 50) * 0.12);
    setupQuality = clamp(setupQuality + delta, 0, 99);
    for (const cap of caps) {
      if (cap.applied) setupQuality = Math.min(setupQuality, cap.maxScore);
    }
    if (hardChopBlock) setupQuality = Math.min(setupQuality, 45);
    if (blocked) setupQuality = Math.min(setupQuality, 55);
  }
  if (confirmationVerdict === "NO_TRADE") {
    blockReasons.push("IA de confirma\xE7\xE3o recomendou N\xC3O OPERAR devido a risco/qualidade de dados.");
    if (finalDirection !== "WAIT") {
      finalDirection = "WAIT";
      setupQuality = Math.min(setupQuality, 45);
    }
  } else if (confirmationVerdict === "WAIT_CONFIRMATION" && finalDirection !== "WAIT") {
    blockReasons.push("IA de confirma\xE7\xE3o recomendou AGUARDAR CONFIRMA\xC7\xC3O antes de entrar.");
    finalDirection = "WAIT";
    setupQuality = Math.min(setupQuality, 55);
  }
  if (!blocked && finalDirection !== "WAIT") {
    const minQuality = regimeAvoid ? Math.max(modeConfig.minQuality, 60) : modeConfig.minQuality;
    const minGap = regimeAvoid ? Math.max(modeConfig.minGap, 1) : modeConfig.minGap;
    if (setupQuality < minQuality || scoreGap < minGap) {
      blockReasons.push(`Sinal ${finalDirection} fraco ap\xF3s calibra\xE7\xE3o (qualidade ${setupQuality}/100, gap ${formatNum(scoreGap, 2)}, m\xEDnimos ${minQuality}/${formatNum(minGap, 2)}). WAIT recomendado.`);
      finalDirection = "WAIT";
      blocked = true;
      setupQuality = Math.min(setupQuality, 50);
    }
    if (finalDirection !== "WAIT" && independentSupportCount < modeConfig.minFamilies) {
      blockReasons.push(`Conflu\xEAncia por fam\xEDlias insuficiente (${independentSupportCount}/${modeConfig.minFamilies}). WAIT recomendado.`);
      finalDirection = "WAIT";
      blocked = true;
      setupQuality = Math.min(setupQuality, 50);
    }
  }
  blocked = blockReasons.length > 0 || finalDirection === "WAIT";
  for (const cap of caps) {
    if (cap.applied) setupQuality = Math.min(setupQuality, cap.maxScore);
  }
  if (hardChopBlock) setupQuality = Math.min(setupQuality, 45);
  if (blocked) setupQuality = Math.min(setupQuality, 55);
  if (setupQuality >= 90) {
    const hasPlaybookForDir = finalDirection === "CALL" && playbooksCall.length > 0 || finalDirection === "PUT" && playbooksPut.length > 0;
    const exceptional = !ambiguous && !blocked && !dataPartial && !conflictStructural && !regimeAvoid && !macroMicroConflict && !fakeoutDetected && !lastCandle?.possiblyForming && extraction.timeframe !== "UNKNOWN" && independentSupportCount >= 5 && hasPlaybookForDir && conflicts.length === 0 && rrRatio != null && rrRatio >= 1.5 && scoreGap >= 1.4 && confirmationVerdict === "OK";
    if (!exceptional) {
      setupQuality = Math.min(setupQuality, 84);
    }
  }
  const mlMeta = getMeta2(ml?.meta);
  const pUp = isFiniteNumber(mlMeta.pUp) ? mlMeta.pUp : null;
  const mlReady = !!mlMeta.readyForProduction;
  const statisticalProbability = ml && ml.status === "ok" && pUp != null && mlReady ? finalDirection === "CALL" ? pUp : finalDirection === "PUT" ? 1 - pUp : null : null;
  const confidenceLabel = statisticalProbability != null ? `Qualidade do setup ${setupQuality}/100; probabilidade estat\xEDstica calibrada do modelo local ${(statisticalProbability * 100).toFixed(1)}% (n\xE3o \xE9 garantia).` : `Qualidade do setup ${setupQuality}/100 (sem probabilidade estat\xEDstica calibrada validada).`;
  const masterOpportunity = isFiniteNumber(masterMeta.opportunityScore) ? masterMeta.opportunityScore : null;
  const familyAlignmentScore = clamp(Math.round(familyCount / 8 * 100), 0, 100);
  const derivedOpportunity = clamp(Math.round(setupQuality * 0.75 + familyAlignmentScore * 0.15 + agreementRatio * 100 * 0.1), 0, 98);
  let opportunityScore = masterOpportunity !== null ? clamp(Math.round(derivedOpportunity * 0.8 + Math.min(masterOpportunity, 85) * 0.2), 0, 98) : derivedOpportunity;
  const regimeBad = regimeAvoid || regimeChopStrong;
  if (blocked) opportunityScore = Math.min(opportunityScore, 45);
  if (regimeBad) opportunityScore = Math.min(opportunityScore, 50);
  if (conflictStructural) opportunityScore = Math.min(opportunityScore, 45);
  if (dataPartial) opportunityScore = Math.min(opportunityScore, 55);
  if (finalDirection === "WAIT") opportunityScore = Math.min(opportunityScore, 55);
  if (ambiguous) opportunityScore = Math.min(opportunityScore, 58);
  if (noPlaybookNow) opportunityScore = Math.min(opportunityScore, 55);
  let signalSpeed = "LENTO";
  const hasFastTriggerSignal = finalDirection === "CALL" && [macdBull, stochBull, scalperBull, callPAok, callMomentumOk].filter(Boolean).length >= 2 || finalDirection === "PUT" && [macdBear, stochBear, scalperBear, putPAok, putMomentumOk].filter(Boolean).length >= 2;
  if (finalDirection !== "WAIT" && hasFastTriggerSignal && setupQuality >= Math.max(55, modeConfig.minQuality)) signalSpeed = "RAPIDO";
  else if (finalDirection !== "WAIT" && setupQuality >= Math.max(45, modeConfig.minQuality - 5)) signalSpeed = "MODERADO";
  else signalSpeed = "LENTO";
  let entryWindow = null;
  let expirationSuggestion = null;
  let expirationBasis = null;
  let expirationMinutes = null;
  let expirationSeconds = null;
  let expirationAlt = null;
  let entryTimeExact = null;
  let entryTimeBasis = null;
  if (!blocked && finalDirection !== "WAIT") {
    const tf = extraction.timeframe;
    if (tf === "UNKNOWN") {
      entryWindow = "Aguardar fechamento do candle atual e confirmar gatilho no pr\xF3ximo candle fechado. Confirmar timeframe antes de executar.";
      expirationSuggestion = "Faixa curta/m\xE9dia (1-2 candles) dependente do timeframe real. Confirmar TF antes de definir expira\xE7\xE3o.";
      expirationAlt = "Sem expira\xE7\xE3o determin\xEDstica enquanto o timeframe n\xE3o estiver confirmado.";
      expirationBasis = `Base: an\xE1lise local (qualidade ${setupQuality}/100, fam\xEDlias ${independentSupportCount}/8, velocidade ${signalSpeed}). TF desconhecido => usar faixa, n\xE3o valor fixo.`;
      expirationMinutes = null;
      expirationSeconds = null;
    } else {
      const tfLabel = tf;
      const candlesHorizon = signalSpeed === "RAPIDO" ? 1 : signalSpeed === "MODERADO" ? 2 : 2;
      const minMin = tf === "M1" ? candlesHorizon : tf === "M5" ? candlesHorizon * 5 : 15 * candlesHorizon;
      const maxMin = tf === "M1" ? candlesHorizon + 1 : tf === "M5" ? (candlesHorizon + 1) * 5 : 15 * (candlesHorizon + 1);
      entryWindow = `Aguardar fechamento do candle atual (${tfLabel}) e confirmar gatilho antes de entrar.`;
      expirationSuggestion = `Faixa: ${minMin}-${maxMin} min (${candlesHorizon}-${candlesHorizon + 1} candles em ${tfLabel}), conforme confirma\xE7\xE3o.`;
      expirationAlt = tf === "M1" ? "Alternativa conservadora: 2-3 min (2-3 candles)." : tf === "M5" ? "Alternativa conservadora: 10-15 min." : "Alternativa conservadora: 30-45 min.";
      expirationMinutes = minMin;
      expirationSeconds = minMin * 60;
      expirationBasis = `Base: an\xE1lise local (qualidade ${setupQuality}/100, fam\xEDlias ${independentSupportCount}/8, velocidade ${signalSpeed}, R/R ${formatRR(rrRatio)}, TF ${tfLabel}). Faixa dependente do TF informado, sem sincroniza\xE7\xE3o de rel\xF3gio com a corretora.`;
    }
    entryTimeExact = null;
    entryTimeBasis = "Sem hor\xE1rio exato: n\xE3o h\xE1 sincroniza\xE7\xE3o de rel\xF3gio com a corretora. Use o fechamento do candle atual como refer\xEAncia.";
  } else {
    entryWindow = "Sem entrada: aguardar fechamento do candle atual e nova confirma\xE7\xE3o.";
    expirationSuggestion = null;
    expirationAlt = null;
    expirationBasis = null;
    expirationMinutes = null;
    expirationSeconds = null;
    entryTimeExact = null;
    entryTimeBasis = null;
  }
  const masterExpMin = isFiniteNumber(masterMeta.expirationMinutes) ? masterMeta.expirationMinutes : null;
  const masterExpAlt = typeof masterMeta.expirationAlt === "string" ? masterMeta.expirationAlt : null;
  if (!blocked && finalDirection !== "WAIT" && masterExpMin && !expirationMinutes && extraction.timeframe !== "UNKNOWN") {
    expirationMinutes = masterExpMin;
    expirationSeconds = masterExpMin * 60;
    expirationSuggestion = `Faixa sugerida: ~${masterExpMin} min (refer\xEAncia master, dependente do TF ${extraction.timeframe}).`;
    expirationAlt = masterExpAlt || expirationAlt;
  }
  const matchedPlaybooks = finalDirection === "CALL" ? playbooksCall : finalDirection === "PUT" ? playbooksPut : [];
  if (matchedPlaybooks.length > 0) {
    reasons.push(`Playbooks confirmados (${finalDirection}): ${matchedPlaybooks.join(", ")}.`);
  } else if (finalDirection !== "WAIT") {
    reasons.push(`Nenhum playbook cl\xE1ssico com crit\xE9rios completos para ${finalDirection} (sinal baseado em conflu\xEAncia parcial).`);
  }
  const confirmationBlocks = confirmationVerdict === "NO_TRADE" || confirmationVerdict === "WAIT_CONFIRMATION";
  const integrityBlocks = integrityAction === "NO_TRADE" || integrityDataClass === "corrompido";
  if (confirmationBlocks || integrityBlocks) {
    if (finalDirection !== "WAIT") {
      blockReasons.push(`Bloqueio soberano: ${confirmationBlocks ? `confirma\xE7\xE3o=${confirmationVerdict}` : `integridade=${integrityAction || integrityDataClass}`}. Dire\xE7\xE3o ${finalDirection} rebaixada para WAIT.`);
      finalDirection = "WAIT";
    }
    blocked = true;
    if (confirmationVerdict === "NO_TRADE" || integrityBlocks) setupQuality = Math.min(setupQuality, 45);
    else setupQuality = Math.min(setupQuality, 55);
    entryWindow = "Sem entrada: bloqueio soberano (confirma\xE7\xE3o/integridade). Aguardar nova an\xE1lise.";
    expirationSuggestion = null;
    expirationBasis = null;
    expirationMinutes = null;
    expirationSeconds = null;
    expirationAlt = null;
    entryTimeExact = null;
    entryTimeBasis = null;
    signalSpeed = "LENTO";
    opportunityScore = Math.min(opportunityScore, confirmationVerdict === "NO_TRADE" || integrityBlocks ? 45 : 55);
  }
  if (!blocked && finalDirection !== "WAIT" && extraction.timeframe === "UNKNOWN") {
    expirationSeconds = null;
    expirationMinutes = null;
    expirationSuggestion = "Faixa curta/m\xE9dia (1-2 candles) ap\xF3s confirma\xE7\xE3o do TF real - sem expira\xE7\xE3o determin\xEDstica.";
    expirationAlt = "Aguardar confirma\xE7\xE3o do timeframe antes de definir expira\xE7\xE3o.";
    expirationBasis = `Base: an\xE1lise local (qualidade ${setupQuality}/100, fam\xEDlias ${independentSupportCount}/8, velocidade ${signalSpeed}) com TF desconhecido.`;
  }
  const confluenceFactors = [];
  addFactor(confluenceFactors, { name: "Tend\xEAncia (EMAs)", direction: trend?.direction ?? "WAIT", weight: 1.2, active: trend?.status === "ok", detail: `${String(trendMeta.trendLabel ?? trend?.justification ?? "\u2014")} | Macro: ${String(trendMeta?.macroTrend?.label ?? "N/D")} | Micro: ${String(trendMeta?.microTrend?.label ?? "N/D")}`, category: "trend" });
  addFactor(confluenceFactors, { name: "RSI/Momentum", direction: momentum?.direction ?? "WAIT", weight: 1, active: momentum?.status === "ok", detail: `RSI ${rsi14 != null ? formatNum(rsi14, 2) : "N/D"}`, category: "momentum" });
  addFactor(confluenceFactors, { name: "Bollinger", direction: boll?.direction ?? "WAIT", weight: 0.9, active: boll?.status === "ok", detail: `%B ${bbPercentB != null ? formatNum(bbPercentB, 3) : "N/D"}`, category: "volatility" });
  addFactor(confluenceFactors, { name: "MACD", direction: macdSpec?.direction ?? "WAIT", weight: 1.15, active: macdSpec?.status === "ok", detail: "Converg\xEAncia/diverg\xEAncia de m\xE9dias", category: "momentum" });
  addFactor(confluenceFactors, { name: "Estoc\xE1stico", direction: stochSpec?.direction ?? "WAIT", weight: 1.1, active: stochSpec?.status === "ok", detail: "Oscilador estoc\xE1stico", category: "momentum" });
  addFactor(confluenceFactors, { name: "Price Action", direction: pa?.direction ?? "WAIT", weight: 1.25, active: pa?.status === "ok", detail: `${paPatterns.length} padr\xE3o(\xF5es)`, category: "priceAction" });
  addFactor(confluenceFactors, { name: "Estrutura S/R", direction: structure?.direction ?? "WAIT", weight: 1, active: structure?.status === "ok", detail: `${structureLabelMeta ?? "N/D"}${structureRangeDetected ? " (RANGE)" : ""} | MTF: ${String(structureMeta?.mtfConflict ?? "unknown")}`, category: "structure" });
  addFactor(confluenceFactors, { name: "Fluxo/Volume (proxy quando aplic\xE1vel)", direction: flowSpec?.direction ?? "WAIT", weight: 1, active: flowSpec?.status === "ok", detail: `Fluxo${flowSpec?.meta?.source === "real" ? " (fonte: volume)" : " (proxy)"}${flowSpec?.meta?.inconclusiveProxy ? " - inconclusivo" : ""}`, category: "flow" });
  addFactor(confluenceFactors, { name: "Pr\xF3ximo Candle", direction: nextCandleSpec?.direction ?? "WAIT", weight: 1.35, active: nextCandleSpec?.status === "ok", detail: `${nextCandleSpec?.direction ?? "WAIT"} ${nextConf}%`, category: "trend" });
  addFactor(confluenceFactors, { name: "Regime/Volatilidade", direction: regime?.direction ?? "WAIT", weight: 0.7, active: regime?.status === "ok", detail: String(regimeMeta.regimeLabel ?? "\u2014"), category: "volatility" });
  const buyFactors = confluenceFactors.filter((f) => f.active && f.direction === "CALL");
  const sellFactors = confluenceFactors.filter((f) => f.active && f.direction === "PUT");
  const buyStrength = clamp(Math.round(buyFactors.reduce((a, f) => a + f.weight, 0) / Math.max(1, confluenceFactors.filter((f) => f.active).reduce((a, f) => a + f.weight, 0)) * 100), 0, 100);
  const sellStrength = clamp(Math.round(sellFactors.reduce((a, f) => a + f.weight, 0) / Math.max(1, confluenceFactors.filter((f) => f.active).reduce((a, f) => a + f.weight, 0)) * 100), 0, 100);
  const confluenceScore = clamp(Math.round(Math.max(buyStrength, sellStrength) * 0.7 + independentSupportCount * 3 + agreementRatio * 20), 0, 100);
  const confluenceLabel = confluenceScore >= 70 ? "ALTA" : confluenceScore >= 45 ? "MEDIA" : "BAIXA";
  const confluence = {
    score: confluenceScore,
    label: confluenceLabel,
    buyStrength,
    sellStrength,
    confirmations: confirmationConfirmations.length > 0 ? confirmationConfirmations.slice(0, 12) : reasons.filter((r) => /confirm|alinhad|concorda/i.test(r)).slice(0, 8),
    contradictions: [...conflicts, ...confirmationContradictions].slice(0, 12),
    riskFlags: [...softWarnings, ...confirmationRiskFlags].slice(0, 12),
    factors: confluenceFactors
  };
  const trendState = String(trendMeta.trendLabel ?? (direction === "CALL" ? "Alta" : direction === "PUT" ? "Baixa" : "Lateral/indefinida"));
  const volatilityState = String(regimeMeta.regimeLabel ?? "Indefinido");
  const regimeTransitionInfo = regimeTransition && regimeTransition !== "STABLE" ? ` | Transi\xE7\xE3o: ${regimeTransition}` : "";
  const rsiState = rsi14 == null ? "N/D" : rsi14 >= 70 ? "Sobrecompra" : rsi14 <= 30 ? "Sobrevenda" : rsi14 >= 55 ? "For\xE7a compradora" : rsi14 <= 45 ? "For\xE7a vendedora" : "Neutro";
  const emaState = trendMeta.emaStackBull ? "Alinhamento perfeito de alta" : trendMeta.emaStackBear ? "Alinhamento perfeito de baixa" : ema20 != null && ema50 != null ? ema20 > ema50 ? "EMA20 acima da EMA50" : ema20 < ema50 ? "EMA20 abaixo da EMA50" : "EMAs pr\xF3ximas" : "Indispon\xEDvel";
  const bbState = typeof bbMeta.percentB === "number" ? bbMeta.percentB >= 0.85 ? "Topo da banda / sobre-extens\xE3o" : bbMeta.percentB <= 0.15 ? "Fundo da banda / sobre-extens\xE3o" : bbMeta.percentB >= 0.55 ? "Regi\xE3o superior" : bbMeta.percentB <= 0.45 ? "Regi\xE3o inferior" : "Regi\xE3o m\xE9dia" : "Indispon\xEDvel";
  const buyerPressure = flowSpec?.direction === "CALL" ? "Dominante" : flowSpec?.direction === "PUT" ? "Fraca" : "Equilibrada";
  const sellerPressure = flowSpec?.direction === "PUT" ? "Dominante" : flowSpec?.direction === "CALL" ? "Fraca" : "Equilibrada";
  const regimeNoTrade = (regimeAvoid || regimeChopStrong) && blocked;
  let noTrade = confirmationVerdict === "NO_TRADE" || integrityAction === "NO_TRADE" || integrityDataClass === "corrompido" || extraction.qualityScore < 20 || extraction.candles.length < 5 || regimeNoTrade || hardChopBlock;
  const recommendedAction = noTrade ? "NO_TRADE" : blocked ? confirmationVerdict === "WAIT_CONFIRMATION" ? "WAIT_CONFIRMATION" : "WAIT" : finalDirection;
  const recommendationReason = noTrade ? `NO_TRADE \u2014 ${blockReasons.slice(0, 2).join(" ") || "Dados/contexto insuficientes ou risco elevado."}` : blocked ? `WAIT \u2014 ${blockReasons.slice(0, 2).join(" ") || conflicts.slice(0, 1).join(" ") || "Aguardar confirma\xE7\xE3o adicional."}` : `${finalDirection} \u2014 cen\xE1rio com qualidade ${setupQuality}/100 e conflu\xEAncia ${confluenceLabel.toLowerCase()}.`;
  const explanation = [
    `O mercado apresenta ${trendState.toLowerCase()} (${volatilityState.toLowerCase()}${regimeTransitionInfo.toLowerCase()}).`,
    ema20 != null && ema50 != null ? `EMA 20 ${ema20 > ema50 ? "acima" : ema20 < ema50 ? "abaixo" : "pr\xF3xima"} da EMA 50, indicando ${ema20 > ema50 ? "vi\xE9s comprador" : ema20 < ema50 ? "vi\xE9s vendedor" : "equil\xEDbrio"} no curto prazo.` : "EMAs insuficientes para contexto completo.",
    rsi14 != null ? `RSI(14) em ${formatNum(rsi14, 2)} (${rsiState.toLowerCase()}).` : "RSI indispon\xEDvel.",
    `Bollinger: ${bbState.toLowerCase()}.`,
    `Press\xE3o compradora ${buyerPressure.toLowerCase()} / vendedora ${sellerPressure.toLowerCase()}.`,
    regimeTransition && regimeTransition !== "STABLE" ? `Transi\xE7\xE3o de regime: ${regimeTransition}.` : "Regime sem transi\xE7\xE3o recente relevante.",
    nextCandleSpec?.status === "ok" ? `Proje\xE7\xE3o do pr\xF3ximo candle: ${nextCandleSpec.direction === "WAIT" ? "neutra" : nextCandleSpec.direction} (${nextConf}%).` : "Proje\xE7\xE3o do pr\xF3ximo candle indispon\xEDvel.",
    `Recomenda\xE7\xE3o: ${recommendedAction === "NO_TRADE" ? "N\xC3O OPERAR" : recommendedAction === "WAIT_CONFIRMATION" ? "AGUARDAR CONFIRMA\xC7\xC3O" : recommendedAction}.${(blocked || noTrade) && blockReasons[0] ? ` Motivo: ${blockReasons[0]}` : ""}`
  ].join(" ");
  const diagnostics = {
    marketState: `${volatilityState}${regimeTransitionInfo}`,
    trendState,
    buyerPressure,
    sellerPressure,
    volatilityState,
    rsiState,
    emaState,
    bbState,
    topRisks: [...blockReasons.slice(0, 3), ...softWarnings.slice(0, 2), ...confirmationRiskFlags.slice(0, 2)].slice(0, 6),
    recommendedAction,
    recommendationReason,
    explanation
  };
  const familyScores = ["trend", "momentum", "volatility", "structure", "priceAction", "flow", "regime", "confirmation"].map((fam) => {
    const famMembers = evaluable.filter((s) => familyOf(s.id) === fam);
    const supporting = famMembers.filter((s) => finalDirection !== "WAIT" && s.direction === finalDirection);
    const opposing = famMembers.filter((s) => finalDirection !== "WAIT" && s.direction !== "WAIT" && s.direction !== finalDirection);
    const active = fam === "confirmation" ? confirmationSpec?.status === "ok" : famMembers.length > 0;
    const dir = fam === "confirmation" ? confirmationSpec?.direction ?? "WAIT" : supporting.length > opposing.length ? finalDirection !== "WAIT" ? finalDirection : "WAIT" : opposing.length > supporting.length ? finalDirection === "CALL" ? "PUT" : finalDirection === "PUT" ? "CALL" : "WAIT" : "WAIT";
    const score = famMembers.reduce((acc, s) => acc + (s.direction === finalDirection && finalDirection !== "WAIT" ? 1 : s.direction !== "WAIT" && finalDirection !== "WAIT" && s.direction !== finalDirection ? -1 : 0), 0);
    const weighted = famMembers.reduce((acc, s, idx) => {
      const red = idx === 0 ? 1 : idx === 1 ? 0.55 : 0.35;
      const base = weightFor(s, weightCtx);
      if (finalDirection !== "WAIT" && s.direction === finalDirection) return acc + base * red;
      if (finalDirection !== "WAIT" && s.direction !== "WAIT" && s.direction !== finalDirection) return acc - base * red * 0.5;
      return acc;
    }, 0);
    return {
      family: fam,
      direction: dir,
      score,
      weightedScore: Number(weighted.toFixed(3)),
      activeSpecialists: famMembers.map((s) => s.id),
      supportingSpecialists: supporting.map((s) => s.id),
      opposingSpecialists: opposing.map((s) => s.id),
      note: fam === "momentum" ? `${famMembers.length} indicador(es) contam como 1 fam\xEDlia.` : void 0
    };
  });
  const familiesOpposing = familyScores.filter((f) => f.direction !== "WAIT" && finalDirection !== "WAIT" && f.direction !== finalDirection && f.opposingSpecialists.length > 0).map((f) => f.family);
  const familiesNeutral = ["trend", "momentum", "volatility", "structure", "priceAction", "flow", "regime", "confirmation"].filter((f) => !familiesSupporting.includes(f) && !familiesOpposing.includes(f));
  const finalReason = noTrade ? blockReasons[0] || "NO_TRADE por risco/contexto." : blocked ? blockReasons[0] || "WAIT por falta de conflu\xEAncia/confirmacao." : `${finalDirection} com ${independentSupportCount}/8 fam\xEDlias, qualidade ${setupQuality}/100, R/R ${formatRR(rrRatio)}.`;
  const audit = {
    mode: modeConfig.mode,
    familyScores,
    familiesSupporting,
    familiesOpposing,
    familiesNeutral,
    independentSupportCount,
    minFamiliesRequired: modeConfig.minFamilies,
    rawSetupQuality,
    finalSetupQuality: setupQuality,
    capsApplied: caps.filter((c) => c.applied),
    redundancyPenalty,
    rrRatio,
    rrMin: modeConfig.minRR,
    scoreGap: Number(scoreGap.toFixed(3)),
    blocks: unique(blockReasons),
    finalReason,
    hardChopBlock,
    playbooksDetected: finalDirection === "CALL" ? playbooksCall : finalDirection === "PUT" ? playbooksPut : unique([...playbooksCall, ...playbooksPut])
  };
  for (const w of softWarnings) reasons.push(`Aviso: ${w}`);
  for (const w of confirmationContradictions.slice(0, 4)) reasons.push(`Confirma\xE7\xE3o/contradi\xE7\xE3o: ${w}`);
  for (const w of confirmationRiskFlags.slice(0, 4)) reasons.push(`Risco (confirma\xE7\xE3o): ${w}`);
  const scoreExplainParts = [];
  scoreExplainParts.push(`concord\xE2ncia=${formatNum(agreementRatio * 100, 0)}%`);
  scoreExplainParts.push(`fam\xEDlias independentes=${familyCount}/8`);
  if (alignmentBonus > 0) scoreExplainParts.push(`alinhamento familiar=+${formatNum(alignmentBonus, 1)}`);
  if (gapBonus > 0) scoreExplainParts.push(`gap dire\xE7\xE3o=+${formatNum(gapBonus, 1)}`);
  if (playbookBonus > 0) scoreExplainParts.push(`playbook=+${playbookBonus}`);
  if (conflictPenalty > 0) scoreExplainParts.push(`conflitos=-${formatNum(conflictPenalty, 1)}`);
  if (qualityPenalty > 0) scoreExplainParts.push(`qualidade/dados=-${formatNum(qualityPenalty, 1)}`);
  if (chopPenalty > 0) scoreExplainParts.push(`chop/lateral=-${chopPenalty}`);
  if (weakGapPenalty > 0) scoreExplainParts.push(`gap fraco=-${weakGapPenalty}`);
  if (noPlaybookPenalty > 0) scoreExplainParts.push(`sem playbook=-${noPlaybookPenalty}`);
  if (redundancyPenalty > 0) scoreExplainParts.push(`redund\xE2ncia=-${redundancyPenalty}`);
  if (rrPenalty > 0) scoreExplainParts.push(`R/R=-${rrPenalty}`);
  if (fakeoutPenalty > 0) scoreExplainParts.push(`fakeout=-${fakeoutPenalty}`);
  if (formingCandlePenalty > 0) scoreExplainParts.push(`candle em forma\xE7\xE3o=-${formingCandlePenalty}`);
  if (unknownTfPenalty > 0) scoreExplainParts.push(`TF desconhecido=-${unknownTfPenalty}`);
  if (ambiguousStructurePenalty > 0) scoreExplainParts.push(`estrutura amb\xEDgua=-${ambiguousStructurePenalty}`);
  if (transitionPenalty > 0) scoreExplainParts.push(`transi\xE7\xE3o de regime=-${transitionPenalty}`);
  if (macroMicroConflictPenalty > 0) scoreExplainParts.push(`conflito macro/micro=-${macroMicroConflictPenalty}`);
  if (lowFamilyPenalty > 0) scoreExplainParts.push(`poucas fam\xEDlias=-${lowFamilyPenalty}`);
  if (rawSetupQuality !== setupQuality) scoreExplainParts.push(`cap aplicado: ${rawSetupQuality}->${setupQuality}`);
  if (blocked) scoreExplainParts.push("bloqueio final aplicado");
  reasons.push(`Composi\xE7\xE3o do score (${setupQuality}/100, qualidade t\xE9cnica; N\xC3O \xE9 probabilidade de acerto): ${scoreExplainParts.join(", ")}.`);
  const nextDir = nextCandleSpec?.direction ?? "WAIT";
  const nextConfDisplay = nextConf;
  const nextBias = typeof nextMeta?.nextCandleBias === "string" ? nextMeta.nextCandleBias : nextDir;
  const aiSummary = finalDirection === "WAIT" ? `Sem entrada clara agora. ${recommendedAction === "NO_TRADE" ? "N\xC3O OPERAR" : "Aguardar confirma\xE7\xE3o"} (${independentSupportCount}/8 fam\xEDlias, qualidade ${setupQuality}/100). Pr\xF3ximo candle: vi\xE9s ${nextBias} (${nextConfDisplay}%)${nextBias !== "WAIT" ? " - sem gatilho/conflu\xEAncia suficiente para entrada." : "."}` : `${finalDirection} detectado com ${independentSupportCount}/8 fam\xEDlias, qualidade ${setupQuality}/100, modo ${signalSpeed}${matchedPlaybooks.length ? `, playbooks: ${matchedPlaybooks.join("+")}` : ""}. R/R ${formatRR(rrRatio)}. Entrada: aguardar fechamento do candle atual.`;
  const consensus = {
    signal: dirToSignal(finalDirection),
    direction: finalDirection,
    setupQuality,
    statisticalProbability,
    confidenceLabel,
    blocked,
    blockReasons: blocked ? unique(blockReasons) : [],
    reasons,
    conflicts,
    agreementCount: dominantCount,
    totalEvaluated: evaluable.length,
    supportScore: Number(supportScore.toFixed(2)),
    opposeScore: Number(opposeScore.toFixed(2)),
    neutralScore: Number(neutralScore.toFixed(2)),
    entryWindow,
    expirationSuggestion,
    expirationBasis,
    opportunityScore,
    opportunityLabel: "Qualidade do setup (n\xE3o \xE9 probabilidade de acerto)",
    signalSpeed,
    expirationMinutes,
    expirationSeconds,
    expirationAlt,
    aiSummary,
    entryTimeExact,
    entryTimeBasis,
    nextCandleDirection: nextDir,
    nextCandleConfidence: nextConfDisplay,
    nextCandleBias: nextBias,
    confluence,
    diagnostics,
    noTrade,
    noTradeReason: noTrade ? blockReasons[0] || "Contexto desfavor\xE1vel/qualidade insuficiente." : null,
    confirmationChecklist: Array.isArray(confirmationMeta.checklist) ? confirmationMeta.checklist : [],
    riskItems: Array.isArray(confirmationMeta.riskItems) ? confirmationMeta.riskItems : [],
    riskProfile: modeConfig.mode,
    audit,
    rrRatio,
    mode: modeConfig.mode
  };
  return consensus;
}

// src/__test_part5__.ts
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}
function makeCandles(n, trend = "up") {
  const out = [];
  let price = 100;
  for (let i = 0; i < n; i++) {
    let drift = 0;
    if (trend === "up") drift = 0.35;
    if (trend === "down") drift = -0.35;
    if (trend === "flat") drift = 0;
    if (trend === "chop") drift = i % 2 === 0 ? 0.45 : -0.45;
    const noise = (i % 5 - 2) * 0.03;
    const open = price;
    const close = price + drift + noise;
    const high = Math.max(open, close) + 0.2 + i % 3 * 0.02;
    const low = Math.min(open, close) - 0.2 - i % 2 * 0.02;
    const bodyTop = Math.max(open, close);
    const bodyBottom = Math.min(open, close);
    const range = Math.max(high - low, 1e-4);
    const body = Math.max(Math.abs(close - open), 1e-4);
    out.push({
      index: i,
      x: i,
      open,
      close,
      high,
      low,
      bodyTop,
      bodyBottom,
      wickTop: Math.max(0, high - bodyTop),
      wickBottom: Math.max(0, bodyBottom - low),
      color: close >= open ? "green" : "red",
      range,
      body,
      upperWick: Math.max(0, high - bodyTop),
      lowerWick: Math.max(0, bodyBottom - low),
      possiblyForming: false
    });
    price = close;
  }
  return out;
}
function makeExtraction(candles, overrides = {}) {
  const closes = candles.map((c) => c.close);
  return {
    ok: true,
    imageWidth: 1200,
    imageHeight: 800,
    chartArea: { x: 50, y: 50, width: 1e3, height: 600 },
    candles,
    priceMin: Math.min(...closes),
    priceMax: Math.max(...closes),
    scale: "pixel-normalized",
    timeframe: "M1",
    timeframeReason: "test",
    asset: "TEST",
    marketType: "standard",
    qualityScore: 80,
    qualityIssues: [],
    notes: [],
    ...overrides
  };
}
function makeIntegrity(overrides = {}) {
  return {
    status: "ok",
    score: 90,
    issues: [],
    checks: [],
    recommendedAction: "OK",
    severitySummary: { bloqueia: 0, alerta: 0, info: 0 },
    anomalies: [],
    moduleReadiness: [],
    dataClass: "suficiente",
    ...overrides
  };
}
function makeSpecialist(partial) {
  return {
    status: "ok",
    direction: "WAIT",
    technicalConfidence: 50,
    dataQuality: 80,
    evidences: [],
    missing: [],
    justification: "",
    ...partial
  };
}
function test(name, fn) {
  try {
    fn();
    console.log(`OK  - ${name}`);
  } catch (e) {
    console.error(`FAIL- ${name}`);
    console.error(e?.stack || e);
    process.exit(1);
  }
}
test("14.1/14.2 advancedMomentum marca VWAP como proxy limitado e aplica teto de fam\xEDlia momentum", () => {
  const candles = makeCandles(80, "up");
  const r = analyzeAdvancedMomentum(candles);
  const meta = r.result.meta || {};
  assert(meta.vwapIsProxy === true, "VWAP deve ser marcado como proxy");
  assert(meta.vwapContribution?.proxy === true, "contribui\xE7\xE3o VWAP deve ser proxy");
  assert(meta.vwapContribution?.cap === 0.35, "cap VWAP proxy deve ser 0.35");
  assert(meta.familyMomentum?.cap === 2.5, "cap fam\xEDlia momentum deve ser 2.5");
  assert(meta.familyMomentum?.appliedBull <= 2.5 + 1e-9, "appliedBull n\xE3o pode ultrapassar cap");
  assert(meta.familyMomentum?.appliedBear <= 2.5 + 1e-9, "appliedBear n\xE3o pode ultrapassar cap");
  const text = r.result.evidences.map((e) => `${e.label} ${e.value} ${e.detail || ""}`).join(" | ").toLowerCase();
  assert(text.includes("proxy"), "evid\xEAncias devem explicitar proxy");
  assert(text.includes("fam\xEDlia momentum"), "evid\xEAncias devem mostrar fam\xEDlia momentum");
});
test("15.1 scalper isolado sem contexto retorna WAIT (n\xE3o decide sozinho)", () => {
  const candles = makeCandles(80, "up");
  const r = analyzeScalper(candles);
  assert(r.result.direction === "WAIT", `esperado WAIT, recebido ${r.result.direction}`);
  const meta = r.result.meta || {};
  assert(meta.blockedByIsolation === true || meta.hasContext === false, "deve sinalizar bloqueio por isolamento");
});
test("15.3 scalper bloqueia em chop/altern\xE2ncia alta e retorna NEUTRAL", () => {
  const candles = makeCandles(80, "chop");
  const r = analyzeScalper(candles, {
    trendDirection: "CALL",
    structureDirection: "CALL",
    regimeAvoid: true,
    regimeChopStrong: true,
    adx14: 12,
    efficiency: 0.1,
    alternations: 5,
    mode: "conservador"
  });
  assert(r.result.direction === "WAIT", `esperado WAIT em chop, recebido ${r.result.direction}`);
});
test("15.2 scalper conservador por padr\xE3o e mais restritivo que agressivo", () => {
  const candles = makeCandles(80, "up");
  const conservative = analyzeScalper(candles, { trendDirection: "CALL", structureDirection: "CALL", regimeAvoid: false, regimeChopStrong: false, adx14: 28, efficiency: 0.6, alternations: 1, mode: "conservador" });
  const aggressive = analyzeScalper(candles, { trendDirection: "CALL", structureDirection: "CALL", regimeAvoid: false, regimeChopStrong: false, adx14: 28, efficiency: 0.6, alternations: 1, mode: "agressivo" });
  assert(conservative.result.meta.mode === "conservador", "modo conservador esperado");
  assert(aggressive.result.meta.mode === "agressivo", "modo agressivo esperado");
  const cBlocked = conservative.result.direction === "WAIT" ? 1 : 0;
  const aBlocked = aggressive.result.direction === "WAIT" ? 1 : 0;
  assert(aBlocked <= cBlocked, "agressivo n\xE3o deve ser mais restritivo que conservador no mesmo contexto bom");
});
test("16.1/16.2/16.4 master usa r\xF3tulo n\xE3o-probabil\xEDstico, limita opportunity por bloqueios e evita expira\xE7\xE3o determin\xEDstica sem TF", () => {
  const candles = makeCandles(80, "up");
  const bad = analyzeMasterDecision(candles, {
    timeframe: "UNKNOWN",
    regimeAvoid: true,
    regimeChopStrong: true,
    regimeLabel: "Lateral/Chop",
    conflictStructural: true,
    dataPartial: true,
    qualityScore: 30
  });
  assert(bad.opportunityScore <= 55, `opportunityScore deve ser limitado (<=55), recebido ${bad.opportunityScore}`);
  const meta = bad.result.meta || {};
  assert(String(meta.opportunityLabel || "").toLowerCase().includes("n\xE3o \xE9 probabilidade"), "label deve deixar claro que n\xE3o \xE9 probabilidade");
  assert(bad.expirationMinutes === null, "TF desconhecido n\xE3o deve gerar minutos determin\xEDsticos");
  assert(typeof bad.expirationAlt === "string" && bad.expirationAlt.toLowerCase().includes("curta"), "TF desconhecido deve sugerir faixa curta/m\xE9dia");
});
test("17.1/17.5 nextCandle em chop forte fica NEUTRAL com baixa confian\xE7a e sem gatilho acion\xE1vel", () => {
  const candles = makeCandles(80, "chop");
  const r = analyzeNextCandle(candles, { qualityScore: 80, timeframe: "M1", lastCandleForming: false });
  assert(r.projection.direction === "WAIT", `dire\xE7\xE3o acion\xE1vel deve ser WAIT em chop, recebido ${r.projection.direction}`);
  assert(r.projection.triggerConfirmed === false, "gatilho n\xE3o deve estar confirmado em chop");
  assert(r.projection.confidence <= 60, `confian\xE7a deve ser baixa/moderada em chop, recebido ${r.projection.confidence}`);
  assert(r.projection.outputLabel === "SCORE_HEURISTICO", "r\xF3tulo deve ser SCORE_HEURISTICO");
});
test("17.3 nextCandle limita proje\xE7\xE3o quando candle est\xE1 formando / qualidade baixa", () => {
  const candles = makeCandles(80, "up");
  candles[candles.length - 1] = { ...candles[candles.length - 1], possiblyForming: true };
  const r = analyzeNextCandle(candles, { qualityScore: 30, timeframe: "M1", lastCandleForming: true });
  assert(r.projection.direction === "WAIT", "candle formando n\xE3o deve gerar dire\xE7\xE3o acion\xE1vel");
  assert(r.projection.triggerConfirmed === false, "sem gatilho com candle formando");
  assert(r.projection.confidence <= 55, "confian\xE7a deve ser limitada com candle formando/qualidade baixa");
});
test("18.2/18.3/18.4 confirmation gera checklist, taxonomia de risco e no-trade zone", () => {
  const candles = makeCandles(80, "chop");
  const extraction = makeExtraction(candles, { qualityScore: 80, timeframe: "M1" });
  const integrity = makeIntegrity();
  const specs = [
    makeSpecialist({ id: "trend", name: "Trend", role: "t", direction: "CALL" }),
    makeSpecialist({ id: "structure", name: "Structure", role: "s", direction: "PUT" }),
    makeSpecialist({ id: "priceAction", name: "PA", role: "p", direction: "CALL" })
  ];
  const conf = analyzeConfirmation({
    specialists: specs,
    candles,
    extraction,
    dataIntegrity: integrity,
    riskProfile: "conservador",
    adx14: 12,
    bbPercentB: 0.5,
    bbBandwidth: 5e-3,
    hasClearTrigger: false,
    regimeAvoid: true,
    regimeLabel: "Lateral/Chop"
  });
  const meta = conf.meta || {};
  assert(Array.isArray(meta.checklist) && meta.checklist.length >= 5, "checklist deve existir");
  assert(Array.isArray(meta.riskItems) && meta.riskItems.length > 0, "riskItems deve existir");
  const cats = new Set(meta.riskItems.map((r) => r.type));
  assert(cats.has("RISCO_MERCADO") || cats.has("RISCO_CONFLITO") || cats.has("RISCO_DADO") || cats.has("RISCO_EXECUCAO"), "taxonomia deve estar presente");
  assert(meta.noTradeZone === true, "no-trade zone deve ser detectada neste cen\xE1rio");
  assert(meta.verdict === "NO_TRADE" || meta.verdict === "WAIT_CONFIRMATION", "veredito deve bloquear opera\xE7\xE3o");
});
test("18.1 integra\xE7\xE3o: NO_TRADE da confirma\xE7\xE3o n\xE3o vira CALL no consenso", () => {
  const candles = makeCandles(80, "up");
  const extraction = makeExtraction(candles, { qualityScore: 85, timeframe: "M1" });
  const integrity = makeIntegrity();
  const specialists = [
    makeSpecialist({ id: "trend", name: "Trend", role: "t", direction: "CALL", technicalConfidence: 85 }),
    makeSpecialist({ id: "momentum", name: "Momentum", role: "m", direction: "CALL", technicalConfidence: 82 }),
    makeSpecialist({ id: "structure", name: "Structure", role: "s", direction: "CALL", technicalConfidence: 80 }),
    makeSpecialist({ id: "priceAction", name: "PA", role: "p", direction: "CALL", technicalConfidence: 80 }),
    makeSpecialist({ id: "bollinger", name: "BB", role: "b", direction: "CALL", technicalConfidence: 75 }),
    makeSpecialist({ id: "macd", name: "MACD", role: "macd", direction: "CALL", technicalConfidence: 78 }),
    makeSpecialist({ id: "stochastic", name: "Stoch", role: "st", direction: "CALL", technicalConfidence: 74 }),
    makeSpecialist({ id: "volumeFlow", name: "Flow", role: "f", direction: "CALL", technicalConfidence: 70 }),
    makeSpecialist({ id: "regime", name: "Regime", role: "r", direction: "CALL", technicalConfidence: 70, meta: { regimeLabel: "Tend\xEAncia", avoid: false, adx14: 28 } }),
    makeSpecialist({ id: "nextCandle", name: "Next", role: "n", direction: "CALL", technicalConfidence: 75, meta: { nextCandleConfidence: 75, nextCandleBias: "CALL" } }),
    makeSpecialist({
      id: "confirmation",
      name: "Confirmation",
      role: "c",
      direction: "WAIT",
      status: "ok",
      technicalConfidence: 20,
      meta: { verdict: "NO_TRADE", confirmationScore: 20, confirmations: [], contradictions: ["x"], riskFlags: ["y"], blocksExecution: true, sovereign: true }
    })
  ];
  const consensus = buildConsensus({ extraction, specialists, candles, support: 99, resistance: 101, analysisTime: /* @__PURE__ */ new Date("2026-01-01T12:00:00Z") });
  assert(consensus.direction === "WAIT", `NO_TRADE n\xE3o pode virar ${consensus.direction}`);
  assert(consensus.signal === "HOLD", `sinal deve ser HOLD, recebido ${consensus.signal}`);
  assert(consensus.noTrade === true, "noTrade deve ser true");
  assert(consensus.blocked === true, "blocked deve ser true");
  assert(consensus.entryTimeExact === null, "n\xE3o deve haver hor\xE1rio de entrada");
  assert(consensus.expirationSeconds === null && consensus.expirationMinutes === null, "n\xE3o deve haver expira\xE7\xE3o determin\xEDstica");
});
test("18.1 integra\xE7\xE3o: WAIT_CONFIRMATION da confirma\xE7\xE3o n\xE3o vira PUT no consenso", () => {
  const candles = makeCandles(80, "down");
  const extraction = makeExtraction(candles, { qualityScore: 85, timeframe: "M1" });
  const specialists = [
    makeSpecialist({ id: "trend", name: "Trend", role: "t", direction: "PUT", technicalConfidence: 85 }),
    makeSpecialist({ id: "momentum", name: "Momentum", role: "m", direction: "PUT", technicalConfidence: 82 }),
    makeSpecialist({ id: "structure", name: "Structure", role: "s", direction: "PUT", technicalConfidence: 80 }),
    makeSpecialist({ id: "priceAction", name: "PA", role: "p", direction: "PUT", technicalConfidence: 80 }),
    makeSpecialist({ id: "bollinger", name: "BB", role: "b", direction: "PUT", technicalConfidence: 75 }),
    makeSpecialist({ id: "macd", name: "MACD", role: "macd", direction: "PUT", technicalConfidence: 78 }),
    makeSpecialist({ id: "stochastic", name: "Stoch", role: "st", direction: "PUT", technicalConfidence: 74 }),
    makeSpecialist({ id: "volumeFlow", name: "Flow", role: "f", direction: "PUT", technicalConfidence: 70 }),
    makeSpecialist({ id: "regime", name: "Regime", role: "r", direction: "PUT", technicalConfidence: 70, meta: { regimeLabel: "Tend\xEAncia", avoid: false, adx14: 28 } }),
    makeSpecialist({ id: "nextCandle", name: "Next", role: "n", direction: "PUT", technicalConfidence: 75, meta: { nextCandleConfidence: 75, nextCandleBias: "PUT" } }),
    makeSpecialist({
      id: "confirmation",
      name: "Confirmation",
      role: "c",
      direction: "WAIT",
      status: "ok",
      technicalConfidence: 35,
      meta: { verdict: "WAIT_CONFIRMATION", confirmationScore: 35, confirmations: [], contradictions: ["x"], riskFlags: ["y"], blocksExecution: true, sovereign: true }
    })
  ];
  const consensus = buildConsensus({ extraction, specialists, candles, support: 99, resistance: 101, analysisTime: /* @__PURE__ */ new Date("2026-01-01T12:00:00Z") });
  assert(consensus.direction === "WAIT", `WAIT_CONFIRMATION n\xE3o pode virar ${consensus.direction}`);
  assert(consensus.signal === "HOLD", `sinal deve ser HOLD, recebido ${consensus.signal}`);
  assert(consensus.blocked === true, "blocked deve ser true");
  assert(consensus.entryTimeExact === null, "n\xE3o deve haver hor\xE1rio de entrada");
});
test("18.1 integra\xE7\xE3o: integridade NO_TRADE/corrompido bloqueia sinal", () => {
  const candles = makeCandles(80, "up");
  const extraction = makeExtraction(candles, { qualityScore: 85, timeframe: "M1" });
  const specialists = [
    makeSpecialist({ id: "trend", name: "Trend", role: "t", direction: "CALL", technicalConfidence: 85 }),
    makeSpecialist({ id: "momentum", name: "Momentum", role: "m", direction: "CALL", technicalConfidence: 82 }),
    makeSpecialist({ id: "structure", name: "Structure", role: "s", direction: "CALL", technicalConfidence: 80 }),
    makeSpecialist({ id: "priceAction", name: "PA", role: "p", direction: "CALL", technicalConfidence: 80 }),
    makeSpecialist({ id: "dataIntegrity", name: "Integrity", role: "d", direction: "WAIT", technicalConfidence: 10, meta: { report: { recommendedAction: "NO_TRADE", dataClass: "corrompido", score: 10 } } }),
    makeSpecialist({ id: "confirmation", name: "Confirmation", role: "c", direction: "WAIT", status: "ok", technicalConfidence: 10, meta: { verdict: "NO_TRADE", confirmationScore: 10, confirmations: [], contradictions: [], riskFlags: ["dados"], blocksExecution: true, sovereign: true } })
  ];
  const consensus = buildConsensus({ extraction, specialists, candles, support: 99, resistance: 101, analysisTime: /* @__PURE__ */ new Date("2026-01-01T12:00:00Z") });
  assert(consensus.direction === "WAIT", `dados corrompidos n\xE3o podem virar ${consensus.direction}`);
  assert(consensus.noTrade === true, "noTrade deve ser true");
});
console.log("\nAll part 5 tests passed.");
