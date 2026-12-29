import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { createAppWindow } from "../helpers/dom-harness.mjs";

let app;
before(async () => { app = await createAppWindow(); });
after(() => app.cleanup());

const first = { date: "2026/09/04", close: 25 };
const last = { date: "2026/09/07", close: 25.05 };
const compare = (start, end, reverse = false, alert = false) =>
  app.win.compareCandleCloses({ candles: [start, end], corporateActions: { alert } }, reverse ? 1 : 0, reverse ? 0 : 1);

test("圖上收盤比較以較早一根為基準，保留小數及平盤", () => {
  const forward = compare(first, last);
  assert.equal(forward.earlier, first);
  assert.equal(forward.later, last);
  assert.equal(forward.distance, 1);
  assert.ok(Math.abs(forward.change - 0.05) < 1e-9);
  assert.ok(Math.abs(forward.percent - 0.2) < 1e-9);
  assert.deepEqual(compare(first, last, true), forward);
  assert.equal(compare(first, { ...last, close: 25 }).percent, 0);
});

test("日期倒序、同日、缺價及公司行動待確認時都無可用百分比", () => {
  for (const result of [compare(last, first), compare(first, first), compare(first, { ...last, date: "2026-09-31" }),
    compare(first, last, false, true), ...[null, "", 0, -1, NaN, Infinity].map(close => compare({ ...first, close }, last))]) {
    assert.ok(result.reason);
    assert.equal(result.percent, undefined);
  }
});

test("技術圖按末根標日期，同日盤中標暫收，不標成即時價", () => {
  app.evalIn('marketNow = () => Date.parse("2026-09-07T10:10:00+08:00"); isTaiwanMarketSession = () => true;');
  assert.equal(app.win.technicalBarLabel(first), "09/04收");
  assert.equal(app.win.technicalBarLabel(last), "09/07暫收");
  app.evalIn("isTaiwanMarketSession = () => false;");
  assert.equal(app.win.technicalBarLabel(last), "09/07收");
});
