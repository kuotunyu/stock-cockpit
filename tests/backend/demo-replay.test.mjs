import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, rm } from 'node:fs/promises';
import { importServer } from '../helpers/test-server.mjs';

const traces = JSON.parse(await readFile(new URL('../../demo/traces.json', import.meta.url), 'utf8'));
const { mod, mock, dataDir } = await importServer();
after(async () => {
  await mod.shutdownServer();
  mock.restore();
  await rm(dataDir, { recursive: true, force: true });
});

// 與 verification-publication 的合成輸入相同，只驗發布順序，不跑選股或推算績效。
const inputs = { A: [['2330', 100]], B: [['2330', 200], ['1101', 100]] };
function swingBody(rows) {
  return {
    asOf: '2026-09-04', formulaVersion: mod.SWING_FORMULA_VERSION,
    requestScope: mod.canonicalVerificationScope('swing'), coverage: { complete: true },
    scanQuality: { candidateCount: rows.length, completedCount: rows.length, reliable: true, coverageRate: 100 },
    picks: rows.map(([code, entry]) => ({
      code, name: code, exchange: 'TWSE', scenario: { key: 'midBandDefense' },
      plan: { entry, structuralStop: 95, target: 110 },
    })),
  };
}

for (const order of ['ABA', 'BAB']) {
  test(`公開示範 ${order} 逐步符合後端發布結果，重送不增加版本、不改原清單`, () => {
    const db = {};
    let first, original;
    const trail = [...order].map((letter, index) => {
      const before = Object.keys(db.verificationPublications?.captures ?? {});
      const result = mod.publishVerification(db, 'swing', swingBody(inputs[letter]));
      const store = db.verificationPublications;
      const rows = db.swingVerification['20260904'];
      if (index === 0) {
        first = result;
        original = structuredClone(rows);
      }
      assert.equal(store.current[first.publicationKey], first.captureId);
      assert.deepEqual(rows, original);
      const retained = rows.map(row => [row.code, row.originalEntry]);
      assert.deepEqual(retained, inputs[order[0]]);
      const revisions = Object.keys(store.captures).length;
      assert.equal(revisions, index === 0 ? 1 : 2);
      if (index === 2) assert.deepEqual(result, first);
      return {
        letter, received: inputs[letter], retained, kind: result.kind,
        revisions, revision: result.revision, reused: before.includes(result.captureId),
      };
    });
    assert.deepEqual(trail, traces[order]);
  });
}
