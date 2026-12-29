import test from "node:test";
import assert from "node:assert/strict";
import {
  buildStockMarketCalendarStatus, parseTradingCalendarSource, previousScheduledTradingDate,
} from "../../trading-calendar.mjs";
import { normalizeDividendMarketRows } from "../../dividend-schedule.mjs";
import { createCorporateActions, normalizeCorporateActionResultRows } from "../../corporate-actions.mjs";
import { createMarketHistory, normalizeTwseHistoryRow, normalizeTpexHistoryRow } from "../../market-history.mjs";

test("缺欄或不存在的日期不可補成今天，部分破損的休市表不能推定開市", () => {
  for (const bad of [{}, null, { Date: "20260229" }, { Date: "1151331" }]) {
    assert.throws(() => parseTradingCalendarSource("sessions", [bad]), /有效日期/);
    assert.throws(() => parseTradingCalendarSource("holidays", [{ Date: "1150101" }, bad]), /無效日期/);
  }
  const result = parseTradingCalendarSource("sessions", [{}, { Date: "1130229" }]);
  assert.deepEqual(result.tradingDays, ["20240229"]);
});

test("舊年度休市表無法確認次年工作日，實際成交日與明示開市優先", () => {
  const evidence = { sources: { holidays: { status: "fresh" } },
    holidayRows: [{ date: "20260101", name: "休市" }] };
  assert.equal(buildStockMarketCalendarStatus(evidence, "20270101").stockTradingDay, null);
  assert.equal(buildStockMarketCalendarStatus(evidence, "20260101").confidence, "official-holiday");
  assert.equal(previousScheduledTradingDate("20260102", evidence.holidayRows), "20251231");
  evidence.holidayRows.push({ date: "20260103", name: "開始交易" });
  assert.equal(buildStockMarketCalendarStatus(evidence, "20260103").confidence, "calendar-open-override");
  evidence.tradingDays = ["20260103"];
  assert.equal(buildStockMarketCalendarStatus(evidence, "20260103").confidence, "actual-session");
});

test("公告與結果表缺日期時不建立今天的公司行動", () => {
  assert.throws(() => normalizeDividendMarketRows("TWSE", [{ Code: "2330" }]), /日期/);
  assert.throws(() => normalizeDividendMarketRows("TPEx", [{ SecuritiesCompanyCode: "1234" }]), /日期/);
  assert.equal(normalizeCorporateActionResultRows([[undefined, "2330", "", 100, 95]]).size, 0);
});

test("撤回公告不參與還原，仍保留在持有期間的證據", () => {
  let history = { dividends: { "2330": { "20260102": { kind: "除息", status: "withdrawn" } } } };
  const engine = createCorporateActions({ currentHistory: () => history });
  assert.deepEqual(engine.corporateActionHistoryForCode("2330"), []);
  assert.equal(engine.holdingActionEvidence("2330", "20260102")[0].status, "withdrawn");
  history = { corporateActionResults: { "2330": { "20260102": { preClose: 100, referencePrice: 95 } } } };
  assert.equal(engine.corporateActionResultRatio("2330", "20260102"), 0.95);
});

test("兩市場的成交量單位、除息標記與參考價分開處理", () => {
  const row = ["115/01/02", 2000, 0, 94, 97, 93, 96, "X0.00", 10];
  const listed = normalizeTwseHistoryRow(row, "2330", "A");
  assert.equal(listed.exchangeCorporateActionMark, true);
  assert.equal(listed.volumeLots, 2);
  const otc = normalizeTpexHistoryRow([...row.slice(0, 7), 1, 10], "1234", "B");
  assert.equal(otc.exchangePreviousClose, 95);
  assert.equal(otc.volumeShares, 2000000);
});

test("要求來源證據時重新核對寬鬆快取，錯誤月與官方確認空月分開記錄", async t => {
  const service = createMarketHistory();
  const quote = { code: "2330", exchange: "TWSE" };
  const replies = [{}, {}, { stat: "OK", data: [[undefined, 0, 0, 95, 95, 95, 95, 0]] },
    { stat: "很抱歉，沒有符合條件的資料!", total: 0 }];
  const request = t.mock.method(globalThis, "fetch", async () => ({ ok: true, json: async () => replies.shift() }));
  await service.getStockHistory(quote, "20260101", 1);
  for (const status of ["failed", "failed", "confirmed-empty"]) {
    const sourceEvidence = {};
    const rows = await service.getStockHistory(quote, "20260101", 1, { sourceEvidence });
    assert.deepEqual(rows, []);
    assert.equal(sourceEvidence.official[0].status, status);
  }
  assert.equal(request.mock.callCount(), 4);
});

test("同一個月混有缺日期列，保留可驗證的日 K", async t => {
  const service = createMarketHistory();
  const data = ["", "115/01/02"].map(date => [date, 0, 0, 95, 95, 95, 95, 0]);
  t.mock.method(globalThis, "fetch", async () => ({ ok: true, json: async () => ({ stat: "OK", data }) }));
  const sourceEvidence = {};
  const rows = await service.getStockHistory({ code: "2330", exchange: "TWSE" }, "20260105", 1, { sourceEvidence });
  assert.deepEqual(rows.map(row => row.date), ["2026/01/02"]);
  assert.equal(sourceEvidence.official[0].status, "success");
});
