export interface GatewayNextCandle {
  direction: 'CALL' | 'PUT' | 'WAIT'
  confidence: number
  color?: string | null
  reason?: string | null
}

export interface GatewayAnalysisResult {
  schemaVersion?: string
  direction: 'CALL' | 'PUT' | 'WAIT'
  confidence: number
  confluenceScore?: number | null
  shouldEnter?: boolean
  noTrade?: boolean
  entryTiming?: string | null
  expirationSeconds?: number | null
  expirationMinutes: number | null
  risk?: string
  marketCondition?: string | null
  trend?: string | null
  reasons: string[]
  reasonsUp?: string[]
  reasonsDown?: string[]
  reasonsWait?: string[]
  patterns?: string[]
  support?: string | null
  resistance?: string | null
  invalidation?: string | null
  indicators?: Record<string, unknown> | null
  indicatorsUsed?: string[]
  indicatorsNotVisible?: string[]
  nextCandle?: GatewayNextCandle | null
  summary?: string
  provider?: string
  providerName?: string
  model?: string
  raw?: unknown
}

export interface GatewayAttempt {
  provider?: string
  name?: string
  model?: string
  type?: string
  vision?: boolean
  ok?: boolean
  status?: number
  error?: string
  quotaOrTokenError?: boolean
  transient?: boolean
  retryable?: boolean
  attempt?: number
  retries?: number
  latencyMs?: number
  startedAt?: string
}

export interface GatewayTelemetry {
  requestId?: string | null
  route?: string
  latencyMs?: number
  queueWaitMs?: number | null
  provider?: string | null
  providerName?: string | null
  model?: string | null
  fallbackUsed?: boolean
  attempts?: number
  inputBytes?: number
  estimatedTokens?: number | null
}

export interface GatewayResponse {
  ok: boolean
  provider?: string
  providerName?: string
  model?: string
  result?: GatewayAnalysisResult
  attempts?: GatewayAttempt[]
  error?: string
  errorCode?: string
  errorType?: GatewayErrorType
  latencyMs?: number
  queueWaitMs?: number | null
  requestId?: string | null
  schemaVersion?: string
  gatewayVersion?: string | null
  service?: string | null
  fallback?: string | null
  validation?: {
    schemaVersion?: string
    valid?: boolean
    errors?: string[]
    warnings?: string[]
    downgradedToWait?: boolean
  } | null
  telemetry?: GatewayTelemetry | null
  usage?: Record<string, unknown> | null
  estimatedTokens?: number | null
  mock?: boolean
}

export type GatewayErrorType =
  | 'OFFLINE'
  | 'TIMEOUT'
  | 'AUTH'
  | 'RATE_LIMIT'
  | 'PROVIDER_UNAVAILABLE'
  | 'INVALID_RESPONSE'
  | 'SCHEMA_INVALID'
  | 'HTTP_ERROR'
  | 'UNKNOWN'

export interface GatewayProviderStatus {
  id: string
  name: string
  model: string
  priority: number
  type: string
  configured: boolean
  vision?: boolean
  state?: Record<string, unknown>
}

export interface GatewayHealth {
  ok?: boolean
  service?: string
  version?: string
  time?: string
  uptimeSec?: number
  providersConfigured?: number
  visionProvidersConfigured?: number
  hasUsableProvider?: boolean
  hasUsableVisionProvider?: boolean
  status?: string
  queue?: { active?: number; queued?: number; maxConcurrent?: number; maxQueue?: number }
  auth?: { required?: boolean; tokenConfigured?: boolean }
  [k: string]: unknown
}

export interface GatewayStatusResult {
  ok: boolean
  health?: GatewayHealth | null
  deep?: GatewayHealth | null
  providers?: GatewayProviderStatus[]
  error?: string
  errorType?: GatewayErrorType
  url: string
  latencyMs?: number
}

