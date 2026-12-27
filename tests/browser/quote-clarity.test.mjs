import test from 'node:test';
import assert from 'node:assert/strict';
import { createBrowserFixture } from '../helpers/browser-fixtures.mjs';

test('盤中長股名不跨欄，手機看得到價量與舊報價，說明可展開', { timeout: 45000 }, async () => {
  const f = await createBrowserFixture({ scenario: 'populated' });
  const { page } = f;
  try {
    await page.waitForFunction(() => !dataState.loading && stocks.length && !autoRefreshInFlight);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.locator('[data-screen=screener]:visible').first().click();
    const longName = page.locator('#screenerRows [data-code="6488"] .stock-name strong');
    assert.ok(await longName.evaluate(name => {
      const range = document.createRange();
      range.selectNodeContents(name);
      return range.getBoundingClientRect().right <= name.closest('.stock-main').nextElementSibling.getBoundingClientRect().left;
    }));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => {
      stocks.find(stock => stock.code === '2330').asOf = '2026/09/07 09:56:00';
      renderLiveDataUpdate();
    });
    const row = page.locator('#screenerRows .stock-row[data-code="2330"]');
    assert.equal(await row.locator('.quote-kind').textContent({ timeout: 3000 }), '舊報價');
    await row.locator('.quote-stock-open').click();
    assert.match(await page.locator('#detailTags').textContent(), /4 分鐘前報價.*09:56/);
    assert.ok(await page.locator('#priceHero.is-stale').isVisible());
    await page.waitForFunction(() => {
      const rect = document.querySelector('#chartMetrics').getBoundingClientRect();
      return rect.height > 0 && rect.top > 0 && rect.bottom <= innerHeight;
    }, null, { timeout: 3000 });
    await page.locator('#detailSurveillance summary').click();
    await page.evaluate(() => renderDetail());
    assert.ok(await page.locator('.detail-surv-link').isVisible());
    await page.locator('[data-alert-help]').click();
    assert.ok(await page.locator('.alert-head small').isVisible());
  } finally {
    await f.close();
  }
});

test('行情連線面板可用鍵盤開關，裝置離線與查詢失敗分開，收到新回應才復原', { timeout: 45000 }, async () => {
  const f = await createBrowserFixture({ scenario: 'populated' });
  const { page } = f;
  try {
    await page.waitForFunction(() => quoteMonitor.received && !marketDataController);
    const trigger = page.locator('#quoteHealthOpen');
    await trigger.press('Enter');
    assert.match(await page.locator('#qhCost').textContent(), /^\d+ ms$/);
    await page.keyboard.press('Escape');
    // closeDialogLayer 在下一個動畫影格回焦。
    await page.waitForSelector("#quoteHealthOpen:focus", { timeout: 3000 });
    await page.setViewportSize({ width: 375, height: 812 });
    await page.context().setOffline(true);
    await page.waitForFunction(() => document.querySelector('#sourceMeta').textContent.includes('裝置離線'));
    await trigger.click();
    assert.ok(await page.locator('#qhRetry').isDisabled());
    assert.ok(await page.locator('.quote-health').evaluate(el => el.scrollWidth <= el.clientWidth));
    await page.route('**/api/quotes?*', route => route.fulfill({ status: 503, json: { ok: false, error: 'test' } }));
    await page.context().setOffline(false);
    await page.waitForFunction(() => document.querySelector('#qhState').textContent.includes('查詢失敗'));
    assert.match(await page.locator('#qhLast').textContent(), /秒前/);
    await page.unroute('**/api/quotes?*');
    await page.locator('#qhRetry').click();
    await page.waitForFunction(() => document.querySelector('#qhState').textContent.includes('已收到回應'));
    await page.locator('#qhClose').click();
    assert.ok(await page.locator('#quoteHealthModal').isHidden());
  } finally {
    await f.close();
  }
});
