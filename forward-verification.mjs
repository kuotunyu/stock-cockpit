import { CORPORATE_ACTION_RATIO_TOLERANCE } from "./price-adjustments.mjs";
// 前向驗證只處理輸入資料與呼叫端提供的草稿，不開啟網路、不寫檔。
import {
  packCaptureOutcomes, readCaptureOutcomes, packCaptureCandidates, hasCaptureCandidates,
  packPublicationSignals, unpackPublicationView,
} from "./verification-evidence.mjs";
import {
  toTaipeiCompactDate, toCompactDate, compactToIsoDate, addDaysCompact,
} from "./date-utils.mjs";
import {
  stableJson,
} from "./stable-json.mjs";
import {
  OVERNIGHT_FORMULA_VERSION, overnightSnapshotFormulaVersion, verificationIdentity,
  verificationModelKey, priceVerificationIdentity, currentVerificationIdentity,
  issuedVerificationIdentity, isHoldingIdentity, knownPriceCost, isCanonicalVerificationScope,
  verificationPublicationKey, verificationInputContent, verificationScanAccounting,
  isVerificationComplete, publicationKind,
} from "./verification-policy.mjs";
import {
  createHash,
} from "node:crypto";
import {
  netReturnPct, applyCostScenario, calculateNetR, cloneJson, datedMetric, classifyCohort,
  overnightMetricCoverage, aggregateOvernightRecords, holdingOutcomeCoverage,
  createHypotheticalHoldingPosition, modelHoldingOutcome, regimeBucket, regimeStamp, roundTo,
  isLimitDownLockedBar, stockTickSize, median,
} from "./verification-metrics.mjs";
import {
  isValidCompactCalendarDate, unique, compactDaysDiff, CALENDAR_EVIDENCE_POLICY_VERSION,
  officialSessionCandidates, resolveNextTradingDate, officialCalendarCoversInterval, HEURISTIC_MAX_GAP_DAYS,
} from "./verification-calendar.mjs";

// 下界已到開盤才算遲發，僅上界跨過開盤時保留不確定性。
export function publicationTiming(capture, entryDate) {
  const openAt = entryDate ? Date.parse(compactToIsoDate(entryDate) + "T09:00:00+08:00") : NaN;
  if (!Number.isFinite(openAt)) return "timing-uncertain";
  if (Date.parse(capture.publicationStartedAt) >= openAt) return "late-publication";
  return Date.parse(capture.availableConfirmedAt) < openAt ? "available-before-open" : "timing-uncertain";
}

