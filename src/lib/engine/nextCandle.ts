import type { Candle, Direction, NextCandleProjection, NextCandleScenario, SpecialistResult } from './types'
import { ema, rsi, macd, stochastic, bollingerBands, atr, adx, linearRegressionSlope, lastValue, prevValue } from './ta'
import { clamp, formatNum } from './utils'

export interface NextCandleAnalysis {
  result: SpecialistResult
  projection: NextCandleProjection
}

export interface NextCandleContext {
  qualityScore?: number
  dataIntegrityAction?: string
  lastCandleForming?: boolean
  timeframe?: string
}

function avg(values: number[]): number {
  if (values.length === 0) return 0
  return values.reduce((a, b) => a + b, 0) / values.length
}

function std(values: number[]): number {
  if (values.length < 2) return 0
  const m = avg(values)
  const v = values.reduce((acc, x) => acc + (x - m) * (x - m), 0) / values.length
  return Math.sqrt(v)
}

function bodyPct(c: Candle): number {
  return c.range > 0 ? c.body / c.range : 0
}

function signedStrength(c: Candle): number {
  // -1..1 signed by direction and body dominance
  const dir = c.color === 'green' ? 1 : c.color === 'red' ? -1 : 0
  const dominance = clamp(bodyPct(c) * 1.2 + (c.range > 0 ? (Math.max(c.upperWick, c.lowerWick) / c.range) * -0.1 : 0), 0, 1)
  return dir * dominance
}

function clamp01(n: number): number {
  return clamp(n, 0, 1)
}

function momentumLabel(score: number): 'FORTE' | 'MODERADA' | 'FRACA' {
  if (score >= 68) return 'FORTE'
  if (score >= 48) return 'MODERADA'
  return 'FRACA'
}

function makeUnavailableProjection(reason: string): NextCandleProjection {
  return {
    direction: 'WAIT',
    bias: 'WAIT',
    biasConfidence: 0,
    confidenceRange: { min: 0, max: 20 },
    triggerConfirmed: false,
    outputLabel: 'SCORE_HEURISTICO',
    confidence: 0,
    projectedClose: null,
    projectedHigh: null,
    projectedLow: null,
    projectedColor: 'doji',
    magnitude: 'FRACA',
    reasoning: [reason],
    scenarios: {
      bull: {
        probability: 33.3,
        target: null,
        description: 'Continuidade/recuperação compradora só pode ser avaliada com dados válidos.',
        confirmation: 'Fechamento acima da máxima do último candle com corpo comprador e sem rejeição superior forte.',
        invalidation: 'Perda da mínima de referência ou rejeição superior clara.',
      },
      bear: {
        probability: 33.3,
        target: null,
        description: 'Continuidade/pressão vendedora só pode ser avaliada com dados válidos.',
        confirmation: 'Fechamento abaixo da mínima do último candle com corpo vendedor e sem rejeição inferior forte.',
        invalidation: 'Rejeição inferior clara ou recuperação acima da máxima de referência.',
      },
      neutral: {
        probability: 33.4,
        description: 'Aguardar mais dados/confirmação; sem base confiável para projetar.',
        confirmation: 'Novo candle fechar com range pequeno e pavios em ambos os lados.',
        invalidation: 'Rompimento com corpo forte e fechamento fora da faixa de consolidação.',
      },
    },
    candles: [],
    basis: ['Insuficiência de dados'],
    observed: ['Dados insuficientes ou qualidade baixa para leitura confiável do último candle.'],
    interpretation: ['Sem interpretação técnica confiável no estado atual.'],
    hypothesis: ['Hipótese suspensa até haver candles/dados válidos.'],
    whatConfirms: ['Aguardar novo candle fechado com leitura válida.'],
    whatInvalidates: ['Qualquer conclusão forçada sem dados válidos (deve permanecer WAIT).'],
  }
}

