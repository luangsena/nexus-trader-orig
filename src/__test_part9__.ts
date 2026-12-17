declare const process: { exit(code?: number): never };

import { mergeEngineWithExternal, MERGE_DECISION_MATRIX } from './lib/engine/mergeEngineWithExternal'
import type { AnalysisResult, ConsensusResult, SpecialistResult } from './lib/engine/types'
import type { GatewayResponse } from './lib/aiGateway'

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(msg)
}

function test(name: string, fn: () => void) {
  try {
    fn()
    console.log(`OK  - ${name}`)
  } catch (e: any) {
    console.error(`FAIL- ${name}`)
    console.error(e?.stack || e)
    process.exit(1)
  }
}

function makeConsensus(partial: Partial<ConsensusResult> = {}): ConsensusResult {
  return {
    signal: 'HOLD',
    direction: 'WAIT',
    setupQuality: 45,
    setupQualityScore: 45,
    statisticalProbability: null,
    calibratedProbability: null,
    confidenceLabel: 'BAIXA',
    blocked: true,
    blockReasons: [],
    blockCodes: [],
    reasons: [],
    conflicts: [],
    agreementCount: 2,
    totalEvaluated: 8,
    supportScore: 1,
    opposeScore: 1,
    neutralScore: 6,
    entryWindow: null,
    expirationSuggestion: null,
    expirationBasis: null,
    opportunityScore: 40,
    signalSpeed: 'LENTO',
    expirationMinutes: null,
    expirationSeconds: null,
    expirationAlt: null,
    aiSummary: 'Resumo local',
    entryTimeExact: null,
    entryTimeBasis: null,
    ...partial,
  }
}

function makeSpecialist(id: string, partial: Partial<SpecialistResult> = {}): SpecialistResult {
  return {
    id: id as any,
    name: id,
    role: id,
    status: 'ok',
    direction: 'WAIT',
    technicalConfidence: 50,
    dataQuality: 80,
    evidences: [],
    missing: [],
    justification: 'ok',
    ...partial,
  }
}

function makeResult(partial: Partial<AnalysisResult> = {}): AnalysisResult {
  const consensus = makeConsensus(partial.consensus as any)
  const base: AnalysisResult = {
    signal: consensus.signal,
    confidence: consensus.setupQuality,
    trend: 'LATERAL',
    support: 'N/D (escala visual)',
    resistance: 'N/D (escala visual)',
    riskReward: 'N/D',
    breakout: false,
    entryTime: '00:00:00',
    duration: '1 min',
    durationLabel: '1 MINUTO',
    recommendation: 'Aguardar',
    summary: 'Resumo local',
    summaryNote: 'Nota',
    patterns: [],
    indicators: [],
    direction: consensus.direction,
    timeframe: 'M1',
    timeframeReason: 'test',
    marketType: 'standard',
    imageQuality: 80,
    imageQualityIssues: [],
    extraction: { candlesDetected: 60, scale: 'pixel-normalized', chartAreaFound: true, notes: [] },
    visualRecognition: {
      engine: 'NEXUS COLOR RECOGNITION ENGINE',
      status: 'ok',
      overallQuality: 80,
      notes: [],
      warnings: [],
      indicators: [],
      emaAlignment: {
        ema20AboveEma50: null, ema20AboveEma100: null, ema50AboveEma100: null,
        priceAboveEma20: null, priceAboveEma50: null, ema20Slope: null, ema50Slope: null,
        ema100Slope: null, separation: null, cross20_50: null, cross50_100: null,
      },
      bollingerVisual: {
        upperDetected: false, middleDetected: false, lowerDetected: false,
        priceNearUpper: null, priceNearLower: null, priceOutsideUpper: null, priceOutsideLower: null,
        squeeze: null, expansion: null, rejectionUpper: null, rejectionLower: null,
        walkingUpper: null, walkingLower: null,
      },
      rsiVisual: {
        rsiLineDetected: false, overboughtLineDetected: false, oversoldLineDetected: false,
        position: 'unknown', direction: 'unknown', leavingOverbought: null, leavingOversold: null, valueEstimateAllowed: false,
      },
      platformUsed: 'generic',
      platformDetected: 'unknown',
      platformAutoDetected: true,
      legend: { detected: false, entries: [], notes: [] },
      panels: [],
      recognitionMode: 'hybrid',
    },
    indicatorsSnapshot: {
      ema20: null, ema50: null, ema100: null, ema20Prev: null, ema50Prev: null,
      emaSlope20: null, emaSlope50: null, rsi14: null, rsi7: null, rsi14Prev: null, rsi7Prev: null,
      bb: null, atr14: null, adx14: null,
    },
    specialists: [
      makeSpecialist('trend'),
      makeSpecialist('momentum'),
      makeSpecialist('structure'),
      makeSpecialist('confirmation', { id: 'confirmation' as any, meta: { verdict: 'OK' } as any }),
    ],
    consensus,
    stages: [
      { id: 'loading', label: 'CARREGANDO', status: 'done' },
      { id: 'consensus', label: 'CONSENSO', status: 'done' },
      { id: 'done', label: 'PRONTO', status: 'done' },
    ],
    generatedAt: new Date().toISOString(),
    engineVersion: 'test',
    schemaVersion: '2.0.0',
    isSimulated: false,
    setupQualityScore: consensus.setupQuality,
    heuristicDirectionScore: consensus.direction === 'WAIT' ? 0 : consensus.setupQuality,
    calibratedProbability: null,
  }
  return { ...base, ...partial, consensus: { ...base.consensus, ...(partial.consensus as any) } }
}

