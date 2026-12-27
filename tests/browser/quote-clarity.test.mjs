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