export interface AnalyzeWithGatewayParams {
  imageDataUrl: string
  imageDataUrls?: string[]
  timeframe?: string
  asset?: string
  context?: string
  mode?: 'standard' | 'deep'
  extraInstructions?: string
  profile?: 'conservador' | 'moderado'
  modelProfile?: 'barato' | 'equilibrado' | 'premium_visao'
  marketType?: string
  platform?: string
  localSummary?: string
  extractionSummary?: string
  requestMeta?: Record<string, unknown>
  requestId?: string
  timeoutMs?: number
  mock?: boolean
}

const STORAGE_KEY = 'nexus_gateway_url'
const TOKEN_STORAGE_KEY = 'nexus_gateway_token'
const TIMEOUT_STORAGE_KEY = 'nexus_gateway_timeout_ms'

function safeGetStorage(key: string): string | null {
  try {
    if (typeof localStorage === 'undefined') return null
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function safeSetStorage(key: string, value: string) {
  try {
    if (typeof localStorage === 'undefined') return
    localStorage.setItem(key, value)
  } catch {
    // noop
  }
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n))
}

function asString(v: unknown, fallback = ''): string {
  if (typeof v === 'string') return v
  if (v == null) return fallback
  return String(v)
}

function asNumber(v: unknown, fallback = 0): number {
  const n = Number(v)
  return Number.isFinite(n) ? n : fallback
}

function normalizeDirection(v: unknown): 'CALL' | 'PUT' | 'WAIT' {
  const d = asString(v, 'WAIT').toUpperCase().trim()
  if (['CALL', 'BUY', 'LONG', 'UP', 'COMPRA', 'ALTA'].includes(d)) return 'CALL'
  if (['PUT', 'SELL', 'SHORT', 'DOWN', 'VENDA', 'BAIXA'].includes(d)) return 'PUT'
  return 'WAIT'
}

function normalizeStringArray(v: unknown, max = 12): string[] {
  if (!Array.isArray(v)) return []
  return v.map((x) => asString(x, '').trim()).filter(Boolean).slice(0, max)
}

function resolveDefaultGatewayUrl(): string {
  const envUrl = (import.meta as any).env?.VITE_AI_GATEWAY_URL
  if (envUrl) return String(envUrl).trim().replace(/\/$/, '')
  if (typeof window !== 'undefined') {
    const { hostname, port, origin, protocol } = window.location
    if (protocol === 'file:') return 'http://127.0.0.1:8787'
    if (port === '8787') return origin
    if (hostname !== 'localhost' && hostname !== '127.0.0.1') return origin
    if (port === '5173' || port === '4173' || port === '3000') return 'http://127.0.0.1:8787'
    return origin
  }
  return 'http://127.0.0.1:8787'
}

const DEFAULT_GATEWAY_URL = resolveDefaultGatewayUrl()

export function getGatewayUrl(): string {
  const saved = safeGetStorage(STORAGE_KEY)
  const v = String(saved || DEFAULT_GATEWAY_URL || '').trim()
  return v.replace(/\/$/, '')
}

export function setGatewayUrl(url: string) {
  safeSetStorage(STORAGE_KEY, url.trim().replace(/\/$/, ''))
}

export function getGatewayToken(): string {
  const saved = safeGetStorage(TOKEN_STORAGE_KEY)
  const envToken = (import.meta as any).env?.VITE_AI_GATEWAY_TOKEN
  return String(saved || envToken || '').trim()
}

export function setGatewayToken(token: string) {
  safeSetStorage(TOKEN_STORAGE_KEY, String(token || '').trim())
}

export function getGatewayTimeoutMs(): number {
  const saved = safeGetStorage(TIMEOUT_STORAGE_KEY)
  const envTimeout = (import.meta as any).env?.VITE_AI_GATEWAY_TIMEOUT_MS
  const n = Number(saved || envTimeout || 45000)
  if (!Number.isFinite(n)) return 45000
  return clamp(Math.round(n), 5000, 180000)
}

