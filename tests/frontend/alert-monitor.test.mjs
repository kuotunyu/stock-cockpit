import test from "node:test";
import assert from "node:assert/strict";
import "../../portfolio-risk.js";
import "../../quote-alert-core.js";
import { createAppWindow } from "../helpers/dom-harness.mjs";

const core = globalThis.Stock1Quotes;
const now = Date.parse("2026-09-07T10:00:00+08:00");
const event = { now, quoted: now - 1000, source: "official", open: true };
const initial = core.observeMonitor(null, event);
const view = (entry, ms, options = {}) => core.monitorStatus(entry, { ...event, now: now + ms, ...options });

test("判定新鮮度與成交價齡分開計算；背景、前景、逐筆與手動快照分流", () => {
  assert.equal(view(null, 0).tone, "wait");
  assert.equal(view(initial, 30000).tone, "ok");
  assert.equal(view(initial, 30001).tone, "risk");
  assert.equal(view(initial, 0, { open:false }).tone, "idle");
  assert.equal(view(initial, 0, { offline:true }).tone, "risk");
  assert.equal(view(initial, 0, { source:"broker" }).tone, "risk");
  assert.equal(view(initial, 0, { cross:true, sampled:false }).tone, "wait");
  const bg = core.observeMonitor(null, { ...event, background:true });
  assert.equal(view(bg, 90000).tone, "ok");
  assert.equal(view(bg, 90001).tone, "risk");
  const old = core.observeMonitor(null, { ...event, quoted:now - 120000 });
  assert.equal(view(old, 0).tone, "ok");
  assert.match(view(old, 1).label, /2 分鐘/);
  const stream = core.observeMonitor(null, { ...event, source:"stream" });
  assert.equal(view(stream, 29000, {source:"stream"}).tone, "ok");
  assert.match(view(stream, 29001, {source:"stream"}).label, /30 秒/);
  assert.equal(view(initial, -3000).tone, "risk");
});

test("保留最早中斷、恢復時刻與最後一筆有效判定，休市與跨日不捏造缺口", () => {
  const fail = core.observeMonitor(initial, { ...event, now:now+5000, reason:"離線" });
  const retry = core.observeMonitor(fail, { ...event, now:now+11000, reason:"重試中" });
  assert.equal(retry.last.at, now);
  assert.equal(retry.gap.start, now+5000);
  assert.equal(retry.gap.reason, "離線");
  assert.equal(view(retry, 11000).label, "重試中");
  const restored = core.observeMonitor(retry, { ...event, now:now+20000, quoted:now+19000 });
  assert.equal(restored.gap.end, now+20000);
  assert.equal(restored.gap.pending, false);
  assert.equal(view(restored, 20000).tone, "ok");
  assert.equal(core.monitorGap(restored, now+51000, true).start, now+50000);
  assert.equal(core.monitorGap(fail, now+86400000, true), null);
  assert.equal(view(fail, 86400000).tone, "wait");
  assert.equal(core.monitorGap(fail, now, false), null);
  assert.equal(core.observeMonitor(initial, { ...event, now:now+86400000, quoted:now+86400000 }).gap, null);
});

test("只追蹤判定成功的提醒，部分失敗、參考價與過舊資料不刷新時間；同一穿越樣本不重計", async t => {
  const app = await createAppWindow();
  t.after(() => app.cleanup());
  const run = app.evalIn;
  run(`
    window.clock18 = ${now};
    marketNow = () => clock18;
    const clockParts18 = getTaiwanClockParts;
    getTaiwanClockParts = (at = new Date(clock18)) => clockParts18(at);
    Object.defineProperty(document, "hidden", { configurable:true, value:false });
    stocks.length = 0;
    priceAlertsState.alerts = ["2330", "6488"].map(code => ({
      id:code, code, active:true, cross:true, price:200, op:">=", createdAt:new Date(clock18-300000).toISOString()
    }));
    window.submit18 = (code, origin="mis-z", age=1000) => commitOfficialBatch([code], [{
      code, sourceKind:"realtime", source:"MIS", priceOrigin:origin, price:100, asOf:new Date(clock18-age).toISOString()
    }]);
    submit18("2330"); submit18("6488");
    clock18 += 5000;
    submit18("2330","mis-z",6000);
    commitOfficialBatch(["6488"], [], "本批查詢失敗");
  `);
  assert.equal(run('alertMonitoring.get("2330").last.at'), now);
  assert.equal(run('alertMonitoring.get("6488").reason'), "本批查詢失敗");
  assert.equal(run('alertMonitoring.get("2330").reason'), "");
  run('submit18("2330","mis-pz")');
  assert.equal(run('alertMonitoring.get("2330").reason'), "參考價");
  run('clock18 += 150000; submit18("2330","mis-z",130000)');
  assert.match(run('alertMonitoring.get("2330").reason'), /2 分鐘/);
  assert.equal(run('alertMonitoring.get("2330").last.at'), now);
  run('clock18 += 5000; submit18("2330")');
  assert.equal(run('alertMonitoring.get("2330").gap.end'), now+160000);
  assert.equal(run('priceAlertsState.alerts.some(a=>a.history || a.last || a.gap)'), false);
  run('priceAlertsState.alerts[0].createdAt = new Date(clock18).toISOString()');
  assert.equal(run('monitorFor(priceAlertsState.alerts[0])'), null);
  run('clearUserScopedState()');
  assert.equal(run('alertMonitoring.size'), 0);
  await app.settle();
});
