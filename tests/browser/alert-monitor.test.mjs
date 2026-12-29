import test from "node:test";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { createBrowserFixture } from "../helpers/browser-fixtures.mjs";

test("提醒監看分辨有效判定、部分失敗與恢復；篩選保留焦點且不橫捲", { timeout:60000 }, async () => {
  const fixture = await createBrowserFixture({
    scenario:"populated", browserType:process.env.STOCK1_QUOTE_WEBKIT === "1" ? webkit : chromium,
  });
  const { page } = fixture;
  try {
    await page.waitForFunction(() => quoteMonitor.received && !marketDataController);
    await page.evaluate(() => {
      autoRefreshInFlight = true;
      window.monitorNow = Date.now();
      marketNow = () => window.monitorNow;
      state.screen = "more";
      state.morePanel = "alerts";
      priceAlertsState.alerts = ["2330","6488","6666"].map(code => ({
        id:code, code, op:">=", price:2000, active:true, createdAt:new Date(Date.now()-60000).toISOString()
      }));
      window.accept = code => commitOfficialBatch([code], [{
        code, price:code === "2330" ? 1210 : 420, priceOrigin:"mis-z", sourceKind:"realtime",
        source:"TWSE MIS", asOf:new Date(monitorNow-2000).toISOString()
      }]);
      for (const s of stocks) s.asOf = new Date(monitorNow-5000).toISOString();
      accept("2330");
      accept("6488");
      monitorNow += 5000;
      commitOfficialBatch(["6488"], [], "本批查詢失敗");
      render();
    });
    const list = page.locator("#alertCenterList");
    await list.waitFor({ state:"visible", timeout:5000 });
    const counts = () => list.locator(".alert-overview b").allTextContents();
    assert.deepEqual(await counts(), ["1","1","1"]);
    assert.match(await list.locator(".alert-monitor.is-ok").innerText(), /判定時價齡 2.0 秒/);
    await page.locator("#alertGuide summary").click();
    await page.evaluate(() => renderLiveDataUpdate());
    assert.equal(await page.locator("#alertGuide").evaluate(el => el.open), true);
    await page.locator("#alertGuide summary").click();
    const risk = list.locator('[data-alert-filter="risk"]');
    for (const width of [1440,390,320]) {
      await page.setViewportSize({width,height:850});
      await risk.click();
      assert.equal(await list.locator(".center-alert").count(), 1);
      assert.match(await list.innerText(), /可能漏報 10:00:05 至 現在/);
      await page.evaluate(() => { monitorNow += 1000; refreshWatchWarnings(); });
      assert.ok(await risk.evaluate(el => el === document.activeElement));
      assert.ok(await list.evaluate(el => el.scrollWidth <= el.clientWidth+1));
      assert.ok(await page.locator("#moreDetail").evaluate(el => el.scrollWidth <= el.clientWidth+1));
      await list.locator('[data-alert-filter="all"]').click();
    }
    await page.evaluate(() => { monitorNow += 5000; accept("6488"); refreshWatchWarnings(); });
    assert.deepEqual(await counts(), ["2","1","0"]);
    assert.match(await list.innerText(), /可能漏報 10:00:05 至 10:00:13/);
    await page.evaluate(() => { monitorNow += 31000; refreshWatchWarnings(); });
    assert.deepEqual(await counts(), ["0","1","2"]);
    assert.match(await list.innerText(), /判定中斷/);
  } finally {
    await fixture.close();
  }
});
