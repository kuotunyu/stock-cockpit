// 公開示範的合成報價、排名與實際搬列數，使用純陣列重播正式頁面的倒序插入。
import test from 'node:test';
import assert from 'node:assert/strict';
import { scenario } from '../../demo/lab-model.mjs';

function checkQuotes(rows) {
  for (const [index, row] of rows.entries()) {
    const i = Number(row.code) - 1000;
    assert.match(row.code, /^1\d{3}$/);
    assert.equal(row.price, (100 + row.change) * (1 + i % 4));
    assert.match(row.path, /^M\d+,\d+( L\d+,\d+){15}$/);
    const points = row.path.slice(1).split(' L').map(point => point.split(',').map(Number));
    assert.ok(points.every(([x, y], j) => x >= 0 && x <= 96 && y >= 0 && y <= 28 && (!j || x > points[j - 1][0])));
    const prev = rows[index - 1];
    if (prev) assert.ok(prev.change > row.change || (prev.change === row.change && prev.code < row.code));
  }
}

function replay(before, after) {
  const order = before.map(row => row.code);
  for (let i = after.length - 1; i >= 0; i--) {
    const { code, moved } = after[i];
    if (!moved) continue;
    order.splice(order.indexOf(code), 1);
    const anchor = after[i + 1];
    order.splice(anchor ? order.indexOf(anchor.code) : order.length, 0, code);
  }
  return order;
}

for (const count of [260, 1000]) {
  // 只改第一檔時不用搬動。九組輪換只搬原首組，八組反轉最多保留一整組。
  for (const [key, changed, moved] of [
    ['none', 0, 0], ['one', 1, 0], ['ten', count / 10, count / 10 - 1], ['all', count, 0],
    ['rotate', count, Math.floor(count / 9)], ['reverse', count, count - Math.ceil(count / 8)],
  ]) {
    test(count + ' 檔 ' + key + ' 的報價、排名、搬列及新舊對應', () => {
      const result = scenario(count, key);
      const { before, after } = result;
      assert.equal(result.changed, changed);
      assert.equal(result.moved, moved);
      assert.equal(before.length, count);
      assert.equal(after.length, count);
      assert.equal(after.filter(row => row.changed).length, changed);
      assert.equal(after.filter(row => row.moved).length, moved);
      assert.deepEqual(before.map(row => row.code).sort(), Array.from({ length: count }, (_, i) => String(1000 + i)));
      assert.equal(new Set(after.map(row => row.beforeIndex)).size, count);
      checkQuotes(before);
      checkQuotes(after);

      const selected = new Set(Array.from({ length: changed }, (_, i) => i * 37 % count));
      for (const row of after) {
        const old = before[row.beforeIndex];
        const i = Number(row.code) - 1000;
        assert.equal(old.code, row.code);
        assert.equal(row.changed, selected.has(i));
        assert.equal(row.path !== old.path, row.changed);
        assert.equal(typeof row.moved, 'boolean');
        const grouped = key === 'rotate' || key === 'reverse';
        assert.equal(old.volume, 10000 + i + (grouped ? i % 10 + 1 : 0));
        assert.equal(row.volume, old.volume + (grouped ? (i + 1) % 10 + 1 : 0));
        if (key === 'rotate') {
          assert.equal(old.change, i % 9 - 4);
          assert.equal(row.change, old.change === 4 ? -4 : old.change + 1);
        } else if (key === 'reverse') {
          assert.equal(old.change, [1, 2, 3, 4, -1, -2, -3, -4][i % 8]);
          assert.equal(row.change, -old.change);
          assert.equal(row.moved, old.change !== 4);
        } else {
          assert.equal(old.change, key === 'all' ? -3 : 0);
          assert.equal(row.change, selected.has(i) ? 3 : 0);
        }
      }
      assert.deepEqual(replay(before, after), after.map(row => row.code));
    });
  }
}

test('同一組平盤資料每次重播一致，各代號走勢有別，拒絕未知情境', () => {
  const result = scenario(260, 'none');
  assert.deepEqual(result, scenario(260, 'none'));
  assert.equal(new Set(result.before.map(row => row.path)).size, 260);
  assert.throws(() => scenario('260', 'one'), RangeError);
  assert.throws(() => scenario(260, 'other'), RangeError);
});
