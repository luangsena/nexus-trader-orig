import type { Candle, SpecialistResult, Evidence, VisualIndicatorRecognition } from './types'
import { atr, lastValue } from './ta'
import { clamp, formatNum } from './utils'

interface Pivot {
  index: number
  price: number
  type: 'high' | 'low'
}

interface LevelCluster {
  price: number
  touches: number
  strength: number
  lastIndex: number
  indices: number[]
  type: 'support' | 'resistance'
}

export interface StructureOptions {
  scale?: 'pixel-normalized' | 'axis-estimated'
  timeframe?: 'M1' | 'M5' | 'M15' | 'UNKNOWN'
  higherTFBias?: 'CALL' | 'PUT' | 'WAIT' | null
  higherTFStructureLabel?: string | null
}

export interface StructureAnalysis {
  result: SpecialistResult
  support: number | null
  resistance: number | null
  supportLabel: string
  resistanceLabel: string
  pivots: Pivot[]
  structureLabel: 'ALTA' | 'BAIXA' | 'RANGE' | 'INDEFINIDO'
  rangeDetected: boolean
  isRelativeScale: boolean
}

function findPivots(candles: Candle[], left = 2, right = 2): Pivot[] {
  const pivots: Pivot[] = []
  for (let i = left; i < candles.length - right; i++) {
    const c = candles[i]
    let isHigh = true
    let isLow = true
    for (let j = i - left; j <= i + right; j++) {
      if (j === i) continue
      if (candles[j].high >= c.high) isHigh = false
      if (candles[j].low <= c.low) isLow = false
    }
    if (isHigh && isLow) {
      // rare; pick dominant
      if (c.close >= c.open) pivots.push({ index: i, price: c.high, type: 'high' })
      else pivots.push({ index: i, price: c.low, type: 'low' })
    } else if (isHigh) {
      pivots.push({ index: i, price: c.high, type: 'high' })
    } else if (isLow) {
      pivots.push({ index: i, price: c.low, type: 'low' })
    }
  }
  // dedupe close pivots of same type
  const filtered: Pivot[] = []
  for (const p of pivots) {
    const last = filtered[filtered.length - 1]
    if (!last) { filtered.push(p); continue }
    if (last.type === p.type) {
      // keep more extreme
      if ((p.type === 'high' && p.price > last.price) || (p.type === 'low' && p.price < last.price)) {
        filtered[filtered.length - 1] = p
      }
    } else {
      filtered.push(p)
    }
  }
  return filtered
}

export function aggregateCandles(candles: Candle[], groupSize: number): Candle[] {
  if (groupSize <= 1 || candles.length < groupSize) return candles.map((c, i) => ({ ...c, index: i }))
  const out: Candle[] = []
  for (let i = 0; i < candles.length; i += groupSize) {
    const chunk = candles.slice(i, i + groupSize)
    if (chunk.length === 0) continue
    const open = chunk[0].open
    const close = chunk[chunk.length - 1].close
    const high = Math.max(...chunk.map((c) => c.high))
    const low = Math.min(...chunk.map((c) => c.low))
    const bodyTop = Math.max(open, close)
    const bodyBottom = Math.min(open, close)
    const color: Candle['color'] = close > open ? 'green' : close < open ? 'red' : 'doji'
    const last = chunk[chunk.length - 1]
    const isLastChunk = i + groupSize >= candles.length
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
      possiblyForming: isLastChunk ? (last.possiblyForming || chunk.length < groupSize) : false,
    })
  }
  return out
}

