import { SECURITY_CODE_PATTERN } from './quote-quality.mjs';
import { isValidCompactCalendarDate } from './verification-calendar.mjs';
import { cloneJson } from './verification-metrics.mjs';
import { toTaipeiCompactDate } from './date-utils.mjs';
import { stableJson } from './stable-json.mjs';
import { createHash } from 'node:crypto';
import { TRADE_PLAN_REVISION_LIMIT, tradePlanError } from './trade-plan-policy.mjs';

export const TRADE_PLAN_METADATA_KEYS = Object.freeze(['tradeLinks', 'review']);
const TRADE_PLAN_REVIEW_DECISIONS = ['conditions-changed', 'execution-deviation', 'insufficient-data', 'no-entry'];
const TRADE_PLAN_LINK_LIMIT = 100;
function tradeLinkSnapshot(record) {
  const keys = [
    'id',
    'code',
    'market',
    'brokerAccountId',
    'side',
    'shares',
    'price',
    'date',
    'tradeDate',
    'executedAt',
    'session',
    'instrumentType',
    'grossAmountTwd',
    'fee',
    'tax',
    'feeSource',
    'taxSource',
    'feeRuleId',
    'taxRuleId',
  ];
  return {
    ...Object.fromEntries(keys.map((key) => [key, record[key] ?? null])),
    timePrecision: record.executedAt ? 'entered-timestamp' : 'date-only',
  };
}
function tradeLinkFingerprint(snapshot) {
  return createHash('sha256').update(stableJson(snapshot)).digest('hex');
}
function tradeLinkStatus(link, records) {
  const record = records.find((item) => item.id === link.tradeId);
  return !record
    ? 'source-deleted'
    : tradeLinkFingerprint(tradeLinkSnapshot(record)) !== link.fingerprint
      ? 'source-changed'
      : 'valid';
}
export function validateTradePlanReview(raw, prior, now, portable = false) {
  if (raw == null) return null;
  if (
    !raw ||
    typeof raw !== 'object' ||
    Array.isArray(raw) ||
    Object.keys(raw).some((key) => !['decision', 'reason', 'reviewedAt'].includes(key)) ||
    !TRADE_PLAN_REVIEW_DECISIONS.includes(raw.decision) ||
    typeof raw.reason !== 'string' ||
    raw.reason.length > 1000
  )
    throw tradePlanError('PLAN_REVIEW_INVALID', '請選擇檢討分類，說明上限 1000 字');
  const unchanged = prior && raw.decision === prior.decision && raw.reason === prior.reason;
  if (portable && (typeof raw.reviewedAt !== 'string' || !Number.isFinite(Date.parse(raw.reviewedAt))))
    throw tradePlanError('BACKUP_PLAN_INVALID', '檢討時間不正確');
  if (!portable && Object.hasOwn(raw, 'reviewedAt') && raw.reviewedAt !== prior?.reviewedAt)
    throw tradePlanError('PLAN_HISTORY_IMMUTABLE', '不可指定檢討時間');
  return {
    decision: raw.decision,
    reason: raw.reason,
    reviewedAt: portable ? raw.reviewedAt : unchanged ? prior.reviewedAt : now,
  };
}
export function validateSavedTradeLinks(links) {
  if (!Array.isArray(links) || links.length > TRADE_PLAN_LINK_LIMIT)
    throw tradePlanError('PLAN_LINK_INVALID', '每個計畫最多關聯 100 筆成交');
  const seen = new Set();
  for (const link of links) {
    if (
      !link ||
      Object.keys(link).some(
        (key) => !['tradeId', 'allocatedShares', 'snapshot', 'fingerprint', 'linkedAt'].includes(key),
      ) ||
      typeof link.tradeId !== 'string' ||
      !link.tradeId ||
      link.tradeId.length > 48 ||
      seen.has(link.tradeId) ||
      !Number.isSafeInteger(link.allocatedShares) ||
      link.allocatedShares <= 0 ||
      !link.snapshot ||
      link.snapshot.id !== link.tradeId ||
      !['buy', 'sell'].includes(link.snapshot.side) ||
      !SECURITY_CODE_PATTERN.test(link.snapshot.code) ||
      !['TWSE', 'TPEx'].includes(link.snapshot.market) ||
      !isValidCompactCalendarDate(link.snapshot.date) ||
      link.snapshot.tradeDate !== link.snapshot.date ||
      typeof link.snapshot.brokerAccountId !== 'string' ||
      link.snapshot.brokerAccountId.length > 48 ||
      !Number.isSafeInteger(link.snapshot.shares) ||
      link.snapshot.shares < link.allocatedShares ||
      !Number.isFinite(link.snapshot.price) ||
      link.snapshot.price <= 0 ||
      ['grossAmountTwd', 'fee', 'tax'].some(
        (key) => link.snapshot[key] !== null && (!Number.isFinite(link.snapshot[key]) || link.snapshot[key] < 0),
      ) ||
      stableJson(tradeLinkSnapshot(link.snapshot)) !== stableJson(link.snapshot) ||
      tradeLinkFingerprint(link.snapshot) !== link.fingerprint ||
      typeof link.linkedAt !== 'string' ||
      !Number.isFinite(Date.parse(link.linkedAt))
    )
      throw tradePlanError('PLAN_LINK_INVALID', '成交關聯快照或份額不正確');
    seen.add(link.tradeId);
  }
  return cloneJson(links);
}
// 只約束目前同時存在的分配；不同時期已解除的 audit 不合併檢查券商。
export function assertTradePlanLinkBrokerAccounts(links) {
  const knownAccounts = new Set(
    links
      .map((link) => link.snapshot.brokerAccountId)
      .filter((id) => id && !['default', 'unknown', 'legacy-unknown'].includes(id)),
  );
  if (
    knownAccounts.size > 1 ||
    (knownAccounts.size && links.some((link) => link.snapshot.brokerAccountId === 'default'))
  )
    throw tradePlanError('PLAN_LINK_ACCOUNT_INVALID', '同一計畫的成交須使用相同券商帳號');
}
export function canonicalizeTradePlanMetadata(raw, prior, plan, records, now) {
  const supplied = raw.tradeLinks ?? prior?.tradeLinks ?? [];
  if (!Array.isArray(supplied) || supplied.length > TRADE_PLAN_LINK_LIMIT)
    throw tradePlanError('PLAN_LINK_INVALID', '每個計畫最多關聯 100 筆成交');
  const links = supplied.map((link) => {
    const old = prior?.tradeLinks?.find((item) => item.tradeId === link?.tradeId);
    if (old && stableJson(link) === stableJson(old)) return cloneJson(old);
    if (
      !link ||
      Object.keys(link).some((key) => !['tradeId', 'allocatedShares'].includes(key)) ||
      typeof link.tradeId !== 'string' ||
      !Number.isSafeInteger(link.allocatedShares) ||
      link.allocatedShares <= 0
    )
      throw tradePlanError('PLAN_LINK_INVALID', '新關聯只能指定成交與正整數股數');
    const record = records.find((item) => item.id === link.tradeId);
    if (!record) throw tradePlanError('PLAN_LINK_SOURCE_MISSING', '本人帳本找不到來源成交');
    if (record.code !== plan.code || record.market !== plan.exchange || !['buy', 'sell'].includes(record.side))
      throw tradePlanError('PLAN_LINK_IDENTITY_INVALID', '來源成交股票、市場或買賣別不符；未知市場須先在帳本確認');
    if (link.allocatedShares > record.shares)
      throw tradePlanError('PLAN_LINK_OVERALLOCATED', '關聯股數超過來源成交');
    const executed = record.executedAt ? Date.parse(record.executedAt) : null;
    if (
      executed !== null &&
      (!Number.isFinite(executed) ||
        !/(Z|[+-]\d{2}:\d{2})$/.test(record.executedAt) ||
        executed > Date.parse(now) ||
        toTaipeiCompactDate(new Date(executed)) !== record.date ||
        (plan.provenance?.kind === 'server-authored' && executed < Date.parse(plan.createdAt)))
    )
      throw tradePlanError('PLAN_LINK_TIME_INVALID', '帳本輸入的成交時間早於本機計畫，或時間格式不完整');
    const snapshot = tradeLinkSnapshot(record);
    return {
      tradeId: link.tradeId,
      allocatedShares: link.allocatedShares,
      snapshot,
      fingerprint: tradeLinkFingerprint(snapshot),
      linkedAt: now,
    };
  });
  validateSavedTradeLinks(links);
  assertTradePlanLinkBrokerAccounts(links);
  const review = validateTradePlanReview(
    Object.hasOwn(raw, 'review') ? raw.review : prior?.review,
    prior?.review,
    now,
  );
  const history = cloneJson(prior?.metadataRevisions || []);
  if (
    stableJson(links) !== stableJson(prior?.tradeLinks || []) ||
    stableJson(review) !== stableJson(prior?.review || null)
  ) {
    if (history.length >= TRADE_PLAN_REVISION_LIMIT)
      throw tradePlanError(
        'PLAN_METADATA_LIMIT_EXCEEDED',
        '成交關聯與檢討已達 100 次修改上限，未修改資料；請匯出保留歷史',
      );
    history.push({
      revision: history.length + 1,
      recordedAt: now,
      tradeLinks: cloneJson(links),
      review: cloneJson(review),
    });
  }
  if (
    prior &&
    !Object.hasOwn(prior, 'tradeLinks') &&
    !Object.hasOwn(prior, 'review') &&
    !Object.hasOwn(prior, 'metadataRevisions') &&
    !links.length &&
    !review &&
    !history.length
  )
    return {};
  return { tradeLinks: links, review, metadataRevisions: history };
}
export function assertTradePlanLinkAllocations(payload, records) {
  const totals = new Map();
  for (const plan of payload.plans)
    for (const link of plan.tradeLinks || []) {
      // 修正／刪除後的舊證據不佔新的有效份額，也不能阻止使用者檢討或解除。
      if (tradeLinkStatus(link, records) !== 'valid') continue;
      const total = (totals.get(link.tradeId) || 0) + link.allocatedShares;
      if (total > link.snapshot.shares)
        throw tradePlanError('PLAN_LINK_OVERALLOCATED', '此成交在所有本人計畫的有效分配總股數超過實際股數');
      totals.set(link.tradeId, total);
    }
}
export function buildTradePlanLinkEvidence(payload, records = []) {
  return Object.fromEntries(
    payload.plans.map((plan) => {
      const links = (plan.tradeLinks || []).map((link) => ({
        ...cloneJson(link),
        status: tradeLinkStatus(link, records),
      }));
      return [plan.planId, summarizeLinkedTrades(plan, links)];
    }),
  );
}

