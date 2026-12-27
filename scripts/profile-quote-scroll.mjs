// 選用的連續捲動壓力測試。每個版本與瀏覽器各開一個獨立程序，避免互搶資源。
/* global el, document, requestAnimationFrame, stocks, renderLiveDataUpdate, dataState, autoRefreshInFlight */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chromium, webkit } from 'playwright';
import { createBrowserFixture } from '../tests/helpers/browser-fixtures.mjs';
import { prepareQuoteList } from './profile-quotes.mjs';
import { withExpectedFixtureDiagnostic } from './verification-measurement.mjs';

const base = '9d7c8f1c18646ad66a61b0b3ee78cf756a3e848e';
const flags = process.argv.slice(2);
assert.ok(flags.every(arg => ['--base', '--webkit'].includes(arg)));
const baseline = flags.includes('--base');
const browserType = flags.includes('--webkit') ? webkit : chromium;

async function scrollAndRefresh() {
  const list = el.screenerRows;
  const panel = list.closest('.screen');
  const rect = panel.getBoundingClientRect();
  const frame = () => new Promise(done => requestAnimationFrame(done));
  const steps = Math.ceil((panel.scrollHeight - panel.clientHeight) / 480);
  const intervals = [];
  let previous = await frame();
  let missing = 0, wrongOrder = 0, skippedGraph = 0, last = 0;
  for (let i = 1; i <= 2 * steps; i++) {
    panel.scrollTop = Math.min(i, 2 * steps - i) * 480;
    const now = await frame();
    intervals.push(now - previous);
    previous = now;
    const row = document.elementFromPoint(rect.left + 110, rect.top + rect.height / 2)?.closest('.stock-row');
    if (!row?.querySelector('.quote-stock-open') || !row.querySelector('.price-chip')?.textContent) {
      missing++;
      continue;
    }
    const code = Number(row.dataset.code);
    if (i <= steps ? code < last : code > last) wrongOrder++;
    last = code;
    if (!row.querySelector('svg').checkVisibility({ contentVisibilityAuto: true })) skippedGraph++;
  }
  const middle = () => list.children[500];
  middle().scrollIntoView({ block: 'center', behavior: 'instant' });
  await frame();
  await frame();
  const top = middle().getBoundingClientRect().top;
  stocks[500].price = 103;
  renderLiveDataUpdate();
  await frame();
  await frame();
  const sorted = [...intervals].sort((a, b) => a - b);
  return {
    intervals, p95Ms: sorted[Math.ceil(sorted.length * 0.95) - 1], missing, wrongOrder, skippedGraph,
    deltaPx: middle().getBoundingClientRect().top - top, price: middle().querySelector('.price-chip').textContent,
  };
}

let fixture;
try {
  await withExpectedFixtureDiagnostic(async () => {
    fixture = await createBrowserFixture({ scenario: 'populated', browserType });
  }, { kind: 'admin' });
  const { context, page, browser } = fixture;
  await context.tracing.stop();
  // 只替換隔離測試頁的兩個資產。歷史版本與新版共用原本的伺服器和模擬 API。
  if (baseline) {
    for (const file of ['app.js', 'styles.css']) {
      const body = execFileSync('git', ['show', base + ':' + file], { maxBuffer: 3_000_000 });
      const contentType = file === 'app.js' ? 'text/javascript' : 'text/css';
      await page.route(new URL(file, page.url()).href, route => route.fulfill({ body, contentType }));
    }
    await page.reload();
  }
  await page.waitForFunction(() => !dataState.loading && stocks.length && !autoRefreshInFlight);
  await page.evaluate(prepareQuoteList, { count: 1000 });
  const result = await page.evaluate(scrollAndRefresh);
  console.log(JSON.stringify({ version: browser.version(), baseline, viewport: page.viewportSize(), ...result }));
  assert.ok(result.intervals.length > 0);
  assert.equal(result.missing + result.wrongOrder + result.skippedGraph, 0);
  assert.equal(result.price, '103');
  if (!baseline) assert.ok(Math.abs(result.deltaPx) <= 1);
} finally {
  await fixture?.close();
}