function clusterPivots(
  pivots: Pivot[],
  tolerance: number,
  type: 'support' | 'resistance',
  totalCandles: number,
  candles?: Candle[],
): LevelCluster[] {
  const sorted = [...pivots].sort((a, b) => a.price - b.price)
  const clusters: Array<{ pivots: Pivot[] }> = []
  for (const p of sorted) {
    const last = clusters[clusters.length - 1]
    if (!last || Math.abs(p.price - last.pivots[last.pivots.length - 1].price) > tolerance) {
      clusters.push({ pivots: [p] })
    } else {
      last.pivots.push(p)
    }
  }

  return clusters.map((c) => {
    const touches = c.pivots.length
    const avgPrice = c.pivots.reduce((a, p) => a + p.price, 0) / touches
    const lastIndex = Math.max(...c.pivots.map((p) => p.index))
    const recency = totalCandles > 1 ? 0.6 + 0.4 * (lastIndex / Math.max(1, totalCandles - 1)) : 1
    // touch weight grows but saturates (diminishing returns)
    const touchWeight = 1 + Math.min(2.5, (touches - 1) * 0.6)

    // 9.2: reforço por rejeições (pivôs com pavio de rejeição no nível)
    let rejectionBonus = 0
    if (candles && candles.length > 0) {
      for (const p of c.pivots) {
        const candle = candles[p.index]
        if (!candle) continue
        if (type === 'support') {
          const rejected = candle.lowerWick > Math.max(candle.body * 0.5, candle.range * 0.2)
          if (rejected) rejectionBonus += 0.12
        } else {
          const rejected = candle.upperWick > Math.max(candle.body * 0.5, candle.range * 0.2)
          if (rejected) rejectionBonus += 0.12
        }
      }
      rejectionBonus = Math.min(0.8, rejectionBonus)
    }

    const strength = (touchWeight + rejectionBonus) * recency
    return {
      price: avgPrice,
      touches,
      strength,
      lastIndex,
      indices: c.pivots.map((p) => p.index),
      type,
    }
  })
}

function fmtRelativeLevel(price: number, min: number, max: number): string {
  const range = Math.max(0.0001, max - min)
  const pct = clamp(((price - min) / range) * 100, 0, 100)
  return `Zona relativa ${formatNum(pct, 1)}% (escala visual)`
}

function fmtLevel(price: number, min: number, max: number, isRelativeScale: boolean): string {
  if (isRelativeScale) return fmtRelativeLevel(price, min, max)
  return formatNum(price, 4)
}

function isNearLevel(price: number, level: number, tolerance: number): boolean {
  return Math.abs(price - level) <= tolerance
}

function detectRangeStructure(highs: Pivot[], lows: Pivot[], tolerance: number): { rangeDetected: boolean; detail: string } {
  const recentHighs = highs.slice(-4)
  const recentLows = lows.slice(-4)
  if (recentHighs.length < 2 || recentLows.length < 2) {
    return { rangeDetected: false, detail: 'Pivôs insuficientes para confirmar range.' }
  }
  const highMin = Math.min(...recentHighs.map((p) => p.price))
  const highMax = Math.max(...recentHighs.map((p) => p.price))
  const lowMin = Math.min(...recentLows.map((p) => p.price))
  const lowMax = Math.max(...recentLows.map((p) => p.price))
  const highsClustered = (highMax - highMin) <= tolerance * 1.4
  const lowsClustered = (lowMax - lowMin) <= tolerance * 1.4
  const rangeDetected = highsClustered && lowsClustered
  if (rangeDetected) {
    return { rangeDetected: true, detail: `Topos e fundos equivalentes (${recentHighs.length} topos / ${recentLows.length} fundos) dentro de tolerância dinâmica.` }
  }
  if (highsClustered) return { rangeDetected: false, detail: 'Topos relativamente equivalentes, mas fundos não confirmam caixa lateral.' }
  if (lowsClustered) return { rangeDetected: false, detail: 'Fundos relativamente equivalentes, mas topos não confirmam caixa lateral.' }
  return { rangeDetected: false, detail: 'Sem caixa lateral clara.' }
}

function classifyStructure(lastHigh: Pivot | undefined, prevHigh: Pivot | undefined, lastLow: Pivot | undefined, prevLow: Pivot | undefined, rangeDetected: boolean): 'ALTA' | 'BAIXA' | 'RANGE' | 'INDEFINIDO' {
  if (rangeDetected) return 'RANGE'
  const hh = !!(lastHigh && prevHigh && lastHigh.price > prevHigh.price)
  const lh = !!(lastHigh && prevHigh && lastHigh.price < prevHigh.price)
  const hl = !!(lastLow && prevLow && lastLow.price > prevLow.price)
  const ll = !!(lastLow && prevLow && lastLow.price < prevLow.price)

  if ((hh && hl) || (hh && !ll) || (hl && !lh)) return 'ALTA'
  if ((lh && ll) || (ll && !hh) || (lh && !hl)) return 'BAIXA'
  if ((hh && ll) || (lh && hl)) return 'RANGE'
  return 'INDEFINIDO'
}