// 只合計當下仍有效的分配。保留失效快照供核對，不把現金差額當成完整報酬。
function summarizeLinkedTrades(plan, links) {
  const valid = links.filter((link) => link.status === 'valid');
  const buys = valid.filter((link) => link.snapshot.side === 'buy'),
    sells = valid.filter((link) => link.snapshot.side === 'sell');
  const sum = (items, key) => items.reduce((n, item) => n + key(item), 0);
  const buyShares = sum(buys, (item) => item.allocatedShares),
    sellShares = sum(sells, (item) => item.allocatedShares);
  const moneyKnown = valid.every(
    (item) => Number.isFinite(item.snapshot.fee) && Number.isFinite(item.snapshot.tax),
  );
  const buyCash = moneyKnown ? sum(buys, allocatedCash) : null;
  const sellCash = moneyKnown ? sum(sells, allocatedCash) : null;
  const chronology =
    plan.provenance?.kind === 'server-authored' &&
    plan.activation &&
    buys.length &&
    buys.every(
      (item) =>
        item.snapshot.timePrecision === 'entered-timestamp' &&
        Date.parse(item.snapshot.executedAt) > Date.parse(plan.activation.recordedAt) &&
        item.snapshot.price > plan.activation.intent.stopPrice,
    );
  const completeLinks = links.length === valid.length;
  const reasons = ['corporate-action-and-receivable-coverage-unknown'];
  if (!links.length) reasons.push('no-linked-trades');
  if (!completeLinks) reasons.push('invalidated-links');
  if (buyShares !== sellShares) reasons.push('open-or-partial-allocation');
  if (links.some((item) => item.snapshot.timePrecision === 'date-only')) reasons.push('date-only-order-unknown');
  if (
    links.some(
      (item) =>
        !item.snapshot.brokerAccountId ||
        ['default', 'unknown', 'legacy-unknown'].includes(item.snapshot.brokerAccountId),
    )
  )
    reasons.push('broker-account-unconfirmed');
  if (!moneyKnown) reasons.push('fee-tax-unknown');
  return {
    links,
    buyShares,
    sellShares,
    buyCash,
    sellCash,
    cashDifference: moneyKnown && valid.length ? sellCash - buyCash : null,
    originalRiskCash:
      completeLinks && chronology
        ? sum(buys, (item) => (item.snapshot.price - plan.activation.intent.stopPrice) * item.allocatedShares)
        : null,
    planReturn: null,
    netR: null,
    reasons,
    timeBasis: 'entered-executedAt-not-independently-verified',
  };
}

function allocatedCash({ snapshot, allocatedShares }) {
  const gross = snapshot.grossAmountTwd ?? Math.round(snapshot.price * snapshot.shares * 100) / 100;
  const cash = snapshot.side === 'buy'
    ? gross + snapshot.fee + snapshot.tax
    : gross - snapshot.fee - snapshot.tax;
  return (cash * allocatedShares) / snapshot.shares;
}
