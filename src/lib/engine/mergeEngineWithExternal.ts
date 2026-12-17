import type { AnalysisResult, BlockCode, Direction, RiskItem, SpecialistResult } from './types'
import type { GatewayResponse } from '../aiGateway'

export type MergeMode = 'local_only' | 'local_plus_ai' | 'ai_comparative'

export type MergeDecisionCode =
  | 'LOCAL_ONLY'
  | 'GATEWAY_UNAVAILABLE'
  | 'COMPARATIVE_ONLY'
  | 'CONFIRMED'
  | 'BLOCKED_BY_GATEWAY'
  | 'PROMOTED'
  | 'PROMOTION_BLOCKED'
  | 'CONFLICT_WAIT'
  | 'CONFLICT_REDUCED'
  | 'DISAGREE_REDUCED'
  | 'KEPT_LOCAL'

export interface MergeGatewayOptions {
  /** Quando true (padrão), o merge não promove sinal em cenários de bloqueio soberano. */
  conservative?: boolean
  /** 27.6: modo de operação do merge. */
  mode?: MergeMode
}

export interface MergeMatrixRule {
  id: string
  when: string
  local: 'CALL_PUT' | 'WAIT' | 'ANY'
  gateway: 'SAME' | 'OPPOSITE' | 'WAIT' | 'CALL_PUT' | 'UNAVAILABLE' | 'ANY'
  riskBlocked: 'YES' | 'NO' | 'ANY'
  action: MergeDecisionCode
  result: 'KEEP' | 'PROMOTE' | 'WAIT' | 'REDUCE' | 'BOOST' | 'RECORD_ONLY'
}

export interface MergeAudit {
  mode: MergeMode
  decision: MergeDecisionCode
  decisionLabel: string
  ruleId: string
  matrixRule: string
  reason: string
  promoted: boolean
  blocked: boolean
  conflicted: boolean
  keptLocal: boolean
  localDirection: Direction
  gatewayDirection: Direction | null
  finalDirection: Direction
  gatewayReliability: number
  gatewayReliabilityLabel: 'ALTA' | 'MEDIA' | 'BAIXA'
  gatewayReliabilityFactors: string[]
  partialResponse: boolean
  sameSignalConfidenceGap: number | null
  scoreDelta: number
  hardBlocksDetected: string[]
  waitPromotionAllowed: boolean
  timestamp: string
}

export interface MergeGatewayMeta {
  applied: boolean
  promoted: boolean
  conflicted: boolean
  finalDirection: Direction
  blockCodes: BlockCode[]
  note: string
  decision?: MergeDecisionCode
  mode?: MergeMode
  audit?: MergeAudit
}

/** 27.2: matriz explícita (documentada em código) */
export const MERGE_DECISION_MATRIX: MergeMatrixRule[] = [
  { id: 'M01', when: 'Modo somente local', local: 'ANY', gateway: 'ANY', riskBlocked: 'ANY', action: 'LOCAL_ONLY', result: 'KEEP' },
  { id: 'M02', when: 'Gateway indisponível/falhou', local: 'ANY', gateway: 'UNAVAILABLE', riskBlocked: 'ANY', action: 'GATEWAY_UNAVAILABLE', result: 'KEEP' },
  { id: 'M03', when: 'Modo comparativo (A/B)', local: 'ANY', gateway: 'ANY', riskBlocked: 'ANY', action: 'COMPARATIVE_ONLY', result: 'RECORD_ONLY' },
  { id: 'M04', when: 'Local WAIT por risco/dado/regime/confirmação soberana + gateway CALL/PUT', local: 'WAIT', gateway: 'CALL_PUT', riskBlocked: 'YES', action: 'PROMOTION_BLOCKED', result: 'KEEP' },
  { id: 'M05', when: 'Local WAIT (qualquer motivo, inclusive baixa confiança) + gateway CALL/PUT: IA nunca promove sozinha; registra sugestão como contexto', local: 'WAIT', gateway: 'CALL_PUT', riskBlocked: 'NO', action: 'PROMOTION_BLOCKED', result: 'KEEP' },
  { id: 'M06', when: 'Local WAIT + gateway CALL/PUT fraco/incompleto: não promove e sinaliza baixa confiabilidade externa', local: 'WAIT', gateway: 'CALL_PUT', riskBlocked: 'NO', action: 'PROMOTION_BLOCKED', result: 'KEEP' },
  { id: 'M07', when: 'Local CALL/PUT + gateway mesma direção', local: 'CALL_PUT', gateway: 'SAME', riskBlocked: 'ANY', action: 'CONFIRMED', result: 'BOOST' },
  { id: 'M08', when: 'Local CALL/PUT + gateway WAIT', local: 'CALL_PUT', gateway: 'WAIT', riskBlocked: 'ANY', action: 'BLOCKED_BY_GATEWAY', result: 'REDUCE' },
  { id: 'M09', when: 'Local CALL/PUT + gateway direção oposta', local: 'CALL_PUT', gateway: 'OPPOSITE', riskBlocked: 'ANY', action: 'CONFLICT_WAIT', result: 'WAIT' },
  { id: 'M10', when: 'Local WAIT + gateway WAIT', local: 'WAIT', gateway: 'WAIT', riskBlocked: 'ANY', action: 'KEPT_LOCAL', result: 'KEEP' },
]

/** 22.3: classifica motivos textuais em códigos estáveis para métricas/agregação. */
export function classifyBlockReason(reason: string): BlockCode {
  const r = String(reason || '').toLowerCase()
  if (!r.trim()) return 'OTHER'
  if (r.includes('timeout') || r.includes('tempo limite')) return 'TIMEOUT_STAGE'
  // Dados insuficientes (não confundir com "confluência insuficiente")
  const isConfluenceLow = r.includes('conflu')
  if (!isConfluenceLow && (r.includes('dados insuficientes') || r.includes('amostra insuficiente') || r.includes('insuficiente para an') || r.includes('insuficiente para dec') || r.includes('insuficiente para operar') || r.includes('insuficiente para aval'))) return 'INSUFFICIENT_DATA'
  if (r.includes('poucos candles') || r.includes('sem candles') || r.includes('nenhum candle') || r.includes('no candles')) return 'NO_CANDLES'
  if (r.includes('qualidade') && (r.includes('imagem') || r.includes('baixa'))) return 'IMAGE_QUALITY_LOW'
  if (r.includes('extraç') || r.includes('falha ao analisar') || r.includes('não foi possível analisar')) return 'EXTRACTION_FAILED'
  if (r.includes('chop')) return 'REGIME_CHOP'
  if (r.includes('regime') || r.includes('transiç') || r.includes('lateral')) return 'REGIME_TRANSITION'
  if (r.includes('conflito estrutural') || r.includes('conflito forte') || r.includes('conflito moderado')) return 'CONFLICT_STRUCTURAL'
  if (r.includes('conflu')) return 'LOW_CONFLUENCE'
  if (r.includes('rr') || r.includes('risco/retorno') || r.includes('risco retorno')) return 'RR_INSUFFICIENT'
  if (r.includes('gatilho') || r.includes('trigger')) return 'NO_TRIGGER'
  if (r.includes('no_trade') || r.includes('não operar')) return 'RISK_NO_TRADE'
  if (r.includes('wait_confirmation') || r.includes('aguardar confirma')) return 'RISK_WAIT_CONFIRMATION'
  if (r.includes('gateway') && (r.includes('indispon') || r.includes('falhou') || r.includes('timeout'))) return 'GATEWAY_UNAVAILABLE'
  if (r.includes('gateway') && r.includes('conflito')) return 'GATEWAY_CONFLICT'
  if (r.includes('integridade') || r.includes('corrompid')) return 'DATA_INTEGRITY_CRITICAL'
  if (r.includes('cap ') || r.includes('limitado') || r.includes('cap aplicado')) return 'CAP_APPLIED'
  // fallback genérico para "insuficiente" residual (dados/contexto), mas não confluência
  if (r.includes('insuficiente')) return 'INSUFFICIENT_DATA'
  return 'OTHER'
}

