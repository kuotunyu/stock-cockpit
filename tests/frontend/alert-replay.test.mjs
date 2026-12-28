import test, { beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { createAppWindow } from "../helpers/dom-harness.mjs";

let app, now;
const start = Date.parse("2026-09-07T10:00:00+08:00");
beforeEach(async () => {
  app = await createAppWindow();
  now = start;
  app.win.Date.now = () => now;
  app.evalIn(`
    playAlertBeep = () => {};
    notifyPriceAlert = () => {};
    scheduleAlertSync = () => {};
    priceAlertsState.alerts = [{id:"a",code:"2330",cross:true,op:">=",price:100,active:true,createdAt:"2026-09-07T01:58:00Z"}];
    stocks.length=0;
    stocks.push({code:"2330",source:"TWSE MIS",sourceKind:"realtime",priceOrigin:"mis-z",spark:[],groups:[],strategies:[]});
  `);
});
afterEach(() => app.cleanup());

function tick(sec, price, options = {}) {
  now = Math.max(now, start + (sec + 2) * 1000);
  const patch = {price,asOf:new Date(start + sec * 1000).toISOString(),priceOrigin:"mis-z",...options};
  return app.evalIn(`(() => {
    Object.assign(stocks[0],${JSON.stringify(patch)});
    return checkPriceAlerts(new Set(["2330"]), {renderNow:false});
  })()`);
}

test("向上穿越需要先低於門檻，等於目標就觸發一次並留下前後兩筆", () => {
  assert.equal(tick(0,101),0);
  assert.equal(tick(5,100),0);
  assert.equal(tick(10,99),0);
  assert.equal(tick(10,101),0);
  assert.equal(tick(9,101),0);
  assert.equal(tick(20,100),1);
  assert.equal(tick(30,105),0);
  assert.deepEqual(JSON.parse(app.evalIn("JSON.stringify(priceAlertsState.alerts[0].history)")), [{
    triggeredAt:"2026-09-07T02:00:22.000Z", price:100, quotedAt:"2026-09-07T02:00:20.000Z",
    source:"mis-z", fromPrice:99, fromQuotedAt:"2026-09-07T02:00:10.000Z",
  }]);
});

test("向下穿越與跌到不同，起始已低於時不誤觸", () => {
  app.evalIn('priceAlertsState.alerts[0].op="<="');
  assert.equal(tick(0,99),0);
  assert.equal(tick(10,102),0);
  assert.equal(tick(20,98),1);
});

test("缺列、缺價、備援、離線與回來後的第一筆都不能構成穿越", () => {
  assert.equal(tick(0,99),0);
  app.evalIn("checkPriceAlerts(new Set(),{renderNow:false})");
  assert.equal(tick(10,102),0);
  assert.equal(tick(20,99),0);
  assert.equal(tick(30,null),0);
  assert.equal(tick(40,102),0);
  assert.equal(tick(50,99),0);
  assert.equal(tick(60,110,{priceOrigin:"mis-pz"}),0);
  assert.equal(tick(70,101),0);
  assert.equal(tick(80,98),0);
  app.evalIn('window.dispatchEvent(new Event("offline")); networkOffline=false;');
  assert.equal(tick(90,101),0);
  assert.equal(tick(100,99),0);
  assert.equal(tick(110,103),1);
});

test("來源改變和逾 60 秒的報價間隔都要重新取樣", () => {
  assert.equal(tick(0,99),0);
  assert.equal(tick(10,101,{source:"Fubon",priceOrigin:"broker-last"}),0);
  assert.equal(tick(20,99,{source:"TWSE MIS"}),0);
  assert.equal(tick(81,101),0);
  assert.equal(tick(91,99),0);
  assert.equal(tick(151,101),1);
});

test("舊版到價提醒不需要前筆，重複啟用仍只保留最近 10 筆", () => {
  app.evalIn("delete priceAlertsState.alerts[0].cross");
  for(let i=0;i<12;i++) {
    app.evalIn('Object.assign(priceAlertsState.alerts[0],{active:true,triggeredAt:""})');
    assert.equal(tick(i,100+i),1);
  }
  assert.deepEqual(JSON.parse(app.evalIn("JSON.stringify(priceAlertsState.alerts[0].history.map(e=>e.price))")), [111,110,109,108,107,106,105,104,103,102]);
});

test("跨日與超過時效的前筆不能觸發，連線失敗必須清掉基準", async () => {
  assert.equal(tick(0,99),0);
  await app.evalIn(`(async()=>{
    quoteMonitor = newQuoteMonitor(getSelectedSource());
    fetchApi = async()=>{ throw new Error("offline"); };
    await loadMarketData({renderNow:false});
  })()`);
  assert.equal(app.evalIn("crossSamples.size"),0);
  assert.equal(tick(10,101),0);
  const midnight = Date.parse("2026-09-08T00:00:00+08:00");
  now=midnight-10000;
  const offset=(midnight-start)/1000;
  assert.equal(tick(offset-10,99),0);
  assert.equal(tick(offset+5,101),0);
  assert.equal(tick(offset+10,99),0);
  now=midnight+140000;
  assert.equal(tick(offset+40,101),0);
});
