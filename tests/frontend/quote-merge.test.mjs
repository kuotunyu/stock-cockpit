// 報價合併與雜項格式化：mergeOfficialQuote 是「白名單複製」——後端新增 quote 欄位必須
// 手動加一行才會流到前端（曾因漏加 dividend 踩坑），這裡把整張白名單釘住防回歸。
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { createAppWindow } from "../helpers/dom-harness.mjs";

let app;
before(async () => {
  app = await createAppWindow();
});
after(() => app.cleanup());

const FULL_QUOTE = {
  price: 101, name: "台積電", changePct: 1.5, unitLots: 30, volumeLots: 8000, turnoverPct: 0.55,
  source: "TWSE MIS", sourceKind: "realtime", exchange: "TWSE", asOf: "2026/07/02 13:30:00",
  open: 99, high: 102, low: 98.5, previousClose: 99.5, change: 1.5, priceStale: false,
  dividend: { exDate: "2026-07-10", kind: "除息", cash: 3, stockRatio: 0, isToday: false, daysUntil: 8 },
};

test("mergeOfficialQuote：白名單全欄位都要複製到 stock（含 priceStale 與 dividend 旗標）", () => {
  const s = JSON.parse(app.evalIn(`(() => {
    const s = { code: "2330", spark: [100], strategies: [], groups: [] };
    mergeOfficialQuote(s, ${JSON.stringify(FULL_QUOTE)});
    return JSON.stringify(s);
  })()`));
  assert.equal(s.price, 101);
  assert.equal(s.change, 1.5);
  assert.equal(s.changeText, "▲1.50%");
  assert.equal(s.signal, "red", "漲 → 紅K");
  assert.equal(s.unit, 30);
  assert.equal(s.total, 8000);
  assert.equal(s.turnover, 0.55);
  assert.equal(s.open, 99);
  assert.equal(s.high, 102);
  assert.equal(s.low, 98.5);
  assert.equal(s.previousClose, 99.5);
  assert.equal(s.priceChange, 1.5);
  assert.equal(s.priceStale, false);
  assert.equal(s.official, true);
  assert.equal(s.riskQuote.price, 101);
  assert.equal(s.riskQuote.asOf, FULL_QUOTE.asOf, 'risk time is captured with the original positive price');
  assert.equal(s.exchange, "TWSE");
  assert.deepEqual(s.dividend, FULL_QUOTE.dividend, "除息旗標必須在白名單裡（歷史踩坑點）");
  assert.deepEqual(s.spark.slice(-1), [101], "現價要接進走勢序列");
});

test("mergeOfficialQuote：缺漲跌幅→不動 change；價格非數→保留整筆快照，標記本輪缺價", () => {
  const s = JSON.parse(app.evalIn(`(() => {
    const s = { code: "2330", price: 100, change: 2, changeText: "▲2.00%", signal: "red", spark: [100], strategies: [], groups: [] };
    mergeOfficialQuote(s, { name: "台積電", price: "no-a-number", priceStale: true });
    return JSON.stringify(s);
  })()`));
  assert.equal(s.price, 100, "壞價格不能蓋掉好價格");
  assert.equal(s.riskQuote.price, null, "前次顯示價格不可成為新風險估值");
  assert.deepEqual(s.spark, [100]);
  assert.equal(s.change, 2, "沒給 changePct 就不動漲跌");
  assert.equal(s.quoteMissing, true);
  assert.notEqual(s.priceStale, true, "無有效收盤價不可將前次報價改標收盤");
});

