// 以原生鍵盤和指標切換外觀，核對手機與桌面的實際樣式、草稿、重載及儲存失效。
import test from "node:test";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { createBrowserFixture, visibleNav } from "../helpers/browser-fixtures.mjs";

const browserType = process.env.STOCK1_QUOTE_WEBKIT === "1" ? webkit : chromium;
const key = "stock1.theme.v1";

async function checkTheme(page, theme) {
  const toggle = page.locator("#themeToggle");
  assert.equal(await toggle.isVisible(), true, "頂欄外觀切換鈕必須可見");
  const appearance = await toggle.evaluate(button => {
    const root = document.documentElement;
    const r = button.getBoundingClientRect();
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return {
      theme: root.dataset.theme,
      bg: getComputedStyle(root).getPropertyValue("--bg").trim().toLowerCase(),
      bar: document.querySelector('meta[name="theme-color"]').content,
      pressed: button.getAttribute("aria-pressed"),
      named: Boolean(button.getAttribute("aria-label")?.trim() || button.innerText.trim()),
      reachable: !button.disabled && button.tabIndex >= 0 && button.contains(hit),
      fits: r.width > 0 && r.height > 0 && r.left >= -1 && r.right <= innerWidth + 1
        && r.top >= -1 && r.bottom <= innerHeight + 1 && root.scrollWidth <= innerWidth + 1,
    };
  });
  assert.deepEqual(appearance, {
    theme, bg: theme === "classic" ? "#0b0c0d" : "#101317",
    bar: theme === "classic" ? "#1f2123" : "#14181d", pressed: String(theme === "graphite"),
    named: true, reachable: true, fits: true,
  }, `${page.viewportSize().width}px 外觀切換必須可見、可操作並套用對應色票`);
}

test("桌面切換外觀保留提醒草稿，手機延續原版偏好且可用鍵盤切回新版", { timeout: 60000 }, async () => {
  const f = await createBrowserFixture({ scenario: "populated", browserType });
  const { page } = f;
  try {
    page.setDefaultTimeout(8000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForFunction(() => quoteMonitor.received && !marketDataController);
    await checkTheme(page, "graphite");
    await visibleNav(page, "screener").click();
    await page.locator('#screenerRows [data-code="2330"] .quote-stock-open').click();
    const price = page.locator('#detailPanel [data-alert-code="2330"] input[name="price"]');
    await price.fill("1225");
    const toggle = page.locator("#themeToggle");
    await toggle.click();
    await checkTheme(page, "classic");
    assert.equal(await price.inputValue(), "1225");
    assert.equal(await page.evaluate(k => localStorage.getItem(k), key), "classic");

    await page.setViewportSize({ width: 375, height: 812 });
    await page.reload();
    await page.waitForFunction(() => quoteMonitor.received && !marketDataController);
    await checkTheme(page, "classic");
    await toggle.focus();
    await page.keyboard.press("Enter");
    await checkTheme(page, "graphite");
    assert.ok(await toggle.evaluate(node => document.activeElement === node), "切換外觀後鍵盤焦點應留在切換鈕");
    assert.equal(await page.evaluate(k => localStorage.getItem(k), key), "graphite");
    await page.setViewportSize({ width: 320, height: 640 });
    await checkTheme(page, "graphite");
    await toggle.click();
    await checkTheme(page, "classic");
    await visibleNav(page, "more").click();
    await page.locator('[data-setting="mobile"]').click();
    const active = page.locator('[data-theme-choice][aria-pressed="true"]');
    assert.equal(await active.getAttribute("data-theme-choice"), "classic");
    await page.locator('[data-theme-choice="graphite"]').click();
    assert.equal(await active.getAttribute("data-theme-choice"), "graphite");
    // 窄版的更多設定在長頁下方，頂欄隨頁捲動。先回到頂欄再檢查命中位置。
    await toggle.scrollIntoViewIfNeeded();
    await checkTheme(page, "graphite");
    await toggle.click();
    assert.equal(await active.getAttribute("data-theme-choice"), "classic");
  } catch (error) {
    await f.captureFailure("appearance-switch");
    throw error;
  } finally {
    await f.close();
  }
});

test("外觀偏好無法讀寫時仍可在本頁切換", { timeout: 60000 }, async () => {
  const f = await createBrowserFixture({ scenario: "populated", browserType });
  const { page } = f;
  try {
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.addInitScript(k => {
      window.themeAttempts = [];
      for (const method of ["getItem", "setItem"]) {
        const original = Storage.prototype[method];
        Storage.prototype[method] = function (name, ...args) {
          if (name !== k && name !== "stock1.watchDensity.v1") return original.call(this, name, ...args);
          window.themeAttempts.push(method);
          throw new DOMException("Storage unavailable", "SecurityError");
        };
      }
    }, key);
    await page.reload();
    await page.waitForFunction(() => quoteMonitor.received && !marketDataController);
    await checkTheme(page, "graphite");
    await visibleNav(page, "watchlist").click();
    const density = page.locator("#watchDensity");
    assert.equal(await density.getAttribute("aria-pressed"), "true");
    await density.click();
    assert.equal(await density.getAttribute("aria-pressed"), "false");
    assert.match(await page.locator("#toastStack").textContent(), /完整價量，僅本頁有效/);
    await page.locator("#themeToggle").click();
    await checkTheme(page, "classic");
    assert.match(await page.locator("#toastStack").textContent(), /僅本頁有效/);
    const attempts = await page.evaluate(() => window.themeAttempts);
    assert.ok(attempts.includes("getItem") && attempts.includes("setItem"));
    assert.deepEqual(errors, []);
  } catch (error) {
    await f.captureFailure("appearance-storage");
    throw error;
  } finally {
    await f.close();
  }
});
