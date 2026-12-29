import test from "node:test";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { createBrowserFixture, visibleNav } from "../helpers/browser-fixtures.mjs";

test("石墨觀察池可展開、切換量價排行、開明細並還原原版", async () => {
  const browserType = process.env.STOCK1_QUOTE_WEBKIT === "1" ? webkit : chromium;
  const f = await createBrowserFixture({ scenario: "populated", browserType });
  try {
    const { page } = f;
    page.setDefaultTimeout(6000);
    await page.waitForFunction(() => quoteMonitor.received && !marketDataController);
    await page.setViewportSize({width:390,height:844});
    await page.evaluate(() => {
      localStorage.removeItem("stock1.navTabs.v1");
      applyNavTabsMode();
      render();
    });
    await visibleNav(page,"more").click();
    await page.click("[data-go-screen=screener]");
    await page.evaluate(() => {
      const now = marketNow();
      for (const [i,s] of stocks.entries()) Object.assign(s, {
        asOf:new Date(now).toISOString(), price:100, change:i % 2 ? -2 : 1,
        priceOrigin:"mis-z", sourceKind:"realtime", quoteIndustry:"測試產業", priceStale:false,
        total:1000+i, turnover:6, quoteMissing:false, riskQuote:{price:100}
      });
      recordWatchRound(stocks,now);
      renderMarketPulse();
    });
    await page.click("#marketPulse summary");
    await page.locator("#poolGroups div").first().waitFor();
    for (const width of [1440,390,320]) {
      await page.setViewportSize({width,height:844});
      await page.click("[data-pool-sort=volume]");
      const first = page.locator("#poolLeaders button").first();
      assert.equal(await first.getAttribute("data-pool-code"),await page.evaluate(() => stocks.at(-1).code));
      await page.click("[data-pool-sort=turnover]");
      assert.match(await first.innerText(),/6(?:\.00)?%/);
      await page.click("[data-pool-sort=move]");
      assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll(
        "html,#marketPulse,#poolLeaders button,#poolGroups,.screener-screen .metric-stack"
      )].filter(n=>n.scrollWidth > n.clientWidth+1).map(n=>n.id || n.className)),[]);
    }
    await page.click("#themeToggle");
    assert.equal(await page.locator("#marketPulse").isVisible(),false);
    await page.click("#themeToggle");
    const leader = page.locator("#poolLeaders button").first();
    const code = await leader.getAttribute("data-pool-code");
    await leader.click();
    assert.equal(await page.evaluate(()=>state.selectedCode),code);
    await page.locator("#detailPanel").waitFor();
  } finally {
    await f.close();
  }
});
