import test from "node:test";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { createBrowserFixture } from "../helpers/browser-fixtures.mjs";

test("自選工作區保留排序、篩選、焦點和管理安全，清單與操作不需橫捲", {timeout: 60000}, async () => {
  const f = await createBrowserFixture({ scenario: "populated", browserType: process.env.STOCK1_QUOTE_WEBKIT === "1" ? webkit : chromium });
  const { page } = f;
  try {
    await page.waitForFunction(() => quoteMonitor.received && !marketDataController);
    await page.locator('[data-screen="watchlist"]:visible').first().click();
    await page.evaluate(() => {
      watchLists[1] = new Set(["2330","6488","6666"]);
      state.watchList = "1";
      priceAlertsState.alerts = [{code:"2330", op:">=", price:1220, active:true, createdAt:"2026-09-07T01:00:00Z"}];
      stocks.find(s => s.code === "6488").asOf = "2026/09/07 09:56:00";
      const round = getActiveWatchStocks();
      recordWatchRound(round.map(s => ({...s, price:s.code === "2330" ? 1205 : s.price})));
      recordWatchRound(round);
      render();
    });
    for (const width of [1440, 1040, 390, 320]) {
      await page.setViewportSize({width, height:844});
      await page.evaluate(async () => { await document.fonts.ready; await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); });
      for (const selector of [".watch-tabs", ".watch-quick-filters", ".watch-brief-top"]) {
        assert.ok(await page.locator(selector).evaluate(el => el.scrollWidth <= el.clientWidth + 1), selector + width);
      }
    }
    const filter = key => page.locator('#watchBrief [data-watch-filter="' + key + '"]');
    const rows = page.locator('#watchRows .stock-row');
    const codes = () => rows.evaluateAll(list => list.map(row => row.dataset.code));
    const scope = page.locator("#watchScope");
    await scope.press("Enter");
    await page.evaluate(() => renderLiveDataUpdate());
    assert.ok(await scope.evaluate(s => s.parentElement.open && document.activeElement === s));
    await scope.press("Enter");
    await filter("review").click();
    assert.match(await scope.innerText(), /0\/1/);
    assert.equal(await scope.locator("svg").count(), 0);
    assert.deepEqual(await codes(), ["6488"]);
    await filter("near").click();
    assert.match(await scope.innerText(), /1\/1/);
    assert.equal(await scope.locator("svg rect").count(), 3);
    assert.deepEqual(await codes(), ["2330"]);
    assert.match(await rows.textContent(), /漲到 1220 差 10/);
    await filter("moved").press("Enter");
    assert.deepEqual(await codes(), ["2330"]);
    assert.match(await rows.textContent(), /本輪 \+5/);
    await page.evaluate(() => renderLiveDataUpdate());
    assert.equal(await page.evaluate(() => document.activeElement.dataset.watchFilter), "moved");
    await page.locator("#watchEdit").click();
    await page.locator("#watchSelectVisible").click();
    assert.equal(await page.locator("#watchRemoveSelected").isEnabled(), true);
    await page.evaluate(() => { recordWatchRound(getActiveWatchStocks()); renderLiveDataUpdate(); });
    assert.deepEqual(await codes(), []);
    assert.ok(await page.locator("#watchRemoveSelected").isDisabled());
    await page.locator("#watchRows [data-watch-filter=all]").click();
    assert.equal(await rows.count(), 3);
    await page.locator("#watchEdit").click();
    await page.context().setOffline(true);
    await page.waitForFunction(() => document.querySelector('#watchBrief [data-watch-filter=near] .segment-count').textContent === "0");
    assert.match(await filter("review").textContent(), /3/);
  } finally {
    await f.close();
  }
});
