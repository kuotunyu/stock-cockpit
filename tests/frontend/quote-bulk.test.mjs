// 盤中選股背景更新須保留純行情變動的列、明細按鈕與走勢路徑，逐列對照完整重畫。
import test, { after, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createAppWindow } from "../helpers/dom-harness.mjs";

let app, rows, stocks;
before(async () => {
  app = await createAppWindow();
  rows = app.doc.getElementById("screenerRows");
  stocks = app.evalIn("stocks");
});
after(() => app?.cleanup());
beforeEach(() => {
  stocks.splice(0, stocks.length, ...[10, 4, 1, -1, -4, -10].map((change, i) => ({
    code: String(1000 + i), name: "合成股" + i, groups: ["intraday"], strategies: [],
    price: 100 + change, change, total: 8000 - 1000 * i, unit: 5, avgVol: 2, turnover: 3,
    high: Math.max(100, 100 + change), low: Math.min(100, 100 + change),
    spark: [100, 100 + change / 2, 100 + change],
  })));
  app.evalIn(`
    Object.assign(state, {
      screen: "screener", universe: "intraday", strategy: "爆量急動", sort: "flow", sortDir: "desc",
      direction: "all", watchOnly: false, showSurveillance: true, minTurnover: 0, selectedCode: "1004"
    });
    priceAlertsState.alerts = [];
    render();
  `);
  assert.equal(rows.childElementCount, 6);
});

function snapshot() {
  return new Map([...rows.children].map(row => [row.dataset.code, {
    row, button: row.querySelector("button.quote-stock-open"), path: row.querySelector("svg path.spark-line"),
  }]));
}

function refreshAndCompare(previous) {
  app.win.renderLiveDataUpdate();
  const full = app.doc.createElement("div");
  app.win.renderRows(full, app.win.filterStocks("screener"), "screener");
  assert.equal(rows.childElementCount, 6);
  assert.equal(full.childElementCount, 6);
  for (const [i, expected] of [...full.children].entries()) {
    assert.ok(rows.children[i].isEqualNode(expected), expected.dataset.code + " 內容或順序與完整重畫不同");
  }
  if (!previous) return;
  for (const [code, current] of snapshot()) {
    for (const key of ["row", "button", "path"]) {
      assert.ok(current[key] && current[key] === previous.get(code)[key], code + " 未沿用 " + key);
    }
  }
}

test("整批原地翻轉漲跌並反轉量排行，更新顏色、理由、數值與走勢且沿用節點", () => {
  const previous = snapshot();
  for (const [i, stock] of stocks.entries()) {
    stock.change *= -1;
    stock.price = 100 + stock.change;
    stock.high = Math.max(stock.price, 102);
    stock.low = Math.min(stock.price, 98);
    stock.total = 3000 + i * 1000;
    stock.unit = 12 + i;
    stock.avgVol = i % 2 ? 0.5 : 0;
    stock.turnover = i % 2 ? 0 : 4.5;
    stock.spark.splice(1, 2, 101, stock.price);
  }
  refreshAndCompare(previous);
});

test("只改走勢中段或指定 K 棒訊號時，沿用原列並更新對應圖形", () => {
  const previous = snapshot();
  stocks[1].spark[1] = 103;
  stocks[2].signal = "white";
  refreshAndCompare(previous);
});

test("單檔總量在末名與首位間來回，只搬動該列", t => {
  const previous = snapshot();
  const tail = rows.lastElementChild;
  const observer = new app.win.MutationObserver(() => {});
  observer.observe(rows, { childList: true });
  t.after(() => observer.disconnect());
  for (const total of [12000, 3000]) {
    stocks.at(-1).total = total;
    refreshAndCompare(previous);
    const moved = observer.takeRecords().flatMap(m => [...m.removedNodes, ...m.addedNodes]);
    assert.ok((total === 12000 ? rows.firstElementChild : rows.lastElementChild) === tail);
    assert.ok(moved.length && moved.every(node => node === tail), "其他列不應先移除再插回");
  }
});

test("收盤標記與改價換位並存，僅重建結構變動的列", () => {
  const original = snapshot();
  stocks[1].priceStale = true;
  stocks[3].total = 12000;
  stocks[3].price = 104;
  stocks[3].change = 4;
  stocks[3].spark.push(104);
  refreshAndCompare();
  const updated = snapshot();
  assert.ok(updated.get("1001").row !== original.get("1001").row);
  assert.equal(updated.get("1001").row.querySelector(".quote-kind").textContent, "收盤");
  assert.ok(rows.firstElementChild === original.get("1003").row);
  assert.match(original.get("1003").button.getAttribute("aria-label"), /盤中急漲/);
  for (const [code, { row, button, path }] of updated) {
    if (code === "1001") continue;
    const former = original.get(code);
    assert.ok(row === former.row && button === former.button && path === former.path, code + " 應沿用");
  }
  stocks[1].change = -2;
  stocks[1].price = 98;
  refreshAndCompare(updated);
});

test("名稱、處置、到價、收盤與選取變動後，下一輪更新仍等同完整重畫", () => {
  stocks[0].name = "新名 & <甲>";
  stocks[1].surveillance = { kind: "disposition", label: "處置", note: "分盤撮合" };
  stocks[3].priceStale = true;
  app.evalIn("priceAlertsState.alerts = [{ code: '1002', active: true }]; state.selectedCode = '1005'");
  refreshAndCompare();
  for (const stock of stocks) {
    stock.change -= Math.sign(stock.change) * 0.1;
    stock.price = 100 + stock.change;
    stock.spark.push(stock.price);
  }
  refreshAndCompare();
});
