import test from 'node:test';
import assert from 'node:assert/strict';
import { canTransitionPlan } from '../../trade-plan-policy.mjs';
import { canonicalizeTradePlans, validatePortableTradePlans } from '../../trade-plans.mjs';
import { buildTradePlanLinkEvidence } from '../../trade-review.mjs';
import '../../portfolio-risk.js';

const planId = '12345678-1234-4123-8123-123456789012';
const active = { planId, code: '2330', exchange: 'TWSE', strategy: 'swing', status: 'active',
  entryPrice: 100, stopPrice: 95, quantity: 1000, expiresOn: '2026-12-28' };
const buy = { id: 'b', code: active.code, market: active.exchange, brokerAccountId: 'example',
  side: 'buy', shares: 1000, price: 100, date: '20261222', tradeDate: '20261222',
  executedAt: '2026-12-22T02:00:00Z', session: 'regular', fee: 20, tax: 0,
  feeSource: 'manual', taxSource: 'manual' };
function save(previous, patch, hour) {
  const plan = { ...previous?.plans[0], ...patch };
  return canonicalizeTradePlans({ schemaVersion: 1, plans: [plan] }, previous,
    { records: [buy], now: '2026-12-22T0' + hour + ':00:00Z' });
}

test('建立、啟用及終止的狀態表同時約束日常保存與還原', () => {
  const states = ['draft', 'active', 'closed', 'cancelled'];
  for (const [from, expected] of [[null, ['draft', 'active']], ['draft', ['draft', 'active', 'cancelled']],
    ['active', ['active', 'closed', 'cancelled']], ['closed', []], ['cancelled', []]]) {
    assert.deepEqual(states.filter(to => canTransitionPlan(from, to)), expected);
  }
  const initial = save(undefined, active, 1);
  const closed = save(initial, { status: 'closed' }, 3);
  assert.throws(() => save(closed, { status: 'active' }, 4), { code: 'PLAN_TRANSITION_INVALID' });
  const tampered = structuredClone(closed);
  tampered.plans[0].revisions[0].intent.status = 'draft';
  assert.throws(() => validatePortableTradePlans(tampered), { code: 'BACKUP_PLAN_INVALID' });
});

test('移停不改啟用風險，部分成交按比例分攤，來源失效保留證據', () => {
  const initial = save(undefined, active, 1);
  const moved = save(initial, { stopPrice: 101, tradeLinks: [{ tradeId: 'b', allocatedShares: 400 }] }, 3);
  const evidence = (payload, records) => buildTradePlanLinkEvidence(payload, records)[planId];
  const current = evidence(moved, [buy]);
  assert.equal(moved.plans[0].activation.riskAmount, 5000);
  assert.equal(current.originalRiskCash, 2000);
  assert.equal(current.buyCash, 40008);
  assert.equal(current.planReturn, null);
  assert.equal(current.netR, null);
  assert.ok(current.reasons.includes('open-or-partial-allocation'));
  for (const records of [[], [{ ...buy, price: 102 }]]) {
    const stale = evidence(moved, records);
    assert.equal(stale.links[0].snapshot.price, 100);
    assert.equal(stale.originalRiskCash, null);
    assert.equal(stale.cashDifference, null);
  }
  const imported = validatePortableTradePlans(moved, '2026-12-23T00:00:00Z');
  assert.equal(evidence(imported, [buy]).originalRiskCash, null);
});

test('台北跨月重設月損判定，連虧獨立計算，停用門檻不提示', () => {
  const limits = { monthLossLimit: 5000, maxConsecutiveLosses: 3 };
  const card = { months: [{ key: '202612', realizedPnl: -5000 }], overall: { currentLossStreak: 3 } };
  const { evaluateLossLimits } = globalThis.Stock1Risk;
  assert.equal(evaluateLossLimits(card, limits, '20261231').monthLossReached, true);
  const next = evaluateLossLimits(card, limits, '20270101');
  assert.equal(next.monthLossReached, false);
  assert.equal(next.streakReached, true);
  assert.equal(evaluateLossLimits(card, {}, '20261231').streakReached, false);
});

test('持股市場只採單一明確來源，衝突和未知分開處理', () => {
  const holdings = ['2330', '6488', '9999'].map(code => ({ code, shares: 500 }));
  const records = [{ code: '2330', market: 'TWSE' }, { code: '2330', market: 'TPEx' },
    { code: '6488', market: 'TPEx' }, { code: '9999', market: 'unknown' }];
  const rows = globalThis.Stock1Risk.positionsFromLedger(holdings, records);
  assert.deepEqual(rows.map(r => [r.exchange, r.marketConflict]), [[null, true], ['TPEx', false], [null, false]]);
});
