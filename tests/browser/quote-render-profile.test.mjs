// 小型接線測試只驗資料與計時邊界，不對 CI 設幀率或速度門檻。
import test from 'node:test';
import assert from 'node:assert/strict';
import { profileQuotes } from '../../scripts/profile-quotes.mjs';

test('真實盤中選股畫面可更新與切換漲跌幅排序，捲動和焦點檢查均可執行', async () => {
  const result = await profileQuotes(20, { smoke: true });
  for (const action of ['update', 'sort']) {
    assert.equal(result.samples[action].length, 2);
    for (const row of result.samples[action]) {
      assert.ok(row.twoRaf >= row.js);
      assert.equal(row.mode, action === 'update' ? 'patch' : 'rebuild');
      assert.ok(row.js >= row.header + row.prepare + row.dom - 1e-6);
    }
    const [trace] = result.traces[action];
    assert.ok(trace.combined <= trace.afterReturn);
  }
});