function gw(result: Partial<NonNullable<GatewayResponse['result']>> & { direction: 'CALL' | 'PUT' | 'WAIT'; confidence: number }, extra: Partial<GatewayResponse> = {}): GatewayResponse {
  const mergedResult: NonNullable<GatewayResponse['result']> = {
    schemaVersion: '1.0',
    expirationMinutes: null,
    expirationSeconds: null,
    ...result,
    direction: result.direction,
    confidence: result.confidence,
    confluenceScore: result.confluenceScore ?? 70,
    shouldEnter: result.shouldEnter ?? (result.direction !== 'WAIT' && result.confidence >= 60),
    noTrade: result.noTrade ?? result.direction === 'WAIT',
    reasons: result.reasons ?? ['EMA alinhada', 'RSI confirmou'],
    summary: result.summary ?? 'Resumo gateway',
    nextCandle: result.nextCandle ?? { direction: result.direction, confidence: Math.max(50, result.confidence - 5), color: result.direction === 'CALL' ? 'verde' : result.direction === 'PUT' ? 'vermelho' : 'neutro', reason: 'contexto' },
  }
  return {
    ok: true,
    provider: 'openai',
    providerName: 'OpenAI',
    model: 'gpt-4o-mini',
    latencyMs: 1500,
    requestId: 'req-test-1',
    result: mergedResult,
    attempts: [{ provider: 'openai', name: 'OpenAI', model: 'gpt-4o-mini', ok: true, status: 200, latencyMs: 1500 }],
    ...extra,
  }
}

// 27.2: matriz explícita existe e cobre regras principais
test('27.2 matriz explícita contém regras principais', () => {
  assert(Array.isArray(MERGE_DECISION_MATRIX) && MERGE_DECISION_MATRIX.length >= 8, 'matriz deve ter regras')
  const ids = new Set(MERGE_DECISION_MATRIX.map((r) => r.id))
  for (const id of ['M01', 'M02', 'M03', 'M04', 'M05', 'M07', 'M09']) {
    assert(ids.has(id), `regra ${id} ausente`)
  }
})

// 27.1: WAIT por risco/dado/regime NÃO pode ser promovido
test('27.1 não promove WAIT por bloqueio de risco/regime (mesmo com gateway CALL forte)', () => {
  const local = makeResult({
    consensus: makeConsensus({
      direction: 'WAIT',
      signal: 'HOLD',
      blocked: true,
      setupQuality: 48,
      blockReasons: ['Regime CHOP detectado: mercado lateral sem eficiência direcional.'],
      blockCodes: ['REGIME_CHOP'] as any,
    }),
  })
  const out = mergeEngineWithExternal(local, gw({ direction: 'CALL', confidence: 88, confluenceScore: 82 }))
  assert(out.meta.finalDirection === 'WAIT', 'deve manter WAIT')
  assert(out.meta.promoted === false, 'não deve promover')
  assert(out.meta.decision === 'PROMOTION_BLOCKED', `decision incorreta: ${out.meta.decision}`)
  assert(out.result.consensus.mergeAudit?.ruleId === 'M04', 'deveria usar regra M04')
  assert((out.result.consensus.reasons.join(' | ').toLowerCase().includes('não promoveu') || out.result.consensus.reasons.join(' | ').toLowerCase().includes('nÃ£o promoveu') || out.result.consensus.reasons.join(' ').toLowerCase().includes('nao promoveu')), 'deve registrar motivo de não promoção')
})

