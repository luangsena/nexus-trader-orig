import type { Candle, ChartExtraction, Timeframe, VisualIndicatorRecognition } from './types'
import { clamp, median } from './utils'

interface RGB { r: number; g: number; b: number }

function isGreen(r: number, g: number, b: number): boolean {
  // Common green candles: green dominant with enough saturation/brightness.
  if (g < 55) return false
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const sat = max === 0 ? 0 : (max - min) / max
  const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b
  if (luma < 25) return false
  if (sat < 0.16) return false
  // accept green/teal candles (g dominant, and clearly above red)
  return g > r * 1.12 && g >= b * 0.95 && (g - r) >= 8
}

function isRed(r: number, g: number, b: number): boolean {
  // Common red candles: red dominant (includes orange-red).
  if (r < 55) return false
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const sat = max === 0 ? 0 : (max - min) / max
  const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b
  if (luma < 25) return false
  if (sat < 0.16) return false
  // accept red/orange-red candles (r dominant over g/b)
  return r > g * 1.15 && r > b * 1.08 && (r - g) >= 8
}

function isChartDarkPixel(r: number, g: number, b: number): boolean {
  // Chart background is usually dark.
  const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b
  return luma < 90
}

function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Falha ao carregar imagem para anÃ¡lise visual.'))
    img.src = dataUrl
  })
}

interface CandleColumn {
  x: number
  minY: number
  maxY: number
  bodyMinY: number
  bodyMaxY: number
  green: number
  red: number
  total: number
}

interface Area {
  x: number
  y: number
  width: number
  height: number
}

function detectChartArea(data: Uint8ClampedArray, width: number, height: number): Area {
  // Heuristic: find dominant vertical band of candle-colored pixels.
  // This separates main chart from lower RSI panel when both contain colored lines.
  let minX = width, minY = height, maxX = 0, maxY = 0
  let found = 0
  const step = 2
  const rowCounts: number[] = new Array(Math.ceil(height / step)).fill(0)
  const rowMinX: number[] = new Array(Math.ceil(height / step)).fill(width)
  const rowMaxX: number[] = new Array(Math.ceil(height / step)).fill(0)
  for (let y = 0; y < height; y += step) {
    const ri = Math.floor(y / step)
    for (let x = 0; x < width; x += step) {
      const i = (y * width + x) * 4
      const r = data[i]
      const g = data[i + 1]
      const b = data[i + 2]
      if (isGreen(r, g, b) || isRed(r, g, b)) {
        found++
        rowCounts[ri]++
        if (x < rowMinX[ri]) rowMinX[ri] = x
        if (x > rowMaxX[ri]) rowMaxX[ri] = x
        if (x < minX) minX = x
        if (y < minY) minY = y
        if (x > maxX) maxX = x
        if (y > maxY) maxY = y
      }
    }
  }

  if (found > 80 && maxX > minX + 40 && maxY > minY + 30) {
    // Group rows into contiguous vertical bands based on any presence (not high density).
    // This separates main candle chart from lower panels (e.g. RSI) when there is a real vertical gap.
    const bands: { y0: number; y1: number; total: number; minX: number; maxX: number }[] = []
    let cur: { y0: number; y1: number; total: number; minX: number; maxX: number } | null = null
    for (let ri = 0; ri < rowCounts.length; ri++) {
      const y = ri * step
      const active = rowCounts[ri] > 0
      if (active) {
        if (!cur) cur = { y0: y, y1: y, total: rowCounts[ri], minX: rowMinX[ri], maxX: rowMaxX[ri] }
        else { cur.y1 = y; cur.total += rowCounts[ri]; cur.minX = Math.min(cur.minX, rowMinX[ri]); cur.maxX = Math.max(cur.maxX, rowMaxX[ri]); }
      } else if (cur) {
        bands.push(cur)
        cur = null
      }
    }
    if (cur) bands.push(cur)

    // Merge close bands (small gaps)
    const merged: typeof bands = []
    for (const b of bands) {
      const last = merged[merged.length - 1]
      if (last && b.y0 - last.y1 <= Math.max(12, height * 0.025)) {
        last.y1 = b.y1; last.total += b.total; last.minX = Math.min(last.minX, b.minX); last.maxX = Math.max(last.maxX, b.maxX)
      } else merged.push({ ...b })
    }

    // Pick the main chart band: prefer large, tall, upper bands (candle chart over RSI panel)
    let chosen = merged[0]
    for (const b of merged) {
      if (!chosen) { chosen = b; continue }
      const areaB = (b.y1 - b.y0) * Math.max(1, b.maxX - b.minX)
      const areaC = (chosen.y1 - chosen.y0) * Math.max(1, chosen.maxX - chosen.minX)
      const bScore = b.total + areaB * 0.02 + (b.y0 < height * 0.55 ? b.total * 0.25 : 0)
      const cScore = chosen.total + areaC * 0.02 + (chosen.y0 < height * 0.55 ? chosen.total * 0.25 : 0)
      if (bScore > cScore) chosen = b
    }

    if (chosen && (chosen.maxX - chosen.minX) > 40 && (chosen.y1 - chosen.y0) > 30) {
      minX = chosen.minX
      maxX = chosen.maxX
      minY = chosen.y0
      maxY = chosen.y1
    }

    const padX = Math.round(width * 0.03)
    const padY = Math.round(height * 0.04)
    const x = clamp(minX - padX, 0, width - 1)
    const y = clamp(minY - padY, 0, height - 1)
    const right = clamp(maxX + padX, 0, width - 1)
    const bottom = clamp(maxY + padY, y + 40, height - 1)
    return { x, y, width: Math.max(1, right - x), height: Math.max(1, bottom - y) }
  }

  // Fallback: exclude typical IQ Option UI margins.
  const left = Math.round(width * 0.04)
  const top = Math.round(height * 0.10)
  const right = Math.round(width * 0.96)
  const bottom = Math.round(height * 0.72)
  return { x: left, y: top, width: Math.max(1, right - left), height: Math.max(1, bottom - top) }
}

