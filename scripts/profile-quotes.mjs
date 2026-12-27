// 只在可拋棄的離線 Chromium 執行，量測正式盤中選股畫面，不修改 app.js。
/* global autoRefreshInFlight:writable, stocks, state, dataState, el, render, renderLiveDataUpdate,
   refreshLiveData, document, window, requestAnimationFrame, Element, formatSignedPercent, formatQuotePrice */
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createBrowserFixture } from '../tests/helpers/browser-fixtures.mjs';
import { MEASUREMENT, withExpectedFixtureDiagnostic } from './verification-measurement.mjs';

const sizes = [260, 1000];
const actions = ['update', 'sort'];
const traceNames = ['UpdateLayoutTree', 'Layout', 'PrePaint', 'Paint', 'Layerize'];

export async function prepareQuoteList({ count, defer = false }) {
  await document.fonts.ready;
  // 先用原始小清單走過一次含模擬 API 的輪詢，再固定輸入以隔離 renderer。
  await refreshLiveData();
  autoRefreshInFlight = true;
  if (defer) {
    // 只在診斷頁重試整列延後，正式版不會套用這條規則。
    const sheet = document.querySelector('link[href="styles.css"]').sheet;
    sheet.insertRule('#screenerRows > .stock-row { content-visibility: auto; contain-intrinsic-block-size: auto 94px; }', sheet.cssRules.length);
  }
  const template = stocks[0];
  stocks.splice(0, stocks.length, ...Array.from({ length: count }, (_, i) => ({
    ...template, code: String(1000 + i), name: '合成候選' + i, sourceKind: 'realtime',
    price: 100 * (1 + i % 4), change: 0, high: 104 * (1 + i % 4), low: 96 * (1 + i % 4),
    priceStale: false, total: 10000 + i, unit: 5, watchLists: [1],
    spark: [98, 100, 99, 101, 100].map(p => p * (1 + i % 4)),
  })));
  Object.assign(state, {
    screen: 'screener', universe: 'turnover', strategy: '量能熱區', direction: 'all', sort: 'price',
    sortDir: 'desc', watchOnly: false, showSurveillance: true, minTurnover: 0, search: '', selectedCode: '',
  });
  render();
  await document.fonts.ready;
  await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
  if (window.getComputedStyle(el.screenerRows.lastElementChild).contentVisibility !== (defer ? 'auto' : 'visible')) {
    throw new Error('清單的 content-visibility 與實驗條件不符');
  }
}

// 計時到表頭、顯示值準備與套用 DOM 的邊界，不在每列內插入計時器。
async function measure({ count, warmup, repeats, trace }) {
  const container = el.screenerRows;
  const sort = document.querySelector('.screener-screen .table-head [data-sort="price"]');
  const table = container.closest('.table-scroller');
  if (!sort?.offsetWidth || !container.offsetWidth) throw new Error('盤中選股清單未顯示');
  const original = window.syncQuoteTableHeader;
  const patch = window.patchScreenerRows;
  const html = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
  if (typeof original !== 'function' || typeof patch !== 'function' ||
      !html?.set || Object.hasOwn(container, 'innerHTML')) throw new Error('量測位置改變');
  const frame = () => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
  const samples = { update: [], sort: [] };
  let marks = null;
  function verify(direction) {
    const rows = container.children;
    const ordered = [...stocks].sort((a, b) =>
      (direction === 'asc' ? a.change - b.change : b.change - a.change) || Number(a.code) - Number(b.code));
    const headers = table.querySelectorAll('[role="columnheader"][aria-sort]');
    const aria = direction === 'asc' ? 'ascending' : 'descending';
    if (headers.length !== 1 || headers[0].getAttribute('aria-sort') !== aria || !headers[0].contains(sort) ||
        rows.length !== count || ordered.length !== count || state.sort !== 'price' || state.sortDir !== direction) {
      throw new Error('實際列數或排序狀態錯誤');
    }
    for (let i = 0; i < count; i++) {
      if (rows[i].dataset.code !== ordered[i].code) throw new Error('排序或同漲幅的代碼順序錯誤');
    }
    for (const i of [0, Math.floor(count / 2), count - 1]) {
      const row = rows[i], stock = ordered[i];
      if (!row.matches('.stock-row[role=row]') || row.querySelectorAll('[role=cell]').length !== 6 ||
          row.querySelectorAll('button.quote-stock-open').length !== 1 || !row.querySelector('svg .spark-line') ||
          row.querySelector('.price-chip').textContent !== formatQuotePrice(stock.price) ||
          row.querySelector('.quote-change').textContent !== formatSignedPercent(stock.change)) {
        throw new Error('報價、走勢圖或表格語意錯誤 ' + i);
      }
    }
  }
  function stamp(key) {
    if (!marks) return;
    if (key in marks) throw new Error('重複呼叫 ' + key);
    marks[key] = performance.now();
  }
  try {
    window.syncQuoteTableHeader = function (target) {
      if (target !== container || !marks) return original(target);
      stamp('header');
      original(target);
      stamp('headerEnd');
    };
    window.patchScreenerRows = function (...args) {
      if (args[0] !== container || !marks) return patch(...args);
      stamp('dom');
      const applied = patch(...args);
      if (!applied) throw new Error('純行情更新意外退回整表重建');
      stamp('domEnd');
      marks.mode = 'patch';
      return applied;
    };
    Object.defineProperty(container, 'innerHTML', { ...html, set(value) {
      stamp('dom');
      html.set.call(this, value);
      stamp('domEnd');
      if (marks) marks.mode = 'rebuild';
    } });
    sort.focus({ preventScroll: true });
    for (let i = 0; i < warmup + repeats; i++) {
      for (const action of ['update', 'sort']) {
        const direction = action === 'update' ? state.sortDir : state.sortDir === 'desc' ? 'asc' : 'desc';
        if (action === 'update') {
          stocks.forEach((stock, j) => {
            stock.change = stock.changePct = (i + j) % 9 - 4;
            // 不同基準價讓「按價格」和「按漲跌幅」產生不同列序。
            stock.price = stock.spark[4] = (100 + stock.change) * (1 + j % 4);
          });
        }
        const label = 'quote-' + action + '-' + i;
        marks = {};
        if (trace) performance.mark(label + '-start');
        const start = performance.now();
        if (action === 'update') renderLiveDataUpdate();
        else sort.click();
        const end = performance.now();
        if (trace) performance.mark(label + '-returned');
        const m = marks;
        marks = null;
        await frame();
        const ready = performance.now();
        if (trace) performance.mark(label + '-end');
        verify(direction);
        if (m.mode !== (action === 'update' ? 'patch' : 'rebuild')) throw new Error('更新或排序量測路徑不符');
        const edges = [start, m.header, m.headerEnd, m.dom, m.domEnd, end, ready];
        if (!edges.every((n, j) => Number.isFinite(n) && (!j || n >= edges[j - 1]))) throw new Error('時間戳缺漏或倒序');
        if (i < warmup) continue;
        samples[action].push({
          mode: m.mode, js: end - start, twoRaf: ready - start, header: m.headerEnd - m.header,
          prepare: m.dom - m.headerEnd, dom: m.domEnd - m.dom,
        });
      }
    }
    return samples;
  } finally {
    window.syncQuoteTableHeader = original;
    window.patchScreenerRows = patch;
    delete container.innerHTML;
  }
}

