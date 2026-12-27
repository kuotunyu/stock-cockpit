// 行情列直接輸出可操作的表格語意，自選編輯和空清單排序也要保留無障礙狀態。
import test, { after, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createAppWindow } from "../helpers/dom-harness.mjs";

const stock = {
  code: "2330", name: "台積電", price: 100, change: 1, unit: 5, total: 8000,
  avgVol: 1, spark: [100, 100], groups: ["turnover"], strategies: [],
};
let app;
before(async () => { app = await createAppWindow(); });
after(() => app?.cleanup());
beforeEach(() => {
  app.evalIn(`
    state.screen = "screener";
    state.universe = "turnover";
    state.watchEditMode = false;
    state.watchSelection.clear();
    priceAlertsState.alerts = [];
    stocks.length = 0;
    watchLists[1].clear();
  `);
});

// 直接解析模板，避免 renderRows 事後補寫角色或搬動按鈕而遮住回歸。
function parseRow(screen, overrides = {}, editing = false) {
  const host = app.doc.createElement("div");
  const quote = { ...stock, ...overrides };
  const html = app.win.rowTemplate(quote, screen);
  // HTML 解析器會自動關閉巢狀 button，先確認原始標籤也是依序開關。
  const pair = ["<button", "</button"];
  assert.deepEqual(html.match(/<\/?button\b/gi), editing ? [...pair, ...pair] : pair);
  host.innerHTML = html;
  assert.equal(host.childElementCount, 1);
  const row = host.firstElementChild;
  assert.ok(row.matches('div.stock-row[role="row"][tabindex="-1"]'));
  assert.equal(row.dataset.code, quote.code);
  assert.equal(row.children.length, editing ? 7 : 6);
  for (const cell of row.children) assert.equal(cell.getAttribute("role"), "cell");
  assert.equal(row.querySelectorAll("button").length, editing ? 2 : 1);
  const open = row.firstElementChild.querySelector('button.quote-stock-open[type="button"]');
  assert.ok(open?.querySelector(".stock-name"));
  assert.equal(open.dataset.code, quote.code);
  assert.equal(open.classList.contains("watch-row-select"), screen === "watchlist");
  const label = open.getAttribute("aria-label").replace(/\s+/g, " ").trim();
  assert.match(label, /^查看/);
  assert.ok(label.includes(quote.code));
  return { row, open, label };
}

for (const [screen, title, reason] of [
  ["screener", "選股", "量能觀察"], ["overnight", "隔日沖", "隔日沖訊號"], ["watchlist", "自選", "自選追蹤"],
]) {
  test(title + "列有六格，原生明細按鈕讀出名稱、代號與理由", () => {
    const { open, label } = parseRow(screen);
    assert.equal(open.querySelector("strong").textContent, stock.name);
    assert.equal(open.querySelector(".stock-reason").textContent, reason);
    assert.ok(label.includes(stock.name));
    assert.ok(label.includes(reason));
  });
}

test("自選編輯的第七格有獨立按鈕，選取與取消後同步更新狀態", () => {
  // renderWatchManager 會排除不在目前清單的選取代號，行情與清單要同時建立。
  app.evalIn(`
    stocks.push(${JSON.stringify(stock)});
    watchLists[1].add("2330");
    state.screen = "watchlist";
    state.watchList = "1";
    state.watchFilter = "all";
    state.watchEditMode = true;
  `);
  const rows = app.doc.getElementById("watchRows");
  rows.replaceChildren(parseRow("watchlist", {}, true).row);
  for (const selected of [false, true]) {
    const row = rows.querySelector('.stock-row[data-code="2330"]');
    const select = row.children[6].querySelector('button.watch-select-box[type="button"]');
    assert.equal(select.dataset.watchSelect, stock.code);
    assert.equal(select.getAttribute("aria-pressed"), String(selected));
    assert.equal(select.getAttribute("aria-label"), selected ? "取消選取 台積電" : "選取 台積電");
    select.click();
    assert.equal(app.evalIn("state.watchSelection.has('2330')"), !selected);
    assert.equal(rows.querySelector(".watch-select-box").getAttribute("aria-pressed"), String(!selected));
  }
});

test("啟用到價提醒後，明細按鈕與無障礙名稱都顯示鈴鐺", () => {
  app.evalIn("priceAlertsState.alerts = [{ code: '2330', active: true }]");
  const { open, label } = parseRow("watchlist");
  assert.equal(open.querySelector(".alert-bell").textContent, "🔔");
  assert.ok(label.includes("🔔"));
});

test("明細按鈕讀出注意、處置及全額交割標籤與短註", () => {
  for (const [kind, badge, note] of [
    ["attention", "注意", ""], ["disposition", "處置", "分盤・預收"], ["changed", "全額交割", "預收全額"],
  ]) {
    const { open, label } = parseRow("screener", { surveillance: { kind, label: badge } });
    assert.equal(open.querySelector(".surv-tag").textContent, badge);
    assert.equal(open.querySelector(".surv-note")?.textContent ?? "", note);
    assert.ok(label.includes(badge));
    if (note) assert.ok(label.includes(note));
  }
});

test("名稱空白仍讀出代號，文字和屬性中的特殊字元保留原文", () => {
  const blank = parseRow("screener", { name: "   " });
  assert.doesNotMatch(blank.label, /undefined|null/);
  const name = '  甲  "乙" & <em>測</em>  ';
  const reason = '成交量 "異常" & <em>注意</em>';
  const { open, label } = parseRow("screener", {
    name, code: '23"&<em>30</em>', surveillance: { kind: "attention", label: "注意", count: 2, reason },
  });
  assert.equal(open.querySelector("em"), null);
  assert.equal(open.querySelector("strong").textContent.trim(), name.trim());
  assert.ok(label.includes('甲 "乙" & <em>測</em>'));
  assert.ok(open.querySelector(".surv-tag").title.includes(reason));
});

test("空清單切換排序時只有目前欄位的表頭帶有 aria-sort", () => {
  app.evalIn("dataState.loadedOnce = true; dataState.error = ''");
  const rows = app.doc.getElementById("screenerRows");
  const table = rows.closest(".table-scroller");
  const state = app.evalIn("state");
  for (const [sort, sortDir, direction] of [["price", "asc", "ascending"], ["flow", "desc", "descending"]]) {
    Object.assign(state, { sort, sortDir });
    app.win.renderRows(rows, [], "screener");
    assert.ok(rows.querySelector(".empty-state"));
    assert.equal(rows.getAttribute("role"), "rowgroup");
    assert.equal(table.getAttribute("role"), "table");
    const head = table.querySelector('.table-head[role="row"]');
    assert.equal(head.querySelectorAll('[role="columnheader"]').length, 6);
    assert.equal(head.querySelectorAll("[aria-sort]").length, 1);
    const header = head.querySelector('[role="columnheader"][aria-sort]');
    assert.equal(header.getAttribute("aria-sort"), direction);
    assert.equal(header.querySelector("button").dataset.sort, sort);
  }
});
