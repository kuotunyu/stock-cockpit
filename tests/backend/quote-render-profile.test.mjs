import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { intervalMs, splitTrace } from '../../scripts/profile-quotes.mjs';
import { describeSamples } from '../../scripts/verification-measurement.mjs';

test('將同一條時間線裁切並合併重疊區間，避免把子事件算兩次', () => {
  const events = [[3000, 4000], [0, 2200], [5000, 1000], [8000, 5000], [1200, 400]]
    .map(([ts, dur]) => ({ ts, dur }));
  assert.equal(intervalMs(events, 1000, 9000), 6.2);
  assert.equal(intervalMs([], 1000, 9000), 0);
});

test('只比對相同頁面的主執行緒，分開回傳前後，拒絕缺漏或重複的標記', () => {
  const event = (name, ts, dur) => ({ pid: 1, tid: 1, ph: 'X', name, ts, dur });
  const marks = ['start', 'returned', 'end'].map((key, i) =>
    ({ ...event('quote-' + key, i * 10000), cat: 'blink.user_timing' }));
  const events = [...marks, event('Layout', 8000, 5000), event('Paint', 12000, 2000),
    event('Layerize', 15000, 7000), { ...event('Layout', 10000, 10000), tid: 2 },
    { ...event('Layout', 10000, 10000), pid: 2 }];
  assert.deepEqual(splitTrace(events, 'quote'), {
    UpdateLayoutTree: 0, Layout: 3, Paint: 2, PrePaint: 0, Layerize: 5, combined: 9,
    afterReturn: 10, duringJs: 2,
  });
  assert.throws(() => splitTrace(events.slice(1), 'quote'), /quote-start/);
  assert.throws(() => splitTrace([...events, marks[1]], 'quote'), /quote-returned/);
});

test('從同一批合成頁面的逐輪樣本重算報告，三次追蹤分開列中位數', async () => {
  const read = name => readFile(new URL('../../docs/' + name, import.meta.url), 'utf8');
  const { plan, records, columns, traceColumns } = JSON.parse(await read('benchmarks/quote-render-a6aaaa0.json'));
  assert.deepEqual(columns, ['js', 'twoRaf', 'old', 'template', 'dom', 'fresh']);
  assert.deepEqual(records.map(r => [r.count, r.mode, r.action].join(' ')),
    plan.order.flatMap(group => [group + ' update', group + ' sort']));
  assert.equal(new Set(plan.order).size, 4);
  const one = n => n.toFixed(1);
  const expected = [];
  for (const r of records) {
    const prefix = [r.count, r.mode === 'defer' ? '延後' : '原版', r.action === 'update' ? '更新' : '排序'];
    assert.equal(r.samples.length, 50);
    for (const [js, total, old, template, dom, fresh] of r.samples) {
      assert.ok(total >= js && js >= old + template + dom + fresh - 1e-6);
    }
    const js = describeSamples(r.samples.map(row => row[0]));
    const frame = describeSamples(r.samples.map(row => row[1]));
    const above = frame.raw.filter(x => x > plan.thresholds.twoRafP95Ms).length;
    expected.push([...prefix, ...[js.p50, js.p95, frame.p50, frame.p95].map(one), above + ' / 50']);
    const index = frame.raw.map((_, i) => i).sort((a,b) => frame.raw[a] - frame.raw[b])[47];
    const [sync, total, old, template, dom, fresh] = r.samples[index];
    expected.push([...prefix, index + 1, ...[old, template, dom, fresh,
      sync - old - template - dom - fresh, total - sync, total].map(one)]);
    assert.equal(r.traces.length, 3);
    for (const trace of r.traces) {
      assert.equal(trace.length, traceColumns.length);
      assert.ok(trace.every(x => Number.isFinite(x) && x >= 0));
      assert.ok(trace[5] >= Math.max(...trace.slice(0, 5)) && trace[5] <= trace[6]);
    }
    expected.push([...prefix, ...traceColumns.map((_, i) => one(r.traces.map(t => t[i]).sort((a,b) => a - b)[1]))]);
  }
  const rows = (await read('quote-render.md')).split(/\r?\n/).filter(line => /^\| (260|1000) \|/.test(line));
  assert.equal(rows.length, 24);
  assert.deepEqual(rows.sort(), expected.map(parts => '| ' + parts.join(' | ') + ' |').sort());
});