// 由服務傳入公司行動證據查詢和快取失效通知，測試可指定固定的發布時鐘。
export function createForwardVerification({
  corporateActionHistoryForCode, twseHoldingDateCovered, corporateActionResultMonthCovered,
  corporateActionResultRatio, holdingActionEvidence,
  invalidateSwingVerifySummaryCache,
  nowIso = () => new Date().toISOString(),
}) {
  function migrateVerificationMetadata(input) {
    const db = cloneJson(input);
    for (const item of [...(db.signalSnapshots || []), ...Object.values(db.swingVerification || {}).flat()]) {
      item.identity = verificationIdentity(item);
      // 舊 observed 的原始證據不改寫；讀取時由 verificationIdentity 明示 unknown。
    }
    return db;
  }

  function sourceTimesFor(reference) {
    return Object.fromEntries(Object.entries(reference.markets || {}).map(([market, value]) => [market, {
      sourceAsOf: value.asOf || null, precision: value.asOf ? 'date' : 'unknown', observedAt: value.fetchedAt || null,
    }]));
  }

  // 在 preselection 當下固定來源、原價與順位，不能從非同步完成次序或顯示榜單重建。
  function freezeVerificationCandidates(candidates, reference) {
    return candidates.map((quote, index) => Object.freeze({
      code: quote.code, exchange: quote.exchange, candidateRank: index + 1,
      price: Number.isFinite(quote.price) ? quote.price : null,
      source: quote.source || null, sourceAsOf: quote.asOf || null,
      observedAt: reference.markets?.[quote.exchange === 'TWSE' ? 'twse' : 'tpex']?.fetchedAt || null,
    }));
  }

  function buildCaptureManifest({ capture, body }) {
    const candidates = cloneJson(body.candidatePool || null);
    const outcomes = cloneJson(body.inputEvidence || []);
    const { terminal, marketsComplete, allFailed } = verificationScanAccounting(body, capture.tradeDate);
    const complete = capture.complete && terminal && marketsComplete && !allFailed;
    // outcomes 與 candidates 直接以 packed 形式存（deflate＋sha256）：讀取走 readCaptureOutcomes／readCaptureCandidates。
    return packCaptureCandidates(packCaptureOutcomes({
      manifestVersion: 1, captureId: capture.captureId, strategy: capture.strategy, tradeDate: capture.tradeDate,
      kind: capture.kind, identity: cloneJson(capture.identity), revision: capture.revision,
      requestScope: cloneJson(capture.requestScope), canonical: isCanonicalVerificationScope(capture.strategy, capture.requestScope),
      inputFingerprint: capture.inputFingerprint, capturedAt: body.generatedAt || null,
      publicationStartedAt: capture.publicationStartedAt, publishedAt: capture.publishedAt,
      sourceTimes: cloneJson(capture.sourceTimes), coverage: cloneJson(capture.coverage), scanQuality: cloneJson(capture.scanQuality),
      status: allFailed ? 'failed' : complete ? (capture.signals.length ? 'complete' : 'complete-zero') : 'incomplete',
      fullRecord: complete, degraded: capture.degraded, candidates, outcomes,
      populationModels: (capture.strategy === 'swing' ? [false, true] : [false]).map(nextOpen => {
        const identity = issuedVerificationIdentity(capture, nextOpen);
        return { identity, modelKey: verificationModelKey(identity), ...(nextOpen ? { resultBasis: 'original-close-observation-exit-and-window' } : {}) };
      }),
      missingReasons: [...(!candidates ? ['candidate-pool-not-recorded'] : []), ...(!terminal ? ['terminal-accounting-incomplete'] : []), ...(!marketsComplete ? ['market-dates-incomplete'] : [])],
      // 訊號與驗證單分層：即使鎖死無法建立驗證單，issued identity 仍先保留。
      issued: capture.kind === 'formal' && complete ? [...new Map(capture.signals.map(signal => [signal.signalId, {
        signalId: signal.signalId, code: signal.code, exchange: signal.exchange || null,
        scenario: signal.group || signal.scenario?.key || 'unknown', fillRisk: signal.fillRisk || null,
      }])).values()] : [],
    }));
  }

  // 固定期間候選池是獨立價格觀察，不能借用提前退出或含息現金模型。
  function fixedBenchmarkSpec(strategy) {
    return { version: 'frozen-pool-fixed-price-v1', strategy,
      horizon: strategy === 'swing' ? 'next-open-to-session-15-close' : 'signal-close-to-next-close',
      sessions: strategy === 'swing' ? 15 : 1, entryField: strategy === 'swing' ? 'open' : 'close',
      returnBasis: 'adjusted-reference-price', costModelVersion: 'flat-round-trip-0.471pct-v1', costPct: 0.471,
      weighting: 'equal-weight-frozen-pool-by-exchange', poolPolicy: 'complete-exchange-pool-only',
      priceSourceVersion: 'official-stock-month-v1', adjustmentVersion: 'official-reference-ratio-v1',
      calendarVersion: 'TWSE-FMTQIK-official-monthly-sessions-v2', timingPolicy: 'price-observation-with-publication-disclosure-v1' };
  }

  function benchmarkModelKey(capture, spec = fixedBenchmarkSpec(capture.strategy)) {
    return stableJson({ captureIdentity: verificationIdentity(capture), benchmarkSpec: spec });
  }

  function benchmarkPeriod(capture, calendar, spec) {
    const signalDate = toCompactDate(capture.tradeDate || '');
    if (!isValidCompactCalendarDate(signalDate) || !calendar?.tradingDays?.includes(signalDate)) return null;
    const days = unique(calendar?.tradingDays || []).filter(day => day > signalDate).sort();
    const exitDate = days[spec.sessions - 1];
    if (!exitDate || !calendar.through || exitDate > calendar.through) return null;
    // 跨月前置月份必須涵蓋月底，不能把缺少紀錄的日期當作休市。
    if (!officialCalendarCoversInterval(calendar, signalDate, exitDate)) return null;
    return { entryDate: capture.strategy === 'swing' ? days[0] : signalDate, exitDate };
  }

  function buildFixedHorizonObservation({ capture, candidate, rows = [], calendar, benchmarkSpec, actionResults = {} }) {
    const spec = benchmarkSpec || fixedBenchmarkSpec(capture.strategy);
    const period = benchmarkPeriod(capture, calendar, spec);
    const result = { captureId: capture.captureId, inputFingerprint: capture.inputFingerprint,
      modelKey: benchmarkModelKey(capture,spec), code: candidate.code, exchange: candidate.exchange,
      horizon: spec.horizon, returnBasis: spec.returnBasis, period, status: 'unavailable', returnPct: null, missingReasons: [], evidence: null };
    const missing = reason => ({ ...result, missingReasons: [reason] });
    if (stableJson(spec) !== stableJson(fixedBenchmarkSpec(capture.strategy))) return missing('benchmark-model-unsupported');
    if (!period) return missing('official-session-horizon-unavailable');
    const expectedSource = candidate.exchange === 'TWSE' ? 'TWSE STOCK_DAY' : candidate.exchange === 'TPEx' ? 'TPEx tradingStock' : null;
    if (!expectedSource) return missing('market-unknown');
    const dates = unique([period.entryDate, ...(calendar.tradingDays || []).filter(day => day > period.entryDate && day <= period.exitDate)]).sort();
    const byDate = new Map();
    for (const row of rows) {
      const date = toCompactDate(row.date || '');
      if (!dates.includes(date)) continue;
      if (byDate.has(date)) return missing('duplicate-price-date');
      if (row.code !== candidate.code || row.exchange !== candidate.exchange || row.source !== expectedSource || row.priceCoordinate === 'adjusted') return missing('price-source-or-coordinate-mismatch');
      if (!Number.isFinite(row.close) || row.close <= 0 || !Number.isFinite(Date.parse(row.observedAt))
        || Date.parse(row.observedAt) < Date.parse(`${compactToIsoDate(date)}T13:35:00+08:00`)) return missing('official-price-evidence-missing');
      byDate.set(date,row);
    }
    if (dates.some(date => !byDate.has(date))) return missing('official-session-price-missing');
    const entry = byDate.get(period.entryDate), exit = byDate.get(period.exitDate);
    const entryPrice = entry[spec.entryField];
    if (!(Number.isFinite(entryPrice) && entryPrice > 0)) return missing('entry-price-missing');
    if (capture.strategy === 'overnight') {
      if (candidate.source !== candidate.exchange + ' OpenAPI' || toCompactDate(candidate.sourceAsOf || '') !== period.entryDate
        || !(Number.isFinite(candidate.price) && candidate.price > 0)) return missing('frozen-official-close-unproven');
      if (candidate.price !== entryPrice) return missing('frozen-close-source-revision-mismatch');
    }
    let adjustedEntryPrice = entryPrice;
    const adjustments = [];
    for (let index = 1; index < dates.length; index++) {
      const date = dates[index], row = byDate.get(date), prior = byDate.get(dates[index-1]);
      const action = candidate.exchange === 'TWSE' ? actionResults[date] : null;
      let ratio;
      if (action && Number.isFinite(action.preClose) && action.preClose > 0 && Number.isFinite(action.referencePrice) && action.referencePrice > 0) {
        if (action.preClose !== prior.close) return missing('official-action-price-revision-mismatch');
        ratio = action.referencePrice / action.preClose;
      }
      else if (row.exchangeCorporateActionMark) return missing('official-action-ratio-missing');
      else {
        const quantified = swingVerificationActionRatio(row,{price:prior.close},{adjacent:true});
        if (!quantified.quantified) return missing('official-action-ratio-missing');
        ratio = quantified.ratio ?? 1;
      }
      adjustedEntryPrice *= ratio;
      if (ratio !== 1) adjustments.push({date,ratio,source:action ? 'TWSE-TWT49U' : expectedSource, ...(action ? {input:cloneJson(action)} : {previousClose:prior.close,exchangePreviousClose:row.exchangePreviousClose})});
    }
    const value = (exit.close / adjustedEntryPrice - 1) * 100 - spec.costPct;
    if (!Number.isFinite(value)) return missing('fixed-return-not-finite');
    const timing = capture.strategy !== 'swing' ? 'close-observation-not-executable'
      : publicationTiming(capture, period.entryDate);
    return { ...result, status:'complete', returnPct:value,
      evidence:{entry:{date:period.entryDate,price:entryPrice,source:entry.source,observedAt:entry.observedAt},
        exit:{date:period.exitDate,price:exit.close,source:exit.source,observedAt:exit.observedAt}, adjustedEntryPrice,
        rows:dates.map(date=>cloneJson(byDate.get(date))), adjustments, calendar:cloneJson(calendar), timing,
        publicationStartedAt:capture.publicationStartedAt || null, availableConfirmedAt:capture.availableConfirmedAt || null,
        frozenCandidate:cloneJson(candidate),costPct:spec.costPct} };
  }

  function buildMatchedBenchmark({ capture, observations = [], benchmarkSpec }) {
    const spec = benchmarkSpec || fixedBenchmarkSpec(capture.strategy), modelKey = benchmarkModelKey(capture,spec);
    const poolCoverage = {}, paired = [], missingReasons = {};
    const note = reason => { missingReasons[reason] = (missingReasons[reason] || 0) + 1; };
    const valid = row => row?.status === 'complete' && Number.isFinite(row.returnPct) && row.modelKey === modelKey
      && row.captureId === capture.captureId && row.inputFingerprint === capture.inputFingerprint
      && row.horizon === spec.horizon && row.returnBasis === spec.returnBasis;
    for (const exchange of unique((capture.candidates || []).map(item=>item.exchange))) {
      const candidates = capture.candidates.filter(item=>item.exchange === exchange);
      const values = candidates.map(candidate=>observations.find(row=>row.code === candidate.code && row.exchange === exchange && valid(row)));
      const period = values.find(Boolean)?.period;
      const samePeriod = values.filter(row=>row && period && stableJson(row.period) === stableJson(period));
      const complete = candidates.length > 0 && samePeriod.length === candidates.length;
      poolCoverage[exchange] = { eligibleCount:candidates.length,validCount:samePeriod.length,status:complete?'complete':'unavailable',
        benchmarkMean:complete ? samePeriod.reduce((sum,row)=>sum+row.returnPct,0)/candidates.length : null,period:period || null,
        missingReasons:candidates.flatMap((candidate,i)=>values[i] ? (samePeriod.includes(values[i]) ? [] : ['period-mismatch'])
          : observations.find(row=>row.code===candidate.code && row.exchange===exchange)?.missingReasons || ['price-evidence-missing']) };
    }
    const issued = [...new Map((capture.issued || []).map(row=>[row.signalId,row])).values()];
    for (const signal of issued) {
      const pool = poolCoverage[signal.exchange];
      const selected = observations.find(row=>row.code === signal.code && row.exchange === signal.exchange && valid(row));
      if (!pool || pool.status !== 'complete') { note('pool-incomplete'); continue; }
      if (!selected || !capture.candidates.some(c=>c.code===signal.code && c.exchange===signal.exchange)) { note('selected-price-missing');continue; }
      if (stableJson(selected.period) !== stableJson(pool.period)) {note('period-mismatch');continue;}
      paired.push({ signalId:signal.signalId,code:signal.code,exchange:signal.exchange,scenario:signal.scenario || 'unknown',
        strategyReturn:selected.returnPct,benchmarkReturn:pool.benchmarkMean,timing:selected.evidence?.timing || 'timing-unknown' });
    }
    const mean = field => paired.length ? paired.reduce((sum,row)=>sum+row[field],0)/paired.length : null;
    return {modelKey,horizon:spec.horizon,returnBasis:spec.returnBasis,benchmarkSpec:spec,
      captureId:capture.captureId,tradeDate:capture.tradeDate,inputFingerprint:capture.inputFingerprint,captureIdentity:verificationIdentity(capture),
      countGrain:'issued-signal',includesSelected:true,pairedCount:paired.length,eligibleCount:issued.length,
      missingReasons,poolCoverage,paired, strategyMean:mean('strategyReturn'),benchmarkMean:mean('benchmarkReturn'),
      meanDifference:paired.length ? mean('strategyReturn')-mean('benchmarkReturn') : null};
  }

  function authoritativeBenchmarkCaptures(db, strategy = null) {
    const ids = new Set(Object.values(db.verificationPublications?.current || {}));
    return Object.values(db.verificationCaptures || {}).filter(c => ids.has(c.captureId) && c.fullRecord && c.kind === 'formal'
      && c.canonical && hasCaptureCandidates(c) && (!strategy || c.strategy === strategy))
      .map(c => ({ ...c, publicationStartedAt:db.verificationPublications.captures?.[c.captureId]?.publicationStartedAt || c.publicationStartedAt,
        availableConfirmedAt:db.verificationPublications.captures?.[c.captureId]?.availableConfirmedAt || null }))
      .sort((a,b)=>String(a.tradeDate).localeCompare(String(b.tradeDate)) || a.captureId.localeCompare(b.captureId));
  }

  function benchmarkMemoKey(capture, spec = fixedBenchmarkSpec(capture.strategy)) {
    return createHash('sha256').update(stableJson({captureId:capture.captureId,inputFingerprint:capture.inputFingerprint,modelKey:benchmarkModelKey(capture,spec)})).digest('hex');
  }

  function summarizeVerificationBenchmarks(db,strategy,{asOf=toTaipeiCompactDate()}={}) {
    const through=toCompactDate(asOf || '');
    const cutoff=strategy==='swing'?addDaysCompact(through,-90):null;
    const available=authoritativeBenchmarkCaptures(db,strategy).filter(c=>toCompactDate(c.tradeDate || '')<=through);
    const inRange=available.filter(c=>!cutoff || toCompactDate(c.tradeDate || '')>=cutoff);
    const selected=inRange.slice(-260);
    const window={policy:strategy==='swing'?'last-90-calendar-days-latest-260-formal-captures-v1':'latest-260-formal-captures-v1',
      allModels:true,asOf:compactToIsoDate(through),limit:260,lookbackCalendarDays:strategy==='swing'?90:null,
      requestedFromDate:cutoff?compactToIsoDate(cutoff):null,
      fromDate:selected.length?compactToIsoDate(toCompactDate(selected[0].tradeDate)):null,
      throughDate:selected.length?compactToIsoDate(toCompactDate(selected.at(-1).tradeDate)):null,
      availableCaptures:available.length,inRangeCaptures:inRange.length,includedCaptures:selected.length,hasOlder:available.length>selected.length};
    const cohorts=selected.map(capture=>{
      const memo=db.verificationBenchmarks?.memos?.[benchmarkMemoKey(capture)];
      const result=memo?.result || buildMatchedBenchmark({capture,observations:[]});
      return {...result,status:memo?.status || 'pending',reason:memo?.reason || null,cursor:memo?.cursor || 0,
        completedAt:memo?.completedAt || null,updatedAt:memo?.updatedAt || null,retryAt:memo?.retryAt || null};
    });
    const groups=new Map();
    for(const cohort of cohorts) {
      if(!groups.has(cohort.modelKey))groups.set(cohort.modelKey,{modelKey:cohort.modelKey,benchmarkSpec:cohort.benchmarkSpec,captureIdentity:cohort.captureIdentity,
        horizon:cohort.horizon,returnBasis:cohort.returnBasis,countGrain:'issued-signal',eligibleCount:0,pairedCount:0,signalDates:[],pairedDates:[],missingReasons:{},paired:[]});
      const group=groups.get(cohort.modelKey);group.eligibleCount+=cohort.eligibleCount;group.pairedCount+=cohort.pairedCount;
      if(cohort.eligibleCount)group.signalDates.push(cohort.tradeDate);if(cohort.pairedCount)group.pairedDates.push(cohort.tradeDate);
      group.paired.push(...cohort.paired);
      for(const [reason,count]of Object.entries(cohort.missingReasons))group.missingReasons[reason]=(group.missingReasons[reason]||0)+count;
    }
    const models=[...groups.values()].map(({paired,signalDates,pairedDates,...group})=>({...group,
      eligibleDays:unique(signalDates).length,pairedDays:unique(pairedDates).length,
      strategyMean:paired.length?paired.reduce((s,r)=>s+r.strategyReturn,0)/paired.length:null,
      benchmarkMean:paired.length?paired.reduce((s,r)=>s+r.benchmarkReturn,0)/paired.length:null,
      meanDifference:paired.length?paired.reduce((s,r)=>s+r.strategyReturn-r.benchmarkReturn,0)/paired.length:null}));
    return {models,cohorts,window,countGrain:'issued-signal',includesSelected:true,poolPolicy:'complete-exchange-pool-only',
      reason:cohorts.length?null:available.length?'outside-display-window':'frozen-candidate-pool-not-recorded'};
  }

  function summarizeCaptureCoverage(manifests, expectedDates = [], { fromDate = '', asOf = '' } = {}) {
    const canonical = manifests.filter(item => item.canonical);
    const fullRecordStartDate = canonical.filter(item => item.fullRecord && item.kind === 'formal').map(item => item.tradeDate).sort()[0] || null;
    const dates = unique([...expectedDates.map(day => compactToIsoDate(toCompactDate(day))),
      ...canonical.filter(item => item.kind === 'formal' || item.status === 'not-captured').map(item => item.tradeDate)])
      .filter(day => fullRecordStartDate && day >= fullRecordStartDate && (!fromDate || toCompactDate(day) >= toCompactDate(fromDate))
        && (!asOf || toCompactDate(day) <= toCompactDate(asOf))).sort();
    const days = dates.map(tradeDate => {
      const matches = canonical.filter(item => item.tradeDate === tradeDate);
      const item = matches.find(m => m.kind === 'formal') || matches.filter(m => m.status !== 'not-captured')
        .sort(compareVerificationAttempts)[0] || matches[0];
      return { tradeDate, status: item?.status || 'not-captured', captureId: item?.captureId || null,
        capturedAt: item?.capturedAt || null, discoveredAt: item?.discoveredAt || null, degraded: item?.degraded || false };
    });
    const completeCount = days.filter(day => ['complete', 'complete-zero'].includes(day.status)).length;
    return { fullRecordStartDate, expectedCount: dates.length, completeCount,
      coverageRate: dates.length ? roundTo(completeCount / dates.length * 100) : null,
      days, attempts: canonical.filter(item => item.kind !== 'formal' && item.status !== 'not-captured')
        .map(item => ({ tradeDate: item.tradeDate, status: item.status, capturedAt: item.capturedAt || null, captureId: item.captureId || null })),
      reason: fullRecordStartDate ? null : 'full-record-not-started' };
  }

  function recordCaptureGaps(db, strategy, expectedDates, discoveredAt = nowIso()) {
    const manifests = Object.values(db.verificationCaptures || {}).filter(item => item.strategy === strategy);
    const start = summarizeCaptureCoverage(manifests).fullRecordStartDate;
    if (!start) return false;
    let changed = false;
    for (const value of expectedDates) {
      const tradeDate = compactToIsoDate(toCompactDate(value));
      if (tradeDate < start || manifests.some(item => item.canonical && item.tradeDate === tradeDate)) continue;
      // T03已有發布但欠完整manifest，不能說當日沒採集，也不能補建舊候選池。
      if (Object.values(db.verificationPublications?.captures || {}).some(item => item.strategy === strategy && item.tradeDate === tradeDate && item.kind === 'formal')) continue;
      const key = `not-captured:${strategy}:${tradeDate}`;
      if (db.verificationCaptures[key]) continue;
      db.verificationCaptures[key] = { captureId: null, strategy, tradeDate, status: 'not-captured',
        canonical: true, fullRecord: false, capturedAt: null, discoveredAt, revision: 0 };
      changed = true;
    }
    return changed;
  }

  function compareVerificationAttempts(a, b) {
    return (b.lastAttemptSequence || 0) - (a.lastAttemptSequence || 0)
      || String(b.lastAttemptedAt || b.capturedAt || '').localeCompare(String(a.lastAttemptedAt || a.capturedAt || ''))
      || (b.revision || 0) - (a.revision || 0);
  }

  // 嘗試順序與不可變採集輸入分開；內容去重不能抹掉 failed→incomplete→failed 的最後一次結果。
  function markVerificationAttempt(db, manifest, attemptedAt = nowIso()) {
    const sequence = Object.values(db.verificationCaptures || {})
      .filter(item => item.strategy === manifest.strategy && item.tradeDate === manifest.tradeDate)
      .reduce((max, item) => Math.max(max, item.lastAttemptSequence || 0), 0) + 1;
    manifest.lastAttemptedAt = attemptedAt;
    manifest.lastAttemptSequence = sequence;
  }

  function recordCaptureAttempt(db, strategy, day, { status, reason, stage = 'capture', coverage = null, attemptedAt = nowIso() }) {
    const tradeDate = compactToIsoDate(toCompactDate(day));
    const attemptId = createHash('sha256').update(stableJson({ strategy, tradeDate, stage, status, reason, coverage: verificationInputContent(coverage) })).digest('hex');
    db.verificationCaptures ||= {};
    db.verificationCaptures[attemptId] ||= { attemptId, captureId: null, strategy, tradeDate, stage, status, reason, coverage: cloneJson(coverage),
      canonical: stage === 'capture' && ['overnight','swing'].includes(strategy), fullRecord: false, capturedAt: attemptedAt, revision: 0 };
    markVerificationAttempt(db, db.verificationCaptures[attemptId], attemptedAt);
    return true;
  }

  // 只投影同一份已提交DB；沒有另一套狀態寫入器，時間補證與T02補驗不會互相覆蓋。
  function summarizeVerificationPopulation(db, strategy, { asOf = toTaipeiCompactDate(), fromDate = '' } = {}) {
    const models = new Map();
    const manifests = Object.values(db.verificationCaptures || {}).filter(m => m.strategy === strategy && m.kind === 'formal' && m.fullRecord
      && (!fromDate || toCompactDate(m.tradeDate) >= toCompactDate(fromDate)) && toCompactDate(m.tradeDate) <= toCompactDate(asOf));
    for (const manifest of manifests) {
      const capture = db.verificationPublications?.captures?.[manifest.captureId];
      if (!capture || db.verificationPublications.current[capture.publicationKey] !== capture.captureId) continue;
      for (const declaration of manifest.populationModels || []) {
        const { identity, modelKey } = declaration;
        const nextOpen = identity.entryModel === 'next-open-price-observation';
        if (!models.has(modelKey)) models.set(modelKey, { modelKey, identity, issued: 0, noEntry: 0, pending: 0, resolved: 0, unresolved: 0, rows: [],
          ...(declaration.resultBasis ? { resultBasis: declaration.resultBasis } : {}) });
        const model = models.get(modelKey);
        for (const issued of manifest.issued) {
          if (model.rows.some(row => row.signalId === issued.signalId)) continue;
          const entry = strategy === 'swing' ? (db.swingVerification?.[toCompactDate(capture.tradeDate)] || []).find(e => e.signalId === issued.signalId && e.captureId === capture.captureId) : null;
          const snapshot = strategy === 'overnight' ? (db.signalSnapshots || []).find(s => s.captureId === capture.captureId) : null;
          const observation = snapshot ? storedObservationFor(snapshot) : null;
          let status = 'pending'; let reason = 'verification-evidence-pending';
          if (issued.fillRisk === 'limit-up-locked') { status = 'noEntry'; reason = 'limit-up-locked'; }
          else if (nextOpen) {
            const timing = publicationTiming(capture, entry?.firstObservationDate);
            if (timing === 'late-publication') { status = 'noEntry'; reason = timing; }
            else if (timing === 'timing-uncertain') reason = timing;
            else if (entry.nextOpenSkipped === 'gap') { status = 'noEntry'; reason = 'gap'; }
            else if (!(Number.isFinite(entry.nextOpen) && entry.nextOpen > 0)) reason = 'next-open-price-missing';
            else if (entry.status === 'unresolved') { status = 'unresolved'; reason = entry.unresolvedReason || 'administratively-closed'; }
            else if (['win','loss','expired'].includes(entry.status) && Number.isFinite(entry.resultPctNextOpen)) { status = 'resolved'; reason = null; }
            else reason = entry.evaluationUnavailable?.reason || entry.verificationRetry?.reason || (entry.dataGap ? 'data-gap' : entry.corporateActionPending ? 'corporate-action-pending' : 'observing');
          } else if (entry) {
            if (entry.status === 'unresolved') { status = 'unresolved'; reason = entry.unresolvedReason || 'administratively-closed'; }
            else if (['win','loss','expired'].includes(entry.status) && Number.isFinite(entry.resultPct)) { status = 'resolved'; reason = null; }
            else reason = entry.evaluationUnavailable?.reason || entry.verificationRetry?.reason || (entry.dataGap ? 'data-gap' : entry.corporateActionPending ? 'corporate-action-pending' : 'observing');
          } else if (observation?.rows?.some(row => row.code === issued.code && row.verified) && observation.complete && observation.status === 'final') { status = 'resolved'; reason = null; }
          model.issued++; model[status]++;
          model.rows.push({ ...issued, captureId: capture.captureId, tradeDate: capture.tradeDate, status, reason,
            stalled: status === 'pending' && Boolean(entry && isStalledVerificationEntry(entry, toCompactDate(asOf))),
            dataGap: status === 'pending' ? entry?.dataGap || null : null,
            ...(nextOpen ? { priceObservation: { value: Number.isFinite(entry?.resultPctNextOpen) ? entry.resultPctNextOpen : null,
              reason: Number.isFinite(entry?.resultPctNextOpen) ? null : 'price-observation-pending' } } : {}) });
        }
      }
    }
    const legacy = strategy === 'swing' ? Object.values(db.swingVerification || {}).flat() : db.signalSnapshots || [];
    return { models: [...models.values()], legacy: { samples: legacy.filter(item => !db.verificationCaptures?.[item.captureId]?.fullRecord).length,
      reason: 'issued-and-no-entry-not-recorded' } };
  }

  function swingMetricCoverage(rows, identity) {
    const knownCost = knownPriceCost(identity), holding = isHoldingIdentity(identity);
    const gross = row => row.status !== 'resolved' ? null : holding ? row.holdingOutcome?.evidence?.grossHoldingReturnPct ?? null : Number.isFinite(row.resultPct) ? row.resultPct : null;
    const net = row => row.status !== 'resolved' ? null : holding ? row.holdingOutcome?.holdingReturnPct ?? null : knownCost ? netReturnPct(gross(row)) : null;
    return Object.fromEntries(Object.entries({ avgResultPct: gross, avgResultPctNet: net,
      netProfitRate: row => holding ? (row.status === 'resolved' && Number.isFinite(row.holdingOutcome?.netPnl) ? (row.holdingOutcome.netPnl > 0 ? 100 : 0) : null) : Number.isFinite(net(row)) ? (net(row) > 0 ? 100 : 0) : null,
      targetHitRate: row => row.status === 'resolved' && ['win','loss','expired'].includes(row.exitReason) ? (row.exitReason === 'win' ? 100 : 0) : null,
      avgDaysHeld: row => row.status === 'resolved' && Number.isFinite(row.daysHeld) ? row.daysHeld : null,
    }).map(([key, read]) => [key, datedMetric(rows, read)]));
  }

  // 只投影已保存的現金證據，不改成交價、退出規則、成本身份或原始部位。
  function verificationCostRisk(rows, identity, readOutcome, readRisk) {
    const supported = isHoldingIdentity(identity) && identity.costModelVersion === 'initial-notional-flat-0.471pct-v1'
      && identity.entryModel === 'signal-close-observation' && identity.snapshotSchemaVersion === 2
      && ['swing-hypothetical-holding-v1','overnight-hypothetical-holding-v1'].includes(identity.evaluationVersion);
    const evidence = rows.map(row => {
      const outcome = readOutcome(row);
      const reason = !supported ? 'cash-model-not-established' : row.status !== 'resolved' ? 'outcome-not-resolved'
        : outcome?.status !== 'complete' || !Number.isFinite(outcome?.netPnl) ? 'complete-net-pnl-missing' : null;
      const initialRiskCash = readRisk(row);
      return { ...row, outcome, reason, initialRiskCash,
        baseReturnPct: reason ? null : Number.isFinite(outcome.holdingReturnPct) ? outcome.holdingReturnPct : null,
        netR: reason ? null : calculateNetR({ netPnl: outcome.netPnl, initialRiskCash }) };
    });
    const missingReasons = readReason => Object.fromEntries(unique(evidence.map(readReason).filter(Boolean))
      .map(reason => [reason, evidence.filter(row => readReason(row) === reason).length]));
    const returnReason = row => row.reason || (!Number.isFinite(row.baseReturnPct) ? 'holding-return-undefined' : null);
    const riskReason = row => row.reason || (!Number.isFinite(row.netR) ? 'initial-risk-cash-missing-or-invalid' : null);
    return {
      costSensitivity: { scenarioVersion: 'additional-return-bps-v1', basis: 'already-net-return-percentage-points',
        scenarios: [0,10,25,50].map(extraCostBps => ({ extraCostBps,
          returnPct: { ...datedMetric(evidence, row => applyCostScenario({ baseReturnPct: row.baseReturnPct, extraCostBps })),
            missingReasons: missingReasons(returnReason) } })) },
      netR: { ...datedMetric(evidence, row => row.netR), definition: 'net-pnl-over-original-price-gap-times-original-shares-v1',
        missingReasons: missingReasons(riskReason) },
    };
  }

  function summarizeSwingCohortRows(rows, identity) {
    const mature = rows.filter(row => row.cohort.mature === true);
    const eligible = mature.filter(row => row.status !== 'noEntry' && !row.periodic);
    const metricCoverage = swingMetricCoverage(eligible, identity);
    const profit = metricCoverage.netProfitRate;
    const target = metricCoverage.targetHitRate;
    const valued = eligible.filter(row => row.status === 'resolved' && Number.isFinite(row.resultPct));
    const net = valued.map(row => isHoldingIdentity(identity) ? row.holdingOutcome?.holdingReturnPct : knownPriceCost(identity) ? netReturnPct(row.resultPct) : null).filter(Number.isFinite);
    const up = net.filter(value => value > 0).reduce((sum,value) => sum + value,0);
    const down = net.filter(value => value < 0).reduce((sum,value) => sum - value,0);
    return { issued: rows.length, samples: rows.length, signalDays: new Set(rows.map(row => row.tradeDate)).size,
      matureCount: mature.length, immatureCount: rows.filter(row => row.cohort.mature === false).length,
      unknownCount: rows.filter(row => row.cohort.mature === null).length, eligibleCount: eligible.length,
      ...Object.fromEntries(['noEntry','pending','resolved','unresolved'].map(status => [status, rows.filter(row => row.status === status).length])),
      maturePopulation: Object.fromEntries(['noEntry','pending','resolved','unresolved'].map(status => [status, mature.filter(row => row.status === status).length])),
      wins: valued.filter(row => row.exitReason === 'win').length, losses: valued.filter(row => row.exitReason === 'loss').length,
      expired: valued.filter(row => row.exitReason === 'expired').length, continuousResolved: valued.length,
      stalled: mature.filter(row => row.stalled).length, periodicCallSamples: mature.filter(row => row.periodic).length,
      netProfits: isHoldingIdentity(identity) ? valued.filter(row => Number.isFinite(row.holdingOutcome?.netPnl) && row.holdingOutcome.netPnl > 0).length : net.filter(value => value > 0).length,
      ...(isHoldingIdentity(identity) ? { holdingCoverage: holdingOutcomeCoverage(eligible.filter(row => row.status === 'resolved').map(row => row.holdingOutcome)) } : {}),
      netProfitRate: profit.validCount >= WIN_RATE_MIN_SAMPLES ? roundTo(profit.value) : null,
      targetHitRate: target.validCount >= WIN_RATE_MIN_SAMPLES ? roundTo(target.value) : null,
      // winRate只作相容alias，明示它是達標率；新UI使用netProfitRate。
      winRate: target.validCount >= WIN_RATE_MIN_SAMPLES ? roundTo(target.value) : null,
      winRateMinSamples: WIN_RATE_MIN_SAMPLES,
      avgResultPct: metricCoverage.avgResultPct.value, avgResultPctNet: metricCoverage.avgResultPctNet.value,
      avgDaysHeld: metricCoverage.avgDaysHeld.value, profitFactorNet: !isHoldingIdentity(identity) && down > 0 ? roundTo(up/down) : null,
      medianResultPctNet: median(net), metricCoverage,
      costRisk: verificationCostRisk(eligible, identity, row => row.holdingOutcome, row => row.initialRiskCash),
      missingReasons: Object.fromEntries([...new Set(mature.filter(row => row.reason).map(row => row.reason))].map(reason => [reason, mature.filter(row => row.reason === reason).length])),
    };
  }

  // 正式母體/數值只讀同一份已提交snapshot；不回傳DB，也不回建舊issued。
  function summarizeMatureVerification(db, strategy, { asOf, calendar = {}, population = null } = {}) {
    const fromDate = strategy === 'swing' ? addDaysCompact(toCompactDate(asOf), -90) : '';
    const source = population || summarizeVerificationPopulation(db, strategy, { asOf, fromDate });
    const policy = strategy === 'swing' ? 'mature-issued-15-official-sessions-v1' : 'complete-issued-next-session-v1';
    const current = { ...currentVerificationIdentity(strategy), cohortPolicyVersion: policy };
    const selectedModelKey = verificationModelKey(current);
    const declarations = [...source.models];
    if (!declarations.some(model => verificationModelKey({ ...model.identity, cohortPolicyVersion: policy }) === selectedModelKey)) {
      declarations.push({ identity: current, modelKey: null, rows: [] });
    }
    const models = declarations.map(model => {
      const identity = { ...model.identity, cohortPolicyVersion: policy };
      const rows = model.rows.map(row => {
        const entry = (db.swingVerification?.[toCompactDate(row.tradeDate)] || []).find(item => item.signalId === row.signalId && item.captureId === row.captureId);
        const snapshot = (db.signalSnapshots || []).find(item => item.captureId === row.captureId);
        const observed = snapshot ? storedObservationFor(snapshot) : null;
        const perf = observed?.rows?.find(item => item.code === row.code);
        const nextOpen = identity.entryModel === 'next-open-price-observation';
        const cohort = strategy === 'swing' ? classifyCohort(row, { asOf, tradingDates: calendar, maxSessions: SWING_VERIFY_MAX_DAYS })
          : { mature: Boolean(observed?.status === 'final' && observed.complete), ageSessions: null, reason: observed?.complete ? null : 'observation-day-incomplete' };
        return { ...row, cohort, regime: regimeBucket(entry?.regime || snapshot?.regime),
          periodic: Boolean(entry?.fillModel && entry.fillModel !== 'continuous'),
          exitReason: entry?.status || null, resultPct: nextOpen ? entry?.resultPctNextOpen ?? null : entry?.resultPct ?? null,
          daysHeld: entry?.daysHeld ?? null, holdingOutcome: nextOpen ? null : entry?.holdingOutcome ?? null,
          initialRiskCash: nextOpen ? null : entry?.holdingPosition?.originalRiskMoney ?? null,
          ...(strategy === 'overnight' ? { performance: perf || null, observationDate: observed?.observationDate || null } : {}) };
      });
      if (strategy === 'swing') {
        const summary = summarizeSwingCohortRows(rows, identity);
        const scenarios = [...new Set(rows.map(row => row.scenario))].map(scenario => {
          const subset = rows.filter(row => row.scenario === scenario);
          return { scenario, ...summarizeSwingCohortRows(subset, identity),
            byRegime: Object.fromEntries(['aboveMa60','nearMa60','belowMa60','unknown'].map(bucket => [bucket,
              summarizeSwingCohortRows(subset.filter(row => row.regime === bucket), identity)])),
            withPeriodicCall: summarizeSwingCohortRows(subset.map(row => ({ ...row, periodic: false })), identity) };
        });
        return { ...summary, identity, modelKey: verificationModelKey(identity), populationModelKey: model.modelKey,
          resultBasis: model.resultBasis || (isHoldingIdentity(identity) ? 'hypothetical-one-share-cash-holding' : 'signal-close-price-observation'), rows, scenarios };
      }
      const matured = rows.filter(row => row.cohort.mature);
      const mature = matured.filter(row => row.status === 'resolved');
      const records = [...new Set(mature.map(row => row.captureId))].map(captureId => {
        const subset = mature.filter(row => row.captureId === captureId);
        return { observationDate: subset[0].observationDate, regime: subset[0].regime, verified: subset.length,
          metricCoverage: overnightMetricCoverage(subset.map(row => ({ ...row.performance, observationDate: row.observationDate })), knownPriceCost(identity), isHoldingIdentity(identity)) };
      });
      const total = aggregateOvernightRecords(records);
      const costRisk = subset => Object.fromEntries(['open','close'].map(key => [key,
        verificationCostRisk(subset, identity, row => row.performance?.holdingOutcomes?.[key],
          row => row.performance?.holdingOutcomes?.[key]?.evidence?.initialPosition?.originalRiskMoney)]));
      return { ...total, identity, modelKey: verificationModelKey(identity), populationModelKey: model.modelKey,
        issued: rows.length, matureCount: matured.length, immatureCount: rows.length - matured.length, unknownCount: 0,
        ...Object.fromEntries(['noEntry','pending','resolved','unresolved'].map(status => [status, rows.filter(row => row.status === status).length])),
        signalDays: new Set(rows.map(row => row.tradeDate)).size, rows,
        ...(isHoldingIdentity(identity) ? { holdingCoverage: Object.fromEntries(['open','close'].map(key => [key,
          holdingOutcomeCoverage(mature.map(row => row.performance?.holdingOutcomes?.[key]))])) } : {}),
        costRisk: costRisk(mature),
        byRegime: Object.fromEntries(['aboveMa60','nearMa60','belowMa60','unknown'].map(bucket => [bucket, {
          ...aggregateOvernightRecords(records.filter(record => record.regime === bucket)),
          costRisk: costRisk(mature.filter(row => row.regime === bucket)) }])) };
    });
    return { policy, asOf: compactToIsoDate(toCompactDate(asOf)), maxSessions: strategy === 'swing' ? SWING_VERIFY_MAX_DAYS : 1,
      selectedModelKey, models, headline: models.find(model => model.modelKey === selectedModelKey),
      inference: 'conditional-price-observations-not-account-returns', calendarReason: calendar.reason || null,
      calendar: { source: calendar.source || null, through: calendar.through || null, coveredMonths: calendar.coveredMonths || [],
        knownTradingDates: calendar.tradingDays || [] } };
  }

  // 舊資料遷移：發布紀錄（與 swingSnapshots 內嵌的發布副本）的 inputEvidence 若與擷取清單的 outcomes 逐位元組相同就剝掉，
  // 留下 inputEvidenceRef；不同或沒有擷取清單的保留，不猜哪份才對。剝過一次之後每次啟動都是 O(筆數) 的欄位檢查。
  function stripDuplicatedPublicationEvidence(db) {
    let changed = false;
    const manifests = db?.verificationCaptures || {};
    const outcomesOf = (manifest) => {
      try { return readCaptureOutcomes(manifest); } catch { return null; }
    };
    const strip = (record) => {
      if (!record || !Array.isArray(record.inputEvidence)) return;
      const outcomes = outcomesOf(manifests[record.captureId]);
      if (!Array.isArray(outcomes)) return;
      if (stableJson(record.inputEvidence) !== stableJson(outcomes)) return;
      delete record.inputEvidence;
      record.inputEvidenceRef = "verificationCaptures.outcomes";
      changed = true;
    };
    for (const record of Object.values(db?.verificationPublications?.captures || {})) strip(record);
    for (const snapshot of Object.values(db?.swingSnapshots || {})) strip(snapshot?.body?.publication);
    return changed;
  }

  // 舊資料遷移：擷取清單 inline 的 outcomes／candidates 壓成 blob（含 pending benchmark memo 內嵌的 capture 副本）、
  // 發布紀錄 inline 的 signals 壓成 signalsBlob。新發布由 buildCaptureManifest／publishVerification 直接產生 packed 版；
  // 這裡只處理啟動時還是 inline 的舊紀錄，冪等。
  function packStoredCaptureEvidence(db) {
    let changed = false;
    const packManifest = (manifest) => packCaptureCandidates(packCaptureOutcomes(manifest));
    const captures = db?.verificationCaptures || {};
    for (const [id, manifest] of Object.entries(captures)) {
      const packed = packManifest(manifest);
      if (packed === manifest) continue;
      captures[id] = packed;
      changed = true;
    }
    for (const memo of Object.values(db?.verificationBenchmarks?.memos || {})) {
      if (!memo?.capture || typeof memo.capture !== 'object') continue;
      const packed = packManifest(memo.capture);
      if (packed === memo.capture) continue;
      memo.capture = packed;
      changed = true;
    }
    const publications = db?.verificationPublications?.captures || {};
    for (const [id, capture] of Object.entries(publications)) {
      const packed = packPublicationSignals(capture);
      if (packed === capture) continue;
      publications[id] = packed;
      changed = true;
    }
    return changed;
  }

  // API 回應不帶 260 列證據：前端只讀 scanQuality／coverage／publication.captureId 等摘要與 signals，
  // inputEvidence 與 candidatePool（合計約 220 KB）沒有任何前端讀取端。builder 的 body 本身保留（內部與測試用）。
  function publicSignalsView(body) {
    if (!body || typeof body !== "object") return body;
    const { inputEvidence, candidatePool, ...rest } = body;
    return rest;
  }

  // 必須在 commitDbMutation 的最新 draft 內呼叫；網路工作在 queue 外完成。
  function publishVerification(db, strategy, body) {
    const tradeDate = compactToIsoDate(toCompactDate(body.asOf));
    const scope = cloneJson(body.requestScope || {});
    const canonical = isCanonicalVerificationScope(strategy, scope);
    const identity = currentVerificationIdentity(strategy);
    identity.selectionVersion = body.formulaVersion || 'legacy-unknown';
    const key = verificationPublicationKey(strategy, body.asOf, identity.selectionVersion);
    const complete = isVerificationComplete(body, tradeDate, identity.selectionVersion);
    const picks = strategy === 'swing' ? (body.picks || []).filter((pick, index, all) =>
      all.slice(0, index).filter(other => other.scenario?.key === pick.scenario?.key).length < 40)
      : Object.values(body.groups || {}).flatMap(group => canonical ? group.slice(0, 20) : group);
    // 只對輸入與結果指紋化，計算時刻/取得時刻不會讓相同內容憑空長出新 revision。
    const inputFingerprint = createHash('sha256').update(stableJson(verificationInputContent({
      identity, scope, picks, coverage: body.coverage, scanQuality: body.scanQuality,
      warnings: body.warnings || [], regime: body.regime || null,
      candidatePool: body.candidatePool || null, inputEvidence: body.inputEvidence || null,
    }))).digest('hex');
    db.verificationPublications ||= { captures: {}, current: {} };
    const store = db.verificationPublications;
    const revisions = Object.values(store.captures).filter(capture => capture.publicationKey === key);
    const reusable = revisions.find(capture => capture.inputFingerprint === inputFingerprint && capture.complete === complete);
    if (reusable) {
      const manifest = db.verificationCaptures?.[reusable.captureId];
      if (manifest && reusable.kind !== 'formal') markVerificationAttempt(db, manifest);
      return cloneJson(unpackPublicationView(reusable));
    }
    const revision = revisions.length + 1;
    const kind = publicationKind({ complete, canonical, hasFormal: Boolean(store.current[key]) });
    const publicationStartedAt = nowIso();
    const captureId = createHash('sha256').update(stableJson({strategy,tradeDate,selectionVersion:identity.selectionVersion,scope,revision})).digest('hex');
    const capture = {
      captureId, publicationKey: key, strategy, tradeDate, identity, modelKey: verificationModelKey(identity),
      revision, kind, complete, requestScope: scope, inputFingerprint,
      generatedAt: body.generatedAt || null, publicationStartedAt,
      publishedAt: null, decisionAvailableAt: null, availableConfirmedAt: null,
      publicationTimePrecision: 'unknown', timingReason: 'availability-not-confirmed',
      sourceTimes: cloneJson(body.sourceTimes || {}), coverage: cloneJson(body.coverage || {}),
      scanQuality: cloneJson(body.scanQuality || {}), warnings: cloneJson(body.warnings || []), regime: cloneJson(body.regime || null),
      degraded: (body.scanQuality?.coverageRate ?? 100) < 100 || body.scanQuality?.corporateActionResultsComplete === false || Boolean(body.warnings?.length),
      // 260 列輸入證據只存一份：verificationCaptures[captureId].outcomes（buildCaptureManifest 從同一個 body 複製）。
      // 以前這裡再存一份 inputEvidence（每策略每天 177 KB、逐位元組相同），而且沒有任何讀取端；發布紀錄還會被
      // 內嵌進 swingSnapshots 與 API 回應，等於同一份證據存三遍、送一遍。
      inputEvidenceRef: "verificationCaptures.outcomes",
      signals: picks.map(pick => ({ ...cloneJson(pick),
        ...(isHoldingIdentity(identity) ? { holdingPosition: createHypotheticalHoldingPosition(tradeDate,
          strategy === 'swing' ? pick.plan?.entry : pick.price, strategy === 'swing' ? pick.plan?.structuralStop : null) } : {}),
        signalId: createHash('sha256').update(stableJson({
        captureId, exchange: pick.exchange || 'legacy-unknown', code: pick.code, group: pick.group || pick.scenario?.key || 'unknown',
      })).digest('hex') })),
    };
    // 存進 DB 的是 signals 壓成 signalsBlob 的版本（≈58 KB → ≈8 KB／策略／日）；下面與回傳值仍用 inline 的 capture。
    store.captures[captureId] = packPublicationSignals(capture);
    db.verificationCaptures ||= {};
    db.verificationCaptures[captureId] = buildCaptureManifest({ capture, body });
    markVerificationAttempt(db, db.verificationCaptures[captureId], publicationStartedAt);
    if (kind === 'formal') {
      store.current[key] = captureId;
      if (strategy === 'swing') {
        recordSwingVerification(db, { ...body, picks: capture.signals, publication: capture });
      } else {
        db.signalSnapshots ||= [];
        db.signalSnapshots.push({ asOf: tradeDate, savedAt: publicationStartedAt, publicationStartedAt, publishedAt: null, decisionAvailableAt: null,
          formulaVersion: identity.selectionVersion, identity, captureId, inputFingerprint, sourceTimes: capture.sourceTimes,
          coverage: capture.coverage, regime: body.regime || null, picks: capture.signals });
        db.signalSnapshots.sort((a,b) => String(a.asOf).localeCompare(String(b.asOf)));
      }
    }
    return cloneJson(capture);
  }

  // 把每天存下來的訊號快照，逐日對照真實的隔日 OHLC，累積成長期成績單。
  // 快照裡落盤的 final 觀察結果（只有 complete 且同一公式版本的才用；版本一換就整份重觀察）。
  function observationIdentityFor(snapshot) {
    if (snapshot.captureId) return verificationIdentity(snapshot);
    return { ...priceVerificationIdentity('overnight'), selectionVersion: verificationIdentity(snapshot).selectionVersion,
      cohortPolicyVersion: 'legacy-unknown' };
  }

  function observationInputFingerprint(snapshot) {
    return snapshot.inputFingerprint || createHash('sha256').update(stableJson({ asOf: snapshot.asOf, picks: snapshot.picks || [] })).digest('hex');
  }

  function storedObservationFor(snapshot, expected = null) {
    const identity = expected || verificationIdentity(snapshot);
    const candidates = [snapshot?.observed, ...(snapshot?.observationRevisions || [])];
    for (const stored of candidates) {
      if (!stored || stored.complete !== true || stored.status !== 'final') continue;
      if (stored.formulaVersion !== overnightSnapshotFormulaVersion(snapshot)) continue;
      if (verificationModelKey(identity) !== verificationModelKey(verificationIdentity(stored))) continue;
      if ((stored.inputFingerprint || null) !== (expected ? observationInputFingerprint(snapshot) : snapshot.inputFingerprint || null)) continue;
      if (!Array.isArray(stored.rows)) continue;
      return { ...stored, identity: verificationIdentity(stored), observationPhase: 'final', warnings: Array.isArray(stored.warnings) ? stored.warnings : [] };
    }
    return null;
  }

  function authoritativeOvernightSnapshots(db) {
    const byDay = new Map();
    for (const snapshot of db.signalSnapshots || []) {
      if (overnightSnapshotFormulaVersion(snapshot) !== OVERNIGHT_FORMULA_VERSION) continue;
      const day = toCompactDate(snapshot.asOf);
      const key = verificationPublicationKey('overnight', snapshot.asOf, OVERNIGHT_FORMULA_VERSION);
      const currentId = db.verificationPublications?.current?.[key];
      if (currentId) {
        if (snapshot.captureId === currentId) byDay.set(day, snapshot);
      } else if (!snapshot.captureId && !byDay.has(day)) byDay.set(day, snapshot);
    }
    return [...byDay.values()].sort((a,b) => String(a.asOf).localeCompare(String(b.asOf)));
  }

  // ===== 波段前向驗證成績單 =====
  // 隔日沖有「隔天對答案」的成績單，波段一直沒有——使用者無從知道各場景的實際勝率。
  // 做法：每天把看板選出的 picks（entry/停損/目標）存成驗證單，之後每個交易日用整批收盤的
  // 當日高低價「逐日推進」（零額外請求）：先碰目標＝達標、先碰停損＝停損、15 個交易日沒碰＝超時結案。

  function selectSwingVerificationWindow(store, { asOf = toTaipeiCompactDate(), keepDays = 90 } = {}) {
    const through = toCompactDate(asOf);
    const cutoff = addDaysCompact(through, -keepDays);
    return Object.fromEntries(Object.entries(store || {}).filter(([day]) => day >= cutoff && day <= through));
  }

  // 看板掃描完成時記錄驗證單（同日去重、每場景最多 40 檔＝前端顯示上限）。
  // entry 一旦建立就不可回溯刪除——它是「當時真的出現過的建議」；公式改版用 formulaVersion 區分統計。
  // D-30：驗證單要記下「這筆訊號成立當時，這檔是怎麼撮合的」。
  // 處置期間是分盤集合競價（每 5 或 20 分鐘撮合一次），日 K 的 high/low 只是幾十次撮合的極值，
  // 掛在停損／目標的單未必真的撮得到。判定規則刻意不動（改口徑要另外決策），
  // 但樣本裡必須留下這個事實，否則成績單分不出「連續競價下真的觸價」與「分盤下理論上碰到」。
  // 而且沒存這欄的話，使用者就算在「更多→風險規則」關掉處置股，成績單也過濾不掉它們。
  function swingVerificationFillModel(surveillance) {
    if (!surveillance || surveillance.kind !== "disposition") return "continuous";
    const interval = Number(surveillance.interval);
    if (interval === 5) return "periodicCall5";
    if (interval === 20) return "periodicCall20";
    return "periodicCall"; // 確定是處置，但看板沒熱、拿不到分盤間隔
  }

  function recordSwingVerification(db, body) {
    const day = toCompactDate(body?.asOf);
    if (!day || !Array.isArray(body?.picks) || body.provisional || body.coverage?.complete === false) return;
    db.swingVerification ||= {};
    const list = (db.swingVerification[day] ||= []);
    const bodyVersion = body.formulaVersion || "legacy";
    const relevant = list.filter(entry => body.publication ? entry.captureId === body.publication.captureId : !entry.captureId);
    const seen = new Set(relevant.map((entry) => `${entry.exchange || ""}:${entry.code}:${entry.scenario}:${entry.formulaVersion || "legacy"}`));
    const perScenario = new Map();
    let changed = false;
    for (const entry of relevant) {
      const scenarioVersion = `${entry.scenario}:${entry.formulaVersion || "legacy"}`;
      perScenario.set(scenarioVersion, (perScenario.get(scenarioVersion) || 0) + 1);
    }
    for (const pick of body.picks) {
      const scenario = pick.scenario?.key || "unknown";
      const scenarioVersion = `${scenario}:${bodyVersion}`;
      if ((perScenario.get(scenarioVersion) || 0) >= 40) continue;
      const key = `${pick.exchange || ""}:${pick.code}:${scenario}:${bodyVersion}`;
      if (seen.has(key)) continue;
      const plan = pick.plan || {};
      if (!Number.isFinite(plan.entry) || !Number.isFinite(plan.structuralStop) || !Number.isFinite(plan.target)) continue;
      // 漲停鎖死那天的收盤價掛不到單，這筆「交易」在真實世界不存在。建立驗證單等於憑空多一個
      // 起跑點極度有利的樣本——隔天只要高點過目標就記一筆勝利，勝率被灌水（D-23）。
      // 標的本身照樣留在看板上（標 fillRisk），只是不進統計分母。
      if (pick.fillRisk === "limit-up-locked") continue;
      seen.add(key);
      perScenario.set(scenarioVersion, (perScenario.get(scenarioVersion) || 0) + 1);
      // 只留判定與來源識別用得到的欄位；查詢窗口不再刪除儲存的歷史。
      const surveillance = pick.surveillance ? {
        kind: String(pick.surveillance.kind || ""),
        label: String(pick.surveillance.label || ""),
        interval: Number.isFinite(Number(pick.surveillance.interval)) ? Number(pick.surveillance.interval) : null,
      } : null;
      list.push({
        code: pick.code,
        name: pick.name,
        ...(["TWSE", "TPEx"].includes(pick.exchange) ? { exchange: pick.exchange } : {}),
        scenario,
        entry: plan.entry,
        stop: plan.structuralStop, // 用結構停損（RR 與目標都以它為基準）
        target: plan.target,
        rr: plan.rr ?? null,
        score: pick.score ?? null,
        formulaVersion: bodyVersion,
        ...(body.publication ? {
          identity: body.publication.identity, captureId: body.publication.captureId, signalId: pick.signalId,
          inputFingerprint: body.publication.inputFingerprint, publicationStartedAt: body.publication.publicationStartedAt, publishedAt: body.publication.publishedAt,
          decisionAvailableAt: body.publication.decisionAvailableAt,
          originalEntry: plan.entry, originalStop: plan.structuralStop, originalTarget: plan.target,
          ...(isHoldingIdentity(body.publication) ? { holdingPosition: pick.holdingPosition ? cloneJson(pick.holdingPosition) : createHypotheticalHoldingPosition(day, plan.entry, plan.structuralStop), holdingEvents: [], holdingCoverage: [] } : {}),
        } : {}),
        surveillance,
        fillModel: swingVerificationFillModel(surveillance),
        // 建立當天的大盤位階（只分層、不濾網）；沒抓到就 null → 成績單歸 unknown。
        regime: regimeStamp(body.regime) ,
        status: "pending", // pending | win | loss | expired
        resolvedAt: null,
        resultPct: null,
        daysHeld: 0,
        lastChecked: day,
      });
      changed = true;
    }
    if (changed) invalidateSwingVerifySummaryCache();
    return changed;
  }

  // 單筆逐日推進（純函式，可測）。回傳「這次有沒有推進」。
  // 規則：日期沒前進不動（防同日重跑、天然擋上市/上櫃收盤檔時間差）；
  // 同日雙觸（低點破停損且高點過目標）保守記停損——日 K 沒有盤中序列，統計寧可偏保守；
  // 跳空直接越過停損/目標時用開盤價計實際出場（更誠實的滑價）；15 個交易日沒碰到＝以收盤結案。
  // ---- 勝率的最小樣本門檻（D-27）----
  // 舊行為：只要有 1 筆結案就給百分比，前端還依 >=50% 染成紅／綠。問題有三層：
  // (1) 樣本數 1 的「勝率 100%」沒有任何統計意義，但視覺上跟累積數十筆的綠字長得一樣；
  // (2) winRate 的分母只算已結案，而 win/loss 一碰價就結案（常 1~3 天）、expired 一定要等第 15 個
  //     交易日——累積初期分母裡幾乎只有快速觸價的極端樣本，勝率會先高後低，看起來像策略壞掉，
  //     其實只是分母組成在變；
  // (3) 同一天選出的 20~40 檔高度共享大盤 beta，當成獨立樣本會嚴重高估精度。
  // 門檻取 20：低於它一律回 null，讓前端顯示「樣本累積中 n/20」且不染色。
  // 這只影響「要不要把百分比當結論呈現」，不改變任何選股結果。
  const WIN_RATE_MIN_SAMPLES = 20;
  const SWING_VERIFY_MAX_DAYS = 15;
  function supportsSwingEvaluation(entry) {
    const identity = verificationIdentity(entry);
    const axes = ['snapshotSchemaVersion', 'evaluationVersion', 'entryModel', 'returnBasis'];
    // 無法證明原模型的 legacy pending 只允許帶 this-advance-only provenance 的補驗。
    if (axes.every(axis => identity[axis] === 'legacy-unknown')) return true;
    return [currentVerificationIdentity('swing'), priceVerificationIdentity('swing')]
      .some(model => axes.every(axis => identity[axis] === model[axis]));
  }
  function markUnsupportedSwingEvaluation(entry) {
    entry.evaluationUnavailable = { reason: 'unsupported-verification-model', modelKey: verificationModelKey(entry) };
  }
  function advanceSwingVerificationEntry(entry, dayQuote, previousQuote = null) {
    if (!entry || entry.status !== "pending" || !dayQuote) return false;
    if (!supportsSwingEvaluation(entry)) { markUnsupportedSwingEvaluation(entry); return false; }
    const day = toCompactDate(dayQuote.rawDate || dayQuote.asOf);
    if (!day || day <= entry.lastChecked) return false;
    // Number(null)===0 的陷阱：缺值必須先擋掉，否則 high=null 會被當成 0 混進觸價判定。
    const num = (value) => (value === null || value === undefined || value === "" ? NaN : Number(value));
    const open = num(dayQuote.open);
    const high = num(dayQuote.high);
    const low = num(dayQuote.low);
    const close = num(dayQuote.price);
    if (!Number.isFinite(high) || !Number.isFinite(low) || !Number.isFinite(close) || high <= 0 || low <= 0) return false;
    entry.lastChecked = day;
    entry.daysHeld += 1;
    if (entry.daysHeld === 1 && entry.captureId) entry.firstObservationDate = day;
    delete entry.dataGap;
    // 「進場＝當日收盤」是刻意的型態邏輯，但訊號要等 13:30 後的整批收盤才算得出來，真實進場多半是
    // 次日開盤。第一根推進時把開盤價記下來，結案時並陳「次日開盤進場」的結果（口徑並陳，不改判定）。
    // 開盤已在停損下方／目標上方的單，在「次日開盤進場」口徑裡根本不會進場（或進場即結案）：
    // 記 nextOpenSkipped 不進分母。以前把它記成 nextOpen＝出場價，結果永遠是 0%——跳空破停損的 −6%
    // 被 0% 取代（平均偏高）、跳空過目標的 +11% 記成 0% 再扣費變成「輸」（勝率偏低），數字不可解讀。
    if (entry.daysHeld === 1 && Number.isFinite(open) && open > 0 && !Number.isFinite(Number(entry.nextOpen)) && !entry.nextOpenSkipped) {
      if (open <= entry.stop || open >= entry.target) entry.nextOpenSkipped = "gap";
      else entry.nextOpen = open;
    }
    const resolve = (status, exitPrice) => {
      entry.status = status;
      entry.resolvedAt = day;
      entry.resultPct = roundTo(((exitPrice - entry.entry) / entry.entry) * 100);
      if (isHoldingIdentity(entry)) {
        entry.exit = { date: day, price: exitPrice, source: 'official-daily-price-exit-rule', reason: status };
        entry.priceObservationIdentity = priceVerificationIdentity('swing');
        const complete = entry.holdingCoverage?.length === entry.daysHeld && entry.holdingCoverage.every(item => item.status === 'complete');
        entry.holdingOutcome = modelHoldingOutcome(entry.holdingPosition, entry.exit, entry.holdingEvents || [], complete ? 'complete' : 'unknown', verificationIdentity(entry).costModelVersion);
        entry.holdingOutcome.evidence.coverageSource = cloneJson(entry.holdingCoverage || []);
        entry.nextOpenHoldingOutcome = { status: 'unpriced', netPnl: null, holdingReturnPct: null,
          returnBasis: 'cash-holding-return', missingReasons: ['next-open-cash-model-not-established'] };
      }
      const nextOpen = Number(entry.nextOpen);
      if (Number.isFinite(nextOpen) && nextOpen > 0) {
        entry.resultPctNextOpen = roundTo(((exitPrice - nextOpen) / nextOpen) * 100);
      }
      // 舊紀錄沒有這一欄一律當 same-day，不追溯改寫。
      entry.exitModel ||= "same-day";
    };
    // 跌停鎖死（一價到底）：碰到停損的那天其實賣不掉。停損單順延到下一個「有開」的交易日，
    // 以那天的開盤價出場，並記 exitModel 讓統計分得出來。停損那天先不結案、只累加持有日。
    const lockedToday = isLimitDownLockedBar({ high, low, close }, previousQuote);
    if (entry.exitPending) {
      if (lockedToday) return true; // 連續跌停，繼續等
      entry.exitModel = "limit-down-deferred";
      delete entry.exitPending;
      resolve("loss", Number.isFinite(open) ? open : close);
      return true;
    }
    const stopTouched = (Number.isFinite(open) && open <= entry.stop) || low <= entry.stop;
    if (stopTouched && lockedToday) {
      entry.exitPending = { reason: "limit-down-locked", since: day };
      return true;
    }
    // D-24 裁決：開盤價優先於「同日雙觸保守記停損」。
    //
    // 「雙觸保守記停損」的前提是「日 K 沒有盤中序列，不知道先碰哪一邊」。但台股開盤是
    // **集合競價**，是當日第一筆成交且時序完全確定——開盤價若已越過某一邊，掛在那個價位的
    // 單就是在那一撮成交的，沒有先後可猜。前提不成立時，保守規則就不該套用。
    //
    // 舊寫法把停損判定放在目標之前且不看開盤：只要 low <= stop 就一律 loss。
    // entry 100／stop 95／target 110，當日 open 112、high 113、low 94 → 記成 loss −5%，
    // 但實際上 09:00 開盤 112 就成交了，是 win +12%（誤差 17 個百分點，而且勝負反向）。
    // 偏誤是單向的：只會把真實的獲利記成虧損，不會反過來，所以會系統性低估勝率與平均報酬。
    //
    // 舊寫法對「開盤跳空跌破停損」其實處理對了（open < stop 時用 open 出場），
    // 可見作者本來就接受「開盤越過該價位時以開盤價成交」，只是漏了另一半。
    if (Number.isFinite(open) && open <= entry.stop) {
      resolve("loss", open);
      return true;
    }
    if (Number.isFinite(open) && open >= entry.target) {
      resolve("win", open);
      return true;
    }
    if (low <= entry.stop) {
      // 觸價停損是市價單：成交在停損價下方一檔（台股升降單位），但不能低於當日最低價——那是沒成交過的價位。
      // 以前記成剛好停損價，是最樂觀的假設。跳空開低與跌停順延的出場價本來就是實際開盤成交價，不另扣。
      const tick = stockTickSize(entry.stop - 1e-9) || 0;
      const slipped = Math.max(low, roundTo(entry.stop - tick, 2));
      entry.exitSlippageTicks = slipped < entry.stop ? 1 : 0;
      resolve("loss", slipped);
      return true;
    }
    // 目標是掛在目標價的限價賣單：日 K 最高價剛好等於目標只代表那個價位有人成交過、你的單可能還在排隊；
    // 要求最高價「穿越」目標才算成交。停損端扣一檔滑價、目標端要求穿越，兩邊都往保守方向。
    if (high > entry.target) {
      resolve("win", Number.isFinite(open) && open > entry.target ? open : entry.target);
      return true;
    }
    if (entry.daysHeld >= SWING_VERIFY_MAX_DAYS) {
      resolve("expired", close);
      return true;
    }
    return true;
  }

  function normalizeSwingVerificationQuote(row) {
    if (!row) return null;
    const day = toCompactDate(row.rawDate || row.asOf || row.date);
    if (!day) return null;
    return {
      rawDate: day,
      open: row.open,
      high: row.high,
      low: row.low,
      price: row.price ?? row.close,
      // 交易所自己的昨收：除權息／減資當天它就是官方參考價（漲跌價差是相對參考價算的）。
      //
      // 一律讀永不被覆寫的 `exchangePreviousClose`，**不可**退回 `previousClose`：
      // Yahoo 備援序列與「用整批收盤補出來的當日 K」都會把 previousClose 填成前一列的收盤
      // （normalizeYahooHistoryRows / appendTodayCloseBar 各自都這麼做），拿它算比率恆等於 1，
      // 於是「算不出比率」會偽裝成「已確認這天沒有公司行動」——正是這批停等要擋的情形。
      exchangePreviousClose: row.exchangePreviousClose ?? null,
      // 上市在除權息日把漲跌價差欄整欄遮成 "X0.00"，交易所自己的事件標記涵蓋全部歷史，
      // 比只從部署後累積的本機歸檔可靠。它只說「有事件」，不說比率。
      exchangeCorporateActionMark: Boolean(row.exchangeCorporateActionMark),
      // Yahoo 的 OHLC 已自行把配股當分割還原過，與官方逐檔歷史不是同一個座標系。
      fromYahoo: String(row.source || "").startsWith("Yahoo"),
    };
  }

  // 除權息／減資造成的價格跳空是機械性的，不是真的漲跌。驗證單若拿原始價比對含息的
  // entry/stop/target，除息當天會被記成假停損（實測：配息 5 元、參考價 95、當天相對參考價
  // 收平盤，仍會 low(95) <= stop(95) 記 loss −5%，而投資人同時領到 5 元現金股利）。
  // 這裡用「交易所官方昨收 ÷ 前一根實際收盤」推出調整比率，把 entry/stop/target 一起搬到
  // 事件後的價格尺度；resultPct 仍是還原座標價格觀察，現金持有結果另由 holdingOutcome 計算。

  // 一個事件日的比率有**三種**結果，呼叫端必須分得開：
  //   quantified=true  ／ ratio 有值  → 算出來了，要把計畫價搬到事件後的尺度
  //   quantified=true  ／ ratio=null → 算出來了，但幅度在容忍度內＝確認不必調
  //   quantified=false               → 算不出來。這**不等於**「沒事發生」
  // 舊寫法把後兩者都回單一個 null，於是「算不出比率」與「確認沒有事件」在呼叫端長得一模一樣，
  // 兩層來源同時失效時就靜默拿事件前的計畫價去比事件後的價格（＝假停損／假達標）。
  function swingVerificationActionRatio(row, previousRow, { adjacent = true } = {}) {
    const unknown = { quantified: false, ratio: null };
    // Yahoo 座標系的列不可拿來推官方比率：它沒有交易所昨收，OHLC 也已自行還原過配股。
    if (row?.fromYahoo || previousRow?.fromYahoo) return unknown;
    // 必須要求相鄰：逐月歷史抓取失敗會被吞成空陣列，缺口前後直接接起來之後，
    // 「交易所昨收」講的是真正的前一個交易日、priorClose 卻是幾週前那根，硬算會把
    // 整段正常漲跌記成一次巨大的公司行動（實測：收平盤的股票被記成 −20% 停損）。
    if (!adjacent) return unknown;
    const exchangePreviousClose = Number(row?.exchangePreviousClose);
    const priorClose = Number(previousRow?.price);
    if (!Number.isFinite(exchangePreviousClose) || exchangePreviousClose <= 0) return unknown;
    if (!Number.isFinite(priorClose) || priorClose <= 0) return unknown;
    const ratio = exchangePreviousClose / priorClose;
    if (!Number.isFinite(ratio) || ratio <= 0) return unknown;
    return { quantified: true, ratio: Math.abs(ratio - 1) > CORPORATE_ACTION_RATIO_TOLERANCE ? ratio : null };
  }

  // 同一天可能同時來自「官方逐檔月歷史」與「整批收盤」（advanceSwingVerification 直接把兩者
  // 接成 [...history, ...directRows]）。OHLC 取後到的整批收盤——那是權威收盤價，與原本
  // Map 後者覆蓋前者的語意一致。但公司行動欄位**不可以**跟著被覆蓋：整批收盤補出來的當日 K
  // 沒有交易所漲跌價差欄（appendTodayCloseBar 明寫 exchangePreviousClose: null），
  // 讓它整列蓋掉官方逐檔列等於把當天唯一的比率來源丟掉，除權息那天就只剩停等。
  // 座標系不可混：任一邊來自 Yahoo 時就不繼承對方的官方欄位。
  function mergeSwingVerificationQuote(previous, row) {
    const merged = { ...row };
    if (!row.fromYahoo && !previous.fromYahoo) {
      merged.exchangePreviousClose = row.exchangePreviousClose ?? previous.exchangePreviousClose ?? null;
      merged.exchangeCorporateActionMark = Boolean(row.exchangeCorporateActionMark || previous.exchangeCorporateActionMark);
    }
    return merged;
  }

  // 「這天有公司行動」的**偵測**，與「算得出比率」的**量化**是兩件事。
  // 判準刻意與掃描端的 officialUnresolved（resolveCorporateActionAdjustments）一致：
  // 同一筆事件不該在看板上被正確還原、在驗證裡卻被當成沒事發生。
  function swingVerificationActionDetected(code, day, row) {
    if (corporateActionHistoryForCode(code, day, day).length) return "官方公告";
    // 上市的 X 標記涵蓋全部歷史，但**只有該月計算結果表真的抓成功過**才算數——
    // 否則是我們沒查到，不是資料不完整，不該因為上游打嗝就讓驗證單全部停擺。
    if (row?.exchangeCorporateActionMark && corporateActionResultMonthCovered(day)) return "上市除權息標記";
    return "";
  }

  function applySwingCorporateAction(entry, ratio, day) {
    if ((entry.corporateActions || []).some(item => item.date === day)) return;
    entry.entry = roundTo(entry.entry * ratio);
    entry.stop = roundTo(entry.stop * ratio);
    entry.target = roundTo(entry.target * ratio);
    // 次日開盤進場價是同一個座標系的價格，不跟著調的話股利會被算成虧損（差的正好是股利率）。
    if (Number.isFinite(Number(entry.nextOpen)) && Number(entry.nextOpen) > 0) entry.nextOpen = roundTo(Number(entry.nextOpen) * ratio);
    const adjustments = Array.isArray(entry.corporateActions) ? entry.corporateActions : [];
    adjustments.push({ date: day, ratio: roundTo(ratio, 6) });
    entry.corporateActions = isHoldingIdentity(entry) ? adjustments : adjustments.slice(-8);
  }

  // 依實際交易日逐根重放。任何中間日缺 K 都停在缺口之前，絕不拿較晚一天替代；
  // 這樣「D1 先停損、D2 才達標」不會被錯記成勝利，15 天也是真實交易日而非開 App 次數。
  function replaySwingVerificationHistory(entry, dayQuotes, latestDate, calendar = {}) {
    if (!entry || entry.status !== "pending") return { changed: false, missingDate: "" };
    if (!supportsSwingEvaluation(entry)) {
      markUnsupportedSwingEvaluation(entry);
      return { changed: false, missingDate: '', unavailableReason: 'unsupported-verification-model' };
    }
    const latest = toCompactDate(latestDate);
    if (!latest || latest <= toCompactDate(entry.lastChecked)) return { changed: false, missingDate: "" };
    // 同一天可能同時來自兩個來源：advanceSwingVerification 直接把「官方逐檔月歷史」與
    // 「整批收盤」接成 [...history, ...directRows]，中間沒有去重，而官方當月歷史在收盤後
    // 就會長出當日 K。不先收斂成「每天一列」的話，下面用「陣列前一格」找前一交易日時會抓到
    // 同一天的另一列，把當日漲跌幅算成公司行動比率，把 entry／停損／目標整組乘上假比率並落盤。
    // 後到的整批收盤優先，與原本 byDate（Map 後者覆蓋前者）的語意一致。
    const sortedRows = (Array.isArray(dayQuotes) ? dayQuotes : [])
      .map(normalizeSwingVerificationQuote)
      .filter(Boolean)
      .sort((a, b) => a.rawDate.localeCompare(b.rawDate));
    const byDate = new Map();
    for (const row of sortedRows) {
      const previous = byDate.get(row.rawDate);
      byDate.set(row.rawDate, previous ? mergeSwingVerificationQuote(previous, row) : row);
    }
    const candidateDays = [...byDate.keys()].sort();
    const rows = candidateDays.map((date) => byDate.get(date));
    const indexByDate = new Map(candidateDays.map((date, index) => [date, index]));
    let changed = false;
    for (let step = 0; step < 90 && entry.status === "pending"; step += 1) {
      const resolution = resolveNextTradingDate(entry.lastChecked, {
        ...calendar, requireObservedSessions:true, verifiedOfficialDays:officialSessionCandidates(dayQuotes),
      });
      if (resolution.reason) {
        if (resolution.scheduledDate > latest) break;
        entry.calendarEvidencePending={reason:resolution.reason,policyVersion:CALENDAR_EVIDENCE_POLICY_VERSION,
          monthEvidence:cloneJson(calendar.monthEvidence||null)};
        return {changed,missingDate:'',unavailableReason:resolution.reason};
      }
      if(entry.calendarEvidencePending){delete entry.calendarEvidencePending;changed=true;}
      const expected = toCompactDate(resolution.date);
      if (!expected || expected > latest) break;
      const row = byDate.get(expected);
      // 前一根給兩件事用：公司行動比率的相鄰性檢查，以及跌停鎖死的判定（需要前收算跌停價）。
      let previousRow = null;
      // 判定觸價之前先把公司行動的機械性跳空吸收掉，否則除權息當天必然誤判成停損。
      if (row) {
        const rowIndex = indexByDate.get(expected) ?? -1;
        previousRow = rowIndex > 0 ? rows[rowIndex - 1] : null;
        // 只有「真的相鄰」的兩根才能拿來推公司行動。逐月歷史抓取失敗會被 .catch(() => []) 吞成
        // 空陣列，缺口前後被直接接起來之後，兩根之間隔了幾週的正常漲跌本來就對不上「昨收」，
        // 硬算會把整段漲跌記成一次巨大的公司行動（實測：收平盤的股票被記成 −20% 停損）。
        const gapDays = previousRow ? compactDaysDiff(previousRow.rawDate, expected) : null;
        const adjacent = gapDays !== null && gapDays >= 1 && gapDays <= HEURISTIC_MAX_GAP_DAYS;
        // 官方計算結果表優先：上市在除權息日的漲跌價差欄被遮成 "X0.00"，交易所昨收因此是 null，
        // 只靠昨收比值推比率其實**只有上櫃有效**（2026-07-26 實測）。也就是說這道除權息保護
        // 過去對上市股票從來沒有生效過，除息當天照樣被記成假停損。
        // 計算結果表給的是絕對的「前收盤價／參考價」配對，不依賴相鄰列，所以不需要相鄰性檢查。
        const batchAction = calendar.actionResults?.get(entry.code)?.[expected];
        const resultRatio = calendar.actionResults
          ? (batchAction ? batchAction.referencePrice / batchAction.preClose : null)
          : corporateActionResultRatio(entry.code, expected);
        const quantification = resultRatio !== null
          ? { quantified: true, ratio: Math.abs(resultRatio - 1) > CORPORATE_ACTION_RATIO_TOLERANCE ? resultRatio : null }
          : swingVerificationActionRatio(row, previousRow, { adjacent });
        if (isHoldingIdentity(entry)) {
          const monthEvidence = calendar.holdingMonths?.get(expected.slice(0,6));
          const eventEvidence = entry.exchange === 'TPEx' && monthEvidence?.status === 'complete'
            ? monthEvidence.events.filter(event => event.code === entry.code && event.exDate === expected)
            : holdingActionEvidence(entry.code, expected, Boolean(batchAction || resultRatio !== null || quantification.ratio !== null));
          entry.holdingEvents ||= [];
          for (const event of eventEvidence) {
            if (!entry.holdingEvents.some(saved => stableJson(saved) === stableJson(event))) entry.holdingEvents.push(event);
          }
          entry.holdingCoverage ||= [];
          const covered = entry.exchange === 'TPEx' ? monthEvidence?.status === 'complete' && expected <= monthEvidence.coveredThrough
            : entry.exchange === 'TWSE' && twseHoldingDateCovered(expected, calendar.actionHoldingCoverage);
          entry.holdingCoverage = entry.holdingCoverage.filter(item => item.date !== expected);
          entry.holdingCoverage.push({ date: expected, status: !row.fromYahoo && covered ? 'complete' : 'unknown',
            scope: 'official-ex-right-dividend-only', source: entry.exchange === 'TPEx' ? 'TPEx-exDailyQ' : 'TWSE-TWT49U-month-coverage',
            observedAt: monthEvidence?.observedAt || nowIso() });
        }
        // 同一個事件日只能調整一次。推進失敗（當天無成交、高低價缺值）會停在同一個 expected，
        // 下一輪重跑時若不擋，計畫價會被同一筆事件乘第二次——停等機制會讓重跑變常態，必須先擋。
        const alreadyApplied = (entry.corporateActions || []).some((item) => item?.date === expected);
        if (quantification.ratio !== null && !alreadyApplied) {
          applySwingCorporateAction(entry, quantification.ratio, expected);
        }
        // 量不出比率時再問「到底有沒有事件」。有事件卻量不出來 → 停等，不可拿事件前的計畫價
        // 去比事件後的價格。這是自癒狀態不是錯誤：TWT49U 約 T+1 發布、官方逐檔歷史收盤後補齊，
        // 通常隔天就解開，而 daysHeld 不會遞增，所以 15 個交易日的觀察窗不會被停等吃掉。
        const holdReason = quantification.quantified
          ? ""
          : (calendar.actionResults && row.exchangeCorporateActionMark ? "上市除權息標記"
            : swingVerificationActionDetected(entry.code, expected, row));
        if (holdReason) {
          const hold = { from: expected, reason: holdReason, detectedAt: nowIso() };
          const previous = entry.corporateActionPending;
          if (!previous || previous.from !== hold.from || previous.reason !== hold.reason) {
            entry.corporateActionPending = hold;
            changed = true;
          }
          // 刻意不寫 dataGap：那個欄位的語意是「官方日 K 缺漏」，兩者的處理方式與揭露文字都不同。
          return { changed, missingDate: "" };
        }
        if (entry.corporateActionPending) {
          delete entry.corporateActionPending;
          changed = true;
        }
      }
      if (!row || !advanceSwingVerificationEntry(entry, row, previousRow)) {
        const nextGap = { from: expected, through: latest, detectedAt: nowIso() };
        const previous = entry.dataGap;
        if (!previous || previous.from !== nextGap.from || previous.through !== nextGap.through) {
          entry.dataGap = nextGap;
          changed = true;
        }
        return { changed, missingDate: expected };
      }
      changed = true;
    }
    return { changed, missingDate: "" };
  }

  // D-26：驗證單若因官方日 K 缺漏而停在缺口前，會**永遠**留在 pending——`daysHeld` 只在成功推進時
  // 才 +1，所以 15 個交易日超時結案也永遠碰不到；歷史仍保留並分批重試。
  // 健康的 pending 最多 15 個交易日（約 3 週）就會結案，
  // 所以缺口超過 30 個日曆日的視為「卡住」，單獨計數並揭露，讓分母損耗看得見。
  // **刻意不做**「缺 K 就跳到下一個交易日」：stock1-domain 明訂「中間日期缺 K 就停在缺口前，不可跳日」，
  // 那是為了避免「D1 先停損、D2 才達標」被錯記成勝利，屬刻意設計，不能為了衝分母而破壞。
  const SWING_VERIFY_STALLED_DAYS = 30;
  // 兩種停等都會讓 entry 留在原地：缺官方日 K（dataGap）與偵測到公司行動卻量不出比率
  // （corporateActionPending）。前者等資料補齊、後者等官方比率發布，兩者都應該在幾天內自癒；
  // 久到不可能再自行結案時，不論哪一種都是分母損耗，必須一起算進「卡住」。
  function verificationStallFrom(entry) {
    return entry?.dataGap?.from || entry?.corporateActionPending?.from || "";
  }
  function isStalledVerificationEntry(entry, todayCompact) {
    if (!entry || entry.status !== "pending") return false;
    // 停牌不是資料缺口：另外以 haltedCount 揭露，解除後會自行推進。
    if (entry.halted) return false;
    const from = verificationStallFrom(entry);
    if (!from) return false;
    const gap = compactDaysDiff(toCompactDate(from), todayCompact);
    return Number.isFinite(gap) && gap > SWING_VERIFY_STALLED_DAYS;
  }

  return Object.freeze({
    migrateVerificationMetadata, sourceTimesFor, freezeVerificationCandidates, buildCaptureManifest,
    fixedBenchmarkSpec, benchmarkModelKey, benchmarkPeriod, buildFixedHorizonObservation,
    buildMatchedBenchmark, authoritativeBenchmarkCaptures, benchmarkMemoKey,
    summarizeVerificationBenchmarks, summarizeCaptureCoverage, recordCaptureGaps,
    compareVerificationAttempts, recordCaptureAttempt, summarizeVerificationPopulation,
    swingMetricCoverage, summarizeMatureVerification, stripDuplicatedPublicationEvidence,
    packStoredCaptureEvidence, publicSignalsView, publishVerification, observationIdentityFor,
    observationInputFingerprint, storedObservationFor, authoritativeOvernightSnapshots,
    selectSwingVerificationWindow, swingVerificationFillModel, recordSwingVerification,
    WIN_RATE_MIN_SAMPLES, SWING_VERIFY_MAX_DAYS, supportsSwingEvaluation, markUnsupportedSwingEvaluation,
    advanceSwingVerificationEntry, CORPORATE_ACTION_RATIO_TOLERANCE, applySwingCorporateAction,
    replaySwingVerificationHistory, SWING_VERIFY_STALLED_DAYS, isStalledVerificationEntry,
  });
}
