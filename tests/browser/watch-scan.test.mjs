import test from "node:test";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { createBrowserFixture, visibleNav } from "../helpers/browser-fixtures.mjs";

const browserType = process.env.STOCK1_QUOTE_WEBKIT === "1" ? webkit : chromium;
const preference = "stock1.watchDensity.v1";

async function openWatch(page) {
  await page.waitForFunction(() => quoteMonitor.received && !marketDataController);
  await page.evaluate(() => {
    // 共用 fixture 為舊案例開了七籤，首屏驗收使用新訪客預設的五籤。
    localStorage.removeItem("stock1.navTabs.v1");
    applyNavTabsMode();
  });
  await visibleNav(page, "watchlist").click();
  await page.evaluate(() => {
    const sample = stocks.find(s => s.code === "2330");
    const quotes = Array.from({ length: 8 }, (_, i) => {
      const code = String(7701 + i);
      return { ...sample, code, name: "合成股" + (i + 1), surveillance: null, riskQuote: { ...sample.riskQuote, code } };
    });
    stocks.push(...quotes);
    watchLists[1] = new Set(quotes.map(q => q.code));
    state.watchList = "1";
    recordWatchRound(quotes);
    render();
  });
  assert.equal(await page.locator("#watchRows .stock-row").count(), 8);
}

async function addSignals(page) {
  await page.evaluate(() => {
    const quotes = getActiveWatchStocks();
    quotes.find(q => q.code === "7702").asOf = "2026/09/07 09:56:00";
    priceAlertsState.alerts = [{ code: "7701", op: ">=", price: 1220, active: true, createdAt: "2026-09-07T01:00:00Z" }];
    recordWatchRound(quotes.map(q => q.code === "7703" ? { ...q, price: 1205 } : q));
    recordWatchRound(quotes);
    render();
  });
}

async function settleLayout(page) {
  // 切換當下仍可能讀到前一幀的工具列高度，等字型與新版面都已提交才量首屏。
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
}

async function checkWidth(page, width) {
  await page.setViewportSize({ width, height: 844 });
  await settleLayout(page);
  const overflow = await page.evaluate(() => {
    const panel = document.querySelector('[data-screen-panel="watchlist"]');
    const boxes = [document.documentElement, ...panel.querySelectorAll(".watch-tabs, .watch-quick-filters, .table-scroller, #watchRows")];
    return boxes.filter(box => box.scrollWidth > box.clientWidth + 1).map(box => box.id || box.className);
  });
  assert.deepEqual(overflow, [], width + "px 清單與操作不應橫向捲動");
}

async function completeRows(page) {
  await settleLayout(page);
  return page.locator("#watchRows .stock-row").evaluateAll(rows => {
    const nav = document.querySelector(".bottom-nav").getBoundingClientRect();
    return rows.filter(row => {
      const r = row.getBoundingClientRect();
      // 檢查上下緣命中同一列，避免把導覽列或其他浮層遮住的半列算進來。
      const exposed = y => row.contains(document.elementFromPoint(r.left + r.width / 2, y));
      return r.height > 0 && r.top >= 0 && r.bottom <= Math.min(innerHeight, nav.top) + 0.5
        && exposed(r.top + 2) && exposed(r.bottom - 2);
    }).length;
  });
}

