import test from "node:test";
import assert from "node:assert/strict";
import { buildPortfolio, buildSettlementSchedule } from "../../portfolio-accounting.mjs";
import { normalizeTradesPayload } from "../../trade-ledger.mjs";
import { computeTradeFee } from "../../trade-costs.mjs";
import { VERIFY_ROUND_TRIP_COST_PCT } from "../../verification-metrics.mjs";
import "../../portfolio-risk.js";

const { valueHoldings, ROUND_TRIP_COST_PCT } = globalThis.Stock1Risk;
const trades = [
  { code: "2330", date: "20261214", side: "buy", price: 100, shares: 1000, fee: 20 },
  { code: "2330", date: "20261215", side: "buy", price: 120, shares: 1000, fee: 40 },
  { code: "2330", date: "20261216", side: "sell", price: 130, shares: 500, fee: 30, tax: 195 },
].map(Object.freeze);

test("加權成本、淨賣款與剩餘部位可逐筆核對", () => {
  const pf = buildPortfolio({ records: trades });
  assert.equal(pf.holdings[0].avgCost, 110.03);
  assert.equal(pf.realized[0].costOfSold, 55015);
  assert.equal(pf.realized[0].netProceeds, 64775);
  assert.equal(pf.totals.realizedPnl, 9760);
  assert.equal(pf.totals.cost, 165045);
  assert.equal(pf.totals.cost + pf.realized[0].costOfSold, 220060);
  const schedule = buildSettlementSchedule(trades, "20261216");
  assert.deepEqual(schedule.days.map(d => [d.date, d.net]),
    [["20261216", -100020], ["20261217", -120040], ["20261218", 64775]]);
  assert.equal(buildPortfolio({ records: [trades[2]] }).ok, false);
});

test("基準日當天賣出仍享有配股，應收與實收不計入賣出損益", () => {
  const records = [...trades,
    { code: "2330", date: "20261216", side: "corporateAction", stockRatio: 0.1 },
    { code: "2330", date: "20261217", side: "dividend", price: 2, shares: 1700, status: "receivable" },
    { code: "2330", date: "20261218", side: "dividend", price: 1, shares: 1700, status: "received", fee: 10 }];
  const pf = buildPortfolio({ records });
  assert.equal(pf.holdings[0].shares, 1700);
  assert.equal(pf.totals.dividendReceivableGross, 3400);
  assert.equal(pf.totals.dividendReceivedNet, 1690);
  assert.equal(pf.totals.realizedPnl, 9760);
});

test("明確手續費為零仍保留，不套用預設最低費", () => {
  const record = { ...trades[0], id: "zero", fee: 0 };
  const ledger = normalizeTradesPayload({ records: [record] }, { todayCompact: "20261218" });
  assert.ok(computeTradeFee(record.price, record.shares) > 0);
  assert.equal(ledger.records[0].fee, 0);
  assert.equal(buildPortfolio(ledger).totals.cost, 100000);
});

test("未報價部位排除於報酬率與集中度，不能記作全額虧損", () => {
  const holdings = [1, 2, 3, 4, 5].map(code => ({ code, shares: 10, cost: 200 }));
  const values = valueHoldings(holdings, code => code === 5 ? null : code * 10);
  assert.equal(values.totalValue, 1000);
  assert.equal(values.totalUnrealized, 200);
  assert.equal(values.totalPct, 25);
  assert.equal(values.unpriced, 1);
  assert.equal(values.rows[4].unrealized, null);
  assert.equal(values.top3Share, 90);
  assert.equal(valueHoldings(holdings, () => 0).totalPct, null);
  assert.equal(ROUND_TRIP_COST_PCT, VERIFY_ROUND_TRIP_COST_PCT);
});