function detectTimeframeHint(_width: number, _height: number): { timeframe: Timeframe; reason: string } {
  // Without OCR we cannot reliably read the timeframe label from the screenshot.
  // We keep this explicit and avoid guessing.
  return {
    timeframe: 'UNKNOWN',
    reason: 'O timeframe nÃ£o pÃ´de ser lido automaticamente da imagem (OCR de UI nÃ£o integrado). O motor analisa a estrutura visÃ­vel dos candles sem assumir M1/M5.',
  }
}

function detectMarketTypeFromPixels(_data: Uint8ClampedArray, _width: number, _height: number, _area: Area): 'standard' | 'otc' | 'unknown' {
  // Without OCR we cannot reliably detect the "OTC" label. Keep unknown.
  return 'unknown'
}

export function extractChartFromImageData(width: number, height: number, fullData: Uint8ClampedArray): ChartExtraction {
  const area = detectChartArea(fullData, width, height)

  // Crop chart area RGBA
  const chartData = new Uint8ClampedArray(area.width * area.height * 4)
  for (let y = 0; y < area.height; y++) {
    for (let x = 0; x < area.width; x++) {
      const src = ((area.y + y) * width + (area.x + x)) * 4
      const dst = (y * area.width + x) * 4
      chartData[dst] = fullData[src]
      chartData[dst + 1] = fullData[src + 1]
      chartData[dst + 2] = fullData[src + 2]
      chartData[dst + 3] = fullData[src + 3]
    }
  }
  const data = chartData

  // Build per-column color density.
  const cols: CandleColumn[] = []
  for (let x = 0; x < area.width; x++) {
    let green = 0
    let red = 0
    let minY = area.height
    let maxY = -1
    let bodyMinY = area.height
    let bodyMaxY = -1
    // body detection: count horizontal run density per row in this column neighborhood is expensive.
    // We'll approximate body by rows where color is present and also appears in adjacent columns later.
    for (let y = 0; y < area.height; y++) {
      const i = (y * area.width + x) * 4
      const r = data[i]
      const g = data[i + 1]
      const b = data[i + 2]
      const gHit = isGreen(r, g, b)
      const rHit = isRed(r, g, b)
      if (gHit || rHit) {
        if (gHit) green++
        if (rHit) red++
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    }
    cols.push({ x, minY, maxY, bodyMinY, bodyMaxY, green, red, total: green + red })
  }

  // Smooth column signal to reduce noise.
  const smooth: number[] = cols.map((c) => c.total)
  const window = 2
  const smooth2 = smooth.map((_, i) => {
    let s = 0
    let n = 0
    for (let k = i - window; k <= i + window; k++) {
      if (k >= 0 && k < smooth.length) {
        s += smooth[k]
        n++
      }
    }
    return n ? s / n : 0
  })

  const maxSignal = Math.max(1, ...smooth2)
  const threshold = Math.max(2, maxSignal * 0.12)

  // Segment columns into candle candidates.
  const segments: { start: number; end: number }[] = []
  let inSeg = false
  let segStart = 0
  for (let x = 0; x < smooth2.length; x++) {
    const active = smooth2[x] >= threshold
    if (active && !inSeg) {
      inSeg = true
      segStart = x
    }
    if (!active && inSeg) {
      inSeg = false
      const end = x - 1
      if (end - segStart >= 1) segments.push({ start: segStart, end })
    }
  }
  if (inSeg) {
    const end = smooth2.length - 1
    if (end - segStart >= 1) segments.push({ start: segStart, end })
  }

  // Merge very close segments (wick gaps) and split very wide segments.
  const merged: { start: number; end: number }[] = []
  for (const seg of segments) {
    const prev = merged[merged.length - 1]
    if (prev && seg.start - prev.end <= 2) {
      prev.end = seg.end
    } else {
      merged.push({ ...seg })
    }
  }

  // Estimate typical candle width to split merged blobs.
  const widths = merged.map((s) => s.end - s.start + 1).filter((w) => w > 2)
  const typicalWidth = widths.length > 0 ? median(widths) : 6
  const split: { start: number; end: number }[] = []
  for (const seg of merged) {
    const w = seg.end - seg.start + 1
    if (w > typicalWidth * 1.8) {
      // Try to split on local minima in the smoothed signal (gap between candle bodies/wicks)
      const minima: number[] = []
      for (let x = seg.start + 2; x <= seg.end - 2; x++) {
        const v = smooth2[x]
        const isMin = v <= smooth2[x - 1] && v <= smooth2[x + 1] && v <= smooth2[x - 2] && v <= smooth2[x + 2]
        if (isMin && v < maxSignal * 0.35) minima.push(x)
      }
      // pick minima that are reasonably spaced
      const cutPoints: number[] = []
      let lastCut = seg.start
      for (const m of minima) {
        if ((m - lastCut) >= Math.max(3, typicalWidth * 0.6) && (seg.end - m) >= Math.max(3, typicalWidth * 0.6)) {
          cutPoints.push(m)
          lastCut = m
        }
      }
      if (cutPoints.length > 0) {
        let start = seg.start
        for (const cp of cutPoints) {
          if (cp - 1 - start >= 1) split.push({ start, end: cp - 1 })
          start = cp + 1
        }
        if (seg.end - start >= 1) split.push({ start, end: seg.end })
        continue
      }

      // Fallback: split evenly by typical width
      const parts = Math.max(1, Math.round(w / typicalWidth))
      const partW = w / parts
      for (let p = 0; p < parts; p++) {
        const start = Math.round(seg.start + p * partW)
        const end = Math.min(seg.end, Math.round(seg.start + (p + 1) * partW - 1))
        if (end - start >= 1) split.push({ start, end })
      }
    } else {
      split.push(seg)
    }
  }

  // Build candles from segments.
  const rawCandles: Candle[] = []
  for (let idx = 0; idx < split.length; idx++) {
    const seg = split[idx]
    let minY = area.height
    let maxY = -1
    let green = 0
    let red = 0
    // For body estimation, find rows where color density is highest (body is thicker).
    const rowHits: number[] = Array(area.height).fill(0)
    const rowGreen: number[] = Array(area.height).fill(0)
    const rowRed: number[] = Array(area.height).fill(0)
    for (let x = seg.start; x <= seg.end; x++) {
      const col = cols[x]
      if (!col || col.total === 0) continue
      green += col.green
      red += col.red
      if (col.minY < minY) minY = col.minY
      if (col.maxY > maxY) maxY = col.maxY
      for (let y = col.minY; y <= col.maxY; y++) {
        const i = (y * area.width + x) * 4
        const r = data[i]
        const g = data[i + 1]
        const b = data[i + 2]
        const gHit = isGreen(r, g, b)
        const rHit = isRed(r, g, b)
        if (gHit || rHit) {
          rowHits[y]++
          if (gHit) rowGreen[y]++
          if (rHit) rowRed[y]++
        }
      }
    }
    if (maxY < minY) continue

    // Trim sparse outlier rows at extremes (noise/shadows)
    const segWidth = seg.end - seg.start + 1
    const minRowPresence = Math.max(1, Math.floor(segWidth * 0.15))
    let trimTop = minY
    let trimBottom = maxY
    while (trimTop < trimBottom && rowHits[trimTop] < minRowPresence) trimTop++
    while (trimBottom > trimTop && rowHits[trimBottom] < minRowPresence) trimBottom--
    if (trimBottom >= trimTop) {
      minY = trimTop
      maxY = trimBottom
    }

    // Body rows: rows with coverage above a fraction of segment width.
    // Use a slightly adaptive threshold (thicker candles get higher threshold).
    const bodyThreshold = Math.max(2, Math.floor(segWidth * 0.32))
    let bodyMinY = -1
    let bodyMaxY = -1
    for (let y = minY; y <= maxY; y++) {
      if (rowHits[y] >= bodyThreshold) {
        if (bodyMinY === -1) bodyMinY = y
        bodyMaxY = y
      }
    }

    // Fallback: use median-hit rows if strict threshold failed
    if (bodyMinY === -1 || bodyMaxY === -1) {
      const hitsInRange = rowHits.slice(minY, maxY + 1).filter(v => v > 0).sort((a, b) => a - b)
      const medHit = hitsInRange.length ? hitsInRange[Math.floor(hitsInRange.length / 2)] : 1
      const loose = Math.max(1, Math.floor(medHit * 0.6))
      for (let y = minY; y <= maxY; y++) {
        if (rowHits[y] >= loose) {
          if (bodyMinY === -1) bodyMinY = y
          bodyMaxY = y
        }
      }
    }

    // Fallback if no dense body detected (doji / thin candle)
    if (bodyMinY === -1 || bodyMaxY === -1) {
      bodyMinY = minY
      bodyMaxY = maxY
    }

    // Determine color using body-focused pixels when available
    let bodyGreen = 0
    let bodyRed = 0
    for (let y = bodyMinY; y <= bodyMaxY; y++) { bodyGreen += rowGreen[y]; bodyRed += rowRed[y] }
    const gScore = bodyGreen > 0 || bodyRed > 0 ? bodyGreen : green
    const rScore = bodyGreen > 0 || bodyRed > 0 ? bodyRed : red
    let color: Candle['color'] = gScore > rScore * 1.08 ? 'green' : rScore > gScore * 1.08 ? 'red' : 'doji'

    // Convert y to normalized price (top of chart = higher price)
    const yToPrice = (y: number) => 1 - y / Math.max(1, area.height - 1)
    const wickTop = yToPrice(minY)
    const wickBottom = yToPrice(maxY)
    const bodyTop = yToPrice(bodyMinY)
    const bodyBottom = yToPrice(bodyMaxY)

    // OHLC approximation from geometry + color
    let open: number
    let close: number
    if (color === 'green') {
      open = bodyBottom
      close = bodyTop
    } else if (color === 'red') {
      open = bodyTop
      close = bodyBottom
    } else {
      open = (bodyTop + bodyBottom) / 2
      close = open
    }

    const high = Math.max(wickTop, wickBottom, bodyTop, bodyBottom)
    const low = Math.min(wickTop, wickBottom, bodyTop, bodyBottom)
    let body = Math.abs(close - open)
    const range = Math.max(0.0001, high - low)
    let upperWick = high - Math.max(open, close)
    let lowerWick = Math.min(open, close) - low

    // If body is extremely small relative to range, treat as doji for direction safety
    if (body / range <= 0.07 && color !== 'doji') {
      color = 'doji'
      const mid = (open + close) / 2
      open = mid
      close = mid
      body = 0
      upperWick = high - mid
      lowerWick = mid - low
    }

    const touchesRightEdge = seg.end >= area.width - 3
    const tooNarrow = segWidth < Math.max(2, typicalWidth * 0.35)
    const incompleteAtEdge = touchesRightEdge && segWidth < Math.max(3, typicalWidth * 0.7)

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
      possiblyForming: tooNarrow || incompleteAtEdge,
    })
  }

  // Filter obvious noise candles.
  const filtered = rawCandles.filter((c) => c.range > 0.0005)
  // Reindex
  filtered.forEach((c, i) => {
    c.index = i
  })

  // Limit to most recent candles for stability (charts usually show many; keep last 120)
  const maxCandles = 140
  const candles = filtered.length > maxCandles ? filtered.slice(-maxCandles) : filtered

  // Quality assessment
  const qualityIssues: string[] = []
  const notes: string[] = []
  if (candles.length < 10) qualityIssues.push('Poucos candles detectados (m?nimo recomendado: 10).')
  if (candles.length < 20) qualityIssues.push('Quantidade limitada de candles pode reduzir a confiabilidade dos indicadores.')
  if (candles.length === 0) qualityIssues.push('Nenhum candle foi detectado na imagem.')
  if (maxSignal < 8) qualityIssues.push('Baixo contraste/cores de candle pouco detect?veis na imagem.')

  // Check if the image looks too dark/noisy without chart colors
  const coloredRatio = foundColoredPixelRatio(data)
  if (coloredRatio < 0.002) qualityIssues.push('Poucos pixels de candle (verde/vermelho) detectados; a imagem pode n?o ser um gr?fico de candles padr?o.')
  if (coloredRatio > 0.35) qualityIssues.push('Muitos pixels coloridos detectados; pode haver ru?do/elementos de UI afetando a extra??o.')

  // Last candle forming warning
  const last = candles[candles.length - 1]
  if (last?.possiblyForming) {
    notes.push('O ?ltimo candle parece estar pr?ximo da borda direita ou incompleto; ele foi marcado como possivelmente em forma??o.')
  }

  notes.push('OHLC extra?do por an?lise visual geom?trica (coordenadas normalizadas). N?o ? leitura de feed de pre?os da corretora.')
  notes.push('Quando a escala de pre?o/tempo da UI n?o ? leg?vel por OCR, a an?lise usa normaliza??o visual e indicadores derivados da sequ?ncia extra?da.')

  const timeframeInfo = detectTimeframeHint(width, height)
  const marketType = detectMarketTypeFromPixels(fullData, width, height, area)

  let qualityScore = 100
  if (candles.length === 0) qualityScore = 5
  else {
    if (candles.length < 10) qualityScore -= 45
    else if (candles.length < 20) qualityScore -= 25
    else if (candles.length < 40) qualityScore -= 10
    if (coloredRatio < 0.002) qualityScore -= 30
    if (coloredRatio > 0.35) qualityScore -= 20
    if (maxSignal < 8) qualityScore -= 20
  }
  qualityScore = clamp(Math.round(qualityScore), 0, 100)

  const prices = candles.flatMap((c) => [c.high, c.low])
  const priceMin = prices.length ? Math.min(...prices) : 0
  const priceMax = prices.length ? Math.max(...prices) : 1

  return {
    ok: candles.length >= 5,
    imageWidth: width,
    imageHeight: height,
    chartArea: area,
    candles,
    priceMin,
    priceMax,
    scale: 'pixel-normalized',
    timeframe: timeframeInfo.timeframe,
    timeframeReason: timeframeInfo.reason,
    asset: null,
    marketType,
    qualityScore,
    qualityIssues,
    notes,
  }
}