// 27.1: confirmação soberana bloqueia promoção
test('27.1 não promove WAIT quando confirmação é soberana (NO_TRADE)', () => {
  const local = makeResult({
    consensus: makeConsensus({
      direction: 'WAIT',
      signal: 'HOLD',
      blocked: true,
      setupQuality: 52,
      blockReasons: ['Aguardando confirmação adicional.'],
      blockCodes: ['LOW_CONFLUENCE'] as any,
      diagnostics: { recommendedAction: 'NO_TRADE' } as any,
    }),
    specialists: [
      makeSpecialist('trend'),
      makeSpecialist('confirmation', { id: 'confirmation' as any, meta: { verdict: 'NO_TRADE' } as any }),
    ],
  })
  const out = mergeEngineWithExternal(local, gw({ direction: 'PUT', confidence: 91, confluenceScore: 85 }))
  assert(out.meta.finalDirection === 'WAIT', 'deve manter WAIT')
  assert(out.meta.decision === 'PROMOTION_BLOCKED', 'não deve promover com confirmação soberana')
})

// 27.1 (Regra fundamental do prompt): IA NUNCA promove WAIT -> CALL/PUT sozinha, mesmo com gateway forte.
test('27.1 WAIT por baixa confiança NÃO é promovido mesmo com gateway forte (IA não promove sozinha)', () => {
  const local = makeResult({
    consensus: makeConsensus({
      direction: 'WAIT',
      signal: 'HOLD',
      blocked: false,
      setupQuality: 52,
      blockReasons: ['Confluência insuficiente para entrada.'],
      blockCodes: ['LOW_CONFLUENCE'] as any,
      agreementCount: 3,
      totalEvaluated: 9,
      diagnostics: { recommendedAction: 'WAIT' } as any,
    }),
    imageQuality: 82,
  })
  const out = mergeEngineWithExternal(local, gw({ direction: 'CALL', confidence: 84, confluenceScore: 78, shouldEnter: true }))
  assert(out.meta.finalDirection === 'WAIT', `IA não pode promover WAIT; direção final deveria ser WAIT, recebeu ${out.meta.finalDirection}`)
  assert(out.meta.promoted === false, 'promoted deve ser false')
  assert(out.meta.decision === 'PROMOTION_BLOCKED', `decision incorreta: ${out.meta.decision}`)
  assert(out.result.consensus.mergeAudit?.ruleId === 'M05' || out.result.consensus.mergeAudit?.ruleId === 'M06', `deveria usar regra M05/M06, recebeu ${out.result.consensus.mergeAudit?.ruleId}`)
  assert(out.result.consensus.mergeAudit?.promoted === false, 'audit deve registrar promoted=false')
  const reasons = out.result.consensus.reasons.join(' | ').toLowerCase()
  assert(reasons.includes('não promoveu') || reasons.includes('nao promoveu'), 'deve registrar motivo de não promoção')
  assert(reasons.includes('sugestão externa registrada') || reasons.includes('contexto'), 'deve registrar sugestão externa como contexto')
})

