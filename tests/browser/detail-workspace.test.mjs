import test from "node:test";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { createBrowserFixture, visibleNav } from "../helpers/browser-fixtures.mjs";

const browserType = process.env.STOCK1_QUOTE_WEBKIT === "1" ? webkit : chromium;

async function checkLayout(page) {
  const overflow = await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const boxes = document.querySelectorAll("html, #detailPanel, #detailRange, #detailPulse, .detail-actions");
    return [...boxes].filter(node => node.scrollWidth > node.clientWidth + 1)
      .map(node => node.id || node.className || node.tagName);
  });
  assert.deepEqual(overflow, [], page.viewportSize().width + "px 個股明細不應橫捲");
  if (page.viewportSize().width >= 1280) {
    const readable = await page.locator("#detailName").evaluate(name =>
      name.parentElement.clientWidth >= name.closest("#detailPanel").clientWidth / 2);
    assert.ok(readable, "桌機標題與來源欄應保有至少半個側欄寬度，不可擠進圖示按鈕欄");
  }
}

async function checkShortcuts(page) {
  const actions = page.locator("#detailPanel .detail-actions button");
  assert.equal(await actions.count(), 3);
  const covered = await actions.evaluateAll(buttons => buttons.filter(button => {
    const r = button.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return button.disabled || r.top < 0 || r.bottom > innerHeight + 1 || !button.contains(hit);
  }).map(button => button.textContent));
  assert.deepEqual(covered, [], page.viewportSize().width + "px 快捷按鈕須在可視範圍內且未被遮住");
}

async function checkClassic(page) {
  assert.ok(await page.locator("#detailExpand").isHidden());
  assert.ok(await page.locator("#detailPulse").isHidden());
  assert.ok(await page.locator("#detailGap").isHidden());
  assert.ok(await page.locator("#rangePosition").isVisible());
  assert.equal(await page.innerText("#rangePosition"), "區間位置 60%");
  await checkLayout(page);
}

test("個股明細在填提醒時繼續更新，舊報價與缺欄不畫區間，換股不沿用草稿", {timeout: 60000}, async () => {
  const f = await createBrowserFixture({ scenario: "populated", browserType });
  const { page } = f;
  try {
    page.setDefaultTimeout(8000);
    await page.waitForFunction(() => quoteMonitor.received && !marketDataController);
    await page.setViewportSize({width: 390, height: 844});
    await visibleNav(page, "screener").click();
    await page.locator('#screenerRows [data-code="2330"] .quote-stock-open').click();
    await page.waitForFunction(() => {
      const r = document.querySelector(".detail-actions").getBoundingClientRect();
      return r.top > 0 && r.bottom <= innerHeight;
    });
    const update = patch => page.evaluate(values => {
      Object.assign(getSelectedStock(), values);
      renderLiveDataUpdate();
    }, patch);
    const price = page.locator('#priceAlertBox input[name="price"]');
    const position = page.locator("#rangePosition");
    const pulse = page.locator("#detailPulse");
    const gap = page.locator("#detailGap");
    await checkLayout(page);
    await checkShortcuts(page);
    assert.ok(await pulse.isVisible());
    assert.match(await page.innerText("#pulseOpen"), /0\.83%/);
    assert.equal(await page.innerText("#pulseAverage"), "--");
    assert.equal(await page.innerText("#pulseVolume"), "--");
    assert.ok(await page.locator("#pulseGauge").isHidden());
    assert.equal(await gap.innerText(), "距高 10");
    assert.equal(await position.textContent(), "區間位置 60%");
    await page.click("#detailAlert");
    await page.waitForSelector("#detailPanel.is-full");
    await page.waitForFunction(() => document.activeElement.name === "price");
    await price.fill("1225");
    await update({price: 1215, priceChange: 25, change: 2.1});
    assert.equal(await page.textContent("#detailPrice"), "1215");
    assert.equal(await position.textContent(), "區間位置 80%");
    assert.equal(await gap.innerText(), "距高 5");
    assert.ok(await price.evaluate(n => n === document.activeElement));
    // 沒有收到下一筆行情時，僅推進本機時鐘也應撤下過期比較，不得重設輸入框。
    await page.evaluate(() => {
      window.savedClock = marketNow;
      marketNow = () => Date.parse("2026-09-07T10:05:00+08:00");
    });
    await pulse.waitFor({ state: "hidden" });
    assert.equal(await price.inputValue(), "1225");
    assert.ok(await price.evaluate(n => n === document.activeElement));
    await page.evaluate(() => { marketNow = window.savedClock; delete window.savedClock; });
    assert.ok(await position.isHidden());
    assert.ok(await pulse.isHidden());
    assert.ok(await gap.isHidden());
    assert.match(await page.textContent("#detailTags"), /5 分鐘前報價/);
    await update({asOf: "2026/09/07 10:00:00", high: 1215, low: 1215});
    assert.ok(await position.isHidden());
    await update({high: null, low: null, open: null, change: null});
    assert.ok(await position.isHidden());
    assert.deepEqual((await page.locator("#chartMetrics strong").allTextContents()).slice(0,3), ["--","--","--"]);
    assert.equal(await page.textContent("#detailChange"), "漲跌 --");
    await update({price: null});
    assert.ok(await pulse.isHidden());
    assert.ok(await gap.isHidden());
    // 觸發與前景計時器相同的輪詢路徑，讓隔離 API 補回 1210，不能只驗一次重繪。
    const before = f.apiCalls.length;
    await page.evaluate(() => refreshLiveData());
    assert.ok(f.apiCalls.slice(before).some(call => call.startsWith("GET /api/quotes?") && call.includes("live=1")));
    assert.equal(await page.innerText("#detailPrice"), "1210");
    assert.ok(await pulse.isVisible());
    assert.equal(await price.inputValue(), "1225");
    assert.ok(await price.evaluate(n => n === document.activeElement));
    await page.click('[data-detail-tab="均線"]');
    assert.equal(await price.inputValue(), "1225");
    await page.keyboard.press("Escape");
    await page.waitForSelector("#detailPanel.is-open", {state: "detached"});
    await page.setViewportSize({width: 1440, height: 900});
    await page.locator('#screenerRows [data-code="6488"] .quote-stock-open').click();
    await page.waitForSelector('[data-alert-code="6488"]');
    assert.equal(await price.inputValue(), "");
    assert.match(await page.innerText("#pulseOpen"), /1\.43%/);
    assert.equal(await gap.innerText(), "距高 4");
    assert.match(await page.innerText("#detailSurveillance"), /注意/);
    await checkLayout(page);
    assert.ok(await page.locator("#detailPanel").evaluate(n => n.scrollWidth <= n.clientWidth));
    await page.setViewportSize({width: 320, height: 844});
    await page.locator("#detailPanel.is-open").waitFor();
    await page.locator("#detailExpand").click();
    await pulse.locator("summary").click();
    await f.emulateTextZoom(2, ["#detailPrice", "#detailGap", "#pulseOpen"]);
    await checkLayout(page);
    const labels = page.locator("#detailGap, .indicator-blocks button span, #detailPulse p");
    assert.ok(await labels.evaluateAll(nodes => nodes.every(n => n.scrollWidth <= n.clientWidth + 1)));
    assert.ok(await gap.evaluate(n => n.clientHeight < 2 * parseFloat(getComputedStyle(n).fontSize)));
  } catch (error) {
    await f.captureFailure("detail-workspace-refresh");
    throw error;
  } finally {
    await f.close();
  }
});

