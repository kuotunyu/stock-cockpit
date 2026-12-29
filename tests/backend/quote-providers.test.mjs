import test from "node:test";
import assert from "node:assert/strict";
import { createMisFeed } from "../../mis-feed.mjs";
import { createQuoteProviders } from "../../quote-providers.mjs";
import {
  normalizeDailyTwse, normalizeDailyTpex, normalizeMisQuote, normalizeYahooQuote,
  normalizeFubonQuote, applyCorporateActionQuoteBaseline,
} from "../../quote-quality.mjs";

const ref = Object.freeze({ code: "2330", exchange: "TWSE", rawDate: "20261222",
  price: 100, previousClose: 95, volumeLots: 520, priceOrigin: "daily-close" });
const reference = { byCode: new Map([[ref.code, ref]]) };
const trade = { c: ref.code, d: "20261223", t: "10:00:00", z: "101", y: "100" };

test("官方收盤保留平盤與未知基準的差異，只有事件證據能校正零漲跌", () => {
  const flat = normalizeDailyTwse({ Code: ref.code, ClosingPrice: "100", Change: "0.0000" });
  assert.equal(applyCorporateActionQuoteBaseline(flat, () => null), flat);
  assert.equal(applyCorporateActionQuoteBaseline(flat, () => ({ referencePrice: 98 })).change, 2);
  assert.equal(flat.change, 0);
  assert.equal(normalizeDailyTpex({ Close: "100", Change: "除息" }).previousClose, null);
});

test("不同交易日不可沿用舊基準或成交量，MIS 參考價仍須標明來源", () => {
  const missing = { ...trade, z: "-", y: "-", oz: "0" };
  assert.equal(normalizeMisQuote(missing, ref).priceOrigin, "daily-close");
  assert.equal(normalizeMisQuote({ ...missing, pz: "102" }, ref).priceOrigin, "mis-pz");
  const yahoo = normalizeYahooQuote({ rawDate: trade.d, price: 103, previousClose: 100 }, null, ref);
  assert.equal(yahoo.change, 3);
  assert.equal(yahoo.volumeLots, null);
  const broker = normalizeFubonQuote({ symbol: ref.code, date: trade.d, lastPrice: 103 }, ref);
  assert.equal(broker.previousClose, null);
  assert.equal(broker.volumeLots, null);
});

test("MIS 亂序保留較新成交，隔日缺價清除前日成交", async () => {
  let now = Date.parse("2026-12-23T10:00:01+08:00");
  let row = trade;
  const feed = createMisFeed({ clock: () => now, fetchJson: async () => ({ msgArray: [row] }) });
  const read = async () => (await feed.fetchMisQuotes([ref.code], reference))[0];
  assert.deepEqual(await read(), trade);
  now += 10000;
  row = { ...trade, t: "09:59:58", z: "98" };
  assert.deepEqual(await read(), trade);
  now += 86400000;
  row = { ...trade, d: "20261224", z: "-" };
  assert.deepEqual(await read(), row);
});

test("供應商實例各自快取清單與 MIS 列，同一實例的重疊查詢共用額度", async () => {
  let calls = 0;
  function make(price) {
    const feed = createMisFeed({ fetchJson: async () => {
      calls++;
      return { msgArray: [{ ...trade, z: String(price) }] };
    } });
    return createQuoteProviders({
      ...feed, dataSourceLabels: { official: "官方", broker: "券商" },
      normalizeDataSource: source => source, getReferenceData: async () => reference,
      getCompanyDirectory: async () => ({
        issuedShares: new Map(),
        companyMeta: new Map([[ref.code, { industry: "半導體業" }]])
      }),
      peekDividendSchedule: () => null, computeTurnoverPct: () => null,
    }).getDataProvider("official");
  }
  const a = make(101);
  const b = make(102);
  const read = async provider => (await provider.getQuotes([ref.code])).quotes[0].price;
  assert.deepEqual(await Promise.all([read(a), read(a), read(b)]), [101, 101, 102]);
  assert.equal(await read(a), 101);
  assert.equal((await a.getQuotes([ref.code])).quotes[0].industry, "半導體業");
  assert.equal(calls, 2);
});