export function setGatewayTimeoutMs(ms: number) {
  const v = clamp(Math.round(Number(ms) || 45000), 5000, 180000)
  safeSetStorage(TIMEOUT_STORAGE_KEY, String(v))
}

function buildHeaders(requestId?: string): HeadersInit {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  const token = getGatewayToken()
  if (token) headers.Authorization = `Bearer ${token}`
  if (requestId) headers['X-Request-Id'] = requestId
  return headers
}

function classifyFetchError(err: unknown, status?: number, payload?: any): { type: GatewayErrorType; message: string } {
  const msg = asString((err as any)?.message, '')
  const name = asString((err as any)?.name, '')
  const lower = msg.toLowerCase()

  if (name === 'AbortError' || lower.includes('aborted') || lower.includes('timeout')) {
    return { type: 'TIMEOUT', message: 'Timeout ao consultar o gateway de IA.' }
  }

  if (typeof navigator !== 'undefined' && navigator && navigator.onLine === false) {
    return { type: 'OFFLINE', message: 'Sem conexão com a internet/rede local.' }
  }

  if (lower.includes('failed to fetch') || lower.includes('networkerror') || lower.includes('load failed') || lower.includes('econnrefused')) {
    return { type: 'OFFLINE', message: 'Não foi possível conectar ao gateway de IA (offline ou serviço indisponível).' }
  }

  if (status === 401 || status === 403) {
    return { type: 'AUTH', message: payload?.error || 'Acesso não autorizado ao gateway (token/origem).' }
  }
  if (status === 429) {
    return { type: 'RATE_LIMIT', message: payload?.error || 'Gateway limitou a requisição (rate limit/custo/fila).' }
  }
  if (status && status >= 500) {
    return { type: 'PROVIDER_UNAVAILABLE', message: payload?.error || `Gateway indisponível (HTTP ${status}).` }
  }
  if (status && status >= 400) {
    return { type: 'HTTP_ERROR', message: payload?.error || `Erro HTTP ${status} ao consultar gateway.` }
  }
  return { type: 'UNKNOWN', message: msg || 'Falha desconhecida ao consultar gateway de IA.' }
}

function normalizeGatewayResult(raw: unknown): GatewayAnalysisResult | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const r = raw as Record<string, unknown>

  const direction = normalizeDirection(r.direction ?? r.signal ?? r.decision)
  const confidence = clamp(Math.round(asNumber(r.confidence ?? r.score ?? 0, 0)), 0, 100)
  const confluenceRaw = r.confluenceScore ?? r.confluence
  const confluenceScore = confluenceRaw == null ? null : clamp(Math.round(asNumber(confluenceRaw, 0)), 0, 100)

  const reasons = normalizeStringArray(r.reasons ?? r.reasoning, 12)
  const reasonsUp = normalizeStringArray(r.reasonsUp, 8)
  const reasonsDown = normalizeStringArray(r.reasonsDown, 8)
  const reasonsWait = normalizeStringArray(r.reasonsWait, 8)

  const nextCandleRaw = (r.nextCandle && typeof r.nextCandle === 'object') ? (r.nextCandle as Record<string, unknown>) : null
  const nextCandle = nextCandleRaw ? {
    direction: normalizeDirection(nextCandleRaw.direction),
    confidence: clamp(Math.round(asNumber(nextCandleRaw.confidence, 0)), 0, 100),
    color: nextCandleRaw.color == null ? null : asString(nextCandleRaw.color),
    reason: nextCandleRaw.reason == null ? null : asString(nextCandleRaw.reason),
  } : null

  return {
    schemaVersion: asString(r.schemaVersion, '') || undefined,
    direction,
    confidence,
    confluenceScore,
    shouldEnter: typeof r.shouldEnter === 'boolean' ? r.shouldEnter : (direction !== 'WAIT' && confidence >= 60),
    noTrade: typeof r.noTrade === 'boolean' ? r.noTrade : direction === 'WAIT',
    entryTiming: r.entryTiming == null ? null : asString(r.entryTiming),
    expirationSeconds: r.expirationSeconds == null ? null : asNumber(r.expirationSeconds),
    expirationMinutes: r.expirationMinutes == null ? null : asNumber(r.expirationMinutes),
    risk: r.risk == null ? undefined : asString(r.risk),
    marketCondition: r.marketCondition == null ? null : asString(r.marketCondition),
    trend: r.trend == null ? null : asString(r.trend),
    reasons: reasons.length ? reasons : (direction === 'WAIT' ? ['Sem confluência suficiente (resposta normalizada).'] : ['Sinal retornado pelo gateway.']),
    reasonsUp,
    reasonsDown,
    reasonsWait,
    patterns: normalizeStringArray(r.patterns, 12),
    support: r.support == null ? null : asString(r.support),
    resistance: r.resistance == null ? null : asString(r.resistance),
    invalidation: r.invalidation == null ? null : asString(r.invalidation),
    indicators: (r.indicators && typeof r.indicators === 'object' && !Array.isArray(r.indicators)) ? (r.indicators as Record<string, unknown>) : null,
    indicatorsUsed: normalizeStringArray(r.indicatorsUsed, 12),
    indicatorsNotVisible: normalizeStringArray(r.indicatorsNotVisible, 12),
    nextCandle,
    summary: r.summary == null ? undefined : asString(r.summary),
    provider: r.provider == null ? undefined : asString(r.provider),
    providerName: r.providerName == null ? undefined : asString(r.providerName),
    model: r.model == null ? undefined : asString(r.model),
    raw: r,
  }
}

