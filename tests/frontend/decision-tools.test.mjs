// 決策工具（第三欄）：部位控管（建議張數）、計畫→到價提醒一鍵、市場位階一行、持股集中度、
// 驗證口徑並陳（次日開盤進場／全版本合併）。
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { createAppWindow } from "../helpers/dom-harness.mjs";

let app;
before(async () => {
  app = await createAppWindow();
});
after(() => app.cleanup());

const json = (expr) => JSON.parse(app.evalIn(`JSON.stringify(${expr})`));

test("positionSizeLots：每張損失含來回費稅（0.471%）；不到 1 張時給零股股數；停損不在進場下方或資金未填回 null", () => {
  // 進場 100／停損 95：每張真實損失 = (5 + 100×0.471%) × 1000 = 5,471，不是 5,000——
  // 舊算法 4 張 = 風險預算的 1.10%，停損越近超得越多（1% 停損時超 47%）。
  assert.deepEqual(json(`positionSizeLots(500000, 1, 100, 95)`), { lots: 0, shares: 913, budget: 5000, perLotLoss: 5471, perShareLoss: 5.471, lotCost: 100000 });
  assert.deepEqual(json(`positionSizeLots(1000000, 2, 50, 47)`), { lots: 6, shares: 6181, budget: 20000, perLotLoss: 3236, perShareLoss: 3.236, lotCost: 50000 });
  assert.equal(json(`Stock1Risk.ROUND_TRIP_COST_PCT`), 0.471, "與 server.mjs 的 VERIFY_ROUND_TRIP_COST_PCT 同一個數");
  assert.equal(json(`positionSizeLots(0, 1, 100, 95)`), null);
  assert.equal(json(`positionSizeLots(500000, 1, 95, 100)`), null);
  assert.equal(json(`positionSizeLots(500000, 1, 100, null)`), null);
});

test("波段卡片：填了資金才顯示建議張數，且以買得起的張數封頂；卡片有『建立三筆到價提醒』鈕", () => {
  const pick = { code: "2330", name: "台積電", price: 100, changePct: 1, score: 80, scenario: { key: "midBandDefense", name: "中軌攻防" }, plan: { entry: 100, structuralStop: 95, initialStop: 95, trailingTrigger: 105, target: 110, rr: 2, rrNet: 1.8 }, reasons: [], warnings: [] };
  const without = String(app.evalIn(`(() => { savePositionSizing({ capital: 0, riskPct: 1 }); return renderSwingCard(${JSON.stringify(pick)}, 1); })()`));
  assert.doesNotMatch(without, /建議張數/);
  assert.match(without, /data-plan-alerts="2330"/);
  assert.match(without, /data-plan-stop="95"/);
  const withCapital = String(app.evalIn(`(() => { savePositionSizing({ capital: 2000000, riskPct: 1 }); return renderSwingCard(${JSON.stringify(pick)}, 1); })()`));
  assert.match(withCapital, /按風險估算/);
  assert.match(withCapital, /<strong>3 張<\/strong>/, "20000 ÷ 5471 ＝ 3.66 → 3 張（含費稅；舊算法會給 4 張＝超出風險預算）");
  const capped = String(app.evalIn(`(() => { savePositionSizing({ capital: 250000, riskPct: 5 }); return renderSwingCard(${JSON.stringify(pick)}, 1); })()`));
  assert.match(capped, /<strong>2 張<\/strong>/, "12500 ÷ 5471 ＝ 2.28 → 2；25 萬買得起 2 張");
  // 不到 1 張：盤中零股每分鐘撮合，改建議股數（千元股對 50 萬資金以前只寫「不到 1 張」）
  const odd = String(app.evalIn(`(() => { savePositionSizing({ capital: 500000, riskPct: 1 }); return renderSwingCard(${JSON.stringify({ ...pick, price: 1000, plan: { ...pick.plan, entry: 1000, structuralStop: 970, initialStop: 970, trailingTrigger: 1050, target: 1100 } })}, 1); })()`));
  assert.match(odd, /零股 <strong>144 股<\/strong>/, "5000 ÷ (30 + 4.71) ＝ 144.05 → 144 股");
  assert.match(odd, /手續費最低額依券商/);
  assert.equal(json(`localStorage.getItem("stock1.capital.v1")`), "500000");
  app.evalIn(`savePositionSizing({ capital: 0, riskPct: 1 })`);
});

