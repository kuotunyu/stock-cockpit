import test from "node:test";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { createBrowserFixture, visibleNav } from "../helpers/browser-fixtures.mjs";
import { portfolioSample } from "../helpers/portfolio-sample.mjs";

test("市值與成本切換、庫存跳轉、未送出交易和原版外觀", async () => {
  const browserType = process.env.STOCK1_QUOTE_WEBKIT === "1" ? webkit : chromium;
  const f = await createBrowserFixture({scenario:"populated",browserType});
  try {
    const {page} = f;
    page.setDefaultTimeout(6500);
    await visibleNav(page,"watchlist").click();
    await page.click("[data-watch-list=hold]");
    await page.waitForSelector("[data-trade-form]");
    await page.evaluate(sample=>{
      Object.assign(tradesState,sample);
      tradePlansState.loaded = true;
      document.activeElement.blur();
      renderHoldingsPanel();
    },portfolioSample());
    await page.click("[data-mix=cost]");
    const basis = page.locator("[data-mix-panel=cost]");
    assert.match(await basis.innerText(),/330,281/);
    await page.evaluate(()=>renderHoldingsPanel());
    assert.equal(await basis.isVisible(),true);
    for (const width of [1440,768,390,320]) {
      await page.setViewportSize({width,height:900});
      const bad = await page.evaluate(()=>[...document.querySelectorAll(
        "html,.portfolio-mix,.mix-key,.trade-list,.book-expenses,.trade-row,.hold-row"
      )].filter(n=>n.scrollWidth>n.clientWidth+1).map(n=>n.className||n.tagName));
      assert.deepEqual(bad,[],width+"px");
    }
    await page.click("[data-book-jump=form]");
    const input = page.locator("[data-trade-form] input[name=code]");
    assert.ok(await input.evaluate(n=>document.activeElement===n));
    await input.fill("2330");
    await page.click("[data-book-jump=ledger]");
    assert.equal(await page.locator(".book-expenses b").last().innerText(),"383");
    await page.click("#themeToggle");
    assert.equal(await basis.isVisible(),false);
    await page.click("#themeToggle");
    assert.equal(await basis.isVisible(),true);
    assert.equal(await input.inputValue(),"2330");
  } finally { await f.close(); }
});