// 只計入這個頁面主執行緒與測量窗口重疊的事件。父子 Paint 事件重疊區段只能算一次。
export function intervalMs(events, start, end) {
  let cursor = start, duration = 0;
  for (const event of [...events].sort((a, b) => a.ts - b.ts)) {
    const right = Math.min(end, event.ts + event.dur);
    duration += Math.max(0, right - Math.max(cursor, event.ts));
    cursor = Math.max(cursor, right);
  }
  return duration / 1000;
}

export function splitTrace(events, label) {
  const [start, returned, end] = ['start', 'returned', 'end'].map(suffix => {
    const found = events.filter(e => e.name === label + '-' + suffix && e.cat === 'blink.user_timing');
    assert.equal(found.length, 1, label + '-' + suffix);
    return found[0];
  });
  const same = e => e.pid === start.pid && e.tid === start.tid;
  assert.ok(same(returned) && same(end) && start.ts < returned.ts && returned.ts < end.ts);
  const work = events.filter(e => same(e) && e.ph === 'X' && e.dur > 0 && traceNames.includes(e.name));
  const times = Object.fromEntries(traceNames.map(name =>
    [name, intervalMs(work.filter(e => e.name === name), returned.ts, end.ts)]));
  return { ...times, combined: intervalMs(work, returned.ts, end.ts), afterReturn: (end.ts - returned.ts) / 1000,
    duringJs: intervalMs(work, start.ts, returned.ts) };
}

async function traceFrames(page, count, repeats) {
  const cdp = await page.context().newCDPSession(page);
  const events = [];
  try {
    cdp.on('Tracing.dataCollected', ({ value }) => {
      for (const e of value) if (traceNames.includes(e.name) || e.name?.startsWith('quote-')) events.push(e);
    });
    const finished = new Promise(done => cdp.once('Tracing.tracingComplete', done));
    await cdp.send('Tracing.start', { transferMode: 'ReportEvents',
      traceConfig: { includedCategories: ['devtools.timeline', 'blink.user_timing'] } });
    try {
      await page.evaluate(measure, { count, repeats, warmup: 0, trace: true });
    } finally {
      await cdp.send('Tracing.end');
    }
    let timeout;
    try {
      const deadline = new Promise((_, reject) => {
        timeout = setTimeout(() => reject(new Error('等待 Chromium 追蹤結果逾時')), 15000);
      });
      assert.ok(!(await Promise.race([finished, deadline])).dataLossOccurred, '追蹤資料遺失');
    } finally {
      clearTimeout(timeout);
    }
    return Object.fromEntries(actions.map(action => [action,
      Array.from({ length: repeats }, (_, i) => splitTrace(events, 'quote-' + action + '-' + i))]));
  } finally {
    await cdp.detach();
  }
}