export function analyzeStructure(candles: Candle[], visual?: VisualIndicatorRecognition | null, options?: StructureOptions): StructureAnalysis {
  const evidences: Evidence[] = []
  const missing: string[] = []
  const reasons: string[] = []

  const isRelativeScale = options?.scale !== 'axis-estimated'

  if (candles.length < 10) {
    return {
      support: null,
      resistance: null,
      supportLabel: 'N/D',
      resistanceLabel: 'N/D',
      pivots: [],
      structureLabel: 'INDEFINIDO',
      rangeDetected: false,
      isRelativeScale,
      result: {
        id: 'structure',
        name: 'IA 06 — Estrutura de Mercado',
        role: 'HH/HL/LH/LL, BOS/CHoCH e zonas de S/R',
        status: 'blocked',
        direction: 'WAIT',
        technicalConfidence: 0,
        dataQuality: 15,
        evidences,
        missing: ['Poucos candles para mapear estrutura de mercado.'],
        justification: 'Estrutura de mercado não confiável com menos de 10 candles.',
        meta: { isRelativeScale, structureLabel: 'INDEFINIDO', rangeDetected: false },
      },
    }
  }

  const highsAll = candles.map((c) => c.high)
  const lowsAll = candles.map((c) => c.low)
  const closes = candles.map((c) => c.close)
  const minPrice = Math.min(...lowsAll)
  const maxPrice = Math.max(...highsAll)
  const priceRange = Math.max(0.0001, maxPrice - minPrice)

  // 9.2: tolerância dinâmica (ATR%) com fallback por range
  const atrSeries = atr(highsAll, lowsAll, closes, 14)
  const atr14 = lastValue(atrSeries)
  const atrTol = atr14 !== null ? atr14 * 0.35 : 0
  const pctTol = priceRange * 0.012
  const tol = clamp(Math.max(pctTol, atrTol), priceRange * 0.006, priceRange * 0.03)

  const pivots = findPivots(candles, 2, 2)
  const highs = pivots.filter((p) => p.type === 'high')
  const lows = pivots.filter((p) => p.type === 'low')

  const lastHigh = highs[highs.length - 1]
  const prevHigh = highs[highs.length - 2]
  const lastLow = lows[lows.length - 1]
  const prevLow = lows[lows.length - 2]

  let bullPoints = 0
  let bearPoints = 0

  // HH/HL/LH/LL
  if (lastHigh && prevHigh) {
    if (lastHigh.price > prevHigh.price + tol * 0.15) {
      bullPoints += 1
      reasons.push('Higher High (HH) detectado.')
      evidences.push({ label: 'Topo', value: 'HH (topo mais alto)' })
    } else if (lastHigh.price < prevHigh.price - tol * 0.15) {
      bearPoints += 1
      reasons.push('Lower High (LH) detectado.')
      evidences.push({ label: 'Topo', value: 'LH (topo mais baixo)' })
    } else {
      evidences.push({ label: 'Topo', value: 'Topos equivalentes (range)' })
    }
  } else {
    missing.push('Topos pivô insuficientes para classificar HH/LH.')
  }

  if (lastLow && prevLow) {
    if (lastLow.price > prevLow.price + tol * 0.15) {
      bullPoints += 1
      reasons.push('Higher Low (HL) detectado.')
      evidences.push({ label: 'Fundo', value: 'HL (fundo mais alto)' })
    } else if (lastLow.price < prevLow.price - tol * 0.15) {
      bearPoints += 1
      reasons.push('Lower Low (LL) detectado.')
      evidences.push({ label: 'Fundo', value: 'LL (fundo mais baixo)' })
    } else {
      evidences.push({ label: 'Fundo', value: 'Fundos equivalentes (range)' })
    }
  } else {
    missing.push('Fundos pivô insuficientes para classificar HL/LL.')
  }

  // 9.5: Range/consolidação explícita
  const rangeInfo = detectRangeStructure(highs, lows, tol)
  const boxRangeDetected = rangeInfo.rangeDetected
  const structureLabel = classifyStructure(lastHigh, prevHigh, lastLow, prevLow, boxRangeDetected)
  const rangeDetected = boxRangeDetected
  evidences.push({ label: 'Estrutura', value: structureLabel })
  if (rangeDetected) {
    reasons.push(`Range/consolidação detectado: ${rangeInfo.detail}`)
    evidences.push({ label: 'Range', value: 'Sim (caixa lateral)' })
  } else {
    evidences.push({ label: 'Range', value: 'Não confirmado' })
    if (structureLabel === 'RANGE') {
      reasons.push('Estrutura ambígua (topos/fundos mistos) sugere range possível, sem caixa lateral confirmada.')
    } else {
      reasons.push(rangeInfo.detail)
    }
  }

  // 9.2: clusterização dinâmica com força por toques/recência/rejeições
  const supportClusters = clusterPivots(lows, tol, 'support', candles.length, candles)
  const resistanceClusters = clusterPivots(highs, tol, 'resistance', candles.length, candles)

  const current = candles[candles.length - 1]
  const currentClose = current.close

  const pickBestLevel = (clusters: LevelCluster[], side: 'below' | 'above'): LevelCluster | null => {
    if (clusters.length === 0) return null
    const eligible = clusters.filter((c) => (side === 'below' ? c.price <= currentClose + tol * 0.3 : c.price >= currentClose - tol * 0.3))
    const pool = eligible.length > 0 ? eligible : clusters
    const scored = pool.map((c) => {
      const distance = Math.abs(currentClose - c.price)
      const proximity = 1 - clamp(distance / Math.max(priceRange, 0.0001), 0, 1)
      const recency = candles.length > 1 ? c.lastIndex / Math.max(1, candles.length - 1) : 1
      // 9.2: separar por recência + força (toques) com leve preferência por proximidade
      const score = c.strength * 0.55 + recency * 0.25 + proximity * 0.2
      return { c, score, distance }
    })
    scored.sort((a, b) => b.score - a.score || a.distance - b.distance)
    return scored[0]?.c ?? null
  }

  const bestSupport = pickBestLevel(supportClusters, 'below')
  const bestResistance = pickBestLevel(resistanceClusters, 'above')
  const support = bestSupport?.price ?? null
  const resistance = bestResistance?.price ?? null

  // 9.1: marcar S/R como zona relativa quando não houver escala real
  const supportLabel = support !== null ? fmtLevel(support, minPrice, maxPrice, isRelativeScale) : 'N/D'
  const resistanceLabel = resistance !== null ? fmtLevel(resistance, minPrice, maxPrice, isRelativeScale) : 'N/D'

  if (support !== null) {
    evidences.push({
      label: 'Suporte (pivot)',
      value: supportLabel,
      detail: `Toques: ${bestSupport?.touches ?? 1}, força: ${formatNum(bestSupport?.strength ?? 0, 2)}, recência: ${bestSupport?.lastIndex ?? 0}/${Math.max(0, candles.length - 1)}`,
    })
  }
  if (resistance !== null) {
    evidences.push({
      label: 'Resistência (pivot)',
      value: resistanceLabel,
      detail: `Toques: ${bestResistance?.touches ?? 1}, força: ${formatNum(bestResistance?.strength ?? 0, 2)}, recência: ${bestResistance?.lastIndex ?? 0}/${Math.max(0, candles.length - 1)}`,
    })
  }
  if (support === null) missing.push('Suporte não identificado com clareza.')
  if (resistance === null) missing.push('Resistência não identificada com clareza.')

  // 9.3: BOS / CHoCH com regras mais rígidas (fechamento além do pivô + deslocamento mínimo)
  const lastClosed = candles[candles.length - 1]
  const lastIsForming = lastClosed.possiblyForming
  const referenceCandles = lastIsForming ? candles.slice(0, -1) : candles
  const refCandle = referenceCandles[referenceCandles.length - 1]
  const refClose = refCandle?.close
  const minDisplacement = Math.max(tol * 0.35, atr14 !== null ? atr14 * 0.15 : 0, priceRange * 0.002)

  if (refClose !== undefined && refCandle && lastHigh && prevHigh) {
    // Bullish BOS: fechamento (não pavio) acima do topo anterior + deslocamento mínimo
    const displacedAbove = refClose > (lastHigh.price + minDisplacement)
    const bodyConfirmed = refCandle.close >= refCandle.open || refClose > lastHigh.price + minDisplacement * 0.5
    if (displacedAbove && bodyConfirmed && lastLow && prevLow && lastLow.price > prevLow.price) {
      bullPoints += 1.5
      reasons.push('Break of Structure (BOS) de alta validado: fechamento além do topo anterior com deslocamento mínimo e fundos ascendentes.')
      evidences.push({ label: 'BOS', value: 'BOS de alta (confirmado por fechamento)' })
    } else if (refClose > lastHigh.price && displacedAbove === false) {
      reasons.push('Rompimento acima do topo anterior sem deslocamento mínimo suficiente (não contado como BOS).')
      evidences.push({ label: 'BOS', value: 'Rompimento fraco (sem deslocamento mínimo)' })
    }
  }

  if (refClose !== undefined && refCandle && lastLow && prevLow) {
    // Bearish BOS: fechamento (não pavio) abaixo do fundo anterior + deslocamento mínimo
    const displacedBelow = refClose < (lastLow.price - minDisplacement)
    const bodyConfirmed = refCandle.close <= refCandle.open || refClose < lastLow.price - minDisplacement * 0.5
    if (displacedBelow && bodyConfirmed && lastHigh && prevHigh && lastHigh.price < prevHigh.price) {
      bearPoints += 1.5
      reasons.push('Break of Structure (BOS) de baixa validado: fechamento além do fundo anterior com deslocamento mínimo e topos descendentes.')
      evidences.push({ label: 'BOS', value: 'BOS de baixa (confirmado por fechamento)' })
    } else if (refClose < lastLow.price && displacedBelow === false) {
      reasons.push('Rompimento abaixo do fundo anterior sem deslocamento mínimo suficiente (não contado como BOS).')
      evidences.push({ label: 'BOS', value: 'Rompimento fraco (sem deslocamento mínimo)' })
    }
  }

  // CHoCH: break against previous bias (também exige deslocamento mínimo por fechamento)
  if (refClose !== undefined && refCandle && lastHigh && lastLow && prevHigh && prevLow) {
    const wasBull = prevLow.price < lastLow.price && prevHigh.price <= lastHigh.price
    const wasBear = prevHigh.price > lastHigh.price && prevLow.price >= lastLow.price
    const brokeDown = refClose < (prevLow.price - minDisplacement)
    const brokeUp = refClose > (prevHigh.price + minDisplacement)
    if (wasBull && brokeDown) {
      bearPoints += 1.5
      reasons.push('Change of Character (CHoCH) para baixa: fechamento além do fundo estrutural anterior com deslocamento mínimo.')
      evidences.push({ label: 'CHoCH', value: 'CHoCH para baixa (confirmado por fechamento)' })
    }
    if (wasBear && brokeUp) {
      bullPoints += 1.5
      reasons.push('Change of Character (CHoCH) para alta: fechamento além do topo estrutural anterior com deslocamento mínimo.')
      evidences.push({ label: 'CHoCH', value: 'CHoCH para alta (confirmado por fechamento)' })
    }
    if ((wasBull && refClose < prevLow.price && !brokeDown) || (wasBear && refClose > prevHigh.price && !brokeUp)) {
      reasons.push('Possível CHoCH sem deslocamento mínimo suficiente: tratado como alerta, não confirmação.')
    }
  }

  // False breakout check on last closed candle (mantém, mas com tolerância)
  if (referenceCandles.length >= 3 && lastHigh) {
    const c = referenceCandles[referenceCandles.length - 1]
    const p = referenceCandles[referenceCandles.length - 2]
    if (p.high > lastHigh.price + minDisplacement * 0.3 && c.close < lastHigh.price) {
      bearPoints += 0.8
      reasons.push('Possível falso rompimento acima da resistência (fechou de volta abaixo).')
      evidences.push({ label: 'Falso rompimento', value: 'Acima da resistência' })
    }
  }
  if (referenceCandles.length >= 3 && lastLow) {
    const c = referenceCandles[referenceCandles.length - 1]
    const p = referenceCandles[referenceCandles.length - 2]
    if (p.low < lastLow.price - minDisplacement * 0.3 && c.close > lastLow.price) {
      bullPoints += 0.8
      reasons.push('Possível falso rompimento abaixo do suporte (fechou de volta acima).')
      evidences.push({ label: 'Falso rompimento', value: 'Abaixo do suporte' })
    }
  }

  // 9.4: Reteste com pontuação de qualidade (toque + rejeição + confirmação)
  const retestTolerance = Math.max(tol * 0.9, priceRange * 0.01)
  const scoreRetest = (level: number, side: 'support' | 'resistance') => {
    const idx = referenceCandles.length - 1
    if (idx < 1) return null
    const c = referenceCandles[idx]
    const prevC = referenceCandles[idx - 1]
    const touched = Math.min(Math.abs(c.low - level), Math.abs(c.high - level), Math.abs(c.close - level)) <= retestTolerance || (c.low <= level + retestTolerance && c.high >= level - retestTolerance)
    if (!touched) return null

    const rejection = side === 'support'
      ? (c.lowerWick > c.body * 0.6 && c.close >= level - retestTolerance * 0.5)
      : (c.upperWick > c.body * 0.6 && c.close <= level + retestTolerance * 0.5)
    const confirmation = side === 'support'
      ? (c.close > c.open && c.close >= prevC.close)
      : (c.close < c.open && c.close <= prevC.close)
    const closeBackInside = side === 'support' ? c.close > level : c.close < level

    let quality = 0
    if (touched) quality += 35
    if (rejection) quality += 35
    if (confirmation) quality += 20
    if (closeBackInside) quality += 10
    quality = clamp(quality, 0, 100)

    const grade = quality >= 75 ? 'A' : quality >= 55 ? 'B' : 'C'
    return { quality, grade, touched, rejection, confirmation, closeBackInside }
  }

  if (support !== null) {
    const r = scoreRetest(support, 'support')
    if (r) {
      evidences.push({ label: 'Reteste de suporte', value: `Qualidade ${r.quality}/100 (${r.grade})`, detail: `toque=${r.touched ? 'sim' : 'não'} | rejeição=${r.rejection ? 'sim' : 'não'} | confirmação=${r.confirmation ? 'sim' : 'não'}` })
      if (r.quality >= 70) {
        bullPoints += 0.8
        reasons.push('Reteste de suporte válido (toque + rejeição + confirmação).')
      } else if (r.quality >= 50) {
        bullPoints += 0.35
        reasons.push('Reteste de suporte moderado (confirmação parcial).')
      } else {
        reasons.push('Reteste de suporte fraco (sem confirmação suficiente) — peso reduzido.')
      }
    } else {
      const dist = Math.abs(currentClose - support) / Math.max(priceRange, 0.0001)
      if (dist < 0.03) {
        reasons.push('Preço próximo ao suporte (possível região de reação), sem reteste confirmado.')
        evidences.push({ label: 'Proximidade do suporte', value: `${formatNum(dist * 100, 2)}% do range` })
      }
    }
  }

  if (resistance !== null) {
    const r = scoreRetest(resistance, 'resistance')
    if (r) {
      evidences.push({ label: 'Reteste de resistência', value: `Qualidade ${r.quality}/100 (${r.grade})`, detail: `toque=${r.touched ? 'sim' : 'não'} | rejeição=${r.rejection ? 'sim' : 'não'} | confirmação=${r.confirmation ? 'sim' : 'não'}` })
      if (r.quality >= 70) {
        bearPoints += 0.8
        reasons.push('Reteste de resistência válido (toque + rejeição + confirmação).')
      } else if (r.quality >= 50) {
        bearPoints += 0.35
        reasons.push('Reteste de resistência moderado (confirmação parcial).')
      } else {
        reasons.push('Reteste de resistência fraco (sem confirmação suficiente) — peso reduzido.')
      }
    } else {
      const dist = Math.abs(currentClose - resistance) / Math.max(priceRange, 0.0001)
      if (dist < 0.03) {
        reasons.push('Preço próximo à resistência (possível região de reação), sem reteste confirmado.')
        evidences.push({ label: 'Proximidade da resistência', value: `${formatNum(dist * 100, 2)}% do range` })
      }
    }
  }

  if (lastIsForming) {
    reasons.push('Último candle possivelmente em formação: rompimentos não foram tratados como confirmação definitiva.')
    missing.push('Confirmação do candle atual (possível candle em formação).')
  }

  // 9.6: Multi-timeframe estrutural (quando disponível)
  let mtfConflict: 'aligned' | 'conflict' | 'unknown' = 'unknown'
  if (options?.higherTFBias && options.higherTFBias !== 'WAIT') {
    const localBias = bullPoints > bearPoints + 0.5 ? 'CALL' : bearPoints > bullPoints + 0.5 ? 'PUT' : 'WAIT'
    if (localBias === 'WAIT') {
      mtfConflict = 'unknown'
      reasons.push(`MTF: viés local indefinido vs ${options.higherTFBias} (${options.higherTFStructureLabel ?? 'TF maior'}).`)
    } else if (localBias === options.higherTFBias) {
      mtfConflict = 'aligned'
      bullPoints += localBias === 'CALL' ? 0.3 : 0
      bearPoints += localBias === 'PUT' ? 0.3 : 0
      reasons.push(`MTF alinhado: estrutura local e ${options.higherTFStructureLabel ?? 'TF maior'} concordam (${options.higherTFBias}).`)
    } else {
      mtfConflict = 'conflict'
      reasons.push(`Conflito MTF: estrutura local (${localBias}) diverge do ${options.higherTFStructureLabel ?? 'TF maior'} (${options.higherTFBias}).`)
      evidences.push({ label: 'Conflito MTF', value: `Local ${localBias} x TF maior ${options.higherTFBias}` })
      missing.push('Conflito multi-timeframe estrutural (M1 vs M5/maior) sem resolução.')
    }
  } else {
    evidences.push({ label: 'MTF estrutural', value: 'Não disponível (análise em timeframe único)' })
  }

  // Visual indicator positions as complementary structural context (not a separate confirmation)
  if (visual) {
    const va = visual.emaAlignment
    const vb = visual.bollingerVisual
    const recognized = visual.indicators.filter(i => i.status !== 'NAO_IDENTIFICADO').length
    evidences.push({ label: 'Contexto visual de indicadores', value: `${recognized} indicador(es) reconhecido(s)` })
    if (va.priceAboveEma20 === true && va.priceAboveEma50 === true) {
      reasons.push('Visual: preço sustentado acima das EMAs (contexto estrutural comprador).')
      bullPoints += 0.2
    } else if (va.priceAboveEma20 === false && va.priceAboveEma50 === false) {
      reasons.push('Visual: preço sustentado abaixo das EMAs (contexto estrutural vendedor).')
      bearPoints += 0.2
    }
    if (vb.rejectionLower) { reasons.push('Visual: rejeição na banda inferior reforça zona de suporte/reação.'); bullPoints += 0.2 }
    if (vb.rejectionUpper) { reasons.push('Visual: rejeição na banda superior reforça zona de resistência/reação.'); bearPoints += 0.2 }
  }

  if (rangeDetected) {
    // range reduz convicção direcional
    reasons.push('Estrutura em RANGE: viés direcional reduzido; priorizar limites da caixa e confirmação.')
  }

  const diff = Math.abs(bullPoints - bearPoints)
  let direction: SpecialistResult['direction'] = 'WAIT'
  if (rangeDetected && diff < 1.2) {
    direction = 'WAIT'
    reasons.push('Range detectado sem rompimento confirmado: aguardar reação em suporte/resistência.')
  } else if (diff < 0.8) {
    direction = 'WAIT'
    reasons.push('Estrutura sem viés direcional claro.')
  } else if (bullPoints > bearPoints) {
    direction = 'CALL'
  } else {
    direction = 'PUT'
  }

  const dataQuality = clamp(Math.round((pivots.length >= 6 ? 90 : pivots.length >= 4 ? 72 : 48) - missing.length * 5 + (bestSupport && bestResistance ? 4 : 0)), 0, 100)
  const technicalConfidence = clamp(Math.round(44 + diff * 12 + (dataQuality - 50) * 0.15 - (rangeDetected ? 6 : 0) - (mtfConflict === 'conflict' ? 8 : 0)), 0, 92)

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
      id: 'structure',
      name: 'IA 06 — Estrutura de Mercado',
      role: 'Pivôs, HH/HL/LH/LL, BOS/CHoCH e zonas de S/R',
      status: pivots.length < 3 ? 'blocked' : 'ok',
      direction,
      technicalConfidence,
      dataQuality,
      evidences,
      missing,
      justification: reasons.join(' '),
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
        visualContext: visual?.emaAlignment ?? null,
      },
    },
  }
}
