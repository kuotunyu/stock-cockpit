import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { chromium, webkit } from "playwright";
import { buildPages } from "../../scripts/build-pages.mjs";

const engines = process.env.STOCK1_QUOTE_WEBKIT==="1" ? [chromium,webkit] : [chromium];
for (const engine of engines) for (const width of [390,1440]) {
  test(`Market Replay · ${engine.name()} ${width}px · 原版看盤、事件軌跡與隔離`, async t => {
    const dir = await mkdtemp(join(tmpdir(),"stock-replay-"));
    t.after(()=>rm(dir,{recursive:true,force:true}));
    const out = join(dir,"pages");
    await buildPages(out);
    const browser = await engine.launch();
    t.after(()=>browser.close());
    const mobile = width<500;
    const page = await browser.newPage({viewport:{width,height:mobile?844:900},hasTouch:mobile,isMobile:mobile,
      reducedMotion:"reduce",timezoneId:"America/New_York"});
    page.setDefaultTimeout(6500);
    const errors = [];
    page.on("pageerror",e=>errors.push(e.message));
    // 外觀腳本早於 frame.mjs 的記憶體儲存替身執行，單查 storage.length 抓不到提前讀取。
    await page.addInitScript(()=>{
      if (window===window.top) return;
      window.siteStorageAccesses = 0;
      const storage = window.localStorage;
      Object.defineProperty(window,"localStorage",{configurable:true,get(){
        window.siteStorageAccesses++;
        return storage;
      }});
    });
    await page.route("**/*",route=>{
      const url = new URL(route.request().url());
      if (url.origin!=="https://example.invalid" || !url.pathname.startsWith("/stock/replay/")) {
        errors.push(url.href);
        return route.abort();
      }
      const file = url.pathname.slice(7);
      return route.fulfill({path:join(out,file.endsWith("/")?file+"index.html":file)});
    });
    await page.goto("https://example.invalid/stock/replay/");
    await page.waitForSelector("#play:enabled");
    const appearance = target=>target.evaluate(()=>[document.documentElement.dataset.theme,
      window.siteStorageAccesses, localStorage.getItem("stock1.theme.v1")]);
    const initial = page.frames()[1];
    assert.deepEqual(await appearance(initial),["graphite",0,null]);
    const density = target=>target.evaluate(()=>[document.documentElement.dataset.watchDensity,
      window.siteStorageAccesses,localStorage.getItem("stock1.watchDensity.v1")]);
    assert.deepEqual(await density(initial),["compact",0,null]);
    if (mobile) await initial.tap("#watchDensity");
    else await initial.click("#watchDensity");
    assert.deepEqual(await density(initial),["detailed",0,null]);
    if (mobile) await initial.tap("#themeToggle");
    else await initial.click("#themeToggle");
    assert.deepEqual(await appearance(initial),["classic",0,null]);
    await page.reload();
    await page.waitForSelector("#play:enabled");
    const frame = page.frames()[1];
    assert.deepEqual(await appearance(frame),["graphite",0,null]);
    assert.deepEqual(await density(frame),["compact",0,null]);
    const first = frame.locator('#watchRows .stock-row[data-code="2330"]');
    await first.waitFor();
    assert.match(await frame.locator("body").innerText(),/09:59:40/);
    // 瀏覽器時區設在紐約。明細的快照時間仍應和台北的重播時鐘一致。
    assert.match(await frame.locator("#detailTags").textContent(),/09:59:40/);
    assert.equal(await frame.locator("#watchRows .stock-row").count(),8);
    assert.match(await first.innerText(),/1210/);
    for (const context of [page,frame]) assert.equal(await context.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    const press = selector=>mobile ? page.tap(selector) : page.click(selector);
    const alert = ()=>frame.evaluate(()=>priceAlertsState.alerts.find(a=>a.id==="replay-cross"));
    const at = text=>page.waitForFunction(text=>document.querySelector("#clock").textContent===text,text);
    for (let i=0;i<4;i++) await press("#step");
    await at("10:00:00");
    assert.equal((await alert()).history[0].fromPrice,1215);
    await page.selectOption("#scene","10790");
    await press("#play");
    for (let i=0;i<10;i++) await press("#step");
    await at("12:00:40");
    assert.equal((await alert()).history.length,0);
    await press("#log");
    assert.match(await page.locator("tbody").innerText(),/重建基準/);
    await press("dialog button");
    await page.selectOption("#speed","120");
    await press("#play");
    await page.waitForFunction(()=>document.querySelector("#hint").textContent.includes("12:01:40"));
    await press("#play");
    assert.equal((await alert()).history.length,1);
    await page.locator("#seek").press("Home");
    await at("09:00:00");
    assert.match(await first.innerText(),/1200/);
    assert.equal((await alert()).history.length,0);
    await frame.click("#watchAdd");
    await frame.fill("#searchInput","2382");
    await frame.click('.search-result[data-code="2382"]');
    await frame.locator('#watchRows .stock-row[data-code="2382"]').waitFor();
    if (mobile) await frame.selectOption("[data-mobile-sort]:visible","price");
    else await frame.click("[data-sort=price]:visible");
    await frame.click("#watchEdit");
    await frame.click('[data-watch-select="2382"]');
    await frame.click("#watchRemoveSelected");
    await frame.locator('#watchRows .stock-row[data-code="2382"]').waitFor({state:"detached"});
    await frame.click('[data-watch-list=hold]');
    const form=frame.locator("#holdingsPanel form").filter({has:frame.locator("[name=code]")}).first();
    for (const [name,value] of Object.entries({code:"2330",price:"1210",shares:"100"})) {
      await form.locator("input[name="+name+"]").fill(value);
    }
    await form.locator("[name=instrumentType]").selectOption("stock");
    const record = form.getByText("記一筆",{exact:true});
    if (mobile) await record.tap();
    else await record.click();
    await frame.waitForFunction(()=>tradesState.portfolio?.holdings[0]?.cost===121000);
    await frame.click('.nav-action[data-screen=technical]:visible');
    await frame.click('[data-analysis-period=week]:visible');
    await frame.waitForFunction(()=>technicalState.data?.period==="week" && technicalState.data.candles.length>60);
    await frame.click("#technicalZoomOpen");
    await frame.locator("#technicalZoomModal").waitFor();
    await page.selectOption("#scene","16170");
    await at("13:30:00");
    assert.equal(await page.locator("#play").innerText(),"重播");
    assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length),0);
    await Promise.all([page.waitForEvent("framenavigated",{predicate:f=>f===page.mainFrame()}),press("#reset")]);
    await page.waitForSelector("#play:enabled");
    await at("09:59:40");
    await page.frames()[1].locator("#watchRows .stock-row").first().waitFor();
    assert.deepEqual(await appearance(page.frames()[1]),["graphite",0,null]);
    assert.equal(await page.frames()[1].evaluate(()=>tradesState.records.length),0);
    assert.deepEqual(errors,[]);
  });
}