test("石墨自選股 390px 首屏完整顯示至少六檔，原版恢復舊版面，桌機表格無橫捲", { timeout: 60000 }, async () => {
  const f = await createBrowserFixture({ scenario: "populated", browserType });
  const { page } = f;
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await openWatch(page);
    await checkWidth(page, 390);
    const compact = await completeRows(page);
    assert.ok(compact >= 6, "390×844 首屏完整列數 " + compact);
    const density = page.locator("#watchDensity");
    assert.equal(await density.getAttribute("aria-pressed"), "true");
    await density.click();
    const detailed = await completeRows(page);
    assert.ok(detailed > 0 && detailed < compact, "切到詳細模式後實際列高應增加");
    await density.click();
    await page.locator("#themeToggle").click();
    assert.ok(await density.isHidden());
    const classic = await completeRows(page);
    assert.ok(classic > 0 && classic < compact, "原版應保留完整資訊的大列");
    await page.locator("#themeToggle").click();
    assert.equal(await completeRows(page), compact);
    await addSignals(page);
    const withSignals = await completeRows(page);
    assert.ok(withSignals >= 6, "接近提醒、舊報價與變價同時出現時完整列數 " + withSignals);
    for (const [code, text] of [["7701", "漲到 1220 差 10"], ["7702", "舊報價"], ["7703", "本輪 +5"]]) {
      const label = page.locator('#watchRows .stock-row[data-code="' + code + '"]').getByText(text, { exact: true });
      assert.ok(await label.isVisible(), text);
      assert.ok(await label.evaluate(el => {
        const r = el.getBoundingClientRect();
        return r.top >= 0 && r.bottom <= document.querySelector(".bottom-nav").getBoundingClientRect().top
          && r.left >= 0 && r.right <= innerWidth && el.scrollWidth <= el.clientWidth + 1;
      }), text + " 應能完整閱讀");
    }
    for (const width of [1280, 1440]) {
      await checkWidth(page, width);
      await page.locator('#watchTableHead [data-sort="price"]').click();
      await density.click();
      assert.equal(await density.getAttribute("aria-pressed"), "false");
      await checkWidth(page, width);
      await density.click();
    }
  } catch (error) {
    await f.captureFailure("watch-scan-layout");
    throw error;
  } finally { await f.close(); }
});

test("320px 快速篩選與管理可操作，密度切換保留篩選、選取與焦點，重新載入記住偏好", { timeout: 60000 }, async () => {
  const f = await createBrowserFixture({ scenario: "populated", browserType });
  const { page } = f;
  try {
    await page.setViewportSize({ width: 320, height: 844 });
    await openWatch(page);
    await addSignals(page);
    await checkWidth(page, 320);
    const filter = key => page.locator('#watchBrief [data-watch-filter="' + key + '"]');
    const codes = () => page.locator("#watchRows .stock-row").evaluateAll(rows => rows.map(row => row.dataset.code));
    for (const [key, code] of [["review", "7702"], ["near", "7701"], ["moved", "7703"]]) {
      await filter(key).click();
      assert.deepEqual(await codes(), [code]);
    }
    await page.locator("#watchEdit").click();
    const selected = page.locator('[data-watch-select="7703"]');
    await selected.click();
    const density = page.locator("#watchDensity");
    for (const value of ["detailed", "compact"]) {
      await density.press("Enter");
      assert.ok(await density.evaluate(button => document.activeElement === button));
      assert.equal(await density.getAttribute("aria-pressed"), String(value === "compact"));
      assert.equal(await page.evaluate(key => localStorage.getItem(key), preference), value);
      assert.equal(await filter("moved").getAttribute("aria-pressed"), "true");
      assert.deepEqual(await codes(), ["7703"]);
      assert.equal(await selected.getAttribute("aria-pressed"), "true");
      assert.ok(await page.locator("#watchRemoveSelected").isEnabled());
    }
    await page.locator("#watchEdit").click();
    await filter("all").click();
    assert.equal((await codes()).length, 8);
    await page.locator("#watchAdd").click();
    await page.locator("#searchInput").waitFor();
    await page.keyboard.press("Escape");
    await page.locator(".watch-plan").click();
    await page.locator("#tradePlanModal").waitFor();
    await page.keyboard.press("Escape");
    await page.locator('[data-watch-list="hold"]').click();
    assert.ok(await density.isHidden());
    await page.locator('[data-watch-list="1"]').click();
    await density.click();
    await page.reload();
    await openWatch(page);
    assert.equal(await density.getAttribute("aria-pressed"), "false");
  } catch (error) {
    await f.captureFailure("watch-scan-controls");
    throw error;
  } finally { await f.close(); }
});
