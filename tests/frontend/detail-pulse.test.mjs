import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { createAppWindow } from "../helpers/dom-harness.mjs";

let app;
before(async () => { app = await createAppWindow(); });
after(() => app.cleanup());

const stock = { price: 105, open: 100, high: 110, low: 98, previousClose: 100, total: 12000 };
const candles = ["08-31","09-01","09-02","09-03","09-04"].map(day => ({
  date: "2026-" + day, volumeLots: 10000, close: 100
}));
const calc = (quote = {}, rows = candles, extra = {}) =>
  app.win.detailPulseMetrics({ ...stock, ...quote }, { candles:rows, ...extra }, "2026-09-07");

test("盤中價格和累積量對照先前五根日 K，排除當日並保留有效的零", () => {
  const current = { date: "2026-09-07", close: 105, volumeLots: 12000 };
  const result = calc({}, [...candles, current]);
  assert.equal(result.mean, 100);
  assert.equal(result.meanVolume, 10000);
  assert.ok(Math.abs(result.averageChange - 5) < 0.000001);
  assert.ok(Math.abs(result.openChange - 5) < 0.000001);
  assert.equal(result.volumePercent, 120);
  assert.equal(calc({total:0}).volumePercent, 0);
  assert.equal(calc({price:100}).openChange, 0);
  assert.equal(calc({price:100}).averageChange, 0);
});

test("跨日口徑不符、日期錯序、筆數不足與公司行動都停止五日比較", () => {
  const last = date => [...candles.slice(0,-1), { ...candles.at(-1), date }];
  for (const result of [calc({ previousClose:99 }), calc({ previousClose:null }),
    calc({ corporateActionBaseline:true }), calc({}, candles, { actionAlert:true }),
    calc({}, last("2026-09-08")), calc({}, last("2026-09-03")), calc({}, last("2026-02-30")),
    calc({}, last("2026-09-07")), calc({}, candles.slice(1)), calc({}, null)]) {
    assert.equal(result.averageChange, null);
    assert.equal(result.volumePercent, null);
    assert.ok(result.openChange > 0);
  }
});

test("開盤超出區間或缺量時，只撤下無法比較的數字", () => {
  for (const open of [null, 0, 91, 115]) assert.equal(calc({open}).openChange, null);
  for (const total of [null, -1, NaN]) assert.equal(calc({total}).volumePercent, null);
  for (const volumeLots of [null, -1, 0]) {
    const result = calc({}, candles.map(bar => ({ ...bar, volumeLots })));
    assert.equal(result.volumePercent, null);
    assert.equal(result.mean, 100);
  }
});

test("盤後的盤中成交保留最後成交標示，不能升格為官方收盤", () => {
  const label = (sourceKind,priceOrigin) => app.evalIn(`getQuoteDisplayContext({
    sourceKind:"${sourceKind}",priceOrigin:"${priceOrigin}",asOf:"2026/09/07 10:00:00"
  },new Date("2026-09-07T15:00:00+08:00")).label`);
  assert.equal(label("realtime","mis-z"), "最後成交");
  assert.equal(label("broker-realtime","broker-last"), "最後成交");
  assert.equal(label("daily-close","daily-close"), "今日收盤");
  assert.equal(label("realtime","yahoo"), "Yahoo 備援");
});
