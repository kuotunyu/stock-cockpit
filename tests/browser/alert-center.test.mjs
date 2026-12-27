import test from "node:test";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { createBrowserFixture } from "../helpers/browser-fixtures.mjs";

test("變價只提示一次；提醒中心分辨舊價、測試通知不消耗提醒、手機開股後回焦", { timeout: 60000 }, async () => {
  const f = await createBrowserFixture({ scenario: "populated", browserType: process.env.STOCK1_QUOTE_WEBKIT === "1" ? webkit : chromium });
  const { page } = f;
  try {
    await page.waitForFunction(() => quoteMonitor.received && !marketDataController);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    const original = await page.evaluate(() => {
      window.__tests = [];
      window.Notification = class {
        static permission = "granted";
        constructor(title, options) { window.__tests.push([title, options.tag]); }
      };
      playAlertBeep = () => { window.__tests.push("sound"); return true; };
      watchLists[1] = new Set(["2330","6488","6666"]);
      state.watchList = "1";
      state.screen = "watchlist";
      priceAlertsState.alerts = [
        {id:"a",code:"2330",op:">=",price:1220,active:true, note:"<img src=x>"},
        {id:"b",code:"6488",op:"<=",price:424,active:true},
        {id:"c",code:"6666",op:">=",price:180,active:false,triggeredAt:"2026-09-07T01:50:00Z"},
      ];
      stocks.find(s => s.code === "6488").asOf = "2026/09/07 09:56:00";
      const round = getActiveWatchStocks();
      recordWatchRound(round.map(s => ({...s,price:s.code === "2330" ? 1205 : s.price})));
      recordWatchRound(round);
      renderLiveDataUpdate();
      const animations = () => [...document.querySelectorAll("#watchRows .price-chip")].filter(el => el.getAnimations().length).map(el => el.closest(".stock-row").dataset.code);
      const first = animations();
      render();
      return { first, again: animations(), alerts: JSON.stringify(priceAlertsState.alerts) };
    });
    assert.deepEqual(original.first, ["2330"]);
    assert.deepEqual(original.again, []);
    await page.emulateMedia({ reducedMotion: "reduce" });
    assert.equal(await page.evaluate(() => {
      const round = getActiveWatchStocks();
      recordWatchRound(round.map(s => ({...s,price:s.price - 1})));
      recordWatchRound(round);
      renderLiveDataUpdate();
      return [...document.querySelectorAll("#watchRows .price-chip")].some(el => el.getAnimations().length);
    }), false);
    await page.locator("#watchBrief [data-watch-filter=near]").click();
    await page.locator("#watchBrief [data-setting=alerts]").click();
    const center = page.locator("#moreDetail");
    const cards = center.locator(".center-stock");
    assert.equal(await cards.count(), 3);
    assert.equal(await center.locator(".center-stock img").count(), 0);
    assert.match(await cards.first().innerText(), /距目標 10 元/);
    assert.match(await cards.nth(1).innerText(), /舊報價/);
    await center.locator("[data-test-sound]").click();
    await center.locator("[data-test-notification]").click();
    assert.deepEqual(await page.evaluate(() => window.__tests), ["sound", ["提醒中心測試","stock1-alert-test"]]);
    assert.equal(await page.evaluate(() => JSON.stringify(priceAlertsState.alerts)), original.alerts);
    await page.setViewportSize({width: 360, height: 800});
    for (const [key,count] of [["waiting",2],["done",1],["near",1]]) {
      await center.locator("[data-alert-filter=" + key + "]").click();
      assert.equal(await cards.count(), count);
      assert.ok(await center.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    }
    await cards.first().click();
    await page.locator("#detailPanel.is-open").waitFor({timeout:3000});
    await page.evaluate(() => renderLiveDataUpdate());
    await page.keyboard.press("Escape");
    await page.waitForSelector('[data-alert-id="a"]:focus', {timeout:3000});
    await page.context().setOffline(true);
    await page.waitForSelector(".alert-manage-empty", {timeout:3000});
  } finally { await f.close(); }
});