export function classifyBlockReasons(reasons: string[] | undefined | null): BlockCode[] {
  const out = new Set<BlockCode>()
  for (const r of reasons || []) out.add(classifyBlockReason(r))
  return Array.from(out)
}

export function mergeBlockCodes(...lists: Array<BlockCode[] | undefined | null>): BlockCode[] {
  const out = new Set<BlockCode>()
  for (const list of lists) {
    for (const code of list || []) out.add(code)
  }
  return Array.from(out)
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n))
}

function cloneResult<T>(value: T): T {
  if (typeof structuredClone === 'function') return structuredClone(value)
  return JSON.parse(JSON.stringify(value)) as T
}

function pushUnique(arr: string[], value: string) {
  if (!value) return
  if (!arr.includes(value)) arr.push(value)
}

function ensureConsensusCodes(result: AnalysisResult) {
  const fromReasons = classifyBlockReasons(result.consensus.blockReasons)
  const fromAudit = result.consensus.audit?.blockCodes || []
  const fromExisting = result.consensus.blockCodes || []
  result.consensus.blockCodes = mergeBlockCodes(fromExisting, fromReasons, fromAudit)
  if (result.consensus.audit) {
    result.consensus.audit.blockCodes = mergeBlockCodes(result.consensus.audit.blockCodes, fromReasons)
  }
}

function setFinalDirection(result: AnalysisResult, direction: Direction) {
  result.consensus.direction = direction
  result.consensus.signal = direction === 'CALL' ? 'BUY' : direction === 'PUT' ? 'SELL' : 'HOLD'
  result.direction = direction
  result.signal = result.consensus.signal
  if (direction === 'CALL') result.trend = 'ALTA'
  else if (direction === 'PUT') result.trend = 'BAIXA'
  else if (result.trend !== 'ALTA' && result.trend !== 'BAIXA') result.trend = 'LATERAL'
}

function syncCanonicalScores(result: AnalysisResult) {
  result.consensus.setupQualityScore = result.consensus.setupQuality
  result.consensus.calibratedProbability = result.consensus.statisticalProbability ?? null
  result.setupQualityScore = result.consensus.setupQuality
  result.confidence = result.consensus.setupQuality
  result.calibratedProbability = result.consensus.statisticalProbability ?? null
  // Score heurístico de direção: usa setupQuality como base e zera quando WAIT.
  result.heuristicDirectionScore = result.consensus.direction === 'WAIT' ? 0 : Math.round(clamp(result.consensus.setupQuality, 0, 100))
}

function withGatewayStage(stages: AnalysisResult['stages']): AnalysisResult['stages'] {
  const hasGateway = stages.some((s) => s.id === 'gateway')
  if (hasGateway) return stages
  const gateway = { id: 'gateway', label: 'IA EXTERNA (GATEWAY / FALLBACK AUTO)', status: 'pending' as const }
  const doneIdx = stages.findIndex((s) => s.id === 'done')
  if (doneIdx === -1) return [...stages, gateway]
  return [...stages.slice(0, doneIdx), gateway, ...stages.slice(doneIdx)]
}

export function ensureGatewayStage(stages: AnalysisResult['stages']): AnalysisResult['stages'] {
  return withGatewayStage(stages)
}

function decisionLabel(code: MergeDecisionCode): string {
  const map: Record<MergeDecisionCode, string> = {
    LOCAL_ONLY: 'Somente local',
    GATEWAY_UNAVAILABLE: 'Gateway indisponível',
    COMPARATIVE_ONLY: 'Comparativo (sem efeito)',
    CONFIRMED: 'Confirmou',
    BLOCKED_BY_GATEWAY: 'Bloqueou / reduziu',
    PROMOTED: 'Promoveu (exceção controlada)',
    PROMOTION_BLOCKED: 'Não promoveu',
    CONFLICT_WAIT: 'Conflito -> WAIT',
    CONFLICT_REDUCED: 'Conflito -> reduziu',
    DISAGREE_REDUCED: 'Discordância -> reduziu',
    KEPT_LOCAL: 'Manteve local',
  }
  return map[code]
}

function getRuleById(id: string): MergeMatrixRule {
  return MERGE_DECISION_MATRIX.find((r) => r.id === id) || MERGE_DECISION_MATRIX[MERGE_DECISION_MATRIX.length - 1]
}

function normalizeMode(mode?: string | null): MergeMode {
  const m = String(mode || '').toLowerCase().trim()
  if (m === 'local_only' || m === 'somente_local' || m === 'local-only') return 'local_only'
  if (m === 'ai_comparative' || m === 'comparativo' || m === 'ia_comparativa' || m === 'comparative') return 'ai_comparative'
  return 'local_plus_ai'
}

function isGatewayResponseComplete(g: any): boolean {
  if (!g || typeof g !== 'object') return false
  const hasDirection = g.direction === 'CALL' || g.direction === 'PUT' || g.direction === 'WAIT'
  const hasConfidence = Number.isFinite(Number(g.confidence))
  const hasReasons = Array.isArray(g.reasons) && g.reasons.length > 0
  const hasSummary = typeof g.summary === 'string' && g.summary.trim().length > 0
  const hasConfluence = g.confluenceScore != null && Number.isFinite(Number(g.confluenceScore))
  const hasNext = g.nextCandle && typeof g.nextCandle === 'object'
  // completo o suficiente para merge confiável (não exige todos os campos opcionais)
  return hasDirection && hasConfidence && (hasReasons || hasSummary) && (hasConfluence || hasNext || Array.isArray(g.patterns))
}