// 27.1: exceção NÃO promove se gateway é fraco/parcial
test('27.1 exceção NÃO promove quando gateway é fraco/parcial', () => {
  const local = makeResult({
    consensus: makeConsensus({
      direction: 'WAIT',
      signal: 'HOLD',
      blocked: false,
      setupQuality: 52,
      blockReasons: ['Confluência insuficiente para entrada.'],
      blockCodes: ['LOW_CONFLUENCE'] as any,
      agreementCount: 3,
      totalEvaluated: 9,
    }),
  })
  const weakGateway = gw({ direction: 'CALL', confidence: 62, confluenceScore: 40, reasons: [] as any, summary: '' as any }, { latencyMs: 32000, attempts: [{ provider: 'x', ok: false, status: 500 }, { provider: 'y', ok: true, status: 200 }] as any })
  // remove nextCandle para tornar parcial
  ;(weakGateway.result as any).nextCandle = null
  const out = mergeEngineWithExternal(local, weakGateway)
  assert(out.meta.finalDirection === 'WAIT', 'não deve promover com gateway fraco/parcial')
  assert(out.meta.promoted === false, 'promoted deve ser false')
  assert(out.meta.decision === 'PROMOTION_BLOCKED', `decision incorreta: ${out.meta.decision}`)
})

// 27.4: mesma direção mas gap grande de confiança reduz score
test('27.4 mesma direção com gap grande de confiança reduz score (sem sinal mais forte)', () => {
  const local = makeResult({
    consensus: makeConsensus({ direction: 'CALL', signal: 'BUY', blocked: false, setupQuality: 82, blockReasons: [], blockCodes: [] as any }),
    direction: 'CALL' as any,
    signal: 'BUY' as any,
  })
  const out = mergeEngineWithExternal(local, gw({ direction: 'CALL', confidence: 40, confluenceScore: 45 }))
  assert(out.meta.finalDirection === 'CALL', 'direção deve permanecer CALL')
  assert(out.result.consensus.setupQuality < 82, `score deveria cair, ficou ${out.result.consensus.setupQuality}`)
  assert(out.meta.decision === 'DISAGREE_REDUCED', `decision incorreta: ${out.meta.decision}`)
})

// 27.4: conflito oposto => WAIT
test('27.4 conflito oposto (local CALL x gateway PUT) vira WAIT e não gera sinal forte', () => {
  const local = makeResult({
    consensus: makeConsensus({ direction: 'CALL', signal: 'BUY', blocked: false, setupQuality: 78, blockReasons: [], blockCodes: [] as any }),
    direction: 'CALL' as any,
    signal: 'BUY' as any,
  })
  const out = mergeEngineWithExternal(local, gw({ direction: 'PUT', confidence: 83, confluenceScore: 75 }))
  assert(out.meta.finalDirection === 'WAIT', 'conflito oposto deve virar WAIT')
  assert(out.result.consensus.blocked === true, 'deve bloquear')
  assert(out.result.consensus.setupQuality <= 70, `score não deveria ficar forte: ${out.result.consensus.setupQuality}`)
  assert(out.meta.decision === 'CONFLICT_WAIT', `decision incorreta: ${out.meta.decision}`)
  assert(out.meta.conflicted === true, 'conflicted deve ser true')
})

// 27.4: confirmação da mesma direção aumenta score de forma ponderada
test('27.3/27.4 confirmação mesma direção aumenta score com peso de confiabilidade', () => {
  const local = makeResult({
    consensus: makeConsensus({ direction: 'CALL', signal: 'BUY', blocked: false, setupQuality: 70, blockReasons: [], blockCodes: [] as any }),
    direction: 'CALL' as any,
    signal: 'BUY' as any,
  })
  const out = mergeEngineWithExternal(local, gw({ direction: 'CALL', confidence: 82, confluenceScore: 78 }))
  assert(out.meta.finalDirection === 'CALL', 'deve manter CALL')
  assert(out.result.consensus.setupQuality > 70, 'score deve subir')
  assert(out.meta.decision === 'CONFIRMED', `decision incorreta: ${out.meta.decision}`)
})

// 27.3: resposta parcial pesa menos
test('27.3 resposta parcial tem peso menor que resposta completa (boost menor)', () => {
  const local = makeResult({
    consensus: makeConsensus({ direction: 'PUT', signal: 'SELL', blocked: false, setupQuality: 68, blockReasons: [], blockCodes: [] as any }),
    direction: 'PUT' as any,
    signal: 'SELL' as any,
  })
  const complete = gw({ direction: 'PUT', confidence: 80, confluenceScore: 75, reasons: ['r1', 'r2'], summary: 'ok' })
  const partial = gw({ direction: 'PUT', confidence: 80, confluenceScore: 75, reasons: [] as any, summary: '' as any })
  ;(partial.result as any).nextCandle = null
  const a = mergeEngineWithExternal(local, complete)
  const b = mergeEngineWithExternal(local, partial)
  assert(b.result.consensus.setupQuality <= a.result.consensus.setupQuality, `parcial deveria ter boost menor/igual (${b.result.consensus.setupQuality} vs ${a.result.consensus.setupQuality})`)
  assert((b.result.consensus.mergeAudit?.gatewayReliability || 0) < (a.result.consensus.mergeAudit?.gatewayReliability || 1), 'confiabilidade parcial deve ser menor')
})

