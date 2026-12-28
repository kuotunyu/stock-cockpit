import test from "node:test";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { createBrowserFixture, visibleNav } from "../helpers/browser-fixtures.mjs";

test("穿越模式從明細新增、觸發、同步、手機查紀錄、重新啟用", {timeout:60000},async()=>{
  const f=await createBrowserFixture({scenario:"populated", browserType: process.env.STOCK1_QUOTE_WEBKIT === "1" ? webkit : chromium});
  const {page}=f;
  try {
    page.setDefaultTimeout(6000);
    let alerts=[], rev=1;
    await page.route("**/api/alerts", route=>{
      if(route.request().method()==="PUT"){
        alerts=f.server.mod.normalizeAlertsPayload(route.request().postDataJSON().alerts);
        rev++;
      }
      return route.fulfill({json:{ok:true,rev,alerts}});
    });
    await page.waitForFunction(()=>quoteMonitor.received&&!marketDataController);
    await page.evaluate(()=>{
      playAlertBeep=()=>{};
      notifyPriceAlert=()=>{};
      requestPriceAlertNotifications=()=>{};
      watchLists[1]=new Set(["2330"]);
      state.watchList="1";
    });
    await visibleNav(page,"watchlist").click();
    await page.locator('#watchRows [data-code="2330"] .quote-stock-open').click();
    const form=page.locator("[data-alert-form]");
    await form.locator("select").selectOption("cross-up");
    assert.ok(await page.isVisible(".cross-hint"));
    await form.locator("input").fill("1220");
    await form.locator("button").click();
    await page.waitForFunction(()=>priceAlertsState.alerts[0]?.cross && priceAlertsState.rev>=2);
    assert.equal(alerts[0].cross,true);
    await page.evaluate(()=>{
      const a=priceAlertsState.alerts[0], t=Date.now();
      a.createdAt=new Date(t-30000).toISOString();
      for(const [offset,price] of [[-12000,1210],[-2000,1225]]){
        Object.assign(getSelectedStock(),{asOf:new Date(t+offset).toISOString(),price,priceOrigin:"mis-z"});
        checkPriceAlerts(new Set(["2330"]),{renderNow:false});
      }
    });
    await page.waitForFunction(()=>priceAlertsState.rev>=3);
    assert.equal(alerts[0].history[0].price,1225);
    await visibleNav(page,"more").click();
    await page.locator(".settings-panel [data-setting=alerts]").click();
    const center=page.locator("#alertCenterList");
    await center.locator("[data-alert-filter=done]").click();
    await center.locator("[data-alert-history]").click();
    assert.match(await center.innerText(),/向上穿越 1220/);
    assert.match(await center.innerText(),/前筆 1210/);
    assert.match(await center.innerText(),/相隔 2 秒/);
    for(const width of [1440,320,390]){
      await page.setViewportSize({width,height:844});
      await page.evaluate(()=>renderLiveDataUpdate());
      assert.ok(await center.locator(".alert-history ol").isVisible());
      assert.ok(await center.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      await center.evaluate(el=>el.scrollIntoView({block:"center"}));
      await page.evaluate(()=>document.querySelector("#toastStack").replaceChildren());
      if(width!==320) await f.captureSnapshot("alert-log-"+width);
    }
    await center.locator("[data-alert-rearm]").click();
    await page.waitForFunction(()=>priceAlertsState.rev>=4);
    assert.equal(alerts[0].active,true);
    assert.equal(alerts[0].triggeredAt,"");
    assert.equal(alerts[0].history.length,1);
    assert.ok(await center.locator("[data-alert-filter=waiting]").getAttribute("aria-pressed")==="true");
    await page.evaluate(()=>loadAlertsFromServer());
    await center.locator("[data-alert-history]").click();
    assert.match(await center.innerText(),/觸發價 1225/);
  } finally {await f.close();}
});
