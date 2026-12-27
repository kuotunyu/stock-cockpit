// 比較同一組合成股票、動態效果偏好與更新順序的原版和新版。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describeSamples } from '../../scripts/verification-measurement.mjs';

test('從 1,700 筆樣本重算整批更新與反轉複測，每輪核對沿用列數', async () => {
  const read = name => readFile(new URL('../../docs/' + name, import.meta.url), 'utf8');
  const { plan, records, columns, confirmation } = JSON.parse(await read('benchmarks/quote-bulk-18d30aa.json'));
  assert.deepEqual(columns, ['js', 'twoRaf', 'retainedRows']);
  assert.deepEqual(plan.order, ['260 base', '260 bulk', '1000 bulk', '1000 base', '1000 base reduce', '1000 bulk reduce']);
  assert.equal(plan.thresholds.twoRafP95Ms, 300);
  const expected = plan.order.flatMap(label => {
    const [size, mode, preference] = label.split(' ');
    const count = Number(size);
    const reduce = preference === 'reduce';
    const scenarios = reduce ? [] : [0, 1, count / 10];
    return [...scenarios, count, 'rotate', 'reverse'].map(scenario => ({ count, mode, reduce, scenario }));
  });
  assert.deepEqual(records.map(({ samples, ...keys }) => keys), expected);

  function metrics({ samples, count, scenario, mode }) {
    const changed = typeof scenario === 'number' ? scenario : count;
    assert.equal(samples.length, 50);
    for (const [js, elapsed, retained] of samples) {
      assert.ok(js > 0 && elapsed >= js && Number.isFinite(elapsed));
      assert.equal(retained, mode === 'base' ? count - changed : count);
    }
    const js = describeSamples(samples.map(row => row[0]));
    const total = describeSamples(samples.map(row => row[1]));
    return [js.p95.toFixed(1), total.p50.toFixed(1), total.p95.toFixed(1),
      total.raw.filter(ms => ms > plan.thresholds.twoRafP95Ms).length];
  }
  const rows = records.filter(group => group.mode === 'base').map(base => {
    const { count, reduce, scenario } = base;
    const next = records.find(r => r.mode === 'bulk' && r.count === count && r.reduce === reduce && r.scenario === scenario);
    const before = metrics(base);
    const after = metrics(next);
    const label = { rotate: '全變輪換', reverse: '全變反轉' }[scenario] ??
      (scenario === count ? '全變原序' : scenario + ' 檔');
    const pairs = before.map((n, i) => n + ' → ' + after[i]);
    return '| ' + [count, reduce ? '減少' : '一般', label, ...pairs].join(' | ') + ' |';
  });
  const report = (await read('quote-bulk.md')).split(/\r?\n/);
  assert.deepEqual(report.filter(line => /^\| (260|1000) \|/.test(line)), rows);

  assert.deepEqual(confirmation.plan.order, ['base', 'bulk', 'bulk', 'base']);
  assert.deepEqual(confirmation.records.map(group => group.mode), confirmation.plan.order);
  const extra = confirmation.records.map((group, i) => {
    assert.equal(group.count, 1000);
    assert.equal(group.scenario, 'reverse');
    assert.equal(group.reduce, false);
    const label = group.mode === 'base' ? '原版' : '新版';
    return '| ' + [i + 1, label, ...metrics(group)].join(' | ') + ' |';
  });
  assert.deepEqual(report.filter(line => /^\| [1-4] \| (原版|新版) \|/.test(line)), extra);
});
