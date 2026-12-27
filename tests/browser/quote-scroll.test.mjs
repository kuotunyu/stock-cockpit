// 以正式樣式驗證長清單的捲動與更新，另可指定 WebKit 在本機交叉驗收。
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';
import { createBrowserFixture } from '../helpers/browser-fixtures.mjs';
import { prepareQuoteList } from '../../scripts/profile-quotes.mjs';

const engine = process.env.STOCK1_QUOTE_WEBKIT === '1' ? webkit : chromium;

// 每次畫面回呼捲 480px，抽驗視窗內命中的真實列。CI 不設幀率門檻。
async function fastScroll() {
  const list = el.screenerRows;
  const panel = list.closest('.screen');
  const bounds = panel.getBoundingClientRect();
  const origin = list.getBoundingClientRect().top - bounds.top + panel.scrollTop;
  const steps = Math.ceil((panel.scrollHeight - panel.clientHeight - origin) / 480);
  if (steps < 2) throw new Error('清單不足以測試捲動');
  let previous = 0;
  for (let i = 0; i <= 2 * steps; i++) {
    panel.scrollTop = origin + Math.min(i, 2 * steps - i) * 480;
    await new Promise(requestAnimationFrame);
    const row = document.elementFromPoint(bounds.left + 110, bounds.top + bounds.height / 2)?.closest('.stock-row');
    if (!row?.querySelector('.price-chip')?.textContent || !row.querySelector('.quote-stock-open')) {
      throw new Error('快速捲動找不到報價或個股按鈕');
    }
    const code = Number(row.dataset.code);
    if (i <= steps ? code < previous : code > previous) throw new Error('快速捲動時代號順序錯誤');
    previous = code;
    const graph = row.querySelector('svg');
    if (!graph.checkVisibility({ contentVisibilityAuto: true })) throw new Error('快速捲動時走勢圖未就緒');
  }
}

async function inspectList({ mobile, count, factor }) {
  const list = el.screenerRows;
  const frames = () => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
  // 持續放大行情文字。通用的逐節點工具在 innerHTML 更新後會先恢復原字級再量測，
  // 導致整張表暫時變矮，瀏覽器會截斷捲動位置。
  const sheet = document.querySelector('link[href="styles.css"]').sheet;
  const start = sheet.cssRules.length;
  const targets = ['.stock-name strong', '.stock-name > span', '.stock-reason', '.surv-tag', '.surv-note',
    '.price-chip', '.quote-change', '.quote-kind', '.metric-stack'];
  // 跨過手機斷點後先等新欄寬套用，沿用的舊列也必須能正確換行。
  renderLiveDataUpdate();
  await frames();
  const sizes = targets.map(s => parseFloat(getComputedStyle(list.querySelector(s)).fontSize));
  if (factor === 2) targets.forEach((s, i) => {
    sheet.insertRule('#screenerRows ' + s + ' {font-size:' + sizes[i] * 2 + 'px !important}', sheet.cssRules.length);
  });
  renderLiveDataUpdate();
  await frames();
  await document.fonts.ready;
  await frames();
  const verifySize = () => targets.forEach((s, i) => {
    const size = parseFloat(getComputedStyle(list.querySelector(s)).fontSize);
    if (!(Math.abs(size / sizes[i] - factor) < 0.01)) throw new Error('字體倍率錯誤 ' + s);
  });
  verifySize();
  list.firstElementChild.scrollIntoView({ block: 'center', behavior: 'instant' });
  await frames();
  const lastChart = () => list.lastElementChild.querySelector('svg .spark-line').getAttribute('d');
  const before = lastChart();
  stocks.at(-1).spark = factor === 1 ? [100, 102, 101] : [101, 100, 102];
  renderLiveDataUpdate();
  await frames();
  const expected = factor === 1 ? 'M2.0 45.0 L43.0 7.0 L84.0 26.0' : 'M2.0 26.0 L43.0 45.0 L84.0 7.0';
  const heights = () => [...list.children].map(row => row.getBoundingClientRect().height);
  const initial = heights();
  const cell = list.lastElementChild.querySelector('.spark-cell');
  const scope = [getComputedStyle(list).isolation, getComputedStyle(cell.querySelector('svg')).zIndex, getComputedStyle(cell).display];
  const anchor = Math.floor(count / 2);
  for (const i of [0, count - 1, 20, count - 4, 2, anchor]) {
    const row = list.children[i];
    row.scrollIntoView({ block: 'center', inline: 'start', behavior: 'instant' });
    await frames();
    const button = row.querySelector('.quote-stock-open');
    const rect = button.getBoundingClientRect();
    const main = button.parentElement.getBoundingClientRect();
    if (rect.top < main.top - 1 || rect.bottom > main.bottom + 1) throw new Error('股名或處置短註超出儲存格 ' + i);
    const graph = row.querySelector('svg');
    if (getComputedStyle(row).contentVisibility !== 'visible' || !rect.width || rect.bottom <= 0 ||
        rect.top >= innerHeight || button.dataset.code !== String(1000 + i)) throw new Error('捲動目標錯誤 ' + i);
    if (!mobile) {
      const box = graph.getBoundingClientRect();
      const slot = graph.parentElement.getBoundingClientRect();
      if (!box.height || box.top < slot.top || box.bottom > slot.bottom ||
          (graph.checkVisibility && !graph.checkVisibility({ contentVisibilityAuto: true }))) {
        throw new Error('捲到的走勢圖未就緒或超出儲存格 ' + i);
      }
    }
    if (i === count - 1 && (lastChart() === before || lastChart() !== expected)) throw new Error('畫面外更新的走勢圖未替換');
  }
  const target = () => list.children[anchor];
  const top = target().getBoundingClientRect().top;
  const scrolled = heights();
  target().querySelector('button').focus({ preventScroll: true });
  stocks[anchor].price = factor === 1 ? 105 : 106;
  renderLiveDataUpdate();
  await frames();
  verifySize();
  const result = {
    initial, scrolled, updated: heights(), scope, code: document.activeElement?.dataset.code,
    price: target().querySelector('.price-chip').textContent,
    delta: target().getBoundingClientRect().top - top,
  };
  while (sheet.cssRules.length > start) sheet.deleteRule(sheet.cssRules.length - 1);
  return result;
}

