// 用同一批輸入比較不同變動比例。計時外逐檔驗證內容與節點身分。
/* global dataState, stocks, autoRefreshInFlight, el, document, renderLiveDataUpdate,
   requestAnimationFrame, formatQuotePrice, formatSignedPercent */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createBrowserFixture } from '../tests/helpers/browser-fixtures.mjs';
import { MEASUREMENT, withExpectedFixtureDiagnostic } from './verification-measurement.mjs';
import { prepareQuoteList } from './profile-quotes.mjs';

const base = '7d06440ebd9166c3800e6d40cfb1d80b41dabada';
const args = process.argv.slice(2);
const count = Number(args[0]);
assert.ok([260, 1000].includes(count) && (args.length === 1 || (args.length === 2 && args[1] === '--base')),
  '用法：node scripts/profile-quote-updates.mjs 260|1000 [--base]');
const baseline = args[1] === '--base';

async function measureUpdates({ count, changed, baseline, warmup, repeats }) {
  const list = el.screenerRows;
  const snapshot = () => new Map([...list.children].map(row => [row.dataset.code, row]));
  const frame = () => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
  const samples = [];
  let previous = snapshot();
  if (!list.offsetWidth || previous.size !== count || list.querySelectorAll('.surv-tag.is-attention').length !== count) {
    throw new Error('起始清單與測試條件不符');
  }
  for (let tick = 0; tick < repeats + warmup; tick++) {
    const touched = new Set();
    // 37 和兩種列數都互質，單輪不會重複選到同一檔。每次選中就翻轉方向。
    for (let i = 0; i < changed; i++) {
      const index = (tick * 17 + i * 37) % count;
      const stock = stocks[index];
      touched.add(stock.code);
      stock.change = stock.changePct = stock.change > 0 ? -3 : 3;
      stock.price = stock.spark[4] = (100 + stock.change) * (1 + index % 4);
    }
    const start = performance.now();
    renderLiveDataUpdate();
    const returned = performance.now();
    await frame();
    const end = performance.now();

    const current = snapshot();
    const ranked = [...stocks].sort((a, b) => b.change - a.change || Number(a.code) - Number(b.code));
    if (touched.size !== changed || current.size !== count || list.childElementCount !== count ||
        !document.querySelector('.screener-screen [aria-sort="descending"] [data-sort="price"]')) {
      throw new Error('變動檔數、清單長度或表頭排序錯誤');
    }
    let retained = 0, index = 0;
    for (const [code, row] of current) {
      const stock = ranked[index++];
      const reused = previous.get(code) === row;
      if (reused) retained++;
      if (reused !== (!baseline && !touched.has(code)) || code !== stock.code ||
          row.querySelector('.price-chip').textContent !== formatQuotePrice(stock.price) ||
          row.querySelector('.quote-change').textContent !== formatSignedPercent(stock.change) ||
          row.querySelector('.quote-stock-open').dataset.code !== code) {
        throw new Error('行情、列序或節點身分有誤 ' + code);
      }
    }
    previous = current;
    if (tick >= warmup) samples.push([returned - start, end - start, retained]);
  }
  return { changed, samples };
}

let fixture;
try {
  await withExpectedFixtureDiagnostic(async () => {
    fixture = await createBrowserFixture({ scenario: 'populated' });
  }, { kind: 'admin' });
  const { page, context, browser } = fixture;
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await context.tracing.stop();
  if (baseline) {
    const body = execFileSync('git', ['show', base + ':app.js'], { maxBuffer: 3_000_000 });
    await page.route(new URL('app.js', page.url()).href,
      route => route.fulfill({ body, contentType: 'text/javascript' }));
  }
  const { warmup, repeats } = MEASUREMENT;
  const groups = [];
  for (const changed of [0, 1, count / 10, count]) {
    await page.reload();
    await page.waitForFunction(() => !dataState.loading && stocks.length && !autoRefreshInFlight);
    await page.evaluate(prepareQuoteList, { count });
    groups.push(await page.evaluate(measureUpdates, { count, changed, baseline, warmup, repeats }));
  }
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ count, baseline, chromium: browser.version(), viewport: page.viewportSize(), warmup, repeats, groups }));
} finally {
  await fixture?.close();
}
