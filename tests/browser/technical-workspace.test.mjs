import test from "node:test";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { createBrowserFixture, visibleNav } from "../helpers/browser-fixtures.mjs";

const candles = Array.from({ length: 120 }, (_, i) => ({
  date: new Date(Date.UTC(2026, 4, i + 1)).toISOString().slice(0, 10).replaceAll("-", "/"),
  open: 100 + i, high: 102 + i, low: 99 + i, close: 101 + i,
  volumeLots: 1000 + i, maShort: 98 + i, maMid: 95 + i,
  macd: i ? { dif: i, dea: i - 1, histogram: 1 } : null,
}));

test("自選切換、圖表範圍、逐根查價、提醒與週期重載", { timeout: 60000 }, async () => {
  const fixture = await createBrowserFixture({
    scenario: "populated", browserType: process.env.STOCK1_QUOTE_WEBKIT === "1" ? webkit : chromium,
  });
  const { page } = fixture;
  page.setDefaultTimeout(6000);
  const gate = Promise.withResolvers();
  try {
    await page.waitForFunction(() => quoteMonitor.received && !marketDataController);
    await page.evaluate(() => { watchLists[1] = new Set(["2330", "6488"]); });
    await page.route("**/api/technical-analysis?*", async route => {
      const params = new URL(route.request().url()).searchParams;
      const period = params.get("period");
      if (period === "week") await gate.promise;
      await route.fulfill({ json: {
        ok: true, code: params.get("code"), name: "台積電", period, candles: period === "week" ? candles.slice(0, 8) : candles,
        indicators: {}, summary: {}, corporateActions: { alert: false, notes: [] }, source: "fixture",
      } });
    });
    await visibleNav(page, "technical").click();
    await page.selectOption("#technicalWatch", "2330");
    await page.waitForFunction(() => candleWorkspace.data?.code === "2330" && candleWorkspace.geometry);
    const rows = page.locator("#technicalOhlc tbody tr");
    const chart = page.locator("#technicalChart");
    const readDate = () => page.textContent("#candleReadout strong");
    assert.equal(await rows.count(), 60);
    await page.selectOption("#candleRange", "30");
    assert.equal(await rows.count(), 30);
    await chart.press("Home");
    assert.equal(await readDate(), candles[90].date);
    assert.match(await page.textContent("#macdReadout"), /DIF 90 /);
    assert.match(await page.textContent("#candleReadout"), /收 191量 1090 張/);
    await chart.press("ArrowRight");
    assert.equal(await readDate(), candles[91].date);
    await page.selectOption("#candleRange", "0");
    assert.equal(await rows.count(), 120);
    await chart.press("Home");
    assert.match(await page.textContent("#macdReadout"), /DIF --/);
    assert.equal(await page.isVisible("#macdCursor"), false);
    await chart.press("End");
    await page.click('[data-candle-step="-1"]');
    assert.equal(await readDate(), candles[118].date);
    const ma = page.locator("[data-inline-ma]").first();
    await ma.click();
    assert.equal(await ma.getAttribute("aria-pressed"), "false");
    assert.equal(await readDate(), candles[118].date);
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await page.waitForFunction(() => candleWorkspace.geometry && document.querySelector("#technicalChart").width < 500);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    await page.selectOption("#candleRange", "30");
    const box = await chart.boundingBox();
    const drag = { pointerType: "touch", pointerId: 3, isPrimary: true, clientY: box.y + 24 };
    await chart.dispatchEvent("pointerdown", { ...drag, clientX: box.x + 120 });
    await chart.dispatchEvent("pointermove", { ...drag, clientX: box.x + 58 });
    await chart.dispatchEvent("pointerup", { ...drag, clientX: box.x + 58 });
    await chart.dispatchEvent("click", { detail: 1 });
    assert.equal(await readDate(), candles[90].date);
    assert.equal(await page.isVisible("#technicalZoomModal"), false);
    const price = await page.locator("#priceCursor").boundingBox();
    const macd = await page.locator("#macdCursor").boundingBox();
    assert.ok(Math.abs(price.x - macd.x) < 1);
    await chart.click();
    await page.waitForSelector("#technicalZoomModal");
    await page.keyboard.press("Escape");
    await page.click("#candleAlert");
    await page.waitForSelector('[data-alert-form][data-alert-code="2330"]');
    await page.keyboard.press("Escape");
    await page.click('[data-analysis-period="week"]');
    await page.waitForSelector("#candleTools", { state: "hidden" });
    assert.equal(await readDate(), "");
    assert.equal(await page.textContent("#macdReadout"), "");
    assert.equal(await rows.count(), 0);
    gate.resolve();
    await page.waitForSelector("#candleTools");
    assert.equal(await rows.count(), 8);
    assert.equal(await readDate(), candles[7].date);
  } finally {
    gate.resolve();
    await fixture.close();
  }
});