export function analyzeNextCandle(candles: Candle[], context: NextCandleContext = {}): NextCandleAnalysis {
  const evidences: SpecialistResult['evidences'] = []
  const missing: string[] = []
  const reasons: string[] = []
  const basis: string[] = []

  const qualityScore = typeof context.qualityScore === 'number' ? context.qualityScore : null
  const lastCandleForming = context.lastCandleForming === true || !!candles[candles.length - 1]?.possiblyForming
  const dataBlocked = context.dataIntegrityAction === 'NO_TRADE'

  // 17.3: limitar projeção quando dados insuficientes
  if (candles.length < 12 || dataBlocked || (qualityScore !== null && qualityScore < 25)) {
    const reason = dataBlocked
      ? 'Integridade dos dados bloqueou projeção (NO_TRADE).'
      : qualityScore !== null && qualityScore < 25
        ? `Qualidade visual insuficiente (${qualityScore}%) para projeção confiável.`
        : 'Poucos candles para projetar o próximo candle com segurança.'
    const projection = makeUnavailableProjection(reason)
    return {
      projection,
      result: {
        id: 'nextCandle',
        name: 'IA 15 — Próximo Candle (Projeção)',
        role: 'Projeta viés e gatilho do próximo candle (score heurístico, não probabilidade real calibrada)',
        status: 'blocked',
        direction: 'WAIT',
        technicalConfidence: 0,
        dataQuality: Math.round((Math.min(candles.length, 12) / 12) * 100),
        evidences,
        missing: ['Dados insuficientes/baixa qualidade para projeção.'],
        justification: reason,
        meta: { projection, outputLabel: 'SCORE_HEURISTICO' },
      },
    }
  }

  const closes = candles.map((c) => c.close)
  const highs = candles.map((c) => c.high)
  const lows = candles.map((c) => c.low)
  const last = candles[candles.length - 1]
  const prev = candles[candles.length - 2]
  const prev2 = candles[candles.length - 3]
  const lastN = candles.slice(-Math.min(8, candles.length))
  const last5 = candles.slice(-5)
  const last3 = candles.slice(-3)

  let bull = 0
  let bear = 0

  // 1) Micro momentum (last candles)
  const lastSigned = signedStrength(last)
  const prevSigned = signedStrength(prev)
  const microSlope3 = linearRegressionSlope(closes, Math.min(3, closes.length))
  const microSlope5 = linearRegressionSlope(closes, Math.min(5, closes.length))
  const microSlope8 = linearRegressionSlope(closes, Math.min(8, closes.length))
  if (lastSigned > 0.15) { bull += 1.2 * lastSigned; reasons.push('Último candle fechou em força compradora.') }
  if (lastSigned < -0.15) { bear += 1.2 * Math.abs(lastSigned); reasons.push('Último candle fechou em força vendedora.') }
  if (microSlope3 !== null) {
    if (microSlope3 > 0) { bull += clamp(microSlope3 * 1200, 0.1, 1.1); reasons.push('Micro-inclinação de 3 candles aponta para cima.') }
    if (microSlope3 < 0) { bear += clamp(Math.abs(microSlope3) * 1200, 0.1, 1.1); reasons.push('Micro-inclinação de 3 candles aponta para baixo.') }
  }
  if (microSlope5 !== null) {
    if (microSlope5 > 0) { bull += clamp(microSlope5 * 1000, 0.05, 0.9); basis.push('Slope 5 positivo') }
    if (microSlope5 < 0) { bear += clamp(Math.abs(microSlope5) * 1000, 0.05, 0.9); basis.push('Slope 5 negativo') }
  }
  if (microSlope8 !== null) {
    evidences.push({ label: 'Inclinação micro (8)', value: formatNum(microSlope8, 6) })
  }

  // 2) Sequence behavior
  const greenStreak = (() => { let n = 0; for (let i = candles.length - 1; i >= 0; i--) { if (candles[i].color === 'green') n++; else break } return n })()
  const redStreak = (() => { let n = 0; for (let i = candles.length - 1; i >= 0; i--) { if (candles[i].color === 'red') n++; else break } return n })()
  evidences.push({ label: 'Sequência atual', value: greenStreak > 0 ? `${greenStreak} verde(s)` : redStreak > 0 ? `${redStreak} vermelha(s)` : 'neutra' })
  if (greenStreak >= 3) { bull += 0.7; reasons.push(`Sequência de ${greenStreak} candles verdes favorece continuação compradora.`) }
  if (redStreak >= 3) { bear += 0.7; reasons.push(`Sequência de ${redStreak} candles vermelhos favorece continuação vendedora.`) }
  if (greenStreak === 1 && prev?.color === 'red') { bull += 0.2; reasons.push('Último candle virou para verde após candle vermelho (possível início de reação).') }
  if (redStreak === 1 && prev?.color === 'green') { bear += 0.2; reasons.push('Último candle virou para vermelho após candle verde (possível início de pressão vendedora).') }

  // 3) EMA context
  const ema9 = ema(closes, 9)
  const ema20 = ema(closes, 20)
  const ema50 = ema(closes, 50)
  const e9 = lastValue(ema9)
  const e20 = lastValue(ema20)
  const e50 = lastValue(ema50)
  const e9p = prevValue(ema9, 1)
  const e20p = prevValue(ema20, 1)
  if (e9 !== null && e20 !== null) {
    if (last.close > e9 && e9 > e20) { bull += 0.9; reasons.push('Preço acima da EMA9 e EMA9 acima da EMA20 (continuação de alta provável).') }
    if (last.close < e9 && e9 < e20) { bear += 0.9; reasons.push('Preço abaixo da EMA9 e EMA9 abaixo da EMA20 (continuação de baixa provável).') }
    if (e9p !== null && e20p !== null) {
      if (e9p <= e20p && e9 > e20) { bull += 0.8; reasons.push('Cruzamento recente EMA9 acima da EMA20 favorece próximo candle comprador.') }
      if (e9p >= e20p && e9 < e20) { bear += 0.8; reasons.push('Cruzamento recente EMA9 abaixo da EMA20 favorece próximo candle vendedor.') }
    }
  }
  if (e20 !== null && e50 !== null) {
    if (e20 > e50) bull += 0.3
    if (e20 < e50) bear += 0.3
    evidences.push({ label: 'EMA 20/50', value: `${e20 > e50 ? 'Alta' : e20 < e50 ? 'Baixa' : 'Neutra'} (${formatNum(e20, 4)} / ${formatNum(e50, 4)})` })
  } else {
    missing.push('EMA20/EMA50 incompletas para projeção completa.')
  }

  // 4) RSI momentum
  const rsi7 = rsi(closes, 7)
  const rsi14 = rsi(closes, 14)
  const r7 = lastValue(rsi7)
  const r7p = prevValue(rsi7, 1)
  const r14 = lastValue(rsi14)
  const r14p = prevValue(rsi14, 1)
  if (r7 !== null) {
    evidences.push({ label: 'RSI 7', value: formatNum(r7, 2) })
    if (r7 > 55 && r7 < 75) { bull += 0.6; reasons.push('RSI 7 em zona de força compradora.') }
    if (r7 < 45 && r7 > 25) { bear += 0.6; reasons.push('RSI 7 em zona de força vendedora.') }
    if (r7p !== null && r7 > r7p) bull += 0.25
    if (r7p !== null && r7 < r7p) bear += 0.25
    if (r7 <= 25 && r7p !== null && r7 > r7p) { bull += 0.8; reasons.push('RSI 7 saindo de sobrevenda (reação provável no próximo candle).') }
    if (r7 >= 75 && r7p !== null && r7 < r7p) { bear += 0.8; reasons.push('RSI 7 saindo de sobrecompra (correção provável no próximo candle).') }
  } else {
    missing.push('RSI 7 indisponível.')
  }
  if (r14 !== null) {
    evidences.push({ label: 'RSI 14', value: formatNum(r14, 2) })
    if (r14p !== null) {
      if (r14 > r14p && r14 >= 45 && r14 <= 68) bull += 0.35
      if (r14 < r14p && r14 <= 55 && r14 >= 32) bear += 0.35
    }
  }

  // 5) MACD acceleration
  const macdSeries = macd(closes, 12, 26, 9)
  const m = macdSeries[macdSeries.length - 1] ?? null
  const mp = macdSeries[macdSeries.length - 2] ?? null
  if (m) {
    evidences.push({ label: 'MACD hist', value: formatNum(m.histogram, 5) })
    if (m.histogram > 0) bull += 0.35
    if (m.histogram < 0) bear += 0.35
    if (mp) {
      const delta = m.histogram - mp.histogram
      if (delta > 0) { bull += 0.45; basis.push('Histograma MACD acelerando para cima') }
      if (delta < 0) { bear += 0.45; basis.push('Histograma MACD acelerando para baixo') }
      if (mp.histogram <= 0 && m.histogram > 0) { bull += 0.9; reasons.push('Cruzamento MACD para cima favorece próximo candle de alta.') }
      if (mp.histogram >= 0 && m.histogram < 0) { bear += 0.9; reasons.push('Cruzamento MACD para baixo favorece próximo candle de baixa.') }
    }
  } else {
    missing.push('MACD indisponível.')
  }

  // 6) Stochastic
  const st = stochastic(highs, lows, closes, 14, 3, 3)
  const stLast = st[st.length - 1] ?? null
  const stPrev = st[st.length - 2] ?? null
  if (stLast) {
    evidences.push({ label: 'Stoch %K/%D', value: `${formatNum(stLast.k, 1)} / ${formatNum(stLast.d, 1)}` })
    if (stLast.k > stLast.d && stLast.k < 85) bull += 0.35
    if (stLast.k < stLast.d && stLast.k > 15) bear += 0.35
    if (stPrev) {
      if (stPrev.k <= stPrev.d && stLast.k > stLast.d) { bull += 0.7; reasons.push('Estocástico cruzando para cima (gatilho de compra para o próximo candle).') }
      if (stPrev.k >= stPrev.d && stLast.k < stLast.d) { bear += 0.7; reasons.push('Estocástico cruzando para baixo (gatilho de venda para o próximo candle).') }
    }
    if (stLast.k < 20 && stLast.k > (stPrev?.k ?? stLast.k)) { bull += 0.4; reasons.push('Estocástico em sobrevenda reagindo para cima.') }
    if (stLast.k > 80 && stLast.k < (stPrev?.k ?? stLast.k)) { bear += 0.4; reasons.push('Estocástico em sobrecompra reagindo para baixo.') }
  }

  // 7) Bollinger context (mean reversion vs continuation)
  const bb = bollingerBands(closes, 20, 2)
  const bbLast = bb[bb.length - 1] ?? null
  let bbPbForChop: number | null = null
  if (bbLast) {
    evidences.push({ label: 'BB %B', value: formatNum(bbLast.percentB, 3) })
    bbPbForChop = bbLast.percentB
    const pb = bbLast.percentB
    const lastC = last.close
    if (pb <= 0.05 && lastC > prev.close) { bull += 1.0; reasons.push('Preço rejeitou banda inferior (reação compradora provável).') }
    if (pb >= 0.95 && lastC < prev.close) { bear += 1.0; reasons.push('Preço rejeitou banda superior (reação vendedora provável).') }
    if (pb > 0.55 && pb < 0.95 && last.color === 'green' && e20 !== null && last.close > e20) {
      bull += 0.4; reasons.push('Preço caminhando na parte superior da Bollinger com força compradora (continuação).')
    }
    if (pb < 0.45 && pb > 0.05 && last.color === 'red' && e20 !== null && last.close < e20) {
      bear += 0.4; reasons.push('Preço caminhando na parte inferior da Bollinger com força vendedora (continuação).')
    }
    // mean reversion if stretched too far with doji/weak candle
    if (pb > 1.05 && bodyPct(last) < 0.35) { bear += 0.5; reasons.push('Sobre-extensão acima da banda superior com candle fraco (risco de pullback).') }
    if (pb < -0.05 && bodyPct(last) < 0.35) { bull += 0.5; reasons.push('Sobre-extensão abaixo da banda inferior com candle fraco (risco de pullback).') }
  }

  // 8) Rejection / wick analysis on last candle
  const lastBody = bodyPct(last)
  const upperWickPct = last.range > 0 ? last.upperWick / last.range : 0
  const lowerWickPct = last.range > 0 ? last.lowerWick / last.range : 0
  evidences.push({ label: 'Corpo último candle', value: `${formatNum(lastBody * 100, 1)}%` })
  if (lowerWickPct >= 0.45 && last.close >= last.open) { bull += 0.8; reasons.push('Pavio inferior forte no último candle (rejeição de baixa).') }
  if (upperWickPct >= 0.45 && last.close <= last.open) { bear += 0.8; reasons.push('Pavio superior forte no último candle (rejeição de alta).') }
  if (last.color === 'green' && lastBody >= 0.6 && last.close > last.open) { bull += 0.5; reasons.push('Corpo comprador dominante no último candle.') }
  if (last.color === 'red' && lastBody >= 0.6 && last.close < last.open) { bear += 0.5; reasons.push('Corpo vendedor dominante no último candle.') }
  // indecision
  if (lastBody <= 0.15 && Math.abs(upperWickPct - lowerWickPct) < 0.15) {
    reasons.push('Último candle mostra indecisão (doji/pequeno). O próximo candle precisa de confirmação.')
    bull *= 0.9
    bear *= 0.9
  }

  // 9) Pattern context (simple local)
  if (prev && last) {
    if (prev.color === 'red' && last.color === 'green' && last.close >= prev.open && last.open <= prev.close) {
      bull += 1.1; reasons.push('Engolfo de alta recente: próximo candle tende a confirmar alta.')
    }
    if (prev.color === 'green' && last.color === 'red' && last.close <= prev.open && last.open >= prev.close) {
      bear += 1.1; reasons.push('Engolfo de baixa recente: próximo candle tende a confirmar baixa.')
    }
    // 2-candle rejection follow-through
    if (prev2) {
      const lows3 = [prev2.low, prev.low, last.low]
      const highs3 = [prev2.high, prev.high, last.high]
      const minLow = Math.min(...lows3)
      const maxHigh = Math.max(...highs3)
      if (last.low === minLow && lowerWickPct > 0.35 && last.color === 'green') {
        bull += 0.4; reasons.push('Último candle fez mínima local com rejeição e fechou verde (possível reversão de curto prazo).')
      }
      if (last.high === maxHigh && upperWickPct > 0.35 && last.color === 'red') {
        bear += 0.4; reasons.push('Último candle fez máxima local com rejeição e fechou vermelho (possível reversão de curto prazo).')
      }
    }
  }

  // 10) Historical sequence similarity on this same chart (local statistical edge)
  // Look at last-3-candle "signature" and see what followed similar signatures before.
  const seqBias = computeSequenceBias(candles)
  if (seqBias.samples >= 4) {
    evidences.push({ label: 'Viés por sequência (amostras)', value: `${seqBias.samples}x (↑${seqBias.up} / ↓${seqBias.down})` })
    if (seqBias.bias === 'CALL') { bull += clamp(0.4 + (seqBias.edge * 1.2), 0.4, 1.2); reasons.push(`Padrão de sequência semelhante neste gráfico favoreceu ALTA em ${seqBias.up}/${seqBias.samples} casos.`); basis.push('Sequência histórica local') }
    if (seqBias.bias === 'PUT') { bear += clamp(0.4 + (seqBias.edge * 1.2), 0.4, 1.2); reasons.push(`Padrão de sequência semelhante neste gráfico favoreceu BAIXA em ${seqBias.down}/${seqBias.samples} casos.`); basis.push('Sequência histórica local') }
  } else {
    evidences.push({ label: 'Viés por sequência', value: 'Amostras insuficientes' })
  }

  // 11) ATR / volatility context for projection size
  const atr14 = atr(highs, lows, closes, 14)
  const atrLast = lastValue(atr14)
  const avgRange = avg(last5.map((c) => c.range))
  const projRange = atrLast ?? avgRange ?? last.range
  evidences.push({ label: 'Range projetado (ATR/ref)', value: formatNum(projRange, 5) })

  // 12) Regime penalty (sideways = lower confidence)
  const range5 = Math.max(...last5.map(c => c.high)) - Math.min(...last5.map(c => c.low))
  const flat = microSlope5 !== null && Math.abs(microSlope5) < (avgRange * 0.03)
  if (flat && Math.abs(bull - bear) < 1.0) {
    reasons.push('Mercado lateral/compacto: próxima vela pode oscilar sem direção clara.')
    bull *= 0.9
    bear *= 0.9
  }

  // 13) Choppiness / alternation penalty (avoids overconfidence in sideways markets)
  const last6 = candles.slice(-6)
  let alternations = 0
  for (let i = 1; i < last6.length; i++) {
    const a = last6[i - 1].color
    const b = last6[i].color
    if ((a === 'green' && b === 'red') || (a === 'red' && b === 'green')) alternations++
  }
  const overlapCount = last5.filter((c) => {
    const mid = (c.high + c.low) / 2
    return Math.abs(c.close - mid) / Math.max(c.range, 0.0001) < 0.2
  }).length
  const isChoppy = alternations >= 3 || (alternations >= 2 && overlapCount >= 2)
  if (isChoppy) {
    const penalty = alternations >= 4 ? 0.62 : 0.75
    bull *= penalty
    bear *= penalty
    reasons.push(`Mercado com alternância/indecisão (${alternations} alternâncias recentes): reduzir confiança da projeção.`)
    basis.push('Penalidade por chop/alternância')
  }

  // 13b) Efficiency ratio (Kaufman-like): low = choppy/noisy
  const erWindow = closes.slice(-10)
  let pathSum = 0
  for (let i = 1; i < erWindow.length; i++) pathSum += Math.abs(erWindow[i] - erWindow[i - 1])
  const netMove = erWindow.length > 1 ? Math.abs(erWindow[erWindow.length - 1] - erWindow[0]) : 0
  const efficiency = pathSum > 0 ? netMove / pathSum : 0
  if (efficiency < 0.2) {
    bull *= 0.68
    bear *= 0.68
    reasons.push(`Baixa eficiência direcional (${formatNum(efficiency * 100, 1)}%): mercado choppy, próxima vela incerta.`)
    basis.push('Eficiência direcional baixa')
  } else if (efficiency < 0.35) {
    bull *= 0.82
    bear *= 0.82
    reasons.push(`Eficiência direcional moderada (${formatNum(efficiency * 100, 1)}%): possível ruído.`)
  }
  evidences.push({ label: 'Eficiência direcional (10)', value: `${formatNum(efficiency * 100, 1)}%` })

  // ADX (usado para endurecer bloqueio de chop)
  const adxSeries = adx(highs, lows, closes, 14)
  const adx14 = lastValue(adxSeries)
  if (adx14 !== null) evidences.push({ label: 'ADX 14', value: formatNum(adx14, 2) })

  // 14) Contradiction penalty (mixed signals)
  const contradiction = (bull > 0 && bear > 0) ? Math.min(bull, bear) / Math.max(bull, bear) : 0
  if (contradiction > 0.72) {
    bull *= 0.9
    bear *= 0.9
    reasons.push('Sinais mistos entre alta e baixa: projeção menos confiável.')
  }

  // 15) Macro-vs-micro conflict penalty (e.g. micro bounce in bearish structure)
  const macroBull = (e20 !== null && e50 !== null && e20 > e50) || (microSlope8 !== null && microSlope8 > 0)
  const macroBear = (e20 !== null && e50 !== null && e20 < e50) || (microSlope8 !== null && microSlope8 < 0)
  let macroConflict = false
  if (bull > bear && macroBear && !(e20 !== null && e50 !== null && e20 > e50)) {
    bull *= 0.85
    macroConflict = true
    reasons.push('Projeção de alta vai contra contexto macro (EMAs/slope 8) — possível correção curta, não reversão confirmada.')
    basis.push('Conflito macro x micro')
  }
  if (bear > bull && macroBull && !(e20 !== null && e50 !== null && e20 < e50)) {
    bear *= 0.85
    macroConflict = true
    reasons.push('Projeção de baixa vai contra contexto macro (EMAs/slope 8) — possível correção curta, não reversão confirmada.')
    basis.push('Conflito macro x micro')
  }

  // Compute direction and confidence
  const diff = Math.abs(bull - bear)
  const total = bull + bear
  let direction: Direction = 'WAIT'
  if (diff >= 1.0 && bull > bear) direction = 'CALL'
  else if (diff >= 1.0 && bear > bull) direction = 'PUT'
  else direction = 'WAIT'

  // 17.5: separar "viés" de "gatilho" (viés pode existir sem recomendação de entrada)
  let bias: Direction = bull === bear ? 'WAIT' : (bull > bear ? 'CALL' : 'PUT')
  const biasConfidenceRaw = Math.round(38 + diff * 9 + (total > 0 ? (diff / total) * 28 : 0) + Math.min(candles.length, 80) * 0.1)

  // Hard guard: very choppy market => don't guess next candle direction aggressively
  if (efficiency < 0.15 && diff < 2.2) {
    direction = 'WAIT'
  }
  // 17.1: Endurecer bloqueio em chop: efficiency < 0.2 => NEUTRAL e confidence baixa
  const bbMiddle = bbPbForChop !== null && bbPbForChop >= 0.4 && bbPbForChop <= 0.6
  const adxLow = adx14 !== null ? adx14 < 20 : true
  const adxVeryLow = adx14 !== null ? adx14 < 15 : false
  const chopByAdxBb = bbMiddle && adxLow && (alternations >= 4 || (adxVeryLow && efficiency < 0.45) || (alternations >= 3 && efficiency < 0.35))
  const hardChopBlock = efficiency < 0.2 || chopByAdxBb
  if (efficiency < 0.2) {
    direction = 'WAIT'
    bias = 'WAIT'
    reasons.push('Próximo candle: bloco por baixa eficiência direcional (mercado choppy).')
    basis.push('Bloqueio P0: eficiência < 20%')
  }
  // 17.1: alternância alta + BB meio + ADX baixo => NEUTRAL e confidence baixa
  if (chopByAdxBb) {
    direction = 'WAIT'
    bias = 'WAIT'
    reasons.push(`Próximo candle: bloco por chop (alternância ${alternations}, BB meio=${bbMiddle ? 'sim' : 'não'}, ADX ${adx14 !== null ? formatNum(adx14, 1) : 'N/D'}, eficiência ${formatNum(efficiency * 100, 1)}%).`)
    basis.push('Bloqueio P0: chop (BB meio + ADX baixo + alternância/eficiência fraca)')
  }
  if (isChoppy && bbMiddle && adxLow && diff < 1.8) {
    direction = 'WAIT'
    reasons.push('Próximo candle: lateral/chop com ADX baixo e preço no meio da banda — sem gatilho.')
    basis.push('Bloqueio chop reforçado (BB meio + ADX baixo)')
  }
  if (adxVeryLow && bbMiddle && efficiency < 0.45) {
    direction = 'WAIT'
    bias = 'WAIT'
    reasons.push('Próximo candle: ADX muito baixo + preço no meio da Bollinger + eficiência insuficiente => neutro.')
    basis.push('Bloqueio P0 reforçado: ADX muito baixo + BB meio + eficiência insuficiente')
  }

  // 17.3: limitar projeção quando candle em formação / qualidade baixa
  const qualityLow = typeof context.qualityScore === 'number' ? context.qualityScore < 40 : false
  if (lastCandleForming) {
    direction = 'WAIT'
    reasons.push('Último candle possivelmente em formação: projeção acionável bloqueada (aguardar fechamento).')
    basis.push('Candle em formação')
  }
  if (qualityLow) {
    reasons.push(`Qualidade visual baixa (${context.qualityScore}%) reduz confiabilidade da projeção.`)
    basis.push('Qualidade visual baixa')
  }

  // Convert to confidence (not win-rate guarantee)
  const dominance = total > 0 ? diff / total : 0
  let confidence = Math.round(38 + diff * 9 + dominance * 28 + Math.min(candles.length, 80) * 0.1)
  const lowEff = efficiency < 0.2
  if (isChoppy || lowEff) confidence -= (alternations >= 4 || lowEff) ? 18 : 10
  else if (efficiency < 0.35) confidence -= 6
  if (contradiction > 0.72) confidence -= 6
  if (macroConflict) confidence -= 8
  if (lastCandleForming) confidence -= 12
  if (qualityLow) confidence -= 10
  confidence = clamp(confidence, 15, 95)
  if (direction === 'WAIT') confidence = Math.min(confidence, 55)
  if (efficiency < 0.2) confidence = Math.min(confidence, 45)
  if (chopByAdxBb) confidence = Math.min(confidence, 45)
  if (lastCandleForming) confidence = Math.min(confidence, 45)

  // 17.5: gatilho mínimo para transformar viés em direção acionável
  const triggerConfirmed = direction !== 'WAIT'
    && !lastCandleForming
    && !qualityLow
    && confidence >= 55
    && diff >= 1.2
    && !(macroConflict && contradiction > 0.6)
  if (!triggerConfirmed) {
    if (direction !== 'WAIT') {
      reasons.push(`Viés ${direction} detectado, mas sem gatilho confirmado para ação (direção acionável = WAIT).`)
    }
    direction = 'WAIT'
  }

  // Scenario probabilities (normalized, honest)
  let bullProb = 50 + (bull - bear) * 6 + (r7 !== null ? (r7 - 50) * 0.15 : 0)
  bullProb = clamp(bullProb, 12, 88)
  let bearProb = 100 - bullProb
  // small neutral bucket based on indecision
  const indecision = lastBody < 0.2 ? 12 : lastBody < 0.35 ? 7 : 4
  const neutralProb = clamp(indecision + (direction === 'WAIT' ? 10 : 0), 4, 28)
  const rem = 100 - neutralProb
  bullProb = clamp((bullProb / 100) * rem, 5, 95)
  bearProb = clamp(rem - bullProb, 5, 95)
  // renormalize
  const sumP = bullProb + bearProb + neutralProb
  const nBull = (bullProb / sumP) * 100
  const nBear = (bearProb / sumP) * 100
  const nNeutral = (neutralProb / sumP) * 100

  const projectedColor: 'green' | 'red' | 'doji' = (triggerConfirmed ? bias : direction) === 'CALL' ? 'green' : (triggerConfirmed ? bias : direction) === 'PUT' ? 'red' : 'doji'
  const magnitude = momentumLabel(confidence)

  // 17.6: intervalo de incerteza
  const uncertainty = clamp(
    6
      + (isChoppy ? 6 : 0)
      + (contradiction > 0.72 ? 4 : 0)
      + (macroConflict ? 3 : 0)
      + (lastCandleForming ? 6 : 0)
      + (qualityLow ? 5 : 0)
      + (efficiency < 0.35 ? 4 : 0),
    4,
    18,
  )
  const confidenceRange = { min: clamp(confidence - uncertainty, 5, 95), max: clamp(confidence + uncertainty, 5, 99) }

  // Projected OHLC (visual-scale projection)
  const lastClose = last.close
  const directionSign = bias === 'CALL' ? 1 : bias === 'PUT' ? -1 : 0
  const move = projRange * (0.35 + dominance * 0.45) * directionSign
  const projectedClose = clamp(lastClose + move, 0, 1)
  const projectedHigh = clamp(Math.max(lastClose, projectedClose) + projRange * 0.18, 0, 1)
  const projectedLow = clamp(Math.min(lastClose, projectedClose) - projRange * 0.18, 0, 1)

  // Multi-candle projection (next 3) - kept for backward compatibility
  const candlesProjection = buildNextCandles({
    baseClose: projectedClose,
    baseRange: projRange,
    direction: bias,
    confidence,
    bullProb: nBull,
    bearProb: nBear,
    slope: microSlope5 ?? microSlope3 ?? 0,
  })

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
    reasons,
  })

  const refClose = last.close
  const refHigh = last.high
  const refLow = last.low
  const observed: string[] = [
    `Último candle ${last.color === 'green' ? 'verde' : last.color === 'red' ? 'vermelho' : 'doji'} (abertura/fechamento relativos no range visual): corpo ${formatNum(bodyPct(last) * 100, 1)}%, pavio superior ${formatNum(upperWickPct * 100, 1)}%, pavio inferior ${formatNum(lowerWickPct * 100, 1)}%.`,
    `Sequência recente: ${greenStreak > 0 ? `${greenStreak} candle(s) verde(s)` : redStreak > 0 ? `${redStreak} candle(s) vermelho(s)` : 'sem sequência dominante'}.`,
    `Eficiência direcional (10): ${formatNum(efficiency * 100, 1)}% | Alternâncias recentes: ${alternations} | ADX14: ${adx14 !== null ? formatNum(adx14, 2) : 'N/D'}.`,
    `Momentum observado: RSI7 ${r7 !== null ? formatNum(r7, 1) : 'N/D'} / RSI14 ${r14 !== null ? formatNum(r14, 1) : 'N/D'}${m ? ` | MACD hist ${formatNum(m.histogram, 5)}` : ''}${stLast ? ` | Stoch %K ${formatNum(stLast.k, 1)}` : ''}.`,
  ]
  const interpretation: string[] = [
    `Viés heurístico: ${bias}${triggerConfirmed ? ' (gatilho mínimo presente)' : ' (sem gatilho acionável; direção final WAIT)'}.`,
    macroConflict ? 'Conflito macro x micro: possível correção curta, não reversão confirmada.' : 'Sem conflito macro x micro dominante detectado.',
    isChoppy ? 'Contexto com alternância/chop: projeção de continuidade perde confiabilidade.' : 'Contexto sem chop extremo dominante.',
    lastCandleForming ? 'Último candle possivelmente em formação: leitura sujeita a mudança.' : 'Último candle tratado como fechado para a projeção.',
  ]
  const hypothesis: string[] = [
    `Cenário de continuidade (${bias === 'CALL' ? 'alta' : bias === 'PUT' ? 'baixa' : 'neutro'}): próximo candle segue o lado dominante se romper a referência com corpo e sem rejeição imediata.`,
    `Cenário de correção: retorno à média/Bollinger média após estiramento, sem romper estrutura.`,
    `Cenário de reversão: falha no rompimento + rejeição (pavio) + fechamento contra o movimento anterior.`,
  ]
  const whatConfirms: string[] = []
  const whatInvalidates: string[] = []
  if (bias === 'CALL') {
    whatConfirms.push(`Fechamento do próximo candle acima da máxima de referência (${formatNum(refHigh, 5)}) com corpo comprador e sem pavio superior dominante.`)
    whatInvalidates.push(`Fechamento abaixo da mínima de referência (${formatNum(refLow, 5)}) ou rejeição superior forte que negue o rompimento.`)
  } else if (bias === 'PUT') {
    whatConfirms.push(`Fechamento do próximo candle abaixo da mínima de referência (${formatNum(refLow, 5)}) com corpo vendedor e sem pavio inferior dominante.`)
    whatInvalidates.push(`Fechamento acima da máxima de referência (${formatNum(refHigh, 5)}) ou rejeição inferior forte que negue o rompimento.`)
  } else {
    whatConfirms.push('Aguardar candle fechado rompendo um lado do range com corpo e confirmação.')
    whatInvalidates.push('Entrar sem rompimento confirmado em contexto neutro/choppy.')
  }
  whatInvalidates.push('Se o candle atual ainda estiver em formação, aguardar fechamento antes de validar qualquer cenário.')

  const bullScenario: NextCandleScenario = {
    probability: Number(nBull.toFixed(1)),
    heuristicScore: Number(nBull.toFixed(1)),
    target: clamp(refClose + projRange * (0.4 + dominance * 0.4), 0, 1),
    description: bias === 'CALL'
      ? 'Continuidade compradora: expansão acima da máxima de referência com corpo verde.'
      : 'Correção/reversão compradora: rejeição de baixa e recuperação acima da referência.',
    confirmation: `Fechamento acima de ${formatNum(refHigh, 5)} com corpo comprador.`,
    invalidation: `Perda de ${formatNum(refLow, 5)} ou pavio superior forte com fechamento fraco.`,
  }
  const bearScenario: NextCandleScenario = {
    probability: Number(nBear.toFixed(1)),
    heuristicScore: Number(nBear.toFixed(1)),
    target: clamp(refClose - projRange * (0.4 + dominance * 0.4), 0, 1),
    description: bias === 'PUT'
      ? 'Continuidade vendedora: expansão abaixo da mínima de referência com corpo vermelho.'
      : 'Correção/reversão vendedora: rejeição de alta e perda da referência.',
    confirmation: `Fechamento abaixo de ${formatNum(refLow, 5)} com corpo vendedor.`,
    invalidation: `Recuperação acima de ${formatNum(refHigh, 5)} ou pavio inferior forte com fechamento forte.`,
  }
  const neutralScenario = {
    probability: Number(nNeutral.toFixed(1)),
    heuristicScore: Number(nNeutral.toFixed(1)),
    description: 'Consolidação/indecisão: candle pequeno, pavios em ambos os lados ou permanência dentro do range.',
    confirmation: 'Candle fechar dentro do range anterior com corpo reduzido.',
    invalidation: 'Rompimento com corpo forte e fechamento fora do range.',
  }

  const projection: NextCandleProjection = {
    direction,
    bias,
    biasConfidence: clamp(biasConfidenceRaw, 15, 95),
    confidenceRange,
    triggerConfirmed,
    outputLabel: 'SCORE_HEURISTICO',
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
      neutral: neutralScenario,
    },
    candles: candlesProjection,
    horizons,
    basis: (basis.length ? basis : ['Momentum + indicadores + estrutura + sequência local']).concat(['Saída heurística (não calibrada como probabilidade real)']),
    observed,
    interpretation,
    hypothesis,
    whatConfirms,
    whatInvalidates,
  }

  evidences.push({ label: 'Viés heurístico', value: bias })
  evidences.push({ label: 'Direção acionável (gatilho)', value: direction })
  evidences.push({ label: 'Score heurístico da projeção', value: `${confidence}% (faixa ${confidenceRange.min}-${confidenceRange.max}%)` })
  evidences.push({ label: 'Força', value: magnitude })
  evidences.push({ label: 'Score heurístico Alta/Baixa/Neutra', value: `${nBull.toFixed(1)}% / ${nBear.toFixed(1)}% / ${nNeutral.toFixed(1)}%` })
  evidences.push({ label: 'Confirma cenário principal', value: whatConfirms[0] || 'N/D' })
  evidences.push({ label: 'Invalida cenário principal', value: whatInvalidates[0] || 'N/D' })
  if (microSlope5 !== null) evidences.push({ label: 'Inclinação 5 candles', value: formatNum(microSlope5, 6) })
  if (microSlope3 !== null) evidences.push({ label: 'Inclinação 3 candles', value: formatNum(microSlope3, 6) })

  const result: SpecialistResult = {
    id: 'nextCandle',
    name: 'IA 15 — Próximo Candle (Projeção)',
    role: 'Projeta viés e gatilho do próximo candle (score heurístico, não probabilidade real calibrada)',
    status: 'ok',
    direction,
    technicalConfidence: confidence,
    dataQuality: clamp(Math.round((Math.min(candles.length, 80) / 80) * 100), 25, 100),
    evidences,
    missing,
    justification: [
      `Próximo candle (heurístico): viés ${bias}, direção acionável ${direction} (${confidence}%, faixa ${confidenceRange.min}-${confidenceRange.max}%, força ${magnitude.toLowerCase()}).`,
      ...reasons.slice(0, 4),
    ].join(' '),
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
      outputLabel: 'SCORE_HEURISTICO',
      adx14,
      efficiency,
      alternations,
      lastCandleForming,
    },
  }

  return { result, projection }
}

