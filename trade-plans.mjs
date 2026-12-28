import { cloneJson } from './verification-metrics.mjs';
import { readPublicationSignals } from './verification-evidence.mjs';
import { stableJson } from './stable-json.mjs';
import {
  TRADE_PLAN_LIMIT,
  TRADE_PLAN_REVISION_LIMIT,
  TRADE_PLAN_INTENT_KEYS,
  TRADE_PLAN_IDENTITY_KEYS,
  TRADE_PLAN_SERVER_KEYS,
  emptyTradePlans,
  assertTradePlanCapacity,
  tradePlanError,
  tradePlanIntent,
  tradePlanIdentity,
  tradePlanActivation,
  canTransitionPlan,
} from './trade-plan-policy.mjs';
import {
  TRADE_PLAN_METADATA_KEYS,
  validateTradePlanReview,
  validateSavedTradeLinks,
  assertTradePlanLinkBrokerAccounts,
  canonicalizeTradePlanMetadata,
  assertTradePlanLinkAllocations,
} from './trade-review.mjs';

export function resolveTradePlanSource(identity, db) {
  if (!identity.signalId) return null;
  const capture = db?.verificationPublications?.captures?.[identity.sourceCaptureId];
  let storedSignals;
  try {
    storedSignals = readPublicationSignals(capture) || [];
  } catch {
    storedSignals = [];
  }
  const matches = storedSignals.filter(
    (signal) =>
      signal.signalId === identity.signalId &&
      signal.code === identity.code &&
      signal.exchange === identity.exchange &&
      (signal.scenario?.key || signal.group || null) === identity.scenario,
  );
  if (capture?.strategy !== identity.strategy || matches.length !== 1)
    throw tradePlanError('PLAN_SOURCE_INVALID', '來源訊號與已保存的發布版本不符，請改以手動計畫建立');
  const signal = matches[0];
  return {
    captureId: identity.sourceCaptureId,
    signalId: identity.signalId,
    verification: 'verified-local',
    capturedReference: {
      tradeDate: capture.tradeDate || null,
      publicationKind: capture.kind || null,
      publicationRevision: capture.revision || null,
      decisionAvailableAt: capture.decisionAvailableAt || null,
      price: signal.price ?? null,
      plan: cloneJson(signal.plan || null),
    },
  };
}
function reviseTradePlan(raw, identity, prior, db, now) {
  // 無變更與結案允許保存已過期的舊意圖，不由背景自動結案。
  const candidate = tradePlanIntent(raw, { now, historical: true });
  if (
    prior &&
    stableJson(candidate) ===
      stableJson(Object.fromEntries(TRADE_PLAN_INTENT_KEYS.map((key) => [key, prior[key]])))
  )
    return cloneJson(prior);
  if (!canTransitionPlan(prior ? prior.status : null, raw.status))
    throw tradePlanError('PLAN_TRANSITION_INVALID', '此計畫狀態不可轉換或修改');
  const activating = raw.status === 'active' && !prior?.activation;
  const intent = tradePlanIntent(raw, { now, activating });
  if (prior && prior.revisions.length >= TRADE_PLAN_REVISION_LIMIT)
    throw tradePlanError('PLAN_REVISION_LIMIT_EXCEEDED', '每計畫上限 100 次修改；請先從個人資料備份匯出');
  const snapshot = {
    revision: prior ? prior.revisions.length + 1 : 0,
    recordedAt: now,
    intent: cloneJson(intent),
  };
  return {
    ...identity,
    ...intent,
    createdAt: prior?.createdAt || now,
    updatedAt: now,
    initial: prior ? cloneJson(prior.initial) : snapshot,
    revisions: prior ? [...cloneJson(prior.revisions), snapshot] : [],
    activation: prior?.activation
      ? cloneJson(prior.activation)
      : activating
        ? tradePlanActivation(snapshot)
        : null,
    source: prior ? cloneJson(prior.source) : resolveTradePlanSource(identity, db),
    provenance: prior
      ? cloneJson(prior.provenance)
      : { kind: 'server-authored', historicalEvidence: 'server-recorded' },
  };
}