function normalizeGatewayResponse(payload: unknown, status: number): GatewayResponse {
  if (!payload || typeof payload !== 'object') {
    return {
      ok: false,
      error: `Resposta inválida do gateway (HTTP ${status}).`,
      errorCode: 'INVALID_RESPONSE',
      errorType: 'INVALID_RESPONSE',
    }
  }

  const p = payload as Record<string, unknown>
  const result = normalizeGatewayResult(p.result)
  const attempts = Array.isArray(p.attempts) ? (p.attempts as GatewayAttempt[]) : []
  const ok = Boolean(p.ok) && !!result

  const base: GatewayResponse = {
    ok,
    provider: p.provider == null ? undefined : asString(p.provider),
    providerName: p.providerName == null ? undefined : asString(p.providerName),
    model: p.model == null ? undefined : asString(p.model),
    result,
    attempts,
    error: p.error == null ? undefined : asString(p.error),
    errorCode: p.code == null ? undefined : asString(p.code),
    latencyMs: p.latencyMs == null ? undefined : asNumber(p.latencyMs),
    queueWaitMs: p.queueWaitMs == null ? null : asNumber(p.queueWaitMs),
    requestId: p.requestId == null ? null : asString(p.requestId),
    schemaVersion: p.schemaVersion == null ? undefined : asString(p.schemaVersion),
    gatewayVersion: p.gatewayVersion == null ? (p.version == null ? null : asString(p.version)) : asString(p.gatewayVersion),
    service: p.service == null ? null : asString(p.service),
    fallback: p.fallback == null ? null : asString(p.fallback),
    validation: (p.validation && typeof p.validation === 'object') ? (p.validation as any) : null,
    telemetry: (p.telemetry && typeof p.telemetry === 'object') ? (p.telemetry as any) : null,
    usage: (p.usage && typeof p.usage === 'object') ? (p.usage as Record<string, unknown>) : null,
    estimatedTokens: p.estimatedTokens == null ? null : asNumber(p.estimatedTokens),
  }

  if (!base.ok) {
    const errType: GatewayErrorType =
      base.errorCode === 'COST_LIMIT_EXCEEDED' || base.errorCode === 'RATE_LIMITED' || status === 429 ? 'RATE_LIMIT'
      : status === 401 || status === 403 || base.errorCode === 'UNAUTHORIZED' || base.errorCode === 'AUTH_REQUIRED_FOR_REMOTE' || base.errorCode === 'ORIGIN_NOT_ALLOWED' ? 'AUTH'
      : base.fallback === 'schema-invalid' || base.errorCode === 'INVALID_RESPONSE' ? 'SCHEMA_INVALID'
      : status >= 500 ? 'PROVIDER_UNAVAILABLE'
      : base.result ? 'UNKNOWN'
      : base.error ? 'PROVIDER_UNAVAILABLE'
      : 'INVALID_RESPONSE'
    base.errorType = errType
    if (!base.error) base.error = `Resposta inválida do gateway (HTTP ${status}).`
  }

  return base
}