// 計時結束才操作明細。讓第一檔移到另一個順位，核對輸入內容和焦點仍屬於它。
function verifyLiveDraft() {
  const opener = () => el.screenerRows.querySelector('.quote-stock-open[data-code="1000"]');
  const alert = () => document.querySelector('#detailPanel [data-alert-form][data-alert-code="1000"]');
  opener().click();
  const { price, op } = alert().elements;
  price.value = '88.5';
  op.value = '<=';
  const update = change => {
    stocks[0].price = 100 + change;
    stocks[0].change = stocks[0].changePct = change;
    renderLiveDataUpdate();
    if (alert()?.elements.price.value !== '88.5' || alert()?.elements.op.value !== '<=' ||
        opener().closest('.stock-row').querySelector('.price-chip').textContent !== formatQuotePrice(100 + change)) {
      throw new Error('即時更新遺失草稿或行情');
    }
  };
  price.focus();
  update(4);
  if (document.activeElement !== price) throw new Error('輸入焦點遺失');
  const wasFirst = opener().closest('.stock-row') === el.screenerRows.firstElementChild;
  opener().focus({ preventScroll: true });
  update(-4);
  if (document.activeElement !== opener() || wasFirst === (opener().closest('.stock-row') === el.screenerRows.firstElementChild)) {
    throw new Error('更新後焦點未跟隨股票移動');
  }
}

async function checkScroll(defer) {
  const last = el.screenerRows.lastElementChild;
  const button = last.querySelector('button.quote-stock-open');
  const graph = last.querySelector('.spark-cell svg');
  const visible = node => node.checkVisibility({ contentVisibilityAuto: true });
  const deferred = !visible(graph);
  if (!defer && (!visible(button) || deferred)) throw new Error('正式版不應略過個股按鈕或走勢圖');
  last.scrollIntoView({ block: 'center', behavior: 'instant' });
  // 跳過整張表時，瀏覽器可能要到下一次可見性判定才啟用 SVG。這段獨立於更新和排序計時。
  let frames = 0;
  do {
    await new Promise(done => requestAnimationFrame(done));
    frames++;
  } while (frames < 60 && (!visible(graph) || !visible(button)));
  const rect = button.getBoundingClientRect();
  if (!visible(button) || !visible(graph) || rect.width <= 0 ||
      rect.top < 0 || rect.bottom > window.innerHeight || button.dataset.code !== last.dataset.code) {
    throw new Error('捲至末列後，個股按鈕或走勢圖不可見');
  }
  return { skippedOffscreen: deferred, jumpFrames: frames };
}

export async function profileQuotes(count, { smoke = false, defer = false } = {}) {
  assert.ok(smoke ? count === 20 : sizes.includes(count), '只接受 260 或 1000 列');
  let fixture;
  const errors = [];
  try {
    await withExpectedFixtureDiagnostic(async () => {
      fixture = await createBrowserFixture({ scenario: 'populated' });
    }, { kind: 'admin' });
    const { page, context, browser, apiCalls } = fixture;
    await context.tracing.stop();
    page.on('pageerror', e => errors.push(e.message));
    await page.waitForFunction(() => !dataState.loading && stocks.length && !autoRefreshInFlight);
    const before = apiCalls.length;
    await page.evaluate(prepareQuoteList, { count, defer });
    assert.ok(apiCalls.slice(before).some(name => name.includes('/api/quotes')));
    const options = smoke ? { warmup: 1, repeats: 2 } : { warmup: MEASUREMENT.warmup, repeats: MEASUREMENT.repeats };
    const samples = await page.evaluate(measure, { ...options, count, trace: false });
    const traces = await traceFrames(page, count, smoke ? 1 : 3);
    if (!smoke) {
      for (const trace of [...traces.update, ...traces.sort]) {
        assert.ok(trace.Layout > 0 && trace.Paint > 0 && trace.Layerize > 0, '追蹤未涵蓋排版、繪製與圖層劃分');
      }
    }
    const { skippedOffscreen, jumpFrames } = await page.evaluate(checkScroll, defer);
    if (!smoke) assert.equal(skippedOffscreen, defer, '末列的繪製狀態與實驗設定不符');
    await page.evaluate(verifyLiveDraft);
    assert.deepEqual(errors, []);
    return { count, defer, skippedOffscreen, jumpFrames, chromium: browser.version(), viewport: page.viewportSize(), ...options, samples, traces };
  } finally {
    await fixture?.close();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  assert.ok(args.length === 1 || (args.length === 2 && args[1] === '--defer'));
  const result = await profileQuotes(Number(args[0]), { defer: args[1] === '--defer' });
  console.log(JSON.stringify(result));
}
