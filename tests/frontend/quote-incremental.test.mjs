// 選股頁背景輪詢應沿用輸出相同的行情列，內容與順序則須符合完整重畫。
import test, { after, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createAppWindow } from "../helpers/dom-harness.mjs";

let app, rows, stocks;
function quote(index) {
  return {
    code: String(1000 + index), name: "測試股" + index, groups: ["intraday"], strategies: [],
    price: 104, change: 4, total: 9000 - index, unit: 5, avgVol: 2, turnover: 3,
    high: 105, low: 100, spark: [100, 101, 105, 104],
  };
}

before(async () => {
  app = await createAppWindow();
  stocks = app.evalIn("stocks");
  rows = app.doc.getElementById("screenerRows");
});
after(() => app?.cleanup());
beforeEach(() => {
  stocks.splice(0, stocks.length, ...Array.from({ length: 12 }, (_, i) => quote(i)));
  app.evalIn(`
    Object.assign(state, {
      screen: "screener", universe: "intraday", strategy: "急漲觀察", sort: "flow", sortDir: "desc",
      direction: "all", watchOnly: false, showSurveillance: true, minTurnover: 0, selectedCode: "1000"
    });
    priceAlertsState.alerts = [];
    dataState.loadedOnce = true;
    dataState.error = "";
    render();
  `);
  assert.equal(rows.childElementCount, 12);
});

function assertFullRender() {
  const full = app.doc.createElement("div");
  app.win.renderRows(full, app.win.filterStocks("screener"), "screener");
  assert.equal(rows.childElementCount, full.childElementCount);
  for (const [i, expected] of [...full.children].entries()) {
    assert.ok(rows.children[i].isEqualNode(expected), "完整重畫的第 " + (i + 1) + " 列應為 " + expected.dataset.code);
  }
}

test("全批資料換成等值物件時，行情列沒有任何 DOM 寫入", () => {
  const observer = new app.win.MutationObserver(() => {});
  observer.observe(rows, { childList: true, subtree: true, attributes: true, characterData: true });
  stocks.splice(0, stocks.length, ...stocks.map(stock => ({ ...stock, spark: [...stock.spark] })));
  app.win.renderLiveDataUpdate();
  const writes = observer.takeRecords();
  observer.disconnect();
  assert.equal(writes.length, 0);
});

test("原地改價或只改走勢時，其餘列與按鈕沿用且鍵盤焦點不移動", () => {
  const original = [...rows.children].map(row => [row, row.querySelector(".quote-stock-open")]);
  original[5][1].focus();
  stocks[1].price = 104.5;
  stocks[9].spark[1] = 103;
  app.win.renderLiveDataUpdate();
  assertFullRender();
  for (const [i, [row, button]] of original.entries()) {
    if (i === 1 || i === 9) continue;
    assert.ok(rows.children[i] === row, row.dataset.code + " 的列應沿用");
    assert.ok(row.querySelector(".quote-stock-open") === button, row.dataset.code + " 的按鈕應沿用");
  }
  assert.equal(app.doc.activeElement, original[5][1]);
});

test("只變更名稱或提醒標記時，按鈕文字與無障礙名稱同步更新", () => {
  stocks[4].name = "新名 & <甲>";
  app.evalIn("priceAlertsState.alerts = [{ code: '1007', active: true }]");
  app.win.renderLiveDataUpdate();
  assertFullRender();
  assert.ok(rows.children[4].querySelector("button").getAttribute("aria-label").includes(stocks[4].name));
  assert.ok(rows.children[7].querySelector(".alert-bell"));
});

test("總量改變重排、新增與刪除後對齊代號，空清單恢復時不殘留舊資料", () => {
  const kept = rows.children[5];
  stocks[11].total = 12000;
  stocks.splice(8, 1, quote(20));
  app.win.renderLiveDataUpdate();
  assertFullRender();
  assert.ok(rows.children[6] === kept, "1005 移到下一列後應沿用原節點");
  const saved = stocks.splice(0);
  app.win.renderLiveDataUpdate();
  assert.ok(rows.querySelector(".empty-state"));
  saved[5].name = "恢復後更新";
  stocks.push(...saved);
  app.win.renderLiveDataUpdate();
  assertFullRender();
});

test("只有策略分數變動時，移到首列的原按鈕仍有鍵盤焦點", () => {
  app.evalIn("state.sort = 'strategy'; render()");
  const row = rows.children[8];
  const button = row.querySelector(".quote-stock-open");
  button.focus();
  assert.equal(app.doc.activeElement, button);
  // 急漲觀察以 flow 加權排序，行情列顯示的是 total，這次列內容完全相同。
  stocks[8].flow = 5000;
  app.win.renderLiveDataUpdate();
  assertFullRender();
  assert.equal(rows.firstElementChild.dataset.code, "1008");
  assert.ok(rows.firstElementChild === row);
  assert.ok(row.querySelector(".quote-stock-open") === button);
  assert.ok(app.doc.activeElement === button);
});

test("找不到舊列的模板記錄時先完整重畫，下一輪能再次沿用", () => {
  const old = rows.firstElementChild;
  const clone = rows.lastElementChild.cloneNode(true);
  clone.querySelector(".price-chip").textContent = "9999";
  rows.lastElementChild.replaceWith(clone);
  app.win.renderLiveDataUpdate();
  assertFullRender();
  assert.equal(old.isConnected, false);
  const rebuilt = rows.firstElementChild;
  app.win.renderLiveDataUpdate();
  assert.ok(rows.firstElementChild === rebuilt);
});

test("切換帳號即使暫不重畫，也會清空隱藏選股頁的舊行情和私人提醒", () => {
  app.evalIn("priceAlertsState.alerts = [{ code: '1007', active: true }]; renderLiveDataUpdate()");
  app.evalIn("state.screen = 'watchlist'; render()");
  assert.equal(rows.closest(".screen").classList.contains("is-active"), false);
  assert.ok(rows.querySelector(".alert-bell"));
  app.win.clearUserScopedState({ renderNow: false });
  assert.equal(rows.childElementCount, 0);
});
