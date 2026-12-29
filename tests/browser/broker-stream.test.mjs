import test from "node:test";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { createBrowserFixture } from "../helpers/browser-fixtures.mjs";

test("富邦逐筆：前景單檔穿越、斷線重取樣與來源切換", { timeout: 60000 }, async () => {
  const mobile = process.env.STOCK1_QUOTE_WEBKIT === "1";
  const f = await createBrowserFixture({ scenario: "populated", browserType: mobile ? webkit : chromium });
  const { page } = f;
  try {
    await page.waitForFunction(() => quoteMonitor.received && !marketDataController);
    if (mobile) await page.setViewportSize({ width: 390, height: 844 });
    const snapshot = await page.evaluate(() => {
      window.EventSource = class {
        constructor(url) { window.feed = this; this.url = url; }
        close() { this.closed = true; }
        send(price, offset) {
          const data = price ? { kind: "trade", price, size: 2, time: (Date.now() - offset) * 1000 } : { kind: "ready" };
          this.onmessage({ data: JSON.stringify({ ...data, code: "2330" }) });
        }
      };
      state.selectedCode = "2330";
      sourceState.selected = "broker";
      quoteMonitor.source = "broker";
      playAlertBeep = () => {};
      notifyPriceAlert = () => {};
      priceAlertsState.alerts = ["2330", "6488"].map(code => ({ code, id: code, price: 100, op: ">=", cross: true,
        active: true, createdAt: new Date(Date.now() - 60000).toISOString() }));
      crossSamples.set("6488", { price: 8 });
      render();
      openDetailPanel();
      return document.getElementById("detailPrice").textContent;
    });
    const button = page.locator("#streamToggle");
    await button.click();
    assert.equal(await page.evaluate(() => window.feed.url), "/api/broker/stream?code=2330");
    await page.evaluate(() => { feed.send(); feed.send(99, 5000); });
    const health = () => page.evaluate(() => alertMonitoringView(priceAlertsState.alerts[0], marketNow(), true));
    assert.equal((await health()).tone, "ok");
    await page.evaluate(() => {
      feed.onmessage({ data: JSON.stringify({ kind:"heartbeat" }) });
    });
    assert.equal(await page.evaluate(() => alertMonitoringView(priceAlertsState.alerts[0], marketNow()+26000, true).tone), "risk");
    await page.evaluate(() => feed.onerror());
    assert.match((await health()).label, /逐筆連線中斷/);
    assert.match(await page.innerText("#streamState"), /重試/);
    assert.equal(await page.evaluate(() => crossSamples.has("2330")), false);
    await button.click();
    await button.click();
    await page.evaluate(() => { feed.send(); feed.send(101, 4000); });
    assert.equal(await page.evaluate(() => priceAlertsState.alerts[0].active), true);
    assert.equal((await health()).tone, "ok");
    assert.ok((await health()).lines.some(line => line.includes("可能漏報")));
    await page.evaluate(() => { feed.send(98, 3000); feed.send(102, 2000); });
    assert.equal(await page.innerText("#streamPrice"), "102");
    assert.equal(await page.innerText("#detailPrice"), snapshot);
    assert.equal(await page.evaluate(() => priceAlertsState.alerts[0].history[0].source), "broker-stream");
    assert.equal(await page.evaluate(() => crossSamples.get("6488").price), 8);
    assert.ok(await page.locator("#detailPanel").evaluate(n => n.scrollWidth <= n.clientWidth));
    await page.evaluate(() => { sourceState.selected = "official"; render(); feed.send(103, 1000); });
    assert.ok(await page.evaluate(() => feed.closed && !brokerTape));
    assert.ok(await page.locator("#brokerTape").isHidden());
  } finally { await f.close(); }
});

test("自選逐筆依選股與提醒排序，逐檔隔離成交、快照與時間異常", {timeout:60000}, async () => {
  const mobile = process.env.STOCK1_QUOTE_WEBKIT === "1";
  const f = await createBrowserFixture({ scenario:"populated", browserType: mobile ? webkit : chromium });
  const { page } = f;
  try {
    await page.setViewportSize({width:mobile ? 320 : 1440,height:900});
    await page.waitForFunction(() => quoteMonitor.received && !marketDataController);
    await page.evaluate(() => {
      window.EventSource = class {
        constructor(url) { window.feed = this; this.url = url; }
        close() { this.closed = true; }
        send(code,kind,price,age) {
          const time = (marketNow()-age)*1000;
          this.onmessage({data:JSON.stringify({code, kind, price, time, receivedAt:time/1000+10, reason:"late", size:5})});
        }
      };
      state.screen = "watchlist";
      state.watchList = "1";
      state.selectedCode = "2330";
      watchLists[1] = new Set(["0050","1101","1102","1103","1104","1105","1106","1107","6488","2330"]);
      sourceState.selected = quoteMonitor.source = "broker";
      playAlertBeep = notifyPriceAlert = scheduleAlertSync = () => {};
      priceAlertsState.alerts = ["6488","2330"].map(code => ({code,id:code,price:100,op:">=",cross:true,
        active:true,createdAt:new Date(marketNow()-60000).toISOString()}));
      render();
    });
    await page.locator("#watchStreamToggle").click();
    assert.deepEqual(await page.evaluate(() => new URL(feed.url,location.href).searchParams.getAll("code")),
      ["2330","6488","0050","1101","1102","1103","1104","1105"]);
    await page.evaluate(() => {
      for (const code of ["2330","6488"]) {
        feed.send(code,"ready");
        feed.send(code,"trade",99,5000);
      }
      feed.send("0050","unconfirmed");
      feed.send("2330","rejected");
      checkPriceAlerts(new Set());
      feed.send("6488","trade",101,4000);
      feed.send("2330","trade",101,3000);
    });
    await page.waitForFunction(() => document.querySelector("#watchStreamState").textContent.includes("2 / 8"));
    assert.match(await page.innerText("#watchStreamRows"), /訂閱未確認/);
    assert.deepEqual(await page.evaluate(() => priceAlertsState.alerts.map(a => a.active)), [false,true]);
    assert.equal(await page.evaluate(() => priceAlertsState.alerts[0].history[0].source), "broker-stream");
    await page.locator("#watchStreamReport summary").click();
    assert.ok(await page.locator("#watchTape").evaluate(n => n.scrollWidth <= n.clientWidth && n.getBoundingClientRect().right <= innerWidth+1));
    const summary = await page.evaluate(() => tapeSummary(brokerTape));
    assert.equal(summary.exchangeToServerMs.p95,10);
    assert.equal(summary.accepted,4);
    assert.equal(summary.activeSymbols,2);
    assert.equal(summary.clockWarnings,1);
    assert.doesNotMatch(JSON.stringify(summary),/"2330"|"6488"|price|symbol|serial/);
    assert.equal(await page.evaluate(() => crossSamples.has("2330")),true);
    const download = page.waitForEvent("download");
    await page.locator("#watchStreamDownload").click();
    assert.equal((await download).suggestedFilename(), "stream-summary.json");
    await page.evaluate(() => feed.onerror());
    assert.equal(await page.evaluate(() => crossSamples.has("2330")),false);
    await page.evaluate(() => {state.watchList = "2"; render();});
    assert.ok(await page.evaluate(() => feed.closed && !brokerTape));
  } finally { await f.close(); }
});
