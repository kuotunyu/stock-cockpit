import test from "node:test";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { createBrowserFixture, visibleNav } from "../helpers/browser-fixtures.mjs";

test("隔日風險、場景樣本、計畫跳轉和原版切換", async () => {
  const browserType = process.env.STOCK1_QUOTE_WEBKIT === "1" ? webkit : chromium;
  const f = await createBrowserFixture({ scenario:"populated",browserType });
  try {
    const {page} = f;
    page.setDefaultTimeout(8000);
    await page.setViewportSize({width:390,height:844});
    await page.locator(".focus-evidence meter").first().waitFor();
    await page.click("#themeToggle");
    assert.equal(await page.locator(".focus-evidence").first().isVisible(),false);
    await page.click("#themeToggle");
    await visibleNav(page,"strategy").click();
    const fold = page.locator("#swingVerify .sv-fold");
    await fold.waitFor();
    if (!await fold.evaluate(n=>n.open)) await fold.locator("summary").click();
    await page.locator(".sv-chip.is-compared progress").waitFor();
    const row = page.locator(".radar-row").first();
    await row.waitFor();
    for (const width of [320,390,768,1440]) {
      await page.setViewportSize({width,height:900});
      assert.deepEqual(await page.evaluate(()=>[...document.querySelectorAll(
        "html,#radarCompare,.radar-row,.radar-levels,.sv-evidence"
      )].filter(n=>n.scrollWidth>n.clientWidth+1).map(n=>n.className || n.tagName)),[]);
    }
    await page.click("[data-radar-order=net]");
    assert.match(await row.innerText(),/2\.00/);
    await row.focus();
    await page.keyboard.press("Enter");
    assert.ok(await page.locator("#strategyBoard .swing-card:focus .swing-why[open]").count());
    await page.setViewportSize({width:390,height:844});
    await row.click();
    assert.ok(await page.locator("#strategyBoard .swing-why[open] summary:focus").count());
    await page.click("[data-swing-scenario=strongContinuation]");
    await page.locator('[data-plan-jump]').filter({hasText:"1.90"}).waitFor();
    await page.click("#themeToggle");
    assert.equal(await row.isVisible(),false);
    await page.click("#themeToggle");
    assert.equal(await row.isVisible(),true);
  } finally { await f.close(); }
});
