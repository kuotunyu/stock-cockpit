// 只檢查公開樣本與報告的一致性。CI 不重新計時，也不以機器速度判定通過。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describeSamples } from '../../scripts/verification-measurement.mjs';

const read = name => readFile(new URL('../../docs/' + name, import.meta.url), 'utf8');
const { plan, records } = JSON.parse(await read('benchmarks/verification-78c7f8c.json'));
const report = await read('performance.md');
const decimal = value => value.toFixed(1);

test('效能報告逐組配對相同的合成證據，保留樣本與實驗順序', () => {
  assert.deepEqual(records.map(r => r.days + ' ' + r.format), plan.order);
  assert.equal(records.length, 6);
  for (const days of [1, 5, 20]) {
    const pair = records.filter(r => r.days === days);
    assert.equal(pair.length, 2);
    assert.deepEqual(pair.map(r => r.format).sort(), ['packed', 'raw']);
    assert.match(pair[0].evidenceFingerprint, /^[0-9a-f]{64}$/);
    assert.equal(pair[0].evidenceFingerprint, pair[1].evidenceFingerprint);
    for (const r of pair) {
      assert.equal(r.candidates, 500 * (days + 1));
      assert.equal(r.completedMemos, days * 2);
      assert.equal(r.pendingMemos, 2);
      assert.equal(r.packedMemos, r.format === 'raw' ? 0 : r.completedMemos);
      assert.equal(r.checks.evidenceRoundTrip, r.format === 'packed' ? true : null);
      for (const key of ['summaryInvariant', 'stableRootIdentity', 'pendingInvisible', 'failed503Invisible', 'stale409', 'recovery', 'restartAgreement']) {
        assert.equal(r.checks[key], true, key);
      }
    }
  }
});

test('從 50 筆暖機後樣本重算兩張表，啟動時間只列各次結果', () => {
  const rows = [];
  for (const r of records) {
    const percentile = (key, name = 'p95') => {
      assert.equal(r[key].length, 50);
      return decimal(describeSamples(r[key])[name]);
    };
    const both = key => percentile(key, 'p50') + ' / ' + percentile(key);
    assert.equal(r.readyMs.length, 3);
    rows.push([r.days, r.format, (r.databaseBytes / 1048576).toFixed(2),
      both('isolatedPutMs'), both('queuedPutMs'), percentile('concurrentGetMs')]);
    rows.push([r.days, r.format, percentile('saveMs'), percentile('summaryMs'), r.readyMs.map(decimal).join('、')]);
  }
  const published = report.split(/\r?\n/).filter(line => /^\| \d+ \| (?:raw|packed) \|/.test(line));
  assert.deepEqual(published.sort(), rows.map(row => '| ' + row.join(' | ') + ' |').sort());
});
