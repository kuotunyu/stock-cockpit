// 單檔及整批行情換序時，驗證原生按鈕、走勢圖、提醒草稿與焦點。
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBrowserFixture } from '../helpers/browser-fixtures.mjs';
import { prepareQuoteList } from '../../scripts/profile-quotes.mjs';

test('盤中單檔與整批換位保留行情列、按鈕、走勢圖、到價草稿與焦點', { timeout: 60000 }, async () => {
  const f = await createBrowserFixture({ scenario: 'populated' });
  const { page } = f;
  try {
    await page.waitForFunction(() => !dataState.loading && stocks.length && !autoRefreshInFlight);
    await page.evaluate(prepareQuoteList, { count: 5 });
    const chip = page.locator('#screenerRows .price-chip').first();
    assert.equal(await chip.evaluate(node => getComputedStyle(node).transitionProperty), 'none');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const top = page.locator('#screenerRows .stock-row').first();
    assert.equal(await top.evaluate(node => getComputedStyle(node).transitionProperty), 'none');
    await top.hover();
    assert.match(await top.evaluate(node => getComputedStyle(node).transitionProperty), /background/);
    const opener = page.locator('#screenerRows .quote-stock-open[data-code="1001"]');
    await opener.click();
    const form = page.locator('#detailPanel [data-alert-form][data-alert-code="1001"]');
    await form.locator('select').selectOption('<=');
    const price = form.locator('input[name=price]');
    await price.fill('188.5');

    const update = async (change, expectedOrder) => {
      const result = await page.evaluate(change => {
        const list = el.screenerRows;
        const unchanged = [...list.children].filter(row => row.dataset.code !== '1001')
          .map(row => [row, row.querySelector('.quote-stock-open')]);
        const stock = stocks.find(s => s.code === '1001');
        stock.price = stock.spark[4] = 200 + change * 2;
        stock.change = change;
        renderLiveDataUpdate();
        const changed = list.querySelector('.stock-row[data-code="1001"]');
        return {
          order: [...list.children].map(row => row.dataset.code),
          retained: unchanged.filter(([row, button]) => row.parentNode === list &&
            button === row.querySelector('.quote-stock-open')).map(([row]) => row.dataset.code),
          price: changed.querySelector('.price-chip').textContent,
          change: changed.querySelector('.quote-change').textContent,
        };
      }, change);
      assert.deepEqual(result.order, expectedOrder);
      assert.deepEqual(result.retained, ['1000', '1002', '1003', '1004']);
      assert.equal(result.price, change > 0 ? '206' : '194');
      assert.equal(result.change, change > 0 ? '▲3.00%' : '▼3.00%');
      assert.equal(await price.inputValue(), '188.5');
      assert.equal(await form.locator('select').inputValue(), '<=');
    };
    await update(3, ['1001', '1000', '1002', '1003', '1004']);
    assert.ok(await price.evaluate(node => node === document.activeElement));
    await opener.focus();
    await update(-3, ['1000', '1002', '1003', '1004', '1001']);
    assert.ok(await opener.evaluate(node => node === document.activeElement));

    // 五檔一起改價量及走勢。焦點股 1001 從最末移到最前，不能只保留未變的列。
    const batch = await page.evaluate(() => {
      const list = el.screenerRows;
      const previous = new Map([...list.children].map(row => {
        const path = row.querySelector('svg path.spark-line');
        return [row.dataset.code, { row, button: row.querySelector('.quote-stock-open'), path, d: path.getAttribute('d') }];
      }));
      stocks.forEach((stock, i) => {
        stock.change = [-2, 4, 2, -4, 1][i];
        stock.price = stock.spark[4] = (100 + stock.change) * (1 + i % 4);
        stock.unit = 10 + i;
        stock.total = 12000 + i;
      });
      renderLiveDataUpdate();
      return [...list.children].map(row => {
        const old = previous.get(row.dataset.code);
        const button = row.querySelector('.quote-stock-open');
        const path = row.querySelector('svg path.spark-line');
        const volume = row.querySelector('.flow-split').parentElement;
        return {
          values: [row.dataset.code, row.querySelector('.price-chip').textContent,
            row.querySelector('.quote-change').textContent, volume.firstElementChild.textContent,
            volume.lastElementChild.textContent, path.getAttribute('stroke')],
          movedLine: path.getAttribute('d') !== old.d && path.getTotalLength() > 0,
          retained: row === old.row && button === old.button && path === old.path,
        };
      });
    });
    assert.deepEqual(batch.map(item => item.values), [
      ['1001', '208', '▲4.00%', '11', '12001', 'var(--red)'],
      ['1002', '306', '▲2.00%', '12', '12002', 'var(--red)'],
      ['1004', '101', '▲1.00%', '14', '12004', 'var(--red)'],
      ['1000', '98', '▼2.00%', '10', '12000', 'var(--green)'],
      ['1003', '384', '▼4.00%', '13', '12003', 'var(--green)'],
    ]);
    for (const { values: [code], movedLine, retained } of batch) {
      assert.ok(movedLine, code + ' 的走勢圖應有新線段');
      assert.ok(retained, code + ' 的列、按鈕與走勢路徑應沿用');
    }
    assert.ok(await opener.evaluate(node => node === document.activeElement));
    assert.equal(await price.inputValue(), '188.5');
    assert.equal(await form.locator('select').inputValue(), '<=');
    const header = page.locator('.screener-screen [role=columnheader][aria-sort]');
    assert.equal(await header.getAttribute('aria-sort'), 'descending');
    assert.equal(await header.locator('button').getAttribute('data-sort'), 'price');
  } catch (error) {
    await f.captureFailure('quote-incremental');
    throw error;
  } finally {
    await f.close();
  }
});
