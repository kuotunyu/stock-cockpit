import test from "node:test";
import assert from "node:assert/strict";
import { createAppWindow } from "../helpers/dom-harness.mjs";

test("無效的外觀偏好回到石墨，切換只排程重畫，不重載行情或重建表單", async t => {
  const key = "stock1.theme.v1";
  const app = await createAppWindow({ beforeApp: win => win.localStorage.setItem(key, "unknown") });
  t.after(() => app.cleanup());
  const root = app.doc.documentElement;
  const toggle = app.doc.querySelector("#themeToggle");
  assert.equal(root.dataset.theme, "graphite");
  const form = app.doc.querySelector("#technicalForm");
  const code = form.querySelector("#technicalCode");
  code.value = "2317";
  app.evalIn("window.redraws = []; scheduleCanvasRedraw = (...kinds) => window.redraws.push(kinds)");
  const previousRequests = app.fetchLog.length;
  toggle.click();
  assert.equal(root.dataset.theme, "classic");
  assert.equal(app.win.localStorage.getItem(key), "classic");
  assert.equal(app.doc.querySelector("#technicalForm"), form);
  assert.equal(code.value, "2317");
  assert.equal(app.fetchLog.length, previousRequests);
  assert.deepEqual(Array.from(app.win.redraws[0]), ["detail", "technical", "zoom"]);
});

test("明細、技術圖與 MACD 切換主題時重讀色票，空心 K 棒與各自的畫布同底色", async (t) => {
  const app = await createAppWindow();
  t.after(() => app.cleanup());
  const { document } = app.win;
  // 刻意用不同於正式樣式的色碼，檢查不是在 Canvas 另寫一套色票。
  const root = document.documentElement;
  const tokens = { bg: "#191a1b", red: "#ee5566", green: "#22aa88", cyan: "#88ccee", yellow: "#eedd55" };
  for (const [name, value] of Object.entries(tokens)) root.style.setProperty("--" + name, value);
  app.evalIn(`
    window.sample = {
      code: "2330", name: "台積電", period: "day",
      candles: Array.from({ length: 28 }, (_, i) => ({
        date: "2026-06-" + String(i+1).padStart(2, "0"),
        open: 100, high: 110, low: 90, close: i % 2 ? 105 : 95, volumeLots: 100,
        maShort: 102, maMid: 98, macd: { dif: 1, dea: 0.5, histogram: i % 2 ? 1 : -1 },
      }))
    };
    window.trace = () => {
      const log = {};
      let ops;
      const context = window.__mockCtx();
      context.fillRect = () => ops.fills.push(context.fillStyle);
      context.stroke = () => ops.strokes.push(context.strokeStyle);
      prepareCanvas = () => ({ context, width: 1080, height: 600 });
      detailHistoryCache.set(sample.code, sample);
      log.detail = ops = { fills: [], strokes: [] };
      drawChart({ code: sample.code, price: 101 });
      log.main = ops = { fills: [], strokes: [] };
      drawTechnicalChart(sample, { enlarged: true, canvas: {} });
      log.macd = ops = { fills: [], strokes: [] };
      drawTechnicalMacdChart(sample);
      return JSON.stringify(log);
    };
  `);
  const read = (theme) => {
    root.dataset.theme = theme;
    return JSON.parse(app.evalIn("trace()"));
  };
  const classic = read("classic");
  assert.equal(classic.main.fills[0], "#0d1218");
  assert.equal(classic.detail.fills[0], "#151617");
  assert.equal(classic.macd.fills[0], "#0b1016");
  const graphite = read("graphite");
  for (const series of [graphite.main, graphite.detail]) {
    assert.equal(series.fills[0], tokens.bg);
    assert.ok(series.fills.filter(c => c === tokens.bg).length > 1, "空心實體用畫布底色填滿");
    for (const color of [tokens.red, tokens.green, tokens.cyan, tokens.yellow]) {
      assert.ok(series.strokes.includes(color), color);
    }
  }
  for (const color of [tokens.red, tokens.green]) assert.ok(graphite.macd.fills.includes(color));
  assert.deepEqual(read("classic"), classic);
});
