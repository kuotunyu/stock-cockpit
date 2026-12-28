import test from "node:test";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { createBrowserFixture, visibleNav } from "../helpers/browser-fixtures.mjs";

test("前景報價缺列、缺值、參考價、成交恢復時，列表與明細一致，僅成交觸發提醒", { timeout: 60000 }, async () => {
  const f = await createBrowserFixture({ scenario: "populated", browserType: process.env.STOCK1_QUOTE_WEBKIT === "1" ? webkit : chromium });
  const { page } = f;
  try {
    await page.waitForFunction(() => quoteMonitor.received && !marketDataController);
    page.setDefaultTimeout(4000);
    await page.evaluate(() => { watchLists[1] = new Set(["2330"]); state.watchList = "1"; });
    await visibleNav(page, "watchlist").click();
    const row = page.locator('#watchRows .stock-row[data-code="2330"]');
    await row.locator(".quote-stock-open").click();
    const base = {code:"2330",name:"台積電",exchange:"TWSE",source:"TWSE MIS",sourceKind:"realtime",priceOrigin:"mis-z",asOf:"2026/09/07 09:59:30"};
    let quotes;
    await page.route("**/api/quotes?*", route => route.fulfill({json:{
      ok:true, quotes, generatedAt:"2026-09-07T02:00:00Z", sourceKey:"official",
    }}));
    const send = async patch => {
      quotes = patch ? [{...base,...patch}] : [];
      await page.evaluate(() => loadMarketData());
    };
    await page.evaluate(() => {
      // fixture 的起始報價是 10:00:00，較舊的回應會被忽略，因此先把起點移到本案報價之前。
      stocks.find(s => s.code === "2330").asOf = "2026/09/07 09:59:00";
      priceAlertsState.alerts = [{id:"x",code:"2330",op:">=",price:1225,active:true,createdAt:"2026-09-07T01:58:00Z"}];
      playAlertBeep = () => false;
      notifyPriceAlert = () => {};
    });
    await send({price:1210,previousClose:1190});
    assert.match(await page.textContent("#detailChange"), /1.68%/);
    for (const patch of [null,{price:null,asOf:"2026/09/07 10:00:00"}]) {
      await send(patch);
      assert.match(await page.textContent("#detailTags"), /本輪缺價.*09:59/);
      assert.equal(await row.locator(".quote-kind").textContent(), "缺價");
      assert.equal(await page.textContent("#detailPrice"), "1210");
    }
    await send({price:1170,low:null,high:null,changePct:null});
    assert.equal(await page.textContent("#detailChange"), "漲跌 --");
    assert.equal(await row.locator(".quote-change").innerText(), "--");
    assert.deepEqual(await row.locator(".metric-stack").first().locator("span").allTextContents(), ["--","--"]);
    await page.setViewportSize({width:390,height:844});
    await page.evaluate(() => openDetailPanel());
    for (const origin of ["mis-pz","mis-oz","yahoo","broker-close"]) {
      await send({price:1230,priceOrigin:origin,source:origin === "yahoo" ? "Yahoo Finance 即時" : base.source});
      assert.ok(await page.evaluate(() => priceAlertsState.alerts[0].active));
      assert.match(await page.textContent("#detailTags"), /參考價|備援|券商收盤/);
      assert.ok(await page.locator("#detailRange").isHidden());
    }
    // 刻意卡住摘要，確認手機個股價與到價狀態不需要等它。
    quotes = [{...base,price:1230,previousClose:1200,high:1240,low:1190,asOf:"2026/09/07 10:00:00"}];
    await page.evaluate(() => {
      loadMarketSummary = () => new Promise(resolve => { window.finishMarket = resolve; });
    });
    const request = page.waitForRequest(req => req.url().includes("/api/quotes?"));
    await page.evaluate(() => { void refreshLiveData(); });
    const params = new URL((await request).url()).searchParams;
    assert.equal(params.get("codes").split(",")[0], "2330");
    assert.ok(Number(params.get("priority")) > 0);
    await page.waitForFunction(() => document.querySelector("#detailPrice").textContent === "1230");
    await page.evaluate(() => window.finishMarket(true));
    assert.equal(await page.evaluate(() => priceAlertsState.alerts[0].active), false);
    assert.match(await page.textContent("#detailChange"), /2.50%/);
    assert.match(await page.textContent("#detailTags"), /MIS 成交/);
    assert.ok(await page.locator("#detailRange").isVisible());
    assert.ok(await page.locator("#detailPanel").evaluate(n => n.scrollWidth <= n.clientWidth));
  } finally { await f.close(); }
});
