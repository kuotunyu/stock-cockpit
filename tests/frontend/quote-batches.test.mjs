import test, { beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { createAppWindow } from "../helpers/dom-harness.mjs";

let app;
const run = code => app.evalIn(code);
const read = code => JSON.parse(run("JSON.stringify(" + code + ")"));

beforeEach(async () => {
  app = await createAppWindow();
  run(`
    Object.defineProperty(document, "hidden", { configurable: true, value: false });
    getSelectedSource = () => "official";
    window.now = Date.parse("2026-09-07T02:00:00Z");
    Date.now = marketNow = () => window.now;
    getTaiwanClockParts = () => ({isoDate:"2026-09-07"});
    isTaiwanMarketSession = () => true;
    renderLiveDataUpdate = renderSourceSwitch = scheduleAlertSync = showToast = playAlertBeep = () => {};
    window.fired = [];
    notifyPriceAlert = alert => fired.push(alert.code);
    window.codes = Array.from({ length: 101 }, (_, i) => String(3000 + i));
    getTrackedQuoteCodes = () => [...codes];
    planLiveQuotes = codes => ({codes, priority:1});
    stocks.length = 0;
    state.selectedCode = "3000";
    window.quote = (code, price, offset = 0) => ({
      code, price, source: "TWSE MIS", sourceKind:"realtime", priceOrigin:"mis-z",
      asOf: new Date(window.now + offset).toISOString()
    });
    priceAlertsState.alerts = ["3000","3100"].map(code => ({
      id: code, code, active:true, op:">=", price:100, cross:true, createdAt:new Date(now-10000).toISOString()
    }));
    quoteMonitor = newQuoteMonitor("official");
    window.requests = [];
    fetchApi = () => new Promise((resolve, reject) => requests.push({
      send: (...quotes) => resolve({ ok:true, sourceKey:"official", quotes, generatedAt:new Date(now).toISOString() }),
      fail: () => reject(new Error("offline"))
    }));
    window.begin = () => {
      window.now += 1000;
      window.round = loadMarketData({live:true, renderNow:false});
    };
    begin();
  `);
});
afterEach(() => app.cleanup());

test("兩批穿越各自保留基準，抵達即觸發，倒序與跨批夾帶不重複通知", async () => {
  await run('requests[0].send(quote("3000",99)); requests[1].send(quote("3100",99)); round');
  assert.equal(run("crossSamples.size"), 2);
  run('begin(); requests[3].send(quote("3100",101),quote("3000",150),quote("3100",102))');
  await app.settle();
  assert.deepEqual(read("fired"), ["3100"]);
  assert.equal(run('stocks.find(s=>s.code==="3000").price'), 99);
  assert.equal(run('crossSamples.has("3000")'), true);
  assert.equal(run("quoteMonitor.progress.finished"), 1);
  await run('requests[2].send(quote("3000",101)); round');
  assert.deepEqual(read("fired"), ["3100","3000"]);
  assert.deepEqual(read("priceAlertsState.alerts.map(a=>a.history.length)"), [1,1]);
  assert.equal(run("dataState.quoteCount"), 2);
  assert.equal(run("quoteMonitor.missing"), 99);
  assert.equal(run("watchRound.size"), 2);
  await run('begin(); requests[4].send(quote("3000",88,-5000)); requests[5].send(quote("3100",101)); round');
  assert.equal(run('stocks.find(s=>s.code==="3000").price'), 101);
  assert.equal(run("fired.length"), 2);
});

test("首批失敗只清除該批穿越基準，重連第一筆不跨越斷點", async () => {
  await run('requests[0].send(quote("3000",99)); requests[1].send(quote("3100",99)); round');
  await run('begin(); requests[2].fail(); requests[3].send(quote("3100",101)); round');
  assert.deepEqual(read("fired"), ["3100"]);
  assert.equal(run("quoteMonitor.failedCount"), 100);
  assert.equal(run("dataState.degraded"), true);
  assert.equal(run('stocks.find(s=>s.code==="3000").quoteMissing'), true);
  assert.equal(run('watchRound.has("3100")'), true);
  await run('begin(); requests[4].send(quote("3000",101)); requests[5].send(quote("3100",101)); round');
  assert.equal(run("quoteMonitor.failedCount"), 0);
  assert.deepEqual(read("fired"), ["3100"]);
});

test("兩批都失敗時整輪回傳 false，保留最後成功時間", async () => {
  assert.equal(await run('dataState.lastUpdated="09:59:55"; requests[1].fail(); requests[0].fail(); round'), false);
  assert.equal(run("dataState.lastUpdated"), "09:59:55");
  assert.equal(run("quoteMonitor.failures"), 1);
  assert.ok(run("dataState.failedSince"));
});

for (const [label, change] of [
  ["帳號", "authScopeGeneration++"], ["來源", 'getSelectedSource = () => "broker"'],
  ["清單", 'watchLists[1] = new Set(["9999"])'], ["追蹤集合", "codes.pop()"],
]) {
  test(label + "切換後舊批次不可寫回", async () => {
    run('requests[0].send(quote("3000",99))');
    await app.settle();
    assert.equal(run('stocks[0].price'), 99);
    run(change);
    assert.equal(await run('requests[1].send(quote("3100",101)); round'), false);
    assert.equal(run('stocks.some(s=>s.code==="3100")'), false);
    assert.equal(run("quoteMonitor.progress"), null);
  });
}

test("新一輪先完成，舊請求即使忽略取消訊號也不能覆寫", async () => {
  await run('window.oldRound=round; begin(); requests[2].send(quote("3000",101)); requests[3].send(); round');
  await run('requests[0].send(quote("3000",90)); requests[1].fail(); oldRound');
  assert.equal(run("stocks[0].price"), 101);
  assert.equal(run("quoteMonitor.failedCount"), 0);
});
