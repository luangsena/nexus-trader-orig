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
function clamp(n, min, max) {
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
  result.heuristicDirectionScore = result.consensus.direction === "WAIT" ? 0 : Math.round(clamp(result.consensus.setupQuality, 0, 100));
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
  const gConf = clamp(Number(g?.confidence || 0), 0, 100);
  const gConfluence = typeof g?.confluenceScore === "number" ? clamp(Number(g.confluenceScore), 0, 100) : null;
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
  score = clamp(score, 0.2, 0.98);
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
  const gConf = clamp(Number(g?.confidence || 0), 0, 100);
  const gConfluence = typeof g?.confluenceScore === "number" ? clamp(Number(g.confluenceScore), 0, 100) : null;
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
    boost = Math.round(boost * clamp(reliabilityFactor, 0.35, 1));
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
    const penalty = Math.round(penaltyBase * clamp(reliabilityFactor, 0.35, 1));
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
      scoreDelta = -Math.round(Math.max(8, (localQuality - Math.min(localQuality, gConf)) * 0 + 10) * clamp(reliabilityFactor, 0.4, 1));
      next.consensus.setupQuality = Math.max(0, Math.round(Math.min(localQuality, gConf) - 10));
      pushUnique(next.consensus.blockReasons, "Conflito forte entre motor local e IA externa; resultado ajustado para WAIT por seguran\xE7a.");
    } else if (gStrong && localStrong) {
      const penalty = Math.round(18 * clamp(reliabilityFactor, 0.45, 1));
      scoreDelta = -penalty;
      next.consensus.setupQuality = Math.max(0, Math.round(next.consensus.setupQuality - penalty));
      pushUnique(next.consensus.blockReasons, "Conflito forte entre dois sinais de alta confian\xE7a; melhor aguardar.");
    } else {
      const penalty = Math.round(10 * clamp(reliabilityFactor, 0.35, 1));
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
      const penalty = Math.round(6 * clamp(reliabilityFactor, 0.35, 1));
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
      const bump = Math.max(1, Math.round(bumpBase * clamp(reliabilityFactor, 0.4, 1)));
      localNc.confidence = Math.min(99, localNc.confidence + bump);
      localNc.reasoning.unshift(`IA externa (${providerLabel}) confirmou proje\xE7\xE3o do pr\xF3ximo candle: ${gnc.direction} (${gnc.confidence}%).`);
      next.consensus.nextCandleDirection = localNc.direction;
      next.consensus.nextCandleConfidence = localNc.confidence;
      const caps = (next.consensus.audit?.capsApplied || []).map((c) => Number(c?.maxScore)).filter((n) => Number.isFinite(n));
      const capMax = caps.length > 0 ? Math.min(...caps) : next.consensus.blocked ? 55 : 88;
      next.consensus.setupQuality = Math.min(capMax, next.consensus.setupQuality + (gnc.confidence >= 75 ? 1 : 0));
      next.confidence = next.consensus.setupQuality;
    } else if ((gnc.direction === "CALL" || gnc.direction === "PUT") && (localNcDir === "CALL" || localNcDir === "PUT") && gnc.direction !== localNcDir) {
      const penalty = Math.round(8 * clamp(reliabilityFactor, 0.35, 1));
      localNc.confidence = Math.max(0, localNc.confidence - penalty);
      localNc.reasoning.unshift(`Conflito na proje\xE7\xE3o do pr\xF3ximo candle: local ${localNcDir} x IA externa ${gnc.direction} (${gnc.confidence}%).`);
      pushUnique(next.consensus.conflicts, `Pr\xF3ximo candle em conflito: local ${localNcDir} x externa ${gnc.direction} (${gnc.confidence}%).`);
      next.consensus.nextCandleConfidence = localNc.confidence;
      next.consensus.setupQuality = Math.max(0, next.consensus.setupQuality - Math.round(3 * clamp(reliabilityFactor, 0.35, 1)));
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

// src/__test_part9__.ts
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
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
function makeConsensus(partial = {}) {
  return {
    signal: "HOLD",
    direction: "WAIT",
    setupQuality: 45,
    setupQualityScore: 45,
    statisticalProbability: null,
    calibratedProbability: null,
    confidenceLabel: "BAIXA",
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
    signalSpeed: "LENTO",
    expirationMinutes: null,
    expirationSeconds: null,
    expirationAlt: null,
    aiSummary: "Resumo local",
    entryTimeExact: null,
    entryTimeBasis: null,
    ...partial
  };
}
function makeSpecialist(id, partial = {}) {
  return {
    id,
    name: id,
    role: id,
    status: "ok",
    direction: "WAIT",
    technicalConfidence: 50,
    dataQuality: 80,
    evidences: [],
    missing: [],
    justification: "ok",
    ...partial
  };
}
function makeResult(partial = {}) {
  const consensus = makeConsensus(partial.consensus);
  const base = {
    signal: consensus.signal,
    confidence: consensus.setupQuality,
    trend: "LATERAL",
    support: "N/D (escala visual)",
    resistance: "N/D (escala visual)",
    riskReward: "N/D",
    breakout: false,
    entryTime: "00:00:00",
    duration: "1 min",
    durationLabel: "1 MINUTO",
    recommendation: "Aguardar",
    summary: "Resumo local",
    summaryNote: "Nota",
    patterns: [],
    indicators: [],
    direction: consensus.direction,
    timeframe: "M1",
    timeframeReason: "test",
    marketType: "standard",
    imageQuality: 80,
    imageQualityIssues: [],
    extraction: { candlesDetected: 60, scale: "pixel-normalized", chartAreaFound: true, notes: [] },
    visualRecognition: {
      engine: "NEXUS COLOR RECOGNITION ENGINE",
      status: "ok",
      overallQuality: 80,
      notes: [],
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
        cross50_100: null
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
      platformUsed: "generic",
      platformDetected: "unknown",
      platformAutoDetected: true,
      legend: { detected: false, entries: [], notes: [] },
      panels: [],
      recognitionMode: "hybrid"
    },
    indicatorsSnapshot: {
      ema20: null,
      ema50: null,
      ema100: null,
      ema20Prev: null,
      ema50Prev: null,
      emaSlope20: null,
      emaSlope50: null,
      rsi14: null,
      rsi7: null,
      rsi14Prev: null,
      rsi7Prev: null,
      bb: null,
      atr14: null,
      adx14: null
    },
    specialists: [
      makeSpecialist("trend"),
      makeSpecialist("momentum"),
      makeSpecialist("structure"),
      makeSpecialist("confirmation", { id: "confirmation", meta: { verdict: "OK" } })
    ],
    consensus,
    stages: [
      { id: "loading", label: "CARREGANDO", status: "done" },
      { id: "consensus", label: "CONSENSO", status: "done" },
      { id: "done", label: "PRONTO", status: "done" }
    ],
    generatedAt: (/* @__PURE__ */ new Date()).toISOString(),
    engineVersion: "test",
    schemaVersion: "2.0.0",
    isSimulated: false,
    setupQualityScore: consensus.setupQuality,
    heuristicDirectionScore: consensus.direction === "WAIT" ? 0 : consensus.setupQuality,
    calibratedProbability: null
  };
  return { ...base, ...partial, consensus: { ...base.consensus, ...partial.consensus } };
}
function gw(result, extra = {}) {
  const mergedResult = {
    schemaVersion: "1.0",
    expirationMinutes: null,
    expirationSeconds: null,
    ...result,
    direction: result.direction,
    confidence: result.confidence,
    confluenceScore: result.confluenceScore ?? 70,
    shouldEnter: result.shouldEnter ?? (result.direction !== "WAIT" && result.confidence >= 60),
    noTrade: result.noTrade ?? result.direction === "WAIT",
    reasons: result.reasons ?? ["EMA alinhada", "RSI confirmou"],
    summary: result.summary ?? "Resumo gateway",
    nextCandle: result.nextCandle ?? { direction: result.direction, confidence: Math.max(50, result.confidence - 5), color: result.direction === "CALL" ? "verde" : result.direction === "PUT" ? "vermelho" : "neutro", reason: "contexto" }
  };
  return {
    ok: true,
    provider: "openai",
    providerName: "OpenAI",
    model: "gpt-4o-mini",
    latencyMs: 1500,
    requestId: "req-test-1",
    result: mergedResult,
    attempts: [{ provider: "openai", name: "OpenAI", model: "gpt-4o-mini", ok: true, status: 200, latencyMs: 1500 }],
    ...extra
  };
}
test("27.2 matriz expl\xEDcita cont\xE9m regras principais", () => {
  assert(Array.isArray(MERGE_DECISION_MATRIX) && MERGE_DECISION_MATRIX.length >= 8, "matriz deve ter regras");
  const ids = new Set(MERGE_DECISION_MATRIX.map((r) => r.id));
  for (const id of ["M01", "M02", "M03", "M04", "M05", "M07", "M09"]) {
    assert(ids.has(id), `regra ${id} ausente`);
  }
});
test("27.1 n\xE3o promove WAIT por bloqueio de risco/regime (mesmo com gateway CALL forte)", () => {
  const local = makeResult({
    consensus: makeConsensus({
      direction: "WAIT",
      signal: "HOLD",
      blocked: true,
      setupQuality: 48,
      blockReasons: ["Regime CHOP detectado: mercado lateral sem efici\xEAncia direcional."],
      blockCodes: ["REGIME_CHOP"]
    })
  });
  const out = mergeEngineWithExternal(local, gw({ direction: "CALL", confidence: 88, confluenceScore: 82 }));
  assert(out.meta.finalDirection === "WAIT", "deve manter WAIT");
  assert(out.meta.promoted === false, "n\xE3o deve promover");
  assert(out.meta.decision === "PROMOTION_BLOCKED", `decision incorreta: ${out.meta.decision}`);
  assert(out.result.consensus.mergeAudit?.ruleId === "M04", "deveria usar regra M04");
  assert(out.result.consensus.reasons.join(" | ").toLowerCase().includes("n\xE3o promoveu") || out.result.consensus.reasons.join(" | ").toLowerCase().includes("n\xC3\xA3o promoveu") || out.result.consensus.reasons.join(" ").toLowerCase().includes("nao promoveu"), "deve registrar motivo de n\xE3o promo\xE7\xE3o");
});
test("27.1 n\xE3o promove WAIT quando confirma\xE7\xE3o \xE9 soberana (NO_TRADE)", () => {
  const local = makeResult({
    consensus: makeConsensus({
      direction: "WAIT",
      signal: "HOLD",
      blocked: true,
      setupQuality: 52,
      blockReasons: ["Aguardando confirma\xE7\xE3o adicional."],
      blockCodes: ["LOW_CONFLUENCE"],
      diagnostics: { recommendedAction: "NO_TRADE" }
    }),
    specialists: [
      makeSpecialist("trend"),
      makeSpecialist("confirmation", { id: "confirmation", meta: { verdict: "NO_TRADE" } })
    ]
  });
  const out = mergeEngineWithExternal(local, gw({ direction: "PUT", confidence: 91, confluenceScore: 85 }));
  assert(out.meta.finalDirection === "WAIT", "deve manter WAIT");
  assert(out.meta.decision === "PROMOTION_BLOCKED", "n\xE3o deve promover com confirma\xE7\xE3o soberana");
});
test("27.1 WAIT por baixa confian\xE7a N\xC3O \xE9 promovido mesmo com gateway forte (IA n\xE3o promove sozinha)", () => {
  const local = makeResult({
    consensus: makeConsensus({
      direction: "WAIT",
      signal: "HOLD",
      blocked: false,
      setupQuality: 52,
      blockReasons: ["Conflu\xEAncia insuficiente para entrada."],
      blockCodes: ["LOW_CONFLUENCE"],
      agreementCount: 3,
      totalEvaluated: 9,
      diagnostics: { recommendedAction: "WAIT" }
    }),
    imageQuality: 82
  });
  const out = mergeEngineWithExternal(local, gw({ direction: "CALL", confidence: 84, confluenceScore: 78, shouldEnter: true }));
  assert(out.meta.finalDirection === "WAIT", `IA n\xE3o pode promover WAIT; dire\xE7\xE3o final deveria ser WAIT, recebeu ${out.meta.finalDirection}`);
  assert(out.meta.promoted === false, "promoted deve ser false");
  assert(out.meta.decision === "PROMOTION_BLOCKED", `decision incorreta: ${out.meta.decision}`);
  assert(out.result.consensus.mergeAudit?.ruleId === "M05" || out.result.consensus.mergeAudit?.ruleId === "M06", `deveria usar regra M05/M06, recebeu ${out.result.consensus.mergeAudit?.ruleId}`);
  assert(out.result.consensus.mergeAudit?.promoted === false, "audit deve registrar promoted=false");
  const reasons = out.result.consensus.reasons.join(" | ").toLowerCase();
  assert(reasons.includes("n\xE3o promoveu") || reasons.includes("nao promoveu"), "deve registrar motivo de n\xE3o promo\xE7\xE3o");
  assert(reasons.includes("sugest\xE3o externa registrada") || reasons.includes("contexto"), "deve registrar sugest\xE3o externa como contexto");
});
test("27.1 exce\xE7\xE3o N\xC3O promove quando gateway \xE9 fraco/parcial", () => {
  const local = makeResult({
    consensus: makeConsensus({
      direction: "WAIT",
      signal: "HOLD",
      blocked: false,
      setupQuality: 52,
      blockReasons: ["Conflu\xEAncia insuficiente para entrada."],
      blockCodes: ["LOW_CONFLUENCE"],
      agreementCount: 3,
      totalEvaluated: 9
    })
  });
  const weakGateway = gw({ direction: "CALL", confidence: 62, confluenceScore: 40, reasons: [], summary: "" }, { latencyMs: 32e3, attempts: [{ provider: "x", ok: false, status: 500 }, { provider: "y", ok: true, status: 200 }] });
  weakGateway.result.nextCandle = null;
  const out = mergeEngineWithExternal(local, weakGateway);
  assert(out.meta.finalDirection === "WAIT", "n\xE3o deve promover com gateway fraco/parcial");
  assert(out.meta.promoted === false, "promoted deve ser false");
  assert(out.meta.decision === "PROMOTION_BLOCKED", `decision incorreta: ${out.meta.decision}`);
});
test("27.4 mesma dire\xE7\xE3o com gap grande de confian\xE7a reduz score (sem sinal mais forte)", () => {
  const local = makeResult({
    consensus: makeConsensus({ direction: "CALL", signal: "BUY", blocked: false, setupQuality: 82, blockReasons: [], blockCodes: [] }),
    direction: "CALL",
    signal: "BUY"
  });
  const out = mergeEngineWithExternal(local, gw({ direction: "CALL", confidence: 40, confluenceScore: 45 }));
  assert(out.meta.finalDirection === "CALL", "dire\xE7\xE3o deve permanecer CALL");
  assert(out.result.consensus.setupQuality < 82, `score deveria cair, ficou ${out.result.consensus.setupQuality}`);
  assert(out.meta.decision === "DISAGREE_REDUCED", `decision incorreta: ${out.meta.decision}`);
});
test("27.4 conflito oposto (local CALL x gateway PUT) vira WAIT e n\xE3o gera sinal forte", () => {
  const local = makeResult({
    consensus: makeConsensus({ direction: "CALL", signal: "BUY", blocked: false, setupQuality: 78, blockReasons: [], blockCodes: [] }),
    direction: "CALL",
    signal: "BUY"
  });
  const out = mergeEngineWithExternal(local, gw({ direction: "PUT", confidence: 83, confluenceScore: 75 }));
  assert(out.meta.finalDirection === "WAIT", "conflito oposto deve virar WAIT");
  assert(out.result.consensus.blocked === true, "deve bloquear");
  assert(out.result.consensus.setupQuality <= 70, `score n\xE3o deveria ficar forte: ${out.result.consensus.setupQuality}`);
  assert(out.meta.decision === "CONFLICT_WAIT", `decision incorreta: ${out.meta.decision}`);
  assert(out.meta.conflicted === true, "conflicted deve ser true");
});
test("27.3/27.4 confirma\xE7\xE3o mesma dire\xE7\xE3o aumenta score com peso de confiabilidade", () => {
  const local = makeResult({
    consensus: makeConsensus({ direction: "CALL", signal: "BUY", blocked: false, setupQuality: 70, blockReasons: [], blockCodes: [] }),
    direction: "CALL",
    signal: "BUY"
  });
  const out = mergeEngineWithExternal(local, gw({ direction: "CALL", confidence: 82, confluenceScore: 78 }));
  assert(out.meta.finalDirection === "CALL", "deve manter CALL");
  assert(out.result.consensus.setupQuality > 70, "score deve subir");
  assert(out.meta.decision === "CONFIRMED", `decision incorreta: ${out.meta.decision}`);
});
test("27.3 resposta parcial tem peso menor que resposta completa (boost menor)", () => {
  const local = makeResult({
    consensus: makeConsensus({ direction: "PUT", signal: "SELL", blocked: false, setupQuality: 68, blockReasons: [], blockCodes: [] }),
    direction: "PUT",
    signal: "SELL"
  });
  const complete = gw({ direction: "PUT", confidence: 80, confluenceScore: 75, reasons: ["r1", "r2"], summary: "ok" });
  const partial = gw({ direction: "PUT", confidence: 80, confluenceScore: 75, reasons: [], summary: "" });
  partial.result.nextCandle = null;
  const a = mergeEngineWithExternal(local, complete);
  const b = mergeEngineWithExternal(local, partial);
  assert(b.result.consensus.setupQuality <= a.result.consensus.setupQuality, `parcial deveria ter boost menor/igual (${b.result.consensus.setupQuality} vs ${a.result.consensus.setupQuality})`);
  assert((b.result.consensus.mergeAudit?.gatewayReliability || 0) < (a.result.consensus.mergeAudit?.gatewayReliability || 1), "confiabilidade parcial deve ser menor");
});
test("27.1/27.2 gateway WAIT bloqueia ou reduz sinal local (n\xE3o cria sinal)", () => {
  const local = makeResult({
    consensus: makeConsensus({ direction: "CALL", signal: "BUY", blocked: false, setupQuality: 62, blockReasons: [], blockCodes: [] }),
    direction: "CALL",
    signal: "BUY"
  });
  const out = mergeEngineWithExternal(local, gw({ direction: "WAIT", confidence: 78, confluenceScore: 30, shouldEnter: false, noTrade: true, reasons: ["contexto indefinido"] }));
  assert(out.result.consensus.setupQuality < 62, "score deve reduzir");
  assert(out.meta.decision === "BLOCKED_BY_GATEWAY", `decision incorreta: ${out.meta.decision}`);
});
test("27.2 gateway indispon\xEDvel mant\xE9m local e registra decis\xE3o", () => {
  const local = makeResult({
    consensus: makeConsensus({ direction: "PUT", signal: "SELL", blocked: false, setupQuality: 71, blockReasons: [], blockCodes: [] }),
    direction: "PUT",
    signal: "SELL"
  });
  const out = mergeEngineWithExternal(local, { ok: false, error: "timeout", errorType: "TIMEOUT" });
  assert(out.meta.finalDirection === "PUT", "deve manter dire\xE7\xE3o local");
  assert(out.meta.decision === "GATEWAY_UNAVAILABLE", "decision deve ser GATEWAY_UNAVAILABLE");
  const reason = String(out.result.consensus.mergeAudit?.reason || "").toLowerCase();
  assert(reason.includes("indispon") || reason.includes("gateway"), "deve registrar motivo");
});
test("27.6 modo somente local ignora gateway na decis\xE3o", () => {
  const local = makeResult({
    consensus: makeConsensus({ direction: "WAIT", signal: "HOLD", blocked: false, setupQuality: 55, blockReasons: ["Conflu\xEAncia insuficiente para entrada."], blockCodes: ["LOW_CONFLUENCE"], agreementCount: 3, totalEvaluated: 8 })
  });
  const out = mergeEngineWithExternal(local, gw({ direction: "CALL", confidence: 90, confluenceScore: 90 }), { mode: "local_only" });
  assert(out.meta.finalDirection === "WAIT", "n\xE3o deve alterar dire\xE7\xE3o no modo local_only");
  assert(out.meta.applied === false, "n\xE3o deve aplicar merge");
  assert(out.meta.decision === "LOCAL_ONLY", "decision deve ser LOCAL_ONLY");
});
test("27.6 modo comparativo registra gateway mas n\xE3o altera decis\xE3o", () => {
  const local = makeResult({
    consensus: makeConsensus({ direction: "CALL", signal: "BUY", blocked: false, setupQuality: 74, blockReasons: [], blockCodes: [] }),
    direction: "CALL",
    signal: "BUY"
  });
  const out = mergeEngineWithExternal(local, gw({ direction: "PUT", confidence: 95, confluenceScore: 90 }), { mode: "ai_comparative" });
  assert(out.meta.finalDirection === "CALL", "n\xE3o deve alterar decis\xE3o no modo comparativo");
  assert(out.meta.applied === false, "applied deve ser false em comparativo");
  assert(out.meta.decision === "COMPARATIVE_ONLY", "decision deve ser COMPARATIVE_ONLY");
  assert(out.result.consensus.mergeAudit?.gatewayDirection === "PUT", "deve registrar dire\xE7\xE3o do gateway");
});
console.log("\nALL TESTS PASSED (part 9)");