test("計畫→提醒：登入後一鍵建立三筆（停損 ≤、目標 ≥、移停 ≥），再按一次不重複；未登入只提示", () => {
  const result = json(`(() => {
    const prevUser = authState.user;
    authState.user = null;
    priceAlertsState.alerts = [];
    const anon = createPlanAlerts("2330", { structuralStop: 95, target: 110, trailingTrigger: 105 });
    closeDialogLayer(document.getElementById("loginGate")); // 未登入會開登入閘（ux-structure 另測）
    authState.user = { id: "u1", username: "me", role: "user" };
    const first = createPlanAlerts("2330", { structuralStop: 95, target: 110, trailingTrigger: 105 });
    const alerts = priceAlertsState.alerts.map((a) => [a.code, a.op, a.price, a.note]);
    const second = createPlanAlerts("2330", { structuralStop: 95, target: 110, trailingTrigger: 105 });
    const count = priceAlertsState.alerts.length;
    priceAlertsState.alerts = [];
    authState.user = prevUser;
    return { anon, first, alerts, second, count };
  })()`);
  assert.deepEqual(result.anon, { created: 0, skipped: 0, loginRequired: true });
  assert.deepEqual(result.first, { created: 3, skipped: 0 });
  assert.deepEqual(result.alerts, [["2330", "<=", 95, "結構停損"], ["2330", ">=", 110, "目標"], ["2330", ">=", 105, "啟動移停"]]);
  assert.deepEqual(result.second, { created: 0, skipped: 3 });
  assert.equal(result.count, 3);
});

test("市場位階一行：位階、漲跌家數、基差、事件；位階未知與無事件也講得出", () => {
  const html = String(app.evalIn(`(() => {
    marketBreadthState.data = { ok: true, taiex: { close: 24123.45, aboveMa20: true, aboveMa60: false }, breadth: { up: 812, down: 640, flat: 120, total: 1572, upRatio: 0.5165 }, basis: { points: -35.5 }, events: [{ date: "20260916", label: "台指期最後結算日", kind: "settlement" }], warnings: [] };
    return renderMarketStanceLine();
  })()`));
  const stanceText = html.replace(/<[^>]+>/g, "");
  assert.match(stanceText, /大盤 24,123\.45・季線下・月線上/);
  assert.match(html, /data-glossary-term="大盤位階"/, "「大盤」要能點開位階的名詞解釋");
  assert.match(html, /漲 <span class="positive">812<\/span>／跌 <span class="negative">640<\/span>／平 120（上漲 52%）/);
  assert.match(stanceText, /期指基差 -35\.5/);
  assert.match(html, /data-glossary-term="期指基差"/, "基差標籤要能點開名詞解釋");
  assert.match(html, /本週事件：09\/16 台指期最後結算日/);
  const unknown = String(app.evalIn(`(() => { marketBreadthState.data = { ok: true, taiex: null, breadth: { total: 0 }, basis: null, events: [], warnings: ["加權指數歷史暫時抓不到"] }; return renderMarketStanceLine(); })()`));
  assert.match(unknown, /大盤位階未知/);
  assert.match(unknown, /本週無結算／財報截止事件/);
  assert.match(unknown, /<button type="button" class="market-stance-warn" aria-label="資料警告"/, "⚠ 要是可聚焦、有名字的按鈕，不是只有 title 的 span");
  // 點 ⚠ 要把 warnings 用 toast 講出來（觸控沒有 hover、讀屏拿不到 title）
  const toast = String(app.evalIn(`(() => {
    const host = document.createElement("div");
    host.innerHTML = renderMarketStanceLine();
    document.body.appendChild(host);
    host.querySelector(".market-stance-warn").click();
    const text = document.getElementById("toastStack").lastElementChild?.textContent || "";
    host.remove();
    return text;
  })()`));
  assert.match(toast, /加權指數歷史暫時抓不到/);
  // 15:00 後期交所 MIS 給的是夜盤價：減 13:30 的加權收盤 ＝ 夜盤變動 ＋ 真基差，不可再叫「基差」
  const night = String(app.evalIn(`(() => { marketBreadthState.data = { ok: true, taiex: null, breadth: { total: 0 }, basis: { points: 120, session: "夜盤", contractMonth: "2026/09" }, events: [], warnings: [] }; return renderMarketStanceLine(); })()`));
  const nightText = night.replace(/<[^>]+>/g, "");
  assert.match(nightText, /夜盤 vs 現貨收盤 \+120/);
  assert.doesNotMatch(nightText, /期指基差/, "可見文字不可再叫基差（title 與名詞連結的屬性不算）");
  assert.match(nightText, /2026\/09/, "合約月份要看得到（結算週換月時基差會跳一個月持有成本）");
});