function computeGatewayReliability(params: {
  gateway: GatewayResponse
  g: any
  local: AnalysisResult
}): { score: number; label: 'ALTA' | 'MEDIA' | 'BAIXA'; factors: string[]; partial: boolean } {
  const { gateway, g, local } = params
  const factors: string[] = []
  let score = 0.55

  const complete = isGatewayResponseComplete(g)
  if (complete) { score += 0.15; factors.push('Resposta completa/estruturada (+)') }
  else { score -= 0.2; factors.push('Resposta parcial/incompleta (-)') }

  const attempts = Array.isArray(gateway.attempts) ? gateway.attempts : []
  const fallbackUsed = attempts.some((a: any) => a && a.ok === false)
  if (!fallbackUsed && attempts.length > 0) { score += 0.08; factors.push('Sem fallback entre provedores (+)') }
  if (fallbackUsed) { score -= 0.05; factors.push('Fallback entre provedores usado (- leve)') }
  if (attempts.some((a: any) => a?.quotaOrTokenError)) { score -= 0.08; factors.push('Tentativas com quota/token (-)') }

  const latency = Number(gateway.latencyMs ?? (gateway as any)?.telemetry?.latencyMs ?? NaN)
  if (Number.isFinite(latency)) {
    if (latency <= 8000) { score += 0.05; factors.push(`Latência boa (${Math.round(latency)}ms) (+)`) }
    else if (latency >= 25000) { score -= 0.08; factors.push(`Latência alta (${Math.round(latency)}ms) (-)`) }
    else { factors.push(`Latência moderada (${Math.round(latency)}ms)`) }
  }

  const gConf = clamp(Number(g?.confidence || 0), 0, 100)
  const gConfluence = typeof g?.confluenceScore === 'number' ? clamp(Number(g.confluenceScore), 0, 100) : null
  if (gDirectionOf(g) !== 'WAIT' && gConf >= 75 && (gConfluence == null || gConfluence >= 60)) {
    score += 0.05
    factors.push('Sinal externo forte e coerente (+)')
  }
  if (gDirectionOf(g) !== 'WAIT' && gConf < 60) {
    score -= 0.1
    factors.push('Confiança externa baixa para direção (-)')
  }
  if (gDirectionOf(g) !== 'WAIT' && g?.shouldEnter === false) {
    score -= 0.08
    factors.push('Gateway sugeriu direção mas shouldEnter=false (-)')
  }

  // validação/sanitização do gateway
  const validation = (gateway as any).validation
  if (validation?.valid === false) { score -= 0.15; factors.push('Validação de schema falhou (-)') }
  if (Array.isArray(validation?.warnings) && validation.warnings.length > 0) {
    score -= Math.min(0.08, validation.warnings.length * 0.02)
    factors.push(`Warnings de validação (${validation.warnings.length}) (-)`)
  }
  if (validation?.downgradedToWait) { score -= 0.05; factors.push('Gateway foi rebaixado para WAIT internamente (-)') }

  // qualidade da imagem local influencia confiança do merge
  const imageQuality = Number(local.imageQuality ?? 0)
  if (imageQuality < 45) { score -= 0.1; factors.push(`Qualidade de imagem local baixa (${imageQuality}%) (-)`) }
  else if (imageQuality >= 75) { score += 0.03; factors.push(`Qualidade de imagem local boa (${imageQuality}%) (+)`) }

  // contradição interna simples na resposta externa
  const reasonsText = [...(Array.isArray(g?.reasons) ? g.reasons : []), ...(Array.isArray(g?.reasonsWait) ? g.reasonsWait : [])].join(' | ').toLowerCase()
  const internalContradiction = (gDirectionOf(g) === 'CALL' && /venda|put|baixa/.test(reasonsText) && /não|evit|aguard/.test(reasonsText) === false && /call|compra|alta/.test(reasonsText) === false)
    || (gDirectionOf(g) === 'PUT' && /compra|call|alta/.test(reasonsText) && /não|evit|aguard/.test(reasonsText) === false && /put|venda|baixa/.test(reasonsText) === false)
  if (internalContradiction) { score -= 0.12; factors.push('Possível contradição interna na resposta externa (-)') }

  score = clamp(score, 0.2, 0.98)
  const label = score >= 0.72 ? 'ALTA' : score >= 0.5 ? 'MEDIA' : 'BAIXA'
  return { score, label, factors, partial: !complete }
}

function gDirectionOf(g: any): Direction {
  return (g?.direction === 'CALL' || g?.direction === 'PUT' || g?.direction === 'WAIT') ? g.direction : 'WAIT'
}

function buildHardBlockAssessment(result: AnalysisResult): { hardBlocked: boolean; reasons: string[] } {
  const reasons: string[] = []
  const blockReasons = result.consensus.blockReasons || []
  const codes = mergeBlockCodes(result.consensus.blockCodes, classifyBlockReasons(blockReasons), result.consensus.audit?.blockCodes)

  const hardCodeSet = new Set<BlockCode>([
    'IMAGE_QUALITY_LOW',
    'NO_CANDLES',
    'EXTRACTION_FAILED',
    'INSUFFICIENT_DATA',
    'REGIME_CHOP',
    'REGIME_TRANSITION',
    'CONFLICT_STRUCTURAL',
    'DATA_INTEGRITY_CRITICAL',
    'RISK_NO_TRADE',
    'RISK_WAIT_CONFIRMATION',
    'TIMEOUT_STAGE',
    'PIPELINE_ERROR',
  ])

  for (const c of codes) {
    if (hardCodeSet.has(c)) reasons.push(`Código de bloqueio: ${c}`)
  }

  // 27.1: hard blocks = risco/dado/regime/confirmação soberana. "Baixa confiança/confluência" NÃO é hard block.
  const blockingPatterns = /dados insuficientes|amostra insuficiente|insuficientes? para (an|decis|operar|avalia)|poucos candles|sem candles|nenhum candle|qualidade .*muito baixa|imagem .*baixa|Especialistas essenciais|Regime|lateral|chop|Eficiência direcional|integridade|bloquead|NO_TRADE|WAIT_CONFIRMATION|AGUARDAR CONFIRMA|confirmação|crítica|timeout|extraç|conflito estrutural/i
  for (const r of blockReasons) {
    if (blockingPatterns.test(r)) reasons.push(r)
  }

  const recAction = result.consensus.diagnostics?.recommendedAction
  if (result.consensus.noTrade === true || recAction === 'NO_TRADE' || recAction === 'WAIT_CONFIRMATION') {
    reasons.push(`Diagnóstico/recomendação: ${recAction || 'NO_TRADE'}`)
  }

  const confirmationVerdict = String((result.specialists.find((s: any) => s.id === 'confirmation')?.meta as any)?.verdict ?? '').toUpperCase()
  if (confirmationVerdict === 'NO_TRADE' || confirmationVerdict === 'WAIT_CONFIRMATION') {
    reasons.push(`Veredito soberano de confirmação: ${confirmationVerdict}`)
  }

  const integrityAction = String((result.dataIntegrity as any)?.recommendedAction ?? '').toUpperCase()
  if (integrityAction === 'NO_TRADE') reasons.push('Integridade de dados recomendou NO_TRADE')

  // dedupe
  const uniq = Array.from(new Set(reasons.filter(Boolean)))
  return { hardBlocked: uniq.length > 0, reasons: uniq }
}

