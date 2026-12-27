// 用同一批輸入比較不同變動比例。計時外逐檔驗證內容與節點身分。
/* global dataState, stocks, autoRefreshInFlight, el, document, renderLiveDataUpdate,
   requestAnimationFrame, formatQuotePrice, formatSignedPercent, signalFromChange, formatOptionalNumber, matchMedia */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createBrowserFixture } from '../tests/helpers/browser-fixtures.mjs';
import { MEASUREMENT, withExpectedFixtureDiagnostic } from './verification-measurement.mjs';
import { prepareQuoteList } from './profile-quotes.mjs';

const base = '18d30aa068dedafdea7d4ee26f357fdb633f2d55';
const args = process.argv.slice(2);
const count = Number(args[0]);
const flags = args.slice(1);
assert.ok([260, 1000].includes(count) && new Set(flags).size === flags.length &&
  flags.every(flag => ['--base', '--reduce', '--reverse-only'].includes(flag)),
  '用法：node scripts/profile-quote-updates.mjs 260|1000 [--base] [--reduce] [--reverse-only]');
const baseline = flags.includes('--base');
const reduce = flags.includes('--reduce');

async function measureUpdates({ count, scenario, reduce, baseline, warmup, repeats }) {
  const list = el.screenerRows;
  const changed = typeof scenario === 'number' ? scenario : count;
  const snapshot = () => new Map([...list.children].map((row, index) => [row.dataset.code, {
    row, index, button: row.querySelector('.quote-stock-open'), path: row.querySelector('svg .spark-line'),
  }]));
  const frame = () => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
  const samples = [];
  let previous = snapshot();
  if (matchMedia('(prefers-reduced-motion: reduce)').matches !== reduce ||
      !list.offsetWidth || previous.size !== count || list.querySelectorAll('.surv-tag.is-attention').length !== count) {
    throw new Error('起始清單與測試條件不符');
  }
  for (let tick = 0; tick < repeats + warmup; tick++) {
    const touched = new Set();
    // 37 和兩種列數都互質，單輪不會重複選到同一檔。每次選中就翻轉方向。
    for (let i = 0; i < changed; i++) {
      const index = (tick * 17 + i * 37) % count;
      const stock = stocks[index];
      touched.add(stock.code);
      // rotate 每輪讓九組中的一組從頭移到尾，reverse 則讓八組的排行完全反轉。
      let change = stock.change > 0 ? -3 : 3;
      if (scenario === 'rotate') change = (tick + index) % 9 - 4;
      if (scenario === 'reverse') change = (index % 4 + 1) * (index % 8 < 4 ? 1 : -1) * (tick % 2 ? -1 : 1);
      stock.change = stock.changePct = change;
      stock.signal = signalFromChange(change);
      if (scenario === 'rotate' || scenario === 'reverse') {
        stock.unit = 1 + (index + tick) % 10;
        stock.total += stock.unit;
      }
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
    for (const [code, { row, button, path }] of current) {
      const prev = previous.get(code);
      if (tick > 0 && changed === count && (prev.index !== index) !== (scenario !== count)) {
        throw new Error('整批換序情境不符 ' + code);
      }
      const stock = ranked[index++];
      const reused = prev.row === row;
      if (reused) retained++;
      if (reused !== (!baseline || !touched.has(code)) || reused !== (button === prev.button) ||
          reused !== (path === prev.path) || code !== stock.code || !path?.getAttribute('d') ||
          row.querySelector('.price-chip').textContent !== formatQuotePrice(stock.price) ||
          row.querySelector('.quote-change').textContent !== formatSignedPercent(stock.change) ||
          row.children[3].firstElementChild.textContent !== formatOptionalNumber(stock.unit) ||
          row.children[3].lastElementChild.textContent !== formatOptionalNumber(stock.total) ||
          button.dataset.code !== code) {
        throw new Error('行情、列序或節點身分有誤 ' + code);
      }
    }
    previous = current;
    if (tick >= warmup) samples.push([returned - start, end - start, retained]);
  }
  return { scenario, samples };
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
  await page.emulateMedia({ reducedMotion: reduce ? 'reduce' : 'no-preference' });
  if (baseline) {
    for (const file of ['app.js', 'styles.css']) {
      const body = execFileSync('git', ['show', base + ':' + file], { maxBuffer: 3_000_000 });
      const contentType = file === 'app.js' ? 'text/javascript' : 'text/css';
      await page.route(new URL(file, page.url()).href, route => route.fulfill({ body, contentType }));
    }
  }
  const { warmup, repeats } = MEASUREMENT;
  const groups = [];
  const scenarios = reduce ? [count, 'rotate', 'reverse'] : [0, 1, count / 10, count, 'rotate', 'reverse'];
  for (const scenario of scenarios) {
    if (flags.includes('--reverse-only') && scenario !== 'reverse') continue;
    await page.reload();
    await page.waitForFunction(() => !dataState.loading && stocks.length && !autoRefreshInFlight);
    await page.evaluate(prepareQuoteList, { count });
    groups.push(await page.evaluate(measureUpdates, { count, scenario, reduce, baseline, warmup, repeats }));
  }
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ count, baseline, reduce, chromium: browser.version(), viewport: page.viewportSize(), warmup, repeats, groups }));
} finally {
  await fixture?.close();
}
