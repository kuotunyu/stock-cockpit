// 更新一檔且換序時，驗證未變列、原生按鈕、提醒草稿與焦點。
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBrowserFixture } from '../helpers/browser-fixtures.mjs';
import { prepareQuoteList } from '../../scripts/profile-quotes.mjs';

test('盤中單檔換位只更新變動列，保留其餘按鈕、到價草稿與焦點', { timeout: 60000 }, async () => {
  const f = await createBrowserFixture({ scenario: 'populated' });
  const { page } = f;
  try {
    await page.waitForFunction(() => !dataState.loading && stocks.length && !autoRefreshInFlight);
    await page.evaluate(prepareQuoteList, { count: 5 });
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