function isLowConfidenceWaitOnly(result: AnalysisResult, hardBlocked: boolean): boolean {
  if (result.consensus.direction !== 'WAIT') return false
  if (hardBlocked) return false
  // Heurística: WAIT por baixa confiança/baixa confluência/sem gatilho, mas sem hard block.
  const reasons = (result.consensus.blockReasons || []).join(' | ').toLowerCase()
  const lowConfidenceLike = /confian|conflu|qualidade do setup|gatilho|sem trigger|aguardar confirma|indefinido|fraco/.test(reasons)
  const hasNoCriticalCodes = !mergeBlockCodes(result.consensus.blockCodes, classifyBlockReasons(result.consensus.blockReasons)).some((c) =>
    ['IMAGE_QUALITY_LOW', 'NO_CANDLES', 'EXTRACTION_FAILED', 'INSUFFICIENT_DATA', 'REGIME_CHOP', 'REGIME_TRANSITION', 'CONFLICT_STRUCTURAL', 'DATA_INTEGRITY_CRITICAL', 'RISK_NO_TRADE', 'RISK_WAIT_CONFIRMATION', 'TIMEOUT_STAGE', 'PIPELINE_ERROR'].includes(c)
  )
  // Se não há motivos explícitos mas direção ficou WAIT, só permite promoção se qualidade local mínima existir.
  const hasSomeLocalBase = (result.consensus.totalEvaluated || 0) >= 3
  return (lowConfidenceLike || reasons.length === 0) && hasNoCriticalCodes && hasSomeLocalBase
}

function makeAudit(params: Partial<MergeAudit> & Pick<MergeAudit, 'mode' | 'decision' | 'ruleId' | 'reason' | 'localDirection' | 'gatewayDirection' | 'finalDirection'>): MergeAudit {
  const rule = getRuleById(params.ruleId)
  return {
    mode: params.mode,
    decision: params.decision,
    decisionLabel: decisionLabel(params.decision),
    ruleId: params.ruleId,
    matrixRule: rule.when,
    reason: params.reason,
    promoted: params.promoted ?? params.decision === 'PROMOTED',
    blocked: params.blocked ?? (params.decision === 'BLOCKED_BY_GATEWAY' || params.decision === 'CONFLICT_WAIT' || params.decision === 'PROMOTION_BLOCKED'),
    conflicted: params.conflicted ?? (params.decision === 'CONFLICT_WAIT' || params.decision === 'CONFLICT_REDUCED'),
    keptLocal: params.keptLocal ?? (params.decision === 'KEPT_LOCAL' || params.decision === 'GATEWAY_UNAVAILABLE' || params.decision === 'PROMOTION_BLOCKED' || params.decision === 'LOCAL_ONLY'),
    localDirection: params.localDirection,
    gatewayDirection: params.gatewayDirection,
    finalDirection: params.finalDirection,
    gatewayReliability: params.gatewayReliability ?? 0,
    gatewayReliabilityLabel: params.gatewayReliabilityLabel ?? 'BAIXA',
    gatewayReliabilityFactors: params.gatewayReliabilityFactors ?? [],
    partialResponse: params.partialResponse ?? false,
    sameSignalConfidenceGap: params.sameSignalConfidenceGap ?? null,
    scoreDelta: params.scoreDelta ?? 0,
    hardBlocksDetected: params.hardBlocksDetected ?? [],
    waitPromotionAllowed: params.waitPromotionAllowed ?? false,
    timestamp: params.timestamp ?? new Date().toISOString(),
  }
}

function applyAuditToResult(result: AnalysisResult, audit: MergeAudit) {
  // 27.5: registrar decisão no consenso/auditoria/snapshot-friendly meta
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
    timestamp: audit.timestamp,
  }
  // Também espelha no audit geral (se existir)
  const anyConsensus: any = result.consensus as any
  anyConsensus.audit = anyConsensus.audit || {}
  anyConsensus.audit.merge = result.consensus.mergeAudit
}

