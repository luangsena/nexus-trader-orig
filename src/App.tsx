import { useEffect, useState } from 'react'
import { TickerBar } from './components/TickerBar'
import { Header } from './components/Header'
import { WelcomeModal } from './components/WelcomeModal'
import { UploadView } from './components/UploadView'
import { AnalysisResultView } from './components/AnalysisResultView'
import { HistoryDrawer } from './components/HistoryDrawer'
import type { AnalysisResult, AnalysisSnapshot, ChartPlatformSelection, EngineStage, ExecutionProfile, HistoryEntry, MergeMode, RecognitionMode, RiskProfile, UserContext } from './types'
import { fileToDataUrl } from './lib/analysis'
import { analyzeChartImage, ensureGatewayStage, mergeEngineWithExternal } from './lib/engine'
import { appendAuditRecord, appendNextCandleBacktestRecord } from './lib/engine/backtest'
import { analyzeWithGateway } from './lib/aiGateway'

import {
  addHistoryEntry,
  clearHistory,
  deleteHistoryEntry,
  getWelcomeSeen,
  loadHistory,
  setWelcomeSeen,
  updateHistoryEntry,
} from './lib/history'

const INITIAL_STAGES: EngineStage[] = [
  { id: 'loading', label: 'CARREGANDO GRÁFICO', status: 'pending' },
  { id: 'visual', label: 'IA VISÃO: LENDO CANDLES', status: 'pending' },
  { id: 'integrity', label: 'VALIDAÇÃO: INTEGRIDADE DOS DADOS', status: 'pending' },
  { id: 'colors', label: 'IA VISÃO: RECONHECENDO INDICADORES', status: 'pending' },
  { id: 'trend', label: 'IA TENDÊNCIA (EMA/ESTRUTURA)', status: 'pending' },
  { id: 'indicators', label: 'IA MOMENTUM (RSI/BOLLINGER/CCI/W%R/VWAP proxy)', status: 'pending' },
  { id: 'macd', label: 'IA MACD + ESTOCÁSTICO', status: 'pending' },
  { id: 'priceAction', label: 'IA PRICE ACTION + ESTRUTURA + FLUXO', status: 'pending' },
  { id: 'scalper', label: 'IA SCALPER RÁPIDO (MICRO-SINAL)', status: 'pending' },
  { id: 'nextCandle', label: 'IA PRÓXIMO CANDLE (PROJEÇÃO)', status: 'pending' },
  { id: 'confirmation', label: 'IA CONFIRMAÇÃO (RISCOS/CONTRADIÇÕES)', status: 'pending' },
  { id: 'consensus', label: 'IA MASTER: CONFLUÊNCIA FINAL', status: 'pending' },
  { id: 'ml', label: 'IA ESTATÍSTICA (ML/OPCIONAIS)', status: 'pending' },
  { id: 'gateway', label: 'IA EXTERNA (GATEWAY / FALLBACK AUTO)', status: 'pending' },
  { id: 'done', label: 'SINAL PRONTO', status: 'pending' },
]

const SNAPSHOT_KEY = 'nexus-trader-analysis-snapshots-v1'

function saveAnalysisSnapshot(snapshot: AnalysisSnapshot) {
  try {
    const raw = localStorage.getItem(SNAPSHOT_KEY)
    const arr = raw ? JSON.parse(raw) : []
    const list = Array.isArray(arr) ? arr : []
    const next = [snapshot, ...list].slice(0, 20)
    localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(next))
  } catch {
    // noop: storage cheio/indisponível
  }
}

function buildUserContext(base: { asset: string; payout: string; marketType: UserContext['marketType'] }, platform: ChartPlatformSelection): UserContext {
  const payoutNum = Number(String(base.payout).replace(',', '.'))
  return {
    asset: base.asset.trim() || null,
    timeframe: null,
    marketType: base.marketType ?? 'unknown',
    platform,
    payout: Number.isFinite(payoutNum) && payoutNum > 0 ? payoutNum : null,
    notes: null,
  }
}