function computeSequenceBias(candles: Candle[]): { samples: number; up: number; down: number; bias: Direction; edge: number } {
  const n = candles.length
  if (n < 20) return { samples: 0, up: 0, down: 0, bias: 'WAIT', edge: 0 }

  // Signature from last 3 candles: color + relative body strength bucket
  const sig = signatureOf(candles.slice(-3))
  let up = 0
  let down = 0
  let samples = 0
  for (let i = 3; i < n - 1; i++) {
    const window = candles.slice(i - 3, i)
    if (signatureOf(window) === sig) {
      const next = candles[i]
      if (next.color === 'green') up++
      else if (next.color === 'red') down++
      samples++
    }
  }
  if (samples < 4) return { samples, up, down, bias: 'WAIT', edge: 0 }
  const upRate = up / samples
  const downRate = down / samples
  const edge = Math.abs(upRate - downRate)
  let bias: Direction = 'WAIT'
  if (upRate >= 0.62 && up >= down + 2) bias = 'CALL'
  else if (downRate >= 0.62 && down >= up + 2) bias = 'PUT'
  return { samples, up, down, bias, edge }
}

function signatureOf(candles: Candle[]): string {
  return candles.map((c) => {
    const dir = c.color === 'green' ? 'G' : c.color === 'red' ? 'R' : 'D'
    const b = c.range > 0 ? c.body / c.range : 0
    const bucket = b >= 0.6 ? 'L' : b >= 0.3 ? 'M' : 'S'
    return `${dir}${bucket}`
  }).join('-')
}

