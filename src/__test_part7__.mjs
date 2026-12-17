// src/lib/engine/types.ts
var RESULT_SCHEMA_VERSION = "2.0.0";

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
function getBrasiliaTimeFull(date = /* @__PURE__ */ new Date()) {
  try {
    const parts = new Intl.DateTimeFormat("pt-BR", {
      timeZone: "America/Sao_Paulo",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false
    }).formatToParts(date);
    const hh = parts.find((p) => p.type === "hour")?.value ?? "00";
    const mm = parts.find((p) => p.type === "minute")?.value ?? "00";
    const ss = parts.find((p) => p.type === "second")?.value ?? "00";
    return `${hh}:${mm}:${ss}`;
  } catch {
    return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}:${String(date.getSeconds()).padStart(2, "0")}`;
  }
}
function median(values) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

// src/lib/engine/vision.ts
function isGreen(r, g, b) {
  if (g < 55) return false;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const sat = max === 0 ? 0 : (max - min) / max;
  const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  if (luma < 25) return false;
  if (sat < 0.16) return false;
  return g > r * 1.12 && g >= b * 0.95 && g - r >= 8;
}
function isRed(r, g, b) {
  if (r < 55) return false;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const sat = max === 0 ? 0 : (max - min) / max;
  const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  if (luma < 25) return false;
  if (sat < 0.16) return false;
  return r > g * 1.15 && r > b * 1.08 && r - g >= 8;
}
function loadImage(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Falha ao carregar imagem para an\xC3\xA1lise visual."));
    img.src = dataUrl;
  });
}
function detectChartArea(data, width, height) {
  let minX = width, minY = height, maxX = 0, maxY = 0;
  let found = 0;
  const step = 2;
  const rowCounts = new Array(Math.ceil(height / step)).fill(0);
  const rowMinX = new Array(Math.ceil(height / step)).fill(width);
  const rowMaxX = new Array(Math.ceil(height / step)).fill(0);
  for (let y = 0; y < height; y += step) {
    const ri = Math.floor(y / step);
    for (let x = 0; x < width; x += step) {
      const i = (y * width + x) * 4;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      if (isGreen(r, g, b) || isRed(r, g, b)) {
        found++;
        rowCounts[ri]++;
        if (x < rowMinX[ri]) rowMinX[ri] = x;
        if (x > rowMaxX[ri]) rowMaxX[ri] = x;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (found > 80 && maxX > minX + 40 && maxY > minY + 30) {
    const bands = [];
    let cur = null;
    for (let ri = 0; ri < rowCounts.length; ri++) {
      const y2 = ri * step;
      const active = rowCounts[ri] > 0;
      if (active) {
        if (!cur) cur = { y0: y2, y1: y2, total: rowCounts[ri], minX: rowMinX[ri], maxX: rowMaxX[ri] };
        else {
          cur.y1 = y2;
          cur.total += rowCounts[ri];
          cur.minX = Math.min(cur.minX, rowMinX[ri]);
          cur.maxX = Math.max(cur.maxX, rowMaxX[ri]);
        }
      } else if (cur) {
        bands.push(cur);
        cur = null;
      }
    }
    if (cur) bands.push(cur);
    const merged = [];
    for (const b of bands) {
      const last = merged[merged.length - 1];
      if (last && b.y0 - last.y1 <= Math.max(12, height * 0.025)) {
        last.y1 = b.y1;
        last.total += b.total;
        last.minX = Math.min(last.minX, b.minX);
        last.maxX = Math.max(last.maxX, b.maxX);
      } else merged.push({ ...b });
    }
    let chosen = merged[0];
    for (const b of merged) {
      if (!chosen) {
        chosen = b;
        continue;
      }
      const areaB = (b.y1 - b.y0) * Math.max(1, b.maxX - b.minX);
      const areaC = (chosen.y1 - chosen.y0) * Math.max(1, chosen.maxX - chosen.minX);
      const bScore = b.total + areaB * 0.02 + (b.y0 < height * 0.55 ? b.total * 0.25 : 0);
      const cScore = chosen.total + areaC * 0.02 + (chosen.y0 < height * 0.55 ? chosen.total * 0.25 : 0);
      if (bScore > cScore) chosen = b;
    }
    if (chosen && chosen.maxX - chosen.minX > 40 && chosen.y1 - chosen.y0 > 30) {
      minX = chosen.minX;
      maxX = chosen.maxX;
      minY = chosen.y0;
      maxY = chosen.y1;
    }
    const padX = Math.round(width * 0.03);
    const padY = Math.round(height * 0.04);
    const x = clamp(minX - padX, 0, width - 1);
    const y = clamp(minY - padY, 0, height - 1);
    const right2 = clamp(maxX + padX, 0, width - 1);
    const bottom2 = clamp(maxY + padY, y + 40, height - 1);
    return { x, y, width: Math.max(1, right2 - x), height: Math.max(1, bottom2 - y) };
  }
  const left = Math.round(width * 0.04);
  const top = Math.round(height * 0.1);
  const right = Math.round(width * 0.96);
  const bottom = Math.round(height * 0.72);
  return { x: left, y: top, width: Math.max(1, right - left), height: Math.max(1, bottom - top) };
}
function detectTimeframeHint(_width, _height) {
  return {
    timeframe: "UNKNOWN",
    reason: "O timeframe n\xC3\xA3o p\xC3\xB4de ser lido automaticamente da imagem (OCR de UI n\xC3\xA3o integrado). O motor analisa a estrutura vis\xC3\xADvel dos candles sem assumir M1/M5."
  };
}
function detectMarketTypeFromPixels(_data, _width, _height, _area) {
  return "unknown";
}
function extractChartFromImageData(width, height, fullData) {
  const area = detectChartArea(fullData, width, height);
  const chartData = new Uint8ClampedArray(area.width * area.height * 4);
  for (let y = 0; y < area.height; y++) {
    for (let x = 0; x < area.width; x++) {
      const src = ((area.y + y) * width + (area.x + x)) * 4;
      const dst = (y * area.width + x) * 4;
      chartData[dst] = fullData[src];
      chartData[dst + 1] = fullData[src + 1];
      chartData[dst + 2] = fullData[src + 2];
      chartData[dst + 3] = fullData[src + 3];
    }
  }
  const data = chartData;
  const cols = [];
  for (let x = 0; x < area.width; x++) {
    let green = 0;
    let red = 0;
    let minY = area.height;
    let maxY = -1;
    let bodyMinY = area.height;
    let bodyMaxY = -1;
    for (let y = 0; y < area.height; y++) {
      const i = (y * area.width + x) * 4;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const gHit = isGreen(r, g, b);
      const rHit = isRed(r, g, b);
      if (gHit || rHit) {
        if (gHit) green++;
        if (rHit) red++;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    cols.push({ x, minY, maxY, bodyMinY, bodyMaxY, green, red, total: green + red });
  }
  const smooth = cols.map((c) => c.total);
  const window = 2;
  const smooth2 = smooth.map((_, i) => {
    let s = 0;
    let n = 0;
    for (let k = i - window; k <= i + window; k++) {
      if (k >= 0 && k < smooth.length) {
        s += smooth[k];
        n++;
      }
    }
    return n ? s / n : 0;
  });
  const maxSignal = Math.max(1, ...smooth2);
  const threshold = Math.max(2, maxSignal * 0.12);
  const segments = [];
  let inSeg = false;
  let segStart = 0;
  for (let x = 0; x < smooth2.length; x++) {
    const active = smooth2[x] >= threshold;
    if (active && !inSeg) {
      inSeg = true;
      segStart = x;
    }
    if (!active && inSeg) {
      inSeg = false;
      const end = x - 1;
      if (end - segStart >= 1) segments.push({ start: segStart, end });
    }
  }
  if (inSeg) {
    const end = smooth2.length - 1;
    if (end - segStart >= 1) segments.push({ start: segStart, end });
  }
  const merged = [];
  for (const seg of segments) {
    const prev = merged[merged.length - 1];
    if (prev && seg.start - prev.end <= 2) {
      prev.end = seg.end;
    } else {
      merged.push({ ...seg });
    }
  }
  const widths = merged.map((s) => s.end - s.start + 1).filter((w) => w > 2);
  const typicalWidth = widths.length > 0 ? median(widths) : 6;
  const split = [];
  for (const seg of merged) {
    const w = seg.end - seg.start + 1;
    if (w > typicalWidth * 1.8) {
      const minima = [];
      for (let x = seg.start + 2; x <= seg.end - 2; x++) {
        const v = smooth2[x];
        const isMin = v <= smooth2[x - 1] && v <= smooth2[x + 1] && v <= smooth2[x - 2] && v <= smooth2[x + 2];
        if (isMin && v < maxSignal * 0.35) minima.push(x);
      }
      const cutPoints = [];
      let lastCut = seg.start;
      for (const m of minima) {
        if (m - lastCut >= Math.max(3, typicalWidth * 0.6) && seg.end - m >= Math.max(3, typicalWidth * 0.6)) {
          cutPoints.push(m);
          lastCut = m;
        }
      }
      if (cutPoints.length > 0) {
        let start = seg.start;
        for (const cp of cutPoints) {
          if (cp - 1 - start >= 1) split.push({ start, end: cp - 1 });
          start = cp + 1;
        }
        if (seg.end - start >= 1) split.push({ start, end: seg.end });
        continue;
      }
      const parts = Math.max(1, Math.round(w / typicalWidth));
      const partW = w / parts;
      for (let p = 0; p < parts; p++) {
        const start = Math.round(seg.start + p * partW);
        const end = Math.min(seg.end, Math.round(seg.start + (p + 1) * partW - 1));
        if (end - start >= 1) split.push({ start, end });
      }
    } else {
      split.push(seg);
    }
  }
  const rawCandles = [];
  for (let idx = 0; idx < split.length; idx++) {
    const seg = split[idx];
    let minY = area.height;
    let maxY = -1;
    let green = 0;
    let red = 0;
    const rowHits = Array(area.height).fill(0);
    const rowGreen = Array(area.height).fill(0);
    const rowRed = Array(area.height).fill(0);
    for (let x = seg.start; x <= seg.end; x++) {
      const col = cols[x];
      if (!col || col.total === 0) continue;
      green += col.green;
      red += col.red;
      if (col.minY < minY) minY = col.minY;
      if (col.maxY > maxY) maxY = col.maxY;
      for (let y = col.minY; y <= col.maxY; y++) {
        const i = (y * area.width + x) * 4;
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const gHit = isGreen(r, g, b);
        const rHit = isRed(r, g, b);
        if (gHit || rHit) {
          rowHits[y]++;
          if (gHit) rowGreen[y]++;
          if (rHit) rowRed[y]++;
        }
      }
    }
    if (maxY < minY) continue;
    const segWidth = seg.end - seg.start + 1;
    const minRowPresence = Math.max(1, Math.floor(segWidth * 0.15));
    let trimTop = minY;
    let trimBottom = maxY;
    while (trimTop < trimBottom && rowHits[trimTop] < minRowPresence) trimTop++;
    while (trimBottom > trimTop && rowHits[trimBottom] < minRowPresence) trimBottom--;
    if (trimBottom >= trimTop) {
      minY = trimTop;
      maxY = trimBottom;
    }
    const bodyThreshold = Math.max(2, Math.floor(segWidth * 0.32));
    let bodyMinY = -1;
    let bodyMaxY = -1;
    for (let y = minY; y <= maxY; y++) {
      if (rowHits[y] >= bodyThreshold) {
        if (bodyMinY === -1) bodyMinY = y;
        bodyMaxY = y;
      }
    }
    if (bodyMinY === -1 || bodyMaxY === -1) {
      const hitsInRange = rowHits.slice(minY, maxY + 1).filter((v) => v > 0).sort((a, b) => a - b);
      const medHit = hitsInRange.length ? hitsInRange[Math.floor(hitsInRange.length / 2)] : 1;
      const loose = Math.max(1, Math.floor(medHit * 0.6));
      for (let y = minY; y <= maxY; y++) {
        if (rowHits[y] >= loose) {
          if (bodyMinY === -1) bodyMinY = y;
          bodyMaxY = y;
        }
      }
    }
    if (bodyMinY === -1 || bodyMaxY === -1) {
      bodyMinY = minY;
      bodyMaxY = maxY;
    }
    let bodyGreen = 0;
    let bodyRed = 0;
    for (let y = bodyMinY; y <= bodyMaxY; y++) {
      bodyGreen += rowGreen[y];
      bodyRed += rowRed[y];
    }
    const gScore = bodyGreen > 0 || bodyRed > 0 ? bodyGreen : green;
    const rScore = bodyGreen > 0 || bodyRed > 0 ? bodyRed : red;
    let color = gScore > rScore * 1.08 ? "green" : rScore > gScore * 1.08 ? "red" : "doji";
    const yToPrice = (y) => 1 - y / Math.max(1, area.height - 1);
    const wickTop = yToPrice(minY);
    const wickBottom = yToPrice(maxY);
    const bodyTop = yToPrice(bodyMinY);
    const bodyBottom = yToPrice(bodyMaxY);
    let open;
    let close;
    if (color === "green") {
      open = bodyBottom;
      close = bodyTop;
    } else if (color === "red") {
      open = bodyTop;
      close = bodyBottom;
    } else {
      open = (bodyTop + bodyBottom) / 2;
      close = open;
    }
    const high = Math.max(wickTop, wickBottom, bodyTop, bodyBottom);
    const low = Math.min(wickTop, wickBottom, bodyTop, bodyBottom);
    let body = Math.abs(close - open);
    const range = Math.max(1e-4, high - low);
    let upperWick = high - Math.max(open, close);
    let lowerWick = Math.min(open, close) - low;
    if (body / range <= 0.07 && color !== "doji") {
      color = "doji";
      const mid = (open + close) / 2;
      open = mid;
      close = mid;
      body = 0;
      upperWick = high - mid;
      lowerWick = mid - low;
    }
    const touchesRightEdge = seg.end >= area.width - 3;
    const tooNarrow = segWidth < Math.max(2, typicalWidth * 0.35);
    const incompleteAtEdge = touchesRightEdge && segWidth < Math.max(3, typicalWidth * 0.7);
    rawCandles.push({
      index: idx,
      x: (seg.start + seg.end) / 2,
      open,
      high,
      low,
      close,
      bodyTop,
      bodyBottom,
      wickTop: high,
      wickBottom: low,
      color,
      range,
      body,
      upperWick,
      lowerWick,
      // Conservative: flag only when there is evidence the candle is cut/incomplete.
      possiblyForming: tooNarrow || incompleteAtEdge
    });
  }
  const filtered = rawCandles.filter((c) => c.range > 5e-4);
  filtered.forEach((c, i) => {
    c.index = i;
  });
  const maxCandles = 140;
  const candles = filtered.length > maxCandles ? filtered.slice(-maxCandles) : filtered;
  const qualityIssues = [];
  const notes = [];
  if (candles.length < 10) qualityIssues.push("Poucos candles detectados (m?nimo recomendado: 10).");
  if (candles.length < 20) qualityIssues.push("Quantidade limitada de candles pode reduzir a confiabilidade dos indicadores.");
  if (candles.length === 0) qualityIssues.push("Nenhum candle foi detectado na imagem.");
  if (maxSignal < 8) qualityIssues.push("Baixo contraste/cores de candle pouco detect?veis na imagem.");
  const coloredRatio = foundColoredPixelRatio(data);
  if (coloredRatio < 2e-3) qualityIssues.push("Poucos pixels de candle (verde/vermelho) detectados; a imagem pode n?o ser um gr?fico de candles padr?o.");
  if (coloredRatio > 0.35) qualityIssues.push("Muitos pixels coloridos detectados; pode haver ru?do/elementos de UI afetando a extra??o.");
  const last = candles[candles.length - 1];
  if (last?.possiblyForming) {
    notes.push("O ?ltimo candle parece estar pr?ximo da borda direita ou incompleto; ele foi marcado como possivelmente em forma??o.");
  }
  notes.push("OHLC extra?do por an?lise visual geom?trica (coordenadas normalizadas). N?o ? leitura de feed de pre?os da corretora.");
  notes.push("Quando a escala de pre?o/tempo da UI n?o ? leg?vel por OCR, a an?lise usa normaliza??o visual e indicadores derivados da sequ?ncia extra?da.");
  const timeframeInfo = detectTimeframeHint(width, height);
  const marketType = detectMarketTypeFromPixels(fullData, width, height, area);
  let qualityScore = 100;
  if (candles.length === 0) qualityScore = 5;
  else {
    if (candles.length < 10) qualityScore -= 45;
    else if (candles.length < 20) qualityScore -= 25;
    else if (candles.length < 40) qualityScore -= 10;
    if (coloredRatio < 2e-3) qualityScore -= 30;
    if (coloredRatio > 0.35) qualityScore -= 20;
    if (maxSignal < 8) qualityScore -= 20;
  }
  qualityScore = clamp(Math.round(qualityScore), 0, 100);
  const prices = candles.flatMap((c) => [c.high, c.low]);
  const priceMin = prices.length ? Math.min(...prices) : 0;
  const priceMax = prices.length ? Math.max(...prices) : 1;
  return {
    ok: candles.length >= 5,
    imageWidth: width,
    imageHeight: height,
    chartArea: area,
    candles,
    priceMin,
    priceMax,
    scale: "pixel-normalized",
    timeframe: timeframeInfo.timeframe,
    timeframeReason: timeframeInfo.reason,
    asset: null,
    marketType,
    qualityScore,
    qualityIssues,
    notes
  };
}
async function extractChartFromImage(dataUrl) {
  const img = await loadImage(dataUrl);
  const maxDim = 1600;
  const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
  const width = Math.max(1, Math.round(img.width * scale));
  const height = Math.max(1, Math.round(img.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    return {
      ok: false,
      imageWidth: width,
      imageHeight: height,
      chartArea: null,
      candles: [],
      priceMin: 0,
      priceMax: 1,
      scale: "pixel-normalized",
      timeframe: "UNKNOWN",
      timeframeReason: "Canvas 2D indispon?vel para an?lise visual.",
      asset: null,
      marketType: "unknown",
      qualityScore: 0,
      qualityIssues: ["Canvas 2D indispon?vel."],
      notes: []
    };
  }
  ctx.drawImage(img, 0, 0, width, height);
  const full = ctx.getImageData(0, 0, width, height);
  return extractChartFromImageData(width, height, full.data);
}
function foundColoredPixelRatio(data) {
  let colored = 0;
  let total = 0;
  for (let i = 0; i < data.length; i += 16) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const a = data[i + 3];
    if (a < 10) continue;
    total++;
    if (isGreen(r, g, b) || isRed(r, g, b)) colored++;
  }
  return total === 0 ? 0 : colored / total;
}
function buildVisualSpecialist(extraction, recognition) {
  const candles = extraction.candles;
  const last = candles[candles.length - 1];
  const green = candles.filter((c) => c.color === "green").length;
  const red = candles.filter((c) => c.color === "red").length;
  const doji = candles.filter((c) => c.color === "doji").length;
  const recent = candles.slice(-5);
  const recentGreen = recent.filter((c) => c.color === "green").length;
  const recentRed = recent.filter((c) => c.color === "red").length;
  let direction = "WAIT";
  if (recentGreen >= 4 && recentRed <= 1) direction = "CALL";
  else if (recentRed >= 4 && recentGreen <= 1) direction = "PUT";
  else if (last?.color === "green" && recentGreen > recentRed + 1) direction = "CALL";
  else if (last?.color === "red" && recentRed > recentGreen + 1) direction = "PUT";
  const evidences = [
    { label: "Candles detectados", value: String(candles.length) },
    { label: "Verdes / Vermelhos / Doji", value: `${green} / ${red} / ${doji}` },
    { label: "\xC3\u0161ltimos 5 candles", value: `${recentGreen} verdes, ${recentRed} vermelhos` },
    { label: "Escala", value: extraction.scale === "pixel-normalized" ? "Normalizada por pixels (estimativa visual)" : "Estimada por eixo" },
    { label: "\xC3\x81rea do gr\xC3\xA1fico", value: extraction.chartArea ? `${extraction.chartArea.width}x${extraction.chartArea.height}px` : "N\xC3\xA3o identificada" }
  ];
  if (last) {
    evidences.push({ label: "\xC3\u0161ltimo candle", value: `${last.color.toUpperCase()} (O:${last.open.toFixed(4)} H:${last.high.toFixed(4)} L:${last.low.toFixed(4)} C:${last.close.toFixed(4)})` });
    evidences.push({ label: "\xC3\u0161ltimo candle em forma\xC3\xA7\xC3\xA3o", value: last.possiblyForming ? "Poss\xC3\xADvel" : "N\xC3\xA3o aparente" });
  }
  const missing = [];
  if (candles.length < 10) missing.push("Poucos candles detectados para leitura visual confi\xC3\xA1vel.");
  if (extraction.scale === "pixel-normalized") missing.push("Escala de pre\xC3\xA7o real n\xC3\xA3o confirmada por OCR/eixo (usando normaliza\xC3\xA7\xC3\xA3o visual).");
  if (extraction.timeframe === "UNKNOWN") missing.push("Timeframe n\xC3\xA3o identificado automaticamente na imagem.");
  if (extraction.marketType === "unknown") missing.push("Tipo de mercado (OTC/standard) n\xC3\xA3o identificado automaticamente.");
  if (recognition) {
    const identified = recognition.indicators.filter((i) => i.status === "IDENTIFICADO");
    const partial = recognition.indicators.filter((i) => i.status === "PARCIAL");
    evidences.push({ label: "Reconhecimento de indicadores (cores)", value: `${identified.length} identificado(s), ${partial.length} parcial(is)` });
    evidences.push({ label: "Plataforma (paleta)", value: `${recognition.platformUsed}${recognition.platformAutoDetected ? " (auto)" : " (manual)"}` });
    if (recognition.platformDetected && recognition.platformDetected !== "unknown") {
      evidences.push({ label: "Plataforma detectada", value: recognition.platformDetected });
    }
    evidences.push({ label: "Legenda detectada", value: recognition.legend.detected ? `Sim (${recognition.legend.entries.length} entrada(s))` : "N\xC3\xA3o" });
    if (recognition.panels.length > 0) {
      evidences.push({ label: "Pain\xC3\xA9is detectados", value: recognition.panels.map((p) => p.kind).join(", ") });
    }
    for (const ind of recognition.indicators) {
      const conf = ind.confidenceReasons?.length ? ` | motivos: ${ind.confidenceReasons.filter((r) => r.impact !== 0).slice(0, 3).map((r) => `${r.factor}:${r.impact > 0 ? "+" : ""}${r.impact}`).join(", ")}` : "";
      const legend = ind.legendMatch?.matched ? ` | legenda:${ind.legendMatch.text ?? "ok"}` : "";
      const amb = ind.ambiguous ? " | amb\xC3\xADguo/candidato" : "";
      evidences.push({ label: `${ind.name}`, value: `${ind.status}${ind.detectedColor ? ` (${ind.detectedColor})` : ""}${legend}${amb}${conf}` });
    }
    if (recognition.warnings.length > 0) {
      missing.push(...recognition.warnings.slice(0, 4));
    }
  }
  return {
    id: "visual",
    name: "IA 01 - Vis\xC3\xA3o do Gr\xC3\xA1fico",
    role: "Extra\xC3\xA7\xC3\xA3o visual de candles, OHLC aproximado e reconhecimento de indicadores por cor/posi\xC3\xA7\xC3\xA3o/geometria/legenda",
    status: extraction.ok ? "ok" : "blocked",
    direction,
    technicalConfidence: clamp(Math.round(extraction.qualityScore * 0.55 + (recognition?.overallQuality ?? 0) * 0.2), 0, 85),
    dataQuality: clamp(Math.round(extraction.qualityScore * 0.75 + (recognition?.overallQuality ?? 0) * 0.25), 0, 100),
    evidences,
    missing,
    justification: [
      `Extra\xC3\xA7\xC3\xA3o visual concluiu com ${candles.length} candles detectados.`,
      recognition ? `Reconhecimento de indicadores por cor: ${recognition.indicators.filter((i) => i.status === "IDENTIFICADO").length} identificado(s), ${recognition.indicators.filter((i) => i.status === "PARCIAL").length} parcial(is).` : "",
      recognition ? `Plataforma: ${recognition.platformUsed}${recognition.platformAutoDetected ? " (auto)" : " (manual)"}; legenda: ${recognition.legend.detected ? "detectada" : "n\xC3\xA3o detectada"}.` : "",
      extraction.notes[0] ?? "",
      extraction.qualityIssues[0] ?? "",
      "A dire\xC3\xA7\xC3\xA3o visual isolada n\xC3\xA3o \xC3\xA9 confirma\xC3\xA7\xC3\xA3o de entrada; serve como base para os demais especialistas."
    ].filter(Boolean).join(" "),
    meta: {
      imageWidth: extraction.imageWidth,
      imageHeight: extraction.imageHeight,
      candlesDetected: candles.length,
      qualityScore: extraction.qualityScore,
      colorRecognition: recognition ?? null
    }
  };
}

// src/lib/engine/colorRecognition.ts
var PALETTES = {
  iq_option: {
    platform: "iq_option",
    label: "IQ Option",
    theme: "dark",
    ema20: { r: 255, g: 215, b: 0 },
    ema50: { r: 0, g: 191, b: 255 },
    ema100: { r: 255, g: 140, b: 0 },
    ema200: { r: 255, g: 255, b: 255 },
    bb: { r: 0, g: 229, b: 255 },
    bbMiddle: { r: 160, g: 160, b: 160 },
    rsi: { r: 192, g: 132, b: 252 },
    rsiOb: { r: 255, g: 82, b: 82 },
    rsiOs: { r: 0, g: 200, b: 83 },
    macdLine: { r: 0, g: 188, b: 212 },
    macdSignal: { r: 255, g: 152, b: 0 },
    macdHistUp: { r: 38, g: 166, b: 154 },
    macdHistDown: { r: 239, g: 83, b: 80 },
    stochK: { r: 33, g: 150, b: 243 },
    stochD: { r: 255, g: 152, b: 0 },
    vwap: { r: 156, g: 39, b: 176 },
    volumeUp: { r: 38, g: 166, b: 154 },
    volumeDown: { r: 239, g: 83, b: 80 }
  },
  tradingview_dark: {
    platform: "tradingview_dark",
    label: "TradingView (Dark)",
    theme: "dark",
    ema20: { r: 255, g: 235, b: 59 },
    ema50: { r: 33, g: 150, b: 243 },
    ema100: { r: 255, g: 152, b: 0 },
    ema200: { r: 242, g: 54, b: 69 },
    bb: { r: 33, g: 150, b: 243 },
    bbMiddle: { r: 156, g: 39, b: 176 },
    rsi: { r: 126, g: 87, b: 194 },
    rsiOb: { r: 242, g: 54, b: 69 },
    rsiOs: { r: 8, g: 153, b: 129 },
    macdLine: { r: 41, g: 98, b: 255 },
    macdSignal: { r: 255, g: 109, b: 0 },
    macdHistUp: { r: 38, g: 166, b: 154 },
    macdHistDown: { r: 239, g: 83, b: 80 },
    stochK: { r: 41, g: 98, b: 255 },
    stochD: { r: 255, g: 109, b: 0 },
    vwap: { r: 255, g: 152, b: 0 },
    volumeUp: { r: 38, g: 166, b: 154 },
    volumeDown: { r: 239, g: 83, b: 80 }
  },
  tradingview_light: {
    platform: "tradingview_light",
    label: "TradingView (Light)",
    theme: "light",
    ema20: { r: 245, g: 166, b: 35 },
    ema50: { r: 33, g: 150, b: 243 },
    ema100: { r: 255, g: 109, b: 0 },
    ema200: { r: 216, g: 27, b: 96 },
    bb: { r: 33, g: 150, b: 243 },
    bbMiddle: { r: 156, g: 39, b: 176 },
    rsi: { r: 126, g: 87, b: 194 },
    rsiOb: { r: 242, g: 54, b: 69 },
    rsiOs: { r: 8, g: 153, b: 129 },
    macdLine: { r: 41, g: 98, b: 255 },
    macdSignal: { r: 255, g: 109, b: 0 },
    macdHistUp: { r: 38, g: 166, b: 154 },
    macdHistDown: { r: 239, g: 83, b: 80 },
    stochK: { r: 41, g: 98, b: 255 },
    stochD: { r: 255, g: 109, b: 0 },
    vwap: { r: 255, g: 152, b: 0 },
    volumeUp: { r: 38, g: 166, b: 154 },
    volumeDown: { r: 239, g: 83, b: 80 }
  },
  mt4_mt5: {
    platform: "mt4_mt5",
    label: "MT4/MT5",
    theme: "dark",
    ema20: { r: 255, g: 255, b: 0 },
    ema50: { r: 0, g: 255, b: 255 },
    ema100: { r: 255, g: 165, b: 0 },
    ema200: { r: 255, g: 255, b: 255 },
    bb: { r: 0, g: 255, b: 255 },
    bbMiddle: { r: 192, g: 192, b: 192 },
    rsi: { r: 255, g: 0, b: 255 },
    rsiOb: { r: 255, g: 0, b: 0 },
    rsiOs: { r: 0, g: 255, b: 0 },
    macdLine: { r: 192, g: 192, b: 192 },
    macdSignal: { r: 255, g: 0, b: 0 },
    macdHistUp: { r: 0, g: 128, b: 0 },
    macdHistDown: { r: 255, g: 0, b: 0 },
    stochK: { r: 0, g: 255, b: 0 },
    stochD: { r: 255, g: 0, b: 0 },
    vwap: { r: 255, g: 255, b: 0 },
    volumeUp: { r: 0, g: 255, b: 0 },
    volumeDown: { r: 255, g: 0, b: 0 }
  },
  binance: {
    platform: "binance",
    label: "Binance",
    theme: "dark",
    ema20: { r: 240, g: 185, b: 11 },
    ema50: { r: 41, g: 98, b: 255 },
    ema100: { r: 255, g: 152, b: 0 },
    ema200: { r: 255, g: 255, b: 255 },
    bb: { r: 130, g: 87, b: 229 },
    bbMiddle: { r: 183, g: 189, b: 198 },
    rsi: { r: 240, g: 185, b: 11 },
    rsiOb: { r: 246, g: 70, b: 93 },
    rsiOs: { r: 14, g: 203, b: 129 },
    macdLine: { r: 41, g: 98, b: 255 },
    macdSignal: { r: 240, g: 185, b: 11 },
    macdHistUp: { r: 14, g: 203, b: 129 },
    macdHistDown: { r: 246, g: 70, b: 93 },
    stochK: { r: 41, g: 98, b: 255 },
    stochD: { r: 240, g: 185, b: 11 },
    vwap: { r: 130, g: 87, b: 229 },
    volumeUp: { r: 14, g: 203, b: 129 },
    volumeDown: { r: 246, g: 70, b: 93 }
  },
  generic: {
    platform: "generic",
    label: "Gen\xC3\xA9rico",
    theme: "dark",
    ema20: { r: 255, g: 215, b: 0 },
    ema50: { r: 0, g: 191, b: 255 },
    ema100: { r: 255, g: 140, b: 0 },
    ema200: { r: 240, g: 240, b: 240 },
    bb: { r: 0, g: 229, b: 255 },
    bbMiddle: { r: 160, g: 160, b: 160 },
    rsi: { r: 192, g: 132, b: 252 },
    rsiOb: { r: 255, g: 82, b: 82 },
    rsiOs: { r: 0, g: 200, b: 83 },
    macdLine: { r: 0, g: 188, b: 212 },
    macdSignal: { r: 255, g: 152, b: 0 },
    macdHistUp: { r: 38, g: 166, b: 154 },
    macdHistDown: { r: 239, g: 83, b: 80 },
    stochK: { r: 66, g: 165, b: 245 },
    stochD: { r: 255, g: 167, b: 38 },
    vwap: { r: 156, g: 39, b: 176 },
    volumeUp: { r: 38, g: 166, b: 154 },
    volumeDown: { r: 239, g: 83, b: 80 }
  }
};
function rgbToHsv(r, g, b) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    switch (max) {
      case rn:
        h = (gn - bn) / d % 6;
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      default:
        h = (rn - gn) / d + 4;
        break;
    }
    h *= 60;
    if (h < 0) h += 360;
  }
  const s = max === 0 ? 0 : d / max;
  return { h, s, v: max };
}
function colorDistance(a, b) {
  return Math.sqrt((a.r - b.r) ** 2 + (a.g - b.g) ** 2 + (a.b - b.b) ** 2);
}
function matchesTarget(rgb, target, opts) {
  const maxDist = opts?.maxDist ?? 90;
  const dist = colorDistance(rgb, target);
  if (dist <= maxDist) return true;
  const hsv = rgbToHsv(rgb.r, rgb.g, rgb.b);
  const th = rgbToHsv(target.r, target.g, target.b);
  const minS = opts?.minS ?? 0.25;
  const minV = opts?.minV ?? 0.2;
  const maxV = opts?.maxV ?? 1;
  if (hsv.s < minS || hsv.v < minV || hsv.v > maxV) return false;
  if (th.s < 0.1) {
    return hsv.s <= (opts?.sRange?.[1] ?? 0.2) && hsv.v >= (opts?.minV ?? 0.55);
  }
  const hueTol = opts?.hueTol ?? 18;
  const hueDiff = Math.min(Math.abs(hsv.h - th.h), 360 - Math.abs(hsv.h - th.h));
  if (hueDiff > hueTol) return false;
  if (opts?.sRange && (hsv.s < opts.sRange[0] || hsv.s > opts.sRange[1])) return false;
  return dist <= maxDist * 1.8;
}
function hueOf(rgb) {
  return rgbToHsv(rgb.r, rgb.g, rgb.b).h;
}
function satOf(rgb) {
  return rgbToHsv(rgb.r, rgb.g, rgb.b).s;
}
function isWhiteish(rgb) {
  const hsv = rgbToHsv(rgb.r, rgb.g, rgb.b);
  return hsv.s <= 0.12 && hsv.v >= 0.78 && rgb.r >= 180 && rgb.g >= 180 && rgb.b >= 180;
}
function isGrayish(rgb) {
  const hsv = rgbToHsv(rgb.r, rgb.g, rgb.b);
  return hsv.s <= 0.15 && hsv.v >= 0.35 && hsv.v <= 0.85 && Math.abs(rgb.r - rgb.g) < 18 && Math.abs(rgb.g - rgb.b) < 18;
}
function colorNearHue(rgb, targetHue, tol, minS = 0.25, minV = 0.25) {
  const hsv = rgbToHsv(rgb.r, rgb.g, rgb.b);
  if (hsv.s < minS || hsv.v < minV) return false;
  const diff = Math.min(Math.abs(hsv.h - targetHue), 360 - Math.abs(hsv.h - targetHue));
  return diff <= tol;
}
function platformTol(platform) {
  if (platform === "mt4_mt5") return 28;
  if (platform === "tradingview_light") return 22;
  return 20;
}
function makeColorMatcher(target, platform, kind) {
  const tol = platformTol(platform);
  const th = hueOf(target);
  const ts = satOf(target);
  if (kind === "white") {
    return (rgb) => {
      const hsv = rgbToHsv(rgb.r, rgb.g, rgb.b);
      const white = hsv.s <= 0.14 && hsv.v >= 0.72 && rgb.r >= 170 && rgb.g >= 170 && rgb.b >= 170;
      if (white) return true;
      if (th > 340 || th < 20) return matchesTarget(rgb, target, { maxDist: 110, hueTol: 18, minS: 0.25, minV: 0.35 });
      return matchesTarget(rgb, target, { maxDist: 110, hueTol: tol, minS: 0.2, minV: 0.3 });
    };
  }
  if (kind === "gray") {
    return (rgb) => isGrayish(rgb) || satOf(target) < 0.12 && matchesTarget(rgb, target, { maxDist: 90, hueTol: tol, minS: 0, minV: 0.35, sRange: [0, 0.25] });
  }
  return (rgb) => {
    if (ts < 0.12) return isGrayish(rgb);
    return matchesTarget(rgb, target, { maxDist: 115, hueTol: tol, minS: 0.22, minV: 0.22 }) || colorNearHue(rgb, th, tol, 0.22, 0.22);
  };
}
function buildMatchers(palette) {
  const p = palette.platform;
  return {
    ema20: (rgb) => makeColorMatcher(palette.ema20, p, "ema")(rgb) && isHueBand(rgb, palette.ema20, 28),
    ema50: (rgb) => makeColorMatcher(palette.ema50, p, "ema")(rgb) && isHueBand(rgb, palette.ema50, 30),
    ema100: (rgb) => makeColorMatcher(palette.ema100, p, "ema")(rgb) && isHueBand(rgb, palette.ema100, 28),
    ema200: (rgb) => {
      const targetIsWhite = satOf(palette.ema200) < 0.12;
      if (targetIsWhite) return isWhiteish(rgb);
      return makeColorMatcher(palette.ema200, p, "white")(rgb);
    },
    bb: (rgb) => makeColorMatcher(palette.bb, p, "bb")(rgb) && isHueBand(rgb, palette.bb, 30),
    bbMiddle: (rgb) => isGrayish(rgb) || makeColorMatcher(palette.bbMiddle, p, "gray")(rgb),
    rsi: (rgb) => makeColorMatcher(palette.rsi, p, "rsi")(rgb) && isHueBand(rgb, palette.rsi, 35),
    rsiOb: (rgb) => makeColorMatcher(palette.rsiOb, p, "rsiob")(rgb) && isHueBand(rgb, palette.rsiOb, 28),
    rsiOs: (rgb) => makeColorMatcher(palette.rsiOs, p, "rsios")(rgb) && isHueBand(rgb, palette.rsiOs, 32),
    macdLine: (rgb) => makeColorMatcher(palette.macdLine, p, "macd")(rgb) && isHueBand(rgb, palette.macdLine, 30),
    macdSignal: (rgb) => makeColorMatcher(palette.macdSignal, p, "macd")(rgb) && isHueBand(rgb, palette.macdSignal, 30),
    macdHistUp: (rgb) => makeColorMatcher(palette.macdHistUp, p, "macd")(rgb) && isHueBand(rgb, palette.macdHistUp, 35),
    macdHistDown: (rgb) => makeColorMatcher(palette.macdHistDown, p, "macd")(rgb) && isHueBand(rgb, palette.macdHistDown, 35),
    stochK: (rgb) => makeColorMatcher(palette.stochK, p, "stoch")(rgb) && isHueBand(rgb, palette.stochK, 30),
    stochD: (rgb) => makeColorMatcher(palette.stochD, p, "stoch")(rgb) && isHueBand(rgb, palette.stochD, 30),
    vwap: (rgb) => makeColorMatcher(palette.vwap, p, "vwap")(rgb) && isHueBand(rgb, palette.vwap, 35),
    volumeUp: (rgb) => makeColorMatcher(palette.volumeUp, p, "vol")(rgb) && isHueBand(rgb, palette.volumeUp, 35),
    volumeDown: (rgb) => makeColorMatcher(palette.volumeDown, p, "vol")(rgb) && isHueBand(rgb, palette.volumeDown, 35)
  };
}
function isHueBand(rgb, target, tol) {
  const th = hueOf(target);
  const ts = satOf(target);
  if (ts < 0.12) return true;
  const hsv = rgbToHsv(rgb.r, rgb.g, rgb.b);
  if (hsv.s < 0.2 || hsv.v < 0.2) return false;
  const diff = Math.min(Math.abs(hsv.h - th), 360 - Math.abs(hsv.h - th));
  if (th < 15 || th > 345) return hsv.h <= tol || hsv.h >= 360 - tol;
  return diff <= tol;
}
function loadImage2(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Falha ao carregar imagem para reconhecimento de cores."));
    img.src = dataUrl;
  });
}
function averageColor(colors) {
  if (colors.length === 0) return null;
  const sum2 = colors.reduce((acc, c) => ({ r: acc.r + c.r, g: acc.g + c.g, b: acc.b + c.b }), { r: 0, g: 0, b: 0 });
  return { r: Math.round(sum2.r / colors.length), g: Math.round(sum2.g / colors.length), b: Math.round(sum2.b / colors.length) };
}
function rgbToHex(c) {
  if (!c) return null;
  const h = (n) => n.toString(16).padStart(2, "0").toUpperCase();
  return `#${h(clamp(c.r, 0, 255))}${h(clamp(c.g, 0, 255))}${h(clamp(c.b, 0, 255))}`;
}
function median2(values) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const m = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[m - 1] + sorted[m]) / 2 : sorted[m];
}
function linearSlope(points) {
  if (points.length < 5) return null;
  const n = points.length;
  let sumX = 0, sumY = 0, sumXY = 0, sumXX = 0;
  for (const p of points) {
    sumX += p.x;
    sumY += p.y;
    sumXY += p.x * p.y;
    sumXX += p.x * p.x;
  }
  const den = n * sumXX - sumX * sumX;
  if (den === 0) return 0;
  return (n * sumXY - sumX * sumY) / den;
}
function sampleLineFromMask(mask, width, height, area, opts) {
  const xStep = opts?.xStep ?? 2;
  const minPixelsPerColumn = opts?.minPixelsPerColumn ?? 1;
  const maxJump = opts?.maxJump ?? Math.max(12, Math.round(area.height * 0.08));
  const yMinBand = opts?.band?.yMin ?? 0;
  const yMaxBand = opts?.band?.yMax ?? height - 1;
  const points = [];
  let prevY = null;
  const spreads = [];
  for (let x = area.x; x < area.x + area.width; x += xStep) {
    const ys = [];
    for (let y2 = Math.max(area.y, yMinBand); y2 < Math.min(area.y + area.height, yMaxBand + 1); y2++) {
      const idx = y2 * width + x;
      if (mask[idx]) ys.push(y2);
    }
    if (ys.length < minPixelsPerColumn) continue;
    const y = median2(ys);
    spreads.push(ys[ys.length - 1] - ys[0]);
    if (prevY !== null && Math.abs(y - prevY) > maxJump) {
      const closest = ys.reduce((best, cur) => Math.abs(cur - prevY) < Math.abs(best - prevY) ? cur : best, ys[0]);
      if (Math.abs(closest - prevY) <= maxJump) {
        points.push({ x, y: closest });
        prevY = closest;
      }
      continue;
    }
    points.push({ x, y });
    prevY = y;
  }
  const scannedCols = Math.max(1, Math.floor(area.width / xStep));
  const continuity = clamp(points.length / scannedCols * 100, 0, 100);
  const meanY = points.length ? points.reduce((a, p) => a + p.y, 0) / points.length : 0;
  const lastY = points.length ? points[points.length - 1].y : null;
  const slope2 = linearSlope(points);
  const verticalSpread = spreads.length ? median2(spreads) : 0;
  return { points, minX: points[0]?.x ?? 0, maxX: points[points.length - 1]?.x ?? 0, meanY, lastY, slope: slope2, continuity, colorSample: null, verticalSpread };
}
function sampleLineFromMaskWithColor(imgData, mask, width, height, area, opts) {
  const base = sampleLineFromMask(mask, width, height, area, opts);
  const colors = [];
  for (let i = 0; i < base.points.length; i += Math.max(1, Math.floor(base.points.length / 30))) {
    const p = base.points[i];
    const off = (Math.round(p.y) * width + Math.round(p.x)) * 4;
    colors.push({ r: imgData[off], g: imgData[off + 1], b: imgData[off + 2] });
  }
  base.colorSample = averageColor(colors);
  return base;
}
function splitMaskByHorizontalBands(mask, width, height, area, maxBands = 4) {
  const hist = new Array(area.height).fill(0);
  for (let y = area.y; y < area.y + area.height; y++) {
    let row = 0;
    for (let x = area.x; x < area.x + area.width; x++) {
      if (mask[y * width + x]) row++;
    }
    hist[y - area.y] = row;
  }
  const smooth = hist.map((_, i) => {
    let s = 0, n = 0;
    for (let k = i - 2; k <= i + 2; k++) {
      if (k >= 0 && k < hist.length) {
        s += hist[k];
        n++;
      }
    }
    return n ? s / n : 0;
  });
  const maxVal = Math.max(1, ...smooth);
  const threshold = Math.max(3, maxVal * 0.2);
  const bands = [];
  let inBand = false;
  let start = 0;
  let sum2 = 0;
  for (let i = 0; i < smooth.length; i++) {
    const on = smooth[i] >= threshold;
    if (on && !inBand) {
      inBand = true;
      start = i;
      sum2 = smooth[i];
    } else if (on && inBand) {
      sum2 += smooth[i];
    } else if (!on && inBand) {
      inBand = false;
      const end = i - 1;
      if (end - start >= 2) bands.push({ yMin: area.y + start, yMax: area.y + end, pixelCount: sum2 });
      sum2 = 0;
    }
  }
  if (inBand) {
    const end = smooth.length - 1;
    if (end - start >= 2) bands.push({ yMin: area.y + start, yMax: area.y + end, pixelCount: sum2 });
  }
  const merged = [];
  for (const b of bands) {
    const last = merged[merged.length - 1];
    if (last && b.yMin - last.yMax < Math.max(4, area.height * 0.01)) {
      last.yMax = b.yMax;
      last.pixelCount += b.pixelCount;
    } else merged.push({ ...b });
  }
  merged.sort((a, b) => a.yMin - b.yMin);
  return merged.slice(0, maxBands);
}
function statusFromQuality(quality, continuity, pointsCount) {
  if (quality >= 65 && continuity >= 35 && pointsCount >= 20) return "IDENTIFICADO";
  if (quality >= 35 && continuity >= 15 && pointsCount >= 8) return "PARCIAL";
  return "NAO_IDENTIFICADO";
}
function slopeLabel(slope2) {
  if (slope2 === null) return null;
  if (slope2 < -0.02) return "up";
  if (slope2 > 0.02) return "down";
  return "flat";
}
function makeMask(width, height, image, predicate, area) {
  const mask = new Uint8Array(width * height);
  for (let y = area.y; y < area.y + area.height; y++) {
    for (let x = area.x; x < area.x + area.width; x++) {
      const off = (y * width + x) * 4;
      const rgb = { r: image[off], g: image[off + 1], b: image[off + 2] };
      if (predicate(rgb, x, y)) mask[y * width + x] = 1;
    }
  }
  return mask;
}
function yFromPrice(price, priceMin, priceMax, area) {
  const range = Math.max(1e-4, priceMax - priceMin);
  const norm = (price - priceMin) / range;
  return area.y + (1 - norm) * (area.height - 1);
}
function buildConfidenceReasons(args) {
  const reasons = [];
  reasons.push({ factor: "color", impact: args.colorMatched ? 30 : -20, detail: args.colorMatched ? "Cor compat\xC3\xADvel com a paleta/plataforma." : "Cor n\xC3\xA3o compat\xC3\xADvel com a paleta esperada." });
  reasons.push({ factor: "continuity", impact: Math.round(clamp(args.continuity - 30, -30, 35)), detail: `Continuidade ${Math.round(args.continuity)}%.` });
  reasons.push({ factor: "geometry", impact: args.geometryOk ? 15 : -10, detail: args.geometryOk ? "Geometria de linha consistente." : "Geometria fraca/ruidosa." });
  reasons.push({ factor: "position", impact: args.inExpectedPanel ? 10 : -10, detail: args.inExpectedPanel ? "Posi\xC3\xA7\xC3\xA3o dentro do painel esperado." : "Fora do painel esperado." });
  reasons.push({ factor: "legend", impact: args.legendMatched ? 25 : 0, detail: args.legendMatched ? "Cor/linha associada \xC3\xA0 legenda detectada." : "Sem confirma\xC3\xA7\xC3\xA3o por legenda (ou legenda indispon\xC3\xADvel)." });
  if (args.ambiguous) reasons.push({ factor: "ambiguity", impact: -20, detail: "Padr\xC3\xA3o amb\xC3\xADguo (pode confundir com grade/eixo/outro elemento)." });
  if (args.notes?.length) {
    for (const n of args.notes.slice(0, 2)) reasons.push({ factor: "geometry", impact: 0, detail: n });
  }
  return reasons;
}
function confidenceFromReasons(baseQuality, reasons) {
  const delta = reasons.reduce((s, r) => s + r.impact, 0);
  return clamp(Math.round(baseQuality * 0.6 + (50 + delta) * 0.4), 0, 100);
}
function buildIndicatorLine(args) {
  const sample = args.sample;
  const pointsCount = sample?.points.length ?? 0;
  const continuity = sample?.continuity ?? 0;
  const geometryOk = pointsCount >= 10 && continuity >= 20 && (sample?.verticalSpread ?? 999) <= Math.max(8, pointsCount * 0.15);
  const baseQuality = pointsCount === 0 ? 0 : clamp(Math.round(continuity * 0.7 + Math.min(pointsCount, 80) * 0.3), 0, 100);
  const reasons = buildConfidenceReasons({
    colorMatched: pointsCount > 0,
    continuity,
    pointsCount,
    legendMatched: !!args.legendMatch?.matched,
    inExpectedPanel: args.inExpectedPanel ?? true,
    ambiguous: !!args.ambiguous,
    geometryOk,
    notes: args.extraNotes
  });
  const calibratedQuality = confidenceFromReasons(baseQuality, reasons);
  let status = args.forceStatus ?? statusFromQuality(calibratedQuality, continuity, pointsCount);
  if (args.legendMatch?.matched && status === "PARCIAL" && calibratedQuality >= 50) status = "IDENTIFICADO";
  if (args.ambiguous && status === "IDENTIFICADO" && calibratedQuality < 72) status = "PARCIAL";
  const notes = [...args.extraNotes ?? []];
  if (pointsCount === 0) notes.push("Nenhuma linha cont\xC3\xADnua detectada para esta cor/regi\xC3\xA3o.");
  if (args.legendMatch?.matched) notes.push(`Legenda associada (${args.legendMatch.source ?? "heuristic"}): ${args.legendMatch.text ?? "cor correspondente"}.`);
  if (args.ambiguous) notes.push("Marcado como amb\xC3\xADguo/candidato: evid\xC3\xAAncia visual insuficiente para confian\xC3\xA7a plena.");
  return {
    name: args.name,
    indicator: args.indicator,
    expectedColor: args.expectedColor,
    detectedColor: args.detectedColor,
    region: args.region,
    continuity: Math.round(continuity),
    quality: calibratedQuality,
    status,
    pointsCount,
    slope: sample?.slope ?? null,
    yMean: sample ? Number(sample.meanY.toFixed(2)) : null,
    yLast: sample?.lastY != null ? Number(sample.lastY.toFixed(2)) : null,
    notes,
    confidenceReasons: reasons,
    legendMatch: args.legendMatch ?? null,
    ambiguous: !!args.ambiguous,
    candidate: !!args.candidate,
    crossingIndex: args.crossingIndex ?? null,
    panelId: args.panelId ?? null
  };
}
function detectPanelByColors(width, height, image, searchArea, predicate, opts) {
  const minCount = opts?.minCount ?? 30;
  const padY = opts?.padY ?? 12;
  const padX = opts?.padX ?? 8;
  const maxHeightRatio = opts?.maxHeightRatio ?? 0.75;
  let minY = height, maxY = 0, minX = width, maxX = 0, count = 0;
  for (let y = searchArea.y; y < searchArea.y + searchArea.height; y += 2) {
    for (let x = searchArea.x; x < searchArea.x + searchArea.width; x += 2) {
      const off = (y * width + x) * 4;
      const rgb = { r: image[off], g: image[off + 1], b: image[off + 2] };
      if (predicate(rgb)) {
        count++;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
      }
    }
  }
  if (count < minCount) return null;
  const ay = clamp(minY - padY, 0, height - 10);
  const by = clamp(maxY + padY, ay + 10, height - 1);
  const ax = clamp(minX - padX, 0, width - 10);
  const bx = clamp(maxX + padX, ax + 10, width - 1);
  const area = { x: ax, y: ay, width: bx - ax, height: by - ay };
  if (area.height > searchArea.height * maxHeightRatio) return null;
  if (area.height < 18) return null;
  return area;
}
function detectRsiPanelArea(width, height, image, mainArea, matchers) {
  const yStart = Math.min(height - 20, mainArea.y + Math.floor(mainArea.height * 0.55));
  const search = { x: mainArea.x, y: yStart, width: mainArea.width, height: Math.max(20, height - yStart - 5) };
  const area = detectPanelByColors(width, height, image, search, (rgb) => matchers.rsi(rgb) || matchers.rsiOb(rgb) || matchers.rsiOs(rgb), { minCount: 25, maxHeightRatio: 0.7 });
  if (area) return area;
  return null;
}
function detectMacdPanelArea(width, height, image, mainArea, matchers, rsiArea) {
  const yStart = Math.min(height - 20, rsiArea ? rsiArea.y + rsiArea.height + 4 : mainArea.y + Math.floor(mainArea.height * 0.65));
  const search = { x: mainArea.x, y: yStart, width: mainArea.width, height: Math.max(20, height - yStart - 5) };
  return detectPanelByColors(width, height, image, search, (rgb) => matchers.macdLine(rgb) || matchers.macdSignal(rgb) || matchers.macdHistUp(rgb) || matchers.macdHistDown(rgb), { minCount: 25, maxHeightRatio: 0.7 });
}
function detectStochPanelArea(width, height, image, mainArea, matchers, occupied) {
  const lowestOccupiedBottom = occupied.reduce((m, a) => Math.max(m, a.y + a.height), mainArea.y + Math.floor(mainArea.height * 0.65));
  const yStart = Math.min(height - 20, lowestOccupiedBottom + 4);
  const search = { x: mainArea.x, y: yStart, width: mainArea.width, height: Math.max(20, height - yStart - 5) };
  return detectPanelByColors(width, height, image, search, (rgb) => matchers.stochK(rgb) || matchers.stochD(rgb), { minCount: 20, maxHeightRatio: 0.7 });
}
function detectVolumePanelArea(width, height, image, mainArea, matchers) {
  const yStart = Math.min(height - 20, mainArea.y + Math.floor(mainArea.height * 0.75));
  const search = { x: mainArea.x, y: yStart, width: mainArea.width, height: Math.max(20, mainArea.y + mainArea.height - yStart) };
  return detectPanelByColors(width, height, image, search, (rgb) => {
    if (!(matchers.volumeUp(rgb) || matchers.volumeDown(rgb))) return false;
    const hsv = rgbToHsv(rgb.r, rgb.g, rgb.b);
    return hsv.s > 0.25 && hsv.v > 0.2;
  }, { minCount: 40, maxHeightRatio: 0.45, padY: 4 });
}
function buildPanels(mainArea, rsiArea, macdArea, stochArea, volumeArea) {
  const panels = [{ kind: "price", area: mainArea, confidence: 0.9 }];
  if (rsiArea) panels.push({ kind: "rsi", area: rsiArea, confidence: 0.75 });
  if (macdArea) panels.push({ kind: "macd", area: macdArea, confidence: 0.7 });
  if (stochArea) panels.push({ kind: "stochastic", area: stochArea, confidence: 0.7 });
  if (volumeArea) panels.push({ kind: "volume", area: volumeArea, confidence: 0.65 });
  return panels;
}
function detectLegendSwatches(width, height, image, mainArea, palette) {
  const yStart = clamp(mainArea.y - Math.round(mainArea.height * 0.06), 0, height - 10);
  const yEnd = clamp(mainArea.y + Math.round(mainArea.height * 0.18), yStart + 10, height - 1);
  const xStart = mainArea.x;
  const xEnd = Math.min(width - 1, mainArea.x + mainArea.width);
  const mask = new Uint8Array(width * height);
  for (let y = yStart; y <= yEnd; y++) {
    for (let x = xStart; x <= xEnd; x++) {
      const off = (y * width + x) * 4;
      const rgb = { r: image[off], g: image[off + 1], b: image[off + 2] };
      const hsv = rgbToHsv(rgb.r, rgb.g, rgb.b);
      const isNeutral = hsv.s < 0.18 || hsv.v < 0.2;
      if (isNeutral) continue;
      mask[y * width + x] = 1;
    }
  }
  const swatches = [];
  const visited = new Uint8Array(width * height);
  for (let y = yStart; y <= yEnd; y++) {
    for (let x = xStart; x <= xEnd; x++) {
      const idx = y * width + x;
      if (!mask[idx] || visited[idx]) continue;
      const q = [idx];
      visited[idx] = 1;
      let minX = x, maxX = x, minY = y, maxY = y;
      let count = 0;
      const colors = [];
      while (q.length > 0 && count < 2e3) {
        const cur = q.pop();
        const cy = Math.floor(cur / width);
        const cx = cur % width;
        count++;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;
        const off = cur * 4;
        colors.push({ r: image[off], g: image[off + 1], b: image[off + 2] });
        const neighbors = [cur - 1, cur + 1, cur - width, cur + width];
        for (const n of neighbors) {
          if (n < 0 || n >= width * height) continue;
          const ny = Math.floor(n / width);
          const nx = n % width;
          if (nx < xStart || nx > xEnd || ny < yStart || ny > yEnd) continue;
          if (visited[n] || !mask[n]) continue;
          const noff = n * 4;
          const nrgb = { r: image[noff], g: image[noff + 1], b: image[noff + 2] };
          const crgb = { r: image[off], g: image[off + 1], b: image[off + 2] };
          if (colorDistance(nrgb, crgb) > 60) continue;
          visited[n] = 1;
          q.push(n);
        }
      }
      const w = maxX - minX + 1;
      const h = maxY - minY + 1;
      if (count < 8) continue;
      if (w > mainArea.width * 0.45) continue;
      if (h > Math.max(30, mainArea.height * 0.12)) continue;
      if (w < 4 && h < 4) continue;
      const avg4 = averageColor(colors);
      if (!avg4) continue;
      const hsv = rgbToHsv(avg4.r, avg4.g, avg4.b);
      if (hsv.s < 0.2 || hsv.v < 0.25) continue;
      swatches.push({ color: avg4, hex: rgbToHex(avg4) || "#FFFFFF", x: minX, y: minY, width: w, height: h, pixelCount: count });
    }
  }
  const filtered = [];
  for (const s of swatches.sort((a, b) => b.pixelCount - a.pixelCount)) {
    if (filtered.some((f) => Math.abs(f.x - s.x) < 10 && Math.abs(f.y - s.y) < 10 && colorDistance(f.color, s.color) < 30)) continue;
    filtered.push(s);
  }
  return filtered.slice(0, 12);
}
function indicatorFromColor(rgb, palette) {
  const matchers = buildMatchers(palette);
  const tests = [
    ["EMA20", matchers.ema20],
    ["EMA50", matchers.ema50],
    ["EMA100", matchers.ema100],
    ["EMA200", matchers.ema200],
    ["BB_UPPER", matchers.bb],
    ["RSI", matchers.rsi],
    ["MACD", matchers.macdLine],
    ["STOCH", matchers.stochK],
    ["VWAP", matchers.vwap]
  ];
  for (const [name, fn] of tests) {
    if (fn(rgb)) return name;
  }
  const candidates = [
    ["EMA20", palette.ema20],
    ["EMA50", palette.ema50],
    ["EMA100", palette.ema100],
    ["EMA200", palette.ema200],
    ["BB_UPPER", palette.bb],
    ["RSI", palette.rsi],
    ["MACD", palette.macdLine],
    ["STOCH", palette.stochK],
    ["VWAP", palette.vwap]
  ];
  let best = "UNKNOWN";
  let bestDist = Infinity;
  for (const [name, c] of candidates) {
    const d = colorDistance(rgb, c);
    if (d < bestDist) {
      bestDist = d;
      best = name;
    }
  }
  return bestDist <= 140 ? best : "UNKNOWN";
}
function parseLegendTextToIndicator(text) {
  const t = text.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "").trim();
  if (!t) return null;
  if (/\bema\s*20\b|\bema20\b|\bmm\s*20\b/.test(t)) return "EMA20";
  if (/\bema\s*50\b|\bema50\b|\bmm\s*50\b/.test(t)) return "EMA50";
  if (/\bema\s*100\b|\bema100\b|\bmm\s*100\b/.test(t)) return "EMA100";
  if (/\bema\s*200\b|\bema200\b|\bmm\s*200\b/.test(t)) return "EMA200";
  if (/\bbollinger\b|\bbb\b|\bbandas?\b/.test(t)) return "BB_UPPER";
  if (/\brsi\b/.test(t)) return "RSI";
  if (/\bmacd\b/.test(t)) return "MACD";
  if (/\bstoch\b|\bestoc/.test(t)) return "STOCH";
  if (/\bvwap\b/.test(t)) return "VWAP";
  if (/\bvol(ume)?\b/.test(t)) return "VOLUME";
  return null;
}
function buildLegendMap(width, height, image, mainArea, palette, options) {
  const notes = [];
  const entries = [];
  const swatches = detectLegendSwatches(width, height, image, mainArea, palette);
  for (const sw of swatches) {
    const ind = indicatorFromColor(sw.color, palette);
    entries.push({
      text: ind !== "UNKNOWN" ? ind : "swatch",
      indicator: ind,
      color: sw.hex,
      confidence: ind !== "UNKNOWN" ? 58 : 25,
      source: "color_swatch",
      area: { x: sw.x, y: sw.y, width: sw.width, height: sw.height }
    });
  }
  for (const hint of options?.legendHints ?? []) {
    entries.push({ ...hint, source: hint.source ?? "manual" });
  }
  const ocrTexts = options?.legendOcrTexts ?? [];
  for (const t of ocrTexts) {
    const ind = parseLegendTextToIndicator(t.text);
    if (!ind) continue;
    let nearest = null;
    let bestDist = Infinity;
    for (const sw of swatches) {
      const cx = sw.x + sw.width / 2;
      const cy = sw.y + sw.height / 2;
      const tx = t.x + t.width / 2;
      const ty = t.y + t.height / 2;
      const d = Math.hypot(cx - tx, cy - ty);
      if (d < bestDist) {
        bestDist = d;
        nearest = sw;
      }
    }
    entries.push({
      text: t.text,
      indicator: ind,
      color: nearest?.hex ?? null,
      confidence: nearest && bestDist < 120 ? 85 : 65,
      source: "ocr",
      area: { x: t.x, y: t.y, width: t.width, height: t.height }
    });
  }
  const byIndicator = /* @__PURE__ */ new Map();
  for (const e of entries) {
    const key = e.indicator;
    const prev = byIndicator.get(key);
    if (!prev || e.confidence > prev.confidence || e.source === "ocr" && prev.source !== "ocr") {
      byIndicator.set(key, e);
    }
  }
  const deduped = Array.from(byIndicator.values()).filter((e) => e.indicator !== "UNKNOWN" || e.source !== "color_swatch");
  if (swatches.length > 0) notes.push(`${swatches.length} swatch(es) de cor detectado(s) na faixa de legenda.`);
  if (ocrTexts.length > 0) notes.push(`${ocrTexts.length} texto(s) OCR recebidos para mapeamento de legenda.`);
  if (deduped.some((e) => e.source === "ocr")) notes.push("Legenda textual (OCR) usada com prioridade para associa\xC3\xA7\xC3\xA3o cor-indicador.");
  if (deduped.length === 0) notes.push("Nenhuma legenda detectada; reconhecimento usar\xC3\xA1 cor+posi\xC3\xA7\xC3\xA3o+continuidade.");
  return { detected: deduped.length > 0, entries: deduped, notes };
}
function legendMatchFor(indicator, legend) {
  const candidates = [indicator];
  if (indicator.startsWith("BB_")) candidates.push("BB_UPPER");
  if (indicator === "RSI_OB" || indicator === "RSI_OS") candidates.push("RSI");
  if (indicator === "MACD_LINE" || indicator === "MACD_SIGNAL" || indicator === "MACD_HIST") candidates.push("MACD");
  if (indicator === "STOCH_K" || indicator === "STOCH_D" || indicator === "STOCH_OB" || indicator === "STOCH_OS") candidates.push("STOCH");
  for (const c of candidates) {
    const e = legend.entries.find((x) => String(x.indicator) === c);
    if (e) return { matched: true, text: e.text, source: e.source, confidence: e.confidence };
  }
  return { matched: false };
}
function detectTheme(width, height, image, area) {
  let sum2 = 0;
  let n = 0;
  const step = 4;
  for (let y = area.y; y < area.y + area.height; y += step) {
    for (let x = area.x; x < area.x + area.width; x += step) {
      const off = (y * width + x) * 4;
      const luma = 0.2126 * image[off] + 0.7152 * image[off + 1] + 0.0722 * image[off + 2];
      sum2 += luma;
      n++;
    }
  }
  const avg4 = n ? sum2 / n : 0;
  return avg4 > 140 ? "light" : "dark";
}
function detectPlatform(width, height, image, mainArea) {
  const theme = detectTheme(width, height, image, mainArea);
  const scores = {};
  const platforms = ["iq_option", "tradingview_dark", "tradingview_light", "mt4_mt5", "binance", "generic"];
  for (const p of platforms) {
    const pal = PALETTES[p];
    let score = 0;
    if (pal.theme === theme) score += 20;
    else score -= 10;
    const matchers = buildMatchers(pal);
    const keys = ["ema20", "ema50", "ema100", "bb", "rsi"];
    for (const k of keys) {
      const fn = matchers[k];
      let hits = 0;
      const stepX = Math.max(3, Math.floor(mainArea.width / 60));
      const stepY = Math.max(3, Math.floor(mainArea.height / 40));
      for (let y = mainArea.y; y < mainArea.y + mainArea.height; y += stepY) {
        for (let x = mainArea.x; x < mainArea.x + mainArea.width; x += stepX) {
          const off = (y * width + x) * 4;
          const rgb = { r: image[off], g: image[off + 1], b: image[off + 2] };
          if (fn(rgb)) hits++;
        }
      }
      score += Math.min(18, hits);
    }
    scores[p] = score;
  }
  const iq = scores["iq_option"] ?? 0;
  const tvd = scores["tradingview_dark"] ?? 0;
  const bin = scores["binance"] ?? 0;
  let best = "unknown";
  let bestScore = -Infinity;
  for (const p of platforms) {
    if (scores[p] > bestScore) {
      bestScore = scores[p];
      best = p;
    }
  }
  if (bestScore < 35) return { detected: "unknown", scores, theme };
  if (best === "generic" && (iq > 40 || tvd > 40 || bin > 40)) {
    best = iq >= tvd && iq >= bin ? "iq_option" : tvd >= bin ? "tradingview_dark" : "binance";
  }
  if (best === "tradingview_light" && theme === "dark") best = tvd >= iq ? "tradingview_dark" : "iq_option";
  if (best === "tradingview_dark" && theme === "light") best = "tradingview_light";
  return { detected: best, scores, theme };
}
function detectGridPattern(width, height, image, area) {
  let horizontalRuns = 0;
  let verticalRuns = 0;
  const stepY = Math.max(2, Math.floor(area.height / 60));
  const stepX = Math.max(2, Math.floor(area.width / 60));
  for (let y = area.y; y < area.y + area.height; y += stepY) {
    let run = 0;
    let maxRun = 0;
    for (let x = area.x; x < area.x + area.width; x++) {
      const off = (y * width + x) * 4;
      const rgb = { r: image[off], g: image[off + 1], b: image[off + 2] };
      if (isWhiteish(rgb) || isGrayish(rgb)) {
        run++;
        maxRun = Math.max(maxRun, run);
      } else run = 0;
    }
    if (maxRun > area.width * 0.55) horizontalRuns++;
  }
  for (let x = area.x; x < area.x + area.width; x += stepX) {
    let run = 0;
    let maxRun = 0;
    for (let y = area.y; y < area.y + area.height; y++) {
      const off = (y * width + x) * 4;
      const rgb = { r: image[off], g: image[off + 1], b: image[off + 2] };
      if (isWhiteish(rgb) || isGrayish(rgb)) {
        run++;
        maxRun = Math.max(maxRun, run);
      } else run = 0;
    }
    if (maxRun > area.height * 0.55) verticalRuns++;
  }
  const score = horizontalRuns * 2 + verticalRuns;
  const isGridLike = horizontalRuns >= 3 || score >= 6;
  const reason = isGridLike ? `Padr\xC3\xA3o de grade detectado (linhas horizontais longas=${horizontalRuns}, verticais=${verticalRuns}).` : `Sem padr\xC3\xA3o forte de grade (h=${horizontalRuns}, v=${verticalRuns}).`;
  return { isGridLike, score, reason };
}
function isSingleLinePattern(sample, area) {
  const spreadOk = sample.verticalSpread <= Math.max(3, area.height * 0.015);
  const pointsOk = sample.points.length >= 20;
  const continuityOk = sample.continuity >= 40;
  const ok = spreadOk && pointsOk && continuityOk;
  return {
    ok,
    reason: ok ? `Padr\xC3\xA3o de linha \xC3\xBAnica (spread vertical ${sample.verticalSpread.toFixed(1)}px, continuidade ${sample.continuity.toFixed(0)}%).` : `Padr\xC3\xA3o n\xC3\xA3o confirmado como linha \xC3\xBAnica (spread ${sample.verticalSpread.toFixed(1)}px, continuidade ${sample.continuity.toFixed(0)}%, pontos ${sample.points.length}).`
  };
}
function detectCrossWithWindow(a, b, windowSize = 8) {
  if (!a || !b || a.points.length < 10 || b.points.length < 10) {
    return { cross: null, index: null, confidence: 0, reason: "Pontos insuficientes para validar cruzamento." };
  }
  const mapB = /* @__PURE__ */ new Map();
  for (const p of b.points) mapB.set(p.x, p.y);
  const diffs = [];
  for (let i = 0; i < a.points.length; i++) {
    const p = a.points[i];
    let yb = mapB.get(p.x);
    if (yb === void 0) {
      let best = null;
      for (const pb of b.points) {
        if (!best || Math.abs(pb.x - p.x) < Math.abs(best.x - p.x)) best = pb;
      }
      if (best && Math.abs(best.x - p.x) <= 3) yb = best.y;
    }
    if (yb !== void 0) diffs.push({ x: p.x, d: p.y - yb, idx: i });
  }
  if (diffs.length < windowSize * 2) return { cross: null, index: null, confidence: 0, reason: "Sobreposi\xC3\xA7\xC3\xA3o insuficiente entre linhas para cruzamento." };
  const minPersist = Math.max(3, Math.floor(windowSize / 2));
  for (let i = minPersist; i < diffs.length - minPersist; i++) {
    const prevWindow = diffs.slice(Math.max(0, i - windowSize), i);
    const nextWindow = diffs.slice(i, Math.min(diffs.length, i + windowSize));
    const prevAvg = prevWindow.reduce((s, p) => s + p.d, 0) / prevWindow.length;
    const nextAvg = nextWindow.reduce((s, p) => s + p.d, 0) / nextWindow.length;
    const prevNeg = prevWindow.filter((p) => p.d < -0.5).length;
    const prevPos = prevWindow.filter((p) => p.d > 0.5).length;
    const nextNeg = nextWindow.filter((p) => p.d < -0.5).length;
    const nextPos = nextWindow.filter((p) => p.d > 0.5).length;
    if (prevAvg >= 0 && nextAvg < -0.5 && prevPos >= minPersist && nextNeg >= minPersist) {
      const confidence = clamp(Math.round(55 + Math.min(prevPos, nextNeg) * 5), 0, 95);
      return { cross: "bullish", index: diffs[i].x, confidence, reason: `Cruzamento bullish confirmado em janela temporal (prevAvg=${prevAvg.toFixed(2)}, nextAvg=${nextAvg.toFixed(2)}, persist\xC3\xAAncia=${minPersist}+).` };
    }
    if (prevAvg <= 0 && nextAvg > 0.5 && prevNeg >= minPersist && nextPos >= minPersist) {
      const confidence = clamp(Math.round(55 + Math.min(prevNeg, nextPos) * 5), 0, 95);
      return { cross: "bearish", index: diffs[i].x, confidence, reason: `Cruzamento bearish confirmado em janela temporal (prevAvg=${prevAvg.toFixed(2)}, nextAvg=${nextAvg.toFixed(2)}, persist\xC3\xAAncia=${minPersist}+).` };
    }
  }
  const last = diffs[diffs.length - 1];
  return { cross: "none", index: null, confidence: 60, reason: `Sem cruzamento persistente na janela analisada (\xC3\xBAltimo delta=${last?.d.toFixed(2) ?? "N/D"}).` };
}
function detectVolumeBars(width, height, image, area, matchers) {
  let up = 0;
  let down = 0;
  const xStep = 2;
  const colTotals = [];
  for (let x = area.x; x < area.x + area.width; x += xStep) {
    let col = 0;
    for (let y = area.y; y < area.y + area.height; y += 2) {
      const off = (y * width + x) * 4;
      const rgb = { r: image[off], g: image[off + 1], b: image[off + 2] };
      if (matchers.volumeUp(rgb)) {
        up++;
        col++;
      } else if (matchers.volumeDown(rgb)) {
        down++;
        col++;
      }
    }
    if (col > 0) colTotals.push(col);
  }
  const bars = Math.round((up + down) / Math.max(1, area.height / 4));
  let dominant = "unknown";
  if (up + down < 20) dominant = "unknown";
  else if (up > down * 1.3) dominant = "green";
  else if (down > up * 1.3) dominant = "red";
  else dominant = "mixed";
  let increasing = null;
  if (colTotals.length >= 8) {
    const first = colTotals.slice(0, Math.floor(colTotals.length / 2)).reduce((a, b) => a + b, 0);
    const second = colTotals.slice(Math.floor(colTotals.length / 2)).reduce((a, b) => a + b, 0);
    if (second > first * 1.2) increasing = true;
    else if (second < first * 0.8) increasing = false;
    else increasing = false;
  }
  const status = bars >= 10 ? "IDENTIFICADO" : bars >= 4 ? "PARCIAL" : "NAO_IDENTIFICADO";
  const notes = [];
  notes.push(`Barras de volume detectadas (aprox.): ${bars}.`);
  notes.push(`Domin\xC3\xA2ncia: ${dominant}.`);
  if (increasing !== null) notes.push(`Tend\xC3\xAAncia de volume: ${increasing ? "aumentando" : "est\xC3\xA1vel/caindo"}.`);
  return { bars, dominant, increasing, status, notes };
}
function detectMacdVisual(width, height, image, area, matchers) {
  const macdMask = makeMask(width, height, image, (rgb) => matchers.macdLine(rgb), area);
  const sigMask = makeMask(width, height, image, (rgb) => matchers.macdSignal(rgb), area);
  const histUpMask = makeMask(width, height, image, (rgb) => matchers.macdHistUp(rgb), area);
  const histDownMask = makeMask(width, height, image, (rgb) => matchers.macdHistDown(rgb), area);
  const macdSample = sampleLineFromMask(macdMask, width, height, area, { maxJump: Math.max(10, Math.round(area.height * 0.2)) });
  const sigSample = sampleLineFromMask(sigMask, width, height, area, { maxJump: Math.max(10, Math.round(area.height * 0.2)) });
  const cross = detectCrossWithWindow(macdSample.points.length ? macdSample : null, sigSample.points.length ? sigSample : null, 6);
  let histUp = 0, histDown = 0;
  for (let y = area.y; y < area.y + area.height; y += 2) {
    for (let x = area.x; x < area.x + area.width; x += 2) {
      const idx = y * width + x;
      if (histUpMask[idx]) histUp++;
      if (histDownMask[idx]) histDown++;
    }
  }
  const histTotal = histUp + histDown;
  const histogramDetected = histTotal > 20;
  let histDirection = "unknown";
  if (histogramDetected) {
    const mid = area.x + Math.floor(area.width / 2);
    let left = 0, right = 0;
    for (let y = area.y; y < area.y + area.height; y += 2) {
      for (let x = area.x; x < area.x + area.width; x += 2) {
        const idx = y * width + x;
        if (!(histUpMask[idx] || histDownMask[idx])) continue;
        if (x < mid) left++;
        else right++;
      }
    }
    if (right > left * 1.2) histDirection = "increasing";
    else if (right < left * 0.8) histDirection = "decreasing";
    else histDirection = "flat";
  }
  const lineDetected = macdSample.points.length >= 10;
  const signalDetected = sigSample.points.length >= 10;
  const detected = lineDetected || signalDetected || histogramDetected;
  let status = "NAO_IDENTIFICADO";
  if (lineDetected && signalDetected || lineDetected && histogramDetected || signalDetected && histogramDetected) status = "IDENTIFICADO";
  else if (detected) status = "PARCIAL";
  const notes = [];
  if (lineDetected) notes.push(`Linha MACD detectada (${macdSample.points.length} pts, cont. ${macdSample.continuity.toFixed(0)}%).`);
  if (signalDetected) notes.push(`Linha de sinal detectada (${sigSample.points.length} pts, cont. ${sigSample.continuity.toFixed(0)}%).`);
  if (histogramDetected) notes.push(`Histograma detectado (up=${histUp}, down=${histDown}, dire\xC3\xA7\xC3\xA3o ${histDirection}).`);
  if (!detected) notes.push("MACD n\xC3\xA3o identificado visualmente no painel.");
  return { detected, lineDetected, signalDetected, histogramDetected, histogramDirection: histDirection, crossover: cross.cross, status, notes };
}
function detectStochasticVisual(width, height, image, area, matchers) {
  const kMask = makeMask(width, height, image, (rgb) => matchers.stochK(rgb), area);
  const dMask = makeMask(width, height, image, (rgb) => matchers.stochD(rgb), area);
  const obMask = makeMask(width, height, image, (rgb) => matchers.rsiOb(rgb), area);
  const osMask = makeMask(width, height, image, (rgb) => matchers.rsiOs(rgb), area);
  const kSample = sampleLineFromMask(kMask, width, height, area, { maxJump: Math.max(10, Math.round(area.height * 0.25)) });
  const dSample = sampleLineFromMask(dMask, width, height, area, { maxJump: Math.max(10, Math.round(area.height * 0.25)) });
  const obSample = sampleLineFromMask(obMask, width, height, area, { maxJump: 6 });
  const osSample = sampleLineFromMask(osMask, width, height, area, { maxJump: 6 });
  const kDetected = kSample.points.length >= 10;
  const dDetected = dSample.points.length >= 10;
  const detected = kDetected || dDetected;
  let position = "unknown";
  const yLast = kSample.points[kSample.points.length - 1]?.y;
  const obY = obSample.points.length >= 8 ? obSample.meanY : null;
  const osY = osSample.points.length >= 8 ? osSample.meanY : null;
  if (yLast != null && obY != null && osY != null) {
    const range = Math.max(1, osY - obY);
    const near = range * 0.12;
    if (yLast < obY - near) position = "above_80";
    else if (Math.abs(yLast - obY) <= near) position = "near_80";
    else if (yLast > osY + near) position = "below_20";
    else if (Math.abs(yLast - osY) <= near) position = "near_20";
    else position = "between";
  }
  const cross = detectCrossWithWindow(kDetected ? kSample : null, dDetected ? dSample : null, 6);
  let status = "NAO_IDENTIFICADO";
  if (kDetected && dDetected) status = "IDENTIFICADO";
  else if (detected) status = "PARCIAL";
  const notes = [];
  if (kDetected) notes.push(`%K detectado (${kSample.points.length} pts).`);
  if (dDetected) notes.push(`%D detectado (${dSample.points.length} pts).`);
  if (!detected) notes.push("Estoc\xC3\xA1stico n\xC3\xA3o identificado visualmente.");
  if (position !== "unknown") notes.push(`Posi\xC3\xA7\xC3\xA3o visual aproximada: ${position}.`);
  return { detected, kDetected, dDetected, position, crossover: cross.cross, status, notes };
}
function detectVwapVisual(width, height, image, mainArea, matchers, extraction) {
  const mask = makeMask(width, height, image, (rgb) => matchers.vwap(rgb), mainArea);
  const sample = sampleLineFromMask(mask, width, height, mainArea, { maxJump: Math.max(10, Math.round(mainArea.height * 0.05)) });
  const detected = sample.points.length >= 12 && sample.continuity >= 18;
  const status = detected && sample.continuity >= 35 ? "IDENTIFICADO" : detected ? "PARCIAL" : "NAO_IDENTIFICADO";
  const slope2 = slopeLabel(sample.slope);
  let priceAbove = null;
  const lastCandle = extraction.candles[extraction.candles.length - 1];
  if (lastCandle && sample.lastY != null) {
    const lastCloseY = yFromPrice(lastCandle.close, extraction.priceMin, extraction.priceMax, mainArea);
    priceAbove = lastCloseY < sample.lastY;
  }
  const notes = [];
  if (detected) notes.push(`VWAP detectado (${sample.points.length} pts, cont. ${sample.continuity.toFixed(0)}%).`);
  else notes.push("VWAP n\xC3\xA3o identificado visualmente.");
  return { detected, slope: slope2, priceAbove, status, notes };
}
function detectCross(a, b) {
  const r = detectCrossWithWindow(a, b, 8);
  return { cross: r.cross, index: r.index };
}
function recognizeVisualIndicatorsFromPixels(width, height, data, extraction, options) {
  const mode = options?.mode ?? "hybrid";
  const requestedPlatform = options?.platform ?? "auto";
  const mainArea = extraction.chartArea ?? { x: Math.round(width * 0.04), y: Math.round(height * 0.1), width: Math.round(width * 0.9), height: Math.round(height * 0.72) };
  const auto = detectPlatform(width, height, data, mainArea);
  const platformUsed = requestedPlatform === "auto" ? auto.detected !== "unknown" ? auto.detected : "iq_option" : requestedPlatform;
  const platformAutoDetected = requestedPlatform === "auto";
  const palette = PALETTES[platformUsed];
  const matchers = buildMatchers(palette);
  const legend = buildLegendMap(width, height, data, mainArea, palette, options);
  const rsiArea = detectRsiPanelArea(width, height, data, mainArea, matchers) ?? {
    x: mainArea.x,
    y: clamp(mainArea.y + Math.floor(mainArea.height * 0.72), 0, height - 40),
    width: mainArea.width,
    height: clamp(Math.floor(mainArea.height * 0.22), 30, Math.max(30, height - (mainArea.y + Math.floor(mainArea.height * 0.72)) - 2))
  };
  const macdArea = detectMacdPanelArea(width, height, data, mainArea, matchers, rsiArea);
  const stochArea = detectStochPanelArea(width, height, data, mainArea, matchers, [rsiArea, ...macdArea ? [macdArea] : []].filter(Boolean));
  const volumeArea = detectVolumePanelArea(width, height, data, mainArea, matchers);
  const panels = buildPanels(mainArea, rsiArea, macdArea, stochArea, volumeArea);
  const warnings = [];
  const notes = [];
  notes.push("Reconhecimento baseado em cor + posi\xC3\xA7\xC3\xA3o + continuidade + geometria (e legenda quando dispon\xC3\xADvel).");
  if (platformAutoDetected) notes.push(`Plataforma detectada automaticamente: ${palette.label}${auto.detected === "unknown" ? " (fallback IQ Option por baixa confian\xC3\xA7a)" : ""}.`);
  else notes.push(`Plataforma selecionada manualmente: ${palette.label}.`);
  notes.push(`Tema detectado: ${auto.theme}.`);
  if (legend.detected) notes.push("Legenda detectada: associa\xC3\xA7\xC3\xA3o cor+legenda aplicada com prioridade.");
  else notes.push("Sem legenda textual confirmada: usando heur\xC3\xADstica de cor/posi\xC3\xA7\xC3\xA3o.");
  const ema20Mask = makeMask(width, height, data, (rgb) => matchers.ema20(rgb), mainArea);
  const ema50Mask = makeMask(width, height, data, (rgb) => matchers.ema50(rgb), mainArea);
  const ema100Mask = makeMask(width, height, data, (rgb) => matchers.ema100(rgb), mainArea);
  const ema200Mask = makeMask(width, height, data, (rgb) => matchers.ema200(rgb), mainArea);
  const ema20Sample = sampleLineFromMaskWithColor(data, ema20Mask, width, height, mainArea, { maxJump: Math.max(14, Math.round(mainArea.height * 0.06)) });
  const ema50Sample = sampleLineFromMaskWithColor(data, ema50Mask, width, height, mainArea, { maxJump: Math.max(14, Math.round(mainArea.height * 0.06)) });
  const ema100Sample = sampleLineFromMaskWithColor(data, ema100Mask, width, height, mainArea, { maxJump: Math.max(14, Math.round(mainArea.height * 0.06)) });
  const ema200Sample = sampleLineFromMaskWithColor(data, ema200Mask, width, height, mainArea, { maxJump: Math.max(10, Math.round(mainArea.height * 0.04)), minPixelsPerColumn: 1 });
  const grid = detectGridPattern(width, height, data, mainArea);
  const ema200Single = isSingleLinePattern(ema200Sample, mainArea);
  const ema200Ambiguous = !ema200Single.ok || grid.isGridLike && ema200Sample.continuity < 75;
  const ema200Candidate = ema200Sample.points.length > 0 && (ema200Ambiguous || ema200Sample.continuity < 45);
  if (grid.isGridLike) warnings.push(`EMA200: ${grid.reason}`);
  if (ema200Sample.points.length > 0) notes.push(`EMA200: ${ema200Single.reason}`);
  const bbMask = makeMask(width, height, data, (rgb) => matchers.bb(rgb), mainArea);
  const bbGrayMask = makeMask(width, height, data, (rgb) => matchers.bbMiddle(rgb), mainArea);
  const bbBands = splitMaskByHorizontalBands(bbMask, width, height, mainArea, 4);
  let upperBand = null;
  let lowerBand = null;
  if (bbBands.length >= 2) {
    const sortedByStrength = [...bbBands].sort((a, b) => b.pixelCount - a.pixelCount).slice(0, 3);
    const sortedByPos = [...sortedByStrength].sort((a, b) => a.yMin - b.yMin);
    upperBand = { yMin: sortedByPos[0].yMin, yMax: sortedByPos[0].yMax };
    lowerBand = { yMin: sortedByPos[sortedByPos.length - 1].yMin, yMax: sortedByPos[sortedByPos.length - 1].yMax };
  } else if (bbBands.length === 1) {
    upperBand = { yMin: bbBands[0].yMin, yMax: bbBands[0].yMax };
  }
  const bbUpperSample = upperBand ? sampleLineFromMaskWithColor(data, bbMask, width, height, mainArea, { band: upperBand, maxJump: 10 }) : null;
  const bbLowerSample = lowerBand ? sampleLineFromMaskWithColor(data, bbMask, width, height, mainArea, { band: lowerBand, maxJump: 10 }) : null;
  const middleBandArea = upperBand && lowerBand ? { yMin: upperBand.yMax + 2, yMax: Math.max(upperBand.yMax + 3, lowerBand.yMin - 2) } : void 0;
  const bbMiddleSample = sampleLineFromMaskWithColor(data, bbGrayMask, width, height, mainArea, { band: middleBandArea, maxJump: 10, minPixelsPerColumn: 1 });
  const rsiMask = makeMask(width, height, data, (rgb) => matchers.rsi(rgb), rsiArea);
  const rsiObMask = makeMask(width, height, data, (rgb) => matchers.rsiOb(rgb), rsiArea);
  const rsiOsMask = makeMask(width, height, data, (rgb) => matchers.rsiOs(rgb), rsiArea);
  const rsiSample = sampleLineFromMaskWithColor(data, rsiMask, width, height, rsiArea, { maxJump: Math.max(10, Math.round(rsiArea.height * 0.25)), minPixelsPerColumn: 1 });
  const rsiObSample = sampleLineFromMaskWithColor(data, rsiObMask, width, height, rsiArea, { maxJump: 6, minPixelsPerColumn: 1 });
  const rsiOsSample = sampleLineFromMaskWithColor(data, rsiOsMask, width, height, rsiArea, { maxJump: 6, minPixelsPerColumn: 1 });
  const indicators = [];
  indicators.push(buildIndicatorLine({
    name: "EMA 20",
    indicator: "EMA20",
    expectedColor: rgbToHex(palette.ema20) || "#FFD700",
    detectedColor: rgbToHex(ema20Sample.colorSample),
    region: "main_chart",
    sample: ema20Sample.points.length ? ema20Sample : null,
    extraNotes: ["Cor alvo EMA20 + linha cont\xC3\xADnua no gr\xC3\xA1fico principal."],
    legendMatch: legendMatchFor("EMA20", legend),
    inExpectedPanel: true
  }));
  indicators.push(buildIndicatorLine({
    name: "EMA 50",
    indicator: "EMA50",
    expectedColor: rgbToHex(palette.ema50) || "#00BFFF",
    detectedColor: rgbToHex(ema50Sample.colorSample),
    region: "main_chart",
    sample: ema50Sample.points.length ? ema50Sample : null,
    extraNotes: ["Cor alvo EMA50 + linha cont\xC3\xADnua no gr\xC3\xA1fico principal."],
    legendMatch: legendMatchFor("EMA50", legend),
    inExpectedPanel: true
  }));
  indicators.push(buildIndicatorLine({
    name: "EMA 100",
    indicator: "EMA100",
    expectedColor: rgbToHex(palette.ema100) || "#FF8C00",
    detectedColor: rgbToHex(ema100Sample.colorSample),
    region: "main_chart",
    sample: ema100Sample.points.length ? ema100Sample : null,
    extraNotes: ["Cor alvo EMA100 + linha cont\xC3\xADnua no gr\xC3\xA1fico principal."],
    legendMatch: legendMatchFor("EMA100", legend),
    inExpectedPanel: true
  }));
  const ema200Legend = legendMatchFor("EMA200", legend);
  const ema200ForceStatus = ema200Sample.points.length ? ema200Ambiguous && !ema200Legend.matched ? ema200Candidate ? "PARCIAL" : "NAO_IDENTIFICADO" : void 0 : "NAO_IDENTIFICADO";
  indicators.push(buildIndicatorLine({
    name: "EMA 200",
    indicator: "EMA200",
    expectedColor: rgbToHex(palette.ema200) || "#FFFFFF",
    detectedColor: rgbToHex(ema200Sample.colorSample),
    region: "main_chart",
    sample: ema200Sample.points.length ? ema200Sample : null,
    extraNotes: [
      "Linha branca/clara \xC3\xA9 amb\xC3\xADgua (pode confundir com grade/eixo).",
      ema200Single.reason,
      grid.reason,
      ema200Legend.matched ? "Legenda confirmou EMA200." : "Sem confirma\xC3\xA7\xC3\xA3o por legenda para EMA200."
    ],
    legendMatch: ema200Legend,
    ambiguous: ema200Ambiguous,
    candidate: ema200Candidate,
    forceStatus: ema200ForceStatus,
    inExpectedPanel: true
  }));
  const bbUpperOk = !!bbUpperSample && bbUpperSample.points.length >= 10;
  const bbLowerOk = !!bbLowerSample && bbLowerSample.points.length >= 10 && lowerBand !== upperBand;
  const bbMiddleOk = !!bbMiddleSample && bbMiddleSample.points.length >= 10;
  if (bbBands.length === 1) warnings.push("Apenas uma faixa da cor de Bollinger detectada; bandas superior/inferior podem estar parciais/amb\xC3\xADguas.");
  if (bbBands.length === 0) warnings.push("Nenhuma banda de Bollinger detectada com a paleta atual.");
  const bbLegend = legendMatchFor("BB_UPPER", legend);
  indicators.push(buildIndicatorLine({ name: "Bollinger Superior", indicator: "BB_UPPER", expectedColor: rgbToHex(palette.bb) || "#00E5FF", detectedColor: rgbToHex(bbUpperSample?.colorSample ?? null), region: "main_chart", sample: bbUpperOk ? bbUpperSample : null, extraNotes: ["Linha superior da banda (cor + posi\xC3\xA7\xC3\xA3o geom\xC3\xA9trica + continuidade)."], legendMatch: bbLegend, inExpectedPanel: true }));
  indicators.push(buildIndicatorLine({ name: "Bollinger M\xC3\xA9dia", indicator: "BB_MIDDLE", expectedColor: rgbToHex(palette.bbMiddle) || "#A0A0A0", detectedColor: rgbToHex(bbMiddleSample?.colorSample ?? null), region: "main_chart", sample: bbMiddleOk ? bbMiddleSample : null, extraNotes: ["Linha m\xC3\xA9dia (posi\xC3\xA7\xC3\xA3o entre bandas quando dispon\xC3\xADvel)."], legendMatch: bbLegend, inExpectedPanel: true }));
  indicators.push(buildIndicatorLine({ name: "Bollinger Inferior", indicator: "BB_LOWER", expectedColor: rgbToHex(palette.bb) || "#00E5FF", detectedColor: rgbToHex(bbLowerSample?.colorSample ?? null), region: "main_chart", sample: bbLowerOk ? bbLowerSample : null, extraNotes: ["Linha inferior da banda (cor + posi\xC3\xA7\xC3\xA3o geom\xC3\xA9trica + continuidade)."], legendMatch: bbLegend, inExpectedPanel: true }));
  const rsiDetected = rsiSample.points.length >= 10;
  const rsiObDetected = rsiObSample.points.length >= 10;
  const rsiOsDetected = rsiOsSample.points.length >= 10;
  const rsiLegend = legendMatchFor("RSI", legend);
  indicators.push(buildIndicatorLine({ name: "RSI (linha)", indicator: "RSI", expectedColor: rgbToHex(palette.rsi) || "#C084FC", detectedColor: rgbToHex(rsiSample.colorSample), region: "rsi_panel", sample: rsiDetected ? rsiSample : null, extraNotes: ["Linha RSI detectada apenas dentro do painel RSI (painel inferior)."], legendMatch: rsiLegend, inExpectedPanel: true, panelId: "rsi_panel" }));
  indicators.push(buildIndicatorLine({ name: "RSI Sobrecompra (70)", indicator: "RSI_OB", expectedColor: rgbToHex(palette.rsiOb) || "#FF5252", detectedColor: rgbToHex(rsiObSample.colorSample), region: "rsi_panel", sample: rsiObDetected ? rsiObSample : null, extraNotes: ["Linha de refer\xC3\xAAncia 70 (painel RSI)."], legendMatch: rsiLegend, inExpectedPanel: true, panelId: "rsi_panel" }));
  indicators.push(buildIndicatorLine({ name: "RSI Sobrevenda (30)", indicator: "RSI_OS", expectedColor: rgbToHex(palette.rsiOs) || "#00C853", detectedColor: rgbToHex(rsiOsSample.colorSample), region: "rsi_panel", sample: rsiOsDetected ? rsiOsSample : null, extraNotes: ["Linha de refer\xC3\xAAncia 30 (painel RSI)."], legendMatch: rsiLegend, inExpectedPanel: true, panelId: "rsi_panel" }));
  const macdVisual = macdArea ? detectMacdVisual(width, height, data, macdArea, matchers) : { detected: false, lineDetected: false, signalDetected: false, histogramDetected: false, histogramDirection: "unknown", crossover: null, status: "NAO_IDENTIFICADO", notes: ["Painel MACD n\xC3\xA3o detectado."] };
  if (macdArea) {
    const macdLegend = legendMatchFor("MACD_LINE", legend);
    const macdLineMask = makeMask(width, height, data, (rgb) => matchers.macdLine(rgb), macdArea);
    const macdSigMask = makeMask(width, height, data, (rgb) => matchers.macdSignal(rgb), macdArea);
    const macdLineSample = sampleLineFromMaskWithColor(data, macdLineMask, width, height, macdArea, { maxJump: Math.max(8, Math.round(macdArea.height * 0.2)) });
    const macdSigSample = sampleLineFromMaskWithColor(data, macdSigMask, width, height, macdArea, { maxJump: Math.max(8, Math.round(macdArea.height * 0.2)) });
    const macdCross = detectCrossWithWindow(macdLineSample.points.length ? macdLineSample : null, macdSigSample.points.length ? macdSigSample : null, 6);
    indicators.push(buildIndicatorLine({ name: "MACD Linha", indicator: "MACD_LINE", expectedColor: rgbToHex(palette.macdLine) || "#00BCD4", detectedColor: rgbToHex(macdLineSample.colorSample), region: "macd_panel", sample: macdLineSample.points.length >= 8 ? macdLineSample : null, extraNotes: ["Detectado apenas no painel MACD."], legendMatch: macdLegend, inExpectedPanel: true, panelId: "macd_panel", crossingIndex: macdCross.index }));
    indicators.push(buildIndicatorLine({ name: "MACD Sinal", indicator: "MACD_SIGNAL", expectedColor: rgbToHex(palette.macdSignal) || "#FF9800", detectedColor: rgbToHex(macdSigSample.colorSample), region: "macd_panel", sample: macdSigSample.points.length >= 8 ? macdSigSample : null, extraNotes: ["Detectado apenas no painel MACD."], legendMatch: macdLegend, inExpectedPanel: true, panelId: "macd_panel", crossingIndex: macdCross.index }));
    indicators.push({
      name: "MACD Histograma",
      indicator: "MACD_HIST",
      expectedColor: `${rgbToHex(palette.macdHistUp) || "#26A69A"}/${rgbToHex(palette.macdHistDown) || "#EF5350"}`,
      detectedColor: macdVisual.histogramDetected ? rgbToHex(palette.macdHistUp) || "#26A69A" : null,
      region: "macd_panel",
      continuity: macdVisual.histogramDetected ? 60 : 0,
      quality: macdVisual.histogramDetected ? 60 : 0,
      status: macdVisual.histogramDetected ? "PARCIAL" : "NAO_IDENTIFICADO",
      pointsCount: macdVisual.histogramDetected ? 1 : 0,
      slope: null,
      yMean: null,
      yLast: null,
      notes: macdVisual.notes,
      confidenceReasons: [
        { factor: "color", impact: macdVisual.histogramDetected ? 20 : -10, detail: macdVisual.histogramDetected ? "Barras de histograma detectadas por cor." : "Histograma n\xC3\xA3o detectado." },
        { factor: "panel", impact: 10, detail: "An\xC3\xA1lise restrita ao painel MACD." }
      ],
      legendMatch: macdLegend,
      ambiguous: false,
      candidate: macdVisual.histogramDetected,
      panelId: "macd_panel"
    });
  } else {
    indicators.push(buildIndicatorLine({ name: "MACD Linha", indicator: "MACD_LINE", expectedColor: rgbToHex(palette.macdLine) || "#00BCD4", detectedColor: null, region: "macd_panel", sample: null, extraNotes: ["Painel MACD n\xC3\xA3o detectado."], inExpectedPanel: false }));
    indicators.push(buildIndicatorLine({ name: "MACD Sinal", indicator: "MACD_SIGNAL", expectedColor: rgbToHex(palette.macdSignal) || "#FF9800", detectedColor: null, region: "macd_panel", sample: null, extraNotes: ["Painel MACD n\xC3\xA3o detectado."], inExpectedPanel: false }));
    indicators.push(buildIndicatorLine({ name: "MACD Histograma", indicator: "MACD_HIST", expectedColor: `${rgbToHex(palette.macdHistUp) || "#26A69A"}/${rgbToHex(palette.macdHistDown) || "#EF5350"}`, detectedColor: null, region: "macd_panel", sample: null, extraNotes: ["Painel MACD n\xC3\xA3o detectado."], inExpectedPanel: false }));
  }
  const stochasticVisual = stochArea ? detectStochasticVisual(width, height, data, stochArea, matchers) : { detected: false, kDetected: false, dDetected: false, position: "unknown", crossover: null, status: "NAO_IDENTIFICADO", notes: ["Painel Estoc\xE1stico n\xE3o detectado."] };
  if (stochArea) {
    const stochLegend = legendMatchFor("STOCH_K", legend);
    const kMask = makeMask(width, height, data, (rgb) => matchers.stochK(rgb), stochArea);
    const dMask = makeMask(width, height, data, (rgb) => matchers.stochD(rgb), stochArea);
    const kSample = sampleLineFromMaskWithColor(data, kMask, width, height, stochArea, { maxJump: Math.max(8, Math.round(stochArea.height * 0.25)) });
    const dSample = sampleLineFromMaskWithColor(data, dMask, width, height, stochArea, { maxJump: Math.max(8, Math.round(stochArea.height * 0.25)) });
    indicators.push(buildIndicatorLine({ name: "Estoc\xC3\xA1stico %K", indicator: "STOCH_K", expectedColor: rgbToHex(palette.stochK) || "#2196F3", detectedColor: rgbToHex(kSample.colorSample), region: "stoch_panel", sample: kSample.points.length >= 8 ? kSample : null, extraNotes: ["Detectado apenas no painel estoc\xC3\xA1stico."], legendMatch: stochLegend, inExpectedPanel: true, panelId: "stoch_panel" }));
    indicators.push(buildIndicatorLine({ name: "Estoc\xC3\xA1stico %D", indicator: "STOCH_D", expectedColor: rgbToHex(palette.stochD) || "#FF9800", detectedColor: rgbToHex(dSample.colorSample), region: "stoch_panel", sample: dSample.points.length >= 8 ? dSample : null, extraNotes: ["Detectado apenas no painel estoc\xC3\xA1stico."], legendMatch: stochLegend, inExpectedPanel: true, panelId: "stoch_panel" }));
  } else {
    indicators.push(buildIndicatorLine({ name: "Estoc\xC3\xA1stico %K", indicator: "STOCH_K", expectedColor: rgbToHex(palette.stochK) || "#2196F3", detectedColor: null, region: "stoch_panel", sample: null, extraNotes: ["Painel estoc\xC3\xA1stico n\xC3\xA3o detectado."], inExpectedPanel: false }));
    indicators.push(buildIndicatorLine({ name: "Estoc\xC3\xA1stico %D", indicator: "STOCH_D", expectedColor: rgbToHex(palette.stochD) || "#FF9800", detectedColor: null, region: "stoch_panel", sample: null, extraNotes: ["Painel estoc\xC3\xA1stico n\xC3\xA3o detectado."], inExpectedPanel: false }));
  }
  const volPanel = volumeArea ?? { x: mainArea.x, y: mainArea.y + Math.floor(mainArea.height * 0.82), width: mainArea.width, height: Math.max(20, Math.floor(mainArea.height * 0.16)) };
  const volumeInfo = detectVolumeBars(width, height, data, volPanel, matchers);
  indicators.push({
    name: "Volume (barras)",
    indicator: "VOLUME_BARS",
    expectedColor: `${rgbToHex(palette.volumeUp) || "#26A69A"}/${rgbToHex(palette.volumeDown) || "#EF5350"}`,
    detectedColor: volumeInfo.bars > 0 ? volumeInfo.dominant === "red" ? rgbToHex(palette.volumeDown) : rgbToHex(palette.volumeUp) : null,
    region: "volume_panel",
    continuity: clamp(Math.round(volumeInfo.bars * 5), 0, 100),
    quality: volumeInfo.bars >= 10 ? 65 : volumeInfo.bars >= 4 ? 40 : 0,
    status: volumeInfo.status,
    pointsCount: volumeInfo.bars,
    slope: null,
    yMean: null,
    yLast: null,
    notes: volumeInfo.notes,
    confidenceReasons: [
      { factor: "color", impact: volumeInfo.bars > 0 ? 20 : -10, detail: volumeInfo.bars > 0 ? "Barras coloridas de volume detectadas." : "Sem barras de volume detectadas." },
      { factor: "position", impact: volumeArea ? 10 : 0, detail: volumeArea ? "Painel/\xC3\xA1rea de volume identificado." : "Usando faixa inferior do gr\xC3\xA1fico como fallback." }
    ],
    legendMatch: { matched: false },
    ambiguous: !volumeArea,
    candidate: !volumeArea && volumeInfo.bars > 0,
    panelId: volumeArea ? "volume_panel" : null
  });
  const volumeVisual = {
    detected: volumeInfo.bars > 0,
    barsDetected: volumeInfo.bars,
    dominantColor: volumeInfo.dominant,
    increasing: volumeInfo.increasing,
    status: volumeInfo.status,
    notes: volumeInfo.notes
  };
  const vwapVisual = detectVwapVisual(width, height, data, mainArea, matchers, extraction);
  const vwapMask = makeMask(width, height, data, (rgb) => matchers.vwap(rgb), mainArea);
  const vwapSample = sampleLineFromMaskWithColor(data, vwapMask, width, height, mainArea, { maxJump: Math.max(10, Math.round(mainArea.height * 0.05)) });
  indicators.push(buildIndicatorLine({ name: "VWAP", indicator: "VWAP", expectedColor: rgbToHex(palette.vwap) || "#9C27B0", detectedColor: rgbToHex(vwapSample.colorSample), region: "main_chart", sample: vwapSample.points.length >= 10 ? vwapSample : null, extraNotes: vwapVisual.notes, legendMatch: legendMatchFor("VWAP", legend), inExpectedPanel: true }));
  const ema20 = indicators.find((i) => i.indicator === "EMA20");
  const ema50 = indicators.find((i) => i.indicator === "EMA50");
  const ema100 = indicators.find((i) => i.indicator === "EMA100");
  const lastCandle = extraction.candles[extraction.candles.length - 1];
  const lastCandleY = lastCandle ? yFromPrice(lastCandle.close, extraction.priceMin, extraction.priceMax, mainArea) : null;
  const cross20_50 = detectCross(ema20Sample.points.length ? ema20Sample : null, ema50Sample.points.length ? ema50Sample : null);
  const cross50_100 = detectCross(ema50Sample.points.length ? ema50Sample : null, ema100Sample.points.length ? ema100Sample : null);
  if (ema20 && cross20_50.index != null) ema20.crossingIndex = cross20_50.index;
  if (ema50 && cross50_100.index != null) ema50.crossingIndex = cross50_100.index;
  const emaAlignment = {
    ema20AboveEma50: ema20?.yLast != null && ema50?.yLast != null ? ema20.yLast < ema50.yLast : null,
    ema20AboveEma100: ema20?.yLast != null && ema100?.yLast != null ? ema20.yLast < ema100.yLast : null,
    ema50AboveEma100: ema50?.yLast != null && ema100?.yLast != null ? ema50.yLast < ema100.yLast : null,
    priceAboveEma20: lastCandleY != null && ema20?.yLast != null ? lastCandleY < ema20.yLast : null,
    priceAboveEma50: lastCandleY != null && ema50?.yLast != null ? lastCandleY < ema50.yLast : null,
    ema20Slope: slopeLabel(ema20Sample.slope),
    ema50Slope: slopeLabel(ema50Sample.slope),
    ema100Slope: slopeLabel(ema100Sample.slope),
    separation: computeEmaSeparation(ema20?.yLast ?? null, ema50?.yLast ?? null, ema100?.yLast ?? null, mainArea.height),
    cross20_50: cross20_50.cross,
    cross50_100: cross50_100.cross,
    cross20_50Index: cross20_50.index,
    cross50_100Index: cross50_100.index
  };
  const bbUpperY = bbUpperSample?.lastY ?? null;
  const bbLowerY = bbLowerSample?.lastY ?? null;
  const lastHighY = lastCandle ? yFromPrice(lastCandle.high, extraction.priceMin, extraction.priceMax, mainArea) : null;
  const lastLowY = lastCandle ? yFromPrice(lastCandle.low, extraction.priceMin, extraction.priceMax, mainArea) : null;
  const lastCloseY = lastCandle ? yFromPrice(lastCandle.close, extraction.priceMin, extraction.priceMax, mainArea) : null;
  const bbRange = bbUpperY != null && bbLowerY != null ? Math.abs(bbLowerY - bbUpperY) : null;
  const nearTol = bbRange != null ? bbRange * 0.12 : mainArea.height * 0.03;
  const rejectionUpper = !!(bbUpperY != null && lastHighY != null && lastCloseY != null && lastHighY <= bbUpperY + nearTol && lastCloseY > bbUpperY + nearTol * 0.6);
  const rejectionLower = !!(bbLowerY != null && lastLowY != null && lastCloseY != null && lastLowY >= bbLowerY - nearTol && lastCloseY < bbLowerY - nearTol * 0.6);
  const priceOutsideUpper = bbUpperY != null && lastCloseY != null ? lastCloseY < bbUpperY - nearTol * 0.2 : null;
  const priceOutsideLower = bbLowerY != null && lastCloseY != null ? lastCloseY > bbLowerY + nearTol * 0.2 : null;
  const bbWidthSeries = getBandWidthSeries(bbUpperSample, bbLowerSample);
  const squeezeExpansion = classifyBandWidth(bbWidthSeries);
  const bollingerVisual = {
    upperDetected: bbUpperOk,
    middleDetected: bbMiddleOk,
    lowerDetected: bbLowerOk,
    priceNearUpper: bbUpperY != null && lastHighY != null ? lastHighY <= bbUpperY + nearTol : null,
    priceNearLower: bbLowerY != null && lastLowY != null ? lastLowY >= bbLowerY - nearTol : null,
    priceOutsideUpper,
    priceOutsideLower,
    squeeze: squeezeExpansion.squeeze,
    expansion: squeezeExpansion.expansion,
    rejectionUpper,
    rejectionLower,
    walkingUpper: bbUpperY != null && lastCloseY != null ? Math.abs(lastCloseY - bbUpperY) < nearTol && !rejectionUpper : null,
    walkingLower: bbLowerY != null && lastCloseY != null ? Math.abs(lastCloseY - bbLowerY) < nearTol && !rejectionLower : null
  };
  const rsiVisual = computeRsiVisual(rsiSample, rsiObSample, rsiOsSample, rsiArea);
  const recognizedCount = indicators.filter((i) => i.status === "IDENTIFICADO").length;
  const partialCount = indicators.filter((i) => i.status === "PARCIAL").length;
  const overallQuality = clamp(Math.round(indicators.reduce((s, i) => s + i.quality, 0) / Math.max(1, indicators.length)), 0, 100);
  if (recognizedCount === 0) warnings.push("Nenhum indicador visual foi identificado com seguran\xC3\xA7a nesta imagem.");
  if (ema20?.status === "NAO_IDENTIFICADO" && ema50?.status === "NAO_IDENTIFICADO") warnings.push("EMAs principais (20/50) n\xC3\xA3o identificadas visualmente; tend\xC3\xAAncia visual por EMA pode ficar indispon\xC3\xADvel.");
  if (!rsiDetected) warnings.push("Linha RSI n\xC3\xA3o identificada no painel RSI; leitura visual de RSI ficar\xC3\xA1 indispon\xC3\xADvel.");
  const status = recognizedCount > 0 ? partialCount > 0 || recognizedCount < 3 ? "partial" : "ok" : "unavailable";
  return {
    engine: "NEXUS COLOR RECOGNITION ENGINE",
    status,
    overallQuality,
    notes,
    warnings,
    indicators,
    emaAlignment,
    bollingerVisual,
    rsiVisual,
    macdVisual,
    stochasticVisual,
    volumeVisual,
    vwapVisual,
    platformUsed,
    platformDetected: auto.detected,
    platformAutoDetected,
    legend,
    panels,
    recognitionMode: mode
  };
}
function computeEmaSeparation(ema20Y, ema50Y, ema100Y, chartHeight) {
  const vals = [ema20Y, ema50Y, ema100Y].filter((v) => typeof v === "number");
  if (vals.length < 2) return null;
  const spread = Math.max(...vals) - Math.min(...vals);
  const ratio = spread / Math.max(1, chartHeight);
  if (ratio < 0.02) return "tight";
  if (ratio < 0.06) return "moderate";
  return "wide";
}
function getBandWidthSeries(upper, lower) {
  if (!upper || !lower) return [];
  const lowerMap = /* @__PURE__ */ new Map();
  for (const p of lower.points) lowerMap.set(p.x, p.y);
  const widths = [];
  for (const p of upper.points) {
    const yl = lowerMap.get(p.x);
    if (yl != null) widths.push(Math.abs(yl - p.y));
  }
  return widths;
}
function classifyBandWidth(widths) {
  if (widths.length < 10) return { squeeze: null, expansion: null };
  const recent = widths.slice(-10);
  const prev = widths.slice(-30, -10);
  if (prev.length < 5) return { squeeze: null, expansion: null };
  const avgRecent = recent.reduce((a, b) => a + b, 0) / recent.length;
  const avgPrev = prev.reduce((a, b) => a + b, 0) / prev.length;
  if (avgPrev === 0) return { squeeze: null, expansion: null };
  return {
    squeeze: avgRecent < avgPrev * 0.8,
    expansion: avgRecent > avgPrev * 1.2
  };
}
function computeRsiVisual(rsi2, ob, os, _panel) {
  const rsiDetected = rsi2.points.length >= 10;
  const obDetected = ob.points.length >= 10;
  const osDetected = os.points.length >= 10;
  if (!rsiDetected) {
    return {
      rsiLineDetected: false,
      overboughtLineDetected: obDetected,
      oversoldLineDetected: osDetected,
      position: "unknown",
      direction: "unknown",
      leavingOverbought: null,
      leavingOversold: null,
      valueEstimateAllowed: false
    };
  }
  const yLast = rsi2.points[rsi2.points.length - 1]?.y;
  const yPrev = rsi2.points[Math.max(0, rsi2.points.length - 4)]?.y;
  const obY = obDetected ? ob.meanY : null;
  const osY = osDetected ? os.meanY : null;
  let position = "unknown";
  if (yLast != null && obY != null && osY != null) {
    const range = Math.max(1, osY - obY);
    const near = range * 0.12;
    if (yLast < obY - near) position = "above_70";
    else if (Math.abs(yLast - obY) <= near) position = "near_70";
    else if (yLast > osY + near) position = "below_30";
    else if (Math.abs(yLast - osY) <= near) position = "near_30";
    else position = "between";
  } else if (yLast != null && obY != null) {
    const near = Math.max(4, Math.abs((osY ?? obY + 40) - obY) * 0.12);
    if (yLast < obY - near) position = "above_70";
    else if (Math.abs(yLast - obY) <= near) position = "near_70";
    else position = "between";
  } else if (yLast != null && osY != null) {
    const near = Math.max(4, Math.abs(osY - (obY ?? osY - 40)) * 0.12);
    if (yLast > osY + near) position = "below_30";
    else if (Math.abs(yLast - osY) <= near) position = "near_30";
    else position = "between";
  }
  let direction = "unknown";
  if (yLast != null && yPrev != null) {
    const delta = yPrev - yLast;
    if (delta > 1.5) direction = "up";
    else if (delta < -1.5) direction = "down";
    else direction = "flat";
  }
  let leavingOverbought = null;
  let leavingOversold = null;
  if (yLast != null && yPrev != null && obY != null) {
    leavingOverbought = yPrev <= obY && yLast > obY || position === "near_70" && direction === "down";
  }
  if (yLast != null && yPrev != null && osY != null) {
    leavingOversold = yPrev >= osY && yLast < osY || position === "near_30" && direction === "up";
  }
  return {
    rsiLineDetected: rsiDetected,
    overboughtLineDetected: obDetected,
    oversoldLineDetected: osDetected,
    position,
    direction,
    leavingOverbought,
    leavingOversold,
    valueEstimateAllowed: false
  };
}
function unavailableRecognition(reason, platformUsed = "iq_option", mode = "hybrid") {
  return {
    engine: "NEXUS COLOR RECOGNITION ENGINE",
    status: "unavailable",
    overallQuality: 0,
    notes: [],
    warnings: [reason],
    indicators: [],
    emaAlignment: { ema20AboveEma50: null, ema20AboveEma100: null, ema50AboveEma100: null, priceAboveEma20: null, priceAboveEma50: null, ema20Slope: null, ema50Slope: null, ema100Slope: null, separation: null, cross20_50: null, cross50_100: null, cross20_50Index: null, cross50_100Index: null },
    bollingerVisual: { upperDetected: false, middleDetected: false, lowerDetected: false, priceNearUpper: null, priceNearLower: null, priceOutsideUpper: null, priceOutsideLower: null, squeeze: null, expansion: null, rejectionUpper: null, rejectionLower: null, walkingUpper: null, walkingLower: null },
    rsiVisual: { rsiLineDetected: false, overboughtLineDetected: false, oversoldLineDetected: false, position: "unknown", direction: "unknown", leavingOverbought: null, leavingOversold: null, valueEstimateAllowed: false },
    macdVisual: { detected: false, lineDetected: false, signalDetected: false, histogramDetected: false, histogramDirection: "unknown", crossover: null, status: "NAO_IDENTIFICADO", notes: [] },
    stochasticVisual: { detected: false, kDetected: false, dDetected: false, position: "unknown", crossover: null, status: "NAO_IDENTIFICADO", notes: [] },
    volumeVisual: { detected: false, barsDetected: 0, dominantColor: "unknown", increasing: null, status: "NAO_IDENTIFICADO", notes: [] },
    vwapVisual: { detected: false, slope: null, priceAbove: null, status: "NAO_IDENTIFICADO", notes: [] },
    platformUsed,
    platformDetected: "unknown",
    platformAutoDetected: true,
    legend: { detected: false, entries: [], notes: [] },
    panels: [],
    recognitionMode: mode
  };
}
async function recognizeVisualIndicators(dataUrl, extraction, options) {
  const mode = options?.mode ?? "hybrid";
  const requested = options?.platform ?? "auto";
  const platformFallback = requested === "auto" ? "iq_option" : requested;
  try {
    const img = await loadImage2(dataUrl);
    const width = extraction.imageWidth;
    const height = extraction.imageHeight;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) {
      return unavailableRecognition("Canvas 2D indispon\xC3\xADvel para reconhecimento de cores.", platformFallback, mode);
    }
    ctx.drawImage(img, 0, 0, width, height);
    const image = ctx.getImageData(0, 0, width, height);
    return recognizeVisualIndicatorsFromPixels(width, height, image.data, extraction, options);
  } catch (err) {
    return unavailableRecognition(`Falha no reconhecimento visual: ${err?.message ?? "erro desconhecido"}`, platformFallback, mode);
  }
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
function slope(values, lookback = 3) {
  const valid = [];
  for (let i = Math.max(0, values.length - lookback); i < values.length; i++) {
    const v = values[i];
    if (v !== null && Number.isFinite(v)) valid.push({ x: i, y: v });
  }
  if (valid.length < 2) return null;
  const n = valid.length;
  const meanX = avg(valid.map((p) => p.x));
  const meanY = avg(valid.map((p) => p.y));
  let num = 0;
  let den = 0;
  for (const p of valid) {
    num += (p.x - meanX) * (p.y - meanY);
    den += (p.x - meanX) ** 2;
  }
  if (den === 0) return 0;
  return num / den;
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
function obvProxy(closes, ranges) {
  const out = Array(closes.length).fill(null);
  if (closes.length < 2) return out;
  let acc = 0;
  out[0] = 0;
  for (let i = 1; i < closes.length; i++) {
    const vol = Math.max(1e-4, ranges[i] || 1e-4);
    if (closes[i] > closes[i - 1]) acc += vol;
    else if (closes[i] < closes[i - 1]) acc -= vol;
    out[i] = acc;
  }
  return out;
}
function atrPercent(atrValues, closes) {
  const out = Array(closes.length).fill(null);
  for (let i = 0; i < closes.length; i++) {
    const a = atrValues[i];
    const c = closes[i];
    if (a === null || !Number.isFinite(a) || !Number.isFinite(c) || c === 0) continue;
    out[i] = a / Math.abs(c) * 100;
  }
  return out;
}
function zScore(values, period) {
  const out = Array(values.length).fill(null);
  if (period <= 1 || values.length < period) return out;
  for (let i = period - 1; i < values.length; i++) {
    const slice = values.slice(i - period + 1, i + 1);
    const mean2 = avg(slice);
    const sd = stdDev(slice);
    out[i] = sd === 0 ? 0 : (values[i] - mean2) / sd;
  }
  return out;
}
function normalizedSlope(values, lookback) {
  if (values.length < lookback || lookback < 2) return null;
  const slice = values.slice(-lookback);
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
  const rawSlope = num / den;
  if (meanY === 0) return rawSlope;
  return rawSlope / Math.abs(meanY) * 100;
}
function kaufmanEfficiencyRatio(values, period) {
  if (values.length < period + 1 || period <= 0) return null;
  const start = values.length - period - 1;
  const end = values.length - 1;
  const change = Math.abs(values[end] - values[start]);
  let volatility = 0;
  for (let i = start + 1; i <= end; i++) {
    volatility += Math.abs(values[i] - values[i - 1]);
  }
  if (volatility === 0) return change === 0 ? 0 : 1;
  return change / volatility;
}
function buildDerivedSeriesCache(candles) {
  const closes = candles.map((c) => c.close);
  const highs = candles.map((c) => c.high);
  const lows = candles.map((c) => c.low);
  const opens = candles.map((c) => c.open);
  const ranges = candles.map((c) => Math.max(0, c.high - c.low));
  const bodies = candles.map((c) => Math.abs(c.close - c.open));
  const returns = closes.map((c, i) => i === 0 ? 0 : closes[i - 1] === 0 ? 0 : (c - closes[i - 1]) / Math.abs(closes[i - 1]));
  const typicalPrices = candles.map((c) => (c.high + c.low + c.close) / 3);
  return { closes, highs, lows, opens, ranges, bodies, returns, typicalPrices };
}

// src/lib/engine/trend.ts
function getTfThresholds(tf) {
  if (tf === "M5") {
    return {
      minCrossDisplacementPct: 0.06,
      slope9Strong: 1e-3,
      slope20Strong: 8e-4,
      slope50Strong: 45e-5,
      slope100Strong: 3e-4,
      slope200Strong: 22e-5,
      slopeFlat20: 25e-5,
      linShort: 1e-3,
      linLong: 7e-4,
      extEma20Pct: 1
    };
  }
  if (tf === "M1") {
    return {
      minCrossDisplacementPct: 0.03,
      slope9Strong: 5e-4,
      slope20Strong: 35e-5,
      slope50Strong: 2e-4,
      slope100Strong: 12e-5,
      slope200Strong: 1e-4,
      slopeFlat20: 15e-5,
      linShort: 6e-4,
      linLong: 35e-5,
      extEma20Pct: 1.4
    };
  }
  return {
    minCrossDisplacementPct: 0.04,
    slope9Strong: 7e-4,
    slope20Strong: 5e-4,
    slope50Strong: 3e-4,
    slope100Strong: 2e-4,
    slope200Strong: 15e-5,
    slopeFlat20: 15e-5,
    linShort: 8e-4,
    linLong: 5e-4,
    extEma20Pct: 1.2
  };
}
function pctDistance(a, b) {
  if (!Number.isFinite(a) || !Number.isFinite(b) || b === 0) return 0;
  return (a - b) / Math.abs(b) * 100;
}
function barsSinceEmaCross(fast, slow) {
  let lastDiff = null;
  let bars = 0;
  let seen = 0;
  for (let i = fast.length - 1; i >= 0; i--) {
    const f = fast[i];
    const s = slow[i];
    if (f === null || s === null) continue;
    const diff = f - s;
    if (lastDiff === null) {
      lastDiff = diff;
      seen++;
      continue;
    }
    bars++;
    seen++;
    if (lastDiff > 0 && diff <= 0 || lastDiff < 0 && diff >= 0 || lastDiff === 0 && diff !== 0) {
      return bars;
    }
    lastDiff = diff;
  }
  return seen > 0 ? null : null;
}
function barsSinceAlignmentStart(ema20Series, ema50Series, ema100Series, ema200Series, direction) {
  let bars = 0;
  let any = false;
  for (let i = ema20Series.length - 1; i >= 0; i--) {
    const e20 = ema20Series[i];
    const e50 = ema50Series[i];
    const e100 = ema100Series[i];
    const e200 = ema200Series[i];
    if (e20 === null || e50 === null || e100 === null || e200 === null) continue;
    const aligned = direction === "bull" ? e20 > e50 && e50 > e100 && e100 > e200 : e20 < e50 && e50 < e100 && e100 < e200;
    if (!aligned) break;
    any = true;
    bars++;
  }
  return any ? bars : null;
}
function analyzeTrend(candles, visual, options) {
  const closes = candles.map((c) => c.close);
  const ema9Series = ema(closes, 9);
  const ema20Series = ema(closes, 20);
  const ema50Series = ema(closes, 50);
  const ema100Series = ema(closes, 100);
  const ema200Series = ema(closes, 200);
  const ema9 = lastValue(ema9Series);
  const ema20 = lastValue(ema20Series);
  const ema50 = lastValue(ema50Series);
  const ema100 = lastValue(ema100Series);
  const ema200 = lastValue(ema200Series);
  const ema20Prev = prevValue(ema20Series, 1);
  const ema50Prev = prevValue(ema50Series, 1);
  const ema100Prev = prevValue(ema100Series, 1);
  const ema200Prev = prevValue(ema200Series, 1);
  const slope9 = slope(ema9Series, 3);
  const slope20 = slope(ema20Series, 4);
  const slope50 = slope(ema50Series, 4);
  const slope100 = slope(ema100Series, 5);
  const slope200 = slope(ema200Series, 6);
  const price = closes[closes.length - 1] ?? null;
  const pricePrev = closes[closes.length - 2] ?? null;
  const linSlope = linearRegressionSlope(closes, Math.min(20, closes.length));
  const linSlopeLong = linearRegressionSlope(closes, Math.min(60, closes.length));
  const linSlopeMicro = linearRegressionSlope(closes, Math.min(8, closes.length));
  const tf = options?.timeframe;
  const th = getTfThresholds(tf);
  const regimeLabel = String(options?.regimeLabel ?? "");
  const regimeAvoid = !!options?.regimeAvoid;
  const regimeChopStrong = !!options?.regimeChopStrong;
  const isChoppyRegime = regimeChopStrong || regimeAvoid || /lateral|chop|consolida|range/i.test(regimeLabel);
  const evidences = [];
  const missing = [];
  const reasons = [];
  if (price === null) missing.push("Pre\xE7o de fechamento indispon\xEDvel.");
  if (ema20 === null) missing.push("EMA 20 indispon\xEDvel (poucos candles).");
  if (ema50 === null) missing.push("EMA 50 indispon\xEDvel (poucos candles).");
  if (ema100 === null) missing.push("EMA 100 indispon\xEDvel (poucos candles) \u2014 contexto de tend\xEAncia mais longa limitado.");
  if (ema200 === null) missing.push("EMA 200 indispon\xEDvel (poucos candles) \u2014 vi\xE9s estrutural de longo prazo limitado.");
  if (ema9 !== null) evidences.push({ label: "EMA 9", value: formatNum(ema9, 4), detail: slope9 !== null ? `Inclina\xE7\xE3o: ${formatNum(slope9, 6)}` : void 0 });
  if (ema20 !== null) evidences.push({ label: "EMA 20", value: formatNum(ema20, 4), detail: slope20 !== null ? `Inclina\xE7\xE3o: ${formatNum(slope20, 6)}` : void 0 });
  if (ema50 !== null) evidences.push({ label: "EMA 50", value: formatNum(ema50, 4), detail: slope50 !== null ? `Inclina\xE7\xE3o: ${formatNum(slope50, 6)}` : void 0 });
  if (ema100 !== null) evidences.push({ label: "EMA 100", value: formatNum(ema100, 4), detail: slope100 !== null ? `Inclina\xE7\xE3o: ${formatNum(slope100, 6)}` : void 0 });
  if (ema200 !== null) evidences.push({ label: "EMA 200", value: formatNum(ema200, 4), detail: slope200 !== null ? `Inclina\xE7\xE3o: ${formatNum(slope200, 6)}` : void 0 });
  if (price !== null) evidences.push({ label: "Pre\xE7o (close normalizado)", value: formatNum(price, 4) });
  let macroBull = 0;
  let macroBear = 0;
  let microBull = 0;
  let microBear = 0;
  if (price !== null && ema20 !== null) {
    if (price > ema20) {
      microBull += 1;
      reasons.push("Pre\xE7o acima da EMA 20.");
    } else if (price < ema20) {
      microBear += 1;
      reasons.push("Pre\xE7o abaixo da EMA 20.");
    }
  }
  if (ema9 !== null && ema20 !== null) {
    if (ema9 > ema20) {
      microBull += 0.6;
      reasons.push("EMA 9 acima da EMA 20 (impulso comprador de curto prazo).");
    } else if (ema9 < ema20) {
      microBear += 0.6;
      reasons.push("EMA 9 abaixo da EMA 20 (impulso vendedor de curto prazo).");
    }
  }
  if (price !== null && ema9 !== null) {
    if (price > ema9) {
      microBull += 0.3;
      reasons.push("Pre\xE7o acima da EMA 9 (suporte din\xE2mico curto).");
    } else if (price < ema9) {
      microBear += 0.3;
      reasons.push("Pre\xE7o abaixo da EMA 9 (press\xE3o vendedora curta).");
    }
  }
  if (slope9 !== null) {
    if (slope9 > th.slope9Strong) {
      microBull += 0.4;
      reasons.push("Inclina\xE7\xE3o da EMA 9 positiva (acelera\xE7\xE3o curta).");
    } else if (slope9 < -th.slope9Strong) {
      microBear += 0.4;
      reasons.push("Inclina\xE7\xE3o da EMA 9 negativa (acelera\xE7\xE3o curta para baixo).");
    }
  }
  if (slope20 !== null) {
    if (slope20 > th.slope20Strong) {
      microBull += 1;
      reasons.push("Inclina\xE7\xE3o da EMA 20 positiva.");
    } else if (slope20 < -th.slope20Strong) {
      microBear += 1;
      reasons.push("Inclina\xE7\xE3o da EMA 20 negativa.");
    } else reasons.push("EMA 20 sem inclina\xE7\xE3o relevante (lateraliza\xE7\xE3o curta).");
  }
  if (linSlope !== null) {
    if (linSlope > th.linShort) {
      microBull += 0.5;
      reasons.push("Regress\xE3o linear dos fechamentos (curta) aponta para cima.");
    } else if (linSlope < -th.linShort) {
      microBear += 0.5;
      reasons.push("Regress\xE3o linear dos fechamentos (curta) aponta para baixo.");
    }
  }
  if (linSlopeMicro !== null) {
    if (linSlopeMicro > th.linShort) {
      microBull += 0.25;
      reasons.push("Micro-regress\xE3o (\xFAltimas 5-10 velas) confirma impulso de alta.");
    } else if (linSlopeMicro < -th.linShort) {
      microBear += 0.25;
      reasons.push("Micro-regress\xE3o (\xFAltimas 5-10 velas) confirma impulso de baixa.");
    }
  }
  if (price !== null && ema50 !== null) {
    if (price > ema50) {
      macroBull += 1;
      reasons.push("Pre\xE7o acima da EMA 50.");
    } else if (price < ema50) {
      macroBear += 1;
      reasons.push("Pre\xE7o abaixo da EMA 50.");
    }
  }
  if (price !== null && ema100 !== null) {
    if (price > ema100) {
      macroBull += 0.6;
      reasons.push("Pre\xE7o acima da EMA 100 (vi\xE9s de m\xE9dio prazo comprador).");
    } else if (price < ema100) {
      macroBear += 0.6;
      reasons.push("Pre\xE7o abaixo da EMA 100 (vi\xE9s de m\xE9dio prazo vendedor).");
    }
  }
  if (price !== null && ema200 !== null) {
    if (price > ema200) {
      macroBull += 0.8;
      reasons.push("Pre\xE7o acima da EMA 200 (vi\xE9s estrutural comprador).");
    } else if (price < ema200) {
      macroBear += 0.8;
      reasons.push("Pre\xE7o abaixo da EMA 200 (vi\xE9s estrutural vendedor).");
    }
  }
  if (slope50 !== null) {
    if (slope50 > th.slope50Strong) {
      macroBull += 0.5;
      reasons.push("Inclina\xE7\xE3o da EMA 50 positiva.");
    } else if (slope50 < -th.slope50Strong) {
      macroBear += 0.5;
      reasons.push("Inclina\xE7\xE3o da EMA 50 negativa.");
    }
  }
  if (slope100 !== null) {
    if (slope100 > th.slope100Strong) {
      macroBull += 0.3;
      reasons.push("Inclina\xE7\xE3o da EMA 100 positiva.");
    } else if (slope100 < -th.slope100Strong) {
      macroBear += 0.3;
      reasons.push("Inclina\xE7\xE3o da EMA 100 negativa.");
    }
  }
  if (slope200 !== null) {
    if (slope200 > th.slope200Strong) {
      macroBull += 0.25;
      reasons.push("Inclina\xE7\xE3o da EMA 200 positiva.");
    } else if (slope200 < -th.slope200Strong) {
      macroBear += 0.25;
      reasons.push("Inclina\xE7\xE3o da EMA 200 negativa.");
    }
  }
  if (linSlopeLong !== null) {
    if (linSlopeLong > th.linLong) {
      macroBull += 0.25;
      reasons.push("Regress\xE3o linear mais longa confirma vi\xE9s de alta.");
    } else if (linSlopeLong < -th.linLong) {
      macroBear += 0.25;
      reasons.push("Regress\xE3o linear mais longa confirma vi\xE9s de baixa.");
    }
  }
  let cross20_50DisplacementPct = null;
  let cross20_50Weak = false;
  let cross50_100DisplacementPct = null;
  let cross50_100Weak = false;
  let cross100_200DisplacementPct = null;
  let cross100_200Weak = false;
  if (ema20 !== null && ema50 !== null) {
    if (ema20 > ema50) {
      microBull += 0.75;
      macroBull += 0.75;
      reasons.push("EMA 20 acima da EMA 50 (estrutura de alta).");
    } else if (ema20 < ema50) {
      microBear += 0.75;
      macroBear += 0.75;
      reasons.push("EMA 20 abaixo da EMA 50 (estrutura de baixa).");
    }
    if (ema20Prev !== null && ema50Prev !== null) {
      const prevDiff = ema20Prev - ema50Prev;
      const currDiff = ema20 - ema50;
      const ref = Math.max(Math.abs((ema20 + ema50) / 2), 1e-4);
      cross20_50DisplacementPct = Math.abs(currDiff / ref) * 100;
      const crossUp = prevDiff <= 0 && currDiff > 0;
      const crossDown = prevDiff >= 0 && currDiff < 0;
      if (crossUp || crossDown) {
        const weak = cross20_50DisplacementPct < th.minCrossDisplacementPct;
        cross20_50Weak = weak;
        const bonus = weak ? 0.25 : 1;
        if (crossUp) {
          microBull += bonus;
          macroBull += bonus * 0.4;
          reasons.push(weak ? `Cruzamento de alta EMA 20/50 detectado, mas deslocamento fraco (${formatNum(cross20_50DisplacementPct, 4)}%) \u2014 risco de whipsaw.` : "Cruzamento recente de alta (EMA 20 cruzou acima da EMA 50) com deslocamento v\xE1lido.");
        }
        if (crossDown) {
          microBear += bonus;
          macroBear += bonus * 0.4;
          reasons.push(weak ? `Cruzamento de baixa EMA 20/50 detectado, mas deslocamento fraco (${formatNum(cross20_50DisplacementPct, 4)}%) \u2014 risco de whipsaw.` : "Cruzamento recente de baixa (EMA 20 cruzou abaixo da EMA 50) com deslocamento v\xE1lido.");
        }
      }
      if (Math.abs(currDiff) < Math.abs(prevDiff)) reasons.push("EMAs 20/50 se aproximando (poss\xEDvel perda de for\xE7a / transi\xE7\xE3o).");
      else if (Math.abs(currDiff) > Math.abs(prevDiff)) reasons.push("EMAs 20/50 se afastando (tend\xEAncia ganhando for\xE7a).");
    }
  }
  if (ema50 !== null && ema100 !== null) {
    if (ema50 > ema100) {
      macroBull += 0.8;
      reasons.push("EMA 50 acima da EMA 100.");
    } else if (ema50 < ema100) {
      macroBear += 0.8;
      reasons.push("EMA 50 abaixo da EMA 100.");
    }
    if (ema50Prev !== null && ema100Prev !== null) {
      const prevDiff = ema50Prev - ema100Prev;
      const currDiff = ema50 - ema100;
      const ref = Math.max(Math.abs((ema50 + ema100) / 2), 1e-4);
      cross50_100DisplacementPct = Math.abs(currDiff / ref) * 100;
      const crossUp = prevDiff <= 0 && currDiff > 0;
      const crossDown = prevDiff >= 0 && currDiff < 0;
      if (crossUp || crossDown) {
        const weak = cross50_100DisplacementPct < th.minCrossDisplacementPct;
        cross50_100Weak = weak;
        const bonus = weak ? 0.15 : 0.6;
        if (crossUp) {
          macroBull += bonus;
          reasons.push(weak ? `Cruzamento bullish EMA 50/100 com deslocamento fraco (${formatNum(cross50_100DisplacementPct, 4)}%).` : "Cruzamento bullish EMA 50 x EMA 100.");
        }
        if (crossDown) {
          macroBear += bonus;
          reasons.push(weak ? `Cruzamento bearish EMA 50/100 com deslocamento fraco (${formatNum(cross50_100DisplacementPct, 4)}%).` : "Cruzamento bearish EMA 50 x EMA 100.");
        }
      }
    }
  }
  if (ema100 !== null && ema200 !== null) {
    if (ema100 > ema200) {
      macroBull += 0.6;
      reasons.push("EMA 100 acima da EMA 200 (vi\xE9s macro comprador).");
    } else if (ema100 < ema200) {
      macroBear += 0.6;
      reasons.push("EMA 100 abaixo da EMA 200 (vi\xE9s macro vendedor).");
    }
    if (ema100Prev !== null && ema200Prev !== null) {
      const prevDiff = ema100Prev - ema200Prev;
      const currDiff = ema100 - ema200;
      const ref = Math.max(Math.abs((ema100 + ema200) / 2), 1e-4);
      cross100_200DisplacementPct = Math.abs(currDiff / ref) * 100;
      const crossUp = prevDiff <= 0 && currDiff > 0;
      const crossDown = prevDiff >= 0 && currDiff < 0;
      if (crossUp || crossDown) {
        const weak = cross100_200DisplacementPct < th.minCrossDisplacementPct;
        cross100_200Weak = weak;
        const bonus = weak ? 0.1 : 0.4;
        if (crossUp) {
          macroBull += bonus;
          reasons.push(weak ? `Cruzamento macro bullish EMA 100/200 com deslocamento fraco (${formatNum(cross100_200DisplacementPct, 4)}%).` : "Cruzamento macro bullish EMA 100 x EMA 200.");
        }
        if (crossDown) {
          macroBear += bonus;
          reasons.push(weak ? `Cruzamento macro bearish EMA 100/200 com deslocamento fraco (${formatNum(cross100_200DisplacementPct, 4)}%).` : "Cruzamento macro bearish EMA 100 x EMA 200.");
        }
      }
    }
  }
  const distEma20Pct = price !== null && ema20 !== null ? pctDistance(price, ema20) : null;
  if (distEma20Pct !== null) {
    evidences.push({ label: "Dist\xE2ncia pre\xE7o x EMA 20", value: `${formatNum(distEma20Pct, 3)}%` });
    if (distEma20Pct > th.extEma20Pct) reasons.push("Pre\xE7o esticado acima da EMA 20 (risco de corre\xE7\xE3o/pullback).");
    if (distEma20Pct < -th.extEma20Pct) reasons.push("Pre\xE7o esticado abaixo da EMA 20 (risco de corre\xE7\xE3o/pullback).");
  }
  if (price !== null && pricePrev !== null && ema20 !== null && ema50 !== null) {
    if (ema20 > ema50 && price < ema20 && price > ema50) reasons.push("Poss\xEDvel pullback de alta (pre\xE7o entre EMA 20 e EMA 50 em tend\xEAncia de alta).");
    if (ema20 < ema50 && price > ema20 && price < ema50) reasons.push("Poss\xEDvel pullback de baixa (pre\xE7o entre EMA 20 e EMA 50 em tend\xEAncia de baixa).");
  }
  const emaStackBull = ema20 !== null && ema50 !== null && ema100 !== null && ema200 !== null && ema20 > ema50 && ema50 > ema100 && ema100 > ema200;
  const emaStackBear = ema20 !== null && ema50 !== null && ema100 !== null && ema200 !== null && ema20 < ema50 && ema50 < ema100 && ema100 < ema200;
  if (emaStackBull) {
    macroBull += 0.8;
    microBull += 0.4;
    reasons.push("Alinhamento perfeito de alta (EMA20 > EMA50 > EMA100 > EMA200).");
  }
  if (emaStackBear) {
    macroBear += 0.8;
    microBear += 0.4;
    reasons.push("Alinhamento perfeito de baixa (EMA20 < EMA50 < EMA100 < EMA200).");
  }
  evidences.push({ label: "Alinhamento EMAs 20/50/100/200", value: emaStackBull ? "Alta perfeita" : emaStackBear ? "Baixa perfeita" : "Misto/parcial" });
  let acceleration = "neutral";
  if (slope20 !== null && slope9 !== null) {
    if (slope20 > 0 && slope9 > slope20) {
      acceleration = "up";
      reasons.push("Acelera\xE7\xE3o de alta (EMA 9 mais inclinada que EMA 20).");
    } else if (slope20 < 0 && slope9 < slope20) {
      acceleration = "down";
      reasons.push("Acelera\xE7\xE3o de baixa (EMA 9 mais inclinada para baixo que EMA 20).");
    }
  }
  let exhaustionRisk = false;
  if (price !== null && ema20 !== null && ema50 !== null && distEma20Pct !== null) {
    if (emaStackBull && distEma20Pct > th.extEma20Pct + 0.3 && slope20 !== null && slope20 <= 0) {
      exhaustionRisk = true;
      reasons.push("Risco de exaust\xE3o/corre\xE7\xE3o de alta: pre\xE7o esticado e EMA20 perdendo inclina\xE7\xE3o.");
    }
    if (emaStackBear && distEma20Pct < -(th.extEma20Pct + 0.3) && slope20 !== null && slope20 >= 0) {
      exhaustionRisk = true;
      reasons.push("Risco de exaust\xE3o/corre\xE7\xE3o de baixa: pre\xE7o esticado e EMA20 perdendo inclina\xE7\xE3o.");
    }
  }
  const barsSinceCross20_50 = barsSinceEmaCross(ema20Series, ema50Series);
  const alignmentBars = emaStackBull ? barsSinceAlignmentStart(ema20Series, ema50Series, ema100Series, ema200Series, "bull") : emaStackBear ? barsSinceAlignmentStart(ema20Series, ema50Series, ema100Series, ema200Series, "bear") : null;
  const trendAgeBars = barsSinceCross20_50 ?? alignmentBars ?? null;
  let trendAgeLabel = "indefinida";
  if (exhaustionRisk) {
    trendAgeLabel = "exausta";
  } else if (trendAgeBars === null) {
    trendAgeLabel = "indefinida";
  } else if (trendAgeBars <= 6) {
    trendAgeLabel = "jovem";
  } else if (trendAgeBars <= 20) {
    trendAgeLabel = "madura";
  } else {
    const decelerating = emaStackBull && slope20 !== null && slope20 < th.slope20Strong * 0.3 || emaStackBear && slope20 !== null && slope20 > -th.slope20Strong * 0.3;
    trendAgeLabel = decelerating ? "exausta" : "madura";
  }
  evidences.push({ label: "Idade da tend\xEAncia (barras desde cruzamento 20/50)", value: trendAgeBars === null ? "N/D" : `${trendAgeBars} barra(s)` });
  evidences.push({ label: "Maturidade da tend\xEAncia", value: trendAgeLabel === "jovem" ? "Jovem" : trendAgeLabel === "madura" ? "Madura" : trendAgeLabel === "exausta" ? "Exausta" : "Indefinida" });
  reasons.push(`Idade da tend\xEAncia: ${trendAgeLabel}${trendAgeBars !== null ? ` (${trendAgeBars} barras desde \xFAltimo cruzamento 20/50)` : ""}.`);
  if (visual) {
    const ema20Line = visual.indicators.find((i) => i.indicator === "EMA20");
    const ema50Line = visual.indicators.find((i) => i.indicator === "EMA50");
    const ema100Line = visual.indicators.find((i) => i.indicator === "EMA100");
    const ema200Line = visual.indicators.find((i) => i.indicator === "EMA200");
    const visualEmas = [ema20Line, ema50Line, ema100Line, ema200Line].filter((l) => l && l.status !== "NAO_IDENTIFICADO");
    if (visualEmas.length > 0) {
      evidences.push({ label: "EMAs reconhecidas visualmente", value: visualEmas.map((l) => `${l.name} (${l.status})`).join(", ") });
      reasons.push(`Reconhecimento visual de EMAs: ${visualEmas.map((l) => l.name).join(", ")}.`);
    } else {
      missing.push("Nenhuma EMA identificada visualmente por cor/posi\xE7\xE3o (an\xE1lise usa EMAs calculadas pelos candles extra\xEDdos).");
    }
    const va = visual.emaAlignment;
    if (va.ema20AboveEma50 !== null) {
      if (va.ema20AboveEma50) {
        microBull += 0.3;
        macroBull += 0.3;
        reasons.push("Visual: EMA 20 acima da EMA 50.");
      } else {
        microBear += 0.3;
        macroBear += 0.3;
        reasons.push("Visual: EMA 20 abaixo da EMA 50.");
      }
      evidences.push({ label: "Visual EMA20 vs EMA50", value: va.ema20AboveEma50 ? "EMA 20 acima" : "EMA 20 abaixo" });
    }
    if (va.ema50AboveEma100 !== null) {
      if (va.ema50AboveEma100) {
        macroBull += 0.3;
        reasons.push("Visual: EMA 50 acima da EMA 100.");
      } else {
        macroBear += 0.3;
        reasons.push("Visual: EMA 50 abaixo da EMA 100.");
      }
      evidences.push({ label: "Visual EMA50 vs EMA100", value: va.ema50AboveEma100 ? "EMA 50 acima" : "EMA 50 abaixo" });
    }
    if (va.priceAboveEma20 !== null) {
      if (va.priceAboveEma20) {
        microBull += 0.4;
        reasons.push("Visual: pre\xE7o acima da EMA 20.");
      } else {
        microBear += 0.4;
        reasons.push("Visual: pre\xE7o abaixo da EMA 20.");
      }
    }
    if (va.priceAboveEma50 !== null) {
      if (va.priceAboveEma50) {
        macroBull += 0.3;
        reasons.push("Visual: pre\xE7o acima da EMA 50.");
      } else {
        macroBear += 0.3;
        reasons.push("Visual: pre\xE7o abaixo da EMA 50.");
      }
    }
    if (va.ema20Slope === "up") {
      microBull += 0.3;
      reasons.push("Visual: inclina\xE7\xE3o da EMA 20 para cima.");
    }
    if (va.ema20Slope === "down") {
      microBear += 0.3;
      reasons.push("Visual: inclina\xE7\xE3o da EMA 20 para baixo.");
    }
    if (va.ema50Slope === "up") {
      macroBull += 0.2;
      reasons.push("Visual: inclina\xE7\xE3o da EMA 50 para cima.");
    }
    if (va.ema50Slope === "down") {
      macroBear += 0.2;
      reasons.push("Visual: inclina\xE7\xE3o da EMA 50 para baixo.");
    }
    if (va.cross20_50 === "bullish") {
      microBull += 0.4;
      macroBull += 0.2;
      reasons.push("Visual: cruzamento bullish EMA 20 x EMA 50.");
    }
    if (va.cross20_50 === "bearish") {
      microBear += 0.4;
      macroBear += 0.2;
      reasons.push("Visual: cruzamento bearish EMA 20 x EMA 50.");
    }
    if (va.cross50_100 === "bullish") {
      macroBull += 0.5;
      reasons.push("Visual: cruzamento bullish EMA 50 x EMA 100.");
    }
    if (va.cross50_100 === "bearish") {
      macroBear += 0.5;
      reasons.push("Visual: cruzamento bearish EMA 50 x EMA 100.");
    }
    if (va.separation) evidences.push({ label: "Separa\xE7\xE3o visual das EMAs", value: va.separation === "wide" ? "Ampla" : va.separation === "moderate" ? "Moderada" : "Apertada" });
    if (va.cross20_50 && va.cross20_50 !== "none") evidences.push({ label: "Cruzamento EMA20/50 (visual)", value: va.cross20_50 === "bullish" ? "Bullish" : "Bearish" });
    if (va.cross50_100 && va.cross50_100 !== "none") evidences.push({ label: "Cruzamento EMA50/100 (visual)", value: va.cross50_100 === "bullish" ? "Bullish" : "Bearish" });
  }
  let regimePenaltyFactor = 1;
  if (isChoppyRegime) {
    regimePenaltyFactor = regimeChopStrong ? 0.45 : 0.65;
    microBull *= regimePenaltyFactor;
    microBear *= regimePenaltyFactor;
    macroBull *= regimePenaltyFactor;
    macroBear *= regimePenaltyFactor;
    reasons.push(`Regime ${regimeLabel || "lateral/choppy"} detectado: confian\xE7a de tend\xEAncia reduzida (fator ${formatNum(regimePenaltyFactor, 2)}) para evitar dom\xEDnio indevido em range.`);
    evidences.push({ label: "Penalidade por regime (5.1)", value: `Ativa x${formatNum(regimePenaltyFactor, 2)}` });
  } else {
    evidences.push({ label: "Penalidade por regime (5.1)", value: "N\xE3o aplicada" });
  }
  const bullPoints = microBull + macroBull;
  const bearPoints = microBear + macroBear;
  const macroDiff = Math.abs(macroBull - macroBear);
  const microDiff = Math.abs(microBull - microBear);
  const macroDirection = macroDiff < 0.6 ? "WAIT" : macroBull > macroBear ? "CALL" : "PUT";
  const microDirection = microDiff < 0.5 ? "WAIT" : microBull > microBear ? "CALL" : "PUT";
  const macroTrendLabel = macroDirection === "CALL" ? macroDiff >= 2.2 ? "Macro alta forte" : macroDiff >= 1.1 ? "Macro alta moderada" : "Macro alta fraca" : macroDirection === "PUT" ? macroDiff >= 2.2 ? "Macro baixa forte" : macroDiff >= 1.1 ? "Macro baixa moderada" : "Macro baixa fraca" : "Macro lateral/indefinido";
  const microTrendLabel = microDirection === "CALL" ? microDiff >= 1.6 ? "Micro alta forte" : microDiff >= 0.9 ? "Micro alta moderada" : "Micro alta fraca" : microDirection === "PUT" ? microDiff >= 1.6 ? "Micro baixa forte" : microDiff >= 0.9 ? "Micro baixa moderada" : "Micro baixa fraca" : "Micro lateral/indefinido";
  evidences.push({ label: "Tend\xEAncia MACRO (5.2)", value: macroTrendLabel, detail: `CALL ${formatNum(macroBull, 2)} / PUT ${formatNum(macroBear, 2)}` });
  evidences.push({ label: "Tend\xEAncia MICRO (5.2)", value: microTrendLabel, detail: `CALL ${formatNum(microBull, 2)} / PUT ${formatNum(microBear, 2)}` });
  reasons.push(`Macro: ${macroTrendLabel}. Micro: ${microTrendLabel}.`);
  const dataQuality = clamp(Math.round((candles.length >= 60 ? 100 : candles.length >= 50 ? 85 : candles.length >= 20 ? 60 : 30) - missing.length * 8), 0, 100);
  const diff = Math.abs(bullPoints - bearPoints);
  let direction = "WAIT";
  let trendLabel = "Lateral / sem dire\xE7\xE3o definida";
  let marketCondition = "RANGE";
  if (bullPoints + bearPoints === 0 || diff < 0.8) {
    direction = "WAIT";
    trendLabel = "Lateral / sem dire\xE7\xE3o definida";
    marketCondition = "RANGE";
  } else if (bullPoints > bearPoints) {
    direction = "CALL";
    const strong = diff >= 3 || emaStackBull;
    trendLabel = strong ? "Tend\xEAncia de alta forte" : diff >= 1.6 ? "Tend\xEAncia de alta moderada" : "Tend\xEAncia de alta fraca / transi\xE7\xE3o";
    marketCondition = strong ? "TREND_UP" : "TRANSITION";
  } else {
    direction = "PUT";
    const strong = diff >= 3 || emaStackBear;
    trendLabel = strong ? "Tend\xEAncia de baixa forte" : diff >= 1.6 ? "Tend\xEAncia de baixa moderada" : "Tend\xEAncia de baixa fraca / transi\xE7\xE3o";
    marketCondition = strong ? "TREND_DOWN" : "TRANSITION";
  }
  if (isChoppyRegime && direction !== "WAIT") {
    if (marketCondition === "TREND_UP" || marketCondition === "TREND_DOWN") {
      marketCondition = "TRANSITION";
      trendLabel = direction === "CALL" ? "Vi\xE9s de alta fraco (regime lateral/choppy)" : "Vi\xE9s de baixa fraco (regime lateral/choppy)";
    }
    if (macroDirection === "WAIT" || microDirection === "WAIT" || macroDirection !== microDirection) {
      direction = "WAIT";
      trendLabel = "Lateral / regime choppy (tend\xEAncia n\xE3o confi\xE1vel)";
      marketCondition = "RANGE";
      reasons.push("Regime lateral/choppy: tend\xEAncia rebaixada para WAIT por falta de alinhamento macro/micro confi\xE1vel.");
    }
  }
  let movementPhase = "LATERAL";
  if (marketCondition === "TREND_UP") {
    if (price !== null && ema20 !== null && price < ema20 && price > (ema50 ?? -Infinity)) movementPhase = "CORRECAO";
    else if (acceleration === "up") movementPhase = "IMPULSO";
    else movementPhase = "CONTINUACAO";
  } else if (marketCondition === "TREND_DOWN") {
    if (price !== null && ema20 !== null && price > ema20 && price < (ema50 ?? Infinity)) movementPhase = "CORRECAO";
    else if (acceleration === "down") movementPhase = "IMPULSO";
    else movementPhase = "CONTINUACAO";
  } else if (marketCondition === "TRANSITION") {
    movementPhase = exhaustionRisk ? "REVERSAO_POSSIVEL" : "CORRECAO";
  }
  if (movementPhase === "CORRECAO") reasons.push(`Fase do movimento: corre\xE7\xE3o dentro de contexto ${direction === "CALL" ? "altista" : direction === "PUT" ? "baixista" : "neutro"}.`);
  if (movementPhase === "REVERSAO_POSSIVEL") reasons.push("Fase de movimento: poss\xEDvel revers\xE3o (n\xE3o confirmada).");
  if (movementPhase === "IMPULSO") reasons.push("Fase do movimento: impulso direcional.");
  evidences.push({ label: "Leitura de tend\xEAncia", value: trendLabel });
  evidences.push({ label: "Condi\xE7\xE3o de mercado", value: marketCondition });
  evidences.push({ label: "Fase do movimento", value: movementPhase });
  evidences.push({ label: "Acelera\xE7\xE3o", value: acceleration === "up" ? "Alta" : acceleration === "down" ? "Baixa" : "Neutra" });
  evidences.push({ label: "Risco de exaust\xE3o", value: exhaustionRisk ? "Sim" : "N\xE3o" });
  evidences.push({ label: "Pontos alta/baixa", value: `${bullPoints.toFixed(1)} / ${bearPoints.toFixed(1)}` });
  let technicalConfidence = clamp(Math.round(45 + diff * 11 + (dataQuality - 50) * 0.2 + (emaStackBull || emaStackBear ? 6 : 0) - (exhaustionRisk ? 4 : 0)), 0, 96);
  if (isChoppyRegime) technicalConfidence = clamp(Math.round(technicalConfidence * (regimeChopStrong ? 0.6 : 0.75)), 0, 72);
  if (cross20_50Weak || cross50_100Weak || cross100_200Weak) technicalConfidence = clamp(technicalConfidence - 4, 0, 96);
  if (macroDirection !== "WAIT" && microDirection !== "WAIT" && macroDirection !== microDirection) {
    technicalConfidence = clamp(technicalConfidence - 8, 0, 96);
    reasons.push("Conflito macro x micro: confian\xE7a reduzida.");
  }
  return {
    closes,
    ema9Series,
    ema20Series,
    ema50Series,
    ema100Series,
    ema200Series,
    result: {
      id: "trend",
      name: "IA 02 \u2014 Tend\xEAncia",
      role: "EMAs (9/20/50/100/200), inclina\xE7\xE3o, cruzamentos, alinhamento e contexto direcional (macro/micro)",
      status: ema20 === null || ema50 === null ? "blocked" : "ok",
      direction,
      technicalConfidence,
      dataQuality,
      evidences,
      missing,
      justification: reasons.join(" "),
      meta: {
        trendLabel,
        marketCondition,
        movementPhase,
        acceleration,
        exhaustionRisk,
        bullPoints,
        bearPoints,
        ema9,
        ema20,
        ema50,
        ema100,
        ema200,
        ema20Prev,
        ema50Prev,
        ema100Prev,
        ema200Prev,
        slope9,
        slope20,
        slope50,
        slope100,
        slope200,
        linSlope,
        linSlopeLong,
        linSlopeMicro,
        distEma20Pct,
        emaStackBull,
        emaStackBear,
        visualEmas: visual?.emaAlignment ?? null,
        // 5.1
        regimePenaltyFactor,
        regimeLabel: regimeLabel || null,
        regimeChopStrong,
        isChoppyRegime,
        // 5.2
        macroTrend: { direction: macroDirection, label: macroTrendLabel, bullPoints: macroBull, bearPoints: macroBear, diff: macroDiff },
        microTrend: { direction: microDirection, label: microTrendLabel, bullPoints: microBull, bearPoints: microBear, diff: microDiff },
        // 5.3
        cross20_50DisplacementPct,
        cross20_50Weak,
        cross50_100DisplacementPct,
        cross50_100Weak,
        cross100_200DisplacementPct,
        cross100_200Weak,
        minCrossDisplacementPct: th.minCrossDisplacementPct,
        // 5.4
        timeframe: tf ?? "UNKNOWN",
        timeframeThresholds: th,
        // 5.5
        trendAgeBars,
        trendAgeLabel,
        barsSinceCross20_50,
        alignmentBars
      }
    }
  };
}

// src/lib/engine/momentum.ts
function findSwingLows(values, lookback = 40) {
  const start = Math.max(2, values.length - lookback);
  const idx = [];
  for (let i = start; i < values.length - 2; i++) {
    const left1 = values[i - 1];
    const left2 = values[i - 2] ?? left1;
    const right1 = values[i + 1];
    const right2 = values[i + 2] ?? right1;
    const isPivot = values[i] < left1 && values[i] < right1 && values[i] <= left2 && values[i] <= right2;
    if (isPivot) idx.push(i);
  }
  if (idx.length < 2) {
    const idx1 = [];
    for (let i = Math.max(1, values.length - lookback); i < values.length - 1; i++) {
      if (values[i] < values[i - 1] && values[i] < values[i + 1]) idx1.push(i);
    }
    return idx1;
  }
  return idx;
}
function findSwingHighs(values, lookback = 40) {
  const start = Math.max(2, values.length - lookback);
  const idx = [];
  for (let i = start; i < values.length - 2; i++) {
    const left1 = values[i - 1];
    const left2 = values[i - 2] ?? left1;
    const right1 = values[i + 1];
    const right2 = values[i + 2] ?? right1;
    const isPivot = values[i] > left1 && values[i] > right1 && values[i] >= left2 && values[i] >= right2;
    if (isPivot) idx.push(i);
  }
  if (idx.length < 2) {
    const idx1 = [];
    for (let i = Math.max(1, values.length - lookback); i < values.length - 1; i++) {
      if (values[i] > values[i - 1] && values[i] > values[i + 1]) idx1.push(i);
    }
    return idx1;
  }
  return idx;
}
function classifyDivergenceStrength(priceDeltaAbs, rsiDeltaAbs, barsApart, localRange) {
  const priceDeltaPct = localRange > 0 ? priceDeltaAbs / localRange * 100 : 0;
  const strong = barsApart >= 8 && rsiDeltaAbs >= 6 && priceDeltaPct >= 8;
  const medium = barsApart >= 5 && rsiDeltaAbs >= 3 && priceDeltaPct >= 3;
  return strong || medium && rsiDeltaAbs >= 8 ? "forte" : "fraca";
}
function analyzeMomentum(candles, visual, options) {
  const closes = candles.map((c) => c.close);
  const rsi14Series = rsi(closes, 14);
  const rsi7Series = rsi(closes, 7);
  const rsi14 = lastValue(rsi14Series);
  const rsi7 = lastValue(rsi7Series);
  const rsi14Prev = prevValue(rsi14Series, 1);
  const rsi7Prev = prevValue(rsi7Series, 1);
  const regimeLabel = String(options?.regimeLabel ?? "");
  const regimeChopStrong = !!options?.regimeChopStrong;
  const regimeAvoid = !!options?.regimeAvoid;
  const isChoppyRegime = regimeChopStrong || regimeAvoid || /lateral|chop|consolida|range/i.test(regimeLabel);
  const evidences = [];
  const missing = [];
  const reasons = [];
  const hasCalculatedRsi = rsi14 !== null;
  const hasVisualRsi = !!visual?.rsiVisual?.rsiLineDetected;
  const rsiSource = hasCalculatedRsi && hasVisualRsi ? "both" : hasCalculatedRsi ? "calculated" : hasVisualRsi ? "visual" : "none";
  if (rsi14 === null) missing.push("RSI 14 indispon\xEDvel (poucos candles).");
  if (rsi7 === null) missing.push("RSI 7 indispon\xEDvel (poucos candles).");
  if (rsi14 !== null) evidences.push({ label: "RSI 14 (calculado)", value: formatNum(rsi14, 2) });
  if (rsi7 !== null) evidences.push({ label: "RSI 7 (r\xE1pido, calculado)", value: formatNum(rsi7, 2) });
  evidences.push({ label: "Fonte RSI (6.3)", value: rsiSource === "both" ? "Calculado + Visual confirmado" : rsiSource === "calculated" ? "Calculado (local)" : rsiSource === "visual" ? "Visual (sem num\xE9rico confi\xE1vel)" : "Indispon\xEDvel" });
  let bullPoints = 0;
  let bearPoints = 0;
  reasons.push("Regra (6.2): RSI em sobrecompra/sobrevenda N\xC3O \xE9 gatilho isolado; s\xF3 contexto + confirma\xE7\xE3o.");
  if (rsi14 !== null) {
    if (rsi14 < 30) {
      reasons.push("RSI 14 em sobrevenda (< 30) \u2014 contexto, n\xE3o gatilho de compra.");
      evidences.push({ label: "Zona RSI 14", value: "Sobrevenda (contexto, sem gatilho)" });
    } else if (rsi14 > 70) {
      reasons.push("RSI 14 em sobrecompra (> 70) \u2014 contexto, n\xE3o gatilho de venda.");
      evidences.push({ label: "Zona RSI 14", value: "Sobrecompra (contexto, sem gatilho)" });
    } else {
      evidences.push({ label: "Zona RSI 14", value: "Neutra" });
    }
    if (rsi14Prev !== null) {
      const delta = rsi14 - rsi14Prev;
      if (delta > 0.5) {
        bullPoints += 1;
        reasons.push("RSI 14 subindo (momentum comprador aumentando).");
      } else if (delta < -0.5) {
        bearPoints += 1;
        reasons.push("RSI 14 caindo (momentum vendedor aumentando).");
      } else reasons.push("RSI 14 praticamente est\xE1vel.");
      if (rsi14Prev < 30 && rsi14 >= 30) {
        bullPoints += 1.5;
        reasons.push("RSI 14 saindo da sobrevenda (gatilho de recupera\xE7\xE3o confirmado por movimento).");
      }
      if (rsi14Prev > 70 && rsi14 <= 70) {
        bearPoints += 1.5;
        reasons.push("RSI 14 saindo da sobrecompra (gatilho de perda de for\xE7a confirmado por movimento).");
      }
      if (rsi14Prev <= 35 && rsi14 > rsi14Prev && rsi14 < 50) {
        bullPoints += 0.5;
        reasons.push("RSI 14 recuperando a partir de zona baixa.");
      }
      if (rsi14Prev >= 65 && rsi14 < rsi14Prev && rsi14 > 50) {
        bearPoints += 0.5;
        reasons.push("RSI 14 recuando a partir de zona alta.");
      }
    }
    if (rsi14 > 50 && rsi14 <= 70) {
      bullPoints += 0.2;
      reasons.push("RSI 14 acima de 50 (vi\xE9s comprador).");
    }
    if (rsi14 < 50 && rsi14 >= 30) {
      bearPoints += 0.2;
      reasons.push("RSI 14 abaixo de 50 (vi\xE9s vendedor).");
    }
  }
  if (rsi7 !== null && rsi7Prev !== null) {
    const delta7 = rsi7 - rsi7Prev;
    if (delta7 > 0.5) {
      bullPoints += 0.5;
      reasons.push("RSI 7 (r\xE1pido) confirma acelera\xE7\xE3o para cima.");
    } else if (delta7 < -0.5) {
      bearPoints += 0.5;
      reasons.push("RSI 7 (r\xE1pido) confirma acelera\xE7\xE3o para baixo.");
    }
  }
  let bullishDivergence = false;
  let bearishDivergence = false;
  let hiddenBullishDivergence = false;
  let hiddenBearishDivergence = false;
  let bullishDivergenceStrength = null;
  let bearishDivergenceStrength = null;
  let hiddenBullishDivergenceStrength = null;
  let hiddenBearishDivergenceStrength = null;
  const divergenceNotes = [];
  const lookback = 40;
  const closesSliceStart = Math.max(0, closes.length - lookback);
  const closesSlice = closes.slice(closesSliceStart);
  const rsiSlice = rsi14Series.slice(closesSliceStart).map((v) => v ?? 50);
  const localRange = closesSlice.length > 0 ? Math.max(...closesSlice) - Math.min(...closesSlice) : 0;
  const minBarsApart = 5;
  const minRsiDelta = 3;
  if (isChoppyRegime) {
    reasons.push(`Regime ${regimeLabel || "lateral/choppy"}: diverg\xEAncias RSI ser\xE3o ignoradas/reduzidas por alto risco de falso positivo.`);
  }
  if (closesSlice.length >= 12 && !isChoppyRegime) {
    const lows = findSwingLows(closesSlice, lookback);
    const highs = findSwingHighs(closesSlice, lookback);
    if (lows.length >= 2) {
      const a = lows[lows.length - 2];
      const b = lows[lows.length - 1];
      const barsApart = Math.abs(b - a);
      const priceDelta = closesSlice[b] - closesSlice[a];
      const rsiDelta = rsiSlice[b] - rsiSlice[a];
      const priceDeltaAbs = Math.abs(priceDelta);
      const rsiDeltaAbs = Math.abs(rsiDelta);
      const clearEnough = barsApart >= minBarsApart && rsiDeltaAbs >= minRsiDelta && (localRange <= 0 || priceDeltaAbs / localRange * 100 >= 2);
      if (clearEnough && priceDelta < 0 && rsiDelta > 0) {
        const strength = classifyDivergenceStrength(priceDeltaAbs, rsiDeltaAbs, barsApart, localRange);
        bullishDivergence = true;
        bullishDivergenceStrength = strength;
        bullPoints += strength === "forte" ? 2 : 0.8;
        divergenceNotes.push(`Bullish regular (${strength}) barras=${barsApart}, \u0394RSI=${formatNum(rsiDelta, 2)}, \u0394Pre\xE7o=${formatNum(priceDelta, 5)}`);
        reasons.push(`Diverg\xEAncia de alta REGULAR (${strength}): pre\xE7o fez fundo mais baixo enquanto RSI fez fundo mais alto (piv\xF4s claros, dist\xE2ncia ${barsApart} barras).`);
      }
      if (clearEnough && priceDelta > 0 && rsiDelta < 0) {
        const strength = classifyDivergenceStrength(priceDeltaAbs, rsiDeltaAbs, barsApart, localRange);
        hiddenBullishDivergence = true;
        hiddenBullishDivergenceStrength = strength;
        bullPoints += strength === "forte" ? 1.2 : 0.5;
        divergenceNotes.push(`Bullish oculta (${strength}) barras=${barsApart}, \u0394RSI=${formatNum(rsiDelta, 2)}, \u0394Pre\xE7o=${formatNum(priceDelta, 5)}`);
        reasons.push(`Diverg\xEAncia de alta OCULTA (${strength}): pre\xE7o fez fundo mais alto enquanto RSI fez fundo mais baixo (continua\xE7\xE3o poss\xEDvel).`);
      }
    }
    if (highs.length >= 2) {
      const a = highs[highs.length - 2];
      const b = highs[highs.length - 1];
      const barsApart = Math.abs(b - a);
      const priceDelta = closesSlice[b] - closesSlice[a];
      const rsiDelta = rsiSlice[b] - rsiSlice[a];
      const priceDeltaAbs = Math.abs(priceDelta);
      const rsiDeltaAbs = Math.abs(rsiDelta);
      const clearEnough = barsApart >= minBarsApart && rsiDeltaAbs >= minRsiDelta && (localRange <= 0 || priceDeltaAbs / localRange * 100 >= 2);
      if (clearEnough && priceDelta > 0 && rsiDelta < 0) {
        const strength = classifyDivergenceStrength(priceDeltaAbs, rsiDeltaAbs, barsApart, localRange);
        bearishDivergence = true;
        bearishDivergenceStrength = strength;
        bearPoints += strength === "forte" ? 2 : 0.8;
        divergenceNotes.push(`Bearish regular (${strength}) barras=${barsApart}, \u0394RSI=${formatNum(rsiDelta, 2)}, \u0394Pre\xE7o=${formatNum(priceDelta, 5)}`);
        reasons.push(`Diverg\xEAncia de baixa REGULAR (${strength}): pre\xE7o fez topo mais alto enquanto RSI fez topo mais baixo (piv\xF4s claros, dist\xE2ncia ${barsApart} barras).`);
      }
      if (clearEnough && priceDelta < 0 && rsiDelta > 0) {
        const strength = classifyDivergenceStrength(priceDeltaAbs, rsiDeltaAbs, barsApart, localRange);
        hiddenBearishDivergence = true;
        hiddenBearishDivergenceStrength = strength;
        bearPoints += strength === "forte" ? 1.2 : 0.5;
        divergenceNotes.push(`Bearish oculta (${strength}) barras=${barsApart}, \u0394RSI=${formatNum(rsiDelta, 2)}, \u0394Pre\xE7o=${formatNum(priceDelta, 5)}`);
        reasons.push(`Diverg\xEAncia de baixa OCULTA (${strength}): pre\xE7o fez topo mais baixo enquanto RSI fez topo mais alto (continua\xE7\xE3o poss\xEDvel).`);
      }
    }
  } else if (closesSlice.length >= 12 && isChoppyRegime) {
    divergenceNotes.push("Diverg\xEAncias suprimidas por regime lateral/choppy (6.1).");
  }
  evidences.push({ label: "Diverg\xEAncia de alta (regular)", value: bullishDivergence ? `Detectada (${bullishDivergenceStrength})` : "N\xE3o detectada" });
  evidences.push({ label: "Diverg\xEAncia de baixa (regular)", value: bearishDivergence ? `Detectada (${bearishDivergenceStrength})` : "N\xE3o detectada" });
  evidences.push({ label: "Diverg\xEAncia alta oculta", value: hiddenBullishDivergence ? `Detectada (${hiddenBullishDivergenceStrength})` : "N\xE3o detectada" });
  evidences.push({ label: "Diverg\xEAncia baixa oculta", value: hiddenBearishDivergence ? `Detectada (${hiddenBearishDivergenceStrength})` : "N\xE3o detectada" });
  if (divergenceNotes.length > 0) evidences.push({ label: "Detalhe diverg\xEAncias (6.1)", value: divergenceNotes.slice(0, 2).join(" | ") });
  if (visual) {
    const rv = visual.rsiVisual;
    const rsiLine = visual.indicators.find((i) => i.indicator === "RSI");
    const obLine = visual.indicators.find((i) => i.indicator === "RSI_OB");
    const osLine = visual.indicators.find((i) => i.indicator === "RSI_OS");
    if (rsiLine?.status !== "NAO_IDENTIFICADO") {
      evidences.push({ label: "RSI visual (linha)", value: `${rsiLine?.status ?? "N/D"}${rsiLine?.detectedColor ? ` (${rsiLine.detectedColor})` : ""}` });
    } else {
      missing.push("Linha RSI n\xE3o identificada visualmente no painel (usando RSI calculado pelos candles extra\xEDdos quando dispon\xEDvel).");
    }
    if (obLine && obLine.status !== "NAO_IDENTIFICADO") evidences.push({ label: "Linha sobrecompra (70) visual", value: obLine.status });
    if (osLine && osLine.status !== "NAO_IDENTIFICADO") evidences.push({ label: "Linha sobrevenda (30) visual", value: osLine.status });
    if (rv.rsiLineDetected) {
      const posMap = { above_70: "Acima de 70 (sobrecompra)", near_70: "Pr\xF3ximo de 70", between: "Entre 30 e 70", near_30: "Pr\xF3ximo de 30", below_30: "Abaixo de 30 (sobrevenda)", unknown: "Indeterminada" };
      evidences.push({ label: "Posi\xE7\xE3o visual do RSI", value: posMap[rv.position] ?? rv.position });
      evidences.push({ label: "Dire\xE7\xE3o visual do RSI", value: rv.direction === "up" ? "Subindo" : rv.direction === "down" ? "Caindo" : rv.direction === "flat" ? "Est\xE1vel" : "Indeterminada" });
      reasons.push(`RSI visual: posi\xE7\xE3o ${posMap[rv.position] ?? rv.position}, dire\xE7\xE3o ${rv.direction} (confirma\xE7\xE3o visual).`);
      if (rv.direction === "up") {
        bullPoints += 0.4;
        reasons.push("RSI visual subindo (confirma\xE7\xE3o visual de momentum).");
      }
      if (rv.direction === "down") {
        bearPoints += 0.4;
        reasons.push("RSI visual caindo (confirma\xE7\xE3o visual de momentum).");
      }
      if (rv.leavingOversold) {
        bullPoints += 0.8;
        reasons.push("RSI visual saindo de regi\xE3o de sobrevenda/30.");
      }
      if (rv.leavingOverbought) {
        bearPoints += 0.8;
        reasons.push("RSI visual saindo de regi\xE3o de sobrecompra/70.");
      }
      if (rv.position === "below_30" && !rv.leavingOversold && rv.direction !== "up") reasons.push("RSI visual em sobrevenda, mas sem gatilho de recupera\xE7\xE3o (n\xE3o antecipar CALL).");
      if (rv.position === "above_70" && !rv.leavingOverbought && rv.direction !== "down") reasons.push("RSI visual em sobrecompra, mas sem gatilho de perda de for\xE7a (n\xE3o antecipar PUT).");
    }
  }
  const diff = Math.abs(bullPoints - bearPoints);
  let direction = "WAIT";
  if (rsi14 === null && !visual?.rsiVisual.rsiLineDetected) {
    direction = "WAIT";
  } else if (diff < 0.8) {
    direction = "WAIT";
    reasons.push("Momentum sem confirma\xE7\xE3o direcional suficiente.");
  } else if (bullPoints > bearPoints) {
    direction = "CALL";
  } else {
    direction = "PUT";
  }
  if (rsi14 !== null && rsi14 < 30 && direction === "PUT") {
    reasons.push("RSI est\xE1 em sobrevenda, mas a dire\xE7\xE3o do momentum ainda n\xE3o confirmou revers\xE3o para CALL; sinal n\xE3o deve ser antecipado.");
  }
  if (rsi14 !== null && rsi14 > 70 && direction === "CALL") {
    reasons.push("RSI est\xE1 em sobrecompra, mas a dire\xE7\xE3o do momentum ainda n\xE3o confirmou revers\xE3o para PUT; sinal n\xE3o deve ser antecipado.");
  }
  if (rsi14 !== null && rsi14 < 30 && direction === "CALL" && !(rsi14Prev !== null && rsi14Prev < 30 && rsi14 >= 30)) {
    reasons.push("CALL em contexto de sobrevenda: s\xF3 \xE9 v\xE1lido por confirma\xE7\xE3o de recupera\xE7\xE3o/outros gatilhos, nunca por sobrevenda isolada.");
  }
  if (rsi14 !== null && rsi14 > 70 && direction === "PUT" && !(rsi14Prev !== null && rsi14Prev > 70 && rsi14 <= 70)) {
    reasons.push("PUT em contexto de sobrecompra: s\xF3 \xE9 v\xE1lido por confirma\xE7\xE3o de perda de for\xE7a/outros gatilhos, nunca por sobrecompra isolada.");
  }
  const dataQuality = clamp(Math.round((candles.length >= 30 ? 95 : candles.length >= 20 ? 70 : 35) - missing.length * 15), 0, 100);
  const technicalConfidence = clamp(Math.round(45 + diff * 11 + (dataQuality - 50) * 0.15), 0, 94);
  return {
    rsi14Series,
    rsi7Series,
    result: {
      id: "momentum",
      name: "IA 03 \u2014 Momentum (RSI)",
      role: "RSI 14/7, sobrecompra/sobrevenda, diverg\xEAncias regulares/ocultas e dire\xE7\xE3o do momentum",
      status: rsi14 === null && !visual?.rsiVisual.rsiLineDetected ? "blocked" : "ok",
      direction,
      technicalConfidence,
      dataQuality,
      evidences,
      missing,
      justification: reasons.join(" "),
      meta: {
        rsi14,
        rsi7,
        rsi14Prev,
        rsi7Prev,
        bullishDivergence,
        bearishDivergence,
        hiddenBullishDivergence,
        hiddenBearishDivergence,
        bullishDivergenceStrength,
        bearishDivergenceStrength,
        hiddenBullishDivergenceStrength,
        hiddenBearishDivergenceStrength,
        divergenceNotes,
        bullPoints,
        bearPoints,
        rsiVisual: visual?.rsiVisual ?? null,
        // 6.2
        overboughtOversoldIsTrigger: false,
        // 6.3
        rsiSource,
        rsiCalculatedAvailable: hasCalculatedRsi,
        rsiVisualAvailable: hasVisualRsi,
        // 6.4
        stochRsiUsed: false,
        stochRsiNote: "StochRSI n\xE3o aplicado ao consenso (aguarda calibra\xE7\xE3o A/B).",
        regimeLabel: regimeLabel || null,
        isChoppyRegime
      }
    }
  };
}

// src/lib/engine/bollinger.ts
function percentileRank(values, value) {
  if (values.length === 0) return 50;
  const sorted = [...values].sort((a, b) => a - b);
  let count = 0;
  for (const v of sorted) {
    if (v <= value) count++;
  }
  return count / sorted.length * 100;
}
function analyzeBollinger(candles, visual, options) {
  const closes = candles.map((c) => c.close);
  const series = bollingerBands(closes, 20, 2);
  const altSeries = bollingerBands(closes, 20, 2.5);
  const narrowSeries = bollingerBands(closes, 20, 1.5);
  const last = series[series.length - 1] ?? null;
  const prev = series[series.length - 2] ?? null;
  const lastAlt = altSeries[altSeries.length - 1] ?? null;
  const lastNarrow = narrowSeries[narrowSeries.length - 1] ?? null;
  const candle = candles[candles.length - 1];
  const prevCandle = candles[candles.length - 2];
  const regimeLabel = String(options?.regimeLabel ?? "");
  const regimeAvoid = !!options?.regimeAvoid;
  const regimeChopStrong = !!options?.regimeChopStrong;
  const marketCondition = String(options?.marketCondition ?? "");
  const isRangeRegime = regimeChopStrong || regimeAvoid || /lateral|range|consolida|chop/i.test(regimeLabel);
  const isStrongTrendUp = /tend[eê]ncia forte de alta/i.test(regimeLabel) || marketCondition === "TREND_UP";
  const isStrongTrendDown = /tend[eê]ncia forte de baixa/i.test(regimeLabel) || marketCondition === "TREND_DOWN";
  const isStrongTrend = isStrongTrendUp || isStrongTrendDown;
  const evidences = [];
  const missing = [];
  const reasons = [];
  if (!last || !candle) {
    missing.push("Bandas de Bollinger indispon\xEDveis (poucos candles).");
    return {
      series,
      result: {
        id: "bollinger",
        name: "IA 04 \u2014 Bollinger Bands",
        role: "Volatilidade, toque/rejei\xE7\xE3o nas bandas, squeeze e expans\xE3o",
        status: "blocked",
        direction: "WAIT",
        technicalConfidence: 0,
        dataQuality: 20,
        evidences,
        missing,
        justification: "Bandas de Bollinger n\xE3o puderam ser calculadas com seguran\xE7a."
      }
    };
  }
  evidences.push({ label: "Banda superior (20,2)", value: formatNum(last.upper, 4) });
  evidences.push({ label: "Banda m\xE9dia (20)", value: formatNum(last.middle, 4) });
  evidences.push({ label: "Banda inferior (20,2)", value: formatNum(last.lower, 4) });
  evidences.push({ label: "%B", value: formatNum(last.percentB, 3) });
  evidences.push({ label: "Bandwidth", value: formatNum(last.bandwidth, 4) });
  if (lastNarrow) {
    evidences.push({ label: "Bandas (20,1.5) contexto", value: `${formatNum(lastNarrow.lower, 4)} / ${formatNum(lastNarrow.upper, 4)}` });
  }
  if (lastAlt) {
    evidences.push({ label: "Bandas (20,2.5) contexto", value: `${formatNum(lastAlt.lower, 4)} / ${formatNum(lastAlt.upper, 4)}` });
  }
  const close = candle.close;
  const high = candle.high;
  const low = candle.low;
  const range = Math.max(candle.range, 1e-4);
  const touchedUpper = high >= last.upper;
  const touchedLower = low <= last.lower;
  const closedAboveUpper = close > last.upper;
  const closedBelowLower = close < last.lower;
  const closedInside = close <= last.upper && close >= last.lower;
  const prevTouchedUpper = prevCandle && prev ? prevCandle.high >= prev.upper : false;
  const prevTouchedLower = prevCandle && prev ? prevCandle.low <= prev.lower : false;
  const prevClosedOutsideUpper = prevCandle && prev ? prevCandle.close > prev.upper : false;
  const prevClosedOutsideLower = prevCandle && prev ? prevCandle.close < prev.lower : false;
  let bullPoints = 0;
  let bearPoints = 0;
  const historicalBandwidths = series.map((v) => v?.bandwidth).filter((v) => typeof v === "number");
  const lookbackBw = historicalBandwidths.slice(-80);
  const bwPercentile = percentileRank(lookbackBw, last.bandwidth);
  const recentBandwidths = historicalBandwidths.slice(-10);
  const avgBandwidth = recentBandwidths.length ? recentBandwidths.reduce((a, b) => a + b, 0) / recentBandwidths.length : last.bandwidth;
  const squeezeByPercentile = lookbackBw.length >= 20 ? bwPercentile <= 20 : last.bandwidth < avgBandwidth * 0.75;
  const squeeze = squeezeByPercentile;
  const expansion = last.bandwidth > avgBandwidth * 1.25;
  evidences.push({ label: "Percentil de Bandwidth (7.2)", value: lookbackBw.length >= 20 ? `${formatNum(bwPercentile, 1)}%` : "N/D (hist\xF3rico insuficiente)" });
  if (squeeze) reasons.push(`Bandas comprimidas (squeeze real por percentil${lookbackBw.length >= 20 ? ` ${formatNum(bwPercentile, 1)}%` : ""}): volatilidade historicamente baixa, poss\xEDvel movimento forte.`);
  if (expansion) reasons.push("Bandas expandidas: volatilidade elevada; rompimentos podem ser continua\xE7\xE3o, n\xE3o revers\xE3o autom\xE1tica.");
  if (!squeeze && !expansion) reasons.push("Volatilidade das bandas em faixa intermedi\xE1ria.");
  const upperWickRatio = (high - Math.max(candle.open, candle.close)) / range;
  const lowerWickRatio = (Math.min(candle.open, candle.close) - low) / range;
  const closedBackInsideUpper = close < last.upper;
  const closedBackInsideLower = close > last.lower;
  const upperRejection = touchedUpper && closedBackInsideUpper && upperWickRatio >= 0.25;
  const lowerRejection = touchedLower && closedBackInsideLower && lowerWickRatio >= 0.25;
  if (touchedUpper) reasons.push("Pre\xE7o tocou/rompeu a banda superior.");
  if (touchedLower) reasons.push("Pre\xE7o tocou/rompeu a banda inferior.");
  const regimeNoteParts = [];
  if (isRangeRegime) regimeNoteParts.push("Regime lateral/range: priorizar retorno \xE0 m\xE9dia com confirma\xE7\xE3o.");
  if (isStrongTrendUp) regimeNoteParts.push("Regime tend\xEAncia forte de alta: priorizar walk/follow-through; bloquear revers\xE3o precoce em topo.");
  if (isStrongTrendDown) regimeNoteParts.push("Regime tend\xEAncia forte de baixa: priorizar walk/follow-through; bloquear revers\xE3o precoce em fundo.");
  if (regimeNoteParts.length > 0) {
    reasons.push(`Contexto por regime (7.1): ${regimeNoteParts.join(" ")}`);
    evidences.push({ label: "Regime BB (7.1)", value: isRangeRegime ? "Range (mean-reversion)" : isStrongTrend ? "Tend\xEAncia forte (follow-through)" : "Neutro" });
  } else {
    evidences.push({ label: "Regime BB (7.1)", value: "Neutro/indefinido" });
  }
  if (upperRejection) {
    if (isStrongTrendUp) {
      bearPoints += 0.2;
      reasons.push("Rejei\xE7\xE3o na banda superior detectada, mas BLOQUEADA para revers\xE3o por regime de tend\xEAncia forte de alta (evitar top-picking precoce).");
    } else {
      const weight = isRangeRegime ? 1.8 : 1.2;
      bearPoints += weight;
      reasons.push(`Rejei\xE7\xE3o confirmada na banda superior (pavio ${(upperWickRatio * 100).toFixed(0)}% + fechamento de volta na banda).${isRangeRegime ? " Contexto de range favorece retorno \xE0 m\xE9dia." : ""}`);
    }
  }
  if (lowerRejection) {
    if (isStrongTrendDown) {
      bullPoints += 0.2;
      reasons.push("Rejei\xE7\xE3o na banda inferior detectada, mas BLOQUEADA para revers\xE3o por regime de tend\xEAncia forte de baixa (evitar bottom-picking precoce).");
    } else {
      const weight = isRangeRegime ? 1.8 : 1.2;
      bullPoints += weight;
      reasons.push(`Rejei\xE7\xE3o confirmada na banda inferior (pavio ${(lowerWickRatio * 100).toFixed(0)}% + fechamento de volta na banda).${isRangeRegime ? " Contexto de range favorece retorno \xE0 m\xE9dia." : ""}`);
    }
  }
  if (touchedUpper && !upperRejection) {
    reasons.push("Toque na banda superior SEM rejei\xE7\xE3o confirmada: n\xE3o \xE9 gatilho de revers\xE3o (7.3).");
  }
  if (touchedLower && !lowerRejection) {
    reasons.push("Toque na banda inferior SEM rejei\xE7\xE3o confirmada: n\xE3o \xE9 gatilho de revers\xE3o (7.3).");
  }
  if (prevClosedOutsideUpper && closedInside && close < (prevCandle?.close ?? close)) {
    if (isStrongTrendUp) {
      bearPoints += 0.3;
      reasons.push("Retorno para dentro da banda superior ap\xF3s fechamento fora, mas em tend\xEAncia forte de alta conta pouco (pode ser s\xF3 pausa).");
    } else {
      bearPoints += isRangeRegime ? 1.4 : 1;
      reasons.push("Pre\xE7o retornou para dentro da banda superior ap\xF3s fechar fora (poss\xEDvel exaust\xE3o de alta / retorno \xE0 m\xE9dia).");
    }
  }
  if (prevClosedOutsideLower && closedInside && close > (prevCandle?.close ?? close)) {
    if (isStrongTrendDown) {
      bullPoints += 0.3;
      reasons.push("Retorno para dentro da banda inferior ap\xF3s fechamento fora, mas em tend\xEAncia forte de baixa conta pouco (pode ser s\xF3 pausa).");
    } else {
      bullPoints += isRangeRegime ? 1.4 : 1;
      reasons.push("Pre\xE7o retornou para dentro da banda inferior ap\xF3s fechar fora (poss\xEDvel exaust\xE3o de baixa / retorno \xE0 m\xE9dia).");
    }
  }
  const strongBullBody = candle.color === "green" && candle.body > range * 0.55;
  const strongBearBody = candle.color === "red" && candle.body > range * 0.55;
  const walkingUpper = touchedUpper && strongBullBody && close >= last.upper * 0.999;
  const walkingLower = touchedLower && strongBearBody && close <= last.lower * 1.001;
  if (walkingUpper) {
    const w = isStrongTrendUp ? 1 : 0.4;
    bullPoints += w;
    reasons.push(`Walking the band superior (continua\xE7\xE3o de alta)${isStrongTrendUp ? " \u2014 favorecido pelo regime de tend\xEAncia forte." : "."}`);
    if (isStrongTrendUp) {
      bearPoints = Math.min(bearPoints, 0.4);
    }
  }
  if (walkingLower) {
    const w = isStrongTrendDown ? 1 : 0.4;
    bearPoints += w;
    reasons.push(`Walking the band inferior (continua\xE7\xE3o de baixa)${isStrongTrendDown ? " \u2014 favorecido pelo regime de tend\xEAncia forte." : "."}`);
    if (isStrongTrendDown) {
      bullPoints = Math.min(bullPoints, 0.4);
    }
  }
  if (close > last.middle) {
    reasons.push("Pre\xE7o acima da banda m\xE9dia (vi\xE9s comprador no contexto das bandas).");
  } else if (close < last.middle) {
    reasons.push("Pre\xE7o abaixo da banda m\xE9dia (vi\xE9s vendedor no contexto das bandas).");
  }
  if (prevTouchedUpper && !touchedUpper && close < last.middle) {
    bearPoints += isRangeRegime ? 0.5 : 0.2;
    reasons.push("Pre\xE7o se afastou da banda superior em dire\xE7\xE3o \xE0 m\xE9dia.");
  }
  if (prevTouchedLower && !touchedLower && close > last.middle) {
    bullPoints += isRangeRegime ? 0.5 : 0.2;
    reasons.push("Pre\xE7o se afastou da banda inferior em dire\xE7\xE3o \xE0 m\xE9dia.");
  }
  const bandPositionParts = [];
  bandPositionParts.push(close > last.upper ? "acima BB(2.0)" : close < last.lower ? "abaixo BB(2.0)" : close >= last.middle ? "entre m\xE9dia e BB superior (2.0)" : "entre m\xE9dia e BB inferior (2.0)");
  if (lastNarrow) {
    bandPositionParts.push(close > lastNarrow.upper ? "acima BB(1.5)" : close < lastNarrow.lower ? "abaixo BB(1.5)" : "dentro BB(1.5)");
  }
  if (lastAlt) {
    bandPositionParts.push(close > lastAlt.upper ? "acima BB(2.5)" : close < lastAlt.lower ? "abaixo BB(2.5)" : "dentro BB(2.5)");
  }
  evidences.push({ label: "Posi\xE7\xE3o relativa \xE0s bandas (7.4)", value: bandPositionParts.join(" | ") });
  if (visual) {
    const vb = visual.bollingerVisual;
    const upperLine = visual.indicators.find((i) => i.indicator === "BB_UPPER");
    const middleLine = visual.indicators.find((i) => i.indicator === "BB_MIDDLE");
    const lowerLine = visual.indicators.find((i) => i.indicator === "BB_LOWER");
    const bbVisualCount = [upperLine, middleLine, lowerLine].filter((l) => l && l.status !== "NAO_IDENTIFICADO").length;
    if (bbVisualCount > 0) {
      evidences.push({ label: "BB reconhecidas visualmente", value: [upperLine, middleLine, lowerLine].filter((l) => l && l.status !== "NAO_IDENTIFICADO").map((l) => `${l.name} (${l.status})`).join(", ") });
      reasons.push(`Reconhecimento visual de Bollinger: ${bbVisualCount}/3 linhas identificadas.`);
    } else {
      missing.push("Bandas de Bollinger n\xE3o identificadas visualmente por cor/posi\xE7\xE3o (usando BB calculada pelos candles extra\xEDdos).");
    }
    if (vb.rejectionLower) {
      if (isStrongTrendDown) {
        bullPoints += 0.2;
        reasons.push("Visual: rejei\xE7\xE3o na banda inferior, mas regime de tend\xEAncia forte de baixa limita revers\xE3o.");
      } else {
        bullPoints += isRangeRegime ? 1 : 0.7;
        reasons.push("Visual: rejei\xE7\xE3o confirmada na banda inferior (pre\xE7o tocou/regi\xE3o inferior e fechou para dentro).");
      }
    }
    if (vb.rejectionUpper) {
      if (isStrongTrendUp) {
        bearPoints += 0.2;
        reasons.push("Visual: rejei\xE7\xE3o na banda superior, mas regime de tend\xEAncia forte de alta limita revers\xE3o.");
      } else {
        bearPoints += isRangeRegime ? 1 : 0.7;
        reasons.push("Visual: rejei\xE7\xE3o confirmada na banda superior (pre\xE7o tocou/regi\xE3o superior e fechou para dentro).");
      }
    }
    if (vb.priceOutsideLower && !vb.rejectionLower) {
      reasons.push("Visual: pre\xE7o fora/abaixo da banda inferior (sem rejei\xE7\xE3o confirmada; pode ser continua\xE7\xE3o).");
    }
    if (vb.priceOutsideUpper && !vb.rejectionUpper) {
      reasons.push("Visual: pre\xE7o fora/acima da banda superior (sem rejei\xE7\xE3o confirmada; pode ser continua\xE7\xE3o).");
    }
    if (vb.walkingLower) {
      bearPoints += isStrongTrendDown ? 0.4 : 0.1;
      reasons.push("Visual: pre\xE7o caminhando junto \xE0 banda inferior (continua\xE7\xE3o baixista poss\xEDvel).");
    }
    if (vb.walkingUpper) {
      bullPoints += isStrongTrendUp ? 0.4 : 0.1;
      reasons.push("Visual: pre\xE7o caminhando junto \xE0 banda superior (continua\xE7\xE3o altista poss\xEDvel).");
    }
    if (vb.squeeze === true) {
      reasons.push("Visual: poss\xEDvel squeeze/contra\xE7\xE3o das bandas.");
    }
    if (vb.expansion === true) {
      reasons.push("Visual: poss\xEDvel expans\xE3o das bandas.");
    }
    if (vb.priceNearUpper) evidences.push({ label: "Visual: pre\xE7o perto banda superior", value: "Sim" });
    if (vb.priceNearLower) evidences.push({ label: "Visual: pre\xE7o perto banda inferior", value: "Sim" });
  }
  const diff = Math.abs(bullPoints - bearPoints);
  let direction = "WAIT";
  if (diff < 0.8) {
    direction = "WAIT";
    reasons.push("Sem sinal de revers\xE3o/continua\xE7\xE3o suficientemente claro pelas bandas.");
  } else if (bullPoints > bearPoints) {
    direction = "CALL";
  } else {
    direction = "PUT";
  }
  if ((touchedUpper || touchedLower) && diff < 1.2) {
    reasons.push("Toque na banda sozinho n\xE3o \xE9 gatilho; \xE9 necess\xE1ria confirma\xE7\xE3o adicional (rejei\xE7\xE3o/retorno/estrutura).");
  }
  if (isStrongTrendUp && direction === "PUT" && !upperRejection) {
    direction = "WAIT";
    reasons.push("Regime de tend\xEAncia forte de alta: BB n\xE3o confirma revers\xE3o para PUT sem rejei\xE7\xE3o forte.");
  }
  if (isStrongTrendDown && direction === "CALL" && !lowerRejection) {
    direction = "WAIT";
    reasons.push("Regime de tend\xEAncia forte de baixa: BB n\xE3o confirma revers\xE3o para CALL sem rejei\xE7\xE3o forte.");
  }
  const dataQuality = clamp(Math.round(candles.length >= 30 ? 95 : candles.length >= 20 ? 75 : 35), 0, 100);
  let technicalConfidence = clamp(Math.round(44 + diff * 12 + (dataQuality - 50) * 0.15), 0, 92);
  if (isRangeRegime && diff < 1.5) technicalConfidence = clamp(technicalConfidence - 8, 0, 92);
  if (isStrongTrend && (isStrongTrendUp && direction === "PUT" || isStrongTrendDown && direction === "CALL")) {
    technicalConfidence = clamp(technicalConfidence - 10, 0, 92);
  }
  evidences.push({ label: "Toque banda superior", value: touchedUpper ? "Sim" : "N\xE3o" });
  evidences.push({ label: "Toque banda inferior", value: touchedLower ? "Sim" : "N\xE3o" });
  evidences.push({ label: "Rejei\xE7\xE3o superior confirmada (7.3)", value: upperRejection ? "Sim" : "N\xE3o" });
  evidences.push({ label: "Rejei\xE7\xE3o inferior confirmada (7.3)", value: lowerRejection ? "Sim" : "N\xE3o" });
  evidences.push({ label: "Squeeze (percentil)", value: squeeze ? `Sim (${formatNum(bwPercentile, 1)}%)` : "N\xE3o" });
  evidences.push({ label: "Expans\xE3o", value: expansion ? "Sim" : "N\xE3o" });
  return {
    series,
    result: {
      id: "bollinger",
      name: "IA 04 \u2014 Bollinger Bands",
      role: "Volatilidade, rejei\xE7\xE3o nas bandas e contexto de continua\xE7\xE3o/revers\xE3o",
      status: "ok",
      direction,
      technicalConfidence,
      dataQuality,
      evidences,
      missing,
      justification: reasons.join(" "),
      meta: {
        upper: last.upper,
        middle: last.middle,
        lower: last.lower,
        percentB: last.percentB,
        bandwidth: last.bandwidth,
        upper15: lastNarrow?.upper ?? null,
        lower15: lastNarrow?.lower ?? null,
        upper25: lastAlt?.upper ?? null,
        lower25: lastAlt?.lower ?? null,
        touchedUpper,
        touchedLower,
        upperRejection,
        lowerRejection,
        squeeze,
        expansion,
        bandwidthPercentile: bwPercentile,
        squeezeByPercentile,
        walkingUpper,
        walkingLower,
        regimeLabel: regimeLabel || null,
        marketCondition: marketCondition || null,
        isRangeRegime,
        isStrongTrendUp,
        isStrongTrendDown,
        visual: visual?.bollingerVisual ?? null
      }
    }
  };
}

// src/lib/engine/priceAction.ts
var PRICE_ACTION_CONFIG = {
  dojiBodyMaxRatio: 0.12,
  dojiBodyMaxRatioLoose: 0.15,
  hammerLowerWickBodyMin: 2,
  hammerUpperWickBodyMax: 0.8,
  hammerBodyMinRatio: 0.08,
  hammerBodyMaxRatio: 0.45,
  shootingStarUpperWickBodyMin: 2.2,
  shootingStarLowerWickBodyMax: 0.6,
  strongBodyMinRatio: 0.65,
  strongWickMaxRatio: 0.2,
  marubozuBodyMinRatio: 0.82,
  marubozuWickMaxRatio: 0.1,
  engulfingBodyMultiplier: 1.05,
  rejectionWickMinRatio: 0.45,
  pinBarWickMinRatio: 0.6,
  pinBarBodyMaxRatio: 0.35,
  pinBarOppWickMaxRatio: 0.25,
  // 8.1 context
  nearLevelPct: 0.12,
  // % of local range to consider "near S/R"
  rangeExtremePct: 0.2,
  // top/bottom 20% = extreme
  // 8.2 cap
  maxFamilyContributionPoints: 2.5,
  // 8.4 fakeout
  fakeoutMinBreakPct: 0.05
  // minimum breakout distance as % of local range
};
function isDoji(c, cfg = PRICE_ACTION_CONFIG) {
  return c.range > 0 && c.body / c.range <= cfg.dojiBodyMaxRatio;
}
function isDragonflyDoji(c, cfg = PRICE_ACTION_CONFIG) {
  if (c.range <= 0) return false;
  const bodyPct2 = c.body / c.range;
  const upperPct = c.upperWick / c.range;
  const lowerPct = c.lowerWick / c.range;
  return bodyPct2 <= cfg.dojiBodyMaxRatioLoose && lowerPct >= 0.6 && upperPct <= 0.15;
}
function isGravestoneDoji(c, cfg = PRICE_ACTION_CONFIG) {
  if (c.range <= 0) return false;
  const bodyPct2 = c.body / c.range;
  const upperPct = c.upperWick / c.range;
  const lowerPct = c.lowerWick / c.range;
  return bodyPct2 <= cfg.dojiBodyMaxRatioLoose && upperPct >= 0.6 && lowerPct <= 0.15;
}
function isHammer(c, cfg = PRICE_ACTION_CONFIG) {
  if (c.range <= 0) return false;
  return c.lowerWick >= c.body * cfg.hammerLowerWickBodyMin && c.upperWick <= c.body * cfg.hammerUpperWickBodyMax && c.body / c.range >= cfg.hammerBodyMinRatio && c.body / c.range <= cfg.hammerBodyMaxRatio;
}
function isInvertedHammer(c, cfg = PRICE_ACTION_CONFIG) {
  if (c.range <= 0) return false;
  return c.upperWick >= c.body * cfg.hammerLowerWickBodyMin && c.lowerWick <= c.body * cfg.hammerUpperWickBodyMax && c.body / c.range >= cfg.hammerBodyMinRatio && c.body / c.range <= cfg.hammerBodyMaxRatio;
}
function isShootingStar(c, cfg = PRICE_ACTION_CONFIG) {
  if (c.range <= 0) return false;
  return c.upperWick >= c.body * cfg.shootingStarUpperWickBodyMin && c.lowerWick <= c.body * cfg.shootingStarLowerWickBodyMax && c.close < c.open + c.range * 0.35;
}
function isBullishEngulfing(prev, curr, cfg = PRICE_ACTION_CONFIG) {
  return prev.color === "red" && curr.color === "green" && curr.open <= prev.close && curr.close >= prev.open && curr.body > prev.body * cfg.engulfingBodyMultiplier;
}
function isBearishEngulfing(prev, curr, cfg = PRICE_ACTION_CONFIG) {
  return prev.color === "green" && curr.color === "red" && curr.open >= prev.close && curr.close <= prev.open && curr.body > prev.body * cfg.engulfingBodyMultiplier;
}
function isPinBarBull(c, cfg = PRICE_ACTION_CONFIG) {
  if (c.range <= 0) return false;
  return c.lowerWick >= c.range * cfg.pinBarWickMinRatio && c.body <= c.range * cfg.pinBarBodyMaxRatio && c.upperWick <= c.range * cfg.pinBarOppWickMaxRatio;
}
function isPinBarBear(c, cfg = PRICE_ACTION_CONFIG) {
  if (c.range <= 0) return false;
  return c.upperWick >= c.range * cfg.pinBarWickMinRatio && c.body <= c.range * cfg.pinBarBodyMaxRatio && c.lowerWick <= c.range * cfg.pinBarOppWickMaxRatio;
}
function isInsideBar(prev, curr) {
  return curr.high <= prev.high && curr.low >= prev.low;
}
function isOutsideBar(prev, curr) {
  return curr.high >= prev.high && curr.low <= prev.low && curr.range > prev.range * 1.05;
}
function isStrongBull(c, cfg = PRICE_ACTION_CONFIG) {
  return c.color === "green" && c.range > 0 && c.body / c.range >= cfg.strongBodyMinRatio && c.upperWick / c.range <= cfg.strongWickMaxRatio;
}
function isStrongBear(c, cfg = PRICE_ACTION_CONFIG) {
  return c.color === "red" && c.range > 0 && c.body / c.range >= cfg.strongBodyMinRatio && c.lowerWick / c.range <= cfg.strongWickMaxRatio;
}
function isMarubozuBull(c, cfg = PRICE_ACTION_CONFIG) {
  return c.color === "green" && c.range > 0 && c.body / c.range >= cfg.marubozuBodyMinRatio && c.upperWick / c.range <= cfg.marubozuWickMaxRatio && c.lowerWick / c.range <= cfg.marubozuWickMaxRatio;
}
function isMarubozuBear(c, cfg = PRICE_ACTION_CONFIG) {
  return c.color === "red" && c.range > 0 && c.body / c.range >= cfg.marubozuBodyMinRatio && c.upperWick / c.range <= cfg.marubozuWickMaxRatio && c.lowerWick / c.range <= cfg.marubozuWickMaxRatio;
}
function recentRange(candles, n) {
  const slice = candles.slice(-n);
  if (slice.length < 3) return null;
  return { high: Math.max(...slice.map((c) => c.high)), low: Math.min(...slice.map((c) => c.low)) };
}
function analyzePriceAction(candles, visual, options) {
  const evidences = [];
  const missing = [];
  const patterns = [];
  const cfg = PRICE_ACTION_CONFIG;
  if (candles.length < 3) {
    return {
      id: "priceAction",
      name: "IA 05 \u2014 Price Action",
      role: "Leitura de candles, rejei\xE7\xF5es e padr\xF5es geom\xE9tricos",
      status: "blocked",
      direction: "WAIT",
      technicalConfidence: 0,
      dataQuality: 10,
      evidences,
      missing: ["Poucos candles para an\xE1lise de price action."],
      justification: "Candles insuficientes para identificar padr\xF5es com seguran\xE7a."
    };
  }
  const curr = candles[candles.length - 1];
  const prev = candles[candles.length - 2];
  const beforePrev = candles[candles.length - 3];
  const context = candles.slice(-8, -1);
  const local = recentRange(candles.slice(-20, -1), 10);
  const formingCandle = !!curr.possiblyForming;
  const localRangeFull = recentRange(candles.slice(-30), 30) ?? local;
  const localHigh = localRangeFull?.high ?? curr.high;
  const localLow = localRangeFull?.low ?? curr.low;
  const localSpan = Math.max(localHigh - localLow, 1e-4);
  const closePosInRange = clamp((curr.close - localLow) / localSpan, 0, 1);
  const atRangeExtremeLow = closePosInRange <= cfg.rangeExtremePct;
  const atRangeExtremeHigh = closePosInRange >= 1 - cfg.rangeExtremePct;
  const inMiddleRange = !atRangeExtremeLow && !atRangeExtremeHigh;
  const support = typeof options?.support === "number" ? options.support : null;
  const resistance = typeof options?.resistance === "number" ? options.resistance : null;
  const nearSupport = support !== null ? Math.abs(curr.low - support) / localSpan * 100 <= cfg.nearLevelPct * 100 || Math.abs(curr.close - support) / localSpan <= 0.15 : atRangeExtremeLow;
  const nearResistance = resistance !== null ? Math.abs(curr.high - resistance) / localSpan * 100 <= cfg.nearLevelPct * 100 || Math.abs(curr.close - resistance) / localSpan <= 0.15 : atRangeExtremeHigh;
  const hasStrongLocationForBull = nearSupport || atRangeExtremeLow;
  const hasStrongLocationForBear = nearResistance || atRangeExtremeHigh;
  evidences.push({ label: "Posi\xE7\xE3o no range local (8.1)", value: `${formatNum(closePosInRange * 100, 1)}% (0%=m\xEDn, 100%=m\xE1x)` });
  evidences.push({ label: "Contexto de localiza\xE7\xE3o", value: inMiddleRange ? "Meio do range" : atRangeExtremeLow ? "Extremo inferior do range" : "Extremo superior do range" });
  evidences.push({ label: "Pr\xF3ximo a suporte (S/R)", value: nearSupport ? "Sim" : "N\xE3o" });
  evidences.push({ label: "Pr\xF3ximo a resist\xEAncia (S/R)", value: nearResistance ? "Sim" : "N\xE3o" });
  if (formingCandle) {
    evidences.push({ label: "Candle atual (8.5)", value: "Em forma\xE7\xE3o (padr\xF5es tratados como POTENCIAIS)" });
  }
  const recentDown = context.length >= 3 && context[context.length - 1].close < context[0].close;
  const recentUp = context.length >= 3 && context[context.length - 1].close > context[0].close;
  const marketCondition = String(options?.marketCondition ?? "");
  const strongTrendUp = marketCondition === "TREND_UP" || /tend[eê]ncia forte de alta/i.test(String(options?.regimeLabel ?? ""));
  const strongTrendDown = marketCondition === "TREND_DOWN" || /tend[eê]ncia forte de baixa/i.test(String(options?.regimeLabel ?? ""));
  const currBodyPct = curr.range > 0 ? curr.body / curr.range : 0;
  const currUpperPct = curr.range > 0 ? curr.upperWick / curr.range : 0;
  const currLowerPct = curr.range > 0 ? curr.lowerWick / curr.range : 0;
  evidences.push({ label: "Candle atual (OHLC norm.)", value: `O:${formatNum(curr.open, 4)} H:${formatNum(curr.high, 4)} L:${formatNum(curr.low, 4)} C:${formatNum(curr.close, 4)}` });
  evidences.push({ label: "Cor / dire\xE7\xE3o", value: curr.color === "green" ? "Verde (alta)" : curr.color === "red" ? "Vermelha (baixa)" : "Doji (indecis\xE3o)" });
  evidences.push({ label: "Corpo / pavios", value: `Corpo ${formatNum(currBodyPct * 100, 1)}% \u2022 Pav. sup. ${formatNum(currUpperPct * 100, 1)}% \u2022 Pav. inf. ${formatNum(currLowerPct * 100, 1)}%` });
  evidences.push({ label: "Abertura/Fechamento relativo", value: curr.close >= curr.open ? "Fechou acima/igual \xE0 abertura" : "Fechou abaixo da abertura" });
  const markForming = (p) => {
    if (!formingCandle) return p;
    return {
      ...p,
      confirmed: false,
      potential: true,
      confidence: clamp(p.confidence - 12, 20, 95),
      detail: `${p.detail} [POTENCIAL: candle ainda em forma\xE7\xE3o, n\xE3o confirmado]`
    };
  };
  const applyWeakPatternContext = (p, side) => {
    const strongLocation = side === "bull" ? hasStrongLocationForBull : side === "bear" ? hasStrongLocationForBear : hasStrongLocationForBull || hasStrongLocationForBear;
    if (strongLocation) return p;
    if (!inMiddleRange) return p;
    return {
      ...p,
      confidence: clamp(p.confidence - 18, 20, 95),
      confirmed: false,
      contextAdjusted: true,
      detail: `${p.detail} [Contexto fraco: meio do range / longe de S-R relevante]`
    };
  };
  if (isDragonflyDoji(curr, cfg)) {
    let p = {
      name: "Dragonfly Doji",
      direction: recentDown ? "CALL" : "WAIT",
      confidence: recentDown ? 68 : 55,
      confirmed: recentDown && hasStrongLocationForBull,
      quality: "C",
      detail: `Doji com pavio inferior longo (${formatNum(currLowerPct * 100, 1)}%) e quase sem pavio superior. ${recentDown ? "Contexto de queda aumenta chance de rea\xE7\xE3o." : "Sem contexto claro de queda; indecis\xE3o."}`
    };
    p = applyWeakPatternContext(p, "bull");
    patterns.push(markForming(p));
  } else if (isGravestoneDoji(curr, cfg)) {
    let p = {
      name: "Gravestone Doji",
      direction: recentUp ? "PUT" : "WAIT",
      confidence: recentUp ? 68 : 55,
      confirmed: recentUp && hasStrongLocationForBear,
      quality: "C",
      detail: `Doji com pavio superior longo (${formatNum(currUpperPct * 100, 1)}%) e quase sem pavio inferior. ${recentUp ? "Contexto de alta aumenta chance de rejei\xE7\xE3o." : "Sem contexto claro de alta; indecis\xE3o."}`
    };
    p = applyWeakPatternContext(p, "bear");
    patterns.push(markForming(p));
  } else if (isDoji(curr, cfg)) {
    let p = {
      name: "Doji",
      direction: "WAIT",
      confidence: 55,
      confirmed: false,
      quality: "C",
      detail: "Corpo muito pequeno em rela\xE7\xE3o ao range (indecis\xE3o). N\xE3o \xE9 gatilho direcional sozinho."
    };
    p = applyWeakPatternContext(p, "neutral");
    patterns.push(markForming(p));
  }
  if (isHammer(curr, cfg)) {
    const strongContext = hasStrongLocationForBull || recentDown;
    let p = {
      name: "Martelo (Hammer)",
      direction: "CALL",
      confidence: strongContext ? 72 : 56,
      confirmed: strongContext && !inMiddleRange,
      quality: strongContext && hasStrongLocationForBull ? "B" : "C",
      detail: `Sombra inferior longa (${formatNum(curr.lowerWick / Math.max(curr.body, 1e-4), 2)}x corpo) com pequena sombra superior.${strongContext ? " Contexto de suporte/queda presente." : " Contexto de confirma\xE7\xE3o limitado."}`
    };
    p = applyWeakPatternContext(p, "bull");
    patterns.push(markForming(p));
  }
  if (isInvertedHammer(curr, cfg)) {
    const strongContext = hasStrongLocationForBull || recentDown;
    let p = {
      name: "Martelo invertido",
      direction: "CALL",
      confidence: strongContext ? 60 : 48,
      confirmed: false,
      // precisa confirmação no próximo candle
      quality: "C",
      detail: `Sombra superior longa com corpo pequeno pr\xF3ximo \xE0 m\xEDnima.${strongContext ? " Pode sinalizar rejei\xE7\xE3o de baixa ap\xF3s queda, mas precisa confirma\xE7\xE3o no pr\xF3ximo candle." : " Sem contexto de queda claro; forma\xE7\xE3o fraca."}`
    };
    p = applyWeakPatternContext(p, "bull");
    patterns.push(markForming(p));
  }
  if (isShootingStar(curr, cfg)) {
    const strongContext = hasStrongLocationForBear || recentUp;
    let p = {
      name: "Estrela cadente (Shooting Star)",
      direction: "PUT",
      confidence: strongContext ? 72 : 56,
      confirmed: strongContext && !inMiddleRange,
      quality: strongContext && hasStrongLocationForBear ? "B" : "C",
      detail: `Sombra superior longa (${formatNum(curr.upperWick / Math.max(curr.body, 1e-4), 2)}x corpo) com fechamento pr\xF3ximo \xE0 m\xEDnima.${strongContext ? " Contexto de resist\xEAncia/alta presente." : " Contexto de confirma\xE7\xE3o limitado."}`
    };
    p = applyWeakPatternContext(p, "bear");
    patterns.push(markForming(p));
  }
  if (isBullishEngulfing(prev, curr, cfg)) {
    let p = {
      name: "Engolfo de alta",
      direction: "CALL",
      confidence: 78,
      confirmed: true,
      quality: "A",
      detail: "Candle verde atual engolfa o corpo do candle vermelho anterior. Sinal mais forte ap\xF3s queda ou em suporte."
    };
    if (inMiddleRange && !recentDown && !nearSupport) {
      p = { ...p, confidence: 68, quality: "B", contextAdjusted: true, detail: p.detail + " [Menos forte no meio do range]." };
    }
    patterns.push(markForming(p));
  }
  if (isBearishEngulfing(prev, curr, cfg)) {
    let p = {
      name: "Engolfo de baixa",
      direction: "PUT",
      confidence: 78,
      confirmed: true,
      quality: "A",
      detail: "Candle vermelho atual engolfa o corpo do candle verde anterior. Sinal mais forte ap\xF3s alta ou em resist\xEAncia."
    };
    if (inMiddleRange && !recentUp && !nearResistance) {
      p = { ...p, confidence: 68, quality: "B", contextAdjusted: true, detail: p.detail + " [Menos forte no meio do range]." };
    }
    patterns.push(markForming(p));
  }
  const prevBodyHigh = Math.max(prev.open, prev.close);
  const prevBodyLow = Math.min(prev.open, prev.close);
  const currBodyHigh = Math.max(curr.open, curr.close);
  const currBodyLow = Math.min(curr.open, curr.close);
  const bodyInsidePrev = currBodyHigh <= prevBodyHigh && currBodyLow >= prevBodyLow && curr.body < prev.body * 0.85;
  if (bodyInsidePrev && prev.color === "red" && curr.color === "green") {
    let p = { name: "Harami de alta", direction: "CALL", confidence: recentDown ? 68 : 58, confirmed: recentDown && hasStrongLocationForBull, quality: "B", detail: "Corpo verde pequeno dentro do corpo vermelho anterior, ap\xF3s contexto de queda (poss\xEDvel desacelera\xE7\xE3o vendedora)." };
    if (inMiddleRange && !nearSupport) p = { ...p, confidence: clamp(p.confidence - 10, 20, 95), confirmed: false, quality: "C", contextAdjusted: true, detail: p.detail + " [Contexto fraco: meio do range]." };
    patterns.push(markForming(p));
  }
  if (bodyInsidePrev && prev.color === "green" && curr.color === "red") {
    let p = { name: "Harami de baixa", direction: "PUT", confidence: recentUp ? 68 : 58, confirmed: recentUp && hasStrongLocationForBear, quality: "B", detail: "Corpo vermelho pequeno dentro do corpo verde anterior, ap\xF3s contexto de alta (poss\xEDvel desacelera\xE7\xE3o compradora)." };
    if (inMiddleRange && !nearResistance) p = { ...p, confidence: clamp(p.confidence - 10, 20, 95), confirmed: false, quality: "C", contextAdjusted: true, detail: p.detail + " [Contexto fraco: meio do range]." };
    patterns.push(markForming(p));
  }
  if (prev.color === "red" && curr.color === "green" && recentDown) {
    const prevMid = (prev.open + prev.close) / 2;
    if (curr.open <= prev.low && curr.close > prevMid && curr.close < prev.open) {
      let p = { name: "Piercing Line", direction: "CALL", confidence: 72, confirmed: true, quality: "A", detail: "Candle verde abriu abaixo/na m\xEDnima e fechou acima da metade do candle vermelho anterior (revers\xE3o potencial)." };
      if (inMiddleRange && !nearSupport) p = { ...p, confidence: 62, quality: "B", contextAdjusted: true, detail: p.detail + " [Menos forte no meio do range]." };
      patterns.push(markForming(p));
    }
  }
  if (prev.color === "green" && curr.color === "red" && recentUp) {
    const prevMid = (prev.open + prev.close) / 2;
    if (curr.open >= prev.high && curr.close < prevMid && curr.close > prev.open) {
      let p = { name: "Dark Cloud Cover", direction: "PUT", confidence: 72, confirmed: true, quality: "A", detail: "Candle vermelho abriu acima/na m\xE1xima e fechou abaixo da metade do candle verde anterior (revers\xE3o potencial)." };
      if (inMiddleRange && !nearResistance) p = { ...p, confidence: 62, quality: "B", contextAdjusted: true, detail: p.detail + " [Menos forte no meio do range]." };
      patterns.push(markForming(p));
    }
  }
  if (isPinBarBull(curr, cfg)) {
    const strongContext = recentDown || hasStrongLocationForBull;
    let p = { name: "Pin Bar comprador", direction: "CALL", confidence: strongContext ? 75 : 60, confirmed: strongContext && !inMiddleRange, quality: strongContext && hasStrongLocationForBull ? "B" : "C", detail: "Longa rejei\xE7\xE3o inferior com corpo pequeno na parte superior do candle." };
    p = applyWeakPatternContext(p, "bull");
    patterns.push(markForming(p));
  }
  if (isPinBarBear(curr, cfg)) {
    const strongContext = recentUp || hasStrongLocationForBear;
    let p = { name: "Pin Bar vendedor", direction: "PUT", confidence: strongContext ? 75 : 60, confirmed: strongContext && !inMiddleRange, quality: strongContext && hasStrongLocationForBear ? "B" : "C", detail: "Longa rejei\xE7\xE3o superior com corpo pequeno na parte inferior do candle." };
    p = applyWeakPatternContext(p, "bear");
    patterns.push(markForming(p));
  }
  if (isInsideBar(prev, curr)) {
    patterns.push(markForming({
      name: "Inside Bar",
      direction: "WAIT",
      confidence: 55,
      confirmed: false,
      quality: "C",
      detail: "Candle atual contido no range do anterior (compress\xE3o/indecis\xE3o). Aguardar rompimento confirmado."
    }));
  }
  if (isOutsideBar(prev, curr)) {
    const dir = curr.color === "green" ? "CALL" : curr.color === "red" ? "PUT" : "WAIT";
    patterns.push(markForming({
      name: "Outside Bar",
      direction: dir,
      confidence: 60,
      confirmed: curr.body > prev.body && !formingCandle,
      quality: "B",
      detail: "Candle atual rompeu m\xE1ximas e m\xEDnimas do anterior (expans\xE3o de volatilidade)."
    }));
  }
  if (isStrongBull(curr, cfg)) {
    let p = { name: "Candle de for\xE7a compradora", direction: "CALL", confidence: 68, confirmed: true, quality: "B", detail: "Corpo verde dominante com fechamento pr\xF3ximo \xE0 m\xE1xima." };
    if (isMarubozuBull(curr, cfg)) {
    }
    patterns.push(markForming(p));
  }
  if (isStrongBear(curr, cfg)) {
    let p = { name: "Candle de for\xE7a vendedora", direction: "PUT", confidence: 68, confirmed: true, quality: "B", detail: "Corpo vermelho dominante com fechamento pr\xF3ximo \xE0 m\xEDnima." };
    patterns.push(markForming(p));
  }
  if (isMarubozuBull(curr, cfg)) {
    patterns.push(markForming({ name: "Marubozu de alta", direction: "CALL", confidence: 74, confirmed: true, quality: "A", detail: "Candle verde quase sem pavios (dom\xEDnio comprador forte)." }));
  }
  if (isMarubozuBear(curr, cfg)) {
    patterns.push(markForming({ name: "Marubozu de baixa", direction: "PUT", confidence: 74, confirmed: true, quality: "A", detail: "Candle vermelho quase sem pavios (dom\xEDnio vendedor forte)." }));
  }
  const tol = Math.max(curr.range, prev.range) * 0.08;
  if (Math.abs(curr.low - prev.low) <= tol && curr.lowerWick > curr.body * 0.6 && prev.lowerWick > prev.body * 0.6) {
    let p = { name: "Tweezer Bottom", direction: "CALL", confidence: recentDown ? 70 : 58, confirmed: recentDown && hasStrongLocationForBull, quality: recentDown ? "B" : "C", detail: "Dois candles com m\xEDnimas pr\xF3ximas e rejei\xE7\xE3o inferior (poss\xEDvel revers\xE3o de alta)." };
    p = applyWeakPatternContext(p, "bull");
    patterns.push(markForming(p));
  }
  if (Math.abs(curr.high - prev.high) <= tol && curr.upperWick > curr.body * 0.6 && prev.upperWick > prev.body * 0.6) {
    let p = { name: "Tweezer Top", direction: "PUT", confidence: recentUp ? 70 : 58, confirmed: recentUp && hasStrongLocationForBear, quality: recentUp ? "B" : "C", detail: "Dois candles com m\xE1ximas pr\xF3ximas e rejei\xE7\xE3o superior (poss\xEDvel revers\xE3o de baixa)." };
    p = applyWeakPatternContext(p, "bear");
    patterns.push(markForming(p));
  }
  if (beforePrev) {
    const smallMiddle = beforePrev.range > 0 && prev.body / Math.max(prev.range, 1e-4) <= 0.35;
    const morningStar = beforePrev.color === "red" && smallMiddle && curr.color === "green" && curr.close > (beforePrev.open + beforePrev.close) / 2;
    const eveningStar = beforePrev.color === "green" && smallMiddle && curr.color === "red" && curr.close < (beforePrev.open + beforePrev.close) / 2;
    if (morningStar) patterns.push(markForming({ name: "Morning Star", direction: "CALL", confidence: 76, confirmed: true, quality: "A", detail: "Padr\xE3o de revers\xE3o de alta em 3 candles (queda + indecis\xE3o + recupera\xE7\xE3o)." }));
    if (eveningStar) patterns.push(markForming({ name: "Evening Star", direction: "PUT", confidence: 76, confirmed: true, quality: "A", detail: "Padr\xE3o de revers\xE3o de baixa em 3 candles (alta + indecis\xE3o + perda)." }));
  }
  const last3 = candles.slice(-3);
  if (last3.length === 3) {
    const allGreen = last3.every((c) => c.color === "green");
    const allRed = last3.every((c) => c.color === "red");
    const risingCloses = last3[1].close > last3[0].close && last3[2].close > last3[1].close;
    const fallingCloses = last3[1].close < last3[0].close && last3[2].close < last3[1].close;
    const strongBodies = last3.every((c) => c.range > 0 && c.body / c.range >= 0.55);
    if (allGreen && risingCloses && strongBodies) patterns.push(markForming({ name: "Tr\xEAs Soldados Brancos", direction: "CALL", confidence: 75, confirmed: true, quality: "A", detail: "Tr\xEAs candles verdes consecutivos com fechamentos ascendentes e corpos fortes." }));
    if (allRed && fallingCloses && strongBodies) patterns.push(markForming({ name: "Tr\xEAs Corvos Negros", direction: "PUT", confidence: 75, confirmed: true, quality: "A", detail: "Tr\xEAs candles vermelhos consecutivos com fechamentos descendentes e corpos fortes." }));
  }
  const last5 = candles.slice(-5);
  if (last5.length === 5) {
    const [c1, c2, c3, c4, c5] = last5;
    const smallMiddle3 = [c2, c3, c4].every((c) => c.range > 0 && c.body / c.range <= 0.7 && c.high <= c1.high * 1.001 && c.low >= c1.low * 0.999);
    const risingThree = c1.color === "green" && c5.color === "green" && c5.close > c1.close && smallMiddle3 && c2.color !== "green" && c3.color !== "green" && c4.color !== "green";
    const fallingThree = c1.color === "red" && c5.color === "red" && c5.close < c1.close && smallMiddle3 && c2.color !== "red" && c3.color !== "red" && c4.color !== "red";
    const risingThreeRelaxed = c1.color === "green" && c5.color === "green" && c5.close > c1.close && [c2, c3, c4].every((c) => c.body <= c1.body * 0.9 && c.high <= c1.high && c.low >= c1.low);
    const fallingThreeRelaxed = c1.color === "red" && c5.color === "red" && c5.close < c1.close && [c2, c3, c4].every((c) => c.body <= c1.body * 0.9 && c.high <= c1.high && c.low >= c1.low);
    if (risingThree || risingThreeRelaxed) patterns.push(markForming({ name: "Rising Three Methods", direction: "CALL", confidence: 72, confirmed: true, quality: "A", detail: "Continua\xE7\xE3o de alta: candle forte verde, 3 candles menores de corre\xE7\xE3o, seguido por novo candle verde de rompimento." }));
    if (fallingThree || fallingThreeRelaxed) patterns.push(markForming({ name: "Falling Three Methods", direction: "PUT", confidence: 72, confirmed: true, quality: "A", detail: "Continua\xE7\xE3o de baixa: candle forte vermelho, 3 candles menores de corre\xE7\xE3o, seguido por novo candle vermelho de rompimento." }));
  }
  if (local) {
    const rangeSpan = Math.max(local.high - local.low, 1e-4);
    const brokeAbove = prev.high > local.high + rangeSpan * cfg.fakeoutMinBreakPct;
    const brokeBelow = prev.low < local.low - rangeSpan * cfg.fakeoutMinBreakPct;
    const prevClosedOutsideUp = prev.close > local.high;
    const prevClosedOutsideDown = prev.close < local.low;
    const currClosedBackInsideUp = curr.close < local.high;
    const currClosedBackInsideDown = curr.close > local.low;
    const currOppositeUp = curr.close < curr.open || curr.close < prev.close;
    const currOppositeDown = curr.close > curr.open || curr.close > prev.close;
    if (brokeAbove && prevClosedOutsideUp && currClosedBackInsideUp && currOppositeUp) {
      let p = {
        name: "Falso rompimento de alta",
        direction: "PUT",
        confidence: 72,
        confirmed: true,
        quality: "A",
        detail: "Rompimento pr\xE9vio acima da m\xE1xima recente + retorno + fechamento de volta para dentro no lado oposto (fakeout)."
      };
      if (strongTrendUp) {
        p = { ...p, confidence: 58, confirmed: false, quality: "B", contextAdjusted: true, detail: p.detail + " [Aten\xE7\xE3o: tend\xEAncia de alta limpa reduz confiabilidade do fakeout]." };
      }
      patterns.push(markForming(p));
    }
    if (brokeBelow && prevClosedOutsideDown && currClosedBackInsideDown && currOppositeDown) {
      let p = {
        name: "Falso rompimento de baixa",
        direction: "CALL",
        confidence: 72,
        confirmed: true,
        quality: "A",
        detail: "Rompimento pr\xE9vio abaixo da m\xEDnima recente + retorno + fechamento de volta para dentro no lado oposto (fakeout)."
      };
      if (strongTrendDown) {
        p = { ...p, confidence: 58, confirmed: false, quality: "B", contextAdjusted: true, detail: p.detail + " [Aten\xE7\xE3o: tend\xEAncia de baixa limpa reduz confiabilidade do fakeout]." };
      }
      patterns.push(markForming(p));
    }
  }
  if (curr.upperWick > curr.range * cfg.rejectionWickMinRatio && curr.close < curr.open + curr.range * 0.45) {
    let p = { name: "Rejei\xE7\xE3o superior", direction: "PUT", confidence: 60, confirmed: curr.upperWick > curr.body * 1.5 && hasStrongLocationForBear, quality: hasStrongLocationForBear ? "B" : "C", detail: "Sombra superior relevante indicando rejei\xE7\xE3o de pre\xE7os altos." };
    p = applyWeakPatternContext(p, "bear");
    patterns.push(markForming(p));
  }
  if (curr.lowerWick > curr.range * cfg.rejectionWickMinRatio && curr.close > curr.open - curr.range * 0.45) {
    let p = { name: "Rejei\xE7\xE3o inferior", direction: "CALL", confidence: 60, confirmed: curr.lowerWick > curr.body * 1.5 && hasStrongLocationForBull, quality: hasStrongLocationForBull ? "B" : "C", detail: "Sombra inferior relevante indicando rejei\xE7\xE3o de pre\xE7os baixos." };
    p = applyWeakPatternContext(p, "bull");
    patterns.push(markForming(p));
  }
  if (visual) {
    const vb = visual.bollingerVisual;
    const va = visual.emaAlignment;
    if (vb.rejectionLower && (isHammer(curr, cfg) || isPinBarBull(curr, cfg) || isBullishEngulfing(prev, curr, cfg))) {
      patterns.push(markForming({ name: "Conflu\xEAncia visual: rejei\xE7\xE3o BB inferior + candle comprador", direction: "CALL", confidence: 78, confirmed: true, quality: "A", detail: "Rejei\xE7\xE3o visual na banda inferior combinada com padr\xE3o de candle comprador." }));
    }
    if (vb.rejectionUpper && (isShootingStar(curr, cfg) || isPinBarBear(curr, cfg) || isBearishEngulfing(prev, curr, cfg))) {
      patterns.push(markForming({ name: "Conflu\xEAncia visual: rejei\xE7\xE3o BB superior + candle vendedor", direction: "PUT", confidence: 78, confirmed: true, quality: "A", detail: "Rejei\xE7\xE3o visual na banda superior combinada com padr\xE3o de candle vendedor." }));
    }
    if (va.priceAboveEma20 === true && va.priceAboveEma50 === true && isBullishEngulfing(prev, curr, cfg)) {
      patterns.push(markForming({ name: "Conflu\xEAncia visual: engolfo de alta acima das EMAs", direction: "CALL", confidence: 74, confirmed: true, quality: "A", detail: "Engolfo de alta com pre\xE7o acima das EMAs reconhecidas visualmente." }));
    }
    if (va.priceAboveEma20 === false && va.priceAboveEma50 === false && isBearishEngulfing(prev, curr, cfg)) {
      patterns.push(markForming({ name: "Conflu\xEAncia visual: engolfo de baixa abaixo das EMAs", direction: "PUT", confidence: 74, confirmed: true, quality: "A", detail: "Engolfo de baixa com pre\xE7o abaixo das EMAs reconhecidas visualmente." }));
    }
  }
  const dedup = /* @__PURE__ */ new Map();
  for (const p of patterns) {
    const existing = dedup.get(p.name);
    if (!existing || p.confidence > existing.confidence) dedup.set(p.name, p);
  }
  const finalPatterns = Array.from(dedup.values());
  evidences.push({ label: "Padr\xF5es detectados", value: finalPatterns.length > 0 ? finalPatterns.map((p) => `${p.name} [${p.quality}]${p.potential ? " (potencial)" : ""}`).join(", ") : "Nenhum padr\xE3o forte" });
  let bullPoints = 0;
  let bearPoints = 0;
  for (const p of finalPatterns) {
    const qualityMult = p.quality === "A" ? 1 : p.quality === "B" ? 0.75 : 0.5;
    const weight = p.confidence / 100 * (p.confirmed ? 1 : 0.55) * qualityMult;
    if (p.direction === "CALL") bullPoints += weight;
    if (p.direction === "PUT") bearPoints += weight;
  }
  const rawBullPoints = bullPoints;
  const rawBearPoints = bearPoints;
  bullPoints = Math.min(bullPoints, cfg.maxFamilyContributionPoints);
  bearPoints = Math.min(bearPoints, cfg.maxFamilyContributionPoints);
  if (rawBullPoints !== bullPoints || rawBearPoints !== bearPoints) {
    evidences.push({ label: "Teto de contribui\xE7\xE3o PA (8.2)", value: `Aplicado (m\xE1x ${cfg.maxFamilyContributionPoints} pts/fam\xEDlia) | bruto CALL ${formatNum(rawBullPoints, 2)} / PUT ${formatNum(rawBearPoints, 2)} \u2192 capped ${formatNum(bullPoints, 2)} / ${formatNum(bearPoints, 2)}` });
  } else {
    evidences.push({ label: "Teto de contribui\xE7\xE3o PA (8.2)", value: `Dentro do limite (${formatNum(bullPoints, 2)}/${formatNum(bearPoints, 2)} de m\xE1x ${cfg.maxFamilyContributionPoints})` });
  }
  const diff = Math.abs(bullPoints - bearPoints);
  let direction = "WAIT";
  if (finalPatterns.length === 0 || diff < 0.35) {
    direction = "WAIT";
  } else if (bullPoints > bearPoints) {
    direction = "CALL";
  } else {
    direction = "PUT";
  }
  const hasIndecision = finalPatterns.some((p) => p.name === "Doji" || p.name === "Dragonfly Doji" || p.name === "Gravestone Doji" || p.name === "Inside Bar");
  const hasConfirmedDirectional = finalPatterns.some((p) => p.confirmed && (p.direction === "CALL" || p.direction === "PUT") && !p.potential);
  if (hasIndecision && !hasConfirmedDirectional) {
    direction = "WAIT";
  }
  if (formingCandle && !hasConfirmedDirectional) {
    if (direction !== "WAIT") {
      direction = "WAIT";
      evidences.push({ label: "Gate candle em forma\xE7\xE3o (8.5)", value: "Ativo: dire\xE7\xE3o rebaixada para WAIT por candle n\xE3o fechado" });
    }
  }
  if (visual) {
    const recognized = visual.indicators.filter((i) => i.status !== "NAO_IDENTIFICADO").length;
    evidences.push({ label: "Contexto visual de indicadores", value: `${recognized} indicador(es) reconhecido(s)` });
  }
  const dataQuality = clamp(Math.round(candles.length >= 20 ? 95 : candles.length >= 10 ? 75 : 45) - (formingCandle ? 10 : 0), 0, 100);
  const technicalConfidence = clamp(Math.round(45 + diff * 18 + (hasConfirmedDirectional ? 8 : 0) - (formingCandle ? 8 : 0)), 0, 95);
  const justification = finalPatterns.length === 0 ? "Nenhum padr\xE3o de candle com crit\xE9rio geom\xE9trico suficiente foi confirmado no candle atual." : finalPatterns.map((p) => `${p.name} [${p.quality}]${p.potential ? " (potencial)" : ""}: ${p.detail}`).join(" | ");
  return {
    id: "priceAction",
    name: "IA 05 \u2014 Price Action",
    role: "Padr\xF5es de candles, rejei\xE7\xF5es, estrutura local e rompimentos falsos",
    status: "ok",
    direction,
    technicalConfidence,
    dataQuality,
    evidences,
    missing,
    justification,
    meta: {
      patterns: finalPatterns,
      bullPoints,
      bearPoints,
      rawBullPoints,
      rawBearPoints,
      familyCap: cfg.maxFamilyContributionPoints,
      formingCandle,
      locationContext: {
        closePosInRange,
        inMiddleRange,
        atRangeExtremeLow,
        atRangeExtremeHigh,
        nearSupport,
        nearResistance,
        support,
        resistance
      },
      config: cfg,
      current: {
        color: curr.color,
        bodyPct: currBodyPct,
        upperWickPct: currUpperPct,
        lowerWickPct: currLowerPct,
        open: curr.open,
        high: curr.high,
        low: curr.low,
        close: curr.close
      },
      context: { recentUp, recentDown, strongTrendUp, strongTrendDown, marketCondition: marketCondition || null }
    }
  };
}

// src/lib/engine/structure.ts
function findPivots(candles, left = 2, right = 2) {
  const pivots = [];
  for (let i = left; i < candles.length - right; i++) {
    const c = candles[i];
    let isHigh = true;
    let isLow = true;
    for (let j = i - left; j <= i + right; j++) {
      if (j === i) continue;
      if (candles[j].high >= c.high) isHigh = false;
      if (candles[j].low <= c.low) isLow = false;
    }
    if (isHigh && isLow) {
      if (c.close >= c.open) pivots.push({ index: i, price: c.high, type: "high" });
      else pivots.push({ index: i, price: c.low, type: "low" });
    } else if (isHigh) {
      pivots.push({ index: i, price: c.high, type: "high" });
    } else if (isLow) {
      pivots.push({ index: i, price: c.low, type: "low" });
    }
  }
  const filtered = [];
  for (const p of pivots) {
    const last = filtered[filtered.length - 1];
    if (!last) {
      filtered.push(p);
      continue;
    }
    if (last.type === p.type) {
      if (p.type === "high" && p.price > last.price || p.type === "low" && p.price < last.price) {
        filtered[filtered.length - 1] = p;
      }
    } else {
      filtered.push(p);
    }
  }
  return filtered;
}
function aggregateCandles(candles, groupSize) {
  if (groupSize <= 1 || candles.length < groupSize) return candles.map((c, i) => ({ ...c, index: i }));
  const out = [];
  for (let i = 0; i < candles.length; i += groupSize) {
    const chunk = candles.slice(i, i + groupSize);
    if (chunk.length === 0) continue;
    const open = chunk[0].open;
    const close = chunk[chunk.length - 1].close;
    const high = Math.max(...chunk.map((c) => c.high));
    const low = Math.min(...chunk.map((c) => c.low));
    const bodyTop = Math.max(open, close);
    const bodyBottom = Math.min(open, close);
    const color = close > open ? "green" : close < open ? "red" : "doji";
    const last = chunk[chunk.length - 1];
    const isLastChunk = i + groupSize >= candles.length;
    out.push({
      index: out.length,
      x: chunk[Math.floor(chunk.length / 2)]?.x ?? chunk[0].x,
      open,
      high,
      low,
      close,
      bodyTop,
      bodyBottom,
      wickTop: high,
      wickBottom: low,
      color,
      range: high - low,
      body: Math.abs(close - open),
      upperWick: high - bodyTop,
      lowerWick: bodyBottom - low,
      possiblyForming: isLastChunk ? last.possiblyForming || chunk.length < groupSize : false
    });
  }
  return out;
}
function clusterPivots(pivots, tolerance, type, totalCandles, candles) {
  const sorted = [...pivots].sort((a, b) => a.price - b.price);
  const clusters = [];
  for (const p of sorted) {
    const last = clusters[clusters.length - 1];
    if (!last || Math.abs(p.price - last.pivots[last.pivots.length - 1].price) > tolerance) {
      clusters.push({ pivots: [p] });
    } else {
      last.pivots.push(p);
    }
  }
  return clusters.map((c) => {
    const touches = c.pivots.length;
    const avgPrice = c.pivots.reduce((a, p) => a + p.price, 0) / touches;
    const lastIndex = Math.max(...c.pivots.map((p) => p.index));
    const recency = totalCandles > 1 ? 0.6 + 0.4 * (lastIndex / Math.max(1, totalCandles - 1)) : 1;
    const touchWeight = 1 + Math.min(2.5, (touches - 1) * 0.6);
    let rejectionBonus = 0;
    if (candles && candles.length > 0) {
      for (const p of c.pivots) {
        const candle = candles[p.index];
        if (!candle) continue;
        if (type === "support") {
          const rejected = candle.lowerWick > Math.max(candle.body * 0.5, candle.range * 0.2);
          if (rejected) rejectionBonus += 0.12;
        } else {
          const rejected = candle.upperWick > Math.max(candle.body * 0.5, candle.range * 0.2);
          if (rejected) rejectionBonus += 0.12;
        }
      }
      rejectionBonus = Math.min(0.8, rejectionBonus);
    }
    const strength = (touchWeight + rejectionBonus) * recency;
    return {
      price: avgPrice,
      touches,
      strength,
      lastIndex,
      indices: c.pivots.map((p) => p.index),
      type
    };
  });
}
function fmtRelativeLevel(price, min, max) {
  const range = Math.max(1e-4, max - min);
  const pct = clamp((price - min) / range * 100, 0, 100);
  return `Zona relativa ${formatNum(pct, 1)}% (escala visual)`;
}
function fmtLevel(price, min, max, isRelativeScale) {
  if (isRelativeScale) return fmtRelativeLevel(price, min, max);
  return formatNum(price, 4);
}
function detectRangeStructure(highs, lows, tolerance) {
  const recentHighs = highs.slice(-4);
  const recentLows = lows.slice(-4);
  if (recentHighs.length < 2 || recentLows.length < 2) {
    return { rangeDetected: false, detail: "Piv\xF4s insuficientes para confirmar range." };
  }
  const highMin = Math.min(...recentHighs.map((p) => p.price));
  const highMax = Math.max(...recentHighs.map((p) => p.price));
  const lowMin = Math.min(...recentLows.map((p) => p.price));
  const lowMax = Math.max(...recentLows.map((p) => p.price));
  const highsClustered = highMax - highMin <= tolerance * 1.4;
  const lowsClustered = lowMax - lowMin <= tolerance * 1.4;
  const rangeDetected = highsClustered && lowsClustered;
  if (rangeDetected) {
    return { rangeDetected: true, detail: `Topos e fundos equivalentes (${recentHighs.length} topos / ${recentLows.length} fundos) dentro de toler\xE2ncia din\xE2mica.` };
  }
  if (highsClustered) return { rangeDetected: false, detail: "Topos relativamente equivalentes, mas fundos n\xE3o confirmam caixa lateral." };
  if (lowsClustered) return { rangeDetected: false, detail: "Fundos relativamente equivalentes, mas topos n\xE3o confirmam caixa lateral." };
  return { rangeDetected: false, detail: "Sem caixa lateral clara." };
}
function classifyStructure(lastHigh, prevHigh, lastLow, prevLow, rangeDetected) {
  if (rangeDetected) return "RANGE";
  const hh = !!(lastHigh && prevHigh && lastHigh.price > prevHigh.price);
  const lh = !!(lastHigh && prevHigh && lastHigh.price < prevHigh.price);
  const hl = !!(lastLow && prevLow && lastLow.price > prevLow.price);
  const ll = !!(lastLow && prevLow && lastLow.price < prevLow.price);
  if (hh && hl || hh && !ll || hl && !lh) return "ALTA";
  if (lh && ll || ll && !hh || lh && !hl) return "BAIXA";
  if (hh && ll || lh && hl) return "RANGE";
  return "INDEFINIDO";
}
function analyzeStructure(candles, visual, options) {
  const evidences = [];
  const missing = [];
  const reasons = [];
  const isRelativeScale = options?.scale !== "axis-estimated";
  if (candles.length < 10) {
    return {
      support: null,
      resistance: null,
      supportLabel: "N/D",
      resistanceLabel: "N/D",
      pivots: [],
      structureLabel: "INDEFINIDO",
      rangeDetected: false,
      isRelativeScale,
      result: {
        id: "structure",
        name: "IA 06 \u2014 Estrutura de Mercado",
        role: "HH/HL/LH/LL, BOS/CHoCH e zonas de S/R",
        status: "blocked",
        direction: "WAIT",
        technicalConfidence: 0,
        dataQuality: 15,
        evidences,
        missing: ["Poucos candles para mapear estrutura de mercado."],
        justification: "Estrutura de mercado n\xE3o confi\xE1vel com menos de 10 candles.",
        meta: { isRelativeScale, structureLabel: "INDEFINIDO", rangeDetected: false }
      }
    };
  }
  const highsAll = candles.map((c) => c.high);
  const lowsAll = candles.map((c) => c.low);
  const closes = candles.map((c) => c.close);
  const minPrice = Math.min(...lowsAll);
  const maxPrice = Math.max(...highsAll);
  const priceRange = Math.max(1e-4, maxPrice - minPrice);
  const atrSeries = atr(highsAll, lowsAll, closes, 14);
  const atr14 = lastValue(atrSeries);
  const atrTol = atr14 !== null ? atr14 * 0.35 : 0;
  const pctTol = priceRange * 0.012;
  const tol = clamp(Math.max(pctTol, atrTol), priceRange * 6e-3, priceRange * 0.03);
  const pivots = findPivots(candles, 2, 2);
  const highs = pivots.filter((p) => p.type === "high");
  const lows = pivots.filter((p) => p.type === "low");
  const lastHigh = highs[highs.length - 1];
  const prevHigh = highs[highs.length - 2];
  const lastLow = lows[lows.length - 1];
  const prevLow = lows[lows.length - 2];
  let bullPoints = 0;
  let bearPoints = 0;
  if (lastHigh && prevHigh) {
    if (lastHigh.price > prevHigh.price + tol * 0.15) {
      bullPoints += 1;
      reasons.push("Higher High (HH) detectado.");
      evidences.push({ label: "Topo", value: "HH (topo mais alto)" });
    } else if (lastHigh.price < prevHigh.price - tol * 0.15) {
      bearPoints += 1;
      reasons.push("Lower High (LH) detectado.");
      evidences.push({ label: "Topo", value: "LH (topo mais baixo)" });
    } else {
      evidences.push({ label: "Topo", value: "Topos equivalentes (range)" });
    }
  } else {
    missing.push("Topos piv\xF4 insuficientes para classificar HH/LH.");
  }
  if (lastLow && prevLow) {
    if (lastLow.price > prevLow.price + tol * 0.15) {
      bullPoints += 1;
      reasons.push("Higher Low (HL) detectado.");
      evidences.push({ label: "Fundo", value: "HL (fundo mais alto)" });
    } else if (lastLow.price < prevLow.price - tol * 0.15) {
      bearPoints += 1;
      reasons.push("Lower Low (LL) detectado.");
      evidences.push({ label: "Fundo", value: "LL (fundo mais baixo)" });
    } else {
      evidences.push({ label: "Fundo", value: "Fundos equivalentes (range)" });
    }
  } else {
    missing.push("Fundos piv\xF4 insuficientes para classificar HL/LL.");
  }
  const rangeInfo = detectRangeStructure(highs, lows, tol);
  const boxRangeDetected = rangeInfo.rangeDetected;
  const structureLabel = classifyStructure(lastHigh, prevHigh, lastLow, prevLow, boxRangeDetected);
  const rangeDetected = boxRangeDetected;
  evidences.push({ label: "Estrutura", value: structureLabel });
  if (rangeDetected) {
    reasons.push(`Range/consolida\xE7\xE3o detectado: ${rangeInfo.detail}`);
    evidences.push({ label: "Range", value: "Sim (caixa lateral)" });
  } else {
    evidences.push({ label: "Range", value: "N\xE3o confirmado" });
    if (structureLabel === "RANGE") {
      reasons.push("Estrutura amb\xEDgua (topos/fundos mistos) sugere range poss\xEDvel, sem caixa lateral confirmada.");
    } else {
      reasons.push(rangeInfo.detail);
    }
  }
  const supportClusters = clusterPivots(lows, tol, "support", candles.length, candles);
  const resistanceClusters = clusterPivots(highs, tol, "resistance", candles.length, candles);
  const current = candles[candles.length - 1];
  const currentClose = current.close;
  const pickBestLevel = (clusters, side) => {
    if (clusters.length === 0) return null;
    const eligible = clusters.filter((c) => side === "below" ? c.price <= currentClose + tol * 0.3 : c.price >= currentClose - tol * 0.3);
    const pool = eligible.length > 0 ? eligible : clusters;
    const scored = pool.map((c) => {
      const distance = Math.abs(currentClose - c.price);
      const proximity = 1 - clamp(distance / Math.max(priceRange, 1e-4), 0, 1);
      const recency = candles.length > 1 ? c.lastIndex / Math.max(1, candles.length - 1) : 1;
      const score = c.strength * 0.55 + recency * 0.25 + proximity * 0.2;
      return { c, score, distance };
    });
    scored.sort((a, b) => b.score - a.score || a.distance - b.distance);
    return scored[0]?.c ?? null;
  };
  const bestSupport = pickBestLevel(supportClusters, "below");
  const bestResistance = pickBestLevel(resistanceClusters, "above");
  const support = bestSupport?.price ?? null;
  const resistance = bestResistance?.price ?? null;
  const supportLabel = support !== null ? fmtLevel(support, minPrice, maxPrice, isRelativeScale) : "N/D";
  const resistanceLabel = resistance !== null ? fmtLevel(resistance, minPrice, maxPrice, isRelativeScale) : "N/D";
  if (support !== null) {
    evidences.push({
      label: "Suporte (pivot)",
      value: supportLabel,
      detail: `Toques: ${bestSupport?.touches ?? 1}, for\xE7a: ${formatNum(bestSupport?.strength ?? 0, 2)}, rec\xEAncia: ${bestSupport?.lastIndex ?? 0}/${Math.max(0, candles.length - 1)}`
    });
  }
  if (resistance !== null) {
    evidences.push({
      label: "Resist\xEAncia (pivot)",
      value: resistanceLabel,
      detail: `Toques: ${bestResistance?.touches ?? 1}, for\xE7a: ${formatNum(bestResistance?.strength ?? 0, 2)}, rec\xEAncia: ${bestResistance?.lastIndex ?? 0}/${Math.max(0, candles.length - 1)}`
    });
  }
  if (support === null) missing.push("Suporte n\xE3o identificado com clareza.");
  if (resistance === null) missing.push("Resist\xEAncia n\xE3o identificada com clareza.");
  const lastClosed = candles[candles.length - 1];
  const lastIsForming = lastClosed.possiblyForming;
  const referenceCandles = lastIsForming ? candles.slice(0, -1) : candles;
  const refCandle = referenceCandles[referenceCandles.length - 1];
  const refClose = refCandle?.close;
  const minDisplacement = Math.max(tol * 0.35, atr14 !== null ? atr14 * 0.15 : 0, priceRange * 2e-3);
  if (refClose !== void 0 && refCandle && lastHigh && prevHigh) {
    const displacedAbove = refClose > lastHigh.price + minDisplacement;
    const bodyConfirmed = refCandle.close >= refCandle.open || refClose > lastHigh.price + minDisplacement * 0.5;
    if (displacedAbove && bodyConfirmed && lastLow && prevLow && lastLow.price > prevLow.price) {
      bullPoints += 1.5;
      reasons.push("Break of Structure (BOS) de alta validado: fechamento al\xE9m do topo anterior com deslocamento m\xEDnimo e fundos ascendentes.");
      evidences.push({ label: "BOS", value: "BOS de alta (confirmado por fechamento)" });
    } else if (refClose > lastHigh.price && displacedAbove === false) {
      reasons.push("Rompimento acima do topo anterior sem deslocamento m\xEDnimo suficiente (n\xE3o contado como BOS).");
      evidences.push({ label: "BOS", value: "Rompimento fraco (sem deslocamento m\xEDnimo)" });
    }
  }
  if (refClose !== void 0 && refCandle && lastLow && prevLow) {
    const displacedBelow = refClose < lastLow.price - minDisplacement;
    const bodyConfirmed = refCandle.close <= refCandle.open || refClose < lastLow.price - minDisplacement * 0.5;
    if (displacedBelow && bodyConfirmed && lastHigh && prevHigh && lastHigh.price < prevHigh.price) {
      bearPoints += 1.5;
      reasons.push("Break of Structure (BOS) de baixa validado: fechamento al\xE9m do fundo anterior com deslocamento m\xEDnimo e topos descendentes.");
      evidences.push({ label: "BOS", value: "BOS de baixa (confirmado por fechamento)" });
    } else if (refClose < lastLow.price && displacedBelow === false) {
      reasons.push("Rompimento abaixo do fundo anterior sem deslocamento m\xEDnimo suficiente (n\xE3o contado como BOS).");
      evidences.push({ label: "BOS", value: "Rompimento fraco (sem deslocamento m\xEDnimo)" });
    }
  }
  if (refClose !== void 0 && refCandle && lastHigh && lastLow && prevHigh && prevLow) {
    const wasBull = prevLow.price < lastLow.price && prevHigh.price <= lastHigh.price;
    const wasBear = prevHigh.price > lastHigh.price && prevLow.price >= lastLow.price;
    const brokeDown = refClose < prevLow.price - minDisplacement;
    const brokeUp = refClose > prevHigh.price + minDisplacement;
    if (wasBull && brokeDown) {
      bearPoints += 1.5;
      reasons.push("Change of Character (CHoCH) para baixa: fechamento al\xE9m do fundo estrutural anterior com deslocamento m\xEDnimo.");
      evidences.push({ label: "CHoCH", value: "CHoCH para baixa (confirmado por fechamento)" });
    }
    if (wasBear && brokeUp) {
      bullPoints += 1.5;
      reasons.push("Change of Character (CHoCH) para alta: fechamento al\xE9m do topo estrutural anterior com deslocamento m\xEDnimo.");
      evidences.push({ label: "CHoCH", value: "CHoCH para alta (confirmado por fechamento)" });
    }
    if (wasBull && refClose < prevLow.price && !brokeDown || wasBear && refClose > prevHigh.price && !brokeUp) {
      reasons.push("Poss\xEDvel CHoCH sem deslocamento m\xEDnimo suficiente: tratado como alerta, n\xE3o confirma\xE7\xE3o.");
    }
  }
  if (referenceCandles.length >= 3 && lastHigh) {
    const c = referenceCandles[referenceCandles.length - 1];
    const p = referenceCandles[referenceCandles.length - 2];
    if (p.high > lastHigh.price + minDisplacement * 0.3 && c.close < lastHigh.price) {
      bearPoints += 0.8;
      reasons.push("Poss\xEDvel falso rompimento acima da resist\xEAncia (fechou de volta abaixo).");
      evidences.push({ label: "Falso rompimento", value: "Acima da resist\xEAncia" });
    }
  }
  if (referenceCandles.length >= 3 && lastLow) {
    const c = referenceCandles[referenceCandles.length - 1];
    const p = referenceCandles[referenceCandles.length - 2];
    if (p.low < lastLow.price - minDisplacement * 0.3 && c.close > lastLow.price) {
      bullPoints += 0.8;
      reasons.push("Poss\xEDvel falso rompimento abaixo do suporte (fechou de volta acima).");
      evidences.push({ label: "Falso rompimento", value: "Abaixo do suporte" });
    }
  }
  const retestTolerance = Math.max(tol * 0.9, priceRange * 0.01);
  const scoreRetest = (level, side) => {
    const idx = referenceCandles.length - 1;
    if (idx < 1) return null;
    const c = referenceCandles[idx];
    const prevC = referenceCandles[idx - 1];
    const touched = Math.min(Math.abs(c.low - level), Math.abs(c.high - level), Math.abs(c.close - level)) <= retestTolerance || c.low <= level + retestTolerance && c.high >= level - retestTolerance;
    if (!touched) return null;
    const rejection = side === "support" ? c.lowerWick > c.body * 0.6 && c.close >= level - retestTolerance * 0.5 : c.upperWick > c.body * 0.6 && c.close <= level + retestTolerance * 0.5;
    const confirmation = side === "support" ? c.close > c.open && c.close >= prevC.close : c.close < c.open && c.close <= prevC.close;
    const closeBackInside = side === "support" ? c.close > level : c.close < level;
    let quality = 0;
    if (touched) quality += 35;
    if (rejection) quality += 35;
    if (confirmation) quality += 20;
    if (closeBackInside) quality += 10;
    quality = clamp(quality, 0, 100);
    const grade = quality >= 75 ? "A" : quality >= 55 ? "B" : "C";
    return { quality, grade, touched, rejection, confirmation, closeBackInside };
  };
  if (support !== null) {
    const r = scoreRetest(support, "support");
    if (r) {
      evidences.push({ label: "Reteste de suporte", value: `Qualidade ${r.quality}/100 (${r.grade})`, detail: `toque=${r.touched ? "sim" : "n\xE3o"} | rejei\xE7\xE3o=${r.rejection ? "sim" : "n\xE3o"} | confirma\xE7\xE3o=${r.confirmation ? "sim" : "n\xE3o"}` });
      if (r.quality >= 70) {
        bullPoints += 0.8;
        reasons.push("Reteste de suporte v\xE1lido (toque + rejei\xE7\xE3o + confirma\xE7\xE3o).");
      } else if (r.quality >= 50) {
        bullPoints += 0.35;
        reasons.push("Reteste de suporte moderado (confirma\xE7\xE3o parcial).");
      } else {
        reasons.push("Reteste de suporte fraco (sem confirma\xE7\xE3o suficiente) \u2014 peso reduzido.");
      }
    } else {
      const dist = Math.abs(currentClose - support) / Math.max(priceRange, 1e-4);
      if (dist < 0.03) {
        reasons.push("Pre\xE7o pr\xF3ximo ao suporte (poss\xEDvel regi\xE3o de rea\xE7\xE3o), sem reteste confirmado.");
        evidences.push({ label: "Proximidade do suporte", value: `${formatNum(dist * 100, 2)}% do range` });
      }
    }
  }
  if (resistance !== null) {
    const r = scoreRetest(resistance, "resistance");
    if (r) {
      evidences.push({ label: "Reteste de resist\xEAncia", value: `Qualidade ${r.quality}/100 (${r.grade})`, detail: `toque=${r.touched ? "sim" : "n\xE3o"} | rejei\xE7\xE3o=${r.rejection ? "sim" : "n\xE3o"} | confirma\xE7\xE3o=${r.confirmation ? "sim" : "n\xE3o"}` });
      if (r.quality >= 70) {
        bearPoints += 0.8;
        reasons.push("Reteste de resist\xEAncia v\xE1lido (toque + rejei\xE7\xE3o + confirma\xE7\xE3o).");
      } else if (r.quality >= 50) {
        bearPoints += 0.35;
        reasons.push("Reteste de resist\xEAncia moderado (confirma\xE7\xE3o parcial).");
      } else {
        reasons.push("Reteste de resist\xEAncia fraco (sem confirma\xE7\xE3o suficiente) \u2014 peso reduzido.");
      }
    } else {
      const dist = Math.abs(currentClose - resistance) / Math.max(priceRange, 1e-4);
      if (dist < 0.03) {
        reasons.push("Pre\xE7o pr\xF3ximo \xE0 resist\xEAncia (poss\xEDvel regi\xE3o de rea\xE7\xE3o), sem reteste confirmado.");
        evidences.push({ label: "Proximidade da resist\xEAncia", value: `${formatNum(dist * 100, 2)}% do range` });
      }
    }
  }
  if (lastIsForming) {
    reasons.push("\xDAltimo candle possivelmente em forma\xE7\xE3o: rompimentos n\xE3o foram tratados como confirma\xE7\xE3o definitiva.");
    missing.push("Confirma\xE7\xE3o do candle atual (poss\xEDvel candle em forma\xE7\xE3o).");
  }
  let mtfConflict = "unknown";
  if (options?.higherTFBias && options.higherTFBias !== "WAIT") {
    const localBias = bullPoints > bearPoints + 0.5 ? "CALL" : bearPoints > bullPoints + 0.5 ? "PUT" : "WAIT";
    if (localBias === "WAIT") {
      mtfConflict = "unknown";
      reasons.push(`MTF: vi\xE9s local indefinido vs ${options.higherTFBias} (${options.higherTFStructureLabel ?? "TF maior"}).`);
    } else if (localBias === options.higherTFBias) {
      mtfConflict = "aligned";
      bullPoints += localBias === "CALL" ? 0.3 : 0;
      bearPoints += localBias === "PUT" ? 0.3 : 0;
      reasons.push(`MTF alinhado: estrutura local e ${options.higherTFStructureLabel ?? "TF maior"} concordam (${options.higherTFBias}).`);
    } else {
      mtfConflict = "conflict";
      reasons.push(`Conflito MTF: estrutura local (${localBias}) diverge do ${options.higherTFStructureLabel ?? "TF maior"} (${options.higherTFBias}).`);
      evidences.push({ label: "Conflito MTF", value: `Local ${localBias} x TF maior ${options.higherTFBias}` });
      missing.push("Conflito multi-timeframe estrutural (M1 vs M5/maior) sem resolu\xE7\xE3o.");
    }
  } else {
    evidences.push({ label: "MTF estrutural", value: "N\xE3o dispon\xEDvel (an\xE1lise em timeframe \xFAnico)" });
  }
  if (visual) {
    const va = visual.emaAlignment;
    const vb = visual.bollingerVisual;
    const recognized = visual.indicators.filter((i) => i.status !== "NAO_IDENTIFICADO").length;
    evidences.push({ label: "Contexto visual de indicadores", value: `${recognized} indicador(es) reconhecido(s)` });
    if (va.priceAboveEma20 === true && va.priceAboveEma50 === true) {
      reasons.push("Visual: pre\xE7o sustentado acima das EMAs (contexto estrutural comprador).");
      bullPoints += 0.2;
    } else if (va.priceAboveEma20 === false && va.priceAboveEma50 === false) {
      reasons.push("Visual: pre\xE7o sustentado abaixo das EMAs (contexto estrutural vendedor).");
      bearPoints += 0.2;
    }
    if (vb.rejectionLower) {
      reasons.push("Visual: rejei\xE7\xE3o na banda inferior refor\xE7a zona de suporte/rea\xE7\xE3o.");
      bullPoints += 0.2;
    }
    if (vb.rejectionUpper) {
      reasons.push("Visual: rejei\xE7\xE3o na banda superior refor\xE7a zona de resist\xEAncia/rea\xE7\xE3o.");
      bearPoints += 0.2;
    }
  }
  if (rangeDetected) {
    reasons.push("Estrutura em RANGE: vi\xE9s direcional reduzido; priorizar limites da caixa e confirma\xE7\xE3o.");
  }
  const diff = Math.abs(bullPoints - bearPoints);
  let direction = "WAIT";
  if (rangeDetected && diff < 1.2) {
    direction = "WAIT";
    reasons.push("Range detectado sem rompimento confirmado: aguardar rea\xE7\xE3o em suporte/resist\xEAncia.");
  } else if (diff < 0.8) {
    direction = "WAIT";
    reasons.push("Estrutura sem vi\xE9s direcional claro.");
  } else if (bullPoints > bearPoints) {
    direction = "CALL";
  } else {
    direction = "PUT";
  }
  const dataQuality = clamp(Math.round((pivots.length >= 6 ? 90 : pivots.length >= 4 ? 72 : 48) - missing.length * 5 + (bestSupport && bestResistance ? 4 : 0)), 0, 100);
  const technicalConfidence = clamp(Math.round(44 + diff * 12 + (dataQuality - 50) * 0.15 - (rangeDetected ? 6 : 0) - (mtfConflict === "conflict" ? 8 : 0)), 0, 92);
  return {
    support,
    resistance,
    supportLabel,
    resistanceLabel,
    pivots,
    structureLabel,
    rangeDetected,
    isRelativeScale,
    result: {
      id: "structure",
      name: "IA 06 \u2014 Estrutura de Mercado",
      role: "Piv\xF4s, HH/HL/LH/LL, BOS/CHoCH e zonas de S/R",
      status: pivots.length < 3 ? "blocked" : "ok",
      direction,
      technicalConfidence,
      dataQuality,
      evidences,
      missing,
      justification: reasons.join(" "),
      meta: {
        bullPoints,
        bearPoints,
        pivotCount: pivots.length,
        support,
        resistance,
        supportLabel,
        resistanceLabel,
        isRelativeScale,
        structureLabel,
        rangeDetected,
        minDisplacement,
        atr14,
        tolerance: tol,
        mtfConflict,
        higherTFBias: options?.higherTFBias ?? null,
        supportCluster: bestSupport ? { touches: bestSupport.touches, strength: bestSupport.strength, lastIndex: bestSupport.lastIndex } : null,
        resistanceCluster: bestResistance ? { touches: bestResistance.touches, strength: bestResistance.strength, lastIndex: bestResistance.lastIndex } : null,
        visualContext: visual?.emaAlignment ?? null
      }
    }
  };
}

// src/lib/engine/regime.ts
var THRESHOLDS = {
  M1: {
    adxStrong: 24,
    adxWeak: 18,
    bwHigh: 3.2,
    bwLow: 0.75,
    slopeNormStrong: 0.055,
    slopeNormWeak: 0.02,
    slopeAbsStrong: 11e-4,
    slopeAbsWeak: 35e-5,
    atrPctHigh: 1.15,
    atrPctLow: 0.14,
    chopErWeak: 0.22,
    chopErBorderline: 0.28,
    chopAdxBorderline: 24,
    zExtreme: 2.2
  },
  M5: {
    adxStrong: 25,
    adxWeak: 20,
    bwHigh: 3.8,
    bwLow: 0.9,
    slopeNormStrong: 0.05,
    slopeNormWeak: 0.018,
    slopeAbsStrong: 12e-4,
    slopeAbsWeak: 4e-4,
    atrPctHigh: 1.4,
    atrPctLow: 0.18,
    chopErWeak: 0.2,
    chopErBorderline: 0.26,
    chopAdxBorderline: 25,
    zExtreme: 2.1
  },
  M15: {
    adxStrong: 27,
    adxWeak: 20,
    bwHigh: 4.2,
    bwLow: 1,
    slopeNormStrong: 0.045,
    slopeNormWeak: 0.015,
    slopeAbsStrong: 13e-4,
    slopeAbsWeak: 45e-5,
    atrPctHigh: 1.8,
    atrPctLow: 0.22,
    chopErWeak: 0.2,
    chopErBorderline: 0.25,
    chopAdxBorderline: 26,
    zExtreme: 2
  },
  DEFAULT: {
    adxStrong: 25,
    adxWeak: 20,
    bwHigh: 3.5,
    bwLow: 0.8,
    slopeNormStrong: 0.05,
    slopeNormWeak: 0.02,
    slopeAbsStrong: 12e-4,
    slopeAbsWeak: 4e-4,
    atrPctHigh: 1.2,
    atrPctLow: 0.15,
    chopErWeak: 0.2,
    chopErBorderline: 0.26,
    chopAdxBorderline: 25,
    zExtreme: 2.2
  }
};
function resolveTf(tf) {
  if (tf === "M1" || tf === "M5" || tf === "M15") return tf;
  return "DEFAULT";
}
function alternationCount(candles, lookback = 6) {
  const lastN = candles.slice(-Math.min(lookback, candles.length));
  let alternations = 0;
  for (let i = 1; i < lastN.length; i++) {
    const a = lastN[i - 1].color;
    const b = lastN[i].color;
    if (a === "green" && b === "red" || a === "red" && b === "green") alternations++;
  }
  return alternations;
}
function computeDirectionalEfficiency(closes, period) {
  if (closes.length < 2) return 0;
  const n = Math.min(period, closes.length - 1);
  const start = closes.length - 1 - n;
  const end = closes.length - 1;
  const net = Math.abs(closes[end] - closes[start]);
  let sumMoves = 0;
  for (let i = start + 1; i <= end; i++) {
    sumMoves += Math.abs(closes[i] - closes[i - 1]);
  }
  if (sumMoves === 0) return net === 0 ? 0 : 1;
  return net / sumMoves;
}
function classifyBasicRegime(params) {
  const { closes, highs, lows, candles, t } = params;
  const atrSeries = atr(highs, lows, closes, 14);
  const adxSeries = adx(highs, lows, closes, 14);
  const bbSeries = bollingerBands(closes, 20, 2);
  const ema20 = ema(closes, 20);
  const ema50 = ema(closes, 50);
  const atrPctSeries = atrPercent(atrSeries, closes);
  const atr14 = lastValue(atrSeries);
  const adx14 = lastValue(adxSeries);
  const bb = bbSeries[bbSeries.length - 1] ?? null;
  const ema20Last = lastValue(ema20);
  const ema50Last = lastValue(ema50);
  const linSlope = linearRegressionSlope(closes, Math.min(20, closes.length));
  const slopeNorm = normalizedSlope(closes, Math.min(20, closes.length));
  const atrPct = lastValue(atrPctSeries);
  const erTa = kaufmanEfficiencyRatio(closes, Math.min(10, Math.max(2, closes.length - 1)));
  const er = erTa ?? computeDirectionalEfficiency(closes, Math.min(10, Math.max(2, closes.length - 1)));
  const alternations = alternationCount(candles, 6);
  const recentRanges = candles.slice(-20).map((c) => c.range);
  const avgRange = recentRanges.length ? recentRanges.reduce((a, b) => a + b, 0) / recentRanges.length : 0;
  const lastRange = candles[candles.length - 1]?.range ?? 0;
  const relVol = avgRange > 0 ? lastRange / avgRange : 1;
  const bw = bb?.bandwidth ?? 0;
  const highVol = (bb ? bw > t.bwHigh : false) || relVol > 1.8 || atrPct !== null && atrPct > t.atrPctHigh;
  const lowVol = (bb ? bw < t.bwLow : false) || relVol < 0.45 || atrPct !== null && atrPct < t.atrPctLow;
  const adxStrong = adx14 !== null && adx14 >= t.adxStrong;
  const adxWeak = adx14 !== null && adx14 < t.adxWeak;
  const adxBorderline = adx14 !== null && adx14 >= t.adxWeak && adx14 < t.chopAdxBorderline;
  const emaAlignedBull = ema20Last !== null && ema50Last !== null && ema20Last > ema50Last;
  const emaAlignedBear = ema20Last !== null && ema50Last !== null && ema20Last < ema50Last;
  const slopeStrong = linSlope !== null && Math.abs(linSlope) > t.slopeAbsStrong || slopeNorm !== null && Math.abs(slopeNorm) > t.slopeNormStrong;
  const slopeWeak = linSlope !== null && Math.abs(linSlope) < t.slopeAbsWeak && (slopeNorm === null || Math.abs(slopeNorm) < t.slopeNormWeak);
  const chopStrong = er < t.chopErWeak && (adxWeak || adxBorderline) || alternations >= 4 && (adxWeak || adxBorderline) || er < t.chopErBorderline && adxWeak || adxBorderline && er < t.chopErBorderline && alternations >= 3;
  let label = "Transi\xE7\xE3o / indefinido";
  let avoid = false;
  if (highVol && !adxStrong) {
    label = "Mercado altamente vol\xE1til / inst\xE1vel";
    avoid = true;
  } else if (chopStrong) {
    label = "Mercado lateral/chop (alto ru\xEDdo)";
    avoid = true;
  } else if (lowVol && adxWeak) {
    label = "Mercado com baixa volatilidade / consolida\xE7\xE3o";
    avoid = true;
  } else if (adxStrong && (emaAlignedBull || emaAlignedBear) && slopeStrong) {
    label = emaAlignedBull ? "Tend\xEAncia forte de alta" : "Tend\xEAncia forte de baixa";
  } else if ((emaAlignedBull || emaAlignedBear) && !adxWeak) {
    label = emaAlignedBull ? "Tend\xEAncia fraca/moderada de alta" : "Tend\xEAncia fraca/moderada de baixa";
  } else if (adxWeak && slopeWeak) {
    label = "Mercado lateral";
    avoid = true;
  } else {
    label = "Regi\xE3o de transi\xE7\xE3o";
    avoid = true;
  }
  let directionHint2 = "WAIT";
  if (!avoid && !chopStrong) {
    if (emaAlignedBull && (linSlope ?? 0) > 0) directionHint2 = "CALL";
    else if (emaAlignedBear && (linSlope ?? 0) < 0) directionHint2 = "PUT";
  }
  return { label, avoid, chopStrong, highVol, lowVol, adx14, atr14, atrPct, bw, slopeNorm, linSlope, er, alternations, directionHint: directionHint2 };
}
function analyzeRegime(candles, options) {
  const evidences = [];
  const missing = [];
  const reasons = [];
  const tf = resolveTf(options?.timeframe);
  const t = THRESHOLDS[tf];
  const closes = candles.map((c) => c.close);
  const highs = candles.map((c) => c.high);
  const lows = candles.map((c) => c.low);
  const current = classifyBasicRegime({ closes, highs, lows, candles, t });
  const {
    label: regimeLabel,
    avoid,
    chopStrong,
    highVol,
    lowVol,
    adx14,
    atr14,
    atrPct,
    bw,
    slopeNorm,
    linSlope,
    er,
    alternations,
    directionHint: directionHint2
  } = current;
  const z20 = lastValue(zScore(closes, 20));
  const extremeZ = z20 !== null && Math.abs(z20) >= t.zExtreme;
  if (atr14 === null) missing.push("ATR 14 indispon\xEDvel.");
  if (adx14 === null) missing.push("ADX 14 indispon\xEDvel (pode exigir mais candles).");
  if (bw === 0) missing.push("Bandwidth de Bollinger indispon\xEDvel ou zero.");
  if (atr14 !== null) evidences.push({ label: "ATR 14", value: formatNum(atr14, 5) });
  if (atrPct !== null) evidences.push({ label: "ATR% (normalizado)", value: `${formatNum(atrPct, 4)}%` });
  if (adx14 !== null) evidences.push({ label: "ADX 14", value: formatNum(adx14, 2) });
  evidences.push({ label: "BB Bandwidth", value: formatNum(bw, 4) });
  if (slopeNorm !== null) evidences.push({ label: "Slope normalizado (20)", value: `${formatNum(slopeNorm, 5)}%/bar` });
  if (z20 !== null) evidences.push({ label: "Z-score pre\xE7o (20)", value: formatNum(z20, 3) });
  evidences.push({ label: "Efici\xEAncia direcional (ER)", value: `${formatNum(er * 100, 1)}%` });
  evidences.push({ label: "Altern\xE2ncias (6)", value: String(alternations) });
  evidences.push({ label: "Timeframe (regime)", value: options?.timeframe ?? "UNKNOWN" });
  let microTrendInMacroRange = false;
  let microTrendDirection = "WAIT";
  let macroRegimeLabel = regimeLabel;
  if (candles.length >= 28) {
    const microSlice = candles.slice(-12);
    const macroSlice = candles.slice(-Math.min(40, candles.length));
    const micro = classifyBasicRegime({
      closes: microSlice.map((c) => c.close),
      highs: microSlice.map((c) => c.high),
      lows: microSlice.map((c) => c.low),
      candles: microSlice,
      t
    });
    const macro = classifyBasicRegime({
      closes: macroSlice.map((c) => c.close),
      highs: macroSlice.map((c) => c.high),
      lows: macroSlice.map((c) => c.low),
      candles: macroSlice,
      t
    });
    macroRegimeLabel = macro.label;
    const macroLateral = /lateral|chop|consolida/i.test(macro.label) || macro.avoid && !/tendência forte/i.test(macro.label);
    const microTrending = /tendência/i.test(micro.label) && !/transição/i.test(micro.label);
    microTrendInMacroRange = macroLateral && microTrending;
    microTrendDirection = micro.directionHint;
    if (microTrendInMacroRange) {
      reasons.push(`Microtend\xEAncia em macro lateral detectada: macro="${macro.label}" | micro="${micro.label}". Scalping apenas com cautela.`);
      evidences.push({ label: "Micro vs Macro", value: `Micro ${micro.label} dentro de macro ${macro.label}` });
    }
  }
  let regimeTransition = "STABLE";
  let previousRegimeLabel = regimeLabel;
  if (candles.length >= 30) {
    const prevSlice = candles.slice(0, -8);
    if (prevSlice.length >= 20) {
      const prev = classifyBasicRegime({
        closes: prevSlice.map((c) => c.close),
        highs: prevSlice.map((c) => c.high),
        lows: prevSlice.map((c) => c.low),
        candles: prevSlice,
        t
      });
      previousRegimeLabel = prev.label;
      if (prev.label !== regimeLabel) {
        regimeTransition = `${prev.label} -> ${regimeLabel}`;
        reasons.push(`Transi\xE7\xE3o de regime detectada: ${regimeTransition}.`);
      } else {
        regimeTransition = "STABLE";
      }
    }
  }
  evidences.push({ label: "Regime anterior", value: previousRegimeLabel });
  evidences.push({ label: "Transi\xE7\xE3o de regime", value: regimeTransition });
  let regimeLabelFinal = regimeLabel;
  let avoidFinal = avoid;
  let avoidReason = "";
  if (highVol && !/tendência forte/i.test(regimeLabel)) {
    avoidReason = "Volatilidade alta sem tend\xEAncia clara (risco de ru\xEDdo).";
  } else if (chopStrong) {
    avoidReason = "Chop/lateral forte: baixa efici\xEAncia direcional e/ou altern\xE2ncia alta (evitar entradas agressivas).";
  } else if (lowVol && (adx14 === null || adx14 < t.adxWeak)) {
    avoidReason = "Baixa volatilidade e baixa for\xE7a direcional (consolida\xE7\xE3o).";
  } else if (adx14 !== null && adx14 < t.adxWeak && (slopeNorm === null || Math.abs(slopeNorm) < t.slopeNormWeak)) {
    avoidReason = "Mercado lateral sem dire\xE7\xE3o definida.";
  } else if (avoid) {
    avoidReason = "Condi\xE7\xE3o de transi\xE7\xE3o: sinais tendem a ter baixa confiabilidade.";
  }
  if (microTrendInMacroRange) {
    avoidFinal = true;
    avoidReason = avoidReason || "Microtend\xEAncia em macro lateral: operar s\xF3 com conflu\xEAncia excepcional e confirma\xE7\xE3o.";
  }
  const erChopPressure = er < t.chopErBorderline && (adx14 !== null && adx14 < t.chopAdxBorderline);
  if (erChopPressure && !/tendência forte/i.test(regimeLabelFinal)) {
    avoidFinal = true;
    if (!avoidReason) avoidReason = "Efici\xEAncia direcional baixa com ADX borderline: contexto de chop/ru\xEDdo.";
    if (!/chop|lateral/i.test(regimeLabelFinal)) {
      regimeLabelFinal = "Mercado lateral/chop (baixo ER)";
    }
  }
  reasons.push(`Regime identificado: ${regimeLabelFinal}.`);
  if (highVol) reasons.push("Volatilidade relativa elevada.");
  if (lowVol) reasons.push("Volatilidade relativa comprimida.");
  if (adx14 !== null) reasons.push(adx14 >= t.adxStrong ? "ADX indica for\xE7a direcional." : adx14 < t.adxWeak ? "ADX baixo indica falta de for\xE7a direcional." : "ADX em zona intermedi\xE1ria.");
  if (linSlope !== null) reasons.push(`Inclina\xE7\xE3o linear (20 candles): ${formatNum(linSlope, 6)}.`);
  if (slopeNorm !== null) reasons.push(`Slope normalizado (20): ${formatNum(slopeNorm, 5)}%/bar.`);
  if (atrPct !== null) reasons.push(`ATR%: ${formatNum(atrPct, 4)}%.`);
  if (z20 !== null) reasons.push(`Z-score pre\xE7o (20): ${formatNum(z20, 3)}.`);
  if (er < t.chopErBorderline) reasons.push(`Efici\xEAncia direcional baixa (${formatNum(er * 100, 1)}%).`);
  if (alternations >= 3) reasons.push(`Altern\xE2ncia alta nos \xFAltimos candles (${alternations}).`);
  if (extremeZ) reasons.push(`Z-score extremo (${formatNum(z20, 2)}) indica poss\xEDvel estiramento/mean reversion.`);
  if (avoidFinal) reasons.push(`Condi\xE7\xE3o de cautela: ${avoidReason}`);
  evidences.push({ label: "Regime", value: regimeLabelFinal });
  evidences.push({ label: "Evitar opera\xE7\xE3o", value: avoidFinal ? "Sim" : "N\xE3o" });
  if (avoidFinal) evidences.push({ label: "Motivo de cautela", value: avoidReason });
  let direction = "WAIT";
  if (!avoidFinal && !chopStrong) {
    direction = directionHint2;
  }
  const dataQuality = clamp(Math.round((candles.length >= 40 ? 95 : candles.length >= 25 ? 70 : 40) - missing.length * 10), 0, 100);
  const chopPenalty = chopStrong ? 18 : er < t.chopErBorderline ? 10 : 0;
  const technicalConfidence = clamp(Math.round((avoidFinal ? 34 : 56) + (adx14 ? Math.min(adx14, 40) : 0) * 0.55 - (extremeZ ? 5 : 0) - chopPenalty), 0, 90);
  const avoidNoTrade = avoidFinal && (chopStrong || /lateral|chop|consolidação|baixa volatilidade/i.test(regimeLabelFinal));
  return {
    atr14,
    adx14,
    result: {
      id: "regime",
      name: "IA 07 - Regime de Mercado",
      role: "Classifica\xE7\xE3o de tend\xEAncia/volatilidade e filtro de condi\xE7\xF5es ruins",
      status: candles.length < 20 ? "blocked" : "ok",
      direction,
      technicalConfidence,
      dataQuality,
      evidences,
      missing,
      justification: reasons.join(" "),
      meta: {
        regimeLabel: regimeLabelFinal,
        previousRegimeLabel,
        regimeTransition,
        avoid: avoidFinal,
        avoidReason,
        avoidNoTrade,
        tradePermission: avoidFinal ? microTrendInMacroRange ? "CAUTELA_EXTREMA" : "BLOQUEAR_AGRESSIVO" : "PERMITIR_COM_CONFIRMACAO",
        highVol,
        lowVol,
        adx14,
        atr14,
        atrPct,
        bw,
        linSlope,
        slopeNorm,
        priceZScore: z20,
        efficiency: er,
        directionalEfficiency: er,
        alternations,
        chopStrong: chopStrong || erChopPressure,
        extremeZ,
        timeframe: options?.timeframe ?? "UNKNOWN",
        thresholds: t,
        microTrendInMacroRange,
        microTrendDirection,
        macroRegimeLabel
      }
    }
  };
}

// src/lib/engine/ml.ts
var DEFAULT_ML_POLICY = {
  minSamplesTotal: 120,
  minSamplesPerClass: 30,
  minSamplesPerRegime: 15,
  minWalkForwardWindows: 2,
  maxDriftScoreForUse: 70,
  minCalibrationImprovement: 0
};
var MODEL_STORAGE_KEY = "nexus-trader-ml-model-v2";
var DATASET_STORAGE_KEY = "nexus-trader-ml-dataset-v2";
var LEGACY_MODEL_STORAGE_KEY = "nexus-trader-ml-model-v1";
var LEGACY_DATASET_STORAGE_KEY = "nexus-trader-ml-dataset-v1";
var FEATURE_NAMES_V1 = [
  "close_minus_ema20",
  "ema20_minus_ema50",
  "ema20_slope",
  "rsi14_norm",
  "rsi14_delta",
  "bb_percent_b",
  "bb_bandwidth",
  "body_pct",
  "upper_wick_pct",
  "lower_wick_pct",
  "return_1",
  "return_3",
  "atr_norm",
  "range_norm",
  "trend_slope_20"
];
var FEATURE_NAMES_V2 = [
  ...FEATURE_NAMES_V1,
  // 20.2
  "adx_norm",
  "atr_pct_norm",
  "efficiency_ratio",
  "dist_support_norm",
  "dist_resistance_norm",
  "rr_ratio_norm",
  "conflict_score",
  "confluence_family_score",
  "regime_trend_flag",
  "regime_chop_flag"
];
function sigmoid(z) {
  if (z > 30) return 1;
  if (z < -30) return 0;
  return 1 / (1 + Math.exp(-z));
}
function dot(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += (a[i] ?? 0) * (b[i] ?? 0);
  return s;
}
function safeNum(v, fallback = 0) {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}
function clip(v, min, max) {
  return Math.max(min, Math.min(max, v));
}
function hasStorage() {
  return typeof localStorage !== "undefined";
}
function meanArr(values) {
  if (values.length === 0) return 0;
  return values.reduce((a, b) => a + b, 0) / values.length;
}
function inferRegimeLabel(adx14, er, atrPct) {
  if (adx14 !== null && adx14 < 18 && (er === null || er < 0.25)) return "LATERAL_CHOP";
  if (adx14 !== null && adx14 >= 25) return "TENDENCIA";
  if (atrPct !== null && atrPct > 1.2) return "VOLATIL_ALTA";
  return "TRANSICAO";
}
function extractFeatures(candles, context = {}, schema = "v2") {
  if (candles.length < 60) return null;
  const closes = candles.map((c2) => c2.close);
  const highs = candles.map((c2) => c2.high);
  const lows = candles.map((c2) => c2.low);
  const ema20Arr = ema(closes, 20);
  const ema50Arr = ema(closes, 50);
  const rsi14Arr = rsi(closes, 14);
  const bbArr = bollingerBands(closes, 20, 2);
  const atr14Arr = atr(highs, lows, closes, 14);
  const i = candles.length - 1;
  const c = candles[i];
  const prev = candles[i - 1];
  const prev3 = candles[i - 3];
  const e20 = ema20Arr[i];
  const e50 = ema50Arr[i];
  const e20prev = ema20Arr[i - 1];
  const r = rsi14Arr[i];
  const rPrev = rsi14Arr[i - 1];
  const b = bbArr[i];
  const a = atr14Arr[i];
  const slope20 = linearRegressionSlope(closes, 20);
  if (e20 == null || e50 == null || e20prev == null || r == null || rPrev == null || !b || a == null || !prev || !prev3 || slope20 == null) {
    return null;
  }
  const range = Math.max(c.range, 1e-4);
  const atrNorm = a / Math.max(Math.abs(c.close), 1e-4);
  const base = [
    clip((c.close - e20) / Math.max(Math.abs(e20), 1e-4), -0.2, 0.2),
    clip((e20 - e50) / Math.max(Math.abs(e50), 1e-4), -0.2, 0.2),
    clip((e20 - e20prev) / Math.max(Math.abs(e20prev), 1e-4), -0.05, 0.05),
    clip((r - 50) / 50, -1, 1),
    clip((r - rPrev) / 50, -1, 1),
    clip(b.percentB, -1.5, 2.5),
    clip(b.bandwidth / 10, -2, 2),
    clip(c.body / range, 0, 1),
    clip(c.upperWick / range, 0, 1),
    clip(c.lowerWick / range, 0, 1),
    clip((c.close - prev.close) / Math.max(Math.abs(prev.close), 1e-4), -0.1, 0.1),
    clip((c.close - prev3.close) / Math.max(Math.abs(prev3.close), 1e-4), -0.2, 0.2),
    clip(atrNorm, 0, 0.1),
    clip(range / Math.max(Math.abs(c.close), 1e-4), 0, 0.1),
    clip(slope20 / Math.max(Math.abs(c.close), 1e-4), -0.05, 0.05)
  ];
  if (schema === "v1") {
    if (base.some((v) => !Number.isFinite(v))) return null;
    return { features: base };
  }
  const adxArr = adx(highs, lows, closes, 14);
  const adx14 = context.adx14 ?? adxArr[i] ?? null;
  const atrPctArr = atrPercent(atr14Arr, closes);
  const atrPctVal = context.atrPct ?? atrPctArr[i] ?? atrNorm * 100;
  const er = context.efficiencyRatio ?? kaufmanEfficiencyRatio(closes, 10) ?? null;
  const support = context.support ?? null;
  const resistance = context.resistance ?? null;
  const distSupportNorm = support !== null && Number.isFinite(support) ? clip((c.close - support) / Math.max(Math.abs(c.close), 1e-4), -0.2, 0.2) : 0;
  const distResistanceNorm = resistance !== null && Number.isFinite(resistance) ? clip((resistance - c.close) / Math.max(Math.abs(c.close), 1e-4), -0.2, 0.2) : 0;
  const rr = context.rrRatio ?? null;
  const rrNorm = rr === null ? 0 : clip((rr - 1) / 2, -1, 2);
  const conflictScore = clip(safeNum(context.conflictScore, 0), 0, 1);
  const confluenceFamilyScore = clip(safeNum(context.confluenceFamilyScore, 0), -1, 1);
  const regimeLabel = context.regimeLabel ?? inferRegimeLabel(adx14, er, atrPctVal);
  const regimeTrendFlag = /tend|alta|baixa|bull|bear/i.test(regimeLabel) && !/chop|lateral|range/i.test(regimeLabel) ? c.close >= (e20 ?? c.close) ? 1 : -1 : 0;
  const regimeChopFlag = context.regimeChop ?? /chop|lateral|range|consolida/i.test(regimeLabel) ? 1 : 0;
  const v2 = [
    ...base,
    clip(safeNum(adx14, 20) / 100, 0, 1),
    clip(safeNum(atrPctVal, 0) / 5, 0, 1),
    clip(safeNum(er, 0), 0, 1),
    distSupportNorm,
    distResistanceNorm,
    rrNorm,
    conflictScore,
    confluenceFamilyScore,
    regimeTrendFlag,
    regimeChopFlag
  ];
  if (v2.some((v) => !Number.isFinite(v))) return null;
  return {
    features: v2,
    meta: {
      adx14: safeNum(adx14, 0),
      atrPct: safeNum(atrPctVal, 0),
      efficiencyRatio: safeNum(er, 0),
      rrRatio: safeNum(rr, 0),
      conflictScore,
      confluenceFamilyScore,
      regimeTrendFlag,
      regimeChopFlag
    }
  };
}
function predictProbabilityRaw(weights, features) {
  const x = [1, ...features];
  return sigmoid(dot(weights, x));
}
function applyCalibration(p, cal) {
  if (!cal) return p;
  const eps = 1e-6;
  const logit = Math.log(Math.min(1 - eps, Math.max(eps, p)) / (1 - Math.min(1 - eps, Math.max(eps, p))));
  return sigmoid(cal.a * logit + cal.b);
}
function detectDrift(model, recentSamples) {
  if (!model?.trainingStats || recentSamples.length < 20) {
    return { status: "insufficient", score: 0, details: ["Amostras recentes insuficientes para drift."], comparedSamples: recentSamples.length };
  }
  const stats = model.trainingStats;
  const n = Math.min(stats.mean.length, recentSamples[0].features.length);
  let accum = 0;
  let counted = 0;
  const details = [];
  for (let i = 0; i < n; i++) {
    const recentMean = meanArr(recentSamples.map((s) => s.features[i] ?? 0));
    const baseStd = stats.std[i] || 1e-6;
    const z = Math.abs((recentMean - stats.mean[i]) / baseStd);
    accum += z;
    counted++;
    if (z >= 2) {
      const name = model.featureNames[i] ?? `f${i}`;
      details.push(`${name}: z=${formatNum(z, 2)}`);
    }
  }
  const avgZ = counted > 0 ? accum / counted : 0;
  const score = clamp(Math.round(avgZ * 35), 0, 100);
  const status = score >= 70 ? "high" : score >= 40 ? "warning" : "ok";
  if (details.length === 0) details.push("Sem drift relevante por feature.");
  return { status, score, details: details.slice(0, 8), comparedSamples: recentSamples.length };
}
function predictEnsemble(model, features) {
  if (model.ensembleWeights && model.ensembleWeights.length > 0) {
    const probs = model.ensembleWeights.map((w) => predictProbabilityRaw(w, features));
    return probs.reduce((a, b) => a + b, 0) / probs.length;
  }
  return predictProbabilityRaw(model.weights, features);
}
function loadModel() {
  try {
    if (!hasStorage()) return null;
    const raw = localStorage.getItem(MODEL_STORAGE_KEY) || localStorage.getItem(LEGACY_MODEL_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed?.weights)) return null;
    if (parsed.version !== 2) {
      return {
        type: "logistic_regression",
        version: 2,
        featureSchema: Array.isArray(parsed.featureNames) && parsed.featureNames.length === FEATURE_NAMES_V2.length ? "v2" : "v1",
        featureNames: Array.isArray(parsed.featureNames) ? parsed.featureNames : FEATURE_NAMES_V1,
        weights: parsed.weights,
        trainedAt: parsed.trainedAt || (/* @__PURE__ */ new Date()).toISOString(),
        datasetSize: parsed.datasetSize || 0,
        trainSize: parsed.trainSize || 0,
        validationSize: parsed.validationSize || 0,
        testSize: parsed.testSize || 0,
        metrics: parsed.metrics || null,
        calibration: null,
        walkForward: [],
        trainingStats: void 0,
        minCriteria: { passed: false, reasons: ["Modelo legado sem crit\xE9rios m\xEDnimos v2."] },
        notes: [...parsed.notes || [], "Modelo legado migrado para leitura; retreinar recomendado."]
      };
    }
    return parsed;
  } catch {
    return null;
  }
}
function loadDataset() {
  try {
    if (!hasStorage()) return [];
    const raw = localStorage.getItem(DATASET_STORAGE_KEY) || localStorage.getItem(LEGACY_DATASET_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((s) => ({
      ...s,
      marketType: s.marketType ?? "unknown",
      source: s.source ?? "unknown",
      featureSchema: s.featureSchema ?? ((s.features?.length ?? 0) >= FEATURE_NAMES_V2.length ? "v2" : "v1")
    }));
  } catch {
    return [];
  }
}
function topContributions(model, features, topN = 6) {
  const names = model.featureNames || FEATURE_NAMES_V2;
  const weights = model.weights || [];
  const items = [];
  for (let i = 0; i < Math.min(features.length, names.length); i++) {
    const value = features[i] ?? 0;
    const weight = weights[i + 1] ?? 0;
    const contribution = weight * value;
    items.push({
      name: names[i],
      value,
      weight,
      contribution,
      direction: contribution > 5e-4 ? "CALL" : contribution < -5e-4 ? "PUT" : "NEUTRAL"
    });
  }
  return items.sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution)).slice(0, topN);
}
function featureVectorForModel(model, candles, context) {
  const schema = model.featureSchema || (model.featureNames?.length === FEATURE_NAMES_V2.length ? "v2" : "v1");
  const fv = extractFeatures(candles, context, schema);
  if (!fv) return null;
  const expected = (model.weights?.length ?? fv.features.length + 1) - 1;
  if (expected === fv.features.length) return fv;
  if (expected > fv.features.length) {
    return { ...fv, features: [...fv.features, ...Array(expected - fv.features.length).fill(0)] };
  }
  return { ...fv, features: fv.features.slice(0, expected) };
}
function predictionFromModel(model, features) {
  const pUpRaw = clamp(predictEnsemble(model, features), 1e-6, 0.999999);
  const canCalibrate = !!(model.calibration && (model.calibration.improved || (model.calibration.brierAfter ?? 1) <= (model.calibration.brierBefore ?? 1)));
  const pUp = canCalibrate ? clamp(applyCalibration(pUpRaw, model.calibration), 1e-6, 0.999999) : pUpRaw;
  return { pUpRaw, pUp, calibrated: canCalibrate };
}
function analyzeML(candles, context = {}) {
  const evidences = [];
  const missing = [];
  const reasons = [];
  const fv = extractFeatures(candles, context, "v2");
  if (!fv) {
    return {
      probability: null,
      id: "ml",
      name: "IA 08 - ML Estat\xEDstico",
      role: "Classificador estat\xEDstico (regress\xE3o log\xEDstica / calibra\xE7\xE3o / walk-forward)",
      status: "blocked",
      direction: "WAIT",
      technicalConfidence: 0,
      dataQuality: 15,
      evidences,
      missing: ["N\xE3o foi poss\xEDvel extrair features suficientes (m\xEDnimo ~60 candles com indicadores v\xE1lidos)."],
      justification: "Features insuficientes para classifica\xE7\xE3o estat\xEDstica.",
      meta: { trained: false, featureSchema: "v2", featureNames: FEATURE_NAMES_V2 }
    };
  }
  evidences.push({ label: "Features extra\xEDdas", value: `${fv.features.length} (${"v2"})` });
  evidences.push({ label: "Modelo", value: "Regress\xE3o Log\xEDstica (JS puro) + calibra\xE7\xE3o Platt" });
  const model = loadModel();
  if (!model) {
    reasons.push("Nenhum modelo treinado foi encontrado no ambiente local.");
    reasons.push("Pol\xEDtica: s\xF3 usar dados reais rotulados (OHLC/resultado real), separados por ativo/timeframe/OTC-real.");
    reasons.push("Enquanto n\xE3o houver treino v\xE1lido, nenhuma probabilidade estat\xEDstica calibrada ser\xE1 emitida.");
    evidences.push({ label: "Estado do modelo", value: "N\xC3O TREINADO" });
    missing.push("Modelo n\xE3o treinado (sem dados hist\xF3ricos rotulados suficientes).");
    return {
      probability: null,
      id: "ml",
      name: "IA 08 - ML Estat\xEDstico",
      role: "Classificador estat\xEDstico (regress\xE3o log\xEDstica / calibra\xE7\xE3o / walk-forward)",
      status: "not_trained",
      direction: "WAIT",
      technicalConfidence: 0,
      dataQuality: clamp(Math.round(candles.length / 80 * 100), 0, 100),
      evidences,
      missing,
      justification: reasons.join(" "),
      meta: { trained: false, featureSchema: "v2", featureNames: FEATURE_NAMES_V2, policy: DEFAULT_ML_POLICY }
    };
  }
  const criteria = model.minCriteria ?? { passed: model.datasetSize >= DEFAULT_ML_POLICY.minSamplesTotal, reasons: [] };
  const dataset = loadDataset();
  const recent = dataset.slice(-Math.min(120, dataset.length));
  const drift = detectDrift(model, recent);
  const driftBlocks = drift.status === "high" && drift.comparedSamples >= 20;
  if (!criteria.passed) {
    evidences.push({ label: "Estado do modelo", value: "INSUFICIENTE (crit\xE9rios m\xEDnimos)" });
    missing.push(...criteria.reasons.length ? criteria.reasons : ["Crit\xE9rios m\xEDnimos n\xE3o atendidos."]);
    return {
      probability: null,
      id: "ml",
      name: "IA 08 - ML Estat\xEDstico",
      role: "Classificador estat\xEDstico (regress\xE3o log\xEDstica / calibra\xE7\xE3o / walk-forward)",
      status: "not_trained",
      direction: "WAIT",
      technicalConfidence: 0,
      dataQuality: clamp(Math.round(candles.length / 80 * 100), 0, 100),
      evidences,
      missing,
      justification: `Modelo existente, mas crit\xE9rios m\xEDnimos n\xE3o atendidos. ${criteria.reasons.join(" ")}`,
      meta: { trained: true, readyForProduction: false, criteria, drift, featureSchema: model.featureSchema, modelVersion: model.version }
    };
  }
  const modelFv = featureVectorForModel(model, candles, context) || fv;
  const { pUpRaw, pUp, calibrated } = predictionFromModel(model, modelFv.features);
  const pDown = 1 - pUp;
  const direction = pUp >= 0.55 ? "CALL" : pDown >= 0.55 ? "PUT" : "WAIT";
  const probability = Math.max(pUp, pDown);
  const contributions = topContributions(model, modelFv.features, 6);
  evidences.push({ label: "Estado do modelo", value: driftBlocks ? "DRIFT ALTO (probabilidade bloqueada)" : "TREINADO (local)" });
  evidences.push({ label: "Schema de features", value: model.featureSchema });
  evidences.push({ label: "Prob. alta (CALL)", value: `${formatNum(pUp * 100, 2)}%${calibrated ? " (calibrada)" : " (bruta)"}` });
  evidences.push({ label: "Prob. baixa (PUT)", value: `${formatNum(pDown * 100, 2)}%${calibrated ? " (calibrada)" : " (bruta)"}` });
  evidences.push({ label: "Amostras treino/val/teste", value: `${model.trainSize}/${model.validationSize}/${model.testSize}` });
  if (model.metrics?.accuracy != null) evidences.push({ label: "Acur\xE1cia (teste)", value: `${formatNum(model.metrics.accuracy * 100, 2)}%` });
  if (model.metrics?.brierScore != null) evidences.push({ label: "Brier (teste)", value: formatNum(model.metrics.brierScore, 4) });
  if (model.metrics?.logLoss != null) evidences.push({ label: "LogLoss (teste)", value: formatNum(model.metrics.logLoss, 4) });
  evidences.push({ label: "Calibra\xE7\xE3o", value: calibrated ? `Platt ativa (A=${formatNum(model.calibration?.a ?? 0, 3)}, B=${formatNum(model.calibration?.b ?? 0, 3)})` : "N\xE3o aplicada/sem melhora" });
  evidences.push({ label: "Drift", value: `${drift.status} (${drift.score}/100)` });
  if (model.walkForward?.length) evidences.push({ label: "Walk-forward", value: `${model.walkForward.length} janela(s)` });
  if (model.selectedBy) evidences.push({ label: "Modelo selecionado", value: model.selectedBy });
  for (const c of contributions.slice(0, 4)) {
    evidences.push({ label: `Contribui\xE7\xE3o ${c.name}`, value: `${c.direction} (${formatNum(c.contribution, 4)})`, detail: `peso=${formatNum(c.weight, 4)} valor=${formatNum(c.value, 4)}` });
  }
  reasons.push(`Modelo local ${model.type} treinado em ${model.datasetSize} amostras (split cronol\xF3gico).`);
  reasons.push(`Probabilidade estimada (bruta): CALL ${formatNum(pUpRaw * 100, 2)}% / PUT ${formatNum((1 - pUpRaw) * 100, 2)}%.`);
  reasons.push(calibrated ? `Probabilidade calibrada (Platt): CALL ${formatNum(pUp * 100, 2)}% / PUT ${formatNum(pDown * 100, 2)}%.` : "Calibra\xE7\xE3o indispon\xEDvel ou sem melhora; usando probabilidade bruta apenas internamente.");
  if (drift.status !== "ok") reasons.push(`Drift ${drift.status} (score ${drift.score}/100): ${drift.details.slice(0, 2).join(" | ")}`);
  if (direction === "WAIT") reasons.push("Probabilidade abaixo do limiar m\xEDnimo de decis\xE3o (55%) - sa\xEDda WAIT.");
  reasons.push("Esta probabilidade \xE9 estat\xEDstica do modelo local e depende da qualidade/representatividade dos dados de treino.");
  const readyForProduction = criteria.passed && calibrated && !driftBlocks && model.testSize >= 20;
  const status = driftBlocks ? "blocked" : "ok";
  if (driftBlocks) {
    missing.push("Drift alto detectado: probabilidade bloqueada at\xE9 retreino/revalida\xE7\xE3o.");
  }
  if (!calibrated) {
    missing.push("Calibra\xE7\xE3o n\xE3o validada: probabilidade calibrada n\xE3o dispon\xEDvel para exibi\xE7\xE3o.");
  }
  return {
    probability: readyForProduction ? probability : null,
    id: "ml",
    name: "IA 08 - ML Estat\xEDstico",
    role: "Classificador estat\xEDstico (regress\xE3o log\xEDstica / calibra\xE7\xE3o / walk-forward)",
    status,
    direction: driftBlocks ? "WAIT" : direction,
    technicalConfidence: readyForProduction ? clamp(Math.round(probability * 100), 0, 95) : 0,
    dataQuality: clamp(Math.round(candles.length / 80 * 100), 0, 100),
    evidences,
    missing,
    justification: reasons.join(" "),
    meta: {
      trained: true,
      pUp,
      pDown,
      pUpRaw,
      calibrated,
      readyForProduction,
      criteria,
      drift,
      featureSchema: model.featureSchema,
      featureNames: model.featureNames,
      topContributions: contributions,
      trainedAt: model.trainedAt,
      metrics: model.metrics,
      walkForward: model.walkForward,
      calibration: model.calibration,
      selectedBy: model.selectedBy,
      modelType: model.type,
      modelVersion: model.version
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
function getMeta(meta) {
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
  const dataIntegrityMeta = getMeta(dataIntegritySpec?.meta);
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
  const regimeMeta = getMeta(regime?.meta);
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
  const structureMeta = getMeta(structure?.meta);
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
  const trendMetaEarly = getMeta(trend?.meta);
  const trendRegimePenaltyFromTrend = typeof trendMetaEarly?.regimePenaltyFactor === "number" ? trendMetaEarly.regimePenaltyFactor : null;
  const isRegimeChoppyOrRange = regimeChopStrong || regimeAvoid || regimeIsRangeOrChop;
  const trendPenaltyFactor = regimeChopStrong ? Math.min(0.45, trendRegimePenaltyFromTrend ?? 0.45) : isRegimeChoppyOrRange ? Math.min(0.65, trendRegimePenaltyFromTrend ?? 0.65) : 1;
  const paMetaEarly = getMeta(pa?.meta);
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
  const trendMeta = getMeta(trend?.meta);
  const momMeta = getMeta(momentum?.meta);
  const bbMeta = getMeta(boll?.meta);
  const paMeta = getMeta(pa?.meta);
  const masterMeta = getMeta(masterSpec?.meta);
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
  const nextMeta = getMeta(nextCandleSpec?.meta);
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
    const confirmationMetaEarly = getMeta(confirmationSpec?.meta);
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
  const confirmationMeta = getMeta(confirmationSpec?.meta);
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
  const mlMeta = getMeta(ml?.meta);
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

// src/lib/engine/optionalModels.ts
function getSmolVLMStatus() {
  const hasWebGPU = typeof navigator !== "undefined" && "gpu" in navigator;
  const hasWasm = typeof WebAssembly !== "undefined";
  return {
    id: "smolvlm",
    available: false,
    loaded: false,
    reason: "Modelo visual opcional n\xE3o carregado (nenhum runtime/modelo local configurado).",
    details: [
      "Reposit\xF3rio alvo: https://huggingface.co/HuggingFaceTB/SmolVLM-256M-Instruct",
      `WebGPU dispon\xEDvel no navegador: ${hasWebGPU ? "sim" : "n\xE3o"}.`,
      `WebAssembly dispon\xEDvel: ${hasWasm ? "sim" : "n\xE3o"}.`,
      "Integra\xE7\xE3o prevista: Transformers.js + ONNX Runtime Web (WebGPU/WASM) com carregamento sob demanda.",
      "Por padr\xE3o fica desativado para n\xE3o bloquear a an\xE1lise principal e n\xE3o depender de download externo."
    ]
  };
}
function getChronosStatus(candles) {
  const hasSeries = candles.length >= 64;
  return {
    id: "chronos",
    available: false,
    loaded: false,
    reason: "Modelo de s\xE9rie temporal opcional n\xE3o integrado ao runtime local.",
    details: [
      "Reposit\xF3rio alvo: https://huggingface.co/amazon/chronos-2",
      `S\xE9rie OHLC estruturada dispon\xEDvel: ${hasSeries ? `sim (${candles.length} candles)` : `insuficiente (${candles.length} candles)`}.`,
      "Chronos-2 requer runtime compat\xEDvel para infer\xEAncia de s\xE9ries temporais (normalmente Python/modelo dedicado).",
      "N\xE3o \xE9 executado sobre imagem PNG; s\xF3 pode ser usado com dados OHLC estruturados.",
      "Mantido como adaptador opcional/desacoplado; o motor principal funciona sem ele."
    ]
  };
}
async function analyzeWithSmolVLM(_imageDataUrl) {
  const status = getSmolVLMStatus();
  return {
    id: "smolvlm",
    name: "IA Visual Opcional \u2014 SmolVLM-256M",
    role: "Interpreta\xE7\xE3o visual secund\xE1ria (opcional, n\xE3o bloqueante)",
    status: "unavailable",
    direction: "WAIT",
    technicalConfidence: 0,
    dataQuality: 0,
    evidences: status.details.map((d) => ({ label: "Status", value: d })),
    missing: [status.reason],
    justification: `${status.reason} Este m\xF3dulo n\xE3o emite confirma\xE7\xE3o financeira.`,
    meta: { optional: true, model: "HuggingFaceTB/SmolVLM-256M-Instruct" }
  };
}
async function analyzeWithChronos(candles) {
  const status = getChronosStatus(candles);
  return {
    id: "chronos",
    name: "IA Temporal Opcional \u2014 Chronos-2",
    role: "Previs\xE3o probabil\xEDstica de s\xE9rie temporal (opcional, n\xE3o bloqueante)",
    status: "unavailable",
    direction: "WAIT",
    technicalConfidence: 0,
    dataQuality: candles.length >= 64 ? 60 : 20,
    evidences: status.details.map((d) => ({ label: "Status", value: d })),
    missing: [status.reason],
    justification: `${status.reason} Quando integrado, deve receber OHLC estruturado (n\xE3o imagem).`,
    meta: { optional: true, model: "amazon/chronos-2", candles: candles.length }
  };
}

// src/lib/engine/macd.ts
function resolveMacdParams(options) {
  const requested = options?.profile ?? "auto";
  const tf = options?.timeframe;
  const profile = requested === "scalp" || requested === "swing" ? requested : tf === "M1" ? "scalp" : "swing";
  const defaults = profile === "scalp" ? { fast: 8, slow: 17, signal: 9 } : { fast: 12, slow: 26, signal: 9 };
  const fast = typeof options?.fastPeriod === "number" && options.fastPeriod > 1 ? Math.floor(options.fastPeriod) : defaults.fast;
  const slowRaw = typeof options?.slowPeriod === "number" && options.slowPeriod > 2 ? Math.floor(options.slowPeriod) : defaults.slow;
  const slow = slowRaw > fast ? slowRaw : fast + 1;
  const signal = typeof options?.signalPeriod === "number" && options.signalPeriod > 1 ? Math.floor(options.signalPeriod) : defaults.signal;
  return { fast, slow, signal, profile };
}
function analyzeMacd(candles, options) {
  const { fast, slow, signal, profile } = resolveMacdParams(options);
  const closes = candles.map((c) => c.close);
  const series = macd(closes, fast, slow, signal);
  const last = series[series.length - 1] ?? null;
  const prev = series[series.length - 2] ?? null;
  const prev2 = series[series.length - 3] ?? null;
  const evidences = [];
  const missing = [];
  const reasons = [];
  const tf = options?.timeframe ?? "UNKNOWN";
  const isM1 = tf === "M1";
  const adx14 = typeof options?.adx14 === "number" ? options.adx14 : null;
  const strongTrend = adx14 !== null && adx14 >= 25 && !options?.regimeAvoid;
  const regimeChoppy = !!options?.regimeAvoid || !!options?.regimeChopStrong;
  if (!last) {
    missing.push(`MACD indispon\xEDvel (poucos candles para EMA ${fast}/${slow}/${signal}).`);
    return {
      series,
      result: {
        id: "macd",
        name: "IA 09 \u2013 MACD",
        role: "Converg\xEAncia/diverg\xEAncia de m\xE9dias (MACD, sinal e histograma)",
        status: "blocked",
        direction: "WAIT",
        technicalConfidence: 0,
        dataQuality: Math.min(40, Math.round(candles.length / Math.max(40, slow + signal) * 100)),
        evidences,
        missing,
        justification: "MACD n\xE3o p\xF4de ser calculado com seguran\xE7a.",
        meta: { fast, slow, signal, profile, timeframe: tf }
      }
    };
  }
  evidences.push({ label: "MACD", value: formatNum(last.macd, 5) });
  evidences.push({ label: "Sinal", value: formatNum(last.signal, 5) });
  evidences.push({ label: "Histograma", value: formatNum(last.histogram, 5) });
  if (prev) evidences.push({ label: "Histograma anterior", value: formatNum(prev.histogram, 5) });
  evidences.push({ label: "Par\xE2metros", value: `${fast}/${slow}/${signal}` });
  evidences.push({ label: "Perfil MACD", value: profile });
  if (options?.timeframe) evidences.push({ label: "Timeframe", value: String(options.timeframe) });
  let bull = 0;
  let bear = 0;
  if (prev) {
    const delta = last.histogram - prev.histogram;
    if (last.histogram > 0 && delta > 0) {
      bull += 1.5;
      reasons.push("Histograma MACD positivo e crescente (momentum comprador acelerando).");
    } else if (last.histogram > 0 && delta < 0) {
      bull += 0.4;
      reasons.push("Histograma MACD positivo, mas perdendo for\xE7a.");
    } else if (last.histogram < 0 && delta < 0) {
      bear += 1.5;
      reasons.push("Histograma MACD negativo e caindo (momentum vendedor acelerando).");
    } else if (last.histogram < 0 && delta > 0) {
      bear += 0.4;
      reasons.push("Histograma MACD negativo, mas perdendo for\xE7a de queda.");
    }
    if (prev.histogram <= 0 && last.histogram > 0) {
      bull += 2;
      reasons.push("Cruzamento bullish do MACD (histograma cruzou para cima do zero).");
    }
    if (prev.histogram >= 0 && last.histogram < 0) {
      bear += 2;
      reasons.push("Cruzamento bearish do MACD (histograma cruzou para baixo do zero).");
    }
    if (prev.macd <= prev.signal && last.macd > last.signal) {
      bull += 1.2;
      reasons.push("Linha MACD cruzou acima da linha de sinal.");
    }
    if (prev.macd >= prev.signal && last.macd < last.signal) {
      bear += 1.2;
      reasons.push("Linha MACD cruzou abaixo da linha de sinal.");
    }
  }
  if (last.macd > 0 && last.signal > 0) {
    bull += 0.4;
    reasons.push("MACD e sinal acima de zero (vi\xE9s comprador).");
  }
  if (last.macd < 0 && last.signal < 0) {
    bear += 0.4;
    reasons.push("MACD e sinal abaixo de zero (vi\xE9s vendedor).");
  }
  if (prev && prev2) {
    const d1 = prev.histogram - prev2.histogram;
    const d2 = last.histogram - prev.histogram;
    if (d2 > 0 && d1 > 0) {
      bull += 0.5;
      reasons.push("Acelera\xE7\xE3o positiva do histograma por 2 barras.");
    }
    if (d2 < 0 && d1 < 0) {
      bear += 0.5;
      reasons.push("Acelera\xE7\xE3o negativa do histograma por 2 barras.");
    }
  }
  let confidencePenalty = 0;
  if (isM1) {
    confidencePenalty += 8;
    reasons.push("Timeframe M1: MACD tratado como indicador mais atrasado (peso/confian\xE7a reduzidos para scalping).");
  } else if ((tf === "M5" || tf === "M15") && strongTrend) {
    reasons.push("MACD favorecido em contexto de tend\xEAncia (M5+ com ADX forte).");
  }
  if (regimeChoppy) {
    confidencePenalty += 6;
    reasons.push("Regime lateral/choppy: sinais de MACD t\xEAm confiabilidade reduzida.");
  }
  const diff = Math.abs(bull - bear);
  let direction = "WAIT";
  if (diff < 0.6) {
    direction = "WAIT";
    reasons.push("MACD sem vantagem direcional clara no momento.");
  } else if (bull > bear) {
    direction = "CALL";
  } else {
    direction = "PUT";
  }
  const latencyRisk = isM1 || regimeChoppy;
  if (latencyRisk) {
    evidences.push({ label: "Lat\xEAncia MACD", value: isM1 ? "Alta em M1" : "Elevada em regime choppy" });
  }
  const dataQuality = clamp(Math.round(candles.length >= 60 ? 95 : candles.length >= 40 ? 75 : 45), 0, 100);
  const technicalConfidence = clamp(Math.round(45 + diff * 12 + (dataQuality - 50) * 0.1 - confidencePenalty + ((tf === "M5" || tf === "M15") && strongTrend ? 4 : 0)), 0, 93);
  return {
    series,
    result: {
      id: "macd",
      name: "IA 09 \u2013 MACD",
      role: "MACD (12,26,9), cruzamentos, histograma e acelera\xE7\xE3o",
      status: "ok",
      direction,
      technicalConfidence,
      dataQuality,
      evidences,
      missing,
      justification: reasons.join(" "),
      meta: {
        macd: last.macd,
        signal: last.signal,
        histogram: last.histogram,
        bull,
        bear,
        fast,
        slow,
        signalPeriod: signal,
        profile,
        timeframe: tf,
        adx14,
        strongTrend,
        regimeChoppy,
        latencyRisk
      }
    }
  };
}

// src/lib/engine/stochastic.ts
function isNearLevel(price, level, tolerance) {
  return Math.abs(price - level) <= tolerance;
}
function analyzeStochastic(candles, options) {
  const highs = candles.map((c) => c.high);
  const lows = candles.map((c) => c.low);
  const closes = candles.map((c) => c.close);
  const series = stochastic(highs, lows, closes, 14, 3, 3);
  const last = series[series.length - 1] ?? null;
  const prev = series[series.length - 2] ?? null;
  const evidences = [];
  const missing = [];
  const reasons = [];
  if (!last) {
    missing.push("Estoc\xE1stico indispon\xEDvel (poucos candles).");
    return {
      series,
      result: {
        id: "stochastic",
        name: "IA 10 \u2013 Estoc\xE1stico",
        role: "Estoc\xE1stico (14,3,3) para sobrecompra/sobrevenda e cruzamentos r\xE1pidos",
        status: "blocked",
        direction: "WAIT",
        technicalConfidence: 0,
        dataQuality: Math.min(40, Math.round(candles.length / 25 * 100)),
        evidences,
        missing,
        justification: "Estoc\xE1stico n\xE3o p\xF4de ser calculado com seguran\xE7a."
      }
    };
  }
  const lastCandle = candles[candles.length - 1];
  const prevCandle = candles[candles.length - 2];
  const price = lastCandle?.close ?? closes[closes.length - 1];
  const priceRange = Math.max(1e-4, Math.max(...highs.slice(-30)) - Math.min(...lows.slice(-30)));
  const srTolerance = priceRange * 0.015;
  const adx14 = typeof options?.adx14 === "number" ? options.adx14 : null;
  const trendDirection = options?.trendDirection;
  const strongUptrend = trendDirection === "CALL" && (adx14 !== null && adx14 >= 25 || /TENDENCIA_ALTA/i.test(String(options?.marketCondition ?? "")));
  const strongDowntrend = trendDirection === "PUT" && (adx14 !== null && adx14 >= 25 || /TENDENCIA_BAIXA/i.test(String(options?.marketCondition ?? "")));
  const strongTrend = strongUptrend || strongDowntrend;
  const support = typeof options?.support === "number" ? options.support : null;
  const resistance = typeof options?.resistance === "number" ? options.resistance : null;
  const nearSupport = support !== null && isNearLevel(price, support, srTolerance);
  const nearResistance = resistance !== null && isNearLevel(price, resistance, srTolerance);
  const bullishRejection = !!lastCandle && (lastCandle.lowerWick > lastCandle.body * 1.1 || (prevCandle ? prevCandle.low < (support ?? -Infinity) + srTolerance && lastCandle.close > prevCandle.close : false));
  const bearishRejection = !!lastCandle && (lastCandle.upperWick > lastCandle.body * 1.1 || (prevCandle ? prevCandle.high > (resistance ?? Infinity) - srTolerance && lastCandle.close < prevCandle.close : false));
  const bullishExhaustion = bullishRejection || nearSupport;
  const bearishExhaustion = bearishRejection || nearResistance;
  evidences.push({ label: "%K", value: formatNum(last.k, 2) });
  evidences.push({ label: "%D", value: formatNum(last.d, 2) });
  if (prev) {
    evidences.push({ label: "%K anterior", value: formatNum(prev.k, 2) });
    evidences.push({ label: "%D anterior", value: formatNum(prev.d, 2) });
  }
  let bull = 0;
  let bear = 0;
  const inOversold = last.k < 20 || last.d < 20;
  const inOverbought = last.k > 80 || last.d > 80;
  const leavingOversold = prev ? (prev.k <= 20 || prev.d <= 20) && (last.k > prev.k && last.k > last.d) : false;
  const leavingOverbought = prev ? (prev.k >= 80 || prev.d >= 80) && (last.k < prev.k && last.k < last.d) : false;
  if (inOversold) {
    reasons.push("Estoc\xE1stico em regi\xE3o de sobrevenda (<20).");
    evidences.push({ label: "Zona", value: "Sobrevenda" });
  } else if (inOverbought) {
    reasons.push("Estoc\xE1stico em regi\xE3o de sobrecompra (>80).");
    evidences.push({ label: "Zona", value: "Sobrecompra" });
  } else {
    evidences.push({ label: "Zona", value: "Neutra" });
  }
  const crossBull = !!(prev && prev.k <= prev.d && last.k > last.d);
  const crossBear = !!(prev && prev.k >= prev.d && last.k < last.d);
  const crossZoneLabel = (k, d) => {
    if (k <= 20 || d <= 20) return "em_zona_sobrevenda";
    if (k >= 80 || d >= 80) return "em_zona_sobrecompra";
    return "fora_de_zona";
  };
  if (crossBull) {
    const zone = crossZoneLabel(last.k, last.d);
    evidences.push({ label: "Cruzamento", value: `Bullish ${zone === "fora_de_zona" ? "fora de zona" : zone === "em_zona_sobrevenda" ? "em zona de sobrevenda" : "em zona de sobrecompra"}` });
  } else if (crossBear) {
    const zone = crossZoneLabel(last.k, last.d);
    evidences.push({ label: "Cruzamento", value: `Bearish ${zone === "fora_de_zona" ? "fora de zona" : zone === "em_zona_sobrecompra" ? "em zona de sobrecompra" : "em zona de sobrevenda"}` });
  } else {
    evidences.push({ label: "Cruzamento", value: "Sem cruzamento" });
  }
  const callReversalContext = bullishExhaustion || nearSupport || bullishRejection;
  const putReversalContext = bearishExhaustion || nearResistance || bearishRejection;
  if (leavingOversold) {
    if (callReversalContext) {
      bull += 2;
      reasons.push("Estoc\xE1stico saindo da sobrevenda com contexto (S/R/rejei\xE7\xE3o/exaust\xE3o) \u2014 gatilho de CALL.");
    } else {
      bull += 0.6;
      reasons.push("Estoc\xE1stico saindo da sobrevenda, mas sem contexto de S/R/rejei\xE7\xE3o/exaust\xE3o \u2014 sinal reduzido (n\xE3o isolado).");
      missing.push("Confirma\xE7\xE3o de contexto para revers\xE3o de sobrevenda (suporte/rejei\xE7\xE3o/exaust\xE3o).");
    }
  }
  if (leavingOverbought) {
    if (putReversalContext) {
      bear += 2;
      reasons.push("Estoc\xE1stico saindo da sobrecompra com contexto (S/R/rejei\xE7\xE3o/exaust\xE3o) \u2014 gatilho de PUT.");
    } else {
      bear += 0.6;
      reasons.push("Estoc\xE1stico saindo da sobrecompra, mas sem contexto de S/R/rejei\xE7\xE3o/exaust\xE3o \u2014 sinal reduzido (n\xE3o isolado).");
      missing.push("Confirma\xE7\xE3o de contexto para revers\xE3o de sobrecompra (resist\xEAncia/rejei\xE7\xE3o/exaust\xE3o).");
    }
  }
  if (prev) {
    if (crossBull && last.k < 80) {
      const inZone = last.k <= 25 || last.d <= 25;
      const strongTrendAgainst = strongDowntrend && !callReversalContext;
      if (strongTrendAgainst) {
        bull += 0.2;
        reasons.push("Cruzamento bullish em tend\xEAncia de baixa forte sem contexto \u2014 ignorado como sinal principal.");
      } else {
        bull += inZone ? 1.2 : 0.7;
        reasons.push(inZone ? "Cruzamento bullish %K acima de %D em zona de sobrevenda (maior relev\xE2ncia)." : "Cruzamento bullish %K acima de %D fora de zona (relev\xE2ncia moderada).");
      }
    }
    if (crossBear && last.k > 20) {
      const inZone = last.k >= 75 || last.d >= 75;
      const strongTrendAgainst = strongUptrend && !putReversalContext;
      if (strongTrendAgainst) {
        bear += 0.2;
        reasons.push("Cruzamento bearish em tend\xEAncia de alta forte sem contexto \u2014 ignorado como sinal principal.");
      } else {
        bear += inZone ? 1.2 : 0.7;
        reasons.push(inZone ? "Cruzamento bearish %K abaixo de %D em zona de sobrecompra (maior relev\xE2ncia)." : "Cruzamento bearish %K abaixo de %D fora de zona (relev\xE2ncia moderada).");
      }
    }
    if (last.k > prev.k) {
      bull += 0.25;
      reasons.push("%K subindo.");
    }
    if (last.k < prev.k) {
      bear += 0.25;
      reasons.push("%K caindo.");
    }
  }
  if (!inOversold && !inOverbought) {
    if (last.k > last.d && last.k > 50) {
      bull += 0.4;
      reasons.push("Estoc\xE1stico acima de 50 com %K > %D (press\xE3o compradora).");
    }
    if (last.k < last.d && last.k < 50) {
      bear += 0.4;
      reasons.push("Estoc\xE1stico abaixo de 50 com %K < %D (press\xE3o vendedora).");
    }
  }
  if (last.k < 10 && prev && last.k > prev.k) {
    if (callReversalContext) {
      bull += 0.8;
      reasons.push("Rejei\xE7\xE3o extrema em sobrevenda profunda com contexto (revers\xE3o r\xE1pida poss\xEDvel).");
    } else {
      bull += 0.25;
      reasons.push("Rejei\xE7\xE3o extrema em sobrevenda profunda, mas sem contexto \u2014 peso reduzido.");
    }
  }
  if (last.k > 90 && prev && last.k < prev.k) {
    if (putReversalContext) {
      bear += 0.8;
      reasons.push("Rejei\xE7\xE3o extrema em sobrecompra profunda com contexto (revers\xE3o r\xE1pida poss\xEDvel).");
    } else {
      bear += 0.25;
      reasons.push("Rejei\xE7\xE3o extrema em sobrecompra profunda, mas sem contexto \u2014 peso reduzido.");
    }
  }
  if (strongUptrend) {
    if (bear > 0 && !putReversalContext) {
      reasons.push("Tend\xEAncia de alta forte: estoc\xE1stico sobrecomprado n\xE3o gera PUT sozinho sem S/R/rejei\xE7\xE3o/exaust\xE3o.");
      bear *= 0.25;
    } else if (bear > 0 && putReversalContext) {
      reasons.push("Tend\xEAncia de alta forte: sinal de PUT por estoc\xE1stico s\xF3 mantido com contexto e peso reduzido.");
      bear *= 0.6;
    }
    if (inOversold && callReversalContext) {
      bull += 0.4;
      reasons.push("Pullback em tend\xEAncia de alta com estoc\xE1stico sobrevenda + contexto: favorece continua\xE7\xE3o de CALL.");
    }
  }
  if (strongDowntrend) {
    if (bull > 0 && !callReversalContext) {
      reasons.push("Tend\xEAncia de baixa forte: estoc\xE1stico sobrevendido n\xE3o gera CALL sozinho sem S/R/rejei\xE7\xE3o/exaust\xE3o.");
      bull *= 0.25;
    } else if (bull > 0 && callReversalContext) {
      reasons.push("Tend\xEAncia de baixa forte: sinal de CALL por estoc\xE1stico s\xF3 mantido com contexto e peso reduzido.");
      bull *= 0.6;
    }
    if (inOverbought && putReversalContext) {
      bear += 0.4;
      reasons.push("Pullback em tend\xEAncia de baixa com estoc\xE1stico sobrecompra + contexto: favorece continua\xE7\xE3o de PUT.");
    }
  }
  let trendPenaltyFactor = 1;
  if (strongTrend) {
    trendPenaltyFactor = 0.75;
    reasons.push(`Tend\xEAncia forte detectada (ADX ${adx14 !== null ? formatNum(adx14, 1) : "N/D"}): peso do estoc\xE1stico reduzido.`);
  } else if (adx14 !== null && adx14 >= 28) {
    trendPenaltyFactor = 0.8;
    reasons.push(`ADX alto (${formatNum(adx14, 1)}): peso do estoc\xE1stico reduzido.`);
  }
  bull *= trendPenaltyFactor;
  bear *= trendPenaltyFactor;
  const diff = Math.abs(bull - bear);
  let direction = "WAIT";
  const threshold = strongTrend ? 0.8 : 0.6;
  if (diff < threshold) {
    direction = "WAIT";
    reasons.push("Estoc\xE1stico sem gatilho direcional claro.");
  } else if (bull > bear) {
    direction = "CALL";
  } else {
    direction = "PUT";
  }
  if (strongUptrend && inOverbought && !putReversalContext && direction === "PUT") {
    direction = "WAIT";
    reasons.push("Prote\xE7\xE3o anti-sinal isolado: sobrecompra em tend\xEAncia de alta forte sem contexto n\xE3o gera PUT.");
  }
  if (strongDowntrend && inOversold && !callReversalContext && direction === "CALL") {
    direction = "WAIT";
    reasons.push("Prote\xE7\xE3o anti-sinal isolado: sobrevenda em tend\xEAncia de baixa forte sem contexto n\xE3o gera CALL.");
  }
  const dataQuality = clamp(Math.round(candles.length >= 40 ? 95 : candles.length >= 20 ? 75 : 45), 0, 100);
  const technicalConfidence = clamp(Math.round(44 + diff * 12 + (dataQuality - 50) * 0.1 - (strongTrend ? 6 : 0)), 0, 94);
  return {
    series,
    result: {
      id: "stochastic",
      name: "IA 10 \u2013 Estoc\xE1stico",
      role: "Estoc\xE1stico (14,3,3), cruzamentos e zonas extremas para entrada r\xE1pida",
      status: "ok",
      direction,
      technicalConfidence,
      dataQuality,
      evidences,
      missing,
      justification: reasons.join(" "),
      meta: {
        k: last.k,
        d: last.d,
        bull,
        bear,
        inOversold,
        inOverbought,
        crossBull,
        crossBear,
        crossZone: crossBull || crossBear ? crossZoneLabel(last.k, last.d) : null,
        trendDirection: trendDirection ?? null,
        strongTrend,
        strongUptrend,
        strongDowntrend,
        adx14,
        nearSupport,
        nearResistance,
        bullishRejection,
        bearishRejection,
        callReversalContext,
        putReversalContext,
        trendPenaltyFactor,
        usedContextGate: true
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

// src/lib/engine/volumeFlow.ts
function std(values) {
  if (values.length < 2) return 0;
  const mean2 = values.reduce((a, b) => a + b, 0) / values.length;
  const variance = values.reduce((a, b) => a + (b - mean2) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}
function analyzeVolumeFlow(candles, options) {
  const closes = candles.map((c) => c.close);
  const ranges = candles.map((c) => c.range);
  const evidences = [];
  const missing = [];
  const reasons = [];
  let bull = 0;
  let bear = 0;
  if (candles.length < 10) {
    return {
      result: {
        id: "volumeFlow",
        name: "IA 14 \u2013 Fluxo por Range (proxy)",
        role: "Press\xE3o compradora/vendedora por range, corpo, pavios e OBV (proxy por range)",
        status: "blocked",
        direction: "WAIT",
        technicalConfidence: 0,
        dataQuality: 20,
        evidences,
        missing: ["Poucos candles para fluxo."],
        justification: "Dados insuficientes."
      }
    };
  }
  const last = candles[candles.length - 1];
  const recent5 = candles.slice(-5);
  const recent10 = candles.slice(-10);
  const realVolumes = Array.isArray(options?.realVolumes) && options.realVolumes.length === candles.length ? options.realVolumes.map((v) => Number.isFinite(v) && v >= 0 ? v : 0) : null;
  const source = realVolumes ? "real" : "proxy";
  const sourceLabel = source === "real" ? "Volume da fonte" : "Proxy por range";
  evidences.push({ label: "Fonte do fluxo", value: sourceLabel });
  if (source === "proxy") {
    reasons.push("Fluxo estimado por range/corpo dos candles (proxy). Sem tick volume da corretora.");
  } else {
    reasons.push("Fluxo calculado com volume fornecido pela fonte de dados.");
  }
  const volumes = realVolumes ?? ranges;
  const avgRange = recent10.reduce((a, c) => a + c.range, 0) / recent10.length || 1e-4;
  const recentRanges = recent10.map((c) => c.range);
  const rangeMean = recentRanges.reduce((a, b) => a + b, 0) / Math.max(1, recentRanges.length);
  const rangeStd = std(recentRanges);
  const rangeCv = rangeMean > 0 ? rangeStd / rangeMean : 0;
  const avgBody = recent10.reduce((a, c) => a + c.body, 0) / recent10.length;
  const bodyRatio = avgBody / avgRange;
  const bodyStd = std(recent10.map((c) => c.body));
  const bodyCv = avgBody > 0 ? bodyStd / avgBody : 0;
  const uniformRanges = rangeCv < 0.12;
  const uniformBodies = bodyCv < 0.2;
  const inconclusiveProxy = source === "proxy" && (uniformRanges && uniformBodies || rangeMean <= 1e-6);
  evidences.push({ label: "Uniformidade range (CV)", value: formatNum(rangeCv, 3) });
  evidences.push({ label: "Uniformidade corpo (CV)", value: formatNum(bodyCv, 3) });
  if (inconclusiveProxy) {
    reasons.push("Proxy inconclusivo: candles com range/corpo muito uniformes (sem evid\xEAncia confi\xE1vel de fluxo).");
    evidences.push({ label: "Proxy inconclusivo", value: "Sim" });
  } else {
    evidences.push({ label: "Proxy inconclusivo", value: "N\xE3o" });
  }
  const recentVol5 = candles.slice(-5).map((c, i) => {
    const idx = candles.length - 5 + i;
    return Math.max(1e-4, volumes[idx] ?? c.range);
  });
  const greenVol = recent5.reduce((acc, c, i) => acc + (c.color === "green" ? recentVol5[i] : 0), 0);
  const redVol = recent5.reduce((acc, c, i) => acc + (c.color === "red" ? recentVol5[i] : 0), 0);
  const totalVol = greenVol + redVol || 1e-4;
  const buyPressure = greenVol / totalVol;
  const sellPressure = redVol / totalVol;
  evidences.push({ label: "Press\xE3o compra (5 candles)", value: `${formatNum(buyPressure * 100, 1)}%` });
  evidences.push({ label: "Press\xE3o venda (5 candles)", value: `${formatNum(sellPressure * 100, 1)}%` });
  if (!inconclusiveProxy) {
    if (buyPressure >= 0.62) {
      bull += 1.2;
      reasons.push("Press\xE3o compradora dominante nos \xFAltimos candles.");
    }
    if (sellPressure >= 0.62) {
      bear += 1.2;
      reasons.push("Press\xE3o vendedora dominante nos \xFAltimos candles.");
    }
  }
  evidences.push({ label: "Body/Range m\xE9dio (10)", value: `${formatNum(bodyRatio * 100, 1)}%` });
  if (bodyRatio > 0.55) reasons.push("Corpos dominantes (mercado direcional).");
  else reasons.push("Muitos pavios/indecis\xE3o (mercado cauteloso).");
  if (last.color === "green" && last.body > avgBody * 1.1) {
    bull += 0.8;
    reasons.push("\xDAltimo candle verde com corpo acima da m\xE9dia (agress\xE3o compradora).");
  }
  if (last.color === "red" && last.body > avgBody * 1.1) {
    bear += 0.8;
    reasons.push("\xDAltimo candle vermelho com corpo acima da m\xE9dia (agress\xE3o vendedora).");
  }
  let absorptionNote = null;
  let absorptionDir = null;
  if (last.lowerWick > last.body * 1.3 && last.upperWick < last.lowerWick * 0.7) {
    absorptionDir = "bull";
    absorptionNote = "Poss\xEDvel absor\xE7\xE3o/exaust\xE3o vendedora (pavio inferior longo) \u2014 evid\xEAncia secund\xE1ria.";
  }
  if (last.upperWick > last.body * 1.3 && last.lowerWick < last.upperWick * 0.7) {
    absorptionDir = "bear";
    absorptionNote = "Poss\xEDvel absor\xE7\xE3o/exaust\xE3o compradora (pavio superior longo) \u2014 evid\xEAncia secund\xE1ria.";
  }
  if (absorptionNote && absorptionDir) {
    evidences.push({ label: "Absor\xE7\xE3o/Exaust\xE3o (proxy)", value: absorptionDir === "bull" ? "Compra (secund\xE1ria)" : "Venda (secund\xE1ria)" });
    reasons.push(absorptionNote);
    const hasPrimarySupport = absorptionDir === "bull" ? bull > 0 || buyPressure >= 0.55 : bear > 0 || sellPressure >= 0.55;
    if (hasPrimarySupport && !inconclusiveProxy) {
      if (absorptionDir === "bull") bull += 0.35;
      else bear += 0.35;
      reasons.push("Absor\xE7\xE3o/exaust\xE3o considerada apenas como confirma\xE7\xE3o secund\xE1ria (n\xE3o isolada).");
    } else {
      reasons.push("Sinal de absor\xE7\xE3o/exaust\xE3o ignorado para dire\xE7\xE3o (sem suporte prim\xE1rio / proxy inconclusivo).");
    }
  }
  const obv = obvProxy(closes, volumes);
  const obvLast = lastValue(obv);
  const obvPrev = prevValue(obv, 1);
  const obvEma = ema(obv.map((v) => v ?? 0), 10);
  const obvEmaLast = lastValue(obvEma);
  if (obvLast != null && obvEmaLast != null) {
    evidences.push({ label: source === "real" ? "OBV (real)" : "OBV (proxy)", value: formatNum(obvLast, 4) });
    if (!inconclusiveProxy) {
      if (obvLast > obvEmaLast) {
        bull += 0.6;
        reasons.push(`${source === "real" ? "OBV" : "OBV (proxy)"} acima da m\xE9dia (fluxo comprador).`);
      } else {
        bear += 0.6;
        reasons.push(`${source === "real" ? "OBV" : "OBV (proxy)"} abaixo da m\xE9dia (fluxo vendedor).`);
      }
      if (obvPrev != null) {
        if (obvLast > obvPrev) bull += 0.2;
        if (obvLast < obvPrev) bear += 0.2;
      }
    } else {
      reasons.push("OBV ignorado para dire\xE7\xE3o por proxy inconclusivo.");
    }
  } else {
    missing.push(source === "real" ? "OBV indispon\xEDvel." : "OBV (proxy) indispon\xEDvel.");
  }
  let consecGreen = 0, consecRed = 0;
  for (let i = candles.length - 1; i >= 0; i--) {
    if (candles[i].color === "green") {
      if (consecRed > 0) break;
      consecGreen++;
    } else if (candles[i].color === "red") {
      if (consecGreen > 0) break;
      consecRed++;
    } else break;
  }
  if (consecGreen >= 3) {
    bull += 0.6;
    evidences.push({ label: "Sequ\xEAncia verde", value: String(consecGreen) });
    reasons.push(`${consecGreen} candles verdes consecutivos.`);
  }
  if (consecRed >= 3) {
    bear += 0.6;
    evidences.push({ label: "Sequ\xEAncia vermelha", value: String(consecRed) });
    reasons.push(`${consecRed} candles vermelhos consecutivos.`);
  }
  const diff = Math.abs(bull - bear);
  let direction = "WAIT";
  if (inconclusiveProxy) {
    direction = "WAIT";
    reasons.push("Proxy inconclusivo: dire\xE7\xE3o neutra para evitar infla\xE7\xE3o de conflu\xEAncia.");
  } else if (diff < 0.7) {
    direction = "WAIT";
    reasons.push("Fluxo sem domin\xE2ncia clara.");
  } else if (bull > bear) {
    direction = "CALL";
  } else {
    direction = "PUT";
  }
  const dataQualityBase = candles.length >= 40 ? 95 : candles.length >= 20 ? 75 : 50;
  const dataQuality = clamp(Math.round(dataQualityBase - (inconclusiveProxy ? 15 : 0)), 0, 100);
  const technicalConfidence = clamp(Math.round(45 + diff * 12 - (inconclusiveProxy ? 12 : 0)), 0, 93);
  return {
    result: {
      id: "volumeFlow",
      name: "IA 14 \u2013 Fluxo por Range (proxy)",
      role: "Press\xE3o compradora/vendedora por range, corpo, pavios e OBV (proxy por range; usa volume da fonte quando dispon\xEDvel)",
      status: "ok",
      direction,
      technicalConfidence,
      dataQuality,
      evidences,
      missing,
      justification: reasons.join(" "),
      meta: { buyPressure, sellPressure, bodyRatio, obv: obvLast, obvProxy: obvLast, volumeProxy: source === "proxy", source, inconclusiveProxy, bull, bear }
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
  const { baseClose, baseRange, direction, confidence, bullProb, bearProb, slope: slope2 } = params;
  for (let i = 1; i <= 3; i++) {
    const decay = i === 1 ? 1 : i === 2 ? 0.78 : 0.62;
    const localConf = clamp(Math.round(confidence * decay - (i - 1) * 4), 20, 95);
    let dir = direction;
    if (i > 1) {
      const gap = Math.abs(bullProb - bearProb);
      if (gap < 8) dir = "WAIT";
      else if (direction === "WAIT") dir = bullProb > bearProb ? "CALL" : "PUT";
      else dir = direction;
      if (i === 3 && Math.abs(slope2) < baseRange * 0.01 && localConf < 55) dir = "WAIT";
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

// src/lib/engine/dataIntegrity.ts
function sevAction(severity) {
  if (severity === "BLOQUEIA") return "NO_TRADE";
  if (severity === "ALERTA") return "TRADE_COM_CAUTELA";
  return "OK";
}
function actionRank(a) {
  if (a === "NO_TRADE") return 3;
  if (a === "TRADE_COM_CAUTELA") return 2;
  return 1;
}
function maxAction(a, b) {
  return actionRank(a) >= actionRank(b) ? a : b;
}
function fingerprintExtraction(extraction, candles) {
  const base = {
    v: 1,
    w: extraction.imageWidth,
    h: extraction.imageHeight,
    area: extraction.chartArea ? [extraction.chartArea.x, extraction.chartArea.y, extraction.chartArea.width, extraction.chartArea.height] : null,
    n: candles.length,
    scale: extraction.scale,
    // Round to reduce floating noise but keep stable for same extraction output
    c: candles.map((c) => [
      Math.round(c.x * 1e3) / 1e3,
      Math.round(c.open * 1e5) / 1e5,
      Math.round(c.high * 1e5) / 1e5,
      Math.round(c.low * 1e5) / 1e5,
      Math.round(c.close * 1e5) / 1e5,
      c.color[0],
      c.possiblyForming ? 1 : 0
    ])
  };
  const str = JSON.stringify(base);
  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const hex = (hash >>> 0).toString(16).padStart(8, "0");
  return {
    hash: `fnv1a32-${hex}`,
    version: "1",
    candleCount: candles.length,
    width: extraction.imageWidth,
    height: extraction.imageHeight,
    chartArea: extraction.chartArea
  };
}
function computeModuleReadiness(extraction, candles) {
  const n = candles.length;
  const hasCandles = n > 0;
  const ok = extraction.ok;
  const defs = [
    { module: "trend", minCandles: 20, min: 20, extraReason: "EMA50/estrutura exigem hist\xC3\xB3rico m\xC3\xADnimo." },
    { module: "momentum", minCandles: 15, min: 15, extraReason: "RSI/ROC precisam de sequ\xC3\xAAncia m\xC3\xADnima." },
    { module: "bollinger", minCandles: 20, min: 20, extraReason: "Bollinger(20,2) exige 20 candles." },
    { module: "structure", minCandles: 15, min: 15, extraReason: "Piv\xC3\xB4s/suporte-resist\xC3\xAAncia exigem swing points." },
    { module: "priceAction", minCandles: 5, min: 5, extraReason: "Padr\xC3\xB5es de candle exigem ao menos 5 candles." },
    { module: "volumeFlow", minCandles: 10, min: 10, extraReason: "Fluxo por range precisa de hist\xC3\xB3rico m\xC3\xADnimo." },
    { module: "macd", minCandles: 35, min: 35, extraReason: "MACD(12,26,9) precisa de 35+ candles." },
    { module: "stochastic", minCandles: 20, min: 20, extraReason: "Estoc\xC3\xA1stico(14,3,3) precisa de 20 candles." },
    { module: "divergence", minCandles: 30, min: 30, extraReason: "Diverg\xC3\xAAncia RSI/pre\xC3\xA7o precisa de piv\xC3\xB4s e hist\xC3\xB3rico." },
    { module: "nextCandle", minCandles: 10, min: 10, extraReason: "Proje\xC3\xA7\xC3\xA3o precisa de sequ\xC3\xAAncia recente confi\xC3\xA1vel." },
    { module: "visualRecognition", minCandles: 1, min: 1, extraReason: "Depende da imagem/gr\xC3\xA1fico detect\xC3\xA1vel." }
  ];
  return defs.map((d) => {
    const availableCandles = n;
    const baseReady = ok && hasCandles && n >= d.min;
    let ready = baseReady;
    let reason = ready ? `Pronto (${n} candles dispon\xC3\xADveis, m\xC3\xADnimo ${d.min}).` : !ok ? "Extra\xC3\xA7\xC3\xA3o n\xC3\xA3o confi\xC3\xA1vel." : n < d.min ? `Dados insuficientes: ${n}/${d.min} candles. ${d.extraReason}` : `Sem dados suficientes. ${d.extraReason}`;
    if (d.module === "visualRecognition") {
      ready = !!extraction.chartArea && n >= 1;
      reason = ready ? "\xC3\x81rea do gr\xC3\xA1fico detectada para reconhecimento visual." : "\xC3\x81rea do gr\xC3\xA1fico n\xC3\xA3o detectada com seguran\xC3\xA7a.";
    }
    return { module: d.module, ready, reason, minCandles: d.min, availableCandles };
  });
}
function analyzeDataIntegrity(extraction, candles) {
  const issues = [];
  const checks = [];
  const anomalies = [];
  let score = 100;
  const addCheck = (name, ok, detail, penalty = 0, severity = ok ? "INFO" : "ALERTA", action, code) => {
    const finalAction = action ?? (ok ? "OK" : sevAction(severity));
    checks.push({ name, ok, detail, severity: ok ? "INFO" : severity, action: ok ? "OK" : finalAction, code });
    if (!ok) {
      issues.push(`[${severity}] ${detail}`);
      score -= penalty;
    }
  };
  addCheck(
    "Extra\xC3\xA7\xC3\xA3o OK",
    extraction.ok,
    extraction.ok ? "Extra\xC3\xA7\xC3\xA3o visual concluiu com dados m\xC3\xADnimos." : "Extra\xC3\xA7\xC3\xA3o visual n\xC3\xA3o produziu dados m\xC3\xADnimos confi\xC3\xA1veis.",
    35,
    extraction.ok ? "INFO" : "BLOQUEIA",
    extraction.ok ? "OK" : "NO_TRADE",
    "EXTRACTION_OK"
  );
  addCheck(
    "\xC3\x81rea do gr\xC3\xA1fico detectada",
    !!extraction.chartArea,
    extraction.chartArea ? "\xC3\x81rea do gr\xC3\xA1fico identificada." : "\xC3\x81rea do gr\xC3\xA1fico n\xC3\xA3o identificada com seguran\xC3\xA7a.",
    10,
    extraction.chartArea ? "INFO" : "ALERTA",
    extraction.chartArea ? "OK" : "TRADE_COM_CAUTELA",
    "CHART_AREA"
  );
  const minCandlesHard = candles.length >= 5;
  const minCandlesRecommended = candles.length >= 10;
  addCheck(
    "Candles detectados",
    minCandlesRecommended,
    `Candles detectados: ${candles.length}.`,
    minCandlesRecommended ? 0 : minCandlesHard ? 15 : 30,
    minCandlesHard ? "ALERTA" : "BLOQUEIA",
    minCandlesHard ? "TRADE_COM_CAUTELA" : "NO_TRADE",
    "CANDLE_COUNT"
  );
  const qualityOk = extraction.qualityScore >= 35;
  addCheck(
    "Qualidade da imagem",
    qualityOk,
    `Qualidade da imagem: ${extraction.qualityScore}%.`,
    qualityOk ? 0 : extraction.qualityScore >= 20 ? 15 : 25,
    extraction.qualityScore < 20 ? "BLOQUEIA" : "ALERTA",
    extraction.qualityScore < 20 ? "NO_TRADE" : "TRADE_COM_CAUTELA",
    "IMAGE_QUALITY"
  );
  let invalidCandleCount = 0;
  let duplicateXCount = 0;
  let zeroRangeCount = 0;
  let outOfBoundsCount = 0;
  const seenX = /* @__PURE__ */ new Set();
  for (const c of candles) {
    const finite = [c.open, c.high, c.low, c.close, c.range, c.body].every(Number.isFinite);
    const ohlcOk = c.high >= Math.max(c.open, c.close) - 1e-4 && c.low <= Math.min(c.open, c.close) + 1e-4 && c.high >= c.low;
    const rangeOk = c.range >= 0 && c.body >= 0 && c.upperWick >= -1e-4 && c.lowerWick >= -1e-4;
    if (!finite || !ohlcOk || !rangeOk) invalidCandleCount++;
    if (c.range <= 1e-5) zeroRangeCount++;
    if (c.open < -0.01 || c.open > 1.01 || c.close < -0.01 || c.close > 1.01 || c.high < -0.01 || c.high > 1.01 || c.low < -0.01 || c.low > 1.01) outOfBoundsCount++;
    const xr = Math.round(c.x);
    if (seenX.has(xr)) duplicateXCount++;
    seenX.add(xr);
  }
  addCheck(
    "OHLC coerente",
    invalidCandleCount === 0,
    invalidCandleCount === 0 ? "Nenhum candle com OHLC inconsistente." : `${invalidCandleCount} candle(s) com OHLC inconsistente/valores inv\xC3\xA1lidos.`,
    invalidCandleCount === 0 ? 0 : Math.min(20, invalidCandleCount * 2),
    invalidCandleCount > Math.max(2, candles.length * 0.15) ? "BLOQUEIA" : "ALERTA",
    invalidCandleCount > Math.max(2, candles.length * 0.15) ? "NO_TRADE" : "TRADE_COM_CAUTELA",
    "OHLC_COHERENCE"
  );
  addCheck(
    "Ranges v\xC3\xA1lidos",
    zeroRangeCount <= Math.max(1, Math.floor(candles.length * 0.1)),
    zeroRangeCount === 0 ? "Nenhum candle com range zero." : `${zeroRangeCount} candle(s) com range praticamente zero (poss\xC3\xADvel ru\xC3\xADdo/doji extremo).`,
    zeroRangeCount <= Math.max(1, Math.floor(candles.length * 0.1)) ? 0 : 8,
    "ALERTA",
    "TRADE_COM_CAUTELA",
    "ZERO_RANGE"
  );
  addCheck(
    "Escala normalizada",
    outOfBoundsCount === 0,
    outOfBoundsCount === 0 ? "Valores dentro da escala normalizada esperada." : `${outOfBoundsCount} candle(s) fora da escala normalizada (0-1).`,
    outOfBoundsCount === 0 ? 0 : 10,
    outOfBoundsCount > Math.max(2, candles.length * 0.1) ? "BLOQUEIA" : "ALERTA",
    outOfBoundsCount > Math.max(2, candles.length * 0.1) ? "NO_TRADE" : "TRADE_COM_CAUTELA",
    "SCALE_BOUNDS"
  );
  addCheck(
    "Duplicidade de posi\xC3\xA7\xC3\xA3o X",
    duplicateXCount <= Math.max(1, Math.floor(candles.length * 0.1)),
    duplicateXCount === 0 ? "Sem duplicidade relevante de posi\xC3\xA7\xC3\xB5es de candles." : `${duplicateXCount} poss\xC3\xADvel(is) duplicidade(s) de posi\xC3\xA7\xC3\xA3o X (pode indicar sobreposi\xC3\xA7\xC3\xA3o/ru\xC3\xADdo).`,
    duplicateXCount <= Math.max(1, Math.floor(candles.length * 0.1)) ? 0 : 6,
    "ALERTA",
    "TRADE_COM_CAUTELA",
    "DUPLICATE_X"
  );
  let orderIssues = 0;
  for (let i = 1; i < candles.length; i++) {
    if (candles[i].x < candles[i - 1].x) orderIssues++;
  }
  addCheck(
    "Ordem temporal/espacial",
    orderIssues === 0,
    orderIssues === 0 ? "Sequ\xC3\xAAncia de candles em ordem consistente." : `${orderIssues} invers\xC3\xA3o(\xC3\xB5es) de ordem detectadas na sequ\xC3\xAAncia de candles.`,
    orderIssues === 0 ? 0 : 10,
    orderIssues > 3 ? "BLOQUEIA" : "ALERTA",
    orderIssues > 3 ? "NO_TRADE" : "TRADE_COM_CAUTELA",
    "ORDER"
  );
  const ranges = candles.map((c) => c.range).filter((v) => Number.isFinite(v));
  const closes = candles.map((c) => c.close).filter((v) => Number.isFinite(v));
  const medianRange = ranges.length ? [...ranges].sort((a, b) => a - b)[Math.floor(ranges.length / 2)] : 0;
  const meanRange = ranges.length ? avg(ranges) : 0;
  const atrProxy = ranges.length >= 14 ? avg(ranges.slice(-14)) : meanRange;
  const outlierThreshold = Math.max(atrProxy * 3, medianRange * 4, 0.12);
  let outlierCount = 0;
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    if (c.range > outlierThreshold && c.range > 0.05) {
      outlierCount++;
      anomalies.push({
        type: "outlier_range",
        severity: "ALERTA",
        action: "TRADE_COM_CAUTELA",
        detail: `Candle ${i} com range outlier (${c.range.toFixed(5)} > limiar ${outlierThreshold.toFixed(5)}; ATR proxy ${atrProxy.toFixed(5)}).`,
        candleIndex: i
      });
    }
  }
  addCheck(
    "Outliers de range",
    outlierCount === 0,
    outlierCount === 0 ? "Sem candles com range outlier extremo." : `${outlierCount} candle(s) com range outlier (poss\xC3\xADvel distor\xC3\xA7\xC3\xA3o de escala/ru\xC3\xADdo).`,
    outlierCount === 0 ? 0 : Math.min(12, outlierCount * 3),
    outlierCount > Math.max(2, candles.length * 0.1) ? "BLOQUEIA" : "ALERTA",
    outlierCount > Math.max(2, candles.length * 0.1) ? "NO_TRADE" : "TRADE_COM_CAUTELA",
    "OUTLIER_RANGE"
  );
  let gapCount = 0;
  for (let i = 1; i < candles.length; i++) {
    const prev = candles[i - 1];
    const cur = candles[i];
    const gap = Math.abs(cur.open - prev.close);
    const gapLimit = Math.max(atrProxy * 3, medianRange * 4, 0.15);
    if (gap > gapLimit) {
      gapCount++;
      anomalies.push({
        type: "impossible_gap",
        severity: "ALERTA",
        action: "TRADE_COM_CAUTELA",
        detail: `Gap anormal entre candle ${i - 1} e ${i} (gap ${gap.toFixed(5)} > limiar ${gapLimit.toFixed(5)}).`,
        candleIndex: i
      });
    }
  }
  addCheck(
    "Gaps anormais",
    gapCount === 0,
    gapCount === 0 ? "Sem gaps imposs\xC3\xADveis/anormais na sequ\xC3\xAAncia." : `${gapCount} gap(s) anormal(is) detectado(s) entre candles.`,
    gapCount === 0 ? 0 : Math.min(12, gapCount * 4),
    gapCount > 2 ? "BLOQUEIA" : "ALERTA",
    gapCount > 2 ? "NO_TRADE" : "TRADE_COM_CAUTELA",
    "IMPOSSIBLE_GAP"
  );
  const closeStd = closes.length >= 5 ? stdDev(closes.slice(-Math.min(30, closes.length))) : 0;
  const rangeStd = ranges.length >= 5 ? stdDev(ranges.slice(-Math.min(30, ranges.length))) : 0;
  const uniqueCloses = new Set(closes.map((v) => v.toFixed(5))).size;
  const uniqueRanges = new Set(ranges.map((v) => v.toFixed(5))).size;
  const lowVariance = closes.length >= 10 && closeStd < 2e-3 && rangeStd < 1e-3;
  const staticLike = closes.length >= 10 && (uniqueCloses <= Math.max(2, Math.floor(closes.length * 0.1)) || uniqueRanges <= 2);
  const nonChartLike = !extraction.ok || candles.length < 5 || extraction.qualityScore < 15 && candles.length < 10;
  const corruptedLike = invalidCandleCount > Math.max(3, candles.length * 0.25) || outOfBoundsCount > Math.max(3, candles.length * 0.25);
  if (lowVariance || staticLike) {
    anomalies.push({
      type: "static_sequence",
      severity: "BLOQUEIA",
      action: "NO_TRADE",
      detail: `Sequ\xC3\xAAncia com baixa vari\xC3\xA2ncia (closeStd=${closeStd.toFixed(6)}, rangeStd=${rangeStd.toFixed(6)}, uniqueCloses=${uniqueCloses}, uniqueRanges=${uniqueRanges}). Poss\xC3\xADvel imagem est\xC3\xA1tica/ru\xC3\xADdo.`
    });
  }
  if (corruptedLike) {
    anomalies.push({
      type: "corrupted_data",
      severity: "BLOQUEIA",
      action: "NO_TRADE",
      detail: `Dados corrompidos/inconsistentes (invalidOHLC=${invalidCandleCount}, outOfBounds=${outOfBoundsCount}).`
    });
  }
  if (nonChartLike) {
    anomalies.push({
      type: "non_chart",
      severity: "BLOQUEIA",
      action: "NO_TRADE",
      detail: `Imagem provavelmente n\xC3\xA3o \xC3\xA9 gr\xC3\xA1fico v\xC3\xA1lido (ok=${extraction.ok}, candles=${candles.length}, qualidade=${extraction.qualityScore}).`
    });
  }
  addCheck(
    "Vari\xC3\xA2ncia m\xC3\xADnima (anti-est\xC3\xA1tico)",
    !(lowVariance || staticLike),
    !(lowVariance || staticLike) ? `Varia\xC3\xA7\xC3\xA3o de pre\xC3\xA7o compat\xC3\xADvel com gr\xC3\xA1fico (closeStd=${closeStd.toFixed(6)}).` : `Sequ\xC3\xAAncia com baixa vari\xC3\xA2ncia / aspecto est\xC3\xA1tico (closeStd=${closeStd.toFixed(6)}, rangeStd=${rangeStd.toFixed(6)}).`,
    !(lowVariance || staticLike) ? 0 : 30,
    "BLOQUEIA",
    "NO_TRADE",
    "STATIC_SEQUENCE"
  );
  addCheck(
    "Imagem parece gr\xC3\xA1fico v\xC3\xA1lido",
    !nonChartLike,
    !nonChartLike ? "Sinais m\xC3\xADnimos compat\xC3\xADveis com gr\xC3\xA1fico de candles." : "Sinais insuficientes de gr\xC3\xA1fico v\xC3\xA1lido (poss\xC3\xADvel imagem n\xC3\xA3o-gr\xC3\xA1fico/corrompida).",
    !nonChartLike ? 0 : 35,
    "BLOQUEIA",
    "NO_TRADE",
    "NON_CHART"
  );
  for (const qi of extraction.qualityIssues) {
    issues.push(`[ALERTA] Qualidade extra\xC3\xA7\xC3\xA3o: ${qi}`);
    score -= 3;
    anomalies.push({
      type: "scale_distortion",
      severity: "ALERTA",
      action: "TRADE_COM_CAUTELA",
      detail: `Qualidade extra\xC3\xA7\xC3\xA3o: ${qi}`
    });
  }
  const last = candles[candles.length - 1];
  if (last?.possiblyForming) {
    issues.push("[ALERTA] \xC3\u0161ltimo candle possivelmente em forma\xC3\xA7\xC3\xA3o; confirma\xC3\xA7\xC3\xA3o no fechamento \xC3\xA9 recomendada.");
    score -= 6;
    checks.push({ name: "\xC3\u0161ltimo candle fechado", ok: false, detail: "\xC3\u0161ltimo candle possivelmente em forma\xC3\xA7\xC3\xA3o (borda/incompleto).", severity: "ALERTA", action: "TRADE_COM_CAUTELA", code: "LAST_CANDLE_FORMING" });
    anomalies.push({
      type: "insufficient_data",
      severity: "ALERTA",
      action: "TRADE_COM_CAUTELA",
      detail: "\xC3\u0161ltimo candle possivelmente em forma\xC3\xA7\xC3\xA3o (borda direita).",
      candleIndex: candles.length - 1
    });
  } else {
    checks.push({ name: "\xC3\u0161ltimo candle fechado", ok: true, detail: "Sem ind\xC3\xADcio forte de candle incompleto na borda direita.", severity: "INFO", action: "OK", code: "LAST_CANDLE_FORMING" });
  }
  const moduleReadiness = computeModuleReadiness(extraction, candles);
  const notReady = moduleReadiness.filter((m) => !m.ready);
  if (notReady.length > 0) {
    issues.push(`[INFO] M\xC3\xB3dulos sem dados m\xC3\xADnimos: ${notReady.map((m) => m.module).join(", ")}.`);
  }
  const fingerprint = fingerprintExtraction(extraction, candles);
  score = clamp(Math.round(score), 0, 100);
  let recommendedAction = "OK";
  for (const c of checks) {
    if (!c.ok && c.action) recommendedAction = maxAction(recommendedAction, c.action);
  }
  for (const a of anomalies) {
    recommendedAction = maxAction(recommendedAction, a.action);
  }
  if (corruptedLike || nonChartLike || (lowVariance || staticLike)) recommendedAction = "NO_TRADE";
  if (candles.length < 5 || !extraction.ok) recommendedAction = "NO_TRADE";
  const severitySummary = {
    bloqueia: checks.filter((c) => !c.ok && c.severity === "BLOQUEIA").length + anomalies.filter((a) => a.severity === "BLOQUEIA").length,
    alerta: checks.filter((c) => !c.ok && c.severity === "ALERTA").length + anomalies.filter((a) => a.severity === "ALERTA").length,
    info: checks.filter((c) => c.severity === "INFO").length
  };
  const dataClass = corruptedLike || nonChartLike || (lowVariance || staticLike) ? "corrompido" : !extraction.ok || candles.length < 10 ? "insuficiente" : "suficiente";
  const status = recommendedAction === "NO_TRADE" ? "critical" : recommendedAction === "TRADE_COM_CAUTELA" || score < 75 ? "warning" : "ok";
  const report = {
    status,
    score,
    issues: Array.from(new Set(issues)),
    checks,
    recommendedAction,
    severitySummary,
    anomalies,
    moduleReadiness,
    fingerprint,
    dataClass
  };
  const topAnomalies = anomalies.slice(0, 4).map((a) => a.detail);
  const blockedModules = moduleReadiness.filter((m) => !m.ready).map((m) => m.module);
  const result = {
    id: "dataIntegrity",
    name: "IA 00 - Integridade dos Dados",
    role: "Valida qualidade dos dados extra\xC3\xADdos (OHLC, duplicidade, ordem, completude, outliers e prontid\xC3\xA3o por m\xC3\xB3dulo)",
    status: status === "critical" ? "blocked" : "ok",
    direction: "WAIT",
    technicalConfidence: score,
    dataQuality: score,
    evidences: [
      { label: "Status integridade", value: status.toUpperCase() },
      { label: "Score integridade", value: `${score}/100` },
      { label: "A\xC3\xA7\xC3\xA3o recomendada", value: recommendedAction },
      { label: "Classe dos dados", value: dataClass },
      { label: "Candles v\xC3\xA1lidos (amostra)", value: `${Math.max(0, candles.length - invalidCandleCount)}/${candles.length}` },
      { label: "Duplicidades X", value: String(duplicateXCount) },
      { label: "Inconsist\xC3\xAAncias OHLC", value: String(invalidCandleCount) },
      { label: "Anomalias detectadas", value: String(anomalies.length) },
      { label: "M\xC3\xB3dulos sem prontid\xC3\xA3o", value: blockedModules.length > 0 ? blockedModules.join(", ") : "nenhum" },
      { label: "Fingerprint extra\xC3\xA7\xC3\xA3o", value: fingerprint.hash }
    ],
    missing: [
      ...report.issues.filter((i) => /nÃ£o identificad|insuficiente|incompleto|formaÃ§Ã£o|corrompid|nÃ£o-grÃ¡fico/i.test(i)).slice(0, 8),
      ...notReady.slice(0, 6).map((m) => `M\xC3\xB3dulo ${m.module}: ${m.reason}`)
    ],
    justification: report.issues.length === 0 ? "Dados visuais consistentes para an\xC3\xA1lise. Ainda assim, a extra\xC3\xA7\xC3\xA3o \xC3\xA9 baseada em imagem (normaliza\xC3\xA7\xC3\xA3o visual), n\xC3\xA3o em feed oficial da corretora." : `Foram detectados pontos de aten\xC3\xA7\xC3\xA3o na integridade dos dados (${recommendedAction}): ${[...report.issues.slice(0, 4), ...topAnomalies].slice(0, 5).join(" | ")}`,
    meta: { report }
  };
  return { report, result };
}

// src/lib/engine/confirmation.ts
function getMeta2(s) {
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
  const regimeMeta = getMeta2(regime);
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
  const mMeta = getMeta2(momentum);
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
  const bMeta = getMeta2(boll);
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
  const paMeta = getMeta2(pa);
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
  const tMeta = getMeta2(trend);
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

// src/lib/engine/mergeEngineWithExternal.ts
var MERGE_DECISION_MATRIX = [
  { id: "M01", when: "Modo somente local", local: "ANY", gateway: "ANY", riskBlocked: "ANY", action: "LOCAL_ONLY", result: "KEEP" },
  { id: "M02", when: "Gateway indispon\xEDvel/falhou", local: "ANY", gateway: "UNAVAILABLE", riskBlocked: "ANY", action: "GATEWAY_UNAVAILABLE", result: "KEEP" },
  { id: "M03", when: "Modo comparativo (A/B)", local: "ANY", gateway: "ANY", riskBlocked: "ANY", action: "COMPARATIVE_ONLY", result: "RECORD_ONLY" },
  { id: "M04", when: "Local WAIT por risco/dado/regime/confirma\xE7\xE3o soberana + gateway CALL/PUT", local: "WAIT", gateway: "CALL_PUT", riskBlocked: "YES", action: "PROMOTION_BLOCKED", result: "KEEP" },
  { id: "M05", when: "Local WAIT (qualquer motivo, inclusive baixa confian\xE7a) + gateway CALL/PUT: IA nunca promove sozinha; registra sugest\xE3o como contexto", local: "WAIT", gateway: "CALL_PUT", riskBlocked: "NO", action: "PROMOTION_BLOCKED", result: "KEEP" },
  { id: "M06", when: "Local WAIT + gateway CALL/PUT fraco/incompleto: n\xE3o promove e sinaliza baixa confiabilidade externa", local: "WAIT", gateway: "CALL_PUT", riskBlocked: "NO", action: "PROMOTION_BLOCKED", result: "KEEP" },
  { id: "M07", when: "Local CALL/PUT + gateway mesma dire\xE7\xE3o", local: "CALL_PUT", gateway: "SAME", riskBlocked: "ANY", action: "CONFIRMED", result: "BOOST" },
  { id: "M08", when: "Local CALL/PUT + gateway WAIT", local: "CALL_PUT", gateway: "WAIT", riskBlocked: "ANY", action: "BLOCKED_BY_GATEWAY", result: "REDUCE" },
  { id: "M09", when: "Local CALL/PUT + gateway dire\xE7\xE3o oposta", local: "CALL_PUT", gateway: "OPPOSITE", riskBlocked: "ANY", action: "CONFLICT_WAIT", result: "WAIT" },
  { id: "M10", when: "Local WAIT + gateway WAIT", local: "WAIT", gateway: "WAIT", riskBlocked: "ANY", action: "KEPT_LOCAL", result: "KEEP" }
];
function classifyBlockReason(reason) {
  const r = String(reason || "").toLowerCase();
  if (!r.trim()) return "OTHER";
  if (r.includes("timeout") || r.includes("tempo limite")) return "TIMEOUT_STAGE";
  const isConfluenceLow = r.includes("conflu");
  if (!isConfluenceLow && (r.includes("dados insuficientes") || r.includes("amostra insuficiente") || r.includes("insuficiente para an") || r.includes("insuficiente para dec") || r.includes("insuficiente para operar") || r.includes("insuficiente para aval"))) return "INSUFFICIENT_DATA";
  if (r.includes("poucos candles") || r.includes("sem candles") || r.includes("nenhum candle") || r.includes("no candles")) return "NO_CANDLES";
  if (r.includes("qualidade") && (r.includes("imagem") || r.includes("baixa"))) return "IMAGE_QUALITY_LOW";
  if (r.includes("extra\xE7") || r.includes("falha ao analisar") || r.includes("n\xE3o foi poss\xEDvel analisar")) return "EXTRACTION_FAILED";
  if (r.includes("chop")) return "REGIME_CHOP";
  if (r.includes("regime") || r.includes("transi\xE7") || r.includes("lateral")) return "REGIME_TRANSITION";
  if (r.includes("conflito estrutural") || r.includes("conflito forte") || r.includes("conflito moderado")) return "CONFLICT_STRUCTURAL";
  if (r.includes("conflu")) return "LOW_CONFLUENCE";
  if (r.includes("rr") || r.includes("risco/retorno") || r.includes("risco retorno")) return "RR_INSUFFICIENT";
  if (r.includes("gatilho") || r.includes("trigger")) return "NO_TRIGGER";
  if (r.includes("no_trade") || r.includes("n\xE3o operar")) return "RISK_NO_TRADE";
  if (r.includes("wait_confirmation") || r.includes("aguardar confirma")) return "RISK_WAIT_CONFIRMATION";
  if (r.includes("gateway") && (r.includes("indispon") || r.includes("falhou") || r.includes("timeout"))) return "GATEWAY_UNAVAILABLE";
  if (r.includes("gateway") && r.includes("conflito")) return "GATEWAY_CONFLICT";
  if (r.includes("integridade") || r.includes("corrompid")) return "DATA_INTEGRITY_CRITICAL";
  if (r.includes("cap ") || r.includes("limitado") || r.includes("cap aplicado")) return "CAP_APPLIED";
  if (r.includes("insuficiente")) return "INSUFFICIENT_DATA";
  return "OTHER";
}
function classifyBlockReasons(reasons) {
  const out = /* @__PURE__ */ new Set();
  for (const r of reasons || []) out.add(classifyBlockReason(r));
  return Array.from(out);
}
function mergeBlockCodes(...lists) {
  const out = /* @__PURE__ */ new Set();
  for (const list of lists) {
    for (const code of list || []) out.add(code);
  }
  return Array.from(out);
}
function clamp2(n, min, max) {
  return Math.max(min, Math.min(max, n));
}
function cloneResult(value) {
  if (typeof structuredClone === "function") return structuredClone(value);
  return JSON.parse(JSON.stringify(value));
}
function pushUnique(arr, value) {
  if (!value) return;
  if (!arr.includes(value)) arr.push(value);
}
function ensureConsensusCodes(result) {
  const fromReasons = classifyBlockReasons(result.consensus.blockReasons);
  const fromAudit = result.consensus.audit?.blockCodes || [];
  const fromExisting = result.consensus.blockCodes || [];
  result.consensus.blockCodes = mergeBlockCodes(fromExisting, fromReasons, fromAudit);
  if (result.consensus.audit) {
    result.consensus.audit.blockCodes = mergeBlockCodes(result.consensus.audit.blockCodes, fromReasons);
  }
}
function setFinalDirection(result, direction) {
  result.consensus.direction = direction;
  result.consensus.signal = direction === "CALL" ? "BUY" : direction === "PUT" ? "SELL" : "HOLD";
  result.direction = direction;
  result.signal = result.consensus.signal;
  if (direction === "CALL") result.trend = "ALTA";
  else if (direction === "PUT") result.trend = "BAIXA";
  else if (result.trend !== "ALTA" && result.trend !== "BAIXA") result.trend = "LATERAL";
}
function syncCanonicalScores(result) {
  result.consensus.setupQualityScore = result.consensus.setupQuality;
  result.consensus.calibratedProbability = result.consensus.statisticalProbability ?? null;
  result.setupQualityScore = result.consensus.setupQuality;
  result.confidence = result.consensus.setupQuality;
  result.calibratedProbability = result.consensus.statisticalProbability ?? null;
  result.heuristicDirectionScore = result.consensus.direction === "WAIT" ? 0 : Math.round(clamp2(result.consensus.setupQuality, 0, 100));
}
function withGatewayStage(stages) {
  const hasGateway = stages.some((s) => s.id === "gateway");
  if (hasGateway) return stages;
  const gateway = { id: "gateway", label: "IA EXTERNA (GATEWAY / FALLBACK AUTO)", status: "pending" };
  const doneIdx = stages.findIndex((s) => s.id === "done");
  if (doneIdx === -1) return [...stages, gateway];
  return [...stages.slice(0, doneIdx), gateway, ...stages.slice(doneIdx)];
}
function decisionLabel(code) {
  const map = {
    LOCAL_ONLY: "Somente local",
    GATEWAY_UNAVAILABLE: "Gateway indispon\xEDvel",
    COMPARATIVE_ONLY: "Comparativo (sem efeito)",
    CONFIRMED: "Confirmou",
    BLOCKED_BY_GATEWAY: "Bloqueou / reduziu",
    PROMOTED: "Promoveu (exce\xE7\xE3o controlada)",
    PROMOTION_BLOCKED: "N\xE3o promoveu",
    CONFLICT_WAIT: "Conflito -> WAIT",
    CONFLICT_REDUCED: "Conflito -> reduziu",
    DISAGREE_REDUCED: "Discord\xE2ncia -> reduziu",
    KEPT_LOCAL: "Manteve local"
  };
  return map[code];
}
function getRuleById(id) {
  return MERGE_DECISION_MATRIX.find((r) => r.id === id) || MERGE_DECISION_MATRIX[MERGE_DECISION_MATRIX.length - 1];
}
function normalizeMode(mode) {
  const m = String(mode || "").toLowerCase().trim();
  if (m === "local_only" || m === "somente_local" || m === "local-only") return "local_only";
  if (m === "ai_comparative" || m === "comparativo" || m === "ia_comparativa" || m === "comparative") return "ai_comparative";
  return "local_plus_ai";
}
function isGatewayResponseComplete(g) {
  if (!g || typeof g !== "object") return false;
  const hasDirection = g.direction === "CALL" || g.direction === "PUT" || g.direction === "WAIT";
  const hasConfidence = Number.isFinite(Number(g.confidence));
  const hasReasons = Array.isArray(g.reasons) && g.reasons.length > 0;
  const hasSummary = typeof g.summary === "string" && g.summary.trim().length > 0;
  const hasConfluence = g.confluenceScore != null && Number.isFinite(Number(g.confluenceScore));
  const hasNext = g.nextCandle && typeof g.nextCandle === "object";
  return hasDirection && hasConfidence && (hasReasons || hasSummary) && (hasConfluence || hasNext || Array.isArray(g.patterns));
}
function computeGatewayReliability(params) {
  const { gateway, g, local } = params;
  const factors = [];
  let score = 0.55;
  const complete = isGatewayResponseComplete(g);
  if (complete) {
    score += 0.15;
    factors.push("Resposta completa/estruturada (+)");
  } else {
    score -= 0.2;
    factors.push("Resposta parcial/incompleta (-)");
  }
  const attempts = Array.isArray(gateway.attempts) ? gateway.attempts : [];
  const fallbackUsed = attempts.some((a) => a && a.ok === false);
  if (!fallbackUsed && attempts.length > 0) {
    score += 0.08;
    factors.push("Sem fallback entre provedores (+)");
  }
  if (fallbackUsed) {
    score -= 0.05;
    factors.push("Fallback entre provedores usado (- leve)");
  }
  if (attempts.some((a) => a?.quotaOrTokenError)) {
    score -= 0.08;
    factors.push("Tentativas com quota/token (-)");
  }
  const latency = Number(gateway.latencyMs ?? gateway?.telemetry?.latencyMs ?? NaN);
  if (Number.isFinite(latency)) {
    if (latency <= 8e3) {
      score += 0.05;
      factors.push(`Lat\xEAncia boa (${Math.round(latency)}ms) (+)`);
    } else if (latency >= 25e3) {
      score -= 0.08;
      factors.push(`Lat\xEAncia alta (${Math.round(latency)}ms) (-)`);
    } else {
      factors.push(`Lat\xEAncia moderada (${Math.round(latency)}ms)`);
    }
  }
  const gConf = clamp2(Number(g?.confidence || 0), 0, 100);
  const gConfluence = typeof g?.confluenceScore === "number" ? clamp2(Number(g.confluenceScore), 0, 100) : null;
  if (gDirectionOf(g) !== "WAIT" && gConf >= 75 && (gConfluence == null || gConfluence >= 60)) {
    score += 0.05;
    factors.push("Sinal externo forte e coerente (+)");
  }
  if (gDirectionOf(g) !== "WAIT" && gConf < 60) {
    score -= 0.1;
    factors.push("Confian\xE7a externa baixa para dire\xE7\xE3o (-)");
  }
  if (gDirectionOf(g) !== "WAIT" && g?.shouldEnter === false) {
    score -= 0.08;
    factors.push("Gateway sugeriu dire\xE7\xE3o mas shouldEnter=false (-)");
  }
  const validation = gateway.validation;
  if (validation?.valid === false) {
    score -= 0.15;
    factors.push("Valida\xE7\xE3o de schema falhou (-)");
  }
  if (Array.isArray(validation?.warnings) && validation.warnings.length > 0) {
    score -= Math.min(0.08, validation.warnings.length * 0.02);
    factors.push(`Warnings de valida\xE7\xE3o (${validation.warnings.length}) (-)`);
  }
  if (validation?.downgradedToWait) {
    score -= 0.05;
    factors.push("Gateway foi rebaixado para WAIT internamente (-)");
  }
  const imageQuality = Number(local.imageQuality ?? 0);
  if (imageQuality < 45) {
    score -= 0.1;
    factors.push(`Qualidade de imagem local baixa (${imageQuality}%) (-)`);
  } else if (imageQuality >= 75) {
    score += 0.03;
    factors.push(`Qualidade de imagem local boa (${imageQuality}%) (+)`);
  }
  const reasonsText = [...Array.isArray(g?.reasons) ? g.reasons : [], ...Array.isArray(g?.reasonsWait) ? g.reasonsWait : []].join(" | ").toLowerCase();
  const internalContradiction = gDirectionOf(g) === "CALL" && /venda|put|baixa/.test(reasonsText) && /não|evit|aguard/.test(reasonsText) === false && /call|compra|alta/.test(reasonsText) === false || gDirectionOf(g) === "PUT" && /compra|call|alta/.test(reasonsText) && /não|evit|aguard/.test(reasonsText) === false && /put|venda|baixa/.test(reasonsText) === false;
  if (internalContradiction) {
    score -= 0.12;
    factors.push("Poss\xEDvel contradi\xE7\xE3o interna na resposta externa (-)");
  }
  score = clamp2(score, 0.2, 0.98);
  const label = score >= 0.72 ? "ALTA" : score >= 0.5 ? "MEDIA" : "BAIXA";
  return { score, label, factors, partial: !complete };
}
function gDirectionOf(g) {
  return g?.direction === "CALL" || g?.direction === "PUT" || g?.direction === "WAIT" ? g.direction : "WAIT";
}
function buildHardBlockAssessment(result) {
  const reasons = [];
  const blockReasons = result.consensus.blockReasons || [];
  const codes = mergeBlockCodes(result.consensus.blockCodes, classifyBlockReasons(blockReasons), result.consensus.audit?.blockCodes);
  const hardCodeSet = /* @__PURE__ */ new Set([
    "IMAGE_QUALITY_LOW",
    "NO_CANDLES",
    "EXTRACTION_FAILED",
    "INSUFFICIENT_DATA",
    "REGIME_CHOP",
    "REGIME_TRANSITION",
    "CONFLICT_STRUCTURAL",
    "DATA_INTEGRITY_CRITICAL",
    "RISK_NO_TRADE",
    "RISK_WAIT_CONFIRMATION",
    "TIMEOUT_STAGE",
    "PIPELINE_ERROR"
  ]);
  for (const c of codes) {
    if (hardCodeSet.has(c)) reasons.push(`C\xF3digo de bloqueio: ${c}`);
  }
  const blockingPatterns = /dados insuficientes|amostra insuficiente|insuficientes? para (an|decis|operar|avalia)|poucos candles|sem candles|nenhum candle|qualidade .*muito baixa|imagem .*baixa|Especialistas essenciais|Regime|lateral|chop|Eficiência direcional|integridade|bloquead|NO_TRADE|WAIT_CONFIRMATION|AGUARDAR CONFIRMA|confirmação|crítica|timeout|extraç|conflito estrutural/i;
  for (const r of blockReasons) {
    if (blockingPatterns.test(r)) reasons.push(r);
  }
  const recAction = result.consensus.diagnostics?.recommendedAction;
  if (result.consensus.noTrade === true || recAction === "NO_TRADE" || recAction === "WAIT_CONFIRMATION") {
    reasons.push(`Diagn\xF3stico/recomenda\xE7\xE3o: ${recAction || "NO_TRADE"}`);
  }
  const confirmationVerdict = String(result.specialists.find((s) => s.id === "confirmation")?.meta?.verdict ?? "").toUpperCase();
  if (confirmationVerdict === "NO_TRADE" || confirmationVerdict === "WAIT_CONFIRMATION") {
    reasons.push(`Veredito soberano de confirma\xE7\xE3o: ${confirmationVerdict}`);
  }
  const integrityAction = String(result.dataIntegrity?.recommendedAction ?? "").toUpperCase();
  if (integrityAction === "NO_TRADE") reasons.push("Integridade de dados recomendou NO_TRADE");
  const uniq = Array.from(new Set(reasons.filter(Boolean)));
  return { hardBlocked: uniq.length > 0, reasons: uniq };
}
function isLowConfidenceWaitOnly(result, hardBlocked) {
  if (result.consensus.direction !== "WAIT") return false;
  if (hardBlocked) return false;
  const reasons = (result.consensus.blockReasons || []).join(" | ").toLowerCase();
  const lowConfidenceLike = /confian|conflu|qualidade do setup|gatilho|sem trigger|aguardar confirma|indefinido|fraco/.test(reasons);
  const hasNoCriticalCodes = !mergeBlockCodes(result.consensus.blockCodes, classifyBlockReasons(result.consensus.blockReasons)).some(
    (c) => ["IMAGE_QUALITY_LOW", "NO_CANDLES", "EXTRACTION_FAILED", "INSUFFICIENT_DATA", "REGIME_CHOP", "REGIME_TRANSITION", "CONFLICT_STRUCTURAL", "DATA_INTEGRITY_CRITICAL", "RISK_NO_TRADE", "RISK_WAIT_CONFIRMATION", "TIMEOUT_STAGE", "PIPELINE_ERROR"].includes(c)
  );
  const hasSomeLocalBase = (result.consensus.totalEvaluated || 0) >= 3;
  return (lowConfidenceLike || reasons.length === 0) && hasNoCriticalCodes && hasSomeLocalBase;
}
function makeAudit(params) {
  const rule = getRuleById(params.ruleId);
  return {
    mode: params.mode,
    decision: params.decision,
    decisionLabel: decisionLabel(params.decision),
    ruleId: params.ruleId,
    matrixRule: rule.when,
    reason: params.reason,
    promoted: params.promoted ?? params.decision === "PROMOTED",
    blocked: params.blocked ?? (params.decision === "BLOCKED_BY_GATEWAY" || params.decision === "CONFLICT_WAIT" || params.decision === "PROMOTION_BLOCKED"),
    conflicted: params.conflicted ?? (params.decision === "CONFLICT_WAIT" || params.decision === "CONFLICT_REDUCED"),
    keptLocal: params.keptLocal ?? (params.decision === "KEPT_LOCAL" || params.decision === "GATEWAY_UNAVAILABLE" || params.decision === "PROMOTION_BLOCKED" || params.decision === "LOCAL_ONLY"),
    localDirection: params.localDirection,
    gatewayDirection: params.gatewayDirection,
    finalDirection: params.finalDirection,
    gatewayReliability: params.gatewayReliability ?? 0,
    gatewayReliabilityLabel: params.gatewayReliabilityLabel ?? "BAIXA",
    gatewayReliabilityFactors: params.gatewayReliabilityFactors ?? [],
    partialResponse: params.partialResponse ?? false,
    sameSignalConfidenceGap: params.sameSignalConfidenceGap ?? null,
    scoreDelta: params.scoreDelta ?? 0,
    hardBlocksDetected: params.hardBlocksDetected ?? [],
    waitPromotionAllowed: params.waitPromotionAllowed ?? false,
    timestamp: params.timestamp ?? (/* @__PURE__ */ new Date()).toISOString()
  };
}
function applyAuditToResult(result, audit) {
  result.consensus.mergeAudit = {
    mode: audit.mode,
    decision: audit.decision,
    decisionLabel: audit.decisionLabel,
    ruleId: audit.ruleId,
    matrixRule: audit.matrixRule,
    reason: audit.reason,
    promoted: audit.promoted,
    blocked: audit.blocked,
    conflicted: audit.conflicted,
    keptLocal: audit.keptLocal,
    localDirection: audit.localDirection,
    gatewayDirection: audit.gatewayDirection,
    finalDirection: audit.finalDirection,
    gatewayReliability: audit.gatewayReliability,
    gatewayReliabilityLabel: audit.gatewayReliabilityLabel,
    partialResponse: audit.partialResponse,
    scoreDelta: audit.scoreDelta,
    timestamp: audit.timestamp
  };
  const anyConsensus = result.consensus;
  anyConsensus.audit = anyConsensus.audit || {};
  anyConsensus.audit.merge = result.consensus.mergeAudit;
}
function mergeEngineWithExternal(local, gateway, options = {}) {
  const mode = normalizeMode(options.mode);
  const next = cloneResult(local);
  next.stages = withGatewayStage(next.stages);
  next.consensus.blockReasons = Array.isArray(next.consensus.blockReasons) ? [...next.consensus.blockReasons] : [];
  next.consensus.reasons = Array.isArray(next.consensus.reasons) ? [...next.consensus.reasons] : [];
  next.consensus.conflicts = Array.isArray(next.consensus.conflicts) ? [...next.consensus.conflicts] : [];
  const localDir = next.consensus.direction;
  const localQuality = next.consensus.setupQuality;
  const hardBlock = buildHardBlockAssessment(next);
  const waitPromotionAllowed = isLowConfidenceWaitOnly(next, hardBlock.hardBlocked);
  const meta = {
    applied: false,
    promoted: false,
    conflicted: false,
    finalDirection: localDir,
    blockCodes: [],
    note: "",
    decision: void 0,
    mode
  };
  if (mode === "local_only") {
    const audit2 = makeAudit({
      mode,
      decision: "LOCAL_ONLY",
      ruleId: "M01",
      reason: "Modo somente local ativo: gateway ignorado para decis\xE3o.",
      localDirection: localDir,
      gatewayDirection: null,
      finalDirection: localDir,
      hardBlocksDetected: hardBlock.reasons,
      waitPromotionAllowed,
      keptLocal: true
    });
    pushUnique(next.consensus.reasons, `Merge (somente local): gateway n\xE3o utilizado na decis\xE3o.`);
    next.stages = next.stages.map((s) => s.id === "gateway" ? { ...s, status: "skipped", detail: "Modo somente local (gateway n\xE3o aplicado)." } : s);
    applyAuditToResult(next, audit2);
    ensureConsensusCodes(next);
    syncCanonicalScores(next);
    meta.note = audit2.reason;
    meta.decision = audit2.decision;
    meta.audit = audit2;
    meta.blockCodes = next.consensus.blockCodes || [];
    meta.finalDirection = next.consensus.direction;
    return { result: next, meta };
  }
  if (!gateway.ok || !gateway.result) {
    const gErrType = String(gateway.errorType || "").trim();
    const errLabel = gErrType === "AUTH" ? "n\xE3o autorizado (token/origem)" : gErrType === "RATE_LIMIT" ? "rate limit/custo/fila" : gErrType === "TIMEOUT" ? "timeout" : gErrType === "OFFLINE" ? "offline/sem conex\xE3o" : gErrType === "INVALID_RESPONSE" || gErrType === "SCHEMA_INVALID" ? "resposta inv\xE1lida" : "indispon\xEDvel/falhou";
    next.stages = next.stages.map((s) => s.id === "gateway" ? { ...s, status: "error", detail: gateway.error || `Gateway ${errLabel} (fallback local).` } : s);
    pushUnique(next.consensus.reasons, `IA externa (gateway): ${errLabel}. ${gateway.error || "Sem resposta."} Usando apenas motor local.`);
    next.summary += ` | IA externa: fallback local (${errLabel}).`;
    next.specialists.push({
      id: "externalAi",
      name: "IA Externa (Gateway)",
      role: "Consulta a IAs externas (Claude/GPT/Gemini/OpenRouter) com fallback autom\xE1tico por token/quota",
      status: "unavailable",
      direction: "WAIT",
      technicalConfidence: 0,
      dataQuality: 0,
      evidences: (gateway.attempts || []).map((a) => ({
        label: a.name || a.provider,
        value: a.ok ? "OK" : `Falha (${a.status || "erro"})${a.quotaOrTokenError ? " [quota/token]" : ""}`,
        detail: a.error
      })),
      missing: [gateway.error || "Gateway n\xE3o configurado/dispon\xEDvel."],
      justification: "Gateway de IA n\xE3o respondeu. O resultado mostrado usa apenas o motor local.",
      meta: {
        gateway: {
          ...gateway,
          requestId: gateway.requestId ?? null,
          errorType: gateway.errorType ?? null,
          telemetry: gateway.telemetry ?? null,
          validation: gateway.validation ?? null,
          queueWaitMs: gateway.queueWaitMs ?? null,
          fallbackUsed: Array.isArray(gateway.attempts) ? gateway.attempts.some((a) => a && a.ok === false) : true
        }
      }
    });
    ensureConsensusCodes(next);
    pushUnique(next.consensus.blockCodes, "GATEWAY_UNAVAILABLE");
    syncCanonicalScores(next);
    const audit2 = makeAudit({
      mode,
      decision: "GATEWAY_UNAVAILABLE",
      ruleId: "M02",
      reason: `Gateway indispon\xEDvel (${errLabel}); resultado local mantido.`,
      localDirection: localDir,
      gatewayDirection: null,
      finalDirection: next.consensus.direction,
      hardBlocksDetected: hardBlock.reasons,
      waitPromotionAllowed,
      keptLocal: true
    });
    applyAuditToResult(next, audit2);
    meta.note = audit2.reason;
    meta.decision = audit2.decision;
    meta.audit = audit2;
    meta.blockCodes = next.consensus.blockCodes || [];
    meta.finalDirection = next.consensus.direction;
    return { result: next, meta };
  }
  const g = gateway.result;
  const gDirection = gDirectionOf(g);
  const gConf = clamp2(Number(g?.confidence || 0), 0, 100);
  const gConfluence = typeof g?.confluenceScore === "number" ? clamp2(Number(g.confluenceScore), 0, 100) : null;
  const providerLabel = `${gateway.providerName || gateway.provider || g?.providerName || "Gateway"}${gateway.model || g?.model ? ` (${gateway.model || g?.model})` : ""}`;
  const reliability = computeGatewayReliability({ gateway, g, local: next });
  const gatewayEvidences = [
    { label: "Provedor", value: providerLabel },
    { label: "Dire\xE7\xE3o IA externa", value: gDirection },
    { label: "Confian\xE7a reportada (IA externa)", value: `${gConf}% (autoavalia\xE7\xE3o do provedor, n\xE3o calibrada)` },
    { label: "Conflu\xEAncia IA externa", value: gConfluence != null ? `${gConfluence}%` : "N/D" },
    { label: "Expira\xE7\xE3o IA externa", value: g.expirationSeconds ? `${g.expirationSeconds}s` : g.expirationMinutes ? `${g.expirationMinutes} min` : "N/D" },
    { label: "Confiabilidade do merge (27.3)", value: `${Math.round(reliability.score * 100)}% (${reliability.label})` },
    ...g.marketCondition ? [{ label: "Condi\xE7\xE3o de mercado", value: String(g.marketCondition) }] : [],
    ...g.trend ? [{ label: "Tend\xEAncia (IA)", value: String(g.trend) }] : [],
    ...g.support ? [{ label: "Suporte (IA)", value: String(g.support) }] : [],
    ...g.resistance ? [{ label: "Resist\xEAncia (IA)", value: String(g.resistance) }] : [],
    ...g.entryTiming ? [{ label: "Timing de entrada (IA)", value: String(g.entryTiming) }] : [],
    ...g.nextCandle ? [{ label: "Pr\xF3ximo candle (IA)", value: `${g.nextCandle.direction} (${g.nextCandle.confidence}%)${g.nextCandle.color ? ` \u2022 ${g.nextCandle.color}` : ""}` }] : [],
    ...g.nextCandle?.reason ? [{ label: "Motivo pr\xF3ximo candle (IA)", value: String(g.nextCandle.reason).slice(0, 180) }] : [],
    ...g.invalidation ? [{ label: "Invalida\xE7\xE3o (IA)", value: String(g.invalidation).slice(0, 180) }] : [],
    ...g.summary ? [{ label: "Resumo IA externa", value: String(g.summary).slice(0, 220) }] : []
  ];
  if (g.indicators && typeof g.indicators === "object") {
    for (const [k, v] of Object.entries(g.indicators).slice(0, 8)) {
      if (v == null || String(v).trim() === "") continue;
      gatewayEvidences.push({ label: `Indicador IA: ${k}`, value: String(v).slice(0, 160) });
    }
  }
  if (Array.isArray(g.patterns) && g.patterns.length) {
    gatewayEvidences.push({ label: "Padr\xF5es (IA)", value: g.patterns.slice(0, 6).join(", ") });
  }
  if (mode === "ai_comparative") {
    const compareNote = `Modo comparativo (A/B): gateway ${gDirection} ${gConf}% (${providerLabel}) registrado sem alterar decis\xE3o local (${localDir}).`;
    pushUnique(next.consensus.reasons, compareNote);
    next.consensus.aiSummary = `${next.consensus.aiSummary} | Comparativo IA: ${gDirection} ${gConf}% (${providerLabel})`;
    next.summary = `${next.summary} | IA comparativa: ${gDirection} ${gConf}% (${providerLabel}) (sem efeito).`;
    next.stages = next.stages.map((s) => s.id === "gateway" ? { ...s, status: "done", detail: `${gDirection} ${gConf}% \u2022 ${providerLabel} (comparativo)` } : s);
    next.stages = next.stages.map((s) => s.id === "done" ? { ...s, status: "done", detail: `${next.consensus.direction} \u2022 comparativo` } : s);
    next.specialists.push({
      id: "externalAi",
      name: `IA Externa (${gateway.providerName || gateway.provider || "Gateway"})`,
      role: "An\xE1lise externa multimodal (comparativa, sem efeito no consenso)",
      status: "ok",
      direction: gDirection,
      technicalConfidence: gConf,
      dataQuality: reliability.partial ? 55 : 100,
      evidences: [...gatewayEvidences, { label: "Modo de merge", value: "comparativo (sem efeito na decis\xE3o)" }],
      missing: [],
      justification: (g.reasons && g.reasons.length ? g.reasons.join(" | ") : g.summary || "Sem justificativa textual.").slice(0, 1600),
      meta: {
        gateway: { ...gateway, requestId: gateway.requestId ?? null, gatewayVersion: gateway.gatewayVersion ?? null },
        result: g,
        attempts: gateway.attempts || [],
        mergeMode: mode,
        mergeReliability: reliability,
        comparativeOnly: true
      }
    });
    const audit2 = makeAudit({
      mode,
      decision: "COMPARATIVE_ONLY",
      ruleId: "M03",
      reason: compareNote,
      localDirection: localDir,
      gatewayDirection: gDirection,
      finalDirection: localDir,
      gatewayReliability: reliability.score,
      gatewayReliabilityLabel: reliability.label,
      gatewayReliabilityFactors: reliability.factors,
      partialResponse: reliability.partial,
      hardBlocksDetected: hardBlock.reasons,
      waitPromotionAllowed,
      keptLocal: true
    });
    applyAuditToResult(next, audit2);
    ensureConsensusCodes(next);
    syncCanonicalScores(next);
    meta.applied = false;
    meta.note = compareNote;
    meta.decision = audit2.decision;
    meta.audit = audit2;
    meta.finalDirection = localDir;
    meta.blockCodes = next.consensus.blockCodes || [];
    return { result: next, meta };
  }
  next.specialists.push({
    id: "externalAi",
    name: `IA Externa (${gateway.providerName || gateway.provider || "Gateway"})`,
    role: "An\xE1lise externa multimodal (Claude/GPT/Gemini etc.) com fallback autom\xE1tico e sa\xEDda estruturada",
    status: "ok",
    direction: gDirection,
    technicalConfidence: gConf,
    dataQuality: reliability.partial ? 55 : 100,
    evidences: gatewayEvidences,
    missing: [],
    justification: (g.reasons && g.reasons.length ? g.reasons.join(" | ") : g.summary || "Sem justificativa textual.").slice(0, 1600),
    meta: {
      gateway: {
        provider: gateway.provider,
        providerName: gateway.providerName,
        model: gateway.model,
        gatewayVersion: gateway.gatewayVersion ?? null,
        latencyMs: gateway.latencyMs,
        requestId: gateway.requestId ?? null,
        queueWaitMs: gateway.queueWaitMs ?? null,
        schemaVersion: gateway.schemaVersion ?? null,
        fallback: gateway.fallback ?? null,
        fallbackUsed: Array.isArray(gateway.attempts) ? gateway.attempts.some((a) => a && a.ok === false) : false,
        validation: gateway.validation ?? null,
        telemetry: gateway.telemetry ?? null,
        attempts: gateway.attempts || []
      },
      result: g,
      attempts: gateway.attempts || [],
      mergeMode: mode,
      mergeReliability: reliability
    }
  });
  let finalDir = localDir;
  let decision = "KEPT_LOCAL";
  let ruleId = "M10";
  let combinedNote = "";
  let scoreDelta = 0;
  const gStrong = gConf >= 75 && (gConfluence == null || gConfluence >= 60);
  const gModerate = gConf >= 60;
  const localStrong = localQuality >= 65;
  const hasShouldEnter = g?.shouldEnter !== false;
  const reliabilityFactor = reliability.score;
  if (localDir === "WAIT" && (gDirection === "CALL" || gDirection === "PUT")) {
    decision = "PROMOTION_BLOCKED";
    const reason = hardBlock.hardBlocked ? `bloqueio soberano/local: ${hardBlock.reasons.slice(0, 3).join(" | ")}` : "motor local em WAIT por seguran\xE7a/conflu\xEAncia insuficiente (IA n\xE3o pode promover WAIT sozinha)";
    const reliabilityNote = reliability.partial ? " resposta parcial" : ` confiabilidade ${Math.round(reliabilityFactor * 100)}%`;
    ruleId = hardBlock.hardBlocked ? "M04" : !gStrong || !hasShouldEnter || reliabilityFactor < 0.62 || reliability.partial ? "M06" : "M05";
    combinedNote = `IA externa (${providerLabel}) sugeriu ${gDirection} (${gConf}%,${reliabilityNote}), mas N\xC3O promoveu: ${reason}. Regra: WAIT local s\xF3 muda com confirma\xE7\xE3o do motor local.`;
    pushUnique(next.consensus.reasons, combinedNote);
    pushUnique(next.consensus.reasons, `Sugest\xE3o externa registrada apenas como contexto (n\xE3o execut\xE1vel): ${gDirection} ${gConf}%.`);
    if (hardBlock.reasons.some((r) => /NO_TRADE|RISK_NO_TRADE/i.test(r))) pushUnique(next.consensus.blockCodes, "RISK_NO_TRADE");
    if (hardBlock.reasons.some((r) => /WAIT_CONFIRMATION|RISK_WAIT_CONFIRMATION/i.test(r))) pushUnique(next.consensus.blockCodes, "RISK_WAIT_CONFIRMATION");
  } else if ((localDir === "CALL" || localDir === "PUT") && gDirection === localDir) {
    decision = "CONFIRMED";
    ruleId = "M07";
    const gap = Math.abs(gConf - localQuality);
    const sameSignalConfidenceGap = gap;
    let boost = gStrong ? 10 : gModerate ? 6 : 3;
    boost = Math.round(boost * clamp2(reliabilityFactor, 0.35, 1));
    if (reliability.partial) boost = Math.max(1, Math.round(boost * 0.6));
    if (gap >= 35) {
      const penalty = Math.round(6 + (gap - 35) * 0.15);
      scoreDelta = -penalty;
      next.consensus.setupQuality = Math.max(0, Math.round(next.consensus.setupQuality - penalty));
      next.confidence = next.consensus.setupQuality;
      combinedNote = `IA externa (${providerLabel}) confirmou dire\xE7\xE3o ${gDirection}, mas gap de confian\xE7a alto (local ${localQuality}% x IA ${gConf}%). Score reduzido por cautela.`;
      pushUnique(next.consensus.reasons, combinedNote);
      meta.conflicted = false;
      decision = "DISAGREE_REDUCED";
      ruleId = "M07";
      meta.applied = true;
      meta._gap = sameSignalConfidenceGap;
    } else {
      const caps = (next.consensus.audit?.capsApplied || []).map((c) => Number(c?.maxScore)).filter((n) => Number.isFinite(n));
      const capMax = caps.length > 0 ? Math.min(...caps) : next.consensus.blocked ? 55 : 88;
      scoreDelta = boost;
      next.consensus.setupQuality = Math.min(capMax, Math.round(next.consensus.setupQuality + boost));
      next.confidence = next.consensus.setupQuality;
      combinedNote = `IA externa (${providerLabel}) confirmou ${gDirection} (confian\xE7a ${gConf}%${gConfluence != null ? `, conflu\xEAncia ${gConfluence}%` : ""}, peso ${Math.round(reliabilityFactor * 100)}%).`;
      if (gap >= 20) {
        combinedNote += ` Gap de confian\xE7a moderado (${gap} pts): boost limitado.`;
      }
      pushUnique(next.consensus.reasons, combinedNote);
      meta._gap = sameSignalConfidenceGap;
    }
  } else if ((localDir === "CALL" || localDir === "PUT") && gDirection === "WAIT") {
    decision = "BLOCKED_BY_GATEWAY";
    ruleId = "M08";
    const penaltyBase = gConf >= 70 ? 10 : gConf >= 55 ? 6 : 3;
    const penalty = Math.round(penaltyBase * clamp2(reliabilityFactor, 0.35, 1));
    scoreDelta = -penalty;
    next.consensus.setupQuality = Math.max(0, Math.round(next.consensus.setupQuality - penalty));
    next.confidence = next.consensus.setupQuality;
    combinedNote = `IA externa (${providerLabel}) recomendou WAIT (${gConf}%). Exposi\xE7\xE3o reduzida (n\xE3o cria sinal, apenas bloqueia/reduz).`;
    pushUnique(next.consensus.reasons, combinedNote);
    if (gConf >= 70 && localQuality < 70) {
      finalDir = "WAIT";
      next.consensus.blocked = true;
      next.consensus.signal = "HOLD";
      pushUnique(next.consensus.blockReasons, "Gateway confi\xE1vel recomendou WAIT; sinal local rebaixado para WAIT por seguran\xE7a.");
      pushUnique(next.consensus.blockCodes, "GATEWAY_CONFLICT");
      combinedNote += " Sinal local rebaixado para WAIT.";
    } else if (next.consensus.setupQuality < 55) {
      finalDir = "WAIT";
      next.consensus.blocked = true;
      next.consensus.signal = "HOLD";
      pushUnique(next.consensus.blockReasons, "Qualidade caiu abaixo do m\xEDnimo seguro ap\xF3s recomenda\xE7\xE3o WAIT da IA externa.");
      combinedNote += " Qualidade abaixo do m\xEDnimo: WAIT.";
    }
  } else if ((localDir === "CALL" || localDir === "PUT") && (gDirection === "CALL" || gDirection === "PUT") && gDirection !== localDir) {
    decision = "CONFLICT_WAIT";
    ruleId = "M09";
    meta.conflicted = true;
    const gap = Math.abs(gConf - localQuality);
    combinedNote = `Conflito: motor local ${localDir} (${localQuality}%) x IA externa ${gDirection} (${providerLabel}, ${gConf}%).`;
    pushUnique(next.consensus.conflicts, combinedNote);
    finalDir = "WAIT";
    next.consensus.blocked = true;
    next.consensus.signal = "HOLD";
    pushUnique(next.consensus.blockCodes, "GATEWAY_CONFLICT");
    if (gStrong && !localStrong) {
      scoreDelta = -Math.round(Math.max(8, (localQuality - Math.min(localQuality, gConf)) * 0 + 10) * clamp2(reliabilityFactor, 0.4, 1));
      next.consensus.setupQuality = Math.max(0, Math.round(Math.min(localQuality, gConf) - 10));
      pushUnique(next.consensus.blockReasons, "Conflito forte entre motor local e IA externa; resultado ajustado para WAIT por seguran\xE7a.");
    } else if (gStrong && localStrong) {
      const penalty = Math.round(18 * clamp2(reliabilityFactor, 0.45, 1));
      scoreDelta = -penalty;
      next.consensus.setupQuality = Math.max(0, Math.round(next.consensus.setupQuality - penalty));
      pushUnique(next.consensus.blockReasons, "Conflito forte entre dois sinais de alta confian\xE7a; melhor aguardar.");
    } else {
      const penalty = Math.round(10 * clamp2(reliabilityFactor, 0.35, 1));
      scoreDelta = -penalty;
      next.consensus.setupQuality = Math.max(0, Math.round(next.consensus.setupQuality - penalty));
      pushUnique(next.consensus.blockReasons, "Conflito entre motor local e IA externa; resultado ajustado para WAIT por seguran\xE7a.");
      pushUnique(next.consensus.reasons, "Conflito moderado com IA externa: reduzir risco e aguardar confirma\xE7\xE3o extra.");
    }
    ;
    meta._gap = gap;
  } else {
    decision = "KEPT_LOCAL";
    ruleId = "M10";
    combinedNote = `IA externa (${providerLabel}) retornou ${gDirection} (confian\xE7a ${gConf}%${gConfluence != null ? `, conflu\xEAncia ${gConfluence}%` : ""}); decis\xE3o local mantida.`;
    if (localDir !== "WAIT" && gDirection === "WAIT" && gConf >= 60) {
      decision = "BLOCKED_BY_GATEWAY";
      ruleId = "M08";
      const penalty = Math.round(6 * clamp2(reliabilityFactor, 0.35, 1));
      scoreDelta = -penalty;
      next.consensus.setupQuality = Math.max(0, Math.round(next.consensus.setupQuality - penalty));
      next.confidence = next.consensus.setupQuality;
      pushUnique(next.consensus.reasons, "IA externa recomendou WAIT; reduzir exposi\xE7\xE3o.");
    }
  }
  if (finalDir !== next.consensus.direction) {
    setFinalDirection(next, finalDir);
  }
  if (g.expirationSeconds && !next.consensus.expirationSeconds) {
    next.consensus.expirationSeconds = g.expirationSeconds;
    if (!next.consensus.expirationMinutes) next.consensus.expirationMinutes = Math.round(g.expirationSeconds / 60);
  }
  if (g.expirationMinutes && !next.consensus.expirationMinutes) {
    next.consensus.expirationMinutes = g.expirationMinutes;
    next.consensus.expirationSuggestion = `${g.expirationMinutes} minuto(s) (sugerido pela IA externa)`;
    next.duration = `${g.expirationMinutes} min`;
  }
  if (g.support && (!next.support || next.support === "N/D (escala visual)")) next.support = String(g.support);
  if (g.resistance && (!next.resistance || next.resistance === "N/D (escala visual)")) next.resistance = String(g.resistance);
  if (g.marketCondition) pushUnique(next.consensus.reasons, `Contexto IA externa: ${g.marketCondition}${g.trend ? ` / tend\xEAncia ${g.trend}` : ""}.`);
  if (g.invalidation) pushUnique(next.consensus.reasons, `Invalida\xE7\xE3o (IA externa): ${String(g.invalidation).slice(0, 220)}`);
  if (Array.isArray(g.patterns) && g.patterns.length) pushUnique(next.consensus.reasons, `Padr\xF5es IA externa: ${g.patterns.slice(0, 5).join(", ")}.`);
  pushUnique(next.consensus.reasons, combinedNote);
  if (g.reasons?.length) {
    pushUnique(next.consensus.reasons, `Raz\xF5es IA externa: ${g.reasons.slice(0, 4).join(" | ")}`);
  }
  if (g.nextCandle && next.nextCandleProjection) {
    const gnc = g.nextCandle;
    const localNc = next.nextCandleProjection;
    const localNcDir = localNc.direction;
    pushUnique(next.consensus.reasons, `Pr\xF3ximo candle (IA externa ${providerLabel}): ${gnc.direction} ${gnc.confidence}%${gnc.reason ? ` \u2014 ${String(gnc.reason).slice(0, 160)}` : ""}`);
    if (gnc.direction === localNcDir && gnc.direction !== "WAIT") {
      const bumpBase = gnc.confidence >= 70 ? 5 : gnc.confidence >= 55 ? 3 : 1;
      const bump = Math.max(1, Math.round(bumpBase * clamp2(reliabilityFactor, 0.4, 1)));
      localNc.confidence = Math.min(99, localNc.confidence + bump);
      localNc.reasoning.unshift(`IA externa (${providerLabel}) confirmou proje\xE7\xE3o do pr\xF3ximo candle: ${gnc.direction} (${gnc.confidence}%).`);
      next.consensus.nextCandleDirection = localNc.direction;
      next.consensus.nextCandleConfidence = localNc.confidence;
      const caps = (next.consensus.audit?.capsApplied || []).map((c) => Number(c?.maxScore)).filter((n) => Number.isFinite(n));
      const capMax = caps.length > 0 ? Math.min(...caps) : next.consensus.blocked ? 55 : 88;
      next.consensus.setupQuality = Math.min(capMax, next.consensus.setupQuality + (gnc.confidence >= 75 ? 1 : 0));
      next.confidence = next.consensus.setupQuality;
    } else if ((gnc.direction === "CALL" || gnc.direction === "PUT") && (localNcDir === "CALL" || localNcDir === "PUT") && gnc.direction !== localNcDir) {
      const penalty = Math.round(8 * clamp2(reliabilityFactor, 0.35, 1));
      localNc.confidence = Math.max(0, localNc.confidence - penalty);
      localNc.reasoning.unshift(`Conflito na proje\xE7\xE3o do pr\xF3ximo candle: local ${localNcDir} x IA externa ${gnc.direction} (${gnc.confidence}%).`);
      pushUnique(next.consensus.conflicts, `Pr\xF3ximo candle em conflito: local ${localNcDir} x externa ${gnc.direction} (${gnc.confidence}%).`);
      next.consensus.nextCandleConfidence = localNc.confidence;
      next.consensus.setupQuality = Math.max(0, next.consensus.setupQuality - Math.round(3 * clamp2(reliabilityFactor, 0.35, 1)));
      next.confidence = next.consensus.setupQuality;
    } else if (gnc.direction !== "WAIT" && localNcDir === "WAIT" && gnc.confidence >= 70 && reliabilityFactor >= 0.65) {
      localNc.reasoning.unshift(`IA externa sugeriu pr\xF3ximo candle ${gnc.direction} (${gnc.confidence}%) enquanto proje\xE7\xE3o local estava neutra (sem promo\xE7\xE3o de dire\xE7\xE3o principal).`);
    }
  }
  next.consensus.aiSummary = `${next.consensus.aiSummary} | Externa: ${gDirection} ${gConf}% (${providerLabel})${g.nextCandle ? ` | Pr\xF3x: ${g.nextCandle.direction} ${g.nextCandle.confidence}%` : ""}`;
  next.summary = `${next.summary} | IA externa: ${gDirection} ${gConf}% (${providerLabel})${g.nextCandle ? ` | Pr\xF3x candle IA: ${g.nextCandle.direction} ${g.nextCandle.confidence}%` : ""}.`;
  next.recommendation = `${next.recommendation} Confirma\xE7\xE3o externa: ${gDirection} ${gConf}% via ${providerLabel}.${g.nextCandle ? ` Pr\xF3ximo candle (externo): ${g.nextCandle.direction} ${g.nextCandle.confidence}%.` : ""}`;
  next.stages = next.stages.map((s) => s.id === "gateway" ? { ...s, status: "done", detail: `${gDirection} ${gConf}% \u2022 ${providerLabel} (${decisionLabel(decision)})` } : s);
  if (next.consensus.direction === "WAIT") {
    next.consensus.entryTimeExact = null;
    next.consensus.entryTimeBasis = null;
  } else {
    next.consensus.entryTimeExact = null;
    next.consensus.entryTimeBasis = next.consensus.entryTimeBasis || "Sem hor\xE1rio exato: aguardar fechamento do candle atual e confirmar gatilho (sem sincroniza\xE7\xE3o com a corretora).";
    if (!next.consensus.entryWindow) {
      next.consensus.entryWindow = "Aguardar fechamento do candle atual e confirmar gatilho no pr\xF3ximo candle fechado.";
    }
  }
  ensureConsensusCodes(next);
  syncCanonicalScores(next);
  next.stages = next.stages.map((s) => s.id === "done" ? { ...s, status: "done", detail: `${next.consensus.direction} \u2022 Local + IA externa` } : s);
  const audit = makeAudit({
    mode,
    decision,
    ruleId,
    reason: combinedNote || "Merge conclu\xEDdo.",
    localDirection: localDir,
    gatewayDirection: gDirection,
    finalDirection: next.consensus.direction,
    gatewayReliability: reliability.score,
    gatewayReliabilityLabel: reliability.label,
    gatewayReliabilityFactors: reliability.factors,
    partialResponse: reliability.partial,
    sameSignalConfidenceGap: meta._gap ?? Math.abs(gConf - localQuality),
    scoreDelta,
    hardBlocksDetected: hardBlock.reasons,
    waitPromotionAllowed,
    promoted: false,
    // Regra fundamental: IA nunca promove WAIT -> CALL/PUT sozinha
    blocked: decision === "BLOCKED_BY_GATEWAY" || decision === "CONFLICT_WAIT" || decision === "PROMOTION_BLOCKED",
    conflicted: meta.conflicted || decision === "CONFLICT_WAIT",
    keptLocal: decision === "KEPT_LOCAL" || decision === "PROMOTION_BLOCKED"
  });
  applyAuditToResult(next, audit);
  meta.applied = true;
  meta.note = combinedNote;
  meta.decision = decision;
  meta.mode = mode;
  meta.audit = audit;
  meta.finalDirection = next.consensus.direction;
  meta.blockCodes = next.consensus.blockCodes || [];
  return { result: next, meta };
}

// src/lib/engine/index.ts
var DEFAULT_STAGE_TIMEOUT_MS = 0;
function makeStages() {
  return [
    { id: "loading", label: "CARREGANDO GR\xC1FICO", status: "pending" },
    { id: "visual", label: "IA VIS\xC3O: LENDO CANDLES", status: "pending" },
    { id: "integrity", label: "VALIDA\xC7\xC3O: INTEGRIDADE DOS DADOS", status: "pending" },
    { id: "colors", label: "IA VIS\xC3O: RECONHECENDO INDICADORES", status: "pending" },
    { id: "trend", label: "IA TEND\xCANCIA (EMA/ESTRUTURA)", status: "pending" },
    { id: "indicators", label: "IA MOMENTUM (RSI/BOLLINGER/CCI/W%R)", status: "pending" },
    { id: "macd", label: "IA MACD + ESTOC\xC1STICO", status: "pending" },
    { id: "priceAction", label: "IA PRICE ACTION + ESTRUTURA + FLUXO", status: "pending" },
    { id: "scalper", label: "IA SCALPER R\xC1PIDO (MICRO-SINAL)", status: "pending" },
    { id: "nextCandle", label: "IA PR\xD3XIMO CANDLE (PROJE\xC7\xC3O)", status: "pending" },
    { id: "confirmation", label: "IA CONFIRMA\xC7\xC3O (RISCOS/CONTRADI\xC7\xD5ES)", status: "pending" },
    { id: "consensus", label: "IA MASTER: CONFLU\xCANCIA FINAL", status: "pending" },
    { id: "ml", label: "IA ESTAT\xCDSTICA (ML/OPCIONAIS)", status: "pending" },
    { id: "done", label: "SINAL PRONTO", status: "pending" }
  ];
}
function updateStage(stages, id, patch) {
  return stages.map((s) => s.id === id ? { ...s, ...patch } : s);
}
function markStageRunning(stages, id, detail) {
  const now = (/* @__PURE__ */ new Date()).toISOString();
  return updateStage(stages, id, { status: "running", detail, startedAt: now, endedAt: void 0, error: void 0, timedOut: false });
}
function markStageDone(stages, id, detail, status = "done") {
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  return stages.map((s) => {
    if (s.id !== id) return s;
    const started = s.startedAt ? Date.parse(s.startedAt) : NaN;
    const ended = Date.parse(nowIso);
    const durationMs = Number.isFinite(started) ? Math.max(0, ended - started) : s.durationMs;
    return { ...s, status, detail: detail ?? s.detail, endedAt: nowIso, durationMs };
  });
}
function markStageError(stages, id, error, timedOut = false) {
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  return stages.map((s) => {
    if (s.id !== id) return s;
    const started = s.startedAt ? Date.parse(s.startedAt) : NaN;
    const ended = Date.parse(nowIso);
    const durationMs = Number.isFinite(started) ? Math.max(0, ended - started) : s.durationMs;
    return { ...s, status: "error", detail: error, error, timedOut, endedAt: nowIso, durationMs };
  });
}
function signalToTrend(signal) {
  if (signal === "BUY") return "ALTA";
  if (signal === "SELL") return "BAIXA";
  return "LATERAL";
}
function buildLegacyPatterns(pa) {
  const meta = pa.meta;
  const patterns = Array.isArray(meta?.patterns) ? meta.patterns : [];
  const names = [
    "Martelo (Hammer)",
    "Martelo invertido",
    "Estrela cadente (Shooting Star)",
    "Engolfo de alta",
    "Engolfo de baixa",
    "Doji",
    "Dragonfly Doji",
    "Gravestone Doji",
    "Harami de alta",
    "Harami de baixa",
    "Piercing Line",
    "Dark Cloud Cover",
    "Morning Star",
    "Evening Star",
    "Tr\xEAs Soldados Brancos",
    "Tr\xEAs Corvos Negros",
    "Marubozu de alta",
    "Marubozu de baixa",
    "Pin Bar comprador",
    "Pin Bar vendedor",
    "Inside Bar",
    "Outside Bar",
    "Rising Three Methods",
    "Falling Three Methods",
    "Falso rompimento de alta",
    "Falso rompimento de baixa"
  ];
  const out = [];
  const findPattern = (name) => patterns.find((p) => p.name === name || p.name?.includes(name) || name.includes(p.name));
  for (const name of names) {
    const hit = findPattern(name);
    out.push({
      name,
      description: hit?.detail || patternDescription(name),
      detected: !!hit,
      confidence: hit ? Math.round(hit.confidence) : void 0,
      quality: hit?.quality,
      potential: !!hit?.potential,
      contextAdjusted: !!hit?.contextAdjusted
    });
  }
  for (const hit of patterns) {
    if (!out.some((p) => p.name === hit.name)) {
      out.push({
        name: hit.name,
        description: hit.detail,
        detected: true,
        confidence: Math.round(hit.confidence),
        quality: hit.quality,
        potential: !!hit.potential,
        contextAdjusted: !!hit.contextAdjusted
      });
    }
  }
  return out;
}
function patternDescription(name) {
  const map = {
    "Martelo (Hammer)": "Rejei\xE7\xE3o inferior com corpo pequeno pr\xF3ximo ao topo do candle.",
    "Martelo invertido": "Sombra superior longa ap\xF3s queda; requer confirma\xE7\xE3o.",
    "Estrela cadente (Shooting Star)": "Rejei\xE7\xE3o superior ap\xF3s alta; poss\xEDvel revers\xE3o baixista.",
    "Engolfo de alta": "Candle de alta engolfa o corpo do candle de baixa anterior.",
    "Engolfo de baixa": "Candle de baixa engolfa o corpo do candle de alta anterior.",
    "Doji": "Indecis\xE3o: abertura e fechamento pr\xF3ximos.",
    "Dragonfly Doji": "Doji com pavio inferior longo; poss\xEDvel rejei\xE7\xE3o de baixa.",
    "Gravestone Doji": "Doji com pavio superior longo; poss\xEDvel rejei\xE7\xE3o de alta.",
    "Harami de alta": "Corpo pequeno de alta dentro do corpo de baixa anterior.",
    "Harami de baixa": "Corpo pequeno de baixa dentro do corpo de alta anterior.",
    "Piercing Line": "Candle de alta fecha acima da metade do candle de baixa anterior.",
    "Dark Cloud Cover": "Candle de baixa fecha abaixo da metade do candle de alta anterior.",
    "Morning Star": "Padr\xE3o de revers\xE3o de alta em 3 candles.",
    "Evening Star": "Padr\xE3o de revers\xE3o de baixa em 3 candles.",
    "Tr\xEAs Soldados Brancos": "Sequ\xEAncia de 3 candles verdes fortes.",
    "Tr\xEAs Corvos Negros": "Sequ\xEAncia de 3 candles vermelhos fortes.",
    "Marubozu de alta": "Candle verde com corpo dominante e pavios m\xEDnimos.",
    "Marubozu de baixa": "Candle vermelho com corpo dominante e pavios m\xEDnimos.",
    "Pin Bar comprador": "Longa sombra inferior com rejei\xE7\xE3o de pre\xE7os baixos.",
    "Pin Bar vendedor": "Longa sombra superior com rejei\xE7\xE3o de pre\xE7os altos.",
    "Inside Bar": "Compress\xE3o dentro do candle anterior.",
    "Outside Bar": "Expans\xE3o que rompe m\xE1xima/m\xEDnima do candle anterior.",
    "Rising Three Methods": "Continua\xE7\xE3o de alta ap\xF3s pausa corretiva curta.",
    "Falling Three Methods": "Continua\xE7\xE3o de baixa ap\xF3s pausa corretiva curta.",
    "Falso rompimento de alta": "Rompimento acima da resist\xEAncia que falha e retorna ao range.",
    "Falso rompimento de baixa": "Rompimento abaixo do suporte que falha e retorna ao range."
  };
  return map[name] || "Padr\xE3o monitorado pelo motor de price action.";
}
function buildLegacyIndicators(trend, momentum, boll, regime, visualRecognition, macdR, stochR, advR, flowR) {
  const tMeta = trend.meta;
  const mMeta = momentum.meta;
  const bMeta = boll.meta;
  const rMeta = regime.meta;
  const macdMeta = macdR?.meta || {};
  const stochMeta = stochR?.meta || {};
  const advMeta = advR?.meta || {};
  const ema20 = typeof tMeta?.ema20 === "number" ? tMeta.ema20 : null;
  const ema50 = typeof tMeta?.ema50 === "number" ? tMeta.ema50 : null;
  const ema100 = typeof tMeta?.ema100 === "number" ? tMeta.ema100 : null;
  const ema200 = typeof tMeta?.ema200 === "number" ? tMeta.ema200 : null;
  const slope20 = typeof tMeta?.slope20 === "number" ? tMeta.slope20 : null;
  const rsi14 = typeof mMeta?.rsi14 === "number" ? mMeta.rsi14 : null;
  const rsi7 = typeof mMeta?.rsi7 === "number" ? mMeta.rsi7 : null;
  const percentB = typeof bMeta?.percentB === "number" ? bMeta.percentB : null;
  const bandwidth = typeof bMeta?.bandwidth === "number" ? bMeta.bandwidth : null;
  const trendSignal = trend.direction === "CALL" ? "ALTA" : trend.direction === "PUT" ? "BAIXA" : "NEUTRO";
  const momSignal = momentum.direction === "CALL" ? "ALTA" : momentum.direction === "PUT" ? "BAIXA" : "NEUTRO";
  const bbSignal = boll.direction === "CALL" ? "ALTA" : boll.direction === "PUT" ? "BAIXA" : "NEUTRO";
  const macdSignal = macdR?.direction === "CALL" ? "ALTA" : macdR?.direction === "PUT" ? "BAIXA" : "NEUTRO";
  const stochSignal = stochR?.direction === "CALL" ? "ALTA" : stochR?.direction === "PUT" ? "BAIXA" : "NEUTRO";
  const advSignal = advR?.direction === "CALL" ? "ALTA" : advR?.direction === "PUT" ? "BAIXA" : "NEUTRO";
  const base = [
    {
      name: "RSI (14)",
      signal: momSignal,
      description: momentum.justification.split(". ").slice(0, 2).join(". ") || "Leitura de momentum RSI 14.",
      value: rsi14 !== null ? formatNum(rsi14, 2) : "N/D"
    },
    {
      name: "RSI (7)",
      signal: rsi7 !== null ? rsi7 > 55 ? "ALTA" : rsi7 < 45 ? "BAIXA" : "NEUTRO" : "NEUTRO",
      description: "RSI r\xE1pido para confirma\xE7\xE3o de momentum.",
      value: rsi7 !== null ? formatNum(rsi7, 2) : "N/D"
    },
    {
      name: "EMA 20",
      signal: trendSignal,
      description: ema20 !== null ? `EMA 20 ${slope20 !== null && slope20 > 0 ? "subindo" : slope20 !== null && slope20 < 0 ? "caindo" : "est\xE1vel"}.` : "EMA 20 indispon\xEDvel.",
      value: ema20 !== null ? formatNum(ema20, 4) : "N/D"
    },
    {
      name: "EMA 50",
      signal: trendSignal,
      description: ema50 !== null ? ema20 !== null && ema20 > ema50 ? "EMA 20 acima da EMA 50." : ema20 !== null && ema20 < ema50 ? "EMA 20 abaixo da EMA 50." : "EMAs pr\xF3ximas." : "EMA 50 indispon\xEDvel.",
      value: ema50 !== null ? formatNum(ema50, 4) : "N/D"
    },
    {
      name: "EMA 100",
      signal: ema100 !== null && ema50 !== null ? ema50 > ema100 ? "ALTA" : ema50 < ema100 ? "BAIXA" : "NEUTRO" : "NEUTRO",
      description: ema100 !== null ? "EMA 100 usada como contexto de tend\xEAncia intermedi\xE1ria." : "EMA 100 indispon\xEDvel.",
      value: ema100 !== null ? formatNum(ema100, 4) : "N/D"
    },
    {
      name: "EMA 200",
      signal: ema200 !== null && ema100 !== null ? ema100 > ema200 ? "ALTA" : ema100 < ema200 ? "BAIXA" : "NEUTRO" : "NEUTRO",
      description: ema200 !== null ? "EMA 200 usada como vi\xE9s estrutural de longo prazo." : "EMA 200 indispon\xEDvel (poucos candles).",
      value: ema200 !== null ? formatNum(ema200, 4) : "N/D"
    },
    {
      name: (() => {
        const f = typeof macdMeta?.fast === "number" ? macdMeta.fast : 12;
        const s = typeof macdMeta?.slow === "number" ? macdMeta.slow : 26;
        const sig = typeof macdMeta?.signalPeriod === "number" ? macdMeta.signalPeriod : 9;
        return `MACD (${f},${s},${sig})`;
      })(),
      signal: macdSignal,
      description: macdR?.justification?.split(". ").slice(0, 2).join(". ") || "Converg\xEAncia/diverg\xEAncia de m\xE9dias.",
      value: typeof macdMeta?.histogram === "number" ? formatNum(macdMeta.histogram, 5) : "N/D"
    },
    {
      name: "Estoc\xE1stico (14,3,3)",
      signal: stochSignal,
      description: stochR?.justification?.split(". ").slice(0, 2).join(". ") || "Oscilador estoc\xE1stico para entradas r\xE1pidas.",
      value: typeof stochMeta?.k === "number" ? `K ${formatNum(stochMeta.k, 1)} / D ${formatNum(stochMeta.d, 1)}` : "N/D"
    },
    {
      name: "Bollinger %B (20,2)",
      signal: bbSignal,
      description: boll.justification.split(". ").slice(0, 2).join(". ") || "Posi\xE7\xE3o relativa \xE0s bandas.",
      value: percentB !== null ? formatNum(percentB, 3) : "N/D"
    },
    {
      name: "ADX (14)",
      signal: "NEUTRO",
      description: rMeta?.regimeLabel ? `Regime: ${rMeta.regimeLabel}` : "For\xE7a de tend\xEAncia (ADX).",
      value: typeof rMeta?.adx14 === "number" ? formatNum(rMeta.adx14, 2) : "N/D"
    },
    {
      name: "ATR (14)",
      signal: "NEUTRO",
      description: "Volatilidade m\xE9dia (ATR).",
      value: typeof rMeta?.atr14 === "number" ? formatNum(rMeta.atr14, 5) : "N/D"
    },
    {
      name: "CCI (20)",
      signal: advSignal,
      description: "Commodity Channel Index (contexto de momentum).",
      value: typeof advMeta?.cci === "number" ? formatNum(advMeta.cci, 2) : "N/D"
    },
    {
      name: "Williams %R (14)",
      signal: typeof advMeta?.williamsR === "number" ? advMeta.williamsR < -80 ? "ALTA" : advMeta.williamsR > -20 ? "BAIXA" : "NEUTRO" : "NEUTRO",
      description: "Oscilador Williams %R.",
      value: typeof advMeta?.williamsR === "number" ? formatNum(advMeta.williamsR, 2) : "N/D"
    },
    {
      name: "VWAP (proxy, sem tick volume)",
      signal: typeof advMeta?.vwapProxy === "number" ? advSignal === "ALTA" ? "ALTA" : advSignal === "BAIXA" ? "BAIXA" : "NEUTRO" : "NEUTRO",
      description: "VWAP proxy calculado sem tick volume da corretora (aproxima\xE7\xE3o por range). N\xE3o usar como VWAP institucional.",
      value: typeof advMeta?.vwapProxy === "number" ? formatNum(advMeta.vwapProxy, 5) : typeof advMeta?.vwap === "number" ? formatNum(advMeta.vwap, 5) : "N/D"
    },
    {
      name: flowR?.meta?.source === "real" ? "OBV / Fluxo (volume da fonte)" : "OBV / Fluxo por Range (proxy)",
      signal: flowR?.direction === "CALL" ? "ALTA" : flowR?.direction === "PUT" ? "BAIXA" : "NEUTRO",
      description: flowR?.meta?.source === "real" ? "Fluxo calculado com volume fornecido pela fonte de dados." : "Proxy de fluxo baseado em range/corpo do candle (sem tick volume da corretora).",
      value: flowR?.meta?.source === "real" ? typeof flowR?.meta?.obv === "number" ? formatNum((flowR?.meta).obv, 4) : "Volume da fonte" : flowR?.meta?.inconclusiveProxy ? "Proxy inconclusivo (neutro)" : "Proxy por range"
    },
    {
      name: "Volatilidade (BB Bandwidth)",
      signal: "NEUTRO",
      description: rMeta?.regimeLabel ? `Regime: ${rMeta.regimeLabel}` : "Leitura de volatilidade por bandwidth.",
      value: bandwidth !== null ? formatNum(bandwidth, 4) : "N/D"
    }
  ];
  if (visualRecognition) {
    const vr = visualRecognition;
    const ema20v = vr.indicators.find((i) => i.indicator === "EMA20");
    const ema50v = vr.indicators.find((i) => i.indicator === "EMA50");
    const ema100v = vr.indicators.find((i) => i.indicator === "EMA100");
    const bbU = vr.indicators.find((i) => i.indicator === "BB_UPPER");
    const bbM = vr.indicators.find((i) => i.indicator === "BB_MIDDLE");
    const bbL = vr.indicators.find((i) => i.indicator === "BB_LOWER");
    const rsiV = vr.indicators.find((i) => i.indicator === "RSI");
    const mapStatus = (s) => s === "IDENTIFICADO" ? "ALTA" : s === "PARCIAL" ? "NEUTRO" : "BAIXA";
    base.push({ name: "Visual EMA 20 (cor)", signal: mapStatus(ema20v?.status), description: `Reconhecimento visual por cor/posi\xE7\xE3o (${ema20v?.expectedColor ?? "#FFD700"}).`, value: ema20v?.status ?? "N/D" });
    base.push({ name: "Visual EMA 50 (cor)", signal: mapStatus(ema50v?.status), description: `Reconhecimento visual por cor/posi\xE7\xE3o (${ema50v?.expectedColor ?? "#00BFFF"}).`, value: ema50v?.status ?? "N/D" });
    base.push({ name: "Visual EMA 100 (cor)", signal: mapStatus(ema100v?.status), description: `Reconhecimento visual por cor/posi\xE7\xE3o (${ema100v?.expectedColor ?? "#FF8C00"}).`, value: ema100v?.status ?? "N/D" });
    base.push({ name: "Visual BB Superior", signal: mapStatus(bbU?.status), description: "Banda superior identificada por cor/posi\xE7\xE3o/continuidade.", value: bbU?.status ?? "N/D" });
    base.push({ name: "Visual BB M\xE9dia", signal: mapStatus(bbM?.status), description: "Banda m\xE9dia identificada por cor/posi\xE7\xE3o/continuidade.", value: bbM?.status ?? "N/D" });
    base.push({ name: "Visual BB Inferior", signal: mapStatus(bbL?.status), description: "Banda inferior identificada por cor/posi\xE7\xE3o/continuidade.", value: bbL?.status ?? "N/D" });
    base.push({ name: "Visual RSI (linha)", signal: mapStatus(rsiV?.status), description: `Posi\xE7\xE3o visual: ${vr.rsiVisual.position}. Dire\xE7\xE3o: ${vr.rsiVisual.direction}. Sem valor num\xE9rico fabricado.`, value: rsiV?.status ?? "N/D" });
  }
  return base;
}
function buildRecommendation(direction, consensusReason, entryWindow, expirationSuggestion, setupQuality, nextCandleDirection, nextCandleConfidence, recommendedAction) {
  const nextPart = nextCandleDirection ? ` Proje\xE7\xE3o do pr\xF3ximo candle: ${nextCandleDirection}${typeof nextCandleConfidence === "number" ? ` (${nextCandleConfidence}%)` : ""}.` : "";
  if (recommendedAction === "NO_TRADE") {
    const reason = consensusReason.startsWith("NO_TRADE") ? consensusReason : `NO_TRADE \u2014 ${consensusReason}`;
    return `${reason}${nextPart}`;
  }
  if (recommendedAction === "WAIT_CONFIRMATION" || direction === "WAIT") {
    const reason = consensusReason.startsWith("WAIT") ? consensusReason : `WAIT \u2014 ${consensusReason}`;
    return `${reason}${nextPart} Aguardar confirma\xE7\xE3o no candle fechado.`;
  }
  const action = direction === "CALL" ? "CALL (compra)" : "PUT (venda)";
  const window = entryWindow ?? "Aguardar confirma\xE7\xE3o do pr\xF3ximo candle fechado.";
  const exp = expirationSuggestion ? ` Expira\xE7\xE3o sugerida (faixa): ${expirationSuggestion}.` : "";
  return `${action} identificado. Qualidade do setup: ${setupQuality}/100 (n\xE3o \xE9 probabilidade de acerto).${nextPart} ${window}${exp}`;
}
function buildSummary(direction, specialists, consensusBlockReasons, nextCandleDirection, nextCandleConfidence) {
  const trend = specialists.find((s) => s.id === "trend");
  const mom = specialists.find((s) => s.id === "momentum");
  const pa = specialists.find((s) => s.id === "priceAction");
  const macd2 = specialists.find((s) => s.id === "macd");
  const stoch = specialists.find((s) => s.id === "stochastic");
  const scalper = specialists.find((s) => s.id === "scalper");
  const master = specialists.find((s) => s.id === "master");
  const nextCandle = specialists.find((s) => s.id === "nextCandle");
  const confirmation = specialists.find((s) => s.id === "confirmation");
  const parts = [];
  parts.push(`Decis\xE3o: ${direction}.`);
  if (master) parts.push(`Master (resumo, n\xE3o decide): ${master.direction} (${master.technicalConfidence}% confian\xE7a t\xE9cnica).`);
  const nextBiasMeta = nextCandle?.meta?.nextCandleBias;
  if (nextCandleDirection) parts.push(`Pr\xF3ximo candle: vi\xE9s ${nextBiasMeta ?? nextCandleDirection}, acion\xE1vel ${nextCandleDirection}${typeof nextCandleConfidence === "number" ? ` (${nextCandleConfidence}%)` : ""}.`);
  else if (nextCandle) parts.push(`Pr\xF3ximo candle: vi\xE9s ${nextCandle.meta?.nextCandleBias ?? nextCandle.direction}, acion\xE1vel ${nextCandle.direction} (${nextCandle.technicalConfidence}%).`);
  if (trend) parts.push(`Tend\xEAncia: ${trend.direction}.`);
  if (mom) parts.push(`Momentum RSI: ${mom.direction}.`);
  if (macd2) parts.push(`MACD: ${macd2.direction}.`);
  if (stoch) parts.push(`Estoc\xE1stico: ${stoch.direction}.`);
  if (scalper) parts.push(`Scalper: ${scalper.direction}.`);
  if (pa) parts.push(`Price Action: ${priceActionSummary(pa)}.`);
  if (confirmation) parts.push(`Confirma\xE7\xE3o: ${confirmation.meta?.verdict ?? "N/D"} (${confirmation.technicalConfidence}%).`);
  if (consensusBlockReasons.length > 0) parts.push(`Avisos: ${consensusBlockReasons.slice(0, 2).join(" ")}`);
  return parts.join(" ");
}
function priceActionSummary(pa) {
  const meta = pa.meta;
  const patterns = Array.isArray(meta?.patterns) ? meta.patterns : [];
  if (patterns.length === 0) return "sem gatilho forte";
  return patterns.slice(0, 2).map((p) => p.name).join(", ");
}
function formatLevel(value, scale = "pixel-normalized") {
  if (value === null || !Number.isFinite(value)) return "N/D (escala visual)";
  if (scale === "axis-estimated") return formatNum(value, 4);
  const pct = clamp(value * 100, 0, 100);
  return `Zona relativa ${formatNum(pct, 1)}%`;
}
function computeRiskReward(direction, price, support, resistance) {
  if (price === null || support === null || resistance === null) return "N/D";
  if (direction === "CALL") {
    const reward = resistance - price;
    const risk2 = price - support;
    if (risk2 <= 0 || reward <= 0) return "N/D";
    return `1:${formatNum(reward / risk2, 2)}`;
  }
  if (direction === "PUT") {
    const reward = price - support;
    const risk2 = resistance - price;
    if (risk2 <= 0 || reward <= 0) return "N/D";
    return `1:${formatNum(reward / risk2, 2)}`;
  }
  return "N/D";
}
function yieldToUI() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}
function isAbortError(err) {
  return !!err && typeof err === "object" && (err.name === "AbortError" || err.code === "ABORT_ERR");
}
function makeAbortError(message = "An\xE1lise cancelada.") {
  const err = new Error(message);
  err.name = "AbortError";
  return err;
}
async function withTimeoutAndSignal(work, opts) {
  const timeoutMs = Math.max(0, Number(opts.timeoutMs || 0));
  if (opts.signal?.aborted) throw makeAbortError(`Etapa ${opts.stageId} cancelada antes de iniciar.`);
  let timeoutHandle = null;
  let abortHandler = null;
  const timeoutPromise = timeoutMs > 0 ? new Promise((_, reject) => {
    timeoutHandle = setTimeout(() => {
      const err = new Error(`Timeout na etapa ${opts.stageId} ap\xF3s ${timeoutMs}ms.`);
      err.name = "TimeoutError";
      reject(err);
    }, timeoutMs);
  }) : null;
  const abortPromise = opts.signal ? new Promise((_, reject) => {
    abortHandler = () => reject(makeAbortError(`Etapa ${opts.stageId} cancelada.`));
    opts.signal.addEventListener("abort", abortHandler, { once: true });
  }) : null;
  try {
    const workPromise = Promise.resolve().then(work);
    const racers = [workPromise];
    if (timeoutPromise) racers.push(timeoutPromise);
    if (abortPromise) racers.push(abortPromise);
    return await Promise.race(racers);
  } finally {
    if (timeoutHandle) clearTimeout(timeoutHandle);
    if (opts.signal && abortHandler) opts.signal.removeEventListener("abort", abortHandler);
  }
}
async function runStage(params) {
  params.setStages(markStageRunning(params.getStages(), params.id, params.detail));
  params.emit();
  try {
    const value = await withTimeoutAndSignal(params.work, { timeoutMs: params.timeoutMs, signal: params.signal, stageId: params.id });
    const detail = params.onSuccessDetail?.(value);
    params.setStages(markStageDone(params.getStages(), params.id, detail));
    params.emit();
    return value;
  } catch (error) {
    const msg = params.onErrorDetail?.(error) || (error instanceof Error ? error.message : String(error));
    const timedOut = !!error && typeof error === "object" && error.name === "TimeoutError";
    params.setStages(markStageError(params.getStages(), params.id, msg, timedOut));
    params.emit();
    throw error;
  }
}
function buildEmptyVisualRecognition(extraction, options) {
  return {
    engine: "NEXUS COLOR RECOGNITION ENGINE",
    status: "unavailable",
    overallQuality: 0,
    notes: ["Reconhecimento visual n\xE3o executado (modo r\xE1pido/teste ou entrada sem imagem)."],
    warnings: [],
    indicators: [],
    emaAlignment: {
      ema20AboveEma50: null,
      ema20AboveEma100: null,
      ema50AboveEma100: null,
      priceAboveEma20: null,
      priceAboveEma50: null,
      ema20Slope: null,
      ema50Slope: null,
      ema100Slope: null,
      separation: null,
      cross20_50: null,
      cross50_100: null,
      cross20_50Index: null,
      cross50_100Index: null
    },
    bollingerVisual: {
      upperDetected: false,
      middleDetected: false,
      lowerDetected: false,
      priceNearUpper: null,
      priceNearLower: null,
      priceOutsideUpper: null,
      priceOutsideLower: null,
      squeeze: null,
      expansion: null,
      rejectionUpper: null,
      rejectionLower: null,
      walkingUpper: null,
      walkingLower: null
    },
    rsiVisual: {
      rsiLineDetected: false,
      overboughtLineDetected: false,
      oversoldLineDetected: false,
      position: "unknown",
      direction: "unknown",
      leavingOverbought: null,
      leavingOversold: null,
      valueEstimateAllowed: false
    },
    platformUsed: options.platform && options.platform !== "auto" ? options.platform : "generic",
    platformDetected: "unknown",
    platformAutoDetected: options.platform == null || options.platform === "auto",
    legend: { detected: false, entries: [], notes: [] },
    panels: [],
    recognitionMode: options.recognitionMode ?? "hybrid"
  };
}
function computeTimings(stages) {
  const byStage = {};
  let totalMs = 0;
  for (const s of stages) {
    if (typeof s.durationMs === "number" && Number.isFinite(s.durationMs)) {
      byStage[s.id] = s.durationMs;
      totalMs += s.durationMs;
    }
  }
  return { totalMs, byStage };
}
function buildSnapshot(params) {
  const includeImage = !!params.options.snapshotIncludeImage || params.options.executionProfile === "auditoria";
  return {
    snapshotVersion: "1.0",
    createdAt: params.createdAt,
    input: {
      imageDataUrl: includeImage ? params.inputMeta?.imageDataUrl ?? null : null,
      imageHash: params.inputMeta?.imageHash ?? null,
      fileName: params.inputMeta?.fileName ?? null,
      userContext: params.options.userContext,
      options: {
        platform: params.options.platform,
        recognitionMode: params.options.recognitionMode,
        riskProfile: params.options.riskProfile,
        executionProfile: params.options.executionProfile
      }
    },
    extraction: params.extraction,
    visualRecognition: params.visualRecognition,
    specialists: params.specialists,
    consensus: params.consensus,
    gateway: null,
    result: params.result,
    timings: computeTimings(params.stages)
  };
}
function normalizeUserContext(options, extraction) {
  const uc = options.userContext || {};
  return {
    asset: uc.asset ?? extraction.asset ?? null,
    timeframe: uc.timeframe ?? extraction.timeframe ?? null,
    marketType: uc.marketType ?? extraction.marketType ?? "unknown",
    platform: uc.platform ?? options.platform ?? "auto",
    payout: typeof uc.payout === "number" && Number.isFinite(uc.payout) ? uc.payout : null,
    notes: uc.notes ?? null
  };
}
function applyCanonicalScores(result) {
  result.consensus.setupQualityScore = result.consensus.setupQuality;
  result.consensus.calibratedProbability = result.consensus.statisticalProbability ?? null;
  result.setupQualityScore = result.consensus.setupQuality;
  result.confidence = result.consensus.setupQuality;
  result.calibratedProbability = result.consensus.statisticalProbability ?? null;
  result.heuristicDirectionScore = result.consensus.direction === "WAIT" ? 0 : Math.round(clamp(result.consensus.setupQuality, 0, 100));
  const blockCodes = mergeBlockCodes(
    result.consensus.blockCodes,
    classifyBlockReasons(result.consensus.blockReasons),
    result.consensus.audit?.blockCodes
  );
  result.consensus.blockCodes = blockCodes;
  if (result.consensus.audit) {
    result.consensus.audit.blockCodes = mergeBlockCodes(result.consensus.audit.blockCodes, blockCodes);
  }
}
async function analyzeChartFromExtraction(input) {
  const options = input.options ?? {};
  const executionProfile = options.executionProfile ?? "completo";
  const recognitionMode = options.recognitionMode ?? "hybrid";
  const platform = options.platform ?? "auto";
  const analysisStartedAt = input.analysisTime ?? /* @__PURE__ */ new Date();
  const stageTimeoutMs = options.stageTimeoutMs ?? DEFAULT_STAGE_TIMEOUT_MS;
  let stages = makeStages();
  const emit = () => input.onStage?.([...stages]);
  const setStages = (next) => {
    stages = next;
  };
  emit();
  stages = markStageRunning(stages, "loading", "Carregando dados da an\xE1lise...");
  emit();
  stages = markStageDone(stages, "loading", "Dados carregados");
  stages = markStageRunning(stages, "visual", "Usando extra\xE7\xE3o fornecida...");
  emit();
  const extraction = input.extraction;
  stages = markStageDone(stages, "visual", extraction.ok ? `${extraction.candles.length} candles detectados (extra\xE7\xE3o fornecida)` : `${extraction.candles.length} candles detectados (extra\xE7\xE3o com falhas)`, extraction.ok ? "done" : "error");
  emit();
  const shouldSaveSnapshot = true;
  let snapshot;
  try {
    const dataIntegrity = await runStage({
      getStages: () => stages,
      id: "integrity",
      detail: "Validando OHLC, ordem, duplicidades e qualidade...",
      emit,
      setStages,
      timeoutMs: stageTimeoutMs,
      signal: options.signal,
      work: () => analyzeDataIntegrity(extraction, extraction.candles),
      onSuccessDetail: (v) => `Integridade ${v.report.score}/100 (${v.report.status})`
    });
    const visualRecognition = await runStage({
      getStages: () => stages,
      id: "colors",
      detail: recognitionMode === "visual_only" ? "Usando reconhecimento visual fornecido (modo visual)..." : "Usando reconhecimento visual fornecido...",
      emit,
      setStages,
      timeoutMs: stageTimeoutMs,
      signal: options.signal,
      work: () => input.visualRecognition ?? buildEmptyVisualRecognition(extraction, options),
      onSuccessDetail: (vr) => {
        const recognizedCount = vr.indicators.filter((i) => i.status === "IDENTIFICADO").length;
        const partialCount = vr.indicators.filter((i) => i.status === "PARCIAL").length;
        return `${recognizedCount} identificado(s), ${partialCount} parcial(is) | plataforma ${vr.platformUsed}${vr.platformAutoDetected ? " (auto)" : ""} | ${recognitionMode === "visual_only" ? "modo visual" : "modo h\xEDbrido"}`;
      }
    });
    const visualSpecialist = buildVisualSpecialist(extraction, visualRecognition);
    const candles = input.candles ?? extraction.candles;
    const derived = buildDerivedSeriesCache(candles);
    const closes = derived.closes;
    const lastClose = closes[closes.length - 1] ?? null;
    const regime = analyzeRegime(candles, { timeframe: extraction.timeframe });
    let higherTFBias = null;
    let higherTFStructureLabel = null;
    const mtfGroupSize = extraction.timeframe === "M1" ? 5 : extraction.timeframe === "M5" ? 3 : 0;
    if (mtfGroupSize > 1 && candles.length >= Math.max(30, mtfGroupSize * 8)) {
      const higherCandles = aggregateCandles(candles, mtfGroupSize);
      if (higherCandles.length >= 12) {
        const higherTF = analyzeStructure(higherCandles, null, {
          scale: extraction.scale,
          timeframe: extraction.timeframe === "M1" ? "M5" : "M15"
        });
        higherTFBias = higherTF.result.direction;
        higherTFStructureLabel = extraction.timeframe === "M1" ? "M5 (agregado)" : "M15 (agregado)";
        if (higherTF.structureLabel === "INDEFINIDO" && higherTFBias === "WAIT") {
          higherTFStructureLabel = `${higherTFStructureLabel} indefinido`;
        }
      }
    }
    const structure = analyzeStructure(candles, visualRecognition, {
      scale: extraction.scale,
      timeframe: extraction.timeframe,
      higherTFBias,
      higherTFStructureLabel
    });
    const regimeMeta = regime.result?.meta ?? {};
    const regimeContext = {
      timeframe: extraction.timeframe,
      regimeLabel: String(regimeMeta?.regimeLabel ?? ""),
      regimeAvoid: !!regimeMeta?.avoid,
      regimeChopStrong: !!regimeMeta?.chopStrong,
      adx14: typeof regimeMeta?.adx14 === "number" ? regimeMeta.adx14 : null,
      atrPct: typeof regimeMeta?.atrPct === "number" ? regimeMeta.atrPct : null
    };
    const trend = await runStage({
      getStages: () => stages,
      id: "trend",
      detail: "Calculando EMA 9/20/50/100/200 e contexto de tend\xEAncia...",
      emit,
      setStages,
      timeoutMs: stageTimeoutMs,
      signal: options.signal,
      work: () => analyzeTrend(candles, visualRecognition, regimeContext),
      onSuccessDetail: (v) => String(v.result.meta?.trendLabel ?? v.result.direction)
    });
    const { momentum, boll, advanced } = await runStage({
      getStages: () => stages,
      id: "indicators",
      detail: "Calculando RSI, Bollinger, CCI, Williams %R e VWAP...",
      emit,
      setStages,
      timeoutMs: stageTimeoutMs,
      signal: options.signal,
      work: () => {
        const momentum2 = analyzeMomentum(candles, visualRecognition, {
          timeframe: extraction.timeframe,
          regimeLabel: regimeContext.regimeLabel,
          regimeAvoid: regimeContext.regimeAvoid,
          regimeChopStrong: regimeContext.regimeChopStrong
        });
        const boll2 = analyzeBollinger(candles, visualRecognition, {
          timeframe: extraction.timeframe,
          regimeLabel: regimeContext.regimeLabel,
          regimeAvoid: regimeContext.regimeAvoid,
          regimeChopStrong: regimeContext.regimeChopStrong,
          marketCondition: String(trend.result.meta?.marketCondition ?? "")
        });
        const advanced2 = analyzeAdvancedMomentum(candles);
        return { momentum: momentum2, boll: boll2, advanced: advanced2 };
      },
      onSuccessDetail: (v) => `RSI ${v.momentum.result.direction}, BB ${v.boll.result.direction}, ADV ${v.advanced.result.direction}`
    });
    const { macdRes, stochRes } = await runStage({
      getStages: () => stages,
      id: "macd",
      detail: "Calculando MACD e Estoc\xE1stico...",
      emit,
      setStages,
      timeoutMs: stageTimeoutMs,
      signal: options.signal,
      work: () => {
        const macdRes2 = analyzeMacd(candles, {
          timeframe: extraction.timeframe,
          regimeLabel: regimeContext.regimeLabel,
          regimeAvoid: regimeContext.regimeAvoid,
          regimeChopStrong: regimeContext.regimeChopStrong,
          adx14: regimeContext.adx14
        });
        const stochRes2 = analyzeStochastic(candles, {
          timeframe: extraction.timeframe,
          regimeLabel: regimeContext.regimeLabel,
          regimeAvoid: regimeContext.regimeAvoid,
          regimeChopStrong: regimeContext.regimeChopStrong,
          adx14: regimeContext.adx14,
          support: structure.support,
          resistance: structure.resistance,
          trendDirection: trend.result.direction,
          marketCondition: String(trend.result.meta?.marketCondition ?? "")
        });
        return { macdRes: macdRes2, stochRes: stochRes2 };
      },
      onSuccessDetail: (v) => `MACD ${v.macdRes.result.direction}, Estoc\xE1stico ${v.stochRes.result.direction}`
    });
    const { pa, flow } = await runStage({
      getStages: () => stages,
      id: "priceAction",
      detail: "Validando padr\xF5es, estrutura, regime e fluxo...",
      emit,
      setStages,
      timeoutMs: stageTimeoutMs,
      signal: options.signal,
      work: () => {
        const pa2 = analyzePriceAction(candles, visualRecognition, {
          timeframe: extraction.timeframe,
          regimeLabel: regimeContext.regimeLabel,
          regimeAvoid: regimeContext.regimeAvoid,
          regimeChopStrong: regimeContext.regimeChopStrong,
          support: structure.support,
          resistance: structure.resistance,
          marketCondition: String(trend.result.meta?.marketCondition ?? "")
        });
        const flow2 = analyzeVolumeFlow(candles, { timeframe: extraction.timeframe, realVolumes: options.realVolumes });
        return { pa: pa2, flow: flow2 };
      },
      onSuccessDetail: (v) => `PA ${v.pa.direction}, Estrutura ${structure.result.direction}, Fluxo ${v.flow.result.direction}`
    });
    const { scalper, master } = await runStage({
      getStages: () => stages,
      id: "scalper",
      detail: "Detectando micro-sinal (confirma\xE7\xE3o de setup alinhado)...",
      emit,
      setStages,
      timeoutMs: stageTimeoutMs,
      signal: options.signal,
      work: () => {
        const scalper2 = analyzeScalper(candles, {
          trendDirection: trend.result.direction,
          structureDirection: structure.result.direction,
          regimeAvoid: regimeContext.regimeAvoid,
          regimeChopStrong: regimeContext.regimeChopStrong,
          adx14: regimeContext.adx14,
          mode: options.riskProfile === "agressivo" ? "agressivo" : "conservador"
        });
        const trendDirForMaster = trend.result.direction;
        const structureDirForMaster = structure.result.direction;
        const conflictStructuralForMaster = trendDirForMaster !== "WAIT" && structureDirForMaster !== "WAIT" && trendDirForMaster !== structureDirForMaster || regimeContext.regimeChopStrong && (trendDirForMaster === "CALL" && structureDirForMaster === "PUT" || trendDirForMaster === "PUT" && structureDirForMaster === "CALL");
        const master2 = analyzeMasterDecision(candles, {
          timeframe: extraction.timeframe,
          regimeAvoid: regimeContext.regimeAvoid,
          regimeChopStrong: regimeContext.regimeChopStrong,
          regimeLabel: regimeContext.regimeLabel,
          conflictStructural: conflictStructuralForMaster,
          dataPartial: extraction.qualityScore < 40 || extraction.candles.length < 20 || !extraction.ok,
          qualityScore: extraction.qualityScore
        });
        return { scalper: scalper2, master: master2 };
      },
      onSuccessDetail: (v) => `Scalper ${v.scalper.result.direction} (${v.scalper.result.meta?.mode ?? "conservador"}), Master ${v.master.result.direction} (resumo)`
    });
    const nextCandle = await runStage({
      getStages: () => stages,
      id: "nextCandle",
      detail: "Projetando pr\xF3ximos candles (1/2/3/5)...",
      emit,
      setStages,
      timeoutMs: stageTimeoutMs,
      signal: options.signal,
      work: () => analyzeNextCandle(candles, {
        qualityScore: extraction.qualityScore,
        dataIntegrityAction: dataIntegrity.report.recommendedAction,
        lastCandleForming: candles[candles.length - 1]?.possiblyForming,
        timeframe: extraction.timeframe
      }),
      onSuccessDetail: (v) => `vi\xE9s ${v.projection.bias} | acion\xE1vel ${v.projection.direction} | ${v.projection.confidence}% (${v.projection.confidenceRange.min}-${v.projection.confidenceRange.max}%)`
    });
    const { ml, smolvlm, chronos } = await runStage({
      getStages: () => stages,
      id: "ml",
      detail: executionProfile === "rapido" ? "Verificando modelo estat\xEDstico (modo r\xE1pido)..." : "Verificando modelo estat\xEDstico e adapters opcionais...",
      emit,
      setStages,
      timeoutMs: stageTimeoutMs,
      signal: options.signal,
      work: async () => {
        const preMlSpecialists = [trend.result, momentum.result, boll.result, advanced.result, macdRes.result, stochRes.result, pa, structure.result, regime.result, flow.result, scalper.result, nextCandle.result];
        const preMlOk = preMlSpecialists.filter((s) => s.status === "ok");
        const preMlCalls = preMlOk.filter((s) => s.direction === "CALL").length;
        const preMlPuts = preMlOk.filter((s) => s.direction === "PUT").length;
        const preMlDir = preMlCalls > preMlPuts ? "CALL" : preMlPuts > preMlCalls ? "PUT" : "WAIT";
        const preMlOpp = preMlDir === "CALL" ? preMlPuts : preMlDir === "PUT" ? preMlCalls : Math.max(preMlCalls, preMlPuts);
        const preMlDom = Math.max(preMlCalls, preMlPuts);
        const preMlConflictScore = preMlDom > 0 ? clamp(preMlOpp / preMlDom, 0, 1) : 0;
        const preMlConfluenceFamilyScore = (() => {
          const momentumDirs = [momentum.result, macdRes.result, stochRes.result, advanced.result, scalper.result];
          const momentumDir = momentumDirs.some((s) => s.direction === "CALL") && !momentumDirs.some((s) => s.direction === "PUT") ? "CALL" : momentumDirs.some((s) => s.direction === "PUT") && !momentumDirs.some((s) => s.direction === "CALL") ? "PUT" : "WAIT";
          const fams = {
            trend: trend.result.direction,
            momentum: momentumDir,
            volatility: boll.result.direction,
            structure: structure.result.direction,
            pa: pa.direction,
            flow: flow.result.direction,
            regime: regime.result.meta?.avoid ? "WAIT" : regime.result.direction
          };
          const vals = Object.values(fams);
          const c = vals.filter((v) => v === "CALL").length;
          const p = vals.filter((v) => v === "PUT").length;
          return clamp((c - p) / Math.max(1, vals.length), -1, 1);
        })();
        const mlRr = (() => {
          if (lastClose === null || structure.support === null || structure.resistance === null) return null;
          if (preMlDir === "CALL") {
            const risk2 = lastClose - structure.support;
            const reward = structure.resistance - lastClose;
            return risk2 > 0 && reward > 0 ? reward / risk2 : null;
          }
          if (preMlDir === "PUT") {
            const risk2 = structure.resistance - lastClose;
            const reward = lastClose - structure.support;
            return risk2 > 0 && reward > 0 ? reward / risk2 : null;
          }
          return null;
        })();
        const ml2 = analyzeML(candles, {
          adx14: regime.result.meta?.adx14 ?? null,
          atrPct: regime.result.meta?.atrPct ?? null,
          efficiencyRatio: regime.result.meta?.efficiency ?? null,
          support: structure.support,
          resistance: structure.resistance,
          rrRatio: mlRr,
          conflictScore: preMlConflictScore,
          confluenceFamilyScore: preMlConfluenceFamilyScore,
          regimeLabel: String(regime.result.meta?.regimeLabel ?? ""),
          regimeChop: !!regime.result.meta?.chopStrong || !!regime.result.meta?.avoid,
          marketType: extraction.marketType,
          timeframe: extraction.timeframe
        });
        if (executionProfile === "rapido") {
          const skipped = (name, role) => ({
            id: name,
            name,
            role,
            status: "skipped",
            direction: "WAIT",
            technicalConfidence: 0,
            dataQuality: 0,
            evidences: [],
            missing: ["Modo r\xE1pido: adapter opcional n\xE3o executado."],
            justification: "Adapter opcional pulado no perfil r\xE1pido."
          });
          return { ml: ml2, smolvlm: skipped("smolvlm", "Adapter opcional SmolVLM (n\xE3o executado no modo r\xE1pido)"), chronos: skipped("chronos", "Adapter opcional Chronos (n\xE3o executado no modo r\xE1pido)") };
        }
        const [smolvlm2, chronos2] = await Promise.all([
          analyzeWithSmolVLM(input.inputMeta?.imageDataUrl ?? ""),
          analyzeWithChronos(candles)
        ]);
        return { ml: ml2, smolvlm: smolvlm2, chronos: chronos2 };
      },
      onSuccessDetail: (v) => v.ml.status === "not_trained" ? "ML n\xE3o treinado / crit\xE9rios insuficientes" : v.ml.status === "blocked" ? `ML bloqueado (${v.ml.meta?.drift?.status === "high" ? "drift alto" : "dados/crit\xE9rio"})` : `ML ${v.ml.direction} (${v.ml.technicalConfidence}%)`
    });
    const confirmation = await runStage({
      getStages: () => stages,
      id: "confirmation",
      detail: "Validando conflu\xEAncia, contradi\xE7\xF5es e riscos...",
      emit,
      setStages,
      timeoutMs: stageTimeoutMs,
      signal: options.signal,
      work: () => {
        const visualOnly = recognitionMode === "visual_only";
        const markSkippedVisualOnly = (r) => {
          if (!visualOnly) return r;
          return {
            ...r,
            status: "skipped",
            direction: "WAIT",
            technicalConfidence: 0,
            justification: "[Modo somente evid\xEAncia visual] Indicador calculado desativado neste modo. " + (r.justification || ""),
            missing: [...r.missing || [], "Modo somente evid\xEAncia visual ativo: use o reconhecimento visual (cor/legenda/pain\xE9is)."],
            meta: { ...r.meta || {}, skippedByVisualOnlyMode: true }
          };
        };
        const trendR = visualOnly ? markSkippedVisualOnly(trend.result) : trend.result;
        const momentumR = visualOnly ? markSkippedVisualOnly(momentum.result) : momentum.result;
        const bollR = visualOnly ? markSkippedVisualOnly(boll.result) : boll.result;
        const advancedR = visualOnly ? markSkippedVisualOnly(advanced.result) : advanced.result;
        const macdR = visualOnly ? markSkippedVisualOnly(macdRes.result) : macdRes.result;
        const stochR = visualOnly ? markSkippedVisualOnly(stochRes.result) : stochRes.result;
        const paR = visualOnly ? markSkippedVisualOnly(pa) : pa;
        const structureR = visualOnly ? markSkippedVisualOnly(structure.result) : structure.result;
        const regimeR = visualOnly ? markSkippedVisualOnly(regime.result) : regime.result;
        const flowR = visualOnly ? markSkippedVisualOnly(flow.result) : flow.result;
        const scalperR = visualOnly ? markSkippedVisualOnly(scalper.result) : scalper.result;
        const masterR = visualOnly ? markSkippedVisualOnly(master.result) : master.result;
        const nextCandleR = visualOnly ? markSkippedVisualOnly(nextCandle.result) : nextCandle.result;
        const mlR = visualOnly ? markSkippedVisualOnly(ml) : ml;
        const smolR = visualOnly ? markSkippedVisualOnly(smolvlm) : smolvlm;
        const chronosR = visualOnly ? markSkippedVisualOnly(chronos) : chronos;
        const preConsensusSpecialists2 = [
          dataIntegrity.result,
          visualSpecialist,
          trendR,
          momentumR,
          bollR,
          advancedR,
          macdR,
          stochR,
          paR,
          structureR,
          regimeR,
          flowR,
          scalperR,
          masterR,
          nextCandleR,
          mlR,
          smolR,
          chronosR
        ];
        const bbLast = boll.series[boll.series.length - 1] ?? null;
        const bbPercentB = typeof boll.result.meta?.percentB === "number" ? boll.result.meta.percentB : bbLast?.percentB ?? null;
        const bbBandwidth = typeof boll.result.meta?.bandwidth === "number" ? boll.result.meta.bandwidth : bbLast?.bandwidth ?? null;
        const preDirs = preConsensusSpecialists2.filter((s) => s.status === "ok" && !["visual", "confirmation", "dataIntegrity", "master"].includes(s.id));
        const preCalls = preDirs.filter((s) => s.direction === "CALL").length;
        const prePuts = preDirs.filter((s) => s.direction === "PUT").length;
        const preDominant = preCalls > prePuts ? "CALL" : prePuts > preCalls ? "PUT" : "WAIT";
        const preAgree = preDirs.length > 0 ? Math.max(preCalls, prePuts) / preDirs.length : 0;
        const preRR = computeRiskReward(preDominant, lastClose, structure.support, structure.resistance);
        const preRRRatio = (() => {
          if (!preRR || preRR === "N/D") return null;
          const m = preRR.match(/1\s*:\s*([0-9.]+)/);
          return m ? Number(m[1]) : null;
        })();
        const paMeta = pa.meta || {};
        const paPatterns = Array.isArray(paMeta.patterns) ? paMeta.patterns : [];
        const hasClearTrigger = paPatterns.some((p) => p?.confirmed && p?.direction === preDominant && preDominant !== "WAIT") || preAgree >= 0.6;
        const confirmation2 = analyzeConfirmation({
          specialists: preConsensusSpecialists2,
          candles,
          extraction,
          dataIntegrity: dataIntegrity.report,
          riskProfile: options.riskProfile ?? "conservador",
          riskRewardRatio: preRRRatio,
          regimeAvoid: regimeContext.regimeAvoid || regimeContext.regimeChopStrong,
          regimeLabel: regimeContext.regimeLabel,
          adx14: regimeContext.adx14,
          bbPercentB,
          bbBandwidth,
          hasClearTrigger
        });
        return { confirmation: confirmation2, preConsensusSpecialists: preConsensusSpecialists2 };
      },
      onSuccessDetail: (v) => `${v.confirmation.meta?.verdict ?? "OK"} \u2022 score ${v.confirmation.technicalConfidence}% \u2022 ${v.confirmation.meta?.riskProfile ?? "conservador"}`
    });
    const { confirmation: confirmationResult, preConsensusSpecialists } = confirmation;
    const consensusBundle = await runStage({
      getStages: () => stages,
      id: "consensus",
      detail: "Combinando especialistas e gerando decis\xE3o final...",
      emit,
      setStages,
      timeoutMs: stageTimeoutMs,
      signal: options.signal,
      work: () => {
        const specialists2 = [...preConsensusSpecialists, confirmationResult];
        const consensus2 = buildConsensus({
          extraction,
          specialists: specialists2,
          candles,
          support: structure.support,
          resistance: structure.resistance,
          analysisTime: analysisStartedAt,
          riskProfile: options.riskProfile ?? "conservador"
        });
        return { specialists: specialists2, consensus: consensus2 };
      },
      onSuccessDetail: (v) => `${v.consensus.direction} (conflu\xEAncia ${v.consensus.agreementCount}/${v.consensus.totalEvaluated}, qualidade ${v.consensus.setupQuality})`
    });
    const { specialists, consensus } = consensusBundle;
    const signal = consensus.signal;
    const trendLabel = signalToTrend(signal);
    const summary = buildSummary(consensus.direction, specialists, consensus.blockReasons, nextCandle.projection.direction, nextCandle.projection.confidence);
    const summaryNote = consensus.diagnostics?.recommendationReason ?? (consensus.blockReasons.length > 0 ? `Avisos: ${consensus.blockReasons[0]}` : consensus.entryWindow ?? "Aguardar confirma\xE7\xE3o de candle fechado.");
    const recommendation = buildRecommendation(
      consensus.direction,
      consensus.diagnostics?.recommendationReason ?? consensus.reasons[0] ?? "",
      consensus.entryWindow,
      consensus.expirationSuggestion,
      consensus.setupQuality,
      nextCandle.projection.direction,
      nextCandle.projection.confidence,
      consensus.diagnostics?.recommendedAction
    );
    const legacyPatterns = buildLegacyPatterns(pa);
    const trendForLegacy = specialists.find((s) => s.id === "trend") ?? trend.result;
    const momentumForLegacy = specialists.find((s) => s.id === "momentum") ?? momentum.result;
    const bollForLegacy = specialists.find((s) => s.id === "bollinger") ?? boll.result;
    const regimeForLegacy = specialists.find((s) => s.id === "regime") ?? regime.result;
    const macdForLegacy = specialists.find((s) => s.id === "macd") ?? macdRes.result;
    const stochForLegacy = specialists.find((s) => s.id === "stochastic") ?? stochRes.result;
    const advForLegacy = specialists.find((s) => s.id === "advancedMomentum") ?? advanced.result;
    const flowForLegacy = specialists.find((s) => s.id === "volumeFlow") ?? flow.result;
    const legacyIndicatorsFinal = buildLegacyIndicators(trendForLegacy, momentumForLegacy, bollForLegacy, regimeForLegacy, visualRecognition, macdForLegacy, stochForLegacy, advForLegacy, flowForLegacy);
    const supportStr = structure.supportLabel && structure.supportLabel !== "N/D" ? structure.supportLabel : formatLevel(structure.support, extraction.scale);
    const resistanceStr = structure.resistanceLabel && structure.resistanceLabel !== "N/D" ? structure.resistanceLabel : formatLevel(structure.resistance, extraction.scale);
    const riskReward = computeRiskReward(consensus.direction, lastClose, structure.support, structure.resistance);
    stages = markStageDone(stages, "done", `${consensus.direction} \u2022 Expira\xE7\xE3o: ${consensus.expirationSuggestion ?? "N/D"}`);
    emit();
    const lastCandle = candles[candles.length - 1];
    const atr14 = regime.result.meta?.atr14 ?? null;
    const atrPct = typeof atr14 === "number" && lastCandle ? atr14 / Math.max(Math.abs(lastCandle.close), 1e-4) * 100 : null;
    const result = {
      signal,
      confidence: consensus.setupQuality,
      trend: trendLabel,
      support: supportStr,
      resistance: resistanceStr,
      riskReward,
      breakout: pa.justification.toLowerCase().includes("rompimento") || structure.result.evidences.some((e) => e.label === "BOS" || e.label === "Falso rompimento"),
      entryTime: getBrasiliaTimeFull(analysisStartedAt),
      duration: consensus.expirationSeconds ? consensus.expirationSeconds === 60 ? "1 min" : `${consensus.expirationSeconds} seg` : consensus.expirationMinutes ? `${consensus.expirationMinutes} min` : extraction.timeframe === "M5" ? "5 min" : extraction.timeframe === "M1" ? "1 min" : "N/D",
      durationLabel: consensus.expirationSuggestion ?? (extraction.timeframe === "M5" ? "5 MINUTOS" : extraction.timeframe === "M1" ? "1 MINUTO" : "TIMEFRAME N/D"),
      recommendation,
      summary,
      summaryNote,
      patterns: legacyPatterns,
      indicators: legacyIndicatorsFinal,
      direction: consensus.direction,
      timeframe: extraction.timeframe,
      timeframeReason: extraction.timeframeReason,
      marketType: extraction.marketType,
      imageQuality: extraction.qualityScore,
      imageQualityIssues: extraction.qualityIssues,
      extraction: {
        candlesDetected: extraction.candles.length,
        scale: extraction.scale,
        chartAreaFound: !!extraction.chartArea,
        notes: extraction.notes
      },
      visualRecognition,
      indicatorsSnapshot: {
        ema20: trend.result.meta?.ema20 ?? null,
        ema50: trend.result.meta?.ema50 ?? null,
        ema100: trend.result.meta?.ema100 ?? null,
        ema200: trend.result.meta?.ema200 ?? null,
        ema20Prev: trend.result.meta?.ema20Prev ?? null,
        ema50Prev: trend.result.meta?.ema50Prev ?? null,
        ema200Prev: trend.result.meta?.ema200Prev ?? null,
        emaSlope20: trend.result.meta?.slope20 ?? null,
        emaSlope50: trend.result.meta?.slope50 ?? null,
        emaSlope200: trend.result.meta?.slope200 ?? null,
        rsi14: momentum.result.meta?.rsi14 ?? null,
        rsi7: momentum.result.meta?.rsi7 ?? null,
        rsi14Prev: momentum.result.meta?.rsi14Prev ?? null,
        rsi7Prev: momentum.result.meta?.rsi7Prev ?? null,
        bb: boll.series[boll.series.length - 1] ? {
          period: 20,
          stdDev: 2,
          upper: boll.result.meta?.upper ?? boll.series[boll.series.length - 1].upper,
          middle: boll.result.meta?.middle ?? boll.series[boll.series.length - 1].middle,
          lower: boll.result.meta?.lower ?? boll.series[boll.series.length - 1].lower,
          bandwidth: boll.result.meta?.bandwidth ?? boll.series[boll.series.length - 1].bandwidth,
          percentB: boll.result.meta?.percentB ?? boll.series[boll.series.length - 1].percentB
        } : null,
        atr14: regime.result.meta?.atr14 ?? null,
        adx14: regime.result.meta?.adx14 ?? null,
        macdHistogram: macdRes.result.meta?.histogram ?? null,
        macdSignal: macdRes.result.meta?.signal ?? null,
        macdLine: macdRes.result.meta?.macd ?? null,
        stochK: stochRes.result.meta?.k ?? null,
        stochD: stochRes.result.meta?.d ?? null,
        cci20: advanced.result.meta?.cci ?? null,
        williamsR: advanced.result.meta?.williamsR ?? null,
        vwap: advanced.result.meta?.vwap ?? null,
        atrPct,
        atrPctOfRange: regime.result.meta?.atrPct ?? atrPct,
        priceZScore: regime.result.meta?.priceZScore ?? advanced.result.meta?.priceZScore ?? null,
        slopeNorm: regime.result.meta?.slopeNorm ?? trend.result.meta?.slopeNorm ?? null,
        efficiencyRatio: regime.result.meta?.efficiency ?? null,
        vwapIsProxy: true,
        obvIsProxy: flow.result.meta?.source !== "real",
        volumeIsProxy: flow.result.meta?.source !== "real"
      },
      specialists,
      consensus,
      nextCandleProjection: nextCandle.projection,
      stages: [...stages],
      generatedAt: analysisStartedAt.toISOString(),
      engineVersion: "3.12.0-auditoria-confiabilidade-contexto",
      schemaVersion: RESULT_SCHEMA_VERSION,
      isSimulated: false,
      dataIntegrity: dataIntegrity.report,
      confluence: consensus.confluence,
      diagnostics: consensus.diagnostics,
      engineWarnings: [...consensus.blockReasons || [], ...(dataIntegrity.report.issues || []).slice(0, 4)].slice(0, 10),
      recognitionMode,
      userContext: normalizeUserContext(options, extraction),
      setupQualityScore: consensus.setupQuality,
      heuristicDirectionScore: consensus.direction === "WAIT" ? 0 : consensus.setupQuality,
      calibratedProbability: consensus.statisticalProbability ?? null,
      executionProfile
    };
    applyCanonicalScores(result);
    if (shouldSaveSnapshot) {
      snapshot = buildSnapshot({
        createdAt: result.generatedAt,
        inputMeta: input.inputMeta,
        extraction,
        visualRecognition,
        specialists,
        consensus,
        result: null,
        stages,
        options: { ...options, executionProfile }
      });
      snapshot.result = { ...result, snapshot: void 0 };
      result.snapshot = snapshot;
    }
    return result;
  } catch (error) {
    if (isAbortError(error) || error && typeof error === "object" && error.name === "TimeoutError") {
      const msg = error instanceof Error ? error.message : String(error);
      const running = stages.find((s) => s.status === "running");
      if (running) {
        stages = markStageError(stages, running.id, msg, error?.name === "TimeoutError");
      }
      stages = markStageDone(stages, "done", `Falha: ${msg}`, "error");
      emit();
    }
    throw error;
  }
}
async function analyzeChartImage(dataUrl, onStage, options) {
  if (options?.precomputed?.extraction) {
    return analyzeChartFromExtraction({
      extraction: options.precomputed.extraction,
      visualRecognition: options.precomputed.visualRecognition ?? null,
      candles: options.precomputed.candles ?? options.precomputed.extraction.candles,
      onStage,
      options,
      analysisTime: /* @__PURE__ */ new Date(),
      inputMeta: { imageDataUrl: dataUrl || null, fileName: null }
    });
  }
  const recognitionMode = options?.recognitionMode ?? "hybrid";
  const platform = options?.platform ?? "auto";
  const stageTimeoutMs = options?.stageTimeoutMs ?? 0;
  const analysisStartedAt = /* @__PURE__ */ new Date();
  let stages = makeStages();
  const emit = () => onStage?.([...stages]);
  const setStages = (next) => {
    stages = next;
  };
  emit();
  const runBrowserStage = async (id, detail, work, onSuccess) => {
    setStages(markStageRunning(stages, id, detail));
    emit();
    try {
      const value = await withTimeoutAndSignal(work, { timeoutMs: stageTimeoutMs, signal: options?.signal, stageId: id });
      const success = onSuccess?.(value);
      const successDetail = typeof success === "string" ? success : success?.detail;
      const successStatus = typeof success === "string" ? "done" : success?.status ?? "done";
      setStages(markStageDone(stages, id, successDetail, successStatus));
      emit();
      return value;
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      const timedOut = !!error && typeof error === "object" && error.name === "TimeoutError";
      setStages(markStageError(stages, id, msg, timedOut));
      emit();
      throw error;
    }
  };
  await runBrowserStage("loading", "Carregando imagem e preparando an\xE1lise...", async () => {
    await yieldToUI();
    return true;
  }, () => "Imagem carregada");
  const extraction = await runBrowserStage("visual", "Extraindo candles e estrutura visual...", () => extractChartFromImage(dataUrl), (ex) => ({
    detail: `${ex.candles.length} candles detectados`,
    status: ex.ok ? "done" : "error"
  }));
  await yieldToUI();
  const visualRecognition = await runBrowserStage(
    "colors",
    `Reconhecendo cores e linhas de indicadores (${platform === "auto" ? "auto" : platform}, modo ${recognitionMode})...`,
    () => recognizeVisualIndicators(dataUrl, extraction, { platform, mode: recognitionMode }),
    (vr) => {
      const recognizedCount = vr.indicators.filter((i) => i.status === "IDENTIFICADO").length;
      const partialCount = vr.indicators.filter((i) => i.status === "PARCIAL").length;
      return {
        detail: `${recognizedCount} identificado(s), ${partialCount} parcial(is) | plataforma ${vr.platformUsed}${vr.platformAutoDetected ? " (auto)" : ""} | ${recognitionMode === "visual_only" ? "modo visual" : "modo h\xEDbrido"}`,
        status: vr.status === "unavailable" ? "error" : "done"
      };
    }
  );
  await yieldToUI();
  const baseStages = stages;
  const mergedOnStage = (nextStages) => {
    const byId = new Map(nextStages.map((s) => [s.id, s]));
    stages = baseStages.map((s) => {
      if (s.id === "loading" || s.id === "visual" || s.id === "colors") return s;
      return byId.get(s.id) ?? s;
    });
    for (const ns of nextStages) {
      if (!stages.some((s) => s.id === ns.id)) stages.push(ns);
    }
    emit();
  };
  const result = await analyzeChartFromExtraction({
    extraction,
    visualRecognition,
    candles: extraction.candles,
    onStage: mergedOnStage,
    options: {
      ...options,
      platform,
      recognitionMode
    },
    analysisTime: analysisStartedAt,
    inputMeta: {
      imageDataUrl: dataUrl,
      fileName: null
    }
  });
  const finalById = new Map(result.stages.map((s) => [s.id, s]));
  const mergedStages = stages.map((s) => finalById.get(s.id) ?? s);
  result.stages = mergedStages;
  return result;
}

// src/lib/engine/backtest.ts
var AUDIT_KEY = "nexus-trader-analysis-audit-v1";
var MIN_SAMPLE_DEFAULT = 30;
function hasLocalStorage() {
  try {
    if (typeof localStorage === "undefined" || !localStorage) return false;
    const k = "__nexus_ls_probe__";
    localStorage.setItem(k, "1");
    localStorage.removeItem(k);
    return true;
  } catch {
    return false;
  }
}
function safeReadStorage(key) {
  if (!hasLocalStorage()) return null;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function safeWriteStorage(key, value) {
  if (!hasLocalStorage()) return;
  try {
    localStorage.setItem(key, value);
  } catch {
  }
}
function toNumberOrNull(v) {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}
function clamp3(n, min, max) {
  return Math.max(min, Math.min(max, n));
}
function avg3(nums) {
  if (!nums.length) return null;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}
function computeStreakLosses(outcomes) {
  let max = 0;
  let cur = 0;
  for (const o of outcomes) {
    if (o === "loss") {
      cur += 1;
      if (cur > max) max = cur;
    } else {
      cur = 0;
    }
  }
  return max;
}
function loadAuditRecords() {
  try {
    const raw = safeReadStorage(AUDIT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
function saveAuditRecords(records) {
  safeWriteStorage(AUDIT_KEY, JSON.stringify(records));
}
function appendAuditRecord(result, assetOrOptions = "") {
  const opts = typeof assetOrOptions === "string" ? { asset: assetOrOptions } : assetOrOptions || {};
  const uc = opts.userContext ?? result.userContext ?? null;
  const resolvedAsset = opts.asset ?? uc?.asset ?? result.extraction ? uc?.asset ?? "" : "";
  const payoutPercent = toNumberOrNull(opts.payoutPercent) ?? toNumberOrNull(uc?.payout);
  const regime = result.specialists.find((s) => s.id === "regime")?.meta?.regimeLabel ?? (result.diagnostics?.marketState ?? null);
  const record = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt: result.generatedAt,
    asset: (resolvedAsset ?? "").trim() || null,
    timeframe: String(uc?.timeframe ?? result.timeframe ?? "UNKNOWN"),
    marketType: String(uc?.marketType ?? result.marketType ?? "unknown"),
    signal: result.signal,
    direction: result.direction,
    signalTime: result.entryTime || result.generatedAt,
    entryTime: null,
    expirationTime: null,
    expirationSeconds: toNumberOrNull(result.consensus.expirationSeconds),
    entryPrice: toNumberOrNull(opts.entryPrice),
    exitPrice: toNumberOrNull(opts.exitPrice),
    payoutPercent,
    netResult: toNumberOrNull(opts.netResult),
    resultUnit: opts.resultUnit ?? "R",
    setupQuality: result.consensus.setupQuality,
    setupQualityScore: result.setupQualityScore ?? result.consensus.setupQuality,
    heuristicDirectionScore: result.heuristicDirectionScore ?? (result.consensus.direction === "WAIT" ? 0 : result.consensus.setupQuality),
    calibratedProbability: result.calibratedProbability ?? result.consensus.statisticalProbability ?? null,
    statisticalProbability: result.consensus.statisticalProbability,
    confluenceScore: toNumberOrNull(result.confluence?.score ?? result.consensus.supportScore),
    regime: typeof regime === "string" ? regime : null,
    setupName: typeof result.consensus.audit?.playbooksDetected?.[0] === "string" ? result.consensus.audit.playbooksDetected[0] : result.consensus.reasons?.[0] ?? null,
    signalReason: result.consensus.reasons?.[0] ?? result.recommendation ?? "",
    blockReasons: [...result.consensus.blockReasons || []],
    blockCodes: result.consensus.blockCodes ?? classifyBlockReasons(result.consensus.blockReasons),
    imageQuality: result.imageQuality,
    candlesDetected: result.extraction.candlesDetected,
    engineVersion: result.engineVersion ?? null,
    schemaVersion: result.schemaVersion ?? null,
    executionProfile: result.executionProfile ?? null,
    userContext: uc,
    specialists: result.specialists.map((s) => ({
      id: s.id,
      name: s.name,
      status: s.status,
      direction: s.direction,
      technicalConfidence: s.technicalConfidence,
      dataQuality: s.dataQuality
    })),
    consensusReasons: [...result.consensus.reasons || []],
    outcome: "pending",
    actualDirection: null,
    directionalHit: null,
    financialHit: null,
    mae: toNumberOrNull(opts.mae),
    mfe: toNumberOrNull(opts.mfe),
    notes: opts.notes ?? ""
  };
  const next = [record, ...loadAuditRecords()].slice(0, 500);
  saveAuditRecords(next);
  return next;
}
function entryDirection(entry) {
  if (entry.direction) return entry.direction;
  if (entry.signal === "BUY") return "CALL";
  if (entry.signal === "SELL") return "PUT";
  return "WAIT";
}
function resultPayout(entry, fallbackPayout) {
  const p = toNumberOrNull(entry.payoutPercent);
  if (p == null) return fallbackPayout;
  return p > 1 ? p / 100 : p;
}
function computeGroupMetrics(items, payoutFallback) {
  const total = items.length;
  const wins = items.filter((e) => e.outcome === "win").length;
  const losses = items.filter((e) => e.outcome === "loss").length;
  const decided = wins + losses;
  let pnl = 0;
  let grossWin = 0;
  let grossLoss = 0;
  let winSum = 0;
  let lossSum = 0;
  const decidedOutcomes = [];
  for (const e of items) {
    if (e.outcome !== "win" && e.outcome !== "loss") continue;
    decidedOutcomes.push(e.outcome);
    const payout = resultPayout(e, payoutFallback);
    if (e.outcome === "win") {
      pnl += payout;
      grossWin += payout;
      winSum += payout;
    } else {
      pnl -= 1;
      grossLoss += 1;
      lossSum += 1;
    }
  }
  const winRate = decided > 0 ? wins / decided * 100 : null;
  const expectancy = decided > 0 ? pnl / decided : null;
  const profitFactor = grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? Infinity : null;
  return { total, wins, losses, winRate, expectancy, profitFactor, decided, pnl, grossWin, grossLoss, winSum, lossSum, decidedOutcomes };
}
function buildBreakdown(groups, payoutFallback) {
  const out = {};
  for (const [k, items] of Object.entries(groups)) {
    const m = computeGroupMetrics(items, payoutFallback);
    out[k] = { total: m.total, wins: m.wins, losses: m.losses, winRate: m.winRate, expectancy: m.expectancy, profitFactor: m.profitFactor };
  }
  return out;
}
function computeBacktestStats(entries, filters = {}) {
  const minSample = Math.max(1, Number(filters.minSampleSize ?? MIN_SAMPLE_DEFAULT));
  const filtered = entries.filter((e) => {
    if (filters.engineVersion && (e.engineVersion ?? "") !== filters.engineVersion) return false;
    if (filters.timeframe && (e.timeframe ?? "UNKNOWN") !== filters.timeframe) return false;
    if (filters.asset && (e.asset ?? "") !== filters.asset) return false;
    if (filters.marketType && (e.marketType ?? "unknown") !== filters.marketType) return false;
    if (filters.regime && (e.regime ?? "") !== filters.regime) return false;
    if (filters.setupName && (e.setupName ?? "") !== filters.setupName) return false;
    return true;
  });
  const total = filtered.length;
  const wins = filtered.filter((e) => e.outcome === "win").length;
  const losses = filtered.filter((e) => e.outcome === "loss").length;
  const pending = filtered.filter((e) => e.outcome === "pending").length;
  const decided = wins + losses;
  const winRate = decided > 0 ? wins / decided * 100 : null;
  const calls = filtered.filter((e) => entryDirection(e) === "CALL").length;
  const puts = filtered.filter((e) => entryDirection(e) === "PUT").length;
  const waits = filtered.filter((e) => entryDirection(e) === "WAIT").length;
  const setupQualities = filtered.map((e) => e.setupQuality ?? e.confidence).filter((v) => typeof v === "number");
  const avgSetupQuality = setupQualities.length ? setupQualities.reduce((a, b) => a + b, 0) / setupQualities.length : null;
  const payoutFallback = 0.8;
  let equity = 0;
  let peak = 0;
  let maxDd = 0;
  let grossWin = 0;
  let grossLoss = 0;
  let winSum = 0;
  let lossSum = 0;
  const decidedOutcomes = [];
  for (const e of filtered.filter((x) => x.outcome === "win" || x.outcome === "loss")) {
    const payout = resultPayout(e, payoutFallback);
    decidedOutcomes.push(e.outcome);
    if (e.outcome === "win") {
      equity += payout;
      grossWin += payout;
      winSum += payout;
    } else {
      equity -= 1;
      grossLoss += 1;
      lossSum += 1;
    }
    if (equity > peak) peak = equity;
    const dd = peak - equity;
    if (dd > maxDd) maxDd = dd;
  }
  const expectancy = decided > 0 ? equity / decided : null;
  const drawdown = decided > 0 ? maxDd : null;
  const profitFactor = grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? Infinity : null;
  const payoffAverage = lossSum > 0 ? winSum / Math.max(1, wins) / (lossSum / Math.max(1, losses)) : winSum > 0 ? Infinity : null;
  const maxLossStreak = computeStreakLosses(decidedOutcomes);
  const directionalDecided = filtered.filter((e) => (e.outcome === "win" || e.outcome === "loss") && (e.directionalHit === true || e.directionalHit === false));
  const directionalHits = directionalDecided.filter((e) => e.directionalHit === true).length;
  const directionalAccuracy = directionalDecided.length > 0 ? directionalHits / directionalDecided.length * 100 : winRate;
  const financialWinRate = winRate;
  const maeValues = filtered.map((e) => toNumberOrNull(e.mae)).filter((v) => v != null);
  const mfeValues = filtered.map((e) => toNumberOrNull(e.mfe)).filter((v) => v != null);
  const byTimeframe = buildBreakdown(groupBy(filtered, (e) => e.timeframe ?? "UNKNOWN"), payoutFallback);
  const bySignal = buildBreakdown(groupBy(filtered, (e) => entryDirection(e)), payoutFallback);
  const byAsset = buildBreakdown(groupBy(filtered, (e) => e.asset || "N\xC3O INFORMADO"), payoutFallback);
  const byMarketType = buildBreakdown(groupBy(filtered, (e) => e.marketType ?? "unknown"), payoutFallback);
  const byRegime = buildBreakdown(groupBy(filtered, (e) => e.regime ?? "UNKNOWN"), payoutFallback);
  const bySetup = buildBreakdown(groupBy(filtered, (e) => e.setupName ?? "UNKNOWN"), payoutFallback);
  const byEngineVersion = buildBreakdown(groupBy(filtered, (e) => e.engineVersion ?? "unknown"), payoutFallback);
  const probEntries = filtered.filter((e) => (e.outcome === "win" || e.outcome === "loss") && typeof e.statisticalProbability === "number");
  let brierScore = null;
  let logLoss = null;
  let calibrationNote;
  if (probEntries.length >= 10) {
    let brierSum = 0;
    let logSum = 0;
    for (const e of probEntries) {
      const p = clamp3(Number(e.statisticalProbability), 1e-3, 0.999);
      const y = e.outcome === "win" ? 1 : 0;
      brierSum += (p - y) * (p - y);
      logSum += -(y * Math.log(p) + (1 - y) * Math.log(1 - p));
    }
    brierScore = brierSum / probEntries.length;
    logLoss = logSum / probEntries.length;
    calibrationNote = `M\xE9tricas de calibra\xE7\xE3o calculadas com ${probEntries.length} previs\xF5es com probabilidade estat\xEDstica real.`;
  } else if (probEntries.length > 0) {
    calibrationNote = `Amostra insuficiente para calibra\xE7\xE3o estat\xEDstica (${probEntries.length} com probabilidade estat\xEDstica; m\xEDnimo recomendado 10).`;
  } else {
    calibrationNote = "Sem probabilidade estat\xEDstica registrada para calcular Brier/LogLoss. Setup quality n\xE3o \xE9 probabilidade calibrada.";
  }
  const sampleSufficient = decided >= minSample;
  const sampleWarning = sampleSufficient ? null : `Amostra insuficiente: ${decided} opera\xE7\xF5es decididas (m\xEDnimo recomendado: ${minSample}).`;
  return {
    total,
    wins,
    losses,
    pending,
    winRate,
    directionalAccuracy,
    financialWinRate,
    calls,
    puts,
    waits,
    avgSetupQuality,
    expectancy,
    payoffAverage: payoffAverage == null || !Number.isFinite(payoffAverage) ? null : payoffAverage,
    profitFactor: profitFactor == null || !Number.isFinite(profitFactor) ? null : profitFactor,
    drawdown,
    maxLossStreak,
    avgMAE: avg3(maeValues),
    avgMFE: avg3(mfeValues),
    byTimeframe,
    bySignal,
    byAsset,
    byMarketType,
    byRegime,
    bySetup,
    byEngineVersion,
    brierScore,
    logLoss,
    calibrationNote,
    sampleSize: decided,
    minimumSampleSize: minSample,
    sampleSufficient,
    sampleWarning,
    payoutAssumption: payoutFallback,
    note: sampleSufficient ? "M\xE9tricas calculadas com base em resultados registrados localmente. N\xE3o representam garantia futura." : "Amostra insuficiente para conclus\xE3o estat\xEDstica robusta. Registre mais opera\xE7\xF5es com resultado real."
  };
}
function groupBy(items, keyFn) {
  const out = {};
  for (const item of items) {
    const k = keyFn(item) || "UNKNOWN";
    out[k] ??= [];
    out[k].push(item);
  }
  return out;
}
function exportAuditRecordsJson(records = loadAuditRecords()) {
  return JSON.stringify({
    schema: "nexus-audit-export-v1",
    exportedAt: (/* @__PURE__ */ new Date()).toISOString(),
    count: records.length,
    records
  }, null, 2);
}
function importAuditRecordsJson(json) {
  try {
    const parsed = JSON.parse(json);
    const records = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.records) ? parsed.records : null;
    if (!records) return { ok: false, error: "JSON inv\xE1lido: campo records n\xE3o encontrado." };
    const sanitized = records.filter((r) => r && typeof r === "object" && typeof r.id === "string");
    saveAuditRecords(sanitized);
    return { ok: true, records: sanitized, imported: sanitized.length };
  } catch (e) {
    return { ok: false, error: e?.message || "Falha ao importar JSON." };
  }
}
function csvEscape(value) {
  const s = value == null ? "" : String(value);
  if (/[",\n;]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}
function exportAuditRecordsCsv(records = loadAuditRecords()) {
  const headers = [
    "id",
    "createdAt",
    "asset",
    "timeframe",
    "marketType",
    "signal",
    "direction",
    "signalTime",
    "entryTime",
    "expirationTime",
    "expirationSeconds",
    "entryPrice",
    "exitPrice",
    "payoutPercent",
    "netResult",
    "resultUnit",
    "setupQuality",
    "heuristicDirectionScore",
    "calibratedProbability",
    "confluenceScore",
    "regime",
    "setupName",
    "signalReason",
    "blockReasons",
    "blockCodes",
    "imageQuality",
    "candlesDetected",
    "engineVersion",
    "schemaVersion",
    "executionProfile",
    "outcome",
    "actualDirection",
    "directionalHit",
    "financialHit",
    "mae",
    "mfe",
    "notes"
  ];
  const rows = records.map((r) => headers.map((h) => {
    const v = r[h];
    if (Array.isArray(v)) return csvEscape(v.join("|"));
    if (v && typeof v === "object") return csvEscape(JSON.stringify(v));
    return csvEscape(v);
  }).join(","));
  return [headers.join(","), ...rows].join("\n");
}
function importAuditRecordsCsv(csv) {
  try {
    const lines = csv.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n").filter((l) => l.trim().length > 0);
    if (lines.length < 2) return { ok: false, error: "CSV vazio ou sem dados." };
    const headers = parseCsvLine(lines[0]);
    const records = [];
    for (let i = 1; i < lines.length; i++) {
      const cols = parseCsvLine(lines[i]);
      const obj = {};
      headers.forEach((h, idx) => {
        obj[h] = cols[idx] ?? "";
      });
      obj.expirationSeconds = obj.expirationSeconds === "" ? null : Number(obj.expirationSeconds);
      obj.entryPrice = obj.entryPrice === "" ? null : Number(obj.entryPrice);
      obj.exitPrice = obj.exitPrice === "" ? null : Number(obj.exitPrice);
      obj.payoutPercent = obj.payoutPercent === "" ? null : Number(obj.payoutPercent);
      obj.netResult = obj.netResult === "" ? null : Number(obj.netResult);
      obj.setupQuality = Number(obj.setupQuality || 0);
      obj.heuristicDirectionScore = obj.heuristicDirectionScore === "" ? void 0 : Number(obj.heuristicDirectionScore);
      obj.calibratedProbability = obj.calibratedProbability === "" ? null : Number(obj.calibratedProbability);
      obj.confluenceScore = obj.confluenceScore === "" ? null : Number(obj.confluenceScore);
      obj.imageQuality = Number(obj.imageQuality || 0);
      obj.candlesDetected = Number(obj.candlesDetected || 0);
      obj.directionalHit = obj.directionalHit === "" ? null : obj.directionalHit === "true";
      obj.financialHit = obj.financialHit === "" ? null : obj.financialHit === "true";
      obj.mae = obj.mae === "" ? null : Number(obj.mae);
      obj.mfe = obj.mfe === "" ? null : Number(obj.mfe);
      obj.blockReasons = obj.blockReasons ? String(obj.blockReasons).split("|").filter(Boolean) : [];
      obj.blockCodes = obj.blockCodes ? String(obj.blockCodes).split("|").filter(Boolean) : [];
      obj.consensusReasons = [];
      obj.specialists = [];
      if (obj.id) records.push(obj);
    }
    saveAuditRecords(records);
    return { ok: true, records, imported: records.length };
  } catch (e) {
    return { ok: false, error: e?.message || "Falha ao importar CSV." };
  }
}
function parseCsvLine(line) {
  const out = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
        continue;
      }
      if (ch === '"') {
        inQuotes = false;
        continue;
      }
      cur += ch;
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
      continue;
    }
    if (ch === ",") {
      out.push(cur);
      cur = "";
      continue;
    }
    cur += ch;
  }
  out.push(cur);
  return out;
}
function toSyntheticCandle(c, index) {
  const open = Number(c.open);
  const close = Number(c.close);
  const high = Math.max(Number(c.high), open, close);
  const low = Math.min(Number(c.low), open, close);
  const range = Math.max(high - low, 1e-7);
  const body = Math.abs(close - open);
  const color = Math.abs(close - open) < range * 0.1 ? "doji" : close >= open ? "green" : "red";
  return {
    index,
    x: index,
    open,
    high,
    low,
    close,
    bodyTop: Math.max(open, close),
    bodyBottom: Math.min(open, close),
    wickTop: high,
    wickBottom: low,
    color,
    range,
    body,
    upperWick: high - Math.max(open, close),
    lowerWick: Math.min(open, close) - low,
    possiblyForming: false
  };
}
function buildSyntheticExtraction(candles, timeframe, marketType) {
  const highs = candles.map((c) => c.high);
  const lows = candles.map((c) => c.low);
  const priceMax = highs.length ? Math.max(...highs) : 1;
  const priceMin = lows.length ? Math.min(...lows) : 0;
  return {
    ok: candles.length >= 10,
    imageWidth: 1280,
    imageHeight: 720,
    chartArea: { x: 0, y: 0, width: 1280, height: 720 },
    candles,
    priceMin,
    priceMax,
    scale: "axis-estimated",
    timeframe: timeframe ?? "UNKNOWN",
    timeframeReason: "Timeframe informado pela simula\xE7\xE3o offline (OHLC real).",
    asset: null,
    marketType: marketType ?? "unknown",
    qualityScore: 100,
    qualityIssues: [],
    notes: ["Extra\xE7\xE3o sint\xE9tica gerada a partir de OHLC real para replay determin\xEDstico."]
  };
}
function actualDirectionFromCandle(c) {
  if (c.close > c.open) return "CALL";
  if (c.close < c.open) return "PUT";
  return "DOJI";
}
async function simulateOfflineBacktest(inputCandles, options) {
  const windowSize = Math.max(30, Math.floor(options.windowSize ?? 80));
  const step = Math.max(1, Math.floor(options.step ?? 1));
  const payoutPercent = typeof options.payoutPercent === "number" ? options.payoutPercent : 80;
  const payout = payoutPercent > 1 ? payoutPercent / 100 : payoutPercent;
  const trades = [];
  let wins = 0;
  let losses = 0;
  let pushes = 0;
  let skipped = 0;
  let equity = 0;
  let peak = 0;
  let maxDrawdown = 0;
  let grossWin = 0;
  let grossLoss = 0;
  const lossStreakOutcomes = [];
  const byRegime = {};
  for (let end = windowSize; end < inputCandles.length; end += step) {
    const window = inputCandles.slice(end - windowSize, end);
    const next = inputCandles[end];
    const synthetic = window.map(toSyntheticCandle);
    const extraction = buildSyntheticExtraction(synthetic, options.timeframe, options.marketType);
    const result = await options.runner({
      extraction,
      candles: synthetic,
      options: {
        riskProfile: options.riskProfile ?? "conservador",
        executionProfile: options.executionProfile ?? "completo",
        userContext: {
          asset: options.asset ?? null,
          timeframe: options.timeframe ?? "UNKNOWN",
          marketType: options.marketType ?? "unknown",
          payout: payoutPercent
        }
      }
    });
    const dir = result.consensus.direction;
    const actual = actualDirectionFromCandle(next);
    let outcome = "skipped";
    let netResult = 0;
    if (dir === "WAIT") {
      skipped++;
      outcome = "skipped";
    } else if (actual === "DOJI") {
      pushes++;
      outcome = "push";
      netResult = 0;
    } else if (dir === actual) {
      wins++;
      outcome = "win";
      netResult = payout;
      equity += payout;
      grossWin += payout;
      lossStreakOutcomes.push("win");
    } else {
      losses++;
      outcome = "loss";
      netResult = -1;
      equity -= 1;
      grossLoss += 1;
      lossStreakOutcomes.push("loss");
    }
    if (equity > peak) peak = equity;
    const dd = peak - equity;
    if (dd > maxDrawdown) maxDrawdown = dd;
    const regime = result.specialists.find((s) => s.id === "regime")?.meta?.regimeLabel ?? "UNKNOWN";
    const regimeKey = String(regime || "UNKNOWN");
    byRegime[regimeKey] ??= { total: 0, wins: 0, losses: 0, winRate: null, expectancy: null };
    const g = byRegime[regimeKey];
    if (outcome !== "skipped") {
      g.total++;
      if (outcome === "win") g.wins++;
      if (outcome === "loss") g.losses++;
    }
    trades.push({
      index: end,
      timestamp: next.timestamp,
      direction: dir,
      actualDirection: actual,
      outcome,
      payoutPercent,
      netResult,
      setupQuality: result.consensus.setupQuality,
      reason: result.consensus.reasons?.[0] ?? "",
      regime: regimeKey
    });
  }
  for (const g of Object.values(byRegime)) {
    const d = g.wins + g.losses;
    g.winRate = d > 0 ? g.wins / d * 100 : null;
    const pnl = g.wins * payout - g.losses;
    g.expectancy = d > 0 ? pnl / d : null;
  }
  const evaluated = wins + losses;
  return {
    totalBars: inputCandles.length,
    evaluated,
    wins,
    losses,
    pushes,
    skipped,
    winRate: evaluated > 0 ? wins / evaluated * 100 : null,
    directionalAccuracy: evaluated > 0 ? wins / evaluated * 100 : null,
    expectancy: evaluated > 0 ? (wins * payout - losses) / evaluated : null,
    profitFactor: grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? null : null,
    maxDrawdown: evaluated > 0 ? maxDrawdown : null,
    maxLossStreak: computeStreakLosses(lossStreakOutcomes),
    byRegime,
    trades,
    reproducible: true,
    note: evaluated < 20 ? "Amostra insuficiente para conclus\xE3o robusta. Replay offline conclu\xEDdo de forma reproduz\xEDvel." : "Replay offline conclu\xEDdo de forma reproduz\xEDvel sobre OHLC real fornecido."
  };
}

// src/__test_part7__.ts
function makeCandles(n = 80) {
  const out = [];
  let price = 100;
  for (let i = 0; i < n; i++) {
    const drift = Math.sin(i / 6) * 0.3 + 0.05;
    const open = price;
    const close = price + drift;
    const high = Math.max(open, close) + 0.2;
    const low = Math.min(open, close) - 0.2;
    const range = Math.max(high - low, 1e-4);
    const body = Math.abs(close - open);
    out.push({
      index: i,
      x: i,
      open,
      high,
      low,
      close,
      bodyTop: Math.max(open, close),
      bodyBottom: Math.min(open, close),
      wickTop: high,
      wickBottom: low,
      color: close >= open ? "green" : "red",
      range,
      body,
      upperWick: high - Math.max(open, close),
      lowerWick: Math.min(open, close) - low,
      possiblyForming: false
    });
    price = close;
  }
  return out;
}
function makeExtraction(candles) {
  const highs = candles.map((c) => c.high);
  const lows = candles.map((c) => c.low);
  return {
    ok: true,
    imageWidth: 1280,
    imageHeight: 720,
    chartArea: { x: 0, y: 0, width: 1280, height: 720 },
    candles,
    priceMin: Math.min(...lows),
    priceMax: Math.max(...highs),
    scale: "axis-estimated",
    timeframe: "M1",
    timeframeReason: "Teste sint\xE9tico",
    asset: "EURUSD",
    marketType: "standard",
    qualityScore: 92,
    qualityIssues: [],
    notes: ["synthetic test"]
  };
}
function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERT FAIL: ${msg}`);
}
async function main() {
  const candles = makeCandles(90);
  const extraction = makeExtraction(candles);
  const result = await analyzeChartFromExtraction({
    extraction,
    candles,
    options: {
      riskProfile: "conservador",
      executionProfile: "auditoria",
      userContext: { asset: "EURUSD", payout: 87, marketType: "standard", platform: "generic" },
      saveSnapshot: true
    }
  });
  assert(result.schemaVersion === "2.0.0", "schemaVersion presente");
  assert(typeof result.setupQualityScore === "number", "setupQualityScore presente");
  assert(typeof result.heuristicDirectionScore === "number", "heuristicDirectionScore presente");
  assert(result.calibratedProbability === null || typeof result.calibratedProbability === "number", "calibratedProbability presente");
  assert(result.userContext?.asset === "EURUSD", "userContext.asset flui");
  assert(result.userContext?.payout === 87, "userContext.payout flui");
  assert(result.executionProfile === "auditoria", "executionProfile presente");
  assert(result.snapshot?.snapshotVersion === "1.0", "snapshot salvo em modo auditoria");
  assert(Array.isArray(result.consensus.blockCodes), "blockCodes presentes");
  assert(result.consensus.setupQualityScore === result.consensus.setupQuality, "alias setupQualityScore sincronizado");
  const result2 = await analyzeChartImage("", void 0, {
    precomputed: { extraction, candles },
    riskProfile: "moderado",
    executionProfile: "completo",
    userContext: { asset: "BTCUSDT", payout: 80, marketType: "otc", platform: "generic" }
  });
  assert(result2.userContext?.asset === "BTCUSDT", "analyzeChartImage precomputed funciona");
  assert(result2.schemaVersion === "2.0.0", "schemaVersion no wrapper");
  const merged = mergeEngineWithExternal(result2, {
    ok: true,
    provider: "test",
    providerName: "TestAI",
    model: "test-model",
    result: {
      direction: "CALL",
      confidence: 78,
      confluenceScore: 70,
      shouldEnter: true,
      expirationSeconds: 60,
      reasons: ["teste"],
      summary: "teste"
    }
  });
  assert(merged.result.specialists.some((s) => s.id === "externalAi"), "merge adiciona especialista externo");
  assert(Array.isArray(merged.result.consensus.blockCodes), "merge preserva blockCodes");
  const mem = {};
  globalThis.localStorage = {
    getItem: (k) => k in mem ? mem[k] : null,
    setItem: (k, v) => {
      mem[k] = String(v);
    },
    removeItem: (k) => {
      delete mem[k];
    },
    clear: () => {
      for (const k of Object.keys(mem)) delete mem[k];
    }
  };
  saveAuditRecords([]);
  appendAuditRecord(result, { asset: "EURUSD", userContext: result.userContext ?? null, payoutPercent: 87 });
  const records = loadAuditRecords();
  assert(records.length === 1, "audit record salvo");
  assert(records[0].asset === "EURUSD", "audit asset");
  assert(records[0].payoutPercent === 87, "audit payout");
  assert(records[0].engineVersion === result.engineVersion, "audit engineVersion");
  const json = exportAuditRecordsJson(records);
  const imported = importAuditRecordsJson(json);
  assert(imported.ok === true, "import json ok");
  assert(imported.imported === 1, "import json count");
  const csv = exportAuditRecordsCsv(records);
  const importedCsv = importAuditRecordsCsv(csv);
  assert(importedCsv.ok === true, "import csv ok");
  assert(importedCsv.imported === 1, "import csv count");
  const entries = [
    { id: "1", createdAt: (/* @__PURE__ */ new Date()).toISOString(), asset: "EURUSD", signal: "BUY", confidence: 70, trend: "ALTA", support: "1", resistance: "2", riskReward: "1:2", outcome: "win", profitLossValue: "+80", notes: "", imageUrl: "", direction: "CALL", timeframe: "M1", marketType: "standard", engineVersion: "v1", payoutPercent: 87, regime: "TEND\xCANCIA", setupName: "pullback", directionalHit: true },
    { id: "2", createdAt: (/* @__PURE__ */ new Date()).toISOString(), asset: "EURUSD", signal: "SELL", confidence: 60, trend: "BAIXA", support: "1", resistance: "2", riskReward: "1:1", outcome: "loss", profitLossValue: "-100", notes: "", imageUrl: "", direction: "PUT", timeframe: "M1", marketType: "standard", engineVersion: "v1", payoutPercent: 87, regime: "CHOP", setupName: "reversao", directionalHit: false },
    { id: "3", createdAt: (/* @__PURE__ */ new Date()).toISOString(), asset: "BTCUSDT", signal: "BUY", confidence: 65, trend: "ALTA", support: "1", resistance: "2", riskReward: "1:1.5", outcome: "win", profitLossValue: "+87", notes: "", imageUrl: "", direction: "CALL", timeframe: "M5", marketType: "otc", engineVersion: "v2", payoutPercent: 87, regime: "TEND\xCANCIA", setupName: "pullback", directionalHit: true }
  ];
  const stats = computeBacktestStats(entries, { minSampleSize: 30 });
  assert(stats.total === 3, "stats total");
  assert(stats.winRate !== null, "winRate calculado");
  assert(stats.directionalAccuracy !== null, "directionalAccuracy calculado");
  assert(stats.financialWinRate !== null, "financialWinRate calculado");
  assert(stats.sampleSufficient === false, "amostra insuficiente detectada");
  assert(typeof stats.sampleWarning === "string" && stats.sampleWarning.includes("insuficiente"), "warning de amostra");
  assert(stats.byAsset["EURUSD"].total === 2, "breakdown por ativo");
  assert(stats.byEngineVersion["v2"].total === 1, "breakdown por vers\xE3o");
  assert(stats.maxLossStreak !== null, "maxLossStreak presente");
  const statsV1 = computeBacktestStats(entries, { engineVersion: "v1", minSampleSize: 1 });
  assert(statsV1.total === 2, "filtro por vers\xE3o funciona");
  const ohlc = Array.from({ length: 120 }).map((_, i) => {
    const base = 100 + Math.sin(i / 8) * 2 + i * 0.01;
    const open = base;
    const close = base + Math.cos(i / 5) * 0.3;
    return { open, close, high: Math.max(open, close) + 0.2, low: Math.min(open, close) - 0.2, timestamp: i };
  });
  const sim = await simulateOfflineBacktest(ohlc, {
    timeframe: "M1",
    marketType: "standard",
    payoutPercent: 87,
    windowSize: 60,
    step: 5,
    runner: async ({ extraction: ex, candles: cs }) => analyzeChartFromExtraction({ extraction: ex, candles: cs, options: { executionProfile: "rapido" } })
  });
  assert(sim.reproducible === true, "simula\xE7\xE3o reproduz\xEDvel");
  assert(sim.totalBars === 120, "simula\xE7\xE3o totalBars");
  assert(sim.evaluated + sim.skipped + sim.pushes > 0, "simula\xE7\xE3o avaliou trades");
  assert(typeof sim.winRate === "number" || sim.winRate === null, "simula\xE7\xE3o winRate");
  console.log(JSON.stringify({
    ok: true,
    schemaVersion: result.schemaVersion,
    setupQualityScore: result.setupQualityScore,
    heuristicDirectionScore: result.heuristicDirectionScore,
    calibratedProbability: result.calibratedProbability,
    hasSnapshot: !!result.snapshot,
    blockCodes: result.consensus.blockCodes,
    auditRecords: records.length,
    stats: {
      total: stats.total,
      winRate: stats.winRate,
      directionalAccuracy: stats.directionalAccuracy,
      financialWinRate: stats.financialWinRate,
      expectancy: stats.expectancy,
      profitFactor: stats.profitFactor,
      sampleSufficient: stats.sampleSufficient,
      sampleWarning: stats.sampleWarning
    },
    merge: {
      promoted: merged.meta.promoted,
      conflicted: merged.meta.conflicted,
      finalDirection: merged.meta.finalDirection
    },
    sim: {
      evaluated: sim.evaluated,
      wins: sim.wins,
      losses: sim.losses,
      skipped: sim.skipped,
      winRate: sim.winRate
    }
  }, null, 2));
}
main().catch((e) => {
  console.error(e);
  globalThis.process?.exit?.(1);
});
