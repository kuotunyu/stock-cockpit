import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { createAppWindow } from "../helpers/dom-harness.mjs";

let app;
before(async () => {
  app = await createAppWindow();
  app.evalIn(`
    marketNow = () => Date.parse("2026-09-07T10:00:00+08:00");
    isTaiwanMarketSession = () => true;
    quoteMonitor = newQuoteMonitor("official");
    window.detailProbe = (over, closes, endDay) => {
      const stock = { code:"2330", name:"合成", sourceKind:"realtime", priceOrigin:"mis-z", official:true,
        source:"TWSE MIS", asOf:"2026/09/07 10:00:00", price:100, spark:[98,99,100], groups:[], strategies:[],
        turnover:null, avgVol:null, ...over };
      const candles = closes.map((close, i) => ({
        date: new Date(Date.parse(endDay) - 86400000 * (closes.length-1-i)).toISOString().slice(0,10), close
      }));
      detailHistoryCache.set(stock.code, { candles });
      stocks.splice(0, stocks.length, stock);
      state.selectedCode = stock.code;
      state.detailTab = "均線";
      renderDetail();
      const details = buildIndicatorDetail(stock);
      const values = key => details[key].metrics.map(m => m.value);
      return {
        closes: getDailyClosesForStock(stock),
        ma: values("技術均線"), risk: values("風險提醒"), note: details["風險提醒"].note,
        tab: [...document.querySelectorAll("#chartMetrics strong")].map(el => el.textContent),
        flags: document.querySelectorAll("#chartMetrics .cm-flag").length,
        tabNote: document.getElementById("chartMetricsNote").textContent,
      };
    };
  `);
});
after(() => app.cleanup());

const history = Array(20).fill(100);
const probe = (over = {}, closes = history, day = "2026-09-04") =>
  JSON.parse(app.evalIn(`JSON.stringify(detailProbe(${JSON.stringify(over)},${JSON.stringify(closes)},"${day}"))`));

test("盤中同一日只算一次，跨日即使平價也納入今日暫估", () => {
  const same = probe({price:110}, history, "2026-09-07");
  assert.deepEqual(same.closes, [...history.slice(1),110]);
  assert.deepEqual(same.ma.slice(0,2), ["102","100.5"]);
  assert.deepEqual(same.tab.slice(1,3), same.ma.slice(0,2));
  const flat = probe({}, [50,...history.slice(1)]);
  assert.equal(flat.closes.length, 21);
  assert.equal(flat.ma[1], "100");
  assert.match(flat.tabNote, /暫估/);
});

test("即時報價不適用時只算歷史，缺價、備援和舊價不得改變均線或給出方向", () => {
  for (const over of [{price:null}, {quoteMissing:true}, {priceStale:true}, {priceOrigin:"yahoo"},
    {corporateActionBaseline:true}, {previousClose:90},
    {priceOrigin:"mis-pz"}, {asOf:"2026/09/07 09:50:00"}, {asOf:"2026/09/07 10:05:00"}, {asOf:""}]) {
    const result = probe({price:120,...over});
    assert.deepEqual(result.closes, history);
    assert.deepEqual(result.ma.slice(0,2), ["100","100"]);
    assert.equal(result.flags, 0);
    assert.equal(result.ma[3], "--");
    assert.match(result.tabNote, /09\/04/);
  }
});

test("不足 20 根的日 K 仍可算 MA5，兩處使用同一系列，取價失敗後只看日 K", () => {
  const active = probe({price:110, previousClose:100}, history.slice(-6));
  assert.equal(active.ma[0], "102");
  assert.deepEqual(active.tab.slice(1,3), ["102","101.43"]);
  assert.deepEqual(active.tab.slice(1,3), active.ma.slice(0,2));
  app.evalIn("quoteMonitor.failures = 1");
  try {
    const result = probe({price:110}, history.slice(-6));
    assert.deepEqual(result.tab.slice(1,3), ["100","100"]);
    assert.equal(result.flags, 0);
  } finally {
    app.evalIn("quoteMonitor.failures = 0");
  }
});

test("均線資料不足不補零，量比與週轉率保留已知的零", () => {
  const empty = probe({price:null, spark:[]}, []);
  assert.deepEqual(empty.ma, ["--","--","--","--"]);
  assert.deepEqual(empty.tab.slice(1), ["--","--","--","--"]);
  assert.deepEqual(empty.risk.slice(2), ["--","資料不足"]);
  const zero = probe({turnover:0, avgVol:0});
  assert.deepEqual(zero.tab.slice(3), ["0","0%"]);
  assert.deepEqual(zero.risk.slice(2), ["0%","低"]);
  const partial = probe({margin:{marginBalance:null, marginChange:null, shortBalance:0, shortMarginRatio:null}});
  assert.deepEqual(partial.risk, ["--","--","0 張","--"]);
  assert.doesNotMatch(partial.note, /0%/);
});

test("行情失敗才使用圖表歷史價，週月 K 保留原週期，沒有前期收盤時不推算漲跌", () => {
  for (const [period, label, baseline] of [["week", "歷史週K", "前週收"], ["month", "歷史月K", "前月收"], ["day", "歷史日K", "昨收"]]) {
    const result = JSON.parse(app.evalIn(`JSON.stringify((() => {
      stocks.length = 0;
      const stock = hydrateStockFromTechnical({
        code: "2330", period: "${period}", name: "合成",
        candles: [{date:"2026-09-04", open:95, high:102, low:93, close:100, volumeLots:900}]
      });
      state.selectedCode = stock.code;
      state.detailTab = "均線";
      renderDetail();
      return [getQuoteDisplayContext(stock).label, document.querySelector("#chartMetrics em").textContent,
        stock.previousClose, stock.change, document.getElementById("detailChange").textContent];
    })())`));
    assert.deepEqual(result, [label, baseline, null, null, "漲跌 --"]);
  }
});
