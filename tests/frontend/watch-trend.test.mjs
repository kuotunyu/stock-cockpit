import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { createAppWindow } from "../helpers/dom-harness.mjs";

let app;
before(async () => { app = await createAppWindow(); });
after(() => app?.cleanup());

test("可比檔數限目前篩選的有效成交，平盤計入平均，報價警示與未知值不占分母", () => {
  const quotes = [
    { change: 5 }, { change: 0, sourceKind: "broker-realtime", priceOrigin: "broker-last" }, { change: -2 }, { change: null }, { change: NaN },
    { price: 0 }, { price: null }, { quoteMissing: true }, { priceStale: true },
    { priceOrigin: "mis-pz" }, { priceOrigin: "yahoo" }, { sourceKind: "daily-close" },
    { sourceKind: "overnight-signal", priceOrigin: null }, { sourceKind: null },
    { warning: "待更新" }, { warning: "舊報價" }, { warning: "本輪未確認" }, { missing: true },
  ].map((values, i) => ({ code: String(1000 + i), price: 90, change: 3, sourceKind: "realtime", priceOrigin: "mis-z", ...values }));
  const signals = new Map(quotes.filter(q => !q.missing).map(q => [q.code, { warning: q.warning }]));
  const stats = visible => ({ ...app.win.watchBreadth(visible, signals) });
  assert.deepEqual(stats(quotes), { up: 1, flat: 1, down: 1, count: 3, average: 1 });
  assert.deepEqual(stats(quotes.slice(2)), { up: 0, flat: 0, down: 1, count: 1, average: -2 });
  for (const visible of [[], quotes.slice(3)]) {
    assert.deepEqual(stats(visible), { up: 0, flat: 0, down: 0, count: 0, average: null });
    const html = app.win.renderWatchBreadth(visible, signals);
    assert.doesNotMatch(html, /NaN|0\.00%|<svg|watch-mean/);
    assert.match(html, visible.length ? /沒有可比較/ : /沒有顯示/);
  }
});

// 固定交易時段及本輪狀態，不讓機器時間決定是否顯示走勢。
function row(overrides = {}, warning = "", screen = "watchlist") {
  const asOf = "2026-07-02T10:00:00+08:00";
  const stock = {
    code: "2330", name: "台積電", price: 102, change: 2, spark: [100, 103, 101, 102],
    sourceKind: "realtime", priceOrigin: "mis-z", asOf, ...overrides,
  };
  const view = app.win.quoteRowView(stock, screen, Date.parse(asOf), true, { warning });
  const host = app.doc.createElement("div");
  host.innerHTML = app.win.rowTemplate(stock, screen, view);
  return host.firstElementChild;
}

test("只在自選的原版 SVG 後加入觀察價圖，保留六格及其他頁的原圖", () => {
  const watch = row();
  assert.equal(watch.children.length, 6);
  const cell = watch.querySelector(".spark-cell");
  assert.equal(cell.childElementCount, 2);
  assert.ok(cell.firstElementChild.querySelector(".spark-base"));
  assert.ok(cell.lastElementChild.matches(".watch-trend"));
  for (const screen of ["screener", "overnight"]) {
    const original = row({}, "", screen).querySelector(".spark-cell");
    assert.equal(original.childElementCount, 1);
    assert.equal(cell.firstElementChild.outerHTML, original.firstElementChild.outerHTML);
  }
});

test("按實際順序逐點連線並標明末價，著色跟隨日漲跌，圖內不畫昨收基線", () => {
  for (const [change, token] of [[2, "red"], [-2, "green"], [0, "muted"]]) {
    const trace = row({ change }).querySelector(".watch-trace");
    assert.match(trace.getAttribute("aria-label"), /100.*102.*非等時/);
    assert.equal(trace.querySelector("line, [style], [id]"), null);
    const line = trace.querySelector("path[stroke]");
    assert.equal(line.getAttribute("stroke"), `var(--${token})`);
    assert.equal(line.getAttribute("d"), "M4.0 29.0 L33.3 5.0 L62.7 21.0 L92.0 13.0");
    assert.equal(trace.querySelector("circle").getAttribute("cy"), "13.0");
  }
});

test("缺值、錯值、末點不符及單價補出的雙點均不連線，確有多筆同價則置中且中性", () => {
  const gap = [100, 101, 102];
  delete gap[1];
  for (const spark of [undefined, "102", gap, [], [102], [102, 102], [100, 101], [100, 0, 102], [100, null, 102],
    [100, -1, 102], [100, NaN, 102], [100, Infinity, 102]]) {
    const cell = row({ spark }).querySelector(".spark-cell");
    assert.equal(cell.querySelector(".watch-trace"), null);
    assert.equal(cell.querySelector(".watch-trend.is-empty").textContent, "—");
    assert.doesNotMatch(cell.innerHTML, /NaN|Infinity/);
  }
  const flat = row({ spark: [102, 102, 102] }).querySelector(".watch-trace path[stroke]");
  assert.equal(flat.getAttribute("d"), "M4.0 17 L48.0 17 L92.0 17");
  assert.equal(flat.getAttribute("stroke"), "var(--muted)");
});

test("待查資料不以舊價續畫，報價欄保留狀態，明確收盤的序列以中性色呈現", () => {
  for (const [overrides, warning] of [
    [{ quoteMissing: true }, "缺價"], [{ priceOrigin: "mis-pz" }, "參考價"],
    [{ priceOrigin: "mis-oz" }, "參考價"], [{ priceOrigin: "yahoo" }, "備援"],
    [{}, "舊報價"], [{}, "待更新"], [{}, "本輪未確認"], [{}, "時間異常"],
  ]) {
    const item = row(overrides, warning);
    assert.equal(item.querySelector(".quote-kind").textContent, warning);
    assert.equal(item.querySelector(".watch-trace"), null);
  }
  const signal = row({ sourceKind: "overnight-signal", priceOrigin: null, spark: [100, 102] });
  assert.equal(signal.querySelector(".watch-trace"), null);
  const closed = row({ priceStale: true, priceOrigin: "daily-close", sourceKind: "daily-close" });
  assert.equal(closed.querySelector(".quote-kind").textContent, "收盤");
  assert.equal(closed.querySelector(".watch-trace path[stroke]").getAttribute("stroke"), "var(--muted)");
});