test("mergeOfficialQuote：null／0 價格與 nullable 指標不得被 Number() 捏造成 0", () => {
  const result = JSON.parse(app.evalIn(`(() => {
    const existing = { code: "7782", name: "光速火箭", price: 27.35, change: 4.39, changeText: "▲4.39%", signal: "red",
      unit: 3, total: 20, turnover: 0.09, spark: [26.2, 27.35], strategies: [], groups: ["watch"] };
    mergeOfficialQuote(existing, { price: 0, changePct: null, unitLots: null, volumeLots: null, turnoverPct: null, priceStale: true });
    stocks.length = 0;
    const created = upsertStockFromQuote({ code: "9999", name: "缺價測試", price: null, changePct: null, unitLots: null, volumeLots: null });
    return JSON.stringify({ existing, created, row: rowTemplate(existing, "watchlist") });
  })()`));
  assert.equal(result.existing.price, 27.35, "0 元不能覆蓋既有好價格");
  assert.equal(result.existing.change, 4.39, "null 漲跌不能覆蓋既有漲跌");
  assert.equal(result.existing.unit, 3);
  assert.equal(result.existing.total, 20);
  assert.equal(result.created.price, null, "新股票缺價時保留 null，不偽造 0 元");
  assert.equal(result.existing.riskQuote.price, null);
  assert.equal(result.created.riskQuote.price, null);
  assert.deepEqual(result.created.spark, [], "缺價時不應建立 [0, 0] 假走勢");
  assert.equal(app.evalIn(`formatSignedPercent(null)`), "--", "missing percent must not become a fake 0.00%");
  assert.equal(app.evalIn(`formatSignedPrice(null)`), "--", "missing change must not become a fake zero");
  assert.match(result.row, /quote-value positive is-stale/);
  assert.match(result.row, /quote-kind">缺價/);
  assert.match(result.row, />27\.35</);
  assert.match(result.row, /kbar red/);
  assert.match(result.row, /stroke="var\(--red\)"/);
  assert.doesNotMatch(result.row, /hot-green|▼100\.00%/);
});

test("平盤報價：清單價格、K棒與走勢線全部中性，不能顯示紅漲或綠跌", () => {
  const result = JSON.parse(app.evalIn(`(() => {
    const s = { code: "2330", name: "台積電", spark: [100, 100.004], strategies: [], groups: ["watch"],
      unit: 1, total: 10, turnover: 0, avgVol: 0, change: 0, changeText: "" };
    mergeOfficialQuote(s, { price: 100.004, changePct: 0.004, sourceKind: "realtime" });
    const row = rowTemplate(s, "watchlist");
    return JSON.stringify({ signal: s.signal, text: s.changeText, row });
  })()`));
  assert.equal(result.signal, "white");
  assert.equal(result.text, "0.00%");
  assert.match(result.row, /kbar white/);
  assert.match(result.row, /quote-value muted/);
  assert.match(result.row, /stroke="#aab4be"/);
  assert.doesNotMatch(result.row, /quote-value positive|quote-value negative/);
});

test("策略與處置卡的 0.00% 同樣使用 muted，不各自判成上漲", () => {
  const result = JSON.parse(app.evalIn(`(() => {
    strategyState.asOf = "2026-07-13";
    const swing = renderSwingCard({
      code: "2330", name: "台積電", market: "上市", price: 100, changePct: 0.004,
      score: 70, rank: 1, avgVolLots: 1000, plan: {}, scenario: {}, indicators: {},
    });
    const surveillance = survCard({
      code: "2233", name: "宇隆", exchange: "TWSE", interval: 5,
      price: 100, changePct: -0.004, daysToRelease: 1,
    }, "inDisposition");
    return JSON.stringify({ swing, surveillance });
  })()`));
  assert.match(result.swing, /swing-chg muted">0\.00%/);
  assert.match(result.surveillance, /surv-card-quote muted/);
  assert.doesNotMatch(result.swing, /swing-chg positive|swing-chg negative/);
});

test("upsertStockFromQuote：走勢種子＝[昨收, 開盤, 現價]（時間順序確定的三點），缺值自動縮短", () => {
  const spark3 = JSON.parse(app.evalIn(`(() => {
    stocks.length = 0;
    const s = upsertStockFromQuote({ code: "1101", name: "台泥", price: 101, previousClose: 99.5, open: 100, changePct: 1.5 });
    return JSON.stringify(s.spark);
  })()`));
  assert.deepEqual(spark3, [99.5, 100, 101]);
  const spark2 = JSON.parse(app.evalIn(`(() => {
    stocks.length = 0;
    const s = upsertStockFromQuote({ code: "1102", name: "亞泥", price: 50, changePct: 0 });
    return JSON.stringify(s.spark);
  })()`));
  assert.deepEqual(spark2, [50, 50], "只剩現價 → 补成兩點平線，不假造路徑");
});

test("formatMoney：千分位＋signed 正負號；formatRevenueYi：億/萬門檻換算", () => {
  const run = (expr) => app.evalIn(expr);
  assert.equal(run(`formatMoney(1234567)`), "1,234,567");
  assert.equal(run(`formatMoney(-1234.6)`), "-1,235");
  assert.equal(run(`formatMoney(4745, { signed: true })`), "+4,745");
  assert.equal(run(`formatMoney(-4745, { signed: true })`), "-4,745");
  assert.equal(run(`formatMoney(NaN)`), "--");
  // 千元 → 億：100,000 千元 = 1 億
  assert.equal(run(`formatRevenueYi(100000)`), "1.0 億");
  assert.equal(run(`formatRevenueYi(15000000)`), "150 億", "百億以上不帶小數");
  assert.equal(run(`formatRevenueYi(50000)`), "5,000 萬", "不足 1 億改用萬");
  assert.equal(run(`formatRevenueYi(null)`), "--");
});

test("formatTechnicalValue：整數不砍零（2150 不能變 215）；splitMetricText 拆標籤與數值", () => {
  const run = (expr) => app.evalIn(expr);
  assert.equal(run(`formatTechnicalValue(2150)`), "2150");
  assert.equal(run(`formatTechnicalValue(12.30)`), "12.3");
  // 修過的 bug：null 曾因 Number(null)=0 是有限數而顯示 "0"（放大圖前幾根算不出 MA 時會誤導）；
  // 現在 null／undefined 都顯示 "--"。
  assert.equal(run(`formatTechnicalValue(null)`), "--");
  assert.equal(run(`formatTechnicalValue(undefined)`), "--");
  assert.deepEqual(JSON.parse(run(`JSON.stringify(splitMetricText("漲幅 3.25%"))`)), { label: "漲幅", value: "3.25%" });
  assert.deepEqual(JSON.parse(run(`JSON.stringify(splitMetricText("收紅K"))`)), { label: "收紅K", value: "" });
  assert.deepEqual(JSON.parse(run(`JSON.stringify(splitMetricText("量比5 −1.2"))`)), { label: "量比5", value: "-1.2" }, "全形負號要轉半形");
});

test("缺價不刷新舊價的時間；後續缺漲跌與量時清空，僅用同筆昨收重算", () => {
  const results = JSON.parse(app.evalIn(`(() => {
    const s = { code: "2330", spark: [], strategies: [], groups: [] };
    const base = ${JSON.stringify(FULL_QUOTE)};
    mergeOfficialQuote(s, base);
    mergeOfficialQuote(s, { ...base, price: null, asOf: "2026/07/02 13:31:00" });
    const stale = [s.price, s.asOf, getQuoteDisplayContext(s).label, quoteRowView(s, "screener").status, s.riskQuote.price];
    const next = {code:s.code, price:97, sourceKind:"realtime", high:null, low:null, unitLots:0};
    mergeOfficialQuote(s, next);
    const row = quoteRowView(s, "screener");
    const partial = [s.change, row.quoteChange, row.high, row.low, row.unit, row.total, s.priceChange];
    mergeOfficialQuote(s, {...next, previousClose:100});
    return JSON.stringify({stale, partial, recovered:[s.priceChange, s.change, s.changeText, s.quoteMissing]});
  })()`));
  assert.deepEqual(results.stale, [101, FULL_QUOTE.asOf, "本輪缺價・前次報價", "缺價", null]);
  assert.deepEqual(results.partial, [null, "--", "--", "--", "0", "--", null]);
  assert.deepEqual(results.recovered, [-3,-3,"▼3.00%",false]);
});

test("MIS 備援價標示來源，不產生變價提示、風險估值與到價資格", () => {
  for (const origin of ["mis-pz","mis-oz"]) {
    const result = JSON.parse(app.evalIn(`(() => {
      const q = { ...${JSON.stringify(FULL_QUOTE)}, code:"2330", priceOrigin:"${origin}", asOf:getTaiwanClockParts().isoDate.replaceAll("-","/")+" 10:00:00" };
      const s = {code:q.code, spark:[98], groups:[], strategies:[]};
      mergeOfficialQuote(s,q);
      recordWatchRound([q],Stock1Risk.quoteStamp(q.asOf).ms);
      return JSON.stringify([s.priceOrigin,quoteRowView(s,"screener").status,eligibleAlertQuoteCodes([q]).size,watchRound.size,s.riskQuote.price,s.spark]);
    })()`));
    assert.deepEqual(result, [origin, "參考價", 0, 0, null, [98]]);
  }
});

test("同一來源的報價時間不得倒退：較舊的回應整筆忽略，切換來源與今日收盤仍可更新", () => {
  const run = (first, second) => JSON.parse(app.evalIn(`(() => {
    const day = getTaiwanClockParts().isoDate.replaceAll("-", "/");
    const old = new Date(Date.now() - 86400000 * 3);
    const at = q => ({ ...${JSON.stringify(FULL_QUOTE)}, priceOrigin: "mis-z", ...q,
      asOf: q.asOf.replace("今日", day).replace("前日", getTaiwanClockParts(old).isoDate.replaceAll("-", "/")) });
    const s = { code: "2330", spark: [], strategies: [], groups: [] };
    mergeOfficialQuote(s, at(${JSON.stringify(first)}));
    const before = JSON.stringify(s);
    mergeOfficialQuote(s, at(${JSON.stringify(second)}));
    return JSON.stringify({ price: s.price, same: before === JSON.stringify(s), risk: s.riskQuote.price });
  })()`));
  const trade = { price: 100, asOf: "今日 00:00:10" };
  assert.deepEqual(run(trade, { price: 95, asOf: "今日 00:00:09", priceOrigin: "yahoo", source: "Yahoo Finance 即時" }),
    { price: 100, same: true, risk: 100 });
  assert.deepEqual(run(trade, { price: 95, asOf: "前日", sourceKind: "daily-close", priceOrigin: "daily-close", priceStale: true }),
    { price: 100, same: true, risk: 100 }, "前一交易日收盤不能蓋掉今日成交");
  assert.equal(run(trade, { price: 101, asOf: "今日 00:00:10" }).price, 101, "同一秒可更正");
  assert.equal(run(trade, { price: 102, asOf: "今日", sourceKind: "daily-close", priceOrigin: "daily-close", priceStale: true }).price, 102);
  assert.equal(run(trade, { price: 98, asOf: "今日 00:00:09", sourceKind: "broker-realtime", priceOrigin: "broker-last" }).price, 98, "使用者切換來源");
});

test("先前報價帶有錯誤的未來時間時，不能擋住後續正常報價", () => {
  const price = app.evalIn(`(() => {
    const at = ms => new Date(Date.now() + ms).toISOString();
    const s = { code: "2330", spark: [], strategies: [], groups: [] };
    mergeOfficialQuote(s, { ...${JSON.stringify(FULL_QUOTE)}, price: 999, asOf: at(600000) });
    mergeOfficialQuote(s, { ...${JSON.stringify(FULL_QUOTE)}, price: 100, asOf: at(-1000) });
    return s.price;
  })()`);
  assert.equal(price, 100);
});