function buildNextCandles(params: {
  baseClose: number
  baseRange: number
  direction: Direction
  confidence: number
  bullProb: number
  bearProb: number
  slope: number
}): NextCandleProjection['candles'] {
  const out: NextCandleProjection['candles'] = []
  const { baseClose, baseRange, direction, confidence, bullProb, bearProb, slope } = params

  for (let i = 1; i <= 3; i++) {
    const decay = i === 1 ? 1 : i === 2 ? 0.78 : 0.62
    const localConf = clamp(Math.round(confidence * decay - (i - 1) * 4), 20, 95)
    let dir: Direction = direction
    // For 2nd/3rd candle, allow continuation unless probabilities are close
    if (i > 1) {
      const gap = Math.abs(bullProb - bearProb)
      if (gap < 8) dir = 'WAIT'
      else if (direction === 'WAIT') dir = bullProb > bearProb ? 'CALL' : 'PUT'
      else dir = direction
      // small slope sanity
      if (i === 3 && Math.abs(slope) < baseRange * 0.01 && localConf < 55) dir = 'WAIT'
    }

    const color: 'green' | 'red' | 'doji' = dir === 'CALL' ? 'green' : dir === 'PUT' ? 'red' : 'doji'
    const estRange = baseRange * (i === 1 ? 1 : i === 2 ? 0.92 : 0.85)
    const note = i === 1
      ? (dir === 'WAIT' ? 'Próximo candle tende a indecisão/pequena oscilação.' : `Próximo candle tende a ${dir === 'CALL' ? 'alta' : 'baixa'} com base na confluência atual.`)
      : i === 2
        ? (dir === 'WAIT' ? 'Segundo candle pode consolidar antes de definir direção.' : `Segundo candle pode manter ${dir === 'CALL' ? 'pressão compradora' : 'pressão vendedora'} se o primeiro confirmar.`)
        : (dir === 'WAIT' ? 'Terceiro candle com maior incerteza; use confirmação.' : `Terceiro candle projeta continuação ${dir === 'CALL' ? 'altista' : 'baixista'}, porém com incerteza maior.`)

    out.push({
      index: i,
      direction: dir,
      color,
      confidence: localConf,
      estimatedRange: Number(estRange.toFixed(6)),
      note,
    })
  }

  return out
}