// Gateway WAIT bloqueia/reduz sinal local
test('27.1/27.2 gateway WAIT bloqueia ou reduz sinal local (não cria sinal)', () => {
  const local = makeResult({
    consensus: makeConsensus({ direction: 'CALL', signal: 'BUY', blocked: false, setupQuality: 62, blockReasons: [], blockCodes: [] as any }),
    direction: 'CALL' as any,
    signal: 'BUY' as any,
  })
  const out = mergeEngineWithExternal(local, gw({ direction: 'WAIT', confidence: 78, confluenceScore: 30, shouldEnter: false, noTrade: true, reasons: ['contexto indefinido'] }))
  assert(out.result.consensus.setupQuality < 62, 'score deve reduzir')
  assert(out.meta.decision === 'BLOCKED_BY_GATEWAY', `decision incorreta: ${out.meta.decision}`)
})

// Gateway indisponível mantém local
test('27.2 gateway indisponível mantém local e registra decisão', () => {
  const local = makeResult({
    consensus: makeConsensus({ direction: 'PUT', signal: 'SELL', blocked: false, setupQuality: 71, blockReasons: [], blockCodes: [] as any }),
    direction: 'PUT' as any,
    signal: 'SELL' as any,
  })
  const out = mergeEngineWithExternal(local, { ok: false, error: 'timeout', errorType: 'TIMEOUT' })
  assert(out.meta.finalDirection === 'PUT', 'deve manter direção local')
  assert(out.meta.decision === 'GATEWAY_UNAVAILABLE', 'decision deve ser GATEWAY_UNAVAILABLE')
  const reason = String(out.result.consensus.mergeAudit?.reason || '').toLowerCase()
  assert(reason.includes('indispon') || reason.includes('gateway'), 'deve registrar motivo')
})

// 27.6 modo somente local
test('27.6 modo somente local ignora gateway na decisão', () => {
  const local = makeResult({
    consensus: makeConsensus({ direction: 'WAIT', signal: 'HOLD', blocked: false, setupQuality: 55, blockReasons: ['Confluência insuficiente para entrada.'], blockCodes: ['LOW_CONFLUENCE'] as any, agreementCount: 3, totalEvaluated: 8 }),
  })
  const out = mergeEngineWithExternal(local, gw({ direction: 'CALL', confidence: 90, confluenceScore: 90 }), { mode: 'local_only' })
  assert(out.meta.finalDirection === 'WAIT', 'não deve alterar direção no modo local_only')
  assert(out.meta.applied === false, 'não deve aplicar merge')
  assert(out.meta.decision === 'LOCAL_ONLY', 'decision deve ser LOCAL_ONLY')
})

// 27.6 modo comparativo
test('27.6 modo comparativo registra gateway mas não altera decisão', () => {
  const local = makeResult({
    consensus: makeConsensus({ direction: 'CALL', signal: 'BUY', blocked: false, setupQuality: 74, blockReasons: [], blockCodes: [] as any }),
    direction: 'CALL' as any,
    signal: 'BUY' as any,
  })
  const out = mergeEngineWithExternal(local, gw({ direction: 'PUT', confidence: 95, confluenceScore: 90 }), { mode: 'ai_comparative' })
  assert(out.meta.finalDirection === 'CALL', 'não deve alterar decisão no modo comparativo')
  assert(out.meta.applied === false, 'applied deve ser false em comparativo')
  assert(out.meta.decision === 'COMPARATIVE_ONLY', 'decision deve ser COMPARATIVE_ONLY')
  assert(out.result.consensus.mergeAudit?.gatewayDirection === 'PUT', 'deve registrar direção do gateway')
})

console.log('\nALL TESTS PASSED (part 9)')
