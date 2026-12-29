import test from "node:test";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { createBrowserFixture, visibleNav } from "../helpers/browser-fixtures.mjs";
import { chart, symbols } from "../../replay/model.mjs";

test("石墨放大圖逐根查價、鎖定與週期切換，讀值與畫線操作保留獨立空間", {timeout: 60000}, async () => {
  const fixture = await createBrowserFixture({
    scenario: "populated", browserType: process.env.STOCK1_QUOTE_WEBKIT === "1" ? webkit : chromium,
  });
  const { page } = fixture;
  page.setDefaultTimeout(6000);
  try {
    await page.waitForFunction(() => quoteMonitor.received && !marketDataController);
    await page.evaluate(() => {
      localStorage.setItem("stock1.zoomHelpSeen.v1", "1");
      watchLists[1] = new Set(["2330", "6488"]);
    });
    const payload = period => {
      const data = chart(symbols.find(item => item.code === "2330"), period);
      if (period === "week") Object.assign(data.candles.at(-1), {close: 25.05, high: 25.15, low: 23.99, open: 24.01});
      return data;
    };
    await page.route("**/api/technical-analysis?*", async route => {
      await route.fulfill({json: payload(new URL(route.request().url()).searchParams.get("period"))});
    });
    await visibleNav(page, "technical").click();
    await page.selectOption("#technicalWatch", "2330");
    await page.waitForFunction(() => candleWorkspace.data?.code === "2330" && candleWorkspace.geometry);
    await page.selectOption("#candleRange", "30");
    await page.click('[data-inline-ma="MA5"]');
    await page.click('[data-candle-step="-1"]');
    await page.click("#technicalZoomOpen");
    await page.waitForSelector("#zoomChartReadout");
    assert.equal(await page.locator("#zoomOhlc tbody tr").count(), 30);
    assert.ok(await page.locator(".zoom-legend-item.is-ma5").isHidden());
    assert.equal(await page.textContent(".zoom-readout-date"), payload("day").candles.at(-2).date);
    await page.click('[data-zoom-step="latest"]');
    for(const [width, height] of [[320, 680], [390,844], [844,390], [1440,900]]) {
      await page.setViewportSize({width,height});
      // 旋轉時舊畫布與舊幾何仍可能相等。等新視窗、字型與畫布都完成布局再量讀值列。
      await page.waitForFunction(([w,h]) => innerWidth === w && innerHeight === h
        && zoomChartState.geometry?.width === document.querySelector("#zoomCrosshairCanvas").clientWidth, [width,height]);
      const layout = await page.evaluate(async () => {
        await document.fonts.ready;
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const top = document.querySelector("#zoomChartReadout");
        const modal = document.querySelector(".chart-zoom-modal");
        const plot = document.querySelector("#zoomCrosshairCanvas").getBoundingClientRect();
        const tools = document.querySelector("#zoomChartTools").getBoundingClientRect();
        return {top:top.getBoundingClientRect().bottom, height:plot.height, start:plot.top, end:plot.bottom, tools:tools.top,
          scroll: modal.scrollWidth-modal.clientWidth, x:top.scrollWidth-top.clientWidth, y:top.scrollHeight-top.clientHeight};
      });
      assert.ok(layout.start >= layout.top - 1 && layout.end <= layout.tools + 1, "讀值與工具不遮住圖表");
      assert.ok(layout.scroll <= 1 && layout.height >= 190, "保留畫布，不橫捲頁面");
      if (height > 500) assert.ok(layout.x <= 1 && layout.y <= 1, `${width}px 直向手機和桌機完整顯示讀值 ${JSON.stringify(layout)}`);
    }
    await page.setViewportSize({width: 320, height: 680});
    const step = key => page.locator('[data-zoom-step="' + key + '"]');
    const date = () => page.textContent(".zoom-readout-date");
    const bars = payload("day").candles;
    assert.equal(await date(), bars.at(-1).date);
    assert.equal(await step("1").getAttribute("aria-disabled"), "true");
    await step("lock").click();
    assert.equal(await step("lock").getAttribute("aria-pressed"), "true");
    await step("-1").click();
    assert.equal(await date(), bars.at(-2).date);
    await page.keyboard.press("ArrowLeft");
    assert.equal(await date(), bars.at(-3).date);
    await step("1").click();
    assert.equal(await date(), bars.at(-2).date);
    await step("latest").click();
    assert.equal(await date(), bars.at(-1).date);
    await page.click('[data-zoom-period="week"]');
    await page.locator(".zoom-readout-close").filter({hasText:"25.05"}).waitFor();
    assert.equal(await page.locator("#zoomOhlc tbody tr").count(), 30);
    assert.equal(await step("lock").getAttribute("aria-pressed"), "false");
    assert.doesNotMatch(await page.innerText("#zoomChartReadout"), /漲停|跌停/);
    await page.click('[data-draw-tool="trend"]');
    await page.locator("[data-draw-color]").last().click();
    await page.click('[data-draw-tool="cursor"]');
    await page.click("#zoomChartClose");
    await page.click("#themeToggle");
    await page.click("#technicalZoomOpen");
    await page.waitForSelector("#zoomChartReadout");
    assert.ok(await page.isHidden("#zoomSteps"));
    assert.equal(await page.locator("#zoomChartReadout").evaluate(node => getComputedStyle(node).position), "absolute");
  } finally { await fixture.close(); }
});