export function canonicalizeTradePlans(
  input,
  existing = emptyTradePlans(),
  { db, records = [], now = new Date().toISOString() } = {},
) {
  if (input?.schemaVersion !== 1 || !Array.isArray(input.plans))
    throw tradePlanError('PLAN_SCHEMA_UNSUPPORTED', '計畫格式版本不支援');
  if (input.plans.length > TRADE_PLAN_LIMIT)
    throw tradePlanError('PLAN_LIMIT_EXCEEDED', '每人上限 1000 個計畫；請先從個人資料備份匯出');
  const current = new Map(existing.plans.map((plan) => [plan.planId, plan]));
  const seen = new Set();
  const plans = input.plans.map((raw) => {
    const identity = tradePlanIdentity(raw);
    if (seen.has(identity.planId)) throw tradePlanError('PLAN_INVALID', '計畫 ID 重複');
    seen.add(identity.planId);
    const prior = current.get(identity.planId);
    if (
      Object.keys(raw).some(
        (key) =>
          ![
            ...TRADE_PLAN_IDENTITY_KEYS,
            ...TRADE_PLAN_INTENT_KEYS,
            ...TRADE_PLAN_SERVER_KEYS,
            ...TRADE_PLAN_METADATA_KEYS,
          ].includes(key),
      )
    )
      throw tradePlanError('PLAN_INVALID', '計畫包含不支援或非本人可指定的欄位');
    for (const key of TRADE_PLAN_SERVER_KEYS) {
      if (Object.hasOwn(raw, key) && (!prior || stableJson(raw[key]) !== stableJson(prior[key])))
        throw tradePlanError('PLAN_HISTORY_IMMUTABLE', '不可修改伺服器保存的時間、来源或歷史');
    }
    if (prior && TRADE_PLAN_IDENTITY_KEYS.some((key) => identity[key] !== prior[key]))
      throw tradePlanError('PLAN_IDENTITY_IMMUTABLE', '計畫股票、策略與來源不可更換，請建立另一個計畫');
    const economic = reviseTradePlan(raw, identity, prior, db, now);
    return { ...economic, ...canonicalizeTradePlanMetadata(raw, prior, economic, records, now) };
  });
  if ([...current.keys()].some((id) => !seen.has(id)))
    throw tradePlanError('PLAN_REMOVAL_FORBIDDEN', '不可刪除原計畫；請改為取消並保留歷史');
  const payload = { schemaVersion: 1, plans };
  assertTradePlanLinkAllocations(payload, records);
  assertTradePlanCapacity(payload);
  return payload;
}
export function validatePortableTradePlans(payload, now = new Date().toISOString()) {
  if (payload?.schemaVersion !== 1 || !Array.isArray(payload.plans) || payload.plans.length > TRADE_PLAN_LIMIT)
    throw tradePlanError('BACKUP_PLAN_INVALID', '備份計畫版本或容量不正確');
  const seen = new Set();
  const plans = payload.plans.map((raw) => {
    const identity = tradePlanIdentity(raw);
    if (
      Object.keys(raw).some(
        (key) =>
          ![
            ...TRADE_PLAN_IDENTITY_KEYS,
            ...TRADE_PLAN_INTENT_KEYS,
            ...TRADE_PLAN_SERVER_KEYS,
            ...TRADE_PLAN_METADATA_KEYS,
          ].includes(key),
      )
    )
      throw tradePlanError('BACKUP_PLAN_INVALID', '備份計畫包含不支援的欄位');
    if (seen.has(identity.planId)) throw tradePlanError('BACKUP_PLAN_INVALID', '備份計畫 ID 重複');
    seen.add(identity.planId);
    if (!Array.isArray(raw.revisions) || raw.revisions.length > TRADE_PLAN_REVISION_LIMIT)
      throw tradePlanError('BACKUP_PLAN_INVALID', '計畫修改歷史容量不正確');
    const history = [raw.initial, ...raw.revisions];
    let previous = null,
      activation = null;
    for (const [index, snapshot] of history.entries()) {
      if (
        snapshot?.revision !== index ||
        Object.keys(snapshot).some((key) => !['revision', 'recordedAt', 'intent'].includes(key)) ||
        typeof snapshot.recordedAt !== 'string' ||
        !Number.isFinite(Date.parse(snapshot.recordedAt)) ||
        (previous && Date.parse(snapshot.recordedAt) < Date.parse(previous.recordedAt))
      )
        throw tradePlanError('BACKUP_PLAN_INVALID', '計畫歷史時間或序號不一致');
      const status = snapshot.intent?.status;
      if (!canTransitionPlan(previous ? previous.intent.status : null, status))
        throw tradePlanError('BACKUP_PLAN_INVALID', '計畫歷史狀態不一致');
      const intent = tradePlanIntent(snapshot.intent, {
        historical: true,
        activating: status === 'active' && !activation,
      });
      if (stableJson(intent) !== stableJson(snapshot.intent))
        throw tradePlanError('BACKUP_PLAN_INVALID', '計畫歷史欄位不一致');
      if (status === 'active' && !activation) activation = tradePlanActivation(snapshot);
      previous = snapshot;
    }
    if (
      stableJson(raw.activation) !== stableJson(activation) ||
      raw.createdAt !== history[0].recordedAt ||
      raw.updatedAt !== previous.recordedAt ||
      stableJson(tradePlanIntent(raw, { historical: true })) !== stableJson(previous.intent)
    )
      throw tradePlanError('BACKUP_PLAN_INVALID', '原始啟用、目前計畫與歷史不一致');
    if (
      identity.signalId
        ? raw.source?.signalId !== identity.signalId ||
          raw.source?.captureId !== identity.sourceCaptureId ||
          !raw.source?.capturedReference ||
          typeof raw.source.capturedReference !== 'object'
        : raw.source !== null
    )
      throw tradePlanError('BACKUP_PLAN_INVALID', '計畫來源識別不一致');
    const metadataRevisions = raw.metadataRevisions ?? [];
    if (!Array.isArray(metadataRevisions) || metadataRevisions.length > TRADE_PLAN_REVISION_LIMIT)
      throw tradePlanError('BACKUP_PLAN_INVALID', '檢討歷史容量不正確');
    for (const [index, revision] of metadataRevisions.entries()) {
      if (
        !revision ||
        Object.keys(revision).some((key) => !['revision', 'recordedAt', 'tradeLinks', 'review'].includes(key)) ||
        revision.revision !== index + 1 ||
        typeof revision.recordedAt !== 'string' ||
        !Number.isFinite(Date.parse(revision.recordedAt)) ||
        (index && Date.parse(revision.recordedAt) < Date.parse(metadataRevisions[index - 1].recordedAt))
      )
        throw tradePlanError('BACKUP_PLAN_INVALID', '檢討歷史時間或序號不一致');
      validateSavedTradeLinks(revision.tradeLinks);
      validateTradePlanReview(revision.review, null, now, true);
    }
    const tradeLinks = validateSavedTradeLinks(raw.tradeLinks ?? []),
      review = validateTradePlanReview(raw.review, null, now, true);
    assertTradePlanLinkBrokerAccounts(tradeLinks);
    for (const link of [...tradeLinks, ...metadataRevisions.flatMap((revision) => revision.tradeLinks)])
      if (link.snapshot.code !== identity.code || link.snapshot.market !== identity.exchange)
        throw tradePlanError('BACKUP_PLAN_INVALID', '歷史成交關聯股票或市場不符');
    const latest = metadataRevisions.at(-1);
    if (
      latest
        ? stableJson(latest.tradeLinks) !== stableJson(tradeLinks) ||
          stableJson(latest.review) !== stableJson(review)
        : tradeLinks.length || review
    )
      throw tradePlanError('BACKUP_PLAN_INVALID', '檢討與關聯歷史不一致');
    const metadata = ['tradeLinks', 'review', 'metadataRevisions'].some((key) => Object.hasOwn(raw, key))
      ? { tradeLinks, review, metadataRevisions: cloneJson(metadataRevisions) }
      : {};
    return {
      ...identity,
      ...cloneJson(previous.intent),
      ...metadata,
      createdAt: raw.createdAt,
      updatedAt: raw.updatedAt,
      initial: cloneJson(raw.initial),
      revisions: cloneJson(raw.revisions),
      activation,
      source: identity.signalId
        ? {
            signalId: identity.signalId,
            captureId: identity.sourceCaptureId,
            capturedReference: cloneJson(raw.source.capturedReference),
            verification: 'unverified-import',
          }
        : null,
      provenance: { kind: 'imported', importedAt: now, historicalEvidence: 'unverified' },
    };
  });
  const canonical = { schemaVersion: 1, plans };
  assertTradePlanCapacity(canonical);
  return canonical;
}
