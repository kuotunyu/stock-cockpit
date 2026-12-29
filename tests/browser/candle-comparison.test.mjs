import test from "node:test";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { createBrowserFixture, visibleNav } from "../helpers/browser-fixtures.mjs";
import { FIXED_NOW } from "../helpers/market-fixtures.mjs";

// 最後三根由早到晚收 125、100、110。從右往左查價也要以較早的收盤價為分母。
const candles = [];
for (let d = 1; candles.length < 60; d++) {
  const day = new Date(Date.parse(FIXED_NOW) - d * 86400000);
  if ([0, 6].includes(day.getUTCDay())) continue;
  const close = [110, 100, 125][candles.length] ?? 100;
  candles.unshift({
    date: day.toISOString().slice(0, 10).replaceAll("-", "/"),
    open: close - 1, high: close + 1, low: close - 2, close, volumeLots: 1000,
    maShort: 103, maMid: 100, macd: { dif: 2, dea: 1, histogram: 1 },
  });
}

async function checkSpans(page) {
  const spans = page.locator(".candle-plot .candle-span:visible");
  await spans.first().waitFor();
  const boxes = await spans.evaluateAll(nodes => nodes.map(node => {
    const { x, width, height } = node.getBoundingClientRect();
    const cursor = node.parentElement.querySelector("#priceCursor, #macdCursor").getBoundingClientRect();
    return { center: x + width / 2, width, height, cursorGap: Math.min(Math.abs(x - cursor.x), Math.abs(x + width - cursor.x)) };
  }));
  assert.equal(boxes.length, 2);
  for (const box of boxes) {
    assert.ok(box.width > 0 && box.height > 0);
    assert.ok(box.cursorGap < 1, "比較區間的其中一端應落在查價游標上");
  }
  assert.ok(Math.abs(boxes[0].center - boxes[1].center) < 1, "主副圖比較區間中心應對齊");
  assert.ok(Math.abs(boxes[0].width - boxes[1].width) < 1, "主副圖比較區間應等寬");
  assert.ok(await page.evaluate(() =>
    [document.documentElement, document.querySelector("#candleComparison"), document.querySelector("#candleTools")]
      .every(n => n.scrollWidth <= n.clientWidth + 1)), "比較區域不得橫捲");
}

test("兩點比較按時間先後計算，手機與桌面對齊，切回原版可隱藏，換股或週期不殘留", { timeout: 60000 }, async () => {
  const fixture = await createBrowserFixture({
    scenario: "populated", browserType: process.env.STOCK1_QUOTE_WEBKIT === "1" ? webkit : chromium,
  });
  const { page } = fixture;
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.setDefaultTimeout(8000);
  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForFunction(() => quoteMonitor.received && !marketDataController);
    await page.evaluate(() => { watchLists[1] = new Set(["2330", "6488"]); });
    await page.route("**/api/technical-analysis?*", route => {
      const params = new URL(route.request().url()).searchParams;
      const code = params.get("code");
      return route.fulfill({ json: {
        ok: true, code, name: code === "2330" ? "台積電" : "環球晶", period: params.get("period"), candles,
        indicators: {}, summary: {}, corporateActions: { alert: code === "6488", notes: [] }, source: "fixture",
      } });
    });
    await visibleNav(page, "technical").click();
    await page.selectOption("#technicalWatch", "2330");
    const ready = (code, period) => page.waitForFunction(([c, p]) =>
      candleWorkspace.data?.code === c && candleWorkspace.data.period === p && candleWorkspace.geometry, [code, period]);
    await ready("2330", "day");
    const chart = page.locator("#technicalChart");
    const compare = page.locator("#candleCompare");
    const result = page.locator("#candleComparison");
    const cleared = async () => {
      assert.equal(await compare.getAttribute("aria-pressed"), "false");
      assert.ok(await result.isHidden());
      assert.equal(await page.locator(".candle-span:visible").count(), 0);
    };
    await cleared();
    await chart.press("End");
    await compare.press("Enter");
    assert.equal(await compare.getAttribute("aria-pressed"), "true");
    assert.ok(await result.isVisible());
    assert.doesNotMatch(await result.innerText(), /%/);
    await compare.press("ArrowLeft");
    assert.match(await result.innerText(), /[▲+]\s*10(?:\.0+)?%/);
    await chart.press("ArrowLeft");
    const text = await result.innerText();
    assert.match(text, /[▼−-]\s*12(?:\.0+)?%/);
    assert.match(text, /2\s*根/);
    assert.ok(text.includes(candles.at(-3).date) && text.indexOf(candles.at(-3).date) < text.indexOf(candles.at(-1).date));
    await checkSpans(page);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForFunction(() => document.querySelector("#technicalChart").width < 500);
    await checkSpans(page);
    await page.click("#themeToggle");
    assert.ok(await compare.isHidden());
    assert.ok(await result.isHidden());
    assert.equal(await page.locator(".candle-span:visible").count(), 0);
    await page.click("#themeToggle");
    await result.waitFor();
    assert.match(await result.innerText(), /[▼−-]\s*12(?:\.0+)?%/);
    await checkSpans(page);
    await compare.click();
    await cleared();

    // 從左往右，固定上一段的較早日期，再用手機按鈕走到最新一根。
    await compare.click();
    await page.click('[data-candle-step="1"]');
    assert.match(await result.innerText(), /[▼−-]\s*20(?:\.0+)?%/);
    await page.click('[data-candle-step="latest"]');
    assert.match(await result.innerText(), /[▼−-]\s*12(?:\.0+)?%/);
    await compare.click();
    await chart.press("Home");
    await compare.click();
    await chart.press("End");
    await checkSpans(page);
    await page.selectOption("#candleRange", "30");
    await cleared();
    await compare.click();
    await page.selectOption("#technicalWatch", "6488");
    await ready("6488", "day");
    await cleared();
    await compare.click();
    await chart.press("ArrowLeft");
    assert.match(await result.innerText(), /公司行動/);
    assert.doesNotMatch(await result.innerText(), /%/);
    await page.click('[data-analysis-period="week"]');
    await ready("6488", "week");
    await cleared();
    assert.deepEqual(errors, []);
    assert.deepEqual(fixture.externalRequests, []);
  } catch (error) {
    await fixture.captureFailure("candle-comparison");
    throw error;
  } finally {
    await fixture.close();
  }
});
