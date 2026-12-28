import test from "node:test";
import assert from "node:assert/strict";
import { buildAdjustedPeriodRows, computeMacd } from "../../technical-analysis.mjs";
import { createAdjustmentResolver } from "../../price-adjustments.mjs";
import { groupPicks, preselectQuotes } from "../../overnight-strategy.mjs";
import { evaluateSwingCandidate, rankSwingPicks, preselectSwingQuotes } from "../../swing-strategy.mjs";

test("日 K 還原與週 K 事件說明共用同一次查證，原始價格不變", () => {
  let lookups = 0;
  const resolve = createAdjustmentResolver({
    corporateActionResultMonthCovered: () => true,
    corporateActionResultFor: () => null,
    corporateActionResultRatio: () => { lookups++; return 0.9; },
  });
  const daily = [100, 90].map((price, i) => Object.freeze({
    code: "2330", date: ["2026-12-21", "2026-12-22"][i],
    open: price, high: price, low: price, close: price,
  }));
  const { rows, corporateActions } = buildAdjustedPeriodRows(resolve, daily, [], { period: "week" });
  assert.equal(lookups, 1);
  assert.equal(corporateActions.events.length, 1);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].open, 90);
  assert.equal(rows[0].close, 90);
  assert.equal(daily[0].open, 100);
});

test("MACD 暖機期缺值與真正的零分開", () => {
  const macd = computeMacd(Array.from({ length: 25 }, () => ({ close: 100 })));
  assert.equal(macd[15].dif, null);
  assert.equal(macd[16].dif, 0);
  assert.equal(macd[23].dea, null);
  assert.equal(macd[24].dea, 0);
});

test("兩個候選池分別套用流動性下限，停牌股都排除", () => {
  const byCode = new Map([99, 100, 499, 500, 900].map((volumeLots, i) => {
    const code = String(2000 + i);
    return [code, { code, price: 101, previousClose: 100, volumeLots }];
  }));
  const risk = { halted: new Set(["2004"]) };
  assert.deepEqual(preselectQuotes({ byCode }, risk).map(q => q.code), ["2003", "2002", "2001"]);
  assert.deepEqual(preselectSwingQuotes({ byCode }, risk).map(q => q.code), ["2003"]);
});

test("隔日沖同分看漲幅，波段同分看盈虧比，各場景重新起算排名", () => {
  const picks = [1, 2, 3].map(i => Object.freeze({
    code: String(i), group: "strongContinuation", score: 70, changePct: i,
    scenario: { key: i === 3 ? "midBandDefense" : "strongContinuation" }, plan: { rr: 4 - i },
  }));
  assert.deepEqual(groupPicks(picks, 2).strongContinuation.map(p => p.code), ["3", "2"]);
  assert.deepEqual(rankSwingPicks(picks).map(p => [p.code, p.rank]), [["1", 1], ["2", 2], ["3", 1]]);
});

test("歷史不足、權息未明和過期各自揭露，皆不計入新鮮樣本", () => {
  for (const [features, reason] of [[null, "feature-insufficient"],
    [{ corporateActionUnresolved: true }, "corporate-action-unresolved"],
    [{ last: { date: "20261221" } }, "history-stale"]]) {
    const result = evaluateSwingCandidate({}, features, "20261222");
    assert.equal(result.outcome, reason);
    assert.equal(result.freshHistory, false);
    assert.equal(result.pick, null);
  }
});
