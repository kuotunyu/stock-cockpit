// 從一般動態效果的逐筆樣本重算 Pages 顯示的兩版 twoRaf p95，排除減少動態效果及反轉複測。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('展示頁的 12 組行情比較符合原始量測，每版各取 50 筆的第 48 筆', async () => {
  const read = async path => JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'));
  const { plan, columns, records } = await read('../../docs/benchmarks/quote-bulk-18d30aa.json');
  assert.equal(plan.base, '18d30aa068dedafdea7d4ee26f357fdb633f2d55');
  assert.equal(plan.repeats, 50);
  assert.deepEqual(columns, ['js', 'twoRaf', 'retainedRows']);

  const normal = records.filter(row => row.reduce === false);
  assert.equal(normal.length, 24);
  const expected = {};
  for (const count of [260, 1000]) {
    const scenarios = { none: 0, one: 1, ten: count / 10, all: count, rotate: 'rotate', reverse: 'reverse' };
    expected[count] = {};
    for (const [key, scenario] of Object.entries(scenarios)) {
      expected[count][key] = ['base', 'bulk'].map(mode => {
        const label = `${count} ${key} ${mode}`;
        const groups = normal.filter(r => r.count === count && r.mode === mode && r.scenario === scenario);
        assert.equal(groups.length, 1, label);
        const { samples } = groups[0];
        assert.equal(samples.length, plan.repeats, label);
        const times = samples.map(([js, twoRaf]) => {
          assert.ok(Number.isFinite(js) && js > 0 && Number.isFinite(twoRaf) && twoRaf >= js, label);
          return twoRaf;
        }).sort((a, b) => a - b);
        const rank = Math.ceil(times.length * 0.95);
        return Number(times[rank - 1].toFixed(1));
      });
    }
  }
  assert.deepEqual(await read('../../demo/lab-results.json'), expected);
});