function buildHorizons(params: {
  direction: Direction
  confidence: number
  bullProb: number
  bearProb: number
  neutralProb: number
  baseRange: number
  dominance: number
  contradiction: number
  isChoppy: boolean
  efficiency: number
  macroConflict: boolean
  reasons: string[]
}): NonNullable<NextCandleProjection['horizons']> {
  const { direction, confidence, bullProb, bearProb, neutralProb, baseRange, dominance, contradiction, isChoppy, efficiency, macroConflict, reasons } = params
  const horizons = [1, 2, 3, 5]
  return horizons.map((h) => {
    const decay = h === 1 ? 1 : h === 2 ? 0.84 : h === 3 ? 0.7 : 0.52
    const uncertaintyBoost = h === 1 ? 0 : h === 2 ? 4 : h === 3 ? 8 : 14
    let pBull = bullProb
    let pBear = bearProb
    let pNeutral = neutralProb

    // As horizon increases, pull probabilities toward neutral.
    pBull = 33.34 + (pBull - 33.34) * decay
    pBear = 33.34 + (pBear - 33.34) * decay
    pNeutral = 100 - pBull - pBear
    pNeutral = clamp(pNeutral + uncertaintyBoost + (isChoppy ? 4 : 0) + (contradiction > 0.72 ? 3 : 0) + (efficiency < 0.2 ? 4 : 0), 5, 60)
    const rem = 100 - pNeutral
    const bullShare = (pBull + pBear) > 0 ? pBull / (pBull + pBear) : 0.5
    pBull = clamp(rem * bullShare, 5, 90)
    pBear = clamp(rem - pBull, 5, 90)

    // Re-normalize
    const sum = pBull + pBear + pNeutral
    pBull = (pBull / sum) * 100
    pBear = (pBear / sum) * 100
    pNeutral = (pNeutral / sum) * 100

    let dir: Direction = direction
    const top = Math.max(pBull, pBear, pNeutral)
    const gap = Math.abs(pBull - pBear)
    if (pNeutral === top || gap < (h <= 2 ? 6 : 10)) dir = 'WAIT'
    else dir = pBull > pBear ? 'CALL' : 'PUT'

    const conf = clamp(Math.round(confidence * decay - (isChoppy ? 8 : 0) - (macroConflict ? 4 : 0) - (contradiction > 0.72 ? 4 : 0)), 15, 95)
    const magnitude = conf >= 68 ? 'FORTE' : conf >= 48 ? 'MODERADA' : 'FRACA'
    const rangeEstimate = Number((baseRange * (h === 1 ? 1 : h === 2 ? 1.25 : h === 3 ? 1.55 : 2.1)).toFixed(6))

    const rationale: string[] = []
    if (dir === 'CALL') rationale.push('Score heurístico de alta supera baixa no horizonte, com base no contexto atual.')
    else if (dir === 'PUT') rationale.push('Score heurístico de baixa supera alta no horizonte, com base no contexto atual.')
    else rationale.push('Sem vantagem heurística clara no horizonte (scores próximos ou neutralidade elevada).')
    if (h >= 3) rationale.push('Incerteza aumenta com o horizonte; usar confirmação de candles fechados.')
    if (dominance > 0.35 && dir !== 'WAIT') rationale.push('Dominância direcional presente no curto prazo.')
    if (reasons.length > 0) rationale.push(reasons[Math.min(2, reasons.length - 1)])

    const risks: string[] = []
    if (isChoppy) risks.push('Mercado lateral/choppy pode invalidar a projeção.')
    if (contradiction > 0.72) risks.push('Sinais contraditórios entre indicadores.')
    if (macroConflict) risks.push('Conflito entre micro e macro tendência.')
    if (efficiency < 0.2) risks.push('Baixa eficiência direcional (ruído alto).')
    if (h >= 3) risks.push('Horizonte maior reduz confiabilidade da estimativa.')
    if (risks.length === 0) risks.push('Mesmo com confluência, eventos externos/ruído podem alterar o próximo candle.')

    return {
      horizon: h,
      direction: dir,
      confidence: conf,
      probabilityUp: Number(pBull.toFixed(1)),
      probabilityDown: Number(pBear.toFixed(1)),
      probabilityNeutral: Number(pNeutral.toFixed(1)),
      expectedMagnitude: magnitude as 'FORTE' | 'MODERADA' | 'FRACA',
      rangeEstimate,
      rationale: rationale.slice(0, 4),
      risks: risks.slice(0, 4),
    }
  })
}
