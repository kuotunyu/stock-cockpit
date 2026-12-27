// 只載入發布規則。無需啟動 HTTP、建立測試帳號或準備資料庫。
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  currentVerificationIdentity, priceVerificationIdentity, issuedVerificationIdentity,
  verificationIdentity, verificationModelKey, verificationPublicationKey,
  verificationInputContent, canonicalVerificationScope, isCanonicalVerificationScope,
  isVerificationComplete, publicationKind,
} from '../../verification-policy.mjs';

test('舊資料只用公式版本補選股軸，巢狀身份的明示欄位優先', () => {
  const legacy = verificationIdentity({ formulaVersion: 'old', identity: { entryModel: 'close' } });
  assert.equal(legacy.selectionVersion, 'old');
  assert.equal(legacy.entryModel, 'close');
  assert.equal(Object.values(legacy).filter(value => value === 'legacy-unknown').length, 5);
  assert.equal(verificationIdentity({ formulaVersion: 'old', identity: { selectionVersion: 'new' } }).selectionVersion, 'new');
});

test('發布鍵沿用原本的日期與欄位排序，評估版本只改變模型鍵', () => {
  const key = '{"selectionVersion":"v1","strategy":"swing","tradeDate":"2026-09-04"}';
  for (const date of ['20260904', '2026-09-04', '115/09/04']) {
    assert.equal(verificationPublicationKey('swing', date, 'v1'), key);
  }
  for (const strategy of ['overnight', 'swing']) {
    const price = priceVerificationIdentity(strategy);
    const holding = currentVerificationIdentity(strategy);
    assert.equal(price.selectionVersion, holding.selectionVersion);
    assert.notEqual(verificationModelKey(price), verificationModelKey(holding));
    const issued = issuedVerificationIdentity(holding, true);
    assert.equal(issued.entryModel, 'next-open-price-observation');
    assert.equal(issued.returnBasis, 'adjusted-reference-price');
    assert.equal(holding.returnBasis, 'cash-holding-return');
  }
});

test('輸入比對排除採集時間，保留來源日期、計畫價與陣列順序', () => {
  const picks = [{ code: '2330', plan: { entry: 100, generatedAt: 'a' } }, { code: '1101' }];
  const body = { asOf: '20260904', picks, source: { fetchedAt: 'b', observedAt: 'c', date: '20260904' } };
  const before = structuredClone(body);
  assert.deepEqual(verificationInputContent(body), {
    asOf: '20260904', picks: [{ code: '2330', plan: { entry: 100 } }, { code: '1101' }], source: { date: '20260904' },
  });
  assert.deepEqual(body, before);
});

test('完整零檔可正式發布，未知版本、候選未完成或來源全失敗時不可', () => {
  const date = '2026-09-04';
  const coverage = { complete: true, markets: { twse: { asOf: date }, tpex: { asOf: date } } };
  const empty = { coverage, scanQuality: { reliable: true, candidateCount: 0, completedCount: 0 }, candidatePool: [], inputEvidence: [] };
  assert.equal(isVerificationComplete(empty, date, 'v1'), true);
  assert.equal(isVerificationComplete(empty, date, 'legacy-unknown'), false);
  const candidate = { code: '2330', exchange: 'TWSE', candidateRank: 1, price: 100, source: 'TWSE', sourceAsOf: date };
  const row = { ...empty, candidatePool: [candidate], scanQuality: { reliable: true, candidateCount: 1, completedCount: 1 } };
  for (const outcome of ['scan-incomplete', 'source-error', 'no-match']) {
    const inputEvidence = [{ code: candidate.code, exchange: candidate.exchange, outcome }];
    assert.equal(isVerificationComplete({ ...row, inputEvidence }, date, 'v1'), outcome === 'no-match');
  }
});

test('新增版本先判完整性，再判正式範圍，最後才區分首次與更正', () => {
  const scope = canonicalVerificationScope('swing');
  assert.ok(isCanonicalVerificationScope('swing', Object.fromEntries(Object.entries(scope).reverse())));
  assert.equal(isCanonicalVerificationScope('swing', { ...scope, limit: 1 }), false);
  for (const hasFormal of [true, false]) {
    assert.equal(publicationKind({ complete: false, canonical: false, hasFormal }), 'provisional');
    assert.equal(publicationKind({ complete: true, canonical: false, hasFormal }), 'research');
    assert.equal(publicationKind({ complete: true, canonical: true, hasFormal }), hasFormal ? 'correction' : 'formal');
  }
});