export default function App() {
  const [welcomeOpen, setWelcomeOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [historyEntries, setHistoryEntries] = useState<HistoryEntry[]>([])
  const [isAnalyzing, setIsAnalyzing] = useState(false)
  const [analysis, setAnalysis] = useState<AnalysisResult | null>(null)
  const [imageUrl, setImageUrl] = useState<string | null>(null)
  const [savedCurrent, setSavedCurrent] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [stages, setStages] = useState<EngineStage[]>(INITIAL_STAGES)
  const [revealCountdown, setRevealCountdown] = useState<number>(0)
  const [signalRevealed, setSignalRevealed] = useState(false)
  const [platform, setPlatform] = useState<ChartPlatformSelection>('auto')
  const [recognitionMode, setRecognitionMode] = useState<RecognitionMode>('hybrid')
  const [riskProfile, setRiskProfile] = useState<RiskProfile>('conservador')
  const [executionProfile, setExecutionProfile] = useState<ExecutionProfile>('completo')
  const [mergeMode, setMergeMode] = useState<MergeMode>('local_plus_ai')
  const [userContextForm, setUserContextForm] = useState<{ asset: string; payout: string; marketType: UserContext['marketType'] }>({
    asset: '',
    payout: '',
    marketType: 'unknown',
  })

  useEffect(() => {
    setHistoryEntries(loadHistory())
    setWelcomeOpen(!getWelcomeSeen())
  }, [])

  useEffect(() => {
    if (!analysis || signalRevealed) return
    if (revealCountdown <= 0) {
      // 19.7: sem horário exato sem sincronização — apenas confirma a revelação
      setAnalysis((prev) => {
        if (!prev) return prev
        if (prev.consensus.direction === 'WAIT') return prev
        return {
          ...prev,
          consensus: {
            ...prev.consensus,
            entryTimeExact: null,
            entryTimeBasis: prev.consensus.entryTimeBasis || 'Sem horário exato: aguardar fechamento do candle atual e confirmar gatilho (sem sincronização com a corretora).',
          },
        }
      })
      setSignalRevealed(true)
      return
    }
    const t = setTimeout(() => setRevealCountdown((s) => s - 1), 1000)
    return () => clearTimeout(t)
  }, [analysis, revealCountdown, signalRevealed])

  function closeWelcome() {
    setWelcomeSeen()
    setWelcomeOpen(false)
  }

  async function handleAnalyze(file: File) {
    setError(null)
    setIsAnalyzing(true)
    setSavedCurrent(false)
    setStages(INITIAL_STAGES)
    try {
      const dataUrl = await fileToDataUrl(file)
      setImageUrl(dataUrl)
      const userContext = buildUserContext(userContextForm, platform)
      const localResult = await analyzeChartImage(dataUrl, (nextStages) => {
        setStages(ensureGatewayStage(nextStages).map((s) => s.id === 'gateway' && s.status === 'pending' ? s : s))
      }, { platform, recognitionMode, riskProfile, executionProfile, userContext, saveSnapshot: executionProfile === 'auditoria' })

      // 30.1: requestId ponta a ponta (front -> gateway -> resposta)
      const clientRequestId = (globalThis.crypto?.randomUUID?.() || `nx-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`)

      // 27.6: modo somente local não chama gateway (A/B e economia)
      let gateway: any = null
      let mergeMeta: any = null

      if (mergeMode === 'local_only') {
        setStages((prev) => {
          const base = ensureGatewayStage(prev.length ? prev : localResult.stages)
          return base.map((s) => {
            if (s.id === 'gateway') return { ...s, status: 'skipped', detail: 'Modo somente local (gateway não consultado).' }
            if (s.id === 'done') return { ...s, status: 'pending' }
            return s
          })
        })
        gateway = {
          ok: false,
          error: 'Modo somente local ativo: gateway não consultado.',
          errorType: 'LOCAL_ONLY',
          requestId: clientRequestId,
        }
      } else {
        // Gateway IA externa (fallback automático entre provedores)
        setStages((prev) => {
          const base = ensureGatewayStage(prev.length ? prev : localResult.stages)
          return base.map((s) => {
            if (s.id === 'gateway') return { ...s, status: 'running', detail: `Consultando IAs externas (fallback automático)... req=${clientRequestId.slice(0, 8)}` }
            if (s.id === 'done') return { ...s, status: 'pending' }
            return s
          })
        })

        const localSummary = [
          `Sinal local: ${localResult.direction}`,
          `Setup: ${localResult.consensus.setupQuality}%`,
          `Prob. estatística: ${localResult.consensus.statisticalProbability ?? 'N/D'}`,
          `Confluência: ${localResult.consensus.agreementCount}/${localResult.consensus.totalEvaluated}`,
          `Velocidade: ${localResult.consensus.signalSpeed}`,
          `Tendência: ${localResult.trend}`,
          `Suporte: ${localResult.support}`,
          `Resistência: ${localResult.resistance}`,
          `Expiração local: ${localResult.consensus.expirationSuggestion || 'N/D'}`,
          `Bloqueios: ${(localResult.consensus.blockReasons || []).slice(0, 4).join(' || ') || 'nenhum'}`,
          `Conflitos: ${(localResult.consensus.conflicts || []).slice(0, 3).join(' || ') || 'nenhum'}`,
          `Motivos locais: ${localResult.consensus.reasons.slice(0, 5).join(' || ') || 'N/D'}`,
        ].join(' | ')

        const extractionSummary = [
          `Candles: ${localResult.extraction?.candlesDetected ?? 0}`,
          `Qualidade imagem: ${localResult.imageQuality ?? 0}%`,
          `Plataforma: ${platform}`,
          `Mercado: ${userContext.marketType ?? localResult.marketType}`,
          `Timeframe: ${localResult.timeframe}`,
          `Asset detectado: ${localResult.userContext?.asset ?? userContext.asset ?? (localResult.extraction as any)?.asset ?? 'N/D'}`,
          `Regime local: ${(localResult.specialists.find((s) => s.id === 'regime')?.meta as any)?.regimeLabel ?? 'N/D'}`,
          `Notas extração: ${(localResult.extraction?.notes || []).slice(0, 3).join(' || ') || 'N/D'}`,
        ].join(' | ')

        gateway = await analyzeWithGateway({
          requestId: clientRequestId,
          imageDataUrl: dataUrl,
          timeframe: localResult.timeframe,
          asset: userContext.asset ?? undefined,
          mode: executionProfile === 'rapido' ? 'standard' : 'deep',
          profile: riskProfile === 'moderado' ? 'moderado' : 'conservador',
          marketType: (userContext.marketType ?? localResult.marketType) as string,
          platform,
          localSummary,
          extractionSummary,
          requestMeta: {
            asset: userContext.asset ?? localResult.userContext?.asset ?? (localResult.extraction as any)?.asset ?? null,
            timeframe: localResult.timeframe,
            marketType: userContext.marketType ?? localResult.marketType,
            platform,
            profile: riskProfile,
            executionProfile,
            payout: userContext.payout ?? null,
            candlesCount: localResult.extraction?.candlesDetected ?? 0,
            imageQuality: localResult.imageQuality ?? 0,
            localDirection: localResult.direction,
            localSetupQuality: localResult.consensus.setupQuality,
            localConfidence: localResult.consensus.setupQuality,
            localConfluence: localResult.consensus.confluence?.score ?? null,
            localRegime: (localResult.specialists.find((s) => s.id === 'regime')?.meta as any)?.regimeLabel ?? null,
            localBlockReasons: (localResult.consensus.blockReasons || []).slice(0, 6),
            localConflicts: (localResult.consensus.conflicts || []).slice(0, 4),
          },
          context: [
            `Ativo: ${userContext.asset ?? 'N/D'}`,
            `Mercado: ${userContext.marketType ?? localResult.marketType}`,
            `Plataforma: ${platform}`,
            `Perfil: ${riskProfile}`,
            `Payout: ${userContext.payout != null ? `${userContext.payout}%` : 'N/D'}`,
            localSummary,
            extractionSummary,
          ].join(' | '),
        })
        // 30.1: garante o mesmo ID ponta a ponta (fallback ao ID local se gateway não ecoar)
        if (!gateway.requestId) gateway.requestId = clientRequestId
      }

      const mergedOut = mergeEngineWithExternal(localResult, gateway, { mode: mergeMode })
      const merged = mergedOut.result
      mergeMeta = mergedOut.meta

      merged.userContext = {
        ...userContext,
        timeframe: merged.timeframe,
        marketType: merged.marketType,
        platform,
      }
      // 19.7: sem horário exato de entrada (sem sincronização com corretora)
      if (merged.consensus.direction !== 'WAIT') {
        merged.consensus.entryTimeExact = null
        merged.consensus.entryTimeBasis = merged.consensus.entryTimeBasis || 'Sem horário exato: aguardar fechamento do candle atual e confirmar gatilho (sem sincronização com a corretora).'
        merged.entryTime = new Date().toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour12: false })
      } else {
        merged.consensus.entryTimeExact = null
        merged.consensus.entryTimeBasis = null
      }
      merged.consensus.aiSummary = `${merged.consensus.aiSummary} | Confirmação visual em 10s antes da revelação.`

      // 23.4: snapshot completo (metadata + extração + votos + consenso + gateway + resultado)
      const snapshot: AnalysisSnapshot = {
        snapshotVersion: '1.0',
        createdAt: merged.generatedAt,
        input: {
          imageDataUrl: executionProfile === 'auditoria' ? dataUrl : null,
          imageHash: null,
          fileName: file.name ?? null,
          userContext: merged.userContext,
          options: { platform, recognitionMode, riskProfile, executionProfile },
        },
        extraction: {
          ok: merged.extraction.chartAreaFound,
          imageWidth: 0,
          imageHeight: 0,
          chartArea: null,
          candles: [],
          priceMin: 0,
          priceMax: 0,
          scale: merged.extraction.scale,
          timeframe: merged.timeframe,
          timeframeReason: merged.timeframeReason,
          asset: merged.userContext?.asset ?? null,
          marketType: merged.marketType,
          qualityScore: merged.imageQuality,
          qualityIssues: merged.imageQualityIssues,
          notes: merged.extraction.notes,
        },
        visualRecognition: merged.visualRecognition ?? null,
        specialists: merged.specialists,
        consensus: merged.consensus,
        gateway: {
          requested: mergeMode !== 'local_only',
          provider: gateway?.provider ?? null,
          providerName: gateway?.providerName ?? null,
          model: gateway?.model ?? null,
          gatewayVersion: (gateway as any)?.gatewayVersion ?? null,
          latencyMs: gateway?.latencyMs ?? null,
          queueWaitMs: (gateway as any)?.queueWaitMs ?? null,
          requestId: (gateway as any)?.requestId ?? clientRequestId,
          ok: !!gateway?.ok,
          error: gateway?.error ?? null,
          errorType: (gateway as any)?.errorType ?? null,
          fallback: (gateway as any)?.fallback ?? null,
          attempts: (gateway?.attempts as any) ?? null,
          validation: (gateway as any)?.validation ?? null,
          telemetry: (gateway as any)?.telemetry ?? null,
          rawResult: gateway?.result ?? null,
        },
        merge: mergeMeta?.audit ?? merged.consensus.mergeAudit ?? null,
        result: null,
        timings: {
          byStage: Object.fromEntries(merged.stages.filter(s => typeof s.durationMs === 'number').map(s => [s.id, s.durationMs as number])),
          totalMs: merged.stages.reduce((acc, s) => acc + (s.durationMs || 0), 0),
        },
      }
      // Se o pipeline já gerou snapshot completo, preserva e só enriquece gateway/contexto.
      merged.snapshot = {
        ...(merged.snapshot ?? snapshot),
        gateway: snapshot.gateway,
        merge: snapshot.merge ?? mergeMeta?.audit ?? null,
        input: {
          ...(merged.snapshot?.input ?? snapshot.input),
          fileName: file.name ?? merged.snapshot?.input?.fileName ?? null,
          userContext: merged.userContext,
        },
        result: { ...merged, snapshot: undefined },
      }
      saveAnalysisSnapshot(merged.snapshot)

      setStages(ensureGatewayStage(merged.stages))
      setAnalysis(merged)
      setSignalRevealed(false)
      setRevealCountdown(10)
      // 17.4: registra projeção do próximo candle para backtest separado (por regime/TF)
      try { appendNextCandleBacktestRecord(merged) } catch { /* noop - localStorage indisponível */ }
    } catch (err) {
      console.error(err)
      setError('Não foi possível analisar a imagem. Verifique se o arquivo é um gráfico válido e tente novamente.')
    } finally {
      setIsAnalyzing(false)
    }
  }

  function handleReset() {
    setAnalysis(null)
    setImageUrl(null)
    setSavedCurrent(false)
    setError(null)
    setStages(INITIAL_STAGES)
    setRevealCountdown(0)
    setSignalRevealed(false)
  }

  function handleSaved(entry: HistoryEntry) {
    const enriched: HistoryEntry = {
      ...entry,
      payoutPercent: analysis?.userContext?.payout ?? entry.payoutPercent ?? null,
      engineVersion: analysis?.engineVersion ?? entry.engineVersion,
      schemaVersion: analysis?.schemaVersion ?? entry.schemaVersion,
      signalReason: analysis?.consensus.reasons?.[0] ?? entry.signalReason,
      confluenceScore: analysis?.confluence?.score ?? entry.confluenceScore ?? null,
      regime: (analysis?.specialists.find(s => s.id === 'regime')?.meta as any)?.regimeLabel ?? entry.regime ?? null,
      setupName: (analysis?.consensus.audit as any)?.playbooksDetected?.[0] ?? entry.setupName ?? null,
      expirationSeconds: analysis?.consensus.expirationSeconds ?? entry.expirationSeconds ?? null,
      signalTime: analysis?.entryTime ?? entry.signalTime,
      predictedDirection: analysis?.direction ?? entry.predictedDirection,
    }
    const next = addHistoryEntry(enriched)
    setHistoryEntries(next)
    setSavedCurrent(true)
    if (analysis) {
      try {
        appendAuditRecord(analysis, { asset: enriched.asset, userContext: analysis.userContext ?? null, payoutPercent: enriched.payoutPercent ?? null, notes: enriched.notes })
      } catch (e) {
        console.warn('Falha ao registrar auditoria da análise:', e)
      }
    }
  }

  function handleDelete(id: string) {
    const next = deleteHistoryEntry(id)
    setHistoryEntries(next)
  }

  function handleClear() {
    const next = clearHistory()
    setHistoryEntries(next)
  }

  function handleUpdate(id: string, patch: Partial<Pick<HistoryEntry, 'outcome' | 'profitLossValue' | 'notes'>>) {
    const next = updateHistoryEntry(id, patch)
    setHistoryEntries(next)
  }

  return (
    <div className="min-h-screen bg-background">
      <TickerBar />

      <Header onOpenHistory={() => setHistoryOpen(true)} />

      <main className="max-w-lg mx-auto px-4 py-6 pb-10">
        {error && (
          <div className="mb-4 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            {error}
          </div>
        )}

        {analysis && imageUrl ? (
          <AnalysisResultView
            result={analysis}
            imageUrl={imageUrl}
            onReset={handleReset}
            onSaved={handleSaved}
            alreadySaved={savedCurrent}
            revealCountdown={revealCountdown}
            signalRevealed={signalRevealed}
          />
        ) : (
          <UploadView
            onAnalyze={handleAnalyze}
            isAnalyzing={isAnalyzing}
            stages={stages}
            platform={platform}
            onPlatformChange={setPlatform}
            recognitionMode={recognitionMode}
            onRecognitionModeChange={setRecognitionMode}
            riskProfile={riskProfile}
            onRiskProfileChange={setRiskProfile}
            executionProfile={executionProfile}
            onExecutionProfileChange={setExecutionProfile}
            mergeMode={mergeMode}
            onMergeModeChange={setMergeMode}
            asset={userContextForm.asset}
            payout={userContextForm.payout}
            marketType={userContextForm.marketType ?? 'unknown'}
            onAssetChange={(v) => setUserContextForm((p) => ({ ...p, asset: v }))}
            onPayoutChange={(v) => setUserContextForm((p) => ({ ...p, payout: v }))}
            onMarketTypeChange={(v) => setUserContextForm((p) => ({ ...p, marketType: v }))}
          />
        )}
      </main>

      <WelcomeModal open={welcomeOpen} onClose={closeWelcome} />

      <HistoryDrawer
        open={historyOpen}
        entries={historyEntries}
        onClose={() => setHistoryOpen(false)}
        onDelete={handleDelete}
        onClear={handleClear}
        onUpdate={handleUpdate}
      />
    </div>
  )
}
