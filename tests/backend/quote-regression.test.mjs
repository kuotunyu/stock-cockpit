// 行情不得倒退：來源暫時缺價、漏列、回傳錯誤包或較舊的節點時，保留當日最後一筆成交，只接受報價時間較新的資料。
import test, { after, beforeEach, mock as clock } from "node:test";
import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { importServer } from "../helpers/test-server.mjs";
import { stockDayAllRow, misQuoteRow } from "../helpers/fixtures.mjs";

const at = time => Date.parse(`2026-09-07T${time}+08:00`);
clock.timers.enable({ apis: ["Date"], now: at("10:00:05") });

const MIS = /mis\.twse\.com\.tw\/stock\/api\/getStockInfo/;
const YAHOO = /query1\.finance\.yahoo\.com/;
let misPayload, yahoo, closeDateOff;
const { mod, mock, dataDir } = await importServer({
  routes: [
    { match: /openapi\.twse\.com\.tw\/v1\/exchangeReport\/STOCK_DAY_ALL/, reply: () => [
      stockDayAllRow({ code: "2330", name: "台積電", close: 88, dateOff: closeDateOff }) ] },
    { match: /tpex\.org\.tw\/openapi\/v1\/tpex_mainboard_daily_close_quotes/, reply: [] },
    { match: MIS, reply: () => misPayload },
    { match: YAHOO, reply: () => ({ chart: { result: [{ meta: yahoo ? {
      regularMarketPrice: yahoo.price, regularMarketTime: Math.floor(at(yahoo.time) / 1000), chartPreviousClose: 90,
      regularMarketOpen: 91, regularMarketDayHigh: 99, regularMarketDayLow: 89 } : {} }] } }) },
    { match: /openapi\.twse\.com\.tw\/v1\/opendata\/t187ap03_L/, reply: [] },
    { match: /tpex\.org\.tw\/openapi\/v1\/mopsfin_t187ap03_O/, reply: [] },
  ],
});
after(async () => {
  mod.configureMisBudgetForTest();
  mock.restore();
  clock.timers.reset();
  await rm(dataDir, { recursive: true, force: true });
});

const row = patch => ({ msgArray: [misQuoteRow({ code: "2330", y: 90, v: 500, ...patch })], rtcode: "0000" });
async function quote(time, payload) {
  clock.timers.setTime(at(time));
  misPayload = payload;
  const body = await mod.getQuotes(["2330"]);
  const q = body.quotes[0];
  return { price: q.price, time: q.asOf.slice(11), origin: q.priceOrigin, q, body };
}
const brief = ({ price, time, origin }) => [price, time, origin];
const TRADE = [100, "10:00:00", "mis-z"];

// 每案用不同的時段，避開 10 秒整包快取與 30 秒 Yahoo 快取，並以第一筆成交開始。
beforeEach(() => {
  mod.configureMisBudgetForTest();
  yahoo = { price: 95, time: "09:40:00" };
  closeDateOff = -3;
});
const firstTrade = () => quote("10:00:05", row({ z: 100, t: "10:00:00", o: 92, h: 101, l: 91 }));

test("第二輪沒有成交價時，保留 10:00 成交，不退回 09:40 的 Yahoo 價", async () => {
  assert.deepEqual(brief(await firstTrade()), TRADE);
  assert.deepEqual(brief(await quote("10:00:45", row({ t: "10:00:00" }))), TRADE);
  assert.deepEqual(brief(await quote("10:01:25", { msgArray: [], rtcode: "0000" })), TRADE, "整列漏回");
});

test("較舊節點回傳更早的成交時忽略，同一秒的更正與較新成交採用", async () => {
  await quote("10:02:00", row({ z: 100, t: "10:02:00" }));
  assert.deepEqual(brief(await quote("10:02:40", row({ z: 99, t: "10:01:55" }))), [100, "10:02:00", "mis-z"]);
  assert.deepEqual(brief(await quote("10:03:20", row({ z: 100.5, t: "10:02:00" }))), [100.5, "10:02:00", "mis-z"]);
  assert.deepEqual(brief(await quote("10:04:00", row({ z: 98, t: "10:03:50" }))), [98, "10:03:50", "mis-z"]);
});