export function mergeEngineWithExternal(local: AnalysisResult, gateway: GatewayResponse, options: MergeGatewayOptions = {}): { result: AnalysisResult; meta: MergeGatewayMeta } {
  const mode = normalizeMode(options.mode)
  const next = cloneResult(local)
  next.stages = withGatewayStage(next.stages)
  next.consensus.blockReasons = Array.isArray(next.consensus.blockReasons) ? [...next.consensus.blockReasons] : []
  next.consensus.reasons = Array.isArray(next.consensus.reasons) ? [...next.consensus.reasons] : []
  next.consensus.conflicts = Array.isArray(next.consensus.conflicts) ? [...next.consensus.conflicts] : []

  const localDir = next.consensus.direction
  const localQuality = next.consensus.setupQuality
  const hardBlock = buildHardBlockAssessment(next)
  const waitPromotionAllowed = isLowConfidenceWaitOnly(next, hardBlock.hardBlocked)

  const meta: MergeGatewayMeta = {
    applied: false,
    promoted: false,
    conflicted: false,
    finalDirection: localDir,
    blockCodes: [],
    note: '',
    decision: undefined,
    mode,
  }

  // 27.6: modo somente local
  if (mode === 'local_only') {
    const audit = makeAudit({
      mode,
      decision: 'LOCAL_ONLY',
      ruleId: 'M01',
      reason: 'Modo somente local ativo: gateway ignorado para decisão.',
      localDirection: localDir,
      gatewayDirection: null,
      finalDirection: localDir,
      hardBlocksDetected: hardBlock.reasons,
      waitPromotionAllowed,
      keptLocal: true,
    })
    pushUnique(next.consensus.reasons, `Merge (somente local): gateway não utilizado na decisão.`)
    next.stages = next.stages.map((s) => s.id === 'gateway' ? { ...s, status: 'skipped', detail: 'Modo somente local (gateway não aplicado).' } : s)
    applyAuditToResult(next, audit)
    ensureConsensusCodes(next)
    syncCanonicalScores(next)
    meta.note = audit.reason
    meta.decision = audit.decision
    meta.audit = audit
    meta.blockCodes = next.consensus.blockCodes || []
    meta.finalDirection = next.consensus.direction
    return { result: next, meta }
  }

  // Gateway indisponível
  if (!gateway.ok || !gateway.result) {
    const gErrType = String((gateway as any).errorType || '').trim()
    const errLabel = gErrType === 'AUTH' ? 'não autorizado (token/origem)'
      : gErrType === 'RATE_LIMIT' ? 'rate limit/custo/fila'
      : gErrType === 'TIMEOUT' ? 'timeout'
      : gErrType === 'OFFLINE' ? 'offline/sem conexão'
      : gErrType === 'INVALID_RESPONSE' || gErrType === 'SCHEMA_INVALID' ? 'resposta inválida'
      : 'indisponível/falhou'
    next.stages = next.stages.map((s) => s.id === 'gateway' ? { ...s, status: 'error', detail: gateway.error || `Gateway ${errLabel} (fallback local).` } : s)
    pushUnique(next.consensus.reasons, `IA externa (gateway): ${errLabel}. ${gateway.error || 'Sem resposta.'} Usando apenas motor local.`)
    next.summary += ` | IA externa: fallback local (${errLabel}).`
    next.specialists.push({
      id: 'externalAi',
      name: 'IA Externa (Gateway)',
      role: 'Consulta a IAs externas (Claude/GPT/Gemini/OpenRouter) com fallback automático por token/quota',
      status: 'unavailable',
      direction: 'WAIT',
      technicalConfidence: 0,
      dataQuality: 0,
      evidences: (gateway.attempts || []).map((a: any) => ({
        label: a.name || a.provider,
        value: a.ok ? 'OK' : `Falha (${a.status || 'erro'})${a.quotaOrTokenError ? ' [quota/token]' : ''}`,
        detail: a.error,
      })),
      missing: [gateway.error || 'Gateway não configurado/disponível.'],
      justification: 'Gateway de IA não respondeu. O resultado mostrado usa apenas o motor local.',
      meta: {
        gateway: {
          ...(gateway as any),
          requestId: (gateway as any).requestId ?? null,
          errorType: (gateway as any).errorType ?? null,
          telemetry: (gateway as any).telemetry ?? null,
          validation: (gateway as any).validation ?? null,
          queueWaitMs: (gateway as any).queueWaitMs ?? null,
          fallbackUsed: Array.isArray((gateway as any).attempts) ? (gateway as any).attempts.some((a: any) => a && a.ok === false) : true,
        },
      },
    } as SpecialistResult)

    ensureConsensusCodes(next)
    pushUnique(next.consensus.blockCodes as BlockCode[], 'GATEWAY_UNAVAILABLE')
    syncCanonicalScores(next)

    const audit = makeAudit({
      mode,
      decision: 'GATEWAY_UNAVAILABLE',
      ruleId: 'M02',
      reason: `Gateway indisponível (${errLabel}); resultado local mantido.`,
      localDirection: localDir,
      gatewayDirection: null,
      finalDirection: next.consensus.direction,
      hardBlocksDetected: hardBlock.reasons,
      waitPromotionAllowed,
      keptLocal: true,
    })
    applyAuditToResult(next, audit)

    meta.note = audit.reason
    meta.decision = audit.decision
    meta.audit = audit
    meta.blockCodes = next.consensus.blockCodes || []
    meta.finalDirection = next.consensus.direction
    return { result: next, meta }
  }

  const g = gateway.result as any
  const gDirection = gDirectionOf(g)
  const gConf = clamp(Number(g?.confidence || 0), 0, 100)
  const gConfluence = typeof g?.confluenceScore === 'number' ? clamp(Number(g.confluenceScore), 0, 100) : null
  const providerLabel = `${gateway.providerName || gateway.provider || g?.providerName || 'Gateway'}${gateway.model || g?.model ? ` (${gateway.model || g?.model})` : ''}`
  const reliability = computeGatewayReliability({ gateway, g, local: next })

  const gatewayEvidences: any[] = [
    { label: 'Provedor', value: providerLabel },
    { label: 'Direção IA externa', value: gDirection },
    { label: 'Confiança reportada (IA externa)', value: `${gConf}% (autoavaliação do provedor, não calibrada)` },
    { label: 'Confluência IA externa', value: gConfluence != null ? `${gConfluence}%` : 'N/D' },
    { label: 'Expiração IA externa', value: g.expirationSeconds ? `${g.expirationSeconds}s` : (g.expirationMinutes ? `${g.expirationMinutes} min` : 'N/D') },
    { label: 'Confiabilidade do merge (27.3)', value: `${Math.round(reliability.score * 100)}% (${reliability.label})` },
    ...(g.marketCondition ? [{ label: 'Condição de mercado', value: String(g.marketCondition) }] : []),
    ...(g.trend ? [{ label: 'Tendência (IA)', value: String(g.trend) }] : []),
    ...(g.support ? [{ label: 'Suporte (IA)', value: String(g.support) }] : []),
    ...(g.resistance ? [{ label: 'Resistência (IA)', value: String(g.resistance) }] : []),
    ...(g.entryTiming ? [{ label: 'Timing de entrada (IA)', value: String(g.entryTiming) }] : []),
    ...(g.nextCandle ? [{ label: 'Próximo candle (IA)', value: `${g.nextCandle.direction} (${g.nextCandle.confidence}%)${g.nextCandle.color ? ` • ${g.nextCandle.color}` : ''}` }] : []),
    ...(g.nextCandle?.reason ? [{ label: 'Motivo próximo candle (IA)', value: String(g.nextCandle.reason).slice(0, 180) }] : []),
    ...(g.invalidation ? [{ label: 'Invalidação (IA)', value: String(g.invalidation).slice(0, 180) }] : []),
    ...(g.summary ? [{ label: 'Resumo IA externa', value: String(g.summary).slice(0, 220) }] : []),
  ]
  if (g.indicators && typeof g.indicators === 'object') {
    for (const [k, v] of Object.entries(g.indicators).slice(0, 8)) {
      if (v == null || String(v).trim() === '') continue
      gatewayEvidences.push({ label: `Indicador IA: ${k}`, value: String(v).slice(0, 160) })
    }
  }
  if (Array.isArray(g.patterns) && g.patterns.length) {
    gatewayEvidences.push({ label: 'Padrões (IA)', value: g.patterns.slice(0, 6).join(', ') })
  }

  // 27.6: modo comparativo => não altera decisão
  if (mode === 'ai_comparative') {
    const compareNote = `Modo comparativo (A/B): gateway ${gDirection} ${gConf}% (${providerLabel}) registrado sem alterar decisão local (${localDir}).`
    pushUnique(next.consensus.reasons, compareNote)
    next.consensus.aiSummary = `${next.consensus.aiSummary} | Comparativo IA: ${gDirection} ${gConf}% (${providerLabel})`
    next.summary = `${next.summary} | IA comparativa: ${gDirection} ${gConf}% (${providerLabel}) (sem efeito).`
    next.stages = next.stages.map((s) => s.id === 'gateway' ? { ...s, status: 'done', detail: `${gDirection} ${gConf}% • ${providerLabel} (comparativo)` } : s)
    next.stages = next.stages.map((s) => s.id === 'done' ? { ...s, status: 'done', detail: `${next.consensus.direction} • comparativo` } : s)

    next.specialists.push({
      id: 'externalAi',
      name: `IA Externa (${gateway.providerName || gateway.provider || 'Gateway'})`,
      role: 'Análise externa multimodal (comparativa, sem efeito no consenso)',
      status: 'ok',
      direction: gDirection,
      technicalConfidence: gConf,
      dataQuality: reliability.partial ? 55 : 100,
      evidences: [...gatewayEvidences, { label: 'Modo de merge', value: 'comparativo (sem efeito na decisão)' }],
      missing: [],
      justification: (g.reasons && g.reasons.length ? g.reasons.join(' | ') : (g.summary || 'Sem justificativa textual.')).slice(0, 1600),
      meta: {
        gateway: { ...(gateway as any), requestId: (gateway as any).requestId ?? null, gatewayVersion: (gateway as any).gatewayVersion ?? null },
        result: g,
        attempts: gateway.attempts || [],
        mergeMode: mode,
        mergeReliability: reliability,
        comparativeOnly: true,
      },
    } as SpecialistResult)

    const audit = makeAudit({
      mode,
      decision: 'COMPARATIVE_ONLY',
      ruleId: 'M03',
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
      keptLocal: true,
    })
    applyAuditToResult(next, audit)
    ensureConsensusCodes(next)
    syncCanonicalScores(next)
    meta.applied = false
    meta.note = compareNote
    meta.decision = audit.decision
    meta.audit = audit
    meta.finalDirection = localDir
    meta.blockCodes = next.consensus.blockCodes || []
    return { result: next, meta }
  }

  // Registrar especialista externo (modo híbrido)
  next.specialists.push({
    id: 'externalAi',
    name: `IA Externa (${gateway.providerName || gateway.provider || 'Gateway'})`,
    role: 'Análise externa multimodal (Claude/GPT/Gemini etc.) com fallback automático e saída estruturada',
    status: 'ok',
    direction: gDirection,
    technicalConfidence: gConf,
    dataQuality: reliability.partial ? 55 : 100,
    evidences: gatewayEvidences,
    missing: [],
    justification: (g.reasons && g.reasons.length ? g.reasons.join(' | ') : (g.summary || 'Sem justificativa textual.')).slice(0, 1600),
    meta: {
      gateway: {
        provider: gateway.provider,
        providerName: gateway.providerName,
        model: gateway.model,
        gatewayVersion: (gateway as any).gatewayVersion ?? null,
        latencyMs: gateway.latencyMs,
        requestId: (gateway as any).requestId ?? null,
        queueWaitMs: (gateway as any).queueWaitMs ?? null,
        schemaVersion: (gateway as any).schemaVersion ?? null,
        fallback: (gateway as any).fallback ?? null,
        fallbackUsed: Array.isArray(gateway.attempts) ? gateway.attempts.some((a: any) => a && a.ok === false) : false,
        validation: (gateway as any).validation ?? null,
        telemetry: (gateway as any).telemetry ?? null,
        attempts: gateway.attempts || [],
      },
      result: g,
      attempts: gateway.attempts || [],
      mergeMode: mode,
      mergeReliability: reliability,
    },
  } as SpecialistResult)

  let finalDir: Direction = localDir
  let decision: MergeDecisionCode = 'KEPT_LOCAL'
  let ruleId = 'M10'
  let combinedNote = ''
  let scoreDelta = 0

  const gStrong = gConf >= 75 && (gConfluence == null || gConfluence >= 60)
  const gModerate = gConf >= 60
  const localStrong = localQuality >= 65
  const hasShouldEnter = g?.shouldEnter !== false
  const reliabilityFactor = reliability.score

  // 27.2/27.1 matriz de decisão
  if (localDir === 'WAIT' && (gDirection === 'CALL' || gDirection === 'PUT')) {
    // REGRA FUNDAMENTAL (prompt): nenhum módulo individual ou IA externa pode transformar
    // sozinho uma situação de WAIT em CALL ou PUT. A IA pode apenas registrar contexto.
    decision = 'PROMOTION_BLOCKED'
    const reason = hardBlock.hardBlocked
      ? `bloqueio soberano/local: ${hardBlock.reasons.slice(0, 3).join(' | ')}`
      : 'motor local em WAIT por segurança/confluência insuficiente (IA não pode promover WAIT sozinha)'
    const reliabilityNote = reliability.partial ? ' resposta parcial' : ` confiabilidade ${Math.round(reliabilityFactor * 100)}%`
    // M04 quando hard block; M05/M06 quando sem hard block (mantidos para auditoria), mas ambos BLOQUEIAM promoção.
    ruleId = hardBlock.hardBlocked ? 'M04' : (!gStrong || !hasShouldEnter || reliabilityFactor < 0.62 || reliability.partial ? 'M06' : 'M05')
    combinedNote = `IA externa (${providerLabel}) sugeriu ${gDirection} (${gConf}%,${reliabilityNote}), mas NÃO promoveu: ${reason}. Regra: WAIT local só muda com confirmação do motor local.`
    pushUnique(next.consensus.reasons, combinedNote)
    pushUnique(next.consensus.reasons, `Sugestão externa registrada apenas como contexto (não executável): ${gDirection} ${gConf}%.`)
    if (hardBlock.reasons.some((r) => /NO_TRADE|RISK_NO_TRADE/i.test(r))) pushUnique(next.consensus.blockCodes as BlockCode[], 'RISK_NO_TRADE')
    if (hardBlock.reasons.some((r) => /WAIT_CONFIRMATION|RISK_WAIT_CONFIRMATION/i.test(r))) pushUnique(next.consensus.blockCodes as BlockCode[], 'RISK_WAIT_CONFIRMATION')
    // Sem alteração de direção/score para cima. Mantém WAIT.
  } else if ((localDir === 'CALL' || localDir === 'PUT') && gDirection === localDir) {
    // 27.4: mesmo sinal, mas confiança muito diferente => reduz score
    decision = 'CONFIRMED'
    ruleId = 'M07'
    const gap = Math.abs(gConf - localQuality)
    const sameSignalConfidenceGap = gap
    let boost = gStrong ? 10 : gModerate ? 6 : 3
    // ponderação por confiabilidade (27.3)
    boost = Math.round(boost * clamp(reliabilityFactor, 0.35, 1))
    // penaliza resposta parcial
    if (reliability.partial) boost = Math.max(1, Math.round(boost * 0.6))

    if (gap >= 35) {
      // 27.4: mesma direção mas confiança muito diferente => reduzir score
      const penalty = Math.round(6 + (gap - 35) * 0.15)
      scoreDelta = -penalty
      next.consensus.setupQuality = Math.max(0, Math.round(next.consensus.setupQuality - penalty))
      next.confidence = next.consensus.setupQuality
      combinedNote = `IA externa (${providerLabel}) confirmou direção ${gDirection}, mas gap de confiança alto (local ${localQuality}% x IA ${gConf}%). Score reduzido por cautela.`
      pushUnique(next.consensus.reasons, combinedNote)
      meta.conflicted = false
      // mantém decisão CONFIRMED? é confirmação de direção, mas com redução; registramos como DISAGREE_REDUCED para auditoria mais precisa
      decision = 'DISAGREE_REDUCED'
      ruleId = 'M07'
      meta.applied = true
      // segue para finalizar com audit
      // armazenar gap no audit abaixo via variável
      ;(meta as any)._gap = sameSignalConfidenceGap
    } else {
      // Boost por confirmação externa: limitado e NUNCA pode ultrapassar caps de ambiguidade do motor local.
      const caps = (next.consensus.audit?.capsApplied || []).map((c: any) => Number(c?.maxScore)).filter((n: number) => Number.isFinite(n))
      const capMax = caps.length > 0 ? Math.min(...caps) : (next.consensus.blocked ? 55 : 88)
      scoreDelta = boost
      next.consensus.setupQuality = Math.min(capMax, Math.round(next.consensus.setupQuality + boost))
      next.confidence = next.consensus.setupQuality
      combinedNote = `IA externa (${providerLabel}) confirmou ${gDirection} (confiança ${gConf}%${gConfluence != null ? `, confluência ${gConfluence}%` : ''}, peso ${Math.round(reliabilityFactor * 100)}%).`
      if (gap >= 20) {
        combinedNote += ` Gap de confiança moderado (${gap} pts): boost limitado.`
      }
      pushUnique(next.consensus.reasons, combinedNote)
      ;(meta as any)._gap = sameSignalConfidenceGap
    }
  } else if ((localDir === 'CALL' || localDir === 'PUT') && gDirection === 'WAIT') {
    decision = 'BLOCKED_BY_GATEWAY'
    ruleId = 'M08'
    const penaltyBase = gConf >= 70 ? 10 : gConf >= 55 ? 6 : 3
    const penalty = Math.round(penaltyBase * clamp(reliabilityFactor, 0.35, 1))
    scoreDelta = -penalty
    next.consensus.setupQuality = Math.max(0, Math.round(next.consensus.setupQuality - penalty))
    next.confidence = next.consensus.setupQuality
    combinedNote = `IA externa (${providerLabel}) recomendou WAIT (${gConf}%). Exposição reduzida (não cria sinal, apenas bloqueia/reduz).`
    pushUnique(next.consensus.reasons, combinedNote)
    // Se gateway forte e local fraco, pode forçar WAIT
    if (gConf >= 70 && localQuality < 70) {
      finalDir = 'WAIT'
      next.consensus.blocked = true
      next.consensus.signal = 'HOLD'
      pushUnique(next.consensus.blockReasons, 'Gateway confiável recomendou WAIT; sinal local rebaixado para WAIT por segurança.')
      pushUnique(next.consensus.blockCodes as BlockCode[], 'GATEWAY_CONFLICT')
      combinedNote += ' Sinal local rebaixado para WAIT.'
    } else if (next.consensus.setupQuality < 55) {
      finalDir = 'WAIT'
      next.consensus.blocked = true
      next.consensus.signal = 'HOLD'
      pushUnique(next.consensus.blockReasons, 'Qualidade caiu abaixo do mínimo seguro após recomendação WAIT da IA externa.')
      combinedNote += ' Qualidade abaixo do mínimo: WAIT.'
    }
  } else if ((localDir === 'CALL' || localDir === 'PUT') && (gDirection === 'CALL' || gDirection === 'PUT') && gDirection !== localDir) {
    // 27.4: sinal oposto => WAIT
    decision = 'CONFLICT_WAIT'
    ruleId = 'M09'
    meta.conflicted = true
    const gap = Math.abs(gConf - localQuality)
    combinedNote = `Conflito: motor local ${localDir} (${localQuality}%) x IA externa ${gDirection} (${providerLabel}, ${gConf}%).`
    pushUnique(next.consensus.conflicts, combinedNote)
    finalDir = 'WAIT'
    next.consensus.blocked = true
    next.consensus.signal = 'HOLD'
    pushUnique(next.consensus.blockCodes as BlockCode[], 'GATEWAY_CONFLICT')

    if (gStrong && !localStrong) {
      scoreDelta = -(Math.round(Math.max(8, (localQuality - Math.min(localQuality, gConf)) * 0 + 10) * clamp(reliabilityFactor, 0.4, 1)))
      next.consensus.setupQuality = Math.max(0, Math.round(Math.min(localQuality, gConf) - 10))
      pushUnique(next.consensus.blockReasons, 'Conflito forte entre motor local e IA externa; resultado ajustado para WAIT por segurança.')
    } else if (gStrong && localStrong) {
      const penalty = Math.round(18 * clamp(reliabilityFactor, 0.45, 1))
      scoreDelta = -penalty
      next.consensus.setupQuality = Math.max(0, Math.round(next.consensus.setupQuality - penalty))
      pushUnique(next.consensus.blockReasons, 'Conflito forte entre dois sinais de alta confiança; melhor aguardar.')
    } else {
      const penalty = Math.round(10 * clamp(reliabilityFactor, 0.35, 1))
      scoreDelta = -penalty
      next.consensus.setupQuality = Math.max(0, Math.round(next.consensus.setupQuality - penalty))
      pushUnique(next.consensus.blockReasons, 'Conflito entre motor local e IA externa; resultado ajustado para WAIT por segurança.')
      pushUnique(next.consensus.reasons, 'Conflito moderado com IA externa: reduzir risco e aguardar confirmação extra.')
    }
    ;(meta as any)._gap = gap
  } else {
    // Ambos WAIT ou combinação neutra
    decision = 'KEPT_LOCAL'
    ruleId = 'M10'
    combinedNote = `IA externa (${providerLabel}) retornou ${gDirection} (confiança ${gConf}%${gConfluence != null ? `, confluência ${gConfluence}%` : ''}); decisão local mantida.`
    if (localDir !== 'WAIT' && gDirection === 'WAIT' && gConf >= 60) {
      decision = 'BLOCKED_BY_GATEWAY'
      ruleId = 'M08'
      const penalty = Math.round(6 * clamp(reliabilityFactor, 0.35, 1))
      scoreDelta = -penalty
      next.consensus.setupQuality = Math.max(0, Math.round(next.consensus.setupQuality - penalty))
      next.confidence = next.consensus.setupQuality
      pushUnique(next.consensus.reasons, 'IA externa recomendou WAIT; reduzir exposição.')
    }
  }

  // Aplicar direção final
  if (finalDir !== next.consensus.direction) {
    setFinalDirection(next, finalDir)
  }

  // Expiração / suporte-resistência (contexto auxiliar, não cria sinal)
  if (g.expirationSeconds && !next.consensus.expirationSeconds) {
    next.consensus.expirationSeconds = g.expirationSeconds
    if (!next.consensus.expirationMinutes) next.consensus.expirationMinutes = Math.round(g.expirationSeconds / 60)
  }
  if (g.expirationMinutes && !next.consensus.expirationMinutes) {
    next.consensus.expirationMinutes = g.expirationMinutes
    next.consensus.expirationSuggestion = `${g.expirationMinutes} minuto(s) (sugerido pela IA externa)`
    next.duration = `${g.expirationMinutes} min`
  }
  if (g.support && (!next.support || next.support === 'N/D (escala visual)')) next.support = String(g.support)
  if (g.resistance && (!next.resistance || next.resistance === 'N/D (escala visual)')) next.resistance = String(g.resistance)
  if (g.marketCondition) pushUnique(next.consensus.reasons, `Contexto IA externa: ${g.marketCondition}${g.trend ? ` / tendência ${g.trend}` : ''}.`)
  if (g.invalidation) pushUnique(next.consensus.reasons, `Invalidação (IA externa): ${String(g.invalidation).slice(0, 220)}`)
  if (Array.isArray(g.patterns) && g.patterns.length) pushUnique(next.consensus.reasons, `Padrões IA externa: ${g.patterns.slice(0, 5).join(', ')}.`)

  pushUnique(next.consensus.reasons, combinedNote)
  if (g.reasons?.length) {
    pushUnique(next.consensus.reasons, `Razões IA externa: ${g.reasons.slice(0, 4).join(' | ')}`)
  }

  // Próximo candle (mantém cautela: não promove direção principal sozinho)
  if (g.nextCandle && next.nextCandleProjection) {
    const gnc = g.nextCandle
    const localNc = next.nextCandleProjection
    const localNcDir = localNc.direction
    pushUnique(next.consensus.reasons, `Próximo candle (IA externa ${providerLabel}): ${gnc.direction} ${gnc.confidence}%${gnc.reason ? ` — ${String(gnc.reason).slice(0, 160)}` : ''}`)
    if (gnc.direction === localNcDir && gnc.direction !== 'WAIT') {
      const bumpBase = gnc.confidence >= 70 ? 5 : gnc.confidence >= 55 ? 3 : 1
      const bump = Math.max(1, Math.round(bumpBase * clamp(reliabilityFactor, 0.4, 1)))
      localNc.confidence = Math.min(99, localNc.confidence + bump)
      localNc.reasoning.unshift(`IA externa (${providerLabel}) confirmou projeção do próximo candle: ${gnc.direction} (${gnc.confidence}%).`)
      next.consensus.nextCandleDirection = localNc.direction
      next.consensus.nextCandleConfidence = localNc.confidence
      const caps = (next.consensus.audit?.capsApplied || []).map((c: any) => Number(c?.maxScore)).filter((n: number) => Number.isFinite(n))
      const capMax = caps.length > 0 ? Math.min(...caps) : (next.consensus.blocked ? 55 : 88)
      next.consensus.setupQuality = Math.min(capMax, next.consensus.setupQuality + (gnc.confidence >= 75 ? 1 : 0))
      next.confidence = next.consensus.setupQuality
    } else if ((gnc.direction === 'CALL' || gnc.direction === 'PUT') && (localNcDir === 'CALL' || localNcDir === 'PUT') && gnc.direction !== localNcDir) {
      const penalty = Math.round(8 * clamp(reliabilityFactor, 0.35, 1))
      localNc.confidence = Math.max(0, localNc.confidence - penalty)
      localNc.reasoning.unshift(`Conflito na projeção do próximo candle: local ${localNcDir} x IA externa ${gnc.direction} (${gnc.confidence}%).`)
      pushUnique(next.consensus.conflicts, `Próximo candle em conflito: local ${localNcDir} x externa ${gnc.direction} (${gnc.confidence}%).`)
      next.consensus.nextCandleConfidence = localNc.confidence
      // conflito de próximo candle não cria sinal, só reduz
      next.consensus.setupQuality = Math.max(0, next.consensus.setupQuality - Math.round(3 * clamp(reliabilityFactor, 0.35, 1)))
      next.confidence = next.consensus.setupQuality
    } else if (gnc.direction !== 'WAIT' && localNcDir === 'WAIT' && gnc.confidence >= 70 && reliabilityFactor >= 0.65) {
      localNc.reasoning.unshift(`IA externa sugeriu próximo candle ${gnc.direction} (${gnc.confidence}%) enquanto projeção local estava neutra (sem promoção de direção principal).`)
    }
  }

  next.consensus.aiSummary = `${next.consensus.aiSummary} | Externa: ${gDirection} ${gConf}% (${providerLabel})${g.nextCandle ? ` | Próx: ${g.nextCandle.direction} ${g.nextCandle.confidence}%` : ''}`
  next.summary = `${next.summary} | IA externa: ${gDirection} ${gConf}% (${providerLabel})${g.nextCandle ? ` | Próx candle IA: ${g.nextCandle.direction} ${g.nextCandle.confidence}%` : ''}.`
  next.recommendation = `${next.recommendation} Confirmação externa: ${gDirection} ${gConf}% via ${providerLabel}.${g.nextCandle ? ` Próximo candle (externo): ${g.nextCandle.direction} ${g.nextCandle.confidence}%.` : ''}`
  next.stages = next.stages.map((s) => s.id === 'gateway' ? { ...s, status: 'done', detail: `${gDirection} ${gConf}% • ${providerLabel} (${decisionLabel(decision)})` } : s)

  if (next.consensus.direction === 'WAIT') {
    next.consensus.entryTimeExact = null
    next.consensus.entryTimeBasis = null
  } else {
    next.consensus.entryTimeExact = null
    next.consensus.entryTimeBasis = next.consensus.entryTimeBasis || 'Sem horário exato: aguardar fechamento do candle atual e confirmar gatilho (sem sincronização com a corretora).'
    if (!next.consensus.entryWindow) {
      next.consensus.entryWindow = 'Aguardar fechamento do candle atual e confirmar gatilho no próximo candle fechado.'
    }
  }

  ensureConsensusCodes(next)
  syncCanonicalScores(next)
  next.stages = next.stages.map((s) => s.id === 'done' ? { ...s, status: 'done', detail: `${next.consensus.direction} • Local + IA externa` } : s)

  const audit = makeAudit({
    mode,
    decision,
    ruleId,
    reason: combinedNote || 'Merge concluído.',
    localDirection: localDir,
    gatewayDirection: gDirection,
    finalDirection: next.consensus.direction,
    gatewayReliability: reliability.score,
    gatewayReliabilityLabel: reliability.label,
    gatewayReliabilityFactors: reliability.factors,
    partialResponse: reliability.partial,
    sameSignalConfidenceGap: (meta as any)._gap ?? Math.abs(gConf - localQuality),
    scoreDelta,
    hardBlocksDetected: hardBlock.reasons,
    waitPromotionAllowed,
    promoted: false, // Regra fundamental: IA nunca promove WAIT -> CALL/PUT sozinha
    blocked: decision === 'BLOCKED_BY_GATEWAY' || decision === 'CONFLICT_WAIT' || decision === 'PROMOTION_BLOCKED',
    conflicted: meta.conflicted || decision === 'CONFLICT_WAIT',
    keptLocal: decision === 'KEPT_LOCAL' || decision === 'PROMOTION_BLOCKED',
  })
  applyAuditToResult(next, audit)

  meta.applied = true
  meta.note = combinedNote
  meta.decision = decision
  meta.mode = mode
  meta.audit = audit
  meta.finalDirection = next.consensus.direction
  meta.blockCodes = next.consensus.blockCodes || []
  return { result: next, meta }
}