function getMockAnalyzeResponse(params: AnalyzeWithGatewayParams): GatewayResponse {
  const now = Date.now()
  const tf = String(params.timeframe || 'M1').toUpperCase()
  const isM5 = tf.includes('M5')
  const direction: 'CALL' | 'PUT' | 'WAIT' = 'WAIT'
  return {
    ok: true,
    mock: true,
    provider: 'mock',
    providerName: 'Mock Gateway',
    model: 'mock-vision-v1',
    latencyMs: 420,
    queueWaitMs: 0,
    requestId: `mock-${now}`,
    schemaVersion: '1.0',
    result: {
      schemaVersion: '1.0',
      direction,
      confidence: 48,
      confluenceScore: 44,
      shouldEnter: false,
      noTrade: true,
      entryTiming: 'NAO_ENTRAR',
      expirationSeconds: isM5 ? 120 : 60,
      expirationMinutes: isM5 ? 2 : 1,
      risk: 'medio',
      marketCondition: 'lateral',
      trend: 'lateral',
      reasons: ['Modo mock ativo: resposta simulada para testes de UI.', 'Sem execução real em provedor externo.'],
      reasonsUp: ['Suporte local pode segurar preço (mock).'],
      reasonsDown: ['Resistência local pode rejeitar preço (mock).'],
      reasonsWait: ['Modo mock não deve ser usado para decisão real.'],
      patterns: ['range (mock)'],
      support: 'N/D (mock)',
      resistance: 'N/D (mock)',
      invalidation: 'Use uma análise real com gateway configurado.',
      indicators: {
        ema: 'não visível (mock)',
        rsi: 'não visível (mock)',
        macd: 'não visível (mock)',
        bollinger: 'não visível (mock)',
        stochastic: 'não visível (mock)',
        volume: 'não visível (mock)',
      },
      indicatorsUsed: [],
      indicatorsNotVisible: ['ema', 'rsi', 'macd', 'bollinger', 'stochastic', 'volume'],
      nextCandle: { direction: 'WAIT', confidence: 40, color: 'neutro', reason: 'Simulação sem leitura real de mercado.' },
      summary: 'Resposta mock para desenvolvimento/teste de UI (não usar em operação real).',
      provider: 'mock',
      providerName: 'Mock Gateway',
      model: 'mock-vision-v1',
    },
    attempts: [{ provider: 'mock', name: 'Mock Gateway', model: 'mock-vision-v1', ok: true, status: 200, latencyMs: 420 }],
    telemetry: {
      requestId: `mock-${now}`,
      route: '/api/analyze',
      latencyMs: 420,
      queueWaitMs: 0,
      provider: 'mock',
      providerName: 'Mock Gateway',
      model: 'mock-vision-v1',
      fallbackUsed: false,
      attempts: 1,
      inputBytes: 0,
      estimatedTokens: 0,
    },
    validation: { schemaVersion: '1.0', valid: true, errors: [], warnings: ['Resposta mock (desenvolvimento).'] },
  }
}