test("參考價只有比成交新時才顯示，維持原本的參考價標示", async () => {
  await quote("10:05:05", row({ z: 100, t: "10:05:00" }));
  assert.deepEqual(brief(await quote("10:05:45", row({ pz: 97, t: "10:05:00" }))), [100, "10:05:00", "mis-z"]);
  assert.deepEqual(brief(await quote("10:06:25", row({ pz: 97, t: "10:06:20" }))), [97, "10:06:20", "mis-pz"]);
});

test("Yahoo 確實較新時採用，但不混入舊成交當時的高低價與成交量", async () => {
  await quote("10:07:05", row({ z: 100, t: "10:07:00", o: 92, h: 101, l: 91 }));
  yahoo = { price: 97, time: "10:40:00" };
  const later = await quote("11:00:00", { msgArray: [], rtcode: "0000" });
  assert.deepEqual(brief(later), [97, "10:40:00", "yahoo"]);
  assert.deepEqual([later.q.open, later.q.high, later.q.low, later.q.volumeLots, later.q.previousClose], [91, 99, 89, null, 90]);
});

test("錯誤包不算成功：保留剛才的即時價、回報來源失敗，也不轉打 Yahoo", async () => {
  mod.configureMisBudgetForTest({ capacity: 10, refillMs: 2500, ttlMs: 1000, staleMaxMs: 300_000 });
  await quote("11:10:05", row({ z: 100, t: "11:10:00" }));
  const before = mock.callsFor(YAHOO).length;
  for (const [time, payload] of [["11:10:45", { rtcode: "9999", msgArray: [] }], ["11:11:25", {}]]) {
    const result = await quote(time, payload);
    assert.deepEqual(brief(result), [100, "11:10:00", "mis-z"]);
    assert.ok(result.body.realtimeError, "必須揭露即時來源失敗");
  }
  assert.equal(mock.callsFor(YAHOO).length, before);
});

test("限流且即時列過期時，仍用今日最後成交，不退回前一日收盤", async () => {
  mod.configureMisBudgetForTest({ capacity: 1, refillMs: 3_600_000, ttlMs: 1000, staleMaxMs: 300_000 });
  await quote("11:20:05", row({ z: 100, t: "11:20:00" }));
  const late = await quote("11:30:00", row({ z: 120, t: "11:29:55" }));
  assert.equal(late.body.dataQuality.throttled, true);
  assert.deepEqual(brief(late), [100, "11:20:00", "mis-z"]);
});

test("帶有未來時間的成交不能擋住後續正常成交", async () => {
  await quote("11:40:00", row({ z: 200, t: "12:40:00" }));
  assert.deepEqual(brief(await quote("11:40:40", row({ z: 101, t: "11:40:30" }))), [101, "11:40:30", "mis-z"]);
});

test("今日官方收盤已公布時採用收盤，隔日也不沿用前一日成交", async () => {
  yahoo = null;
  await quote("13:20:00", row({ z: 100, t: "13:19:55" }));
  closeDateOff = 0;
  const closed = await quote("15:00:00", row({ t: "13:30:00" }));
  assert.deepEqual([closed.price, closed.origin], [88, "daily-close"]);
  closeDateOff = -1;
  mod.configureMisBudgetForTest();
  await quote("15:10:00", row({ z: 100, t: "13:30:00" }));
  clock.timers.setTime(at("09:01:00") + 86400000);
  misPayload = { msgArray: [], rtcode: "0000" };
  const [next] = (await mod.getQuotes(["2330"])).quotes;
  assert.equal(next.priceOrigin, "daily-close");
});