test("持股面板：前三大占比僅為觀察值，不自動套用通用警告比例", () => {
  const html = String(app.evalIn(`(() => {
    const prevUser = authState.user;
    const prev = { stocksLen: stocks.length, watchList: state.watchList, trades: { loaded: tradesState.loaded, records: tradesState.records, quarantined: tradesState.quarantinedRecords, portfolio: tradesState.portfolio } };
    authState.user = { id: "u1", username: "me", role: "user" };
    tradesState.loaded = true;
    tradesState.records = [];
    tradesState.quarantinedRecords = [];
    tradesState.portfolio = { ok: true, holdings: [
      { code: "2330", shares: 1000, cost: 100000, avgCost: 100 },
      { code: "2317", shares: 1000, cost: 100000, avgCost: 100 },
      { code: "2454", shares: 1000, cost: 100000, avgCost: 100 },
      { code: "2603", shares: 1000, cost: 100000, avgCost: 100 },
    ], realized: [], totals: { cost: 400000, realizedPnl: 0 } };
    for (const [code, price] of [["2330", 500], ["2317", 100], ["2454", 100], ["2603", 100]]) {
      const existing = stocks.find((s) => s.code === code);
      if (existing) existing.price = price; else stocks.push({ code, name: code, price, change: 0 });
    }
    document.activeElement?.blur?.();
    state.watchList = "hold";
    renderHoldingsPanel();
    const out = el.holdingsPanel.innerHTML;
    authState.user = prevUser;
    stocks.length = prev.stocksLen; state.watchList = prev.watchList;
    tradesState.loaded = prev.trades.loaded; tradesState.records = prev.trades.records; tradesState.quarantinedRecords = prev.trades.quarantined; tradesState.portfolio = prev.trades.portfolio;
    return out;
  })()`));
  assert.match(html, /前三大占比/);
  assert.match(html, /<strong>88%<\/strong>/, "(500k+100k+100k) ÷ 800k ＝ 87.5% → 88%，不推薦統一警示值");
});

test("場景卡：次日開盤進場口徑與全版本合併一行", () => {
  const html = String(app.evalIn(`(() => {
    const prevScreen = state.screen; const prevData = swingVerifyState.data;
    state.screen = "strategy";
    swingVerifyState.data = { ok: true, currentFormulaVersion: "v", formulaVersions: [{ formulaVersion: "v", samples: 5 }, { formulaVersion: "old", samples: 30 }], recent: [], pendingCount: 0,
      allVersions: { versions: 2, samples: 35, resolved: 25, wins: 12, winRate: 48 },
      scenarios: [{ scenario: "midBandDefense", samples: 5, wins: 2, losses: 1, expired: 0, pending: 2, resolved: 3, continuousResolved: 3, winRate: null, winRateMinSamples: 20,
        nextOpenEntry: { resolved: 3, wins: 1, winRate: null, avgResultPct: -0.27, gapSkipped: 2 } }] };
    renderSwingVerifyPanel();
    return document.getElementById("swingVerify").innerHTML;
  })()`)).replace(/\s+/g, " ");
  assert.match(html.replace(/<[^>]+>/g, ""), /次日開盤進場 1\/3（3 筆）・平均 -0\.27%・跳空略過 2/);
  assert.match(html, /data-glossary-term="次日開盤進場"/, "口徑名稱要能點開名詞解釋");
  assert.match(html, /全版本合併 48%（25 筆結案）/);
});
