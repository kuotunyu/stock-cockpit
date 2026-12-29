// 裝置時鐘與伺服器不同步時的到價提醒：以回應標頭校正，剩餘誤差容忍 2 秒，超出時畫面要說明原因，不能安靜失效。
import test, { beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { createAppWindow } from "../helpers/dom-harness.mjs";

const start = Date.parse("2026-09-07T10:00:00+08:00");
let app, trueNow, skew;

beforeEach(async () => {
  app = await createAppWindow();
  trueNow = start;
  skew = 0;
  // new Date() 也要跟著走，否則「是否為今天」仍用真實日期判斷。
  const RealDate = app.win.Date;
  app.win.Date = class extends RealDate {
    constructor(...args) { super(...(args.length ? args : [trueNow + skew])); }
    static now() { return trueNow + skew; }
  };
  app.win.EventSource = class {
    constructor() { app.win.feed = this; }
    close() { this.closed = true; }
  };
  app.evalIn(`
    playAlertBeep = () => {};
    notifyPriceAlert = () => {};
    scheduleAlertSync = () => {};
    stocks.length = 0;
    stocks.push({ code: "2330", name: "台積電", price: 90, source: "TWSE MIS", sourceKind: "realtime", priceOrigin: "mis-z",
      spark: [], groups: [], strategies: [] });
    state.selectedCode = "2330";
  `);
});
afterEach(async () => {
  app.evalIn("stopBrokerTape()");
  await app.settle(2); // 觸發提醒後的重繪會帶起背景載入，先讓它結束再關視窗
  app.cleanup();
});

const alerts = () => JSON.parse(app.evalIn("JSON.stringify(priceAlertsState.alerts)"));
const text = id => app.evalIn(`document.getElementById("${id}").textContent`);
function setAlert(patch = {}) {
  app.evalIn(`priceAlertsState.alerts = [${JSON.stringify({ id: "a", code: "2330", op: ">=", price: 100, active: true,
    createdAt: new Date(start - 60000).toISOString(), ...patch })}]`);
}
// 走真正的 fetchApi：每次請求耗時 200 毫秒，標頭只有整秒。
async function answerFromServer(times = 3) {
  app.win.fetch = async () => {
    trueNow += 100;
    const date = new Date(Math.floor(trueNow / 1000) * 1000).toUTCString();
    trueNow += 100;
    return { ok: true, status: 200, headers: { get: name => name.toLowerCase() === "date" ? date : null }, json: async () => ({ ok: true }) };
  };
  for (let i = 0; i < times; i++) {
    await app.evalIn('fetchApi("/api/health")');
    trueNow += 450;
  }
}
function openTape() {
  app.evalIn(`
    sourceState.selected = "broker";
    quoteMonitor = newQuoteMonitor("broker");
    quoteMonitor.received = Date.now();
    marketDataController = null;
    syncBrokerTape(stocks[0]);
    startBrokerTape();
  `);
  send({ kind: "ready", code: "2330" });
}
function send(message) {
  app.win.feed.onmessage({ data: JSON.stringify(message) });
}
function trade(price, latency = 100) {
  send({ kind: "trade", code: "2330", price, size: 1, serial: 1, time: (trueNow - latency) * 1000 });
}
function officialTick(price, ageMs) {
  return app.evalIn(`(() => {
    Object.assign(stocks[0], ${JSON.stringify({ price, asOf: new Date(trueNow - ageMs).toISOString() })});
    return checkPriceAlerts(new Set(["2330"]), { renderNow: false });
  })()`);
}

for (const offset of [-2000, -500, 0, 500, 2000]) {
  test(`逐筆：尚未取得伺服器時間，裝置時鐘偏差 ${offset} 毫秒仍會觸發`, () => {
    skew = offset;
    setAlert();
    openTape();
    trade(101);
    assert.equal(alerts()[0].active, false);
    assert.equal(text("streamPrice"), "101");
  });
}

for (const offset of [-300000, -30000, 30000, 300000]) {
  test(`逐筆與官方報價：裝置時鐘偏差 ${offset / 1000} 秒，以伺服器時間校正後仍會觸發並提示`, async () => {
    skew = offset;
    await answerFromServer();
    setAlert();
    openTape();
    trade(101);
    assert.equal(alerts()[0].active, false, "逐筆");
    app.evalIn('stopBrokerTape(); sourceState.selected = "official"');
    setAlert();
    assert.equal(officialTick(101, 5000), 1, "官方報價");
    app.evalIn("renderPriceAlertBox(stocks[0])");
    assert.match(app.evalIn("el.priceAlertBox.textContent"), offset < 0 ? /裝置時鐘慢約/ : /裝置時鐘快約/);
  });
}

test("校正後的時間也用在建立時刻：時鐘偏快時，新提醒不會等到追上才生效", async () => {
  skew = 300000;
  await answerFromServer();
  app.evalIn('priceAlertsState.alerts = []; addPriceAlert("2330", ">=", 100, { silent: true })');
  trueNow += 10000;
  assert.equal(officialTick(101, 1000), 1);
});

test("時鐘準確時不顯示校正提示；時鐘被調回後改用新的偏差", async () => {
  await answerFromServer();
  setAlert();
  app.evalIn("renderPriceAlertBox(stocks[0])");
  assert.doesNotMatch(app.evalIn("el.priceAlertBox.textContent"), /裝置時鐘/);
  skew = -60000;
  await answerFromServer();
  assert.equal(officialTick(101, 5000), 1);
  skew = 0;
  await answerFromServer();
  setAlert();
  assert.equal(officialTick(101, 5000), 1);
  app.evalIn("renderPriceAlertBox(stocks[0])");
  assert.doesNotMatch(app.evalIn("el.priceAlertBox.textContent"), /裝置時鐘/);
});

test("超過 2 秒的未來成交不觸發，但串流狀態要說明，恢復後照常判斷", () => {
  setAlert();
  openTape();
  trade(101, -3000);
  assert.equal(alerts()[0].active, true);
  assert.match(text("streamState"), /時鐘/);
  trade(101);
  assert.equal(alerts()[0].active, false);
  assert.doesNotMatch(text("streamState"), /時鐘/);
});

test("伺服器回報成交時間不符時，提醒暫停的原因不會被心跳訊息蓋掉", () => {
  setAlert();
  openTape();
  trade(90);
  send({ kind: "rejected", code: "2330", reason: "ahead" });
  assert.match(text("streamState"), /主機時鐘偏慢/);
  trueNow += 31000;
  send({ kind: "heartbeat" });
  assert.match(text("streamState"), /主機時鐘偏慢/);
  send({ kind: "rejected", code: "2330", reason: "late" });
  assert.match(text("streamState"), /落後/);
  trade(101);
  assert.equal(alerts()[0].active, false);
});

test("官方報價時間超前主機時鐘時不觸發，提醒盒說明原因", () => {
  setAlert();
  assert.equal(officialTick(101, -5000), 0);
  app.evalIn("renderPriceAlertBox(stocks[0])");
  assert.match(app.evalIn("el.priceAlertBox.textContent"), /主機時鐘/);
});

test("容許的未來報價不會讓觸發時間早於報價時間，否則伺服器會丟棄紀錄", () => {
  setAlert();
  assert.equal(officialTick(101, -1500), 1);
  const [record] = alerts()[0].history;
  assert.ok(Date.parse(record.triggeredAt) >= Date.parse(record.quotedAt), JSON.stringify(record));
});

test("自選量測只保留最近 500 筆有效成交，保留負偏差，關閉後清除", () => {
  app.evalIn(`
    state.screen = "watchlist";
    state.watchList = "1";
    watchLists[1] = new Set(["2330","0050"]);
    sourceState.selected = "broker";
    quoteMonitor = newQuoteMonitor("broker");
    quoteMonitor.received = Date.now();
    marketDataController = null;
    startBrokerTape(true);
  `);
  const report = () => JSON.parse(app.evalIn("JSON.stringify(tapeSummary(brokerTape))"));
  assert.equal(report().exchangeToServerMs.p95, null);
  send({kind:"ready",code:"2330"});
  for (let i = 0; i <= 500; i++) {
    trueNow += 20;
    const delay = i === 0 ? 1000 : i - 2;
    const ms = trueNow - 100;
    send({kind:"trade",code:"2330",time:ms*1000,price:99,size:1,receivedAt:ms+delay});
  }
  send({kind:"trade",code:"0050",time:trueNow*1000,price:77,size:1,receivedAt:trueNow});
  const result = report();
  assert.equal(result.accepted,501);
  assert.equal(result.activeSymbols,1);
  assert.deepEqual(result.exchangeToServerMs,{n:500,p50:248,p95:473,negative:1});
  assert.equal(result.exchangeToBrowserMs.p95,100);
  trueNow += 31000;
  app.evalIn("drawWatchTape(brokerTape)");
  assert.match(text("watchStreamRows"), /超過 30 秒/);
  app.evalIn("stopBrokerTape()");
  assert.equal(text("watchStreamStats"),"");
  assert.equal(text("watchStreamRows"),"");
});

test("個股價齡採校正後時間，分開成交、備援與參考價，缺價或收盤不推算", async () => {
  skew = 60000;
  await answerFromServer();
  const label = patch => app.evalIn(`publicQuoteAge({...stocks[0],official:true,asOf:"2026/09/07 09:58:58",...${JSON.stringify(patch)}},marketNow())`);
  assert.match(label({}), /MIS 成交.*1 分/);
  assert.match(label({priceOrigin:"yahoo"}), /Yahoo 備援/);
  assert.match(label({priceOrigin:"mis-pz"}), /MIS 參考/);
  assert.match(label({asOf:"2026/09/07 10:10:00"}), /超前/);
  assert.match(label({asOf:"2026/09/06 13:30:00"}), /非今日/);
  assert.match(label({asOf:"2026/09/07"}), /不明/);
  assert.equal(label({quoteMissing:true}),"");
  assert.equal(label({priceOrigin:"daily-close"}),"");
});
