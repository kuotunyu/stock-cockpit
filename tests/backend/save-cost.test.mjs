// 只核對插入點與同一請求的時間邊界，不在 CI 執行整批計時。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { instrumentServer, splitPut, summarizePuts } from '../../scripts/profile-save.mjs';
import { describeSamples } from '../../scripts/verification-measurement.mjs';

test('兩組共用相同計時點，只有輸出縮排不同，原始碼變動時拒絕缺漏或多義的插入點', async () => {
  const source = await readFile(new URL('../../persistence.mjs', import.meta.url), 'utf8');
  const pretty = instrumentServer(source, 'pretty');
  const compact = instrumentServer(source, 'compact');
  assert.ok(pretty.includes('JSON.stringify(db, null, 2)'));
  assert.equal(compact, pretty.replace('JSON.stringify(db, null, 2)', 'JSON.stringify(db)'));
  assert.equal(instrumentServer(source.replaceAll(/\r?\n/g, '\r\n'), 'pretty'), pretty);
  const key = 'await enqueueSave(draft, true);';
  assert.throws(() => instrumentServer(source.replace(key, ''), 'pretty'), /唯一量測位置/);
  assert.throws(() => instrumentServer(source + key, 'pretty'), /唯一量測位置/);
  assert.throws(() => instrumentServer(source, 'other'));
});

test('送出到回應的每段時間只算一次，缺段、倒序或超過 HTTP 總時間一律拒絕', () => {
  const request = { start: 10, ms: 43 };
  const marks = {
    beforeQueue: 17, queue: 28, load: 28, draftStringify: 30, draftParse: 35,
    mutateAndPrepare: 36, serialize: 41, prepareFile: 42, write: 45, sync: 46,
    close: 47, rename: 48, directory: 49, publish: 50,
  };
  const { total, ...parts } = splitPut(request, marks);
  assert.equal(total, 43);
  assert.equal(parts.beforeQueue, 7);
  assert.equal(parts.queue, 11);
  assert.equal(parts.draftStringify + parts.draftParse, 7);
  assert.equal(parts.response, 3);
  assert.equal(Object.values(parts).reduce((a, b) => a + b), total);
  for (const invalid of [{ write: undefined }, { queue: 16 }, { publish: 54 }]) {
    assert.throws(() => splitPut(request, { ...marks, ...invalid }), /時間戳/);
  }
});

test('依同一輪 PUT 總時間取第 48 筆，保留原始順序與那筆實際等待', () => {
  const rows = Array.from({ length: 50 }, (_, i) => ({ total: 100 - i, queue: i }));
  const { p50, p95, atP95 } = summarizePuts(rows);
  assert.equal(p50, 75);
  assert.equal(p95, 98);
  assert.equal(atP95, 2);
  assert.equal(rows[atP95].queue, 2);
  assert.equal(summarizePuts(rows.map(() => ({ total: 100 }))).atP95, 47);
  assert.throws(() => summarizePuts(rows.slice(1)));
});

test('由公開樣本重算兩張表，慢速案例的各分段都來自同一筆請求', async () => {
  const read = name => readFile(new URL('../../docs/' + name, import.meta.url), 'utf8');
  const { columns, records, order } = JSON.parse(await read('benchmarks/save-cost-7481979.json'));
  const reference = JSON.parse(await read('benchmarks/verification-78c7f8c.json'));
  const fingerprint = reference.records.find(r => r.days === 20).evidenceFingerprint;
  assert.deepEqual(records.map(r => ['20', r.format, r.layout].join(' ')), order);
  assert.deepEqual(new Set(order), new Set(['20 raw pretty', '20 raw compact', '20 packed pretty', '20 packed compact']));
  const expected = [];
  const one = n => n.toFixed(1);
  for (const r of records) {
    assert.equal(r.evidenceFingerprint, fingerprint);
    const summarize = rows => summarizePuts(rows.map(values => {
      assert.equal(values.length, columns.length);
      assert.ok(values.every(n => Number.isFinite(n) && n >= 0));
      assert.ok(Math.abs(values[0] - values.slice(1).reduce((a,b) => a+b)) < 0.00001);
      return Object.fromEntries(columns.map((key, i) => [key, values[i]]));
    }));
    const isolated = summarize(r.isolated);
    const queued = summarize(r.queued);
    assert.equal(r.concurrentGetMs.length, 50);
    const get = describeSamples(r.concurrentGetMs);
    const row = queued.rows[queued.atP95];
    const rest = row.load + row.mutateAndPrepare + row.prepareFile + row.close +
      row.directory + row.publish + row.response;
    expected.push([r.format, r.layout, (r.databaseBytes / 1048576).toFixed(2),
      ...[isolated.p95, queued.p50, queued.p95, get.p95].map(one)]);
    expected.push([r.format, r.layout, queued.atP95 + 1, ...[row.beforeQueue, row.queue,
      row.draftStringify + row.draftParse, row.serialize, row.write, row.sync, row.rename, rest].map(one)]);
  }
  const published = (await read('save-cost.md')).split(/\r?\n/).filter(line => /^\| (raw|packed) \|/.test(line));
  assert.equal(published.length, 8);
  assert.deepEqual(published.sort(), expected.map(parts => '| ' + parts.join(' | ') + ' |').sort());
});
