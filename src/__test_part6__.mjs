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
    const risk = price - support;
    if (risk <= 0 || reward <= 0) return null;
    return reward / risk;
  }
  if (direction === "PUT") {
    const reward = price - support;
    const risk = resistance - price;
    if (risk <= 0 || reward <= 0) return null;
    return reward / risk;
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
function buildDatasetFromCandles(candles, horizon = 3, context = {}) {
  const samples = [];
  for (let i = 60; i < candles.length - horizon; i++) {
    const slice = candles.slice(0, i + 1);
    const fv = extractFeatures(slice, context, "v2");
    if (!fv) continue;
    const future = candles[i + horizon].close;
    const now = candles[i].close;
    if (future === now) continue;
    samples.push({
      features: fv.features,
      label: future > now ? 1 : 0,
      timeframe: context.timeframe ?? void 0,
      timestamp: Date.now(),
      marketType: context.marketType ?? "unknown",
      asset: context.asset ?? void 0,
      source: "real_ohlc",
      regimeLabel: context.regimeLabel ?? inferRegimeLabel(fv.meta?.adx14 ?? null, fv.meta?.efficiencyRatio ?? null, fv.meta?.atrPct ?? null),
      featureSchema: "v2"
    });
  }
  return samples;
}
function predictProbabilityRaw(weights, features) {
  const x = [1, ...features];
  return sigmoid(dot(weights, x));
}
function trainLogisticRegression(samples, opts) {
  const featureCount = opts?.featureCount ?? samples[0]?.features.length ?? FEATURE_NAMES_V2.length;
  const epochs = opts?.epochs ?? 400;
  const learningRate = opts?.learningRate ?? 0.03;
  const l2 = opts?.l2 ?? 1e-3;
  const weights = Array(featureCount + 1).fill(0);
  for (let epoch = 0; epoch < epochs; epoch++) {
    for (const s of samples) {
      const x = [1, ...s.features];
      const pred = sigmoid(dot(weights, x));
      const error = pred - s.label;
      for (let j = 0; j < weights.length; j++) {
        const reg = j === 0 ? 0 : l2 * weights[j];
        weights[j] -= learningRate * (error * (x[j] ?? 0) + reg);
      }
    }
  }
  return { weights };
}
function evaluatePredictions(preds) {
  if (preds.length === 0) {
    return { samples: 0, accuracy: null, precision: null, recall: null, winRateCalls: null, winRatePuts: null, expectancy: null, drawdown: null, brierScore: null, logLoss: null, calibrationBins: [] };
  }
  let correct = 0;
  let tp = 0;
  let fp = 0;
  let fn = 0;
  let callWins = 0;
  let callTotal = 0;
  let putWins = 0;
  let putTotal = 0;
  let brierSum = 0;
  let logSum = 0;
  let equity = 0;
  let peak = 0;
  let maxDd = 0;
  const payout = 0.8;
  for (const { p, y } of preds) {
    const pred = p >= 0.5 ? 1 : 0;
    if (pred === y) correct++;
    if (pred === 1 && y === 1) tp++;
    if (pred === 1 && y === 0) fp++;
    if (pred === 0 && y === 1) fn++;
    if (pred === 1) {
      callTotal++;
      if (y === 1) callWins++;
    }
    if (pred === 0) {
      putTotal++;
      if (y === 0) putWins++;
    }
    const pClamp = Math.min(0.999999, Math.max(1e-6, p));
    brierSum += (pClamp - y) * (pClamp - y);
    logSum += -(y * Math.log(pClamp) + (1 - y) * Math.log(1 - pClamp));
    equity += pred === y ? payout : -1;
    if (equity > peak) peak = equity;
    const dd = peak - equity;
    if (dd > maxDd) maxDd = dd;
  }
  const bins = [];
  for (let b = 0; b < 5; b++) {
    const lo = b * 0.2;
    const hi = (b + 1) * 0.2;
    const inBin = preds.filter((x) => x.p >= lo && (b === 4 ? x.p <= hi : x.p < hi));
    if (inBin.length === 0) continue;
    bins.push({
      bin: `${Math.round(lo * 100)}-${Math.round(hi * 100)}%`,
      predictedAvg: inBin.reduce((a, x) => a + x.p, 0) / inBin.length,
      actualRate: inBin.reduce((a, x) => a + x.y, 0) / inBin.length,
      count: inBin.length
    });
  }
  return {
    samples: preds.length,
    accuracy: preds.length ? correct / preds.length : null,
    precision: tp + fp > 0 ? tp / (tp + fp) : null,
    recall: tp + fn > 0 ? tp / (tp + fn) : null,
    winRateCalls: callTotal > 0 ? callWins / callTotal : null,
    winRatePuts: putTotal > 0 ? putWins / putTotal : null,
    expectancy: preds.length ? equity / preds.length : null,
    drawdown: maxDd,
    brierScore: preds.length > 0 ? brierSum / preds.length : null,
    logLoss: preds.length > 0 ? logSum / preds.length : null,
    calibrationBins: bins
  };
}
function evaluateModel(weights, samples) {
  const preds = samples.map((s) => ({ p: predictProbabilityRaw(weights, s.features), y: s.label }));
  return evaluatePredictions(preds);
}
function fitPlattScaling(preds) {
  if (preds.length < 20) return null;
  let A = 1;
  let B = 0;
  const lr = 0.01;
  const epochs = 500;
  const eps = 1e-6;
  const logit = (p) => Math.log(Math.min(1 - eps, Math.max(eps, p)) / (1 - Math.min(1 - eps, Math.max(eps, p))));
  const baseBrier = preds.reduce((acc, x) => acc + (x.p - x.y) ** 2, 0) / preds.length;
  for (let e = 0; e < epochs; e++) {
    let gA = 0;
    let gB = 0;
    for (const { p, y } of preds) {
      const z = A * logit(p) + B;
      const pc = sigmoid(z);
      const err = pc - y;
      gA += err * logit(p);
      gB += err;
    }
    gA /= preds.length;
    gB /= preds.length;
    A -= lr * gA;
    B -= lr * gB;
  }
  const afterBrier = preds.reduce((acc, x) => {
    const pc = sigmoid(A * logit(x.p) + B);
    return acc + (pc - x.y) ** 2;
  }, 0) / preds.length;
  return {
    a: A,
    b: B,
    fittedOn: preds.length,
    brierBefore: baseBrier,
    brierAfter: afterBrier,
    improved: afterBrier <= baseBrier - 5e-4
  };
}
function applyCalibration(p, cal) {
  if (!cal) return p;
  const eps = 1e-6;
  const logit = Math.log(Math.min(1 - eps, Math.max(eps, p)) / (1 - Math.min(1 - eps, Math.max(eps, p))));
  return sigmoid(cal.a * logit + cal.b);
}
function buildWalkForward(samples, windows = 3) {
  const out = [];
  if (samples.length < 100) return out;
  const total = samples.length;
  const minTrain = Math.floor(total * 0.5);
  const testSize = Math.max(15, Math.floor(total * 0.15));
  let startTrain = 0;
  let cursor = minTrain;
  let w = 0;
  while (cursor + testSize <= total && w < windows) {
    const train = samples.slice(startTrain, cursor);
    const test2 = samples.slice(cursor, cursor + testSize);
    if (train.length >= 60 && test2.length >= 15) {
      const { weights } = trainLogisticRegression(train, { epochs: 250, learningRate: 0.03, l2: 1e-3 });
      out.push({
        window: w + 1,
        trainStart: startTrain,
        trainEnd: cursor - 1,
        testStart: cursor,
        testEnd: cursor + testSize - 1,
        trainSize: train.length,
        testSize: test2.length,
        metrics: evaluateModel(weights, test2)
      });
      w++;
    }
    cursor += testSize;
  }
  return out;
}
function checkMinCriteria(samples, policy) {
  const reasons = [];
  const total = samples.length;
  const calls = samples.filter((s) => s.label === 1).length;
  const puts = samples.filter((s) => s.label === 0).length;
  if (total < policy.minSamplesTotal) reasons.push(`Amostras totais insuficientes (${total}/${policy.minSamplesTotal}).`);
  if (calls < policy.minSamplesPerClass) reasons.push(`Amostras CALL insuficientes (${calls}/${policy.minSamplesPerClass}).`);
  if (puts < policy.minSamplesPerClass) reasons.push(`Amostras PUT insuficientes (${puts}/${policy.minSamplesPerClass}).`);
  const byRegime = /* @__PURE__ */ new Map();
  for (const s of samples) {
    const key = String(s.regimeLabel || "UNKNOWN");
    byRegime.set(key, (byRegime.get(key) ?? 0) + 1);
  }
  const regimeCounts = Array.from(byRegime.entries());
  if (regimeCounts.length === 0) {
    reasons.push("Sem metadados de regime no dataset.");
  } else {
    const weak = regimeCounts.filter(([, n]) => n < policy.minSamplesPerRegime);
    if (weak.length > 0 && regimeCounts.length > 1) {
      reasons.push(`Regimes com poucas amostras: ${weak.map(([k, n]) => `${k}:${n}`).join(", ")} (m\xEDn. ${policy.minSamplesPerRegime}).`);
    }
  }
  const critical = total < policy.minSamplesTotal || calls < policy.minSamplesPerClass || puts < policy.minSamplesPerClass;
  return { passed: !critical, reasons };
}
function computeTrainingStats(samples) {
  const n = samples[0]?.features.length ?? 0;
  const means = Array(n).fill(0);
  for (const s of samples) for (let i = 0; i < n; i++) means[i] += s.features[i] ?? 0;
  for (let i = 0; i < n; i++) means[i] /= Math.max(1, samples.length);
  const stds = Array(n).fill(0);
  for (const s of samples) for (let i = 0; i < n; i++) stds[i] += ((s.features[i] ?? 0) - means[i]) ** 2;
  for (let i = 0; i < n; i++) stds[i] = Math.sqrt(stds[i] / Math.max(1, samples.length));
  return { mean: means, std: stds, count: samples.length };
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
function trainBaggedEnsemble(samples, bags = 3) {
  const n = samples[0]?.features.length ?? FEATURE_NAMES_V2.length;
  const ensembleWeights = [];
  const windowSize = Math.max(60, Math.floor(samples.length * 0.8));
  for (let b = 0; b < bags; b++) {
    const maxStart = Math.max(0, samples.length - windowSize);
    const start = Math.floor(maxStart * b / Math.max(1, bags - 1));
    const slice = samples.slice(start, Math.min(samples.length, start + windowSize));
    const { weights } = trainLogisticRegression(slice, { epochs: 300, learningRate: 0.03, l2: 15e-4, featureCount: n });
    ensembleWeights.push(weights);
  }
  const avg2 = Array(n + 1).fill(0);
  for (const w of ensembleWeights) for (let i = 0; i < avg2.length; i++) avg2[i] += w[i] ?? 0;
  for (let i = 0; i < avg2.length; i++) avg2[i] /= Math.max(1, ensembleWeights.length);
  return { ensembleWeights, avgWeights: avg2 };
}
function predictEnsemble(model, features) {
  if (model.ensembleWeights && model.ensembleWeights.length > 0) {
    const probs = model.ensembleWeights.map((w) => predictProbabilityRaw(w, features));
    return probs.reduce((a, b) => a + b, 0) / probs.length;
  }
  return predictProbabilityRaw(model.weights, features);
}
function trainModelFromDataset(samples, policy = DEFAULT_ML_POLICY) {
  const min = checkMinCriteria(samples, policy);
  if (!min.passed) {
    return { model: null, error: `Dataset insuficiente para treino confi\xE1vel. ${min.reasons.join(" ")}` };
  }
  const trainEnd = Math.floor(samples.length * 0.7);
  const valEnd = Math.floor(samples.length * 0.85);
  const train = samples.slice(0, trainEnd);
  const val = samples.slice(trainEnd, valEnd);
  const test2 = samples.slice(valEnd);
  if (train.length < 60 || val.length < 15 || test2.length < 20) {
    return { model: null, error: "Split cronol\xF3gico insuficiente (treino/valida\xE7\xE3o/teste)." };
  }
  const baseline = trainLogisticRegression(train, { epochs: 400, learningRate: 0.03, l2: 1e-3 });
  const baselineValPreds = val.map((s) => ({ p: predictProbabilityRaw(baseline.weights, s.features), y: s.label }));
  const baselineValMetrics = evaluatePredictions(baselineValPreds);
  const bagged = trainBaggedEnsemble(train, 3);
  const baggedValPreds = val.map((s) => ({ p: s.features ? bagged.ensembleWeights.reduce((acc, w) => acc + predictProbabilityRaw(w, s.features), 0) / bagged.ensembleWeights.length : 0.5, y: s.label }));
  const baggedValMetrics = evaluatePredictions(baggedValPreds);
  const baselineBrier = baselineValMetrics.brierScore ?? Number.POSITIVE_INFINITY;
  const baggedBrier = baggedValMetrics.brierScore ?? Number.POSITIVE_INFINITY;
  const useBagged = baggedBrier < baselineBrier - 2e-3;
  const chosenWeights = useBagged ? bagged.avgWeights : baseline.weights;
  const chosenEnsemble = useBagged ? bagged.ensembleWeights : void 0;
  const chosenType = useBagged ? "bagged_logistic_ensemble" : "logistic_regression";
  const valPredsChosen = val.map((s) => ({ p: useBagged ? bagged.ensembleWeights.reduce((acc, w) => acc + predictProbabilityRaw(w, s.features), 0) / bagged.ensembleWeights.length : predictProbabilityRaw(chosenWeights, s.features), y: s.label }));
  const calibration = fitPlattScaling(valPredsChosen);
  const useCal = !!(calibration && (calibration.improved || (calibration.brierAfter ?? 1) <= (calibration.brierBefore ?? 1)));
  const testPreds = test2.map((s) => {
    const raw = useBagged ? bagged.ensembleWeights.reduce((acc, w) => acc + predictProbabilityRaw(w, s.features), 0) / bagged.ensembleWeights.length : predictProbabilityRaw(chosenWeights, s.features);
    return { p: useCal ? applyCalibration(raw, calibration) : raw, y: s.label };
  });
  const metrics = evaluatePredictions(testPreds);
  const walkForward = buildWalkForward(samples, 3);
  if (walkForward.length < policy.minWalkForwardWindows) {
    min.reasons.push(`Walk-forward insuficiente (${walkForward.length}/${policy.minWalkForwardWindows} janelas).`);
  }
  const trainingStats = computeTrainingStats(train);
  const model = {
    type: chosenType,
    version: 2,
    featureSchema: "v2",
    featureNames: FEATURE_NAMES_V2,
    weights: chosenWeights,
    ensembleWeights: chosenEnsemble,
    trainedAt: (/* @__PURE__ */ new Date()).toISOString(),
    datasetSize: samples.length,
    trainSize: train.length,
    validationSize: val.length,
    testSize: test2.length,
    metrics,
    calibration: useCal ? calibration : calibration ?? null,
    walkForward,
    trainingStats,
    minCriteria: min,
    selectedBy: useBagged ? `bagged_logistic_ensemble (Brier valida\xE7\xE3o ${formatNum(baggedBrier, 4)} < ${formatNum(baselineBrier, 4)})` : `logistic_regression (baseline melhor/igual no holdout; Brier valida\xE7\xE3o ${formatNum(baselineBrier, 4)})`,
    notes: [
      "Modelo estat\xEDstico local (JS puro), sem pesos pr\xE9-treinados.",
      "Split cronol\xF3gico 70/15/15 (treino/valida\xE7\xE3o/teste) sem embaralhamento.",
      "Calibra\xE7\xE3o Platt ajustada no conjunto de valida\xE7\xE3o; s\xF3 usada se melhorar Brier.",
      "Walk-forward temporal calculado para auditoria (sem vazamento futuro).",
      "20.9: baseline log\xEDstica vs ensemble bagged; escolhe o melhor por Brier em valida\xE7\xE3o.",
      "Probabilidade s\xF3 deve ser exibida quando crit\xE9rios m\xEDnimos e calibra\xE7\xE3o/qualidade forem atendidos."
    ]
  };
  return { model, report: { baselineValMetrics, baggedValMetrics, chosenType, walkForwardWindows: walkForward.length, criteria: min } };
}
function saveModel(model) {
  if (!hasStorage()) return;
  localStorage.setItem(MODEL_STORAGE_KEY, JSON.stringify(model));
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
function saveDataset(samples) {
  if (!hasStorage()) return;
  localStorage.setItem(DATASET_STORAGE_KEY, JSON.stringify(samples.slice(-5e3)));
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
function clearModelAndDataset() {
  if (!hasStorage()) return;
  localStorage.removeItem(MODEL_STORAGE_KEY);
  localStorage.removeItem(DATASET_STORAGE_KEY);
  localStorage.removeItem(LEGACY_MODEL_STORAGE_KEY);
  localStorage.removeItem(LEGACY_DATASET_STORAGE_KEY);
}
function exportModelBundle(model, dataset) {
  const payload = {
    kind: "nexus-ml-bundle",
    version: 2,
    exportedAt: (/* @__PURE__ */ new Date()).toISOString(),
    model: model ?? loadModel(),
    dataset: dataset ?? loadDataset()
  };
  return JSON.stringify(payload);
}
function importModelBundle(json) {
  try {
    const parsed = JSON.parse(json);
    if (!parsed || parsed.kind !== "nexus-ml-bundle") return { ok: false, error: "Arquivo inv\xE1lido (bundle ML n\xE3o reconhecido)." };
    const model = parsed.model ?? null;
    const dataset = Array.isArray(parsed.dataset) ? parsed.dataset : [];
    if (model) saveModel(model);
    if (dataset.length) saveDataset(dataset);
    return { ok: true, model, datasetSize: dataset.length };
  } catch (e) {
    return { ok: false, error: e?.message || "Falha ao importar bundle." };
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

// src/__test_part6__.ts
if (typeof globalThis.localStorage === "undefined") {
  const store = /* @__PURE__ */ new Map();
  globalThis.localStorage = {
    getItem: (k) => store.has(k) ? store.get(k) : null,
    setItem: (k, v) => {
      store.set(k, String(v));
    },
    removeItem: (k) => {
      store.delete(k);
    },
    clear: () => {
      store.clear();
    }
  };
}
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
    qualityScore: 85,
    qualityIssues: [],
    notes: [],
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
test("19.1 bloqueio hard de range/chop (ADX baixo + altern\xE2ncia alta) gera WAIT/NO_TRADE", () => {
  const candles = makeCandles(80, "chop");
  const extraction = makeExtraction(candles, { qualityScore: 85, timeframe: "M1" });
  const specialists = [
    makeSpecialist({ id: "trend", name: "Trend", role: "t", direction: "CALL", technicalConfidence: 75 }),
    makeSpecialist({ id: "momentum", name: "Momentum", role: "m", direction: "CALL", technicalConfidence: 70 }),
    makeSpecialist({ id: "structure", name: "Structure", role: "s", direction: "CALL", technicalConfidence: 70 }),
    makeSpecialist({ id: "priceAction", name: "PA", role: "p", direction: "CALL", technicalConfidence: 70, meta: { patterns: [{ name: "Engolfo de alta", direction: "CALL", confirmed: true }] } }),
    makeSpecialist({ id: "regime", name: "Regime", role: "r", direction: "WAIT", technicalConfidence: 70, meta: { regimeLabel: "Lateral/Choppy", avoid: true, chopStrong: true, adx14: 14, efficiency: 0.18, alternations: 4 } }),
    makeSpecialist({ id: "bollinger", name: "BB", role: "b", direction: "CALL", technicalConfidence: 65 }),
    makeSpecialist({ id: "confirmation", name: "Confirmation", role: "c", direction: "WAIT", meta: { verdict: "WAIT_CONFIRMATION", confirmationScore: 45, confirmations: [], contradictions: [], riskFlags: [] } })
  ];
  const consensus = buildConsensus({ extraction, specialists, candles, support: 95, resistance: 105, analysisTime: /* @__PURE__ */ new Date("2026-01-01T12:00:00Z") });
  assert(consensus.direction === "WAIT", `deveria ser WAIT em range/chop, recebeu ${consensus.direction}`);
  assert(consensus.blockReasons.some((r) => /range\/chop|chop/i.test(r)), "deve haver motivo de bloqueio por range/chop");
  assert(consensus.audit?.hardChopBlock === true, "audit deve marcar hardChopBlock");
  assert(consensus.noTrade === true || consensus.blocked === true, "deve estar bloqueado/no-trade");
});
test("19.1 range/chop com efici\xEAncia baixa tamb\xE9m bloqueia", () => {
  const candles = makeCandles(80, "chop");
  const extraction = makeExtraction(candles);
  const specialists = [
    makeSpecialist({ id: "trend", name: "Trend", role: "t", direction: "PUT", technicalConfidence: 75 }),
    makeSpecialist({ id: "momentum", name: "Momentum", role: "m", direction: "PUT", technicalConfidence: 70 }),
    makeSpecialist({ id: "structure", name: "Structure", role: "s", direction: "PUT", technicalConfidence: 70 }),
    makeSpecialist({ id: "regime", name: "Regime", role: "r", direction: "WAIT", technicalConfidence: 70, meta: { regimeLabel: "Consolida\xE7\xE3o", avoid: true, chopStrong: true, adx14: 22, efficiency: 0.12, alternations: 1 } })
  ];
  const consensus = buildConsensus({ extraction, specialists, candles, support: 95, resistance: 105 });
  assert(consensus.direction === "WAIT", `deveria ser WAIT, recebeu ${consensus.direction}`);
  assert(consensus.audit?.hardChopBlock === true, "hardChopBlock deve ser true por efici\xEAncia baixa em regime range/chop");
});
test("19.2 cen\xE1rio amb\xEDguo n\xE3o passa de 60 (dados parciais / sem playbook / conflito)", () => {
  const candles = makeCandles(30, "up");
  const extraction = makeExtraction(candles, { qualityScore: 35, timeframe: "UNKNOWN" });
  const specialists = [
    makeSpecialist({ id: "trend", name: "Trend", role: "t", direction: "CALL", technicalConfidence: 80 }),
    makeSpecialist({ id: "momentum", name: "Momentum", role: "m", direction: "PUT", technicalConfidence: 78 }),
    makeSpecialist({ id: "structure", name: "Structure", role: "s", direction: "CALL", technicalConfidence: 72 }),
    makeSpecialist({ id: "priceAction", name: "PA", role: "p", direction: "PUT", technicalConfidence: 72, meta: { patterns: [{ name: "Doji", direction: "PUT", confirmed: false }] } }),
    makeSpecialist({ id: "regime", name: "Regime", role: "r", direction: "WAIT", technicalConfidence: 60, meta: { regimeLabel: "Lateral", avoid: true, chopStrong: false, adx14: 19, efficiency: 0.3, alternations: 2 } })
  ];
  const consensus = buildConsensus({ extraction, specialists, candles, support: 99, resistance: 101 });
  assert(consensus.setupQuality <= 60, `setupQuality amb\xEDguo deveria <= 60, recebeu ${consensus.setupQuality}`);
  assert((consensus.audit?.capsApplied?.length ?? 0) > 0, "deve registrar caps aplicados");
});
test("19.3 momentum conta como 1 fam\xEDlia (v\xE1rios indicadores de momentum n\xE3o inflam conflu\xEAncia)", () => {
  const candles = makeCandles(80, "up");
  const extraction = makeExtraction(candles);
  const specialists = [
    // Só família momentum + tendência (2 famílias). Muitos indicadores de momentum.
    makeSpecialist({ id: "trend", name: "Trend", role: "t", direction: "CALL", technicalConfidence: 80 }),
    makeSpecialist({ id: "momentum", name: "Momentum", role: "m", direction: "CALL", technicalConfidence: 80 }),
    makeSpecialist({ id: "macd", name: "MACD", role: "macd", direction: "CALL", technicalConfidence: 80 }),
    makeSpecialist({ id: "stochastic", name: "Stoch", role: "st", direction: "CALL", technicalConfidence: 80 }),
    makeSpecialist({ id: "scalper", name: "Scalper", role: "sc", direction: "CALL", technicalConfidence: 80 }),
    makeSpecialist({ id: "advancedMomentum", name: "ADV", role: "adv", direction: "CALL", technicalConfidence: 80 }),
    makeSpecialist({ id: "structure", name: "Structure", role: "s", direction: "WAIT", technicalConfidence: 50 }),
    makeSpecialist({ id: "regime", name: "Regime", role: "r", direction: "WAIT", technicalConfidence: 50, meta: { regimeLabel: "Transi\xE7\xE3o", avoid: false, chopStrong: false, adx14: 22, efficiency: 0.35, alternations: 2 } })
  ];
  const consensus = buildConsensus({ extraction, specialists, candles, support: 99, resistance: 101 });
  const fams = consensus.audit?.familyScores.find((f) => f.family === "momentum");
  assert(!!fams, "fam\xEDlia momentum deve existir na auditoria");
  assert((fams?.activeSpecialists.length ?? 0) >= 4, "deve ter v\xE1rios especialistas de momentum ativos");
  assert((consensus.audit?.independentSupportCount ?? 99) <= 3, `conflu\xEAncia n\xE3o deve inflar por momentum (${consensus.audit?.independentSupportCount})`);
  assert(consensus.direction === "WAIT" || (consensus.audit?.independentSupportCount ?? 0) < 4, "n\xE3o deve virar sinal forte s\xF3 com momentum+trend");
});
test("19.4 playbook BREAKOUT n\xE3o ativa sem crit\xE9rios completos", () => {
  const candles = makeCandles(80, "up");
  const extraction = makeExtraction(candles);
  const specialists = [
    makeSpecialist({ id: "trend", name: "Trend", role: "t", direction: "CALL", technicalConfidence: 70 }),
    makeSpecialist({ id: "momentum", name: "Momentum", role: "m", direction: "CALL", technicalConfidence: 70 }),
    makeSpecialist({ id: "priceAction", name: "PA", role: "p", direction: "CALL", technicalConfidence: 65, meta: { patterns: [{ name: "Marubozu", direction: "CALL", confirmed: true }] } }),
    makeSpecialist({ id: "structure", name: "Structure", role: "s", direction: "CALL", technicalConfidence: 65, meta: { rangeDetected: false, structureLabel: "ALTA" } }),
    makeSpecialist({ id: "regime", name: "Regime", role: "r", direction: "CALL", technicalConfidence: 60, meta: { regimeLabel: "Tend\xEAncia", avoid: false, chopStrong: false, adx14: 28, efficiency: 0.45, alternations: 1 } })
  ];
  const consensus = buildConsensus({ extraction, specialists, candles, support: 99, resistance: 101 });
  const playbooks = consensus.audit?.playbooksDetected ?? [];
  assert(!playbooks.includes("BREAKOUT"), `BREAKOUT n\xE3o deveria ativar sem range pr\xE9vio: ${playbooks.join(",")}`);
});
test("19.5 R/R 1:0.05 n\xE3o gera CALL (bloqueado)", () => {
  const candles = makeCandles(80, "up");
  const extraction = makeExtraction(candles, { timeframe: "M1" });
  const last = candles[candles.length - 1].close;
  const support = last - 10;
  const resistance = last + 0.5;
  const specialists = [
    makeSpecialist({ id: "trend", name: "Trend", role: "t", direction: "CALL", technicalConfidence: 85 }),
    makeSpecialist({ id: "momentum", name: "Momentum", role: "m", direction: "CALL", technicalConfidence: 82 }),
    makeSpecialist({ id: "structure", name: "Structure", role: "s", direction: "CALL", technicalConfidence: 80 }),
    makeSpecialist({ id: "priceAction", name: "PA", role: "p", direction: "CALL", technicalConfidence: 80, meta: { patterns: [{ name: "Engolfo de alta", direction: "CALL", confirmed: true }] } }),
    makeSpecialist({ id: "bollinger", name: "BB", role: "b", direction: "CALL", technicalConfidence: 75 }),
    makeSpecialist({ id: "macd", name: "MACD", role: "macd", direction: "CALL", technicalConfidence: 78 }),
    makeSpecialist({ id: "stochastic", name: "Stoch", role: "st", direction: "CALL", technicalConfidence: 74 }),
    makeSpecialist({ id: "volumeFlow", name: "Flow", role: "f", direction: "CALL", technicalConfidence: 70 }),
    makeSpecialist({ id: "regime", name: "Regime", role: "r", direction: "CALL", technicalConfidence: 70, meta: { regimeLabel: "Tend\xEAncia", avoid: false, chopStrong: false, adx14: 30, efficiency: 0.6, alternations: 1 } }),
    makeSpecialist({ id: "nextCandle", name: "Next", role: "n", direction: "CALL", technicalConfidence: 75, meta: { nextCandleConfidence: 75, nextCandleBias: "CALL" } }),
    makeSpecialist({ id: "confirmation", name: "Confirmation", role: "c", direction: "WAIT", technicalConfidence: 70, meta: { verdict: "OK", confirmationScore: 70, confirmations: ["ok"], contradictions: [], riskFlags: [] } })
  ];
  const consensus = buildConsensus({ extraction, specialists, candles, support, resistance });
  assert(consensus.direction === "WAIT", `R/R ruim n\xE3o pode gerar CALL (recebeu ${consensus.direction})`);
  assert((consensus.rrRatio ?? 1) < 0.2, `RR deveria ser muito baixo, recebeu ${consensus.rrRatio}`);
  assert(consensus.blockReasons.some((r) => /R\/R/i.test(r)), "deve haver bloqueio por R/R");
});
test("19.6 redund\xE2ncia: muitos votos de momentum sem estrutura/regime n\xE3o inflam qualidade", () => {
  const candles = makeCandles(80, "up");
  const extraction = makeExtraction(candles);
  const specialists = [
    makeSpecialist({ id: "momentum", name: "Momentum", role: "m", direction: "CALL", technicalConfidence: 85 }),
    makeSpecialist({ id: "macd", name: "MACD", role: "macd", direction: "CALL", technicalConfidence: 85 }),
    makeSpecialist({ id: "stochastic", name: "Stoch", role: "st", direction: "CALL", technicalConfidence: 85 }),
    makeSpecialist({ id: "scalper", name: "Scalper", role: "sc", direction: "CALL", technicalConfidence: 85 }),
    makeSpecialist({ id: "advancedMomentum", name: "ADV", role: "adv", direction: "CALL", technicalConfidence: 85 }),
    // Sem estrutura / regime / PA / tendência
    makeSpecialist({ id: "trend", name: "Trend", role: "t", direction: "WAIT", technicalConfidence: 40 }),
    makeSpecialist({ id: "structure", name: "Structure", role: "s", direction: "WAIT", technicalConfidence: 40 }),
    makeSpecialist({ id: "priceAction", name: "PA", role: "p", direction: "WAIT", technicalConfidence: 40 }),
    makeSpecialist({ id: "regime", name: "Regime", role: "r", direction: "WAIT", technicalConfidence: 40, meta: { regimeLabel: "Transi\xE7\xE3o", avoid: false, chopStrong: false, adx14: 21, efficiency: 0.3, alternations: 2 } })
  ];
  const consensus = buildConsensus({ extraction, specialists, candles, support: 99, resistance: 101 });
  assert(consensus.direction === "WAIT" || consensus.setupQuality <= 60, `n\xE3o deve ficar forte s\xF3 com momentum redundante (dir=${consensus.direction}, q=${consensus.setupQuality})`);
  assert((consensus.audit?.independentSupportCount ?? 0) <= 2, `fam\xEDlias independentes deveriam ser baixas, recebeu ${consensus.audit?.independentSupportCount}`);
});
test("19.7 n\xE3o sugere hor\xE1rio exato e usa faixa dependente de TF", () => {
  const candles = makeCandles(80, "up");
  const extraction = makeExtraction(candles, { timeframe: "M1" });
  const specialists = [
    makeSpecialist({ id: "trend", name: "Trend", role: "t", direction: "CALL", technicalConfidence: 85, meta: { trendLabel: "Alta", ema20: 1, ema50: 0.5 } }),
    makeSpecialist({ id: "momentum", name: "Momentum", role: "m", direction: "CALL", technicalConfidence: 80, meta: { rsi14: 55, rsi14Prev: 50 } }),
    makeSpecialist({ id: "structure", name: "Structure", role: "s", direction: "CALL", technicalConfidence: 78 }),
    makeSpecialist({ id: "priceAction", name: "PA", role: "p", direction: "CALL", technicalConfidence: 78, meta: { patterns: [{ name: "Engolfo de alta", direction: "CALL", confirmed: true }] } }),
    makeSpecialist({ id: "bollinger", name: "BB", role: "b", direction: "CALL", technicalConfidence: 72, meta: { percentB: 0.6 } }),
    makeSpecialist({ id: "macd", name: "MACD", role: "macd", direction: "CALL", technicalConfidence: 76 }),
    makeSpecialist({ id: "volumeFlow", name: "Flow", role: "f", direction: "CALL", technicalConfidence: 70 }),
    makeSpecialist({ id: "regime", name: "Regime", role: "r", direction: "CALL", technicalConfidence: 70, meta: { regimeLabel: "Tend\xEAncia", avoid: false, chopStrong: false, adx14: 30, efficiency: 0.6, alternations: 1 } }),
    makeSpecialist({ id: "confirmation", name: "Confirmation", role: "c", direction: "WAIT", technicalConfidence: 70, meta: { verdict: "OK", confirmationScore: 75, confirmations: ["ok"], contradictions: [], riskFlags: [] } })
  ];
  const consensus = buildConsensus({ extraction, specialists, candles, support: candles[candles.length - 1].close - 2, resistance: candles[candles.length - 1].close + 3 });
  assert(consensus.entryTimeExact === null, "n\xE3o deve haver hor\xE1rio exato sem sincroniza\xE7\xE3o");
  assert(typeof consensus.entryWindow === "string" && consensus.entryWindow.toLowerCase().includes("fechamento"), "janela deve orientar aguardar fechamento do candle");
  if (consensus.expirationSuggestion) {
    assert(/faixa|candle|depende/i.test(consensus.expirationSuggestion), `expira\xE7\xE3o deve ser faixa/dependente do TF: ${consensus.expirationSuggestion}`);
  }
});
test("19.8 auditoria cont\xE9m fam\xEDlias, caps, bloqueios e motivo final", () => {
  const candles = makeCandles(80, "chop");
  const extraction = makeExtraction(candles);
  const specialists = [
    makeSpecialist({ id: "trend", name: "Trend", role: "t", direction: "CALL", technicalConfidence: 70 }),
    makeSpecialist({ id: "regime", name: "Regime", role: "r", direction: "WAIT", technicalConfidence: 70, meta: { regimeLabel: "Lateral/Choppy", avoid: true, chopStrong: true, adx14: 15, efficiency: 0.2, alternations: 4 } })
  ];
  const consensus = buildConsensus({ extraction, specialists, candles, support: 99, resistance: 101 });
  assert(!!consensus.audit, "audit deve existir");
  assert(Array.isArray(consensus.audit?.familyScores) && (consensus.audit?.familyScores.length ?? 0) === 8, "audit deve ter 8 fam\xEDlias");
  assert(Array.isArray(consensus.audit?.capsApplied), "audit deve ter capsApplied");
  assert(Array.isArray(consensus.audit?.blocks), "audit deve ter blocks");
  assert(typeof consensus.audit?.finalReason === "string" && (consensus.audit?.finalReason.length ?? 0) > 5, "audit deve ter motivo final");
  assert(typeof consensus.audit?.minFamiliesRequired === "number", "audit deve ter minFamiliesRequired");
});
test("19.9 modos conservador/moderado/agressivo geram thresholds diferentes", () => {
  const candles = makeCandles(80, "up");
  const extraction = makeExtraction(candles);
  const specialists = [
    makeSpecialist({ id: "trend", name: "Trend", role: "t", direction: "CALL", technicalConfidence: 72, meta: { trendLabel: "Alta", ema20: 1, ema50: 0.5 } }),
    makeSpecialist({ id: "momentum", name: "Momentum", role: "m", direction: "CALL", technicalConfidence: 68, meta: { rsi14: 56, rsi14Prev: 52 } }),
    makeSpecialist({ id: "macd", name: "MACD", role: "macd", direction: "CALL", technicalConfidence: 66 }),
    makeSpecialist({ id: "structure", name: "Structure", role: "s", direction: "CALL", technicalConfidence: 65 }),
    makeSpecialist({ id: "priceAction", name: "PA", role: "p", direction: "CALL", technicalConfidence: 64, meta: { patterns: [{ name: "Engolfo de alta", direction: "CALL", confirmed: true }] } }),
    makeSpecialist({ id: "regime", name: "Regime", role: "r", direction: "CALL", technicalConfidence: 60, meta: { regimeLabel: "Tend\xEAncia", avoid: false, chopStrong: false, adx14: 24, efficiency: 0.4, alternations: 1 } }),
    makeSpecialist({ id: "confirmation", name: "Confirmation", role: "c", direction: "WAIT", technicalConfidence: 65, meta: { verdict: "OK", confirmationScore: 68, confirmations: ["ok"], contradictions: [], riskFlags: [] } })
  ];
  const base = { extraction, specialists, candles, support: candles[candles.length - 1].close - 2, resistance: candles[candles.length - 1].close + 4 };
  const cons = buildConsensus({ ...base, riskProfile: "conservador" });
  const mod = buildConsensus({ ...base, riskProfile: "moderado" });
  const agr = buildConsensus({ ...base, riskProfile: "agressivo" });
  assert(cons.audit?.mode === "conservador", "modo conservador");
  assert(mod.audit?.mode === "moderado", "modo moderado");
  assert(agr.audit?.mode === "agressivo", "modo agressivo");
  assert((cons.audit?.minFamiliesRequired ?? 0) >= (mod.audit?.minFamiliesRequired ?? 0), "conservador deve exigir >= fam\xEDlias que moderado");
  assert((mod.audit?.minFamiliesRequired ?? 0) >= (agr.audit?.minFamiliesRequired ?? 0), "moderado deve exigir >= fam\xEDlias que agressivo");
  assert((cons.audit?.rrMin ?? 0) > (agr.audit?.rrMin ?? 0), "conservador deve exigir R/R maior que agressivo");
  assert(cons.audit?.minFamiliesRequired !== agr.audit?.minFamiliesRequired || cons.audit?.rrMin !== agr.audit?.rrMin || cons.audit?.mode !== agr.audit?.mode, "modos devem ser diferentes");
});
function makeSyntheticDataset(n = 200) {
  const up = makeCandles(220, "up");
  const down = makeCandles(220, "down");
  const up2 = makeCandles(220, "up");
  const down2 = makeCandles(220, "down");
  const ctx = { timeframe: "M1", marketType: "standard", asset: "TEST", regimeLabel: "TENDENCIA" };
  const upSamples = [...buildDatasetFromCandles(up, 3, ctx), ...buildDatasetFromCandles(up2, 3, ctx)];
  const downSamples = [...buildDatasetFromCandles(down, 3, ctx), ...buildDatasetFromCandles(down2, 3, ctx)];
  const mixed = [];
  const maxLen = Math.max(upSamples.length, downSamples.length);
  for (let i = 0; i < maxLen; i++) {
    if (upSamples[i]) mixed.push(upSamples[i]);
    if (downSamples[i]) mixed.push(downSamples[i]);
    if (mixed.length >= n) break;
  }
  return mixed.slice(0, n);
}
test("20.1 dataset tem metadados m\xEDnimos", () => {
  const candles = makeCandles(120, "up");
  const ds = buildDatasetFromCandles(candles, 3, { timeframe: "M5", marketType: "otc", asset: "EURUSD", regimeLabel: "TENDENCIA" });
  assert(ds.length > 10, "dataset deve ter amostras");
  const s = ds[0];
  assert(s.marketType === "otc", "marketType deve ser preservado");
  assert(s.timeframe === "M5", "timeframe deve ser preservado");
  assert(s.asset === "EURUSD", "asset deve ser preservado");
  assert(s.source === "real_ohlc", "source deve ser real_ohlc");
  assert(typeof s.regimeLabel === "string" && s.regimeLabel.length > 0, "regimeLabel deve existir");
  assert(s.featureSchema === "v2", "schema v2 deve estar marcado");
});
test("20.2 features versionadas v2 incluem campos do plano", () => {
  assert(FEATURE_NAMES_V2.length > 15, "v2 deve ter mais features que v1");
  const required = ["adx_norm", "atr_pct_norm", "efficiency_ratio", "dist_support_norm", "dist_resistance_norm", "rr_ratio_norm", "conflict_score", "confluence_family_score"];
  for (const name of required) {
    assert(FEATURE_NAMES_V2.includes(name), `feature ${name} deve existir no schema v2`);
  }
});
test("20.4/20.5 treino respeita crit\xE9rios m\xEDnimos e gera walk-forward", () => {
  const small = makeSyntheticDataset(40);
  const smallTrain = trainModelFromDataset(small);
  assert(smallTrain.model === null, "dataset pequeno n\xE3o deve treinar");
  assert(typeof smallTrain.error === "string" && smallTrain.error.includes("insuficiente"), "deve explicar insufici\xEAncia");
  const ds = makeSyntheticDataset(180);
  const trained = trainModelFromDataset(ds);
  assert(trained.model !== null, `modelo deveria treinar com dataset suficiente: ${trained.error ?? ""}`);
  assert((trained.model?.walkForward?.length ?? 0) >= 1, "deve gerar relat\xF3rio walk-forward");
  assert(trained.model?.metrics?.brierScore !== void 0, "deve calcular Brier no teste");
  assert(trained.model?.minCriteria?.passed === true, "crit\xE9rios m\xEDnimos devem passar");
});
test("20.3 calibra\xE7\xE3o Platt \xE9 registrada quando h\xE1 amostras suficientes", () => {
  const ds = makeSyntheticDataset(180);
  const trained = trainModelFromDataset(ds);
  assert(trained.model !== null, "modelo deve existir");
  assert(trained.model?.calibration !== void 0, "campo de calibra\xE7\xE3o deve existir");
  if (trained.model?.calibration) {
    assert(typeof trained.model.calibration.brierBefore === "number", "brierBefore deve existir");
    assert(typeof trained.model.calibration.brierAfter === "number", "brierAfter deve existir");
  }
});
test("20.6 drift alto bloqueia probabilidade", () => {
  const ds = makeSyntheticDataset(180);
  const trained = trainModelFromDataset(ds);
  assert(trained.model !== null, "modelo deve existir");
  const drifted = ds.slice(0, 40).map((s) => ({
    ...s,
    features: s.features.map((v, i) => i < 5 ? v + 10 : v)
    // desloca primeiras features
  }));
  const drift = detectDrift(trained.model, drifted);
  assert(drift.comparedSamples >= 20, "deve comparar amostras");
  assert(drift.score >= 0, "drift score deve existir");
  assert(["ok", "warning", "high", "insufficient"].includes(drift.status), "status de drift v\xE1lido");
});
test("20.7 export/import de bundle funciona", () => {
  clearModelAndDataset();
  const ds = makeSyntheticDataset(200);
  const trained = trainModelFromDataset(ds);
  assert(trained.model !== null, "modelo deve existir");
  saveModel(trained.model);
  const bundle = exportModelBundle(trained.model, ds.slice(0, 50));
  const parsed = JSON.parse(bundle);
  assert(parsed.kind === "nexus-ml-bundle", "bundle deve ter kind");
  assert(parsed.version === 2, "bundle deve ter vers\xE3o");
  assert(Array.isArray(parsed.dataset), "bundle deve ter dataset");
  assert(parsed.model?.version === 2, "modelo no bundle deve ter vers\xE3o");
  clearModelAndDataset();
  const imported = importModelBundle(bundle);
  assert(imported.ok === true, `import deve funcionar: ${imported.error ?? ""}`);
  assert((imported.datasetSize ?? 0) === 50, "deve importar dataset");
  const hasLocalStorage = typeof localStorage !== "undefined";
  if (hasLocalStorage) {
    const loaded = loadModel();
    assert(!!loaded, "modelo deve ser restaurado");
    assert(loaded?.version === 2, "modelo restaurado deve manter vers\xE3o");
  } else {
    assert(imported.model?.version === 2, "modelo importado deve manter vers\xE3o no retorno");
    const bundle2 = exportModelBundle(imported.model, parsed.dataset);
    const parsed2 = JSON.parse(bundle2);
    assert(parsed2.model?.version === 2, "round-trip deve preservar modelo");
    assert(parsed2.dataset?.length === 50, "round-trip deve preservar dataset");
  }
});
test("20.8 analyzeML retorna contribui\xE7\xF5es das features quando modelo est\xE1 pronto", () => {
  let model = loadModel();
  if (!model) {
    const ds = makeSyntheticDataset(200);
    const trained = trainModelFromDataset(ds);
    assert(trained.model !== null, "modelo deve existir");
    saveModel(trained.model);
    model = trained.model;
  }
  const candles = makeCandles(120, "up");
  const result = analyzeML(candles, { timeframe: "M1", marketType: "standard", asset: "TEST", regimeLabel: "TENDENCIA", adx14: 28, atrPct: 0.6, efficiencyRatio: 0.5, support: 90, resistance: 120, rrRatio: 2, conflictScore: 0.1, confluenceFamilyScore: 0.5 });
  assert(result.id === "ml", "id ml");
  assert(Array.isArray(result.evidences) && result.evidences.length > 0, "deve ter evid\xEAncias");
  const hasContribution = result.evidences.some((e) => /Contribuição/i.test(e.label)) || !!result.meta?.topContributions;
  assert(hasContribution, "deve expor contribui\xE7\xE3o das features no diagn\xF3stico");
});
test("20.9 sele\xE7\xE3o de modelo compara baseline vs ensemble (mecanismo)", () => {
  const ds = makeSyntheticDataset(180);
  const trained = trainModelFromDataset(ds);
  assert(trained.model !== null, "modelo deve existir");
  assert(["logistic_regression", "bagged_logistic_ensemble"].includes(String(trained.model?.type)), "tipo de modelo deve ser conhecido");
  assert(typeof trained.model?.selectedBy === "string" && (trained.model?.selectedBy.length ?? 0) > 10, "deve registrar crit\xE9rio de sele\xE7\xE3o");
});
console.log("\nAll part 6 tests passed.");