export async function extractChartFromImage(dataUrl: string): Promise<ChartExtraction> {
  const img = await loadImage(dataUrl)
  const maxDim = 1600
  const scale = Math.min(1, maxDim / Math.max(img.width, img.height))
  const width = Math.max(1, Math.round(img.width * scale))
  const height = Math.max(1, Math.round(img.height * scale))

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) {
    return {
      ok: false,
      imageWidth: width,
      imageHeight: height,
      chartArea: null,
      candles: [],
      priceMin: 0,
      priceMax: 1,
      scale: 'pixel-normalized',
      timeframe: 'UNKNOWN',
      timeframeReason: 'Canvas 2D indispon?vel para an?lise visual.',
      asset: null,
      marketType: 'unknown',
      qualityScore: 0,
      qualityIssues: ['Canvas 2D indispon?vel.'],
      notes: [],
    }
  }

  ctx.drawImage(img, 0, 0, width, height)
  const full = ctx.getImageData(0, 0, width, height)
  return extractChartFromImageData(width, height, full.data)
}

function foundColoredPixelRatio(data: Uint8ClampedArray): number {
  let colored = 0
  let total = 0
  // sample every 4th pixel for speed
  for (let i = 0; i < data.length; i += 16) {
    const r = data[i]
    const g = data[i + 1]
    const b = data[i + 2]
    const a = data[i + 3]
    if (a < 10) continue
    total++
    if (isGreen(r, g, b) || isRed(r, g, b)) colored++
  }
  return total === 0 ? 0 : colored / total
}