test("320px 明細可收展與操作三個快捷按鈕，手機與 1280px 桌面切換外觀保留區間", { timeout: 60000 }, async () => {
  const f = await createBrowserFixture({ scenario: "populated", browserType });
  const { page } = f;
  try {
    page.setDefaultTimeout(8000);
    // 五根已收盤日 K 外再附一根當日資料，驗證快照比較不把當日列入分母。
    const candles = ["08/31", "09/01", "09/02", "09/03", "09/04"].map(day => ({
      date: "2026/" + day, open: 1180, high: 1200, low: 1175, close: 1190, volumeLots: 20000,
    }));
    candles.push({ date: "2026/09/07", open: 1200, high: 1220, low: 1195, close: 1210, volumeLots: 25000 });
    await page.route("**/api/technical-analysis?code=2330&*", route => route.fulfill({ json: {
      ok: true, code: "2330", name: "台積電", period: "day", candles,
      indicators: {}, summary: {}, corporateActions: { alert: false, notes: [] }, source: "fixture",
    } }));
    // 初始選股可能已預取 2330。安裝日 K 回應後重新進站，從同一組 fixture 起跑。
    await page.setViewportSize({ width: 320, height: 844 });
    await page.reload();
    await page.waitForFunction(() => quoteMonitor.received && !marketDataController);
    await visibleNav(page, "screener").click();
    const stock = page.locator('#screenerRows [data-code="2330"] .quote-stock-open');
    await stock.click();
    const expand = page.locator("#detailExpand");
    const pulse = page.locator("#detailPulse");
    const full = page.locator("#detailPanel.is-full");
    await page.locator("#detailPanel.is-open:not(.is-full)").waitFor();
    await page.locator("#pulseGauge").waitFor();
    assert.match(await page.innerText("#pulseAverage"), /1\.68%/);
    assert.match(await page.innerText("#pulseVolume"), /^125(?:\.0)?%$/);
    await checkLayout(page);
    await checkShortcuts(page);
    await expand.click();
    await full.waitFor();
    assert.equal(await expand.getAttribute("aria-expanded"), "true");
    await pulse.locator("summary").click();
    assert.ok(await pulse.evaluate(node => node.open));
    assert.match(await page.innerText("#pulseBasis"), /2026-09-04/);
    await checkLayout(page);
    await pulse.locator("summary").click();
    await expand.click();
    await full.waitFor({ state: "detached" });
    assert.equal(await expand.getAttribute("aria-expanded"), "false");
    await page.locator("#detailZoomOpen").click();
    await page.locator("#technicalZoomModal").waitFor();
    await page.locator("#zoomChartTitle").filter({ hasText: /2330.*日K/ }).waitFor();
    await page.locator("#zoomChartClose").click();
    await page.locator("#detailPanel [data-trade-plan-open]").click();
    assert.equal(await page.locator('#tradePlanForm [name="code"]').inputValue(), "2330");
    await page.locator("[data-trade-plan-close]").click();
    await page.locator("#detailAlert").click();
    await full.waitFor();
    await page.waitForFunction(() => document.activeElement.name === "price");
    await page.keyboard.press("Escape");
    await page.locator("#detailPanel.is-open").waitFor({ state: "detached" });

    // 手機明細為模態抽屜，須先收起才能在頂欄切換外觀。
    await page.locator("#themeToggle").click();
    await stock.click();
    await checkClassic(page);
    await page.locator("#detailClose").click();
    await page.locator("#detailPanel.is-open").waitFor({ state: "detached" });
    await page.setViewportSize({ width: 1280, height: 900 });
    await stock.click();
    await checkClassic(page);
    await page.locator("#themeToggle").click();
    assert.ok(await expand.isHidden());
    assert.ok(await pulse.isVisible());
    assert.ok(await page.locator("#detailGap").isVisible());
    await checkLayout(page);
    await checkShortcuts(page);
  } catch (error) {
    await f.captureFailure("detail-workspace-actions");
    throw error;
  } finally {
    await f.close();
  }
});
