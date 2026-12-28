import { SECURITY_CODE_PATTERN } from './quote-quality.mjs';
import { cloneJson } from './verification-metrics.mjs';
import { toTaipeiCompactDate, compactToIsoDate } from './date-utils.mjs';

// ===== 個人交易計畫：使用者意圖與不可變的首次啟用證據 =====
export const TRADE_PLAN_LIMIT = 1000;
export const TRADE_PLAN_REVISION_LIMIT = 100;
const TRADE_PLAN_MAX_BYTES = 120 * 1024;
export const TRADE_PLAN_INTENT_KEYS = Object.freeze([
  'status',
  'entryPrice',
  'entryLow',
  'entryHigh',
  'stopPrice',
  'targetPrice',
  'quantity',
  'riskBudgetCash',
  'expiresOn',
  'invalidationReason',
  'reason',
]);
export const TRADE_PLAN_IDENTITY_KEYS = Object.freeze([
  'planId',
  'code',
  'exchange',
  'strategy',
  'scenario',
  'signalId',
  'sourceCaptureId',
]);
export const TRADE_PLAN_SERVER_KEYS = Object.freeze([
  'createdAt',
  'updatedAt',
  'initial',
  'activation',
  'revisions',
  'source',
  'provenance',
  'metadataRevisions',
]);
export function emptyTradePlans() {
  return { schemaVersion: 1, plans: [] };
}
export function assertTradePlanCapacity(payload) {
  // 集合 PUT 仍是 128 KiB；預留 envelope 與匯入 provenance 後，合法資源必須能再送出。
  const importedProjection = {
    schemaVersion: 1,
    plans: payload.plans.map((plan) => ({
      ...plan,
      source: plan.source ? { ...plan.source, verification: 'unverified-import' } : null,
      provenance: { kind: 'imported', importedAt: '2000-01-01T00:00:00.000Z', historicalEvidence: 'unverified' },
    })),
  };
  const bytes = Math.max(
    Buffer.byteLength(JSON.stringify(payload), 'utf8'),
    Buffer.byteLength(JSON.stringify(importedProjection), 'utf8'),
  );
  if (bytes > TRADE_PLAN_MAX_BYTES)
    throw tradePlanError(
      'PLAN_STORAGE_TOO_LARGE',
      '計畫與完整歷史超過 120 KiB 容量，未修改資料；可匯出保留全部內容，匯出不會自動騰出容量',
    );
}
export function tradePlanError(code, message) {
  return Object.assign(new Error(message), { code, status: 422, details: undefined });
}
export function tradePlanIntent(raw, { now, activating = false, historical = false } = {}) {
  if (!['draft', 'active', 'closed', 'cancelled'].includes(raw.status))
    throw tradePlanError('PLAN_INVALID', '計畫狀態不正確');
  const intent = { status: raw.status };
  for (const key of [
    'entryPrice',
    'entryLow',
    'entryHigh',
    'stopPrice',
    'targetPrice',
    'quantity',
    'riskBudgetCash',
  ]) {
    const value = raw[key] ?? null;
    if (
      value !== null &&
      (typeof value !== 'number' ||
        !Number.isFinite(value) ||
        value <= 0 ||
        (key === 'quantity' && !Number.isSafeInteger(value)))
    ) {
      throw tradePlanError('PLAN_INVALID', `${key} 必須是正數${key === 'quantity' ? '整數股數' : ''}`);
    }
    intent[key] = value;
  }
  for (const key of ['reason', 'invalidationReason']) {
    const value = raw[key] ?? '';
    if (typeof value !== 'string' || value.length > 1000)
      throw tradePlanError('PLAN_INVALID', `${key} 上限 1000 字`);
    intent[key] = value;
  }
  const expiresOn = raw.expiresOn ?? null;
  if (
    expiresOn !== null &&
    (typeof expiresOn !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(expiresOn) ||
      !Number.isFinite(Date.parse(expiresOn)) ||
      new Date(expiresOn).toISOString().slice(0, 10) !== expiresOn)
  ) {
    throw tradePlanError('PLAN_INVALID', '有效期必須是有效日期');
  }
  intent.expiresOn = expiresOn;
  if (
    (intent.entryLow === null) !== (intent.entryHigh === null) ||
    (intent.entryLow !== null && intent.entryLow > intent.entryHigh) ||
    (intent.entryLow !== null &&
      intent.entryPrice !== null &&
      (intent.entryPrice < intent.entryLow || intent.entryPrice > intent.entryHigh))
  ) {
    throw tradePlanError('PLAN_INVALID', '進場區間須成對，且參考進場價須位於區間內');
  }
  if (intent.targetPrice !== null && intent.entryPrice !== null && intent.targetPrice <= intent.entryPrice)
    throw tradePlanError('PLAN_INVALID', '目標價須高於參考進場價');
  if (
    raw.status === 'active' &&
    ['entryPrice', 'stopPrice', 'quantity', 'expiresOn'].some((key) => intent[key] === null)
  ) {
    throw tradePlanError('PLAN_ACTIVE_INCOMPLETE', '啟用需要進場價、停損、股數與有效期');
  }
  if (activating && !(intent.entryPrice > intent.stopPrice))
    throw tradePlanError('PLAN_INVALID', '首次啟用停損須低於進場價');
  if (!historical && raw.status === 'active' && expiresOn < compactToIsoDate(toTaipeiCompactDate(new Date(now))))
    throw tradePlanError('PLAN_EXPIRED', '啟用計畫的有效期已過');
  return intent;
}
export function tradePlanIdentity(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    throw tradePlanError('PLAN_INVALID', '計畫必須是物件');
  const identity = Object.fromEntries(TRADE_PLAN_IDENTITY_KEYS.map((key) => [key, raw[key] ?? null]));
  if (
    typeof identity.planId !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(identity.planId) ||
    typeof identity.code !== 'string' ||
    !SECURITY_CODE_PATTERN.test(identity.code) ||
    !['TWSE', 'TPEx'].includes(identity.exchange) ||
    !['overnight', 'swing'].includes(identity.strategy) ||
    (identity.scenario !== null &&
      (typeof identity.scenario !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(identity.scenario))) ||
    [identity.signalId, identity.sourceCaptureId].some(
      (value) => value !== null && (typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value)),
    ) ||
    (identity.signalId === null) !== (identity.sourceCaptureId === null)
  )
    throw tradePlanError('PLAN_INVALID', '計畫識別／股票／市場／策略格式不正確');
  return identity;
}
export function tradePlanActivation(snapshot) {
  const riskPerShare = snapshot.intent.entryPrice - snapshot.intent.stopPrice;
  const riskAmount = riskPerShare * snapshot.intent.quantity;
  if (!Number.isFinite(riskAmount) || riskAmount <= 0)
    throw tradePlanError('PLAN_INVALID', '初始計畫風險超出有效範圍');
  return { ...cloneJson(snapshot), riskPerShare, riskAmount };
}

// 身分與狀態皆由呼叫端核對。結案後仍可補檢討，不能再修改交易條件。
export function canTransitionPlan(from, to) {
  switch (from) {
    case null:
      return to === 'draft' || to === 'active';
    case 'draft':
      return ['draft', 'active', 'cancelled'].includes(to);
    case 'active':
      return ['active', 'closed', 'cancelled'].includes(to);
    default:
      return false;
  }
}
