import test from "node:test";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { createBrowserFixture, visibleNav } from "../helpers/browser-fixtures.mjs";

test("個股明細在填提醒時繼續更新，舊報價與缺欄不畫區間，換股不沿用草稿", {timeout: 60000}, async () => {
  const f = await createBrowserFixture({
    scenario: "populated", browserType: process.env.STOCK1_QUOTE_WEBKIT === "1" ? webkit : chromium,
  });
  const { page } = f;
  try {
    page.setDefaultTimeout(8000);
    await page.waitForFunction(() => quoteMonitor.received && !marketDataController);
    await page.setViewportSize({width: 390, height: 844});
    await visibleNav(page, "screener").click();
    await page.locator('#screenerRows [data-code="2330"] .quote-stock-open').click();
    await page.waitForFunction(() => {
      const r = document.querySelector(".detail-actions").getBoundingClientRect();
      return r.top > 0 && r.bottom <= innerHeight;
    });
    const update = patch => page.evaluate(values => {
      Object.assign(getSelectedStock(), values);
      renderLiveDataUpdate();
    }, patch);
    const price = page.locator('#priceAlertBox input[name="price"]');
    const position = page.locator("#rangePosition");
    assert.equal(await position.textContent(), "區間位置 60%");
    await page.click("#detailAlert");
    await page.waitForSelector("#detailPanel.is-full");
    await page.waitForFunction(() => document.activeElement.name === "price");
    await price.fill("1225");
    await update({price: 1215, priceChange: 25, change: 2.1});
    assert.equal(await page.textContent("#detailPrice"), "1215");
    assert.equal(await position.textContent(), "區間位置 80%");
    assert.ok(await price.evaluate(n => n === document.activeElement));
    await update({asOf: "2026/09/07 09:55:00"});
    assert.ok(await position.isHidden());
    assert.match(await page.textContent("#detailTags"), /5 分鐘前報價/);
    await update({asOf: "2026/09/07 10:00:00", high: 1215, low: 1215});
    assert.ok(await position.isHidden());
    await update({high: null, low: null, open: null, change: null});
    assert.ok(await position.isHidden());
    assert.deepEqual((await page.locator("#chartMetrics strong").allTextContents()).slice(0,3), ["--","--","--"]);
    assert.equal(await page.textContent("#detailChange"), "漲跌 --");
    await page.click('[data-detail-tab="均線"]');
    assert.equal(await price.inputValue(), "1225");
    await page.keyboard.press("Escape");
    await page.waitForSelector("#detailPanel.is-open", {state: "detached"});
    await page.setViewportSize({width: 1440, height: 900});
    await page.locator('#screenerRows [data-code="6488"] .quote-stock-open').click();
    await page.waitForSelector('[data-alert-code="6488"]');
    assert.equal(await price.inputValue(), "");
    assert.ok(await page.locator("#detailPanel").evaluate(n => n.scrollWidth <= n.clientWidth));
  } finally {
    await f.close();
  }
});
