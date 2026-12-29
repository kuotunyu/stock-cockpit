import assert from "node:assert/strict";
import test from "node:test";
import { chromium, webkit } from "playwright";
import { createBrowserFixture, visibleNav } from "../helpers/browser-fixtures.mjs";
import { FIXED_NOW } from "../helpers/market-fixtures.mjs";

test("第 101 檔尚未回應時首檔已觸發，末批 503 不退價、不重報", { timeout: 90000 }, async () => {
  const fixture = await createBrowserFixture({
    scenario: "populated", browserType: process.env.STOCK1_QUOTE_WEBKIT === "1" ? webkit : chromium,
  });
  const { page } = fixture;
  const gates = [];
  try {
    await page.waitForFunction(() => quoteMonitor.received && !marketDataController && !autoRefreshInFlight);
    await page.evaluate(() => {
      autoRefreshInFlight = true;
      watchLists[1] = new Set(["2330"]);
      state.watchList = "1";
    });
    await visibleNav(page, "watchlist").click();
    await page.locator('#watchRows [data-code="2330"] .quote-stock-open').click();
    await page.evaluate(() => {
      getTrackedQuoteCodes = () => ["2330", ...Array.from({length:100}, (_, i) => String(3000 + i))];
      playAlertBeep = scheduleAlertSync = () => {};
      window.notifications = 0;
      notifyPriceAlert = () => window.notifications++;
    });
    let gate;
    const queries = [];
    await page.route("**/api/quotes?*", async route => {
      const params = new URL(route.request().url()).searchParams;
      queries.push(params);
      const codes = params.get("codes").split(",");
      if (codes.length === 1) {
        await gate.promise;
        return route.fulfill({status:503, json:{ok:false, error:"fixture"}});
      }
      const quotes = codes.map(code => ({ code, name:code, price:1230, previousClose:1190,
        source:"TWSE MIS", sourceKind:"realtime", priceOrigin:"mis-z", asOf:"2026/09/07 10:00:00" }));
      await route.fulfill({json:{ok:true, sourceKey:"official", generatedAt:FIXED_NOW, dataQuality:{deferredFallbacks:2}, quotes}});
    });
    for (const width of [1440, 390]) {
      gate = Promise.withResolvers();
      gates.push(gate);
      await page.setViewportSize({width, height:844});
      await page.evaluate(() => {
        window.notifications = 0;
        Object.assign(getSelectedStock(), {price:1210, asOf:"2026/09/07 09:59:50"});
        priceAlertsState.alerts = [{id:"test",code:"2330",op:">=",price:1225,active:true,createdAt:"2026-09-07T01:58:00Z"}];
        renderLiveDataUpdate();
        if (innerWidth < 600) openDetailPanel();
      });
      const draft = page.locator('#priceAlertBox input[name="price"]');
      await draft.fill("1300");
      await page.evaluate(() => {
        window.round = loadMarketData({live:true, renderNow:false}).then(() => renderLiveDataUpdate());
      });
      await page.waitForFunction(() => document.querySelector("#detailPrice").textContent === "1230");
      assert.equal(await page.evaluate(() => window.notifications), 1);
      assert.equal(await page.evaluate(() => quoteMonitor.progress.finished), 1);
      assert.match(await page.innerText("#detailAge"), /MIS 成交.*距今 0 秒/);
      assert.ok(queries.every(q=>q.get("live")==="1"));
      assert.ok(queries.some(q=>q.get("codes").startsWith("2330,") && Number(q.get("priority"))>0));
      assert.equal(await draft.inputValue(), "1300");
      gate.resolve();
      await page.evaluate(() => window.round);
      assert.equal(await page.textContent("#detailPrice"), "1230");
      assert.equal(await draft.inputValue(), "1300");
      assert.equal(await page.evaluate(() => window.notifications), 1);
      assert.equal(await page.evaluate(() => priceAlertsState.alerts[0].history.length), 1);
      assert.match(await page.textContent("#sourceMeta"), /查詢失敗 1 檔/);
      assert.equal(await page.evaluate(() => quoteMonitor.deferredFallbacks),2);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    }
  } finally {
    for (const gate of gates) gate.resolve();
    await fixture.close();
  }
});