export function summarizeExtraction(extraction: ChartExtraction): string[] {
  const lines: string[] = []
  lines.push(`Candles detectados: ${extraction.candles.length}`)
  lines.push(`Ãrea do grÃ¡fico: ${extraction.chartArea ? `${extraction.chartArea.width}x${extraction.chartArea.height}px` : 'nÃ£o identificada'}`)
  lines.push(`Escala: ${extraction.scale === 'pixel-normalized' ? 'normalizada por pixels (estimativa visual)' : 'estimada por eixo'}`)
  lines.push(`Qualidade da imagem: ${extraction.qualityScore}%`)
  if (extraction.timeframe !== 'UNKNOWN') lines.push(`Timeframe: ${extraction.timeframe}`)
  lines.push(...extraction.notes)
  lines.push(...extraction.qualityIssues)
  return lines
}

export function buildVisualSpecialist(extraction: ChartExtraction, recognition?: VisualIndicatorRecognition | null) {
  const candles = extraction.candles
  const last = candles[candles.length - 1]
  const green = candles.filter((c) => c.color === 'green').length
  const red = candles.filter((c) => c.color === 'red').length
  const doji = candles.filter((c) => c.color === 'doji').length

  // Simple visual bias: last 5 candles + overall
  const recent = candles.slice(-5)
  const recentGreen = recent.filter((c) => c.color === 'green').length
  const recentRed = recent.filter((c) => c.color === 'red').length

  let direction: 'CALL' | 'PUT' | 'WAIT' = 'WAIT'
  if (recentGreen >= 4 && recentRed <= 1) direction = 'CALL'
  else if (recentRed >= 4 && recentGreen <= 1) direction = 'PUT'
  else if (last?.color === 'green' && recentGreen > recentRed + 1) direction = 'CALL'
  else if (last?.color === 'red' && recentRed > recentGreen + 1) direction = 'PUT'

  const evidences = [
    { label: 'Candles detectados', value: String(candles.length) },
    { label: 'Verdes / Vermelhos / Doji', value: `${green} / ${red} / ${doji}` },
    { label: 'Ãšltimos 5 candles', value: `${recentGreen} verdes, ${recentRed} vermelhos` },
    { label: 'Escala', value: extraction.scale === 'pixel-normalized' ? 'Normalizada por pixels (estimativa visual)' : 'Estimada por eixo' },
    { label: 'Ãrea do grÃ¡fico', value: extraction.chartArea ? `${extraction.chartArea.width}x${extraction.chartArea.height}px` : 'NÃ£o identificada' },
  ]

  if (last) {
    evidences.push({ label: 'Ãšltimo candle', value: `${last.color.toUpperCase()} (O:${last.open.toFixed(4)} H:${last.high.toFixed(4)} L:${last.low.toFixed(4)} C:${last.close.toFixed(4)})` })
    evidences.push({ label: 'Ãšltimo candle em formaÃ§Ã£o', value: last.possiblyForming ? 'PossÃ­vel' : 'NÃ£o aparente' })
  }

  const missing: string[] = []
  if (candles.length < 10) missing.push('Poucos candles detectados para leitura visual confiÃ¡vel.')
  if (extraction.scale === 'pixel-normalized') missing.push('Escala de preÃ§o real nÃ£o confirmada por OCR/eixo (usando normalizaÃ§Ã£o visual).')
  if (extraction.timeframe === 'UNKNOWN') missing.push('Timeframe nÃ£o identificado automaticamente na imagem.')
  if (extraction.marketType === 'unknown') missing.push('Tipo de mercado (OTC/standard) nÃ£o identificado automaticamente.')

  if (recognition) {
    const identified = recognition.indicators.filter((i) => i.status === 'IDENTIFICADO')
    const partial = recognition.indicators.filter((i) => i.status === 'PARCIAL')
    evidences.push({ label: 'Reconhecimento de indicadores (cores)', value: `${identified.length} identificado(s), ${partial.length} parcial(is)` })
    evidences.push({ label: 'Plataforma (paleta)', value: `${recognition.platformUsed}${recognition.platformAutoDetected ? ' (auto)' : ' (manual)'}` })
    if (recognition.platformDetected && recognition.platformDetected !== 'unknown') {
      evidences.push({ label: 'Plataforma detectada', value: recognition.platformDetected })
    }
    evidences.push({ label: 'Legenda detectada', value: recognition.legend.detected ? `Sim (${recognition.legend.entries.length} entrada(s))` : 'NÃ£o' })
    if (recognition.panels.length > 0) {
      evidences.push({ label: 'PainÃ©is detectados', value: recognition.panels.map(p => p.kind).join(', ') })
    }

    for (const ind of recognition.indicators) {
      const conf = ind.confidenceReasons?.length
        ? ` | motivos: ${ind.confidenceReasons.filter(r => r.impact !== 0).slice(0, 3).map(r => `${r.factor}:${r.impact > 0 ? '+' : ''}${r.impact}`).join(', ')}`
        : ''
      const legend = ind.legendMatch?.matched ? ` | legenda:${ind.legendMatch.text ?? 'ok'}` : ''
      const amb = ind.ambiguous ? ' | ambÃ­guo/candidato' : ''
      evidences.push({ label: `${ind.name}`, value: `${ind.status}${ind.detectedColor ? ` (${ind.detectedColor})` : ''}${legend}${amb}${conf}` })
    }

    if (recognition.warnings.length > 0) {
      missing.push(...recognition.warnings.slice(0, 4))
    }
  }

  return {
    id: 'visual' as const,
    name: 'IA 01 - VisÃ£o do GrÃ¡fico',
    role: 'ExtraÃ§Ã£o visual de candles, OHLC aproximado e reconhecimento de indicadores por cor/posiÃ§Ã£o/geometria/legenda',
    status: extraction.ok ? ('ok' as const) : ('blocked' as const),
    direction,
    technicalConfidence: clamp(Math.round((extraction.qualityScore * 0.55) + ((recognition?.overallQuality ?? 0) * 0.2)), 0, 85),
    dataQuality: clamp(Math.round((extraction.qualityScore * 0.75) + ((recognition?.overallQuality ?? 0) * 0.25)), 0, 100),
    evidences,
    missing,
    justification: [
      `ExtraÃ§Ã£o visual concluiu com ${candles.length} candles detectados.`,
      recognition ? `Reconhecimento de indicadores por cor: ${recognition.indicators.filter((i) => i.status === 'IDENTIFICADO').length} identificado(s), ${recognition.indicators.filter((i) => i.status === 'PARCIAL').length} parcial(is).` : '',
      recognition ? `Plataforma: ${recognition.platformUsed}${recognition.platformAutoDetected ? ' (auto)' : ' (manual)'}; legenda: ${recognition.legend.detected ? 'detectada' : 'nÃ£o detectada'}.` : '',
      extraction.notes[0] ?? '',
      extraction.qualityIssues[0] ?? '',
      'A direÃ§Ã£o visual isolada nÃ£o Ã© confirmaÃ§Ã£o de entrada; serve como base para os demais especialistas.',
    ].filter(Boolean).join(' '),
    meta: {
      imageWidth: extraction.imageWidth,
      imageHeight: extraction.imageHeight,
      candlesDetected: candles.length,
      qualityScore: extraction.qualityScore,
      colorRecognition: recognition ?? null,
    },
  }
}