export async function getGatewayStatus(options?: { deep?: boolean; timeoutMs?: number }): Promise<GatewayStatusResult> {
  const base = getGatewayUrl()
  if (!base) return { ok: false, error: 'URL do gateway não configurada.', errorType: 'UNKNOWN', url: '' }

  const timeoutMs = clamp(Math.round(Number(options?.timeoutMs ?? 8000)), 2000, 30000)
  const started = Date.now()
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const headers = buildHeaders()
    const [hRes, pRes, dRes] = await Promise.all([
      fetch(`${base}/api/health`, { method: 'GET', headers, signal: controller.signal }),
      fetch(`${base}/api/providers`, { method: 'GET', headers, signal: controller.signal }),
      options?.deep ? fetch(`${base}/api/health/deep`, { method: 'GET', headers, signal: controller.signal }) : Promise.resolve(null),
    ])

    const health = await hRes.json().catch(() => null)
    const providersData = await pRes.json().catch(() => null)
    const deep = dRes ? await dRes.json().catch(() => null) : null

    if (hRes.status === 401 || hRes.status === 403 || pRes.status === 401 || pRes.status === 403) {
      return {
        ok: false,
        health,
        deep,
        providers: Array.isArray(providersData?.providers) ? providersData.providers : [],
        error: (health?.error || providersData?.error || deep?.error || 'Acesso não autorizado ao gateway.'),
        errorType: 'AUTH',
        url: base,
        latencyMs: Date.now() - started,
      }
    }

    return {
      ok: !!health?.ok,
      health,
      deep,
      providers: Array.isArray(providersData?.providers) ? providersData.providers : [],
      url: base,
      latencyMs: Date.now() - started,
      ...(health?.ok ? {} : { error: health?.error || 'Gateway respondeu sem status OK.', errorType: 'PROVIDER_UNAVAILABLE' as const }),
    }
  } catch (e: unknown) {
    const classified = classifyFetchError(e)
    return { ok: false, error: classified.message, errorType: classified.type, url: base, latencyMs: Date.now() - started }
  } finally {
    clearTimeout(timer)
  }
}

export async function analyzeWithGateway(params: AnalyzeWithGatewayParams): Promise<GatewayResponse> {
  const clientRequestId = params.requestId || (globalThis.crypto?.randomUUID?.() || `nx-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`)

  if (params.mock || (import.meta as any).env?.VITE_AI_GATEWAY_MOCK === '1') {
    const mock = getMockAnalyzeResponse(params)
    return { ...mock, requestId: mock.requestId || clientRequestId }
  }

  const base = getGatewayUrl()
  if (!base) {
    return { ok: false, error: 'Gateway de IA não configurado (URL vazia).', errorCode: 'NO_GATEWAY_URL', errorType: 'UNKNOWN', requestId: clientRequestId }
  }

  const timeoutMs = clamp(Math.round(Number(params.timeoutMs ?? getGatewayTimeoutMs())), 5000, 180000)
  const started = Date.now()
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  try {
    const payload = {
      mode: params.mode || 'deep',
      ...params,
      requestId: clientRequestId,
      // never send client-only mock flag to server
      mock: undefined,
    }

    const res = await fetch(`${base}/api/analyze`, {
      method: 'POST',
      headers: buildHeaders(clientRequestId),
      body: JSON.stringify(payload),
      signal: controller.signal,
    })

    const data = await res.json().catch(() => null)
    const normalized = normalizeGatewayResponse(data, res.status)
    if (!normalized.requestId) normalized.requestId = clientRequestId
    if (normalized.latencyMs == null) normalized.latencyMs = Date.now() - started
    if (!normalized.ok && !normalized.errorType) {
      normalized.errorType = classifyFetchError(new Error(normalized.error || 'Erro no gateway'), res.status, data).type
    }
    return normalized
  } catch (e: unknown) {
    const classified = classifyFetchError(e)
    return {
      ok: false,
      error: classified.message,
      errorCode: classified.type,
      errorType: classified.type,
      latencyMs: Date.now() - started,
      requestId: clientRequestId,
    }
  } finally {
    clearTimeout(timer)
  }
}