test(engine.name() + ' 長清單捲動和原序更新保持列高、焦點與正確走勢圖', { timeout: 90000 }, async () => {
  const f = await createBrowserFixture({ scenario: 'populated', browserType: engine });
  const { page } = f;
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    const count = 80;
    await page.waitForFunction(() => !dataState.loading && stocks.length && !autoRefreshInFlight);
    await page.evaluate(prepareQuoteList, { count });
    await page.evaluate(fastScroll);
    await page.evaluate(() => {
      stocks.forEach((stock, i) => {
        stock.name = i % 5 ? '台積電' : '合成測試長股名高股息成長型基金';
        stock.surveillance = i % 4 ? null : { kind: 'disposition', label: '處置' };
        stock.priceStale = i % 3 === 0;
        stock.total = i % 2 ? 4500 : 11000;
      });
      renderLiveDataUpdate();
    });
    for (const width of [1280, 768, 375]) {
      const mobile = width <= 760;
      await page.setViewportSize({ width, height: 900 });
      for (const factor of [1, 2]) {
        const result = await page.evaluate(inspectList, { mobile, count, factor });
        assert.deepEqual(result.scope, mobile ? ['auto', 'auto', 'none'] : ['isolate', '1', 'flex']);
        assert.equal(result.initial.length, count);
        assert.ok(new Set(result.initial).size > 1, '測試必須涵蓋不同列高');
        assert.deepEqual(result.scrolled, result.initial);
        assert.deepEqual(result.updated, result.initial);
        assert.equal(result.code, '1040');
        assert.equal(result.price, factor === 1 ? '105' : '106');
        assert.ok(Math.abs(result.delta) <= 1, width + 'px ' + factor + 'x 原序更新位移 ' + result.delta);
      }
    }
    assert.deepEqual(errors, []);
  } catch (e) {
    await f.captureFailure('quote-scroll-' + engine.name());
    throw e;
  } finally {
    await f.close();
  }
});
