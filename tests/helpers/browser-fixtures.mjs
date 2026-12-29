// 真實 Chromium 共用 fixture：臨時伺服器、固定 UI 契約、外網 tripwire 與完整資源清理。
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { bootServer } from "./test-server.mjs";

const SCENARIOS = new Set(["populated", "empty", "partial", "expired-session"]);
const ARTIFACT_DIR = resolve("test-results/browser");
import { FIXED_NOW, apiResponse } from "./market-fixtures.mjs";
export { apiResponse };

export function visibleNav(page, screen) {
  return page.locator(`.nav-action[data-screen="${screen}"]:visible`).first();
}

function rectEdges(box) {
  return { ...box, left: box.x, top: box.y, right: box.x + box.width, bottom: box.y + box.height };
}

async function expectedRect(locator, label) {
  assert.equal(await locator.count(), 1, `${label} 必須有且只有一個`);
  assert.equal(await locator.isVisible(), true, `${label} 必須可見`);
  const rendered = await locator.evaluate((node) => {
    const style = getComputedStyle(node);
    return style.display !== "none" && style.visibility !== "hidden" && Number.parseFloat(style.opacity) > 0;
  });
  assert.equal(rendered, true, `${label} 不得以 display/visibility/opacity 隱藏`);
  const box = await locator.boundingBox();
  assert.ok(box && box.width > 0 && box.height > 0, `${label} 必須有正尺寸：${JSON.stringify(box)}`);
  return rectEdges(box);
}

function assertInside(inner, outer, label) {
  assert.ok(
    inner.left >= outer.left - 1
      && inner.right <= outer.right + 1
      && inner.top >= outer.top - 1
      && inner.bottom <= outer.bottom + 1,
    `${label} 應在容器內：${JSON.stringify({ inner, outer })}`,
  );
}

function assertNoOverlap(items, label) {
  for (let leftIndex = 0; leftIndex < items.length; leftIndex += 1) {
    for (let rightIndex = leftIndex + 1; rightIndex < items.length; rightIndex += 1) {
      const left = items[leftIndex];
      const right = items[rightIndex];
      const overlaps = left.rect.left < right.rect.right - 0.5
        && left.rect.right > right.rect.left + 0.5
        && left.rect.top < right.rect.bottom - 0.5
        && left.rect.bottom > right.rect.top + 0.5;
      assert.equal(overlaps, false, `${label} 不可重疊：${left.label} ${JSON.stringify(left.rect)} / ${right.label} ${JSON.stringify(right.rect)}`);
    }
  }
}

export async function assertExpectedLayout(page, { width, detailOpen = false }) {
  assert.equal(page.viewportSize()?.width, width, `viewport 寬度應為 ${width}px`);
  const viewport = { left: 0, top: 0, right: width, bottom: page.viewportSize().height };
  if (detailOpen) {
    const detail = await expectedRect(page.locator("#detailPanel.is-open"), `${width}px 明細面板`);
    assert.ok(detail.left >= -1 && detail.right <= width + 1, `${width}px 明細面板不可橫向超出 viewport：${JSON.stringify(detail)}`);
    if (width < 1040) {
      const closeButton = await expectedRect(page.locator("#detailClose"), `${width}px 明細關閉按鈕`);
      assertInside(closeButton, detail, `${width}px 明細關閉按鈕`);
      assert.equal(await page.locator("#detailClose").evaluate((node) => !node.disabled && node.tabIndex >= 0), true, `${width}px 明細關閉按鈕必須可聚焦`);
    } else {
      assert.equal(await page.locator("#detailClose").isVisible(), false, `${width}px 桌面常駐明細的關閉按鈕應依現行設計隱藏`);
    }
    return;
  }
  const topbar = await expectedRect(page.locator(".topbar"), `${width}px 頂欄`);
  assertInside(topbar, viewport, `${width}px 頂欄`);
  const sourceControls = await page.locator('#sourcePill').isVisible()
    ? [["#sourcePill", "資料來源 pill"]]
    : [
        ['[data-source-option="official"]', "官方資料按鈕"],
        ['[data-source-option="broker"]', "券商資料按鈕"],
      ];
  const topbarSelectors = [
    ["#marketPill", "市場指標按鈕"],
    ["#screenTitle", "畫面標題"],
    ["#screenHelp", "畫面說明按鈕"],
    ...sourceControls,
    ["#searchOpen", "搜尋按鈕"],
    ["#filterOpen", "篩選按鈕"],
    ["#glossaryOpen", "名詞解釋按鈕"],
    ["#themeToggle", "外觀切換按鈕"],
  ];
  const topbarItems = [];
  for (const [selector, label] of topbarSelectors) {
    const locator = page.locator(selector);
    const rect = await expectedRect(locator, `${width}px ${label}`);
    assertInside(rect, topbar, `${width}px ${label}`);
    assertInside(rect, viewport, `${width}px ${label}`);
    topbarItems.push({ label, rect });
  }
  assertNoOverlap(topbarItems, `${width}px 頂欄子元素`);

  const card = await expectedRect(page.locator(".swing-card"), `${width}px 波段卡`);
  const actionRow = await expectedRect(page.locator(".swing-actions"), `${width}px 波段動作列`);
  assertInside(actionRow, card, `${width}px 波段動作列`);
  const actionSelectors = [
    ['.swing-open[data-swing-code="6488"]', "查看明細按鈕"],
    ['.swing-plan-alerts[data-plan-alerts="6488"]', "建立提醒按鈕"],
  ];
  const actionItems = [];
  for (const [selector, label] of actionSelectors) {
    const locator = page.locator(selector);
    const rect = await expectedRect(locator, `${width}px ${label}`);
    assertInside(rect, actionRow, `${width}px ${label}`);
    assert.ok(rect.left >= -1 && rect.right <= width + 1, `${width}px ${label} 不可橫向超出 viewport：${JSON.stringify(rect)}`);
    assert.equal(await locator.evaluate((node) => !node.disabled && node.tabIndex >= 0), true, `${width}px ${label} 必須可聚焦`);
    actionItems.push({ label, rect });
  }
  assertNoOverlap(actionItems, `${width}px 波段主要操作`);

  const scorecardsHost = await expectedRect(page.locator("#swingVerify .sv-chips"), `${width}px 成績卡容器`);
  const scorecardLocator = page.locator("#swingVerify .sv-chip");
  assert.equal(await scorecardLocator.count(), 2, `${width}px 必須恰有兩張成績卡`);
  const scorecardItems = [];
  for (let index = 0; index < 2; index += 1) {
    const label = `成績卡 ${index + 1}`;
    const rect = await expectedRect(scorecardLocator.nth(index), `${width}px ${label}`);
    assertInside(rect, scorecardsHost, `${width}px ${label}`);
    assert.ok(rect.left >= -1 && rect.right <= width + 1, `${width}px ${label} 不可橫向超出 viewport：${JSON.stringify(rect)}`);
    scorecardItems.push({ label, rect });
  }
  assertNoOverlap(scorecardItems, `${width}px 成績卡`);

}

export async function createBrowserFixture({ scenario, setupFailure, browserType = chromium } = {}) {
  assert.ok(SCENARIOS.has(scenario), `未知 browser scenario：${scenario}`);
  assert.ok(setupFailure === undefined || typeof setupFailure === "function", "setupFailure 必須是測試用 function");
  const server = await bootServer({ routes: [], env: { UPDATE_CHECK: "off", DISABLE_CLOSE_SCHEDULER: "1" } });
  assert.notEqual(new URL(server.baseUrl).port, "5174", "瀏覽器測試不得使用正式埠 5174");
  assert.doesNotMatch(server.dataDir, /[\\/]\.data(?:[\\/]|$)/, "瀏覽器測試不得使用正式 .data");

  let browser;
  let context;
  let page;
  const textZoomCss = "";
  let textZoomVersion = 0;
  let traceActive = false;
  let closed = false;
  const externalRequests = [];
  const apiCalls = [];
  try {
    browser = await browserType.launch({ headless: true });
    context = await browser.newContext({
      locale: "zh-TW",
      timezoneId: "Asia/Taipei",
      reducedMotion: "reduce",
      colorScheme: "dark",
      serviceWorkers: "block",
      viewport: { width: 1280, height: 1000 },
    });
    await context.tracing.start({ screenshots: true, snapshots: true, sources: true });
    traceActive = true;
    page = await context.newPage();
    await page.addInitScript(({ fixedNow }) => {
      const NativeDate = Date;
      class FixedDate extends NativeDate {
        constructor(...args) {
          super(...(args.length ? args : [fixedNow]));
        }
        static now() {
          return fixedNow;
        }
      }
      window.Date = FixedDate;
    }, { fixedNow: Date.parse(FIXED_NOW) });
    if (scenario === "expired-session") {
      await page.addInitScript(() => localStorage.setItem("stock1.hadSession.v1", "1"));
    }
    // 手機底部導覽（M5）預設 5 籤，盤中選股／處置看板收進「更多」；既有 browser 測試都用 visibleNav 直接點這兩籤，
    // 所以 fixture 先種 7 籤。M5 的測試（mobile-shell）自己清掉旗標驗預設 5 籤。
    await page.addInitScript(() => localStorage.setItem("stock1.navTabs.v1", "7"));
    const allowedOrigin = new URL(server.baseUrl).origin;
    await page.route("**/*", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== allowedOrigin) {
        externalRequests.push(request.url());
        await route.abort("blockedbyclient");
        return;
      }
      if (url.pathname === "/__browser-text-zoom.css") {
        await route.fulfill({ status: 200, contentType: "text/css; charset=utf-8", body: textZoomCss });
        return;
      }
      if (!url.pathname.startsWith("/api/")) {
        await route.continue();
        return;
      }
      apiCalls.push(`${request.method()} ${url.pathname}${url.search}`);
      const response = apiResponse(url, request.method(), scenario);
      await route.fulfill({
        status: response.status || 200,
        contentType: "application/json; charset=utf-8",
        body: JSON.stringify(response.body),
      });
    });
    await page.goto(`${server.baseUrl}/?screen=overnight`, { waitUntil: "domcontentloaded" });
    await page.evaluate(() => document.fonts.ready);
    await page.locator(".topbar").waitFor({ state: "visible" });
    await page.waitForFunction(() => document.querySelector("#overnightGroups")?.textContent?.trim().length > 0);
    await setupFailure?.({ server, browser, context, page });
  } catch (error) {
    await mkdir(ARTIFACT_DIR, { recursive: true }).catch(() => {});
    await page?.screenshot({ path: resolve(ARTIFACT_DIR, `setup-${scenario}.png`), fullPage: true }).catch(() => {});
    if (traceActive) {
      await context?.tracing.stop({ path: resolve(ARTIFACT_DIR, `setup-${scenario}.zip`) }).catch(() => {});
      traceActive = false;
    }
    // launch 失敗時還沒有 page、context 及 browser，仍需釋放已啟動的 server。
    for (const resource of [page, context, browser, server]) {
      await resource?.close().catch(() => {});
    }
    throw error;
  }

  return {
    server,
    browser,
    context,
    page,
    apiCalls,
    externalRequests,
    advancePollingCycle: async () => {
      const response = await page.waitForResponse((candidate) => {
        const url = new URL(candidate.url());
        return url.origin === new URL(server.baseUrl).origin && url.pathname === "/api/markets";
      }, { timeout: 15_000 });
      await response.finished();
      await page.evaluate(async () => { await new Promise(requestAnimationFrame); await window.__stock1BrowserTextZoom?.running; });
    },
    emulateTextZoom: async (factor, trackedSelectors = [".swing-nm", ".swing-stat strong", ".swing-open", ".swing-plan-alerts"]) => {
      // A single same-origin sheet obeys the product CSP. Re-measure natural sizes
      // after child replacement, so live polling retains real text zoom.
      if (!textZoomVersion) {
        textZoomVersion = 1;
        await page.evaluate(() => new Promise((resolveLoad, rejectLoad) => {
          const link = document.createElement("link");
          link.id = "browserTextZoomStyles";
          link.rel = "stylesheet";
          link.href = "/__browser-text-zoom.css";
          link.onload = resolveLoad;
          link.onerror = () => rejectLoad(new Error("測試用文字放大樣式載入失敗"));
          document.head.append(link);
        }));
      }
      const tracked = await page.evaluate(async ({ factor, selectors }) => {
        if (!window.__stock1BrowserTextZoom) {
          const zoom = { factor: 1, bases: new WeakMap() };
          const sheet = document.getElementById("browserTextZoomStyles").sheet;
          zoom.frames = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          zoom.request = () => {
            zoom.pending = true;
            if (zoom.running) return zoom.running;
            zoom.running = (async () => {
              while (zoom.pending) {
                zoom.pending = false;
                // Reset inherited text to its natural size before disabling the
                // sheet. Otherwise WebKit may carry the previous zoomed parent
                // into measurements of descendants after a viewport change.
                if (sheet.cssRules.length) {
                  sheet.deleteRule(0);
                  await zoom.frames();
                }
                // WebKit replaces the stylesheet when the link media changes.
                sheet.disabled = true;
                // Chromium can retain the previous computed size through the first
                // frame after a mobile reflow. Read the unscaled cascade after paint.
                await zoom.frames();
                while (sheet.cssRules.length) sheet.deleteRule(0);
                const nodes = [...document.body.querySelectorAll("*")];
                const sizes = nodes.map(node => Number.parseFloat(getComputedStyle(node).fontSize));
                sheet.insertRule(`body { --test-text-scale: ${zoom.factor}; }`);
                nodes.forEach((node, index) => {
                  const size = sizes[index];
                  if (!Number.isFinite(size) || size <= 0) return;
                  zoom.bases.set(node, size);
                  // Keep fixture markers out of the product's data-* focus identity.
                  node.setAttribute("browser-text-zoom", String(index));
                  sheet.insertRule(`[browser-text-zoom="${index}"]{font-size:calc(${size}px * var(--test-text-scale, 1)) !important}`, sheet.cssRules.length);
                });
                sheet.disabled = false;
                await zoom.frames();
              }
            })().finally(() => { zoom.running = null; });
            return zoom.running;
          };
          zoom.observer = new MutationObserver(() => zoom.request());
          zoom.observer.observe(document.body, { childList: true, subtree: true });
          window.__stock1BrowserTextZoom = zoom;
        }
        const zoom = window.__stock1BrowserTextZoom;
        zoom.factor = factor;
        await zoom.request();
        return selectors.map(selector => ({selector, before: zoom.bases.get(document.querySelector(selector)) || 0}));
      }, {factor, selectors: trackedSelectors});
      await page.evaluate(() => new Promise(resolveFrame => requestAnimationFrame(() => requestAnimationFrame(resolveFrame))));
      const measurements = await page.evaluate(async tracked => {
        // Polling may have scheduled another reflow during the two frames above.
        // Read in the same turn that the zoom sheet finishes being reapplied.
        const zoom = window.__stock1BrowserTextZoom;
        while (zoom.running) await zoom.running;
        return tracked.map(({selector, before}) => ({
          selector, before,
          after: Number.parseFloat(getComputedStyle(document.querySelector(selector)).fontSize),
        }));
      }, tracked);
      for (const item of measurements) {
        assert.ok(item.before > 0, `文字放大目標不存在：${item.selector}`);
        assert.ok(Math.abs(item.after / item.before - factor) < 0.01, `${item.selector} 字級倍率應為 ${factor}x，實際 ${item.after / item.before}`);
      }
      return measurements;
    },
    captureFailure: async (name) => {
      await mkdir(ARTIFACT_DIR, { recursive: true });
      await page.screenshot({ path: resolve(ARTIFACT_DIR, `${name}-${scenario}.png`), fullPage: true }).catch(() => {});
      if (traceActive) {
        await context.tracing.stop({ path: resolve(ARTIFACT_DIR, `${name}-${scenario}.zip`) }).catch(() => {});
        traceActive = false;
      }
    },
    captureSnapshot: async (name) => {
      await page.evaluate(async () => { await window.__stock1BrowserTextZoom?.running; });
      await mkdir(ARTIFACT_DIR, { recursive: true });
      await page.screenshot({ path: resolve(ARTIFACT_DIR, `${name}.png`) });
    },
    close: async () => {
      if (closed) return;
      closed = true;
      let cleanupError;
      const cleanups = [
        async () => {
          if (!traceActive) return;
          await context.tracing.stop();
          traceActive = false;
        },
        async () => { if (!page.isClosed()) await page.evaluate(() => window.__stock1BrowserTextZoom?.observer.disconnect()); },
        () => page.close(),
        () => context.close(),
        () => browser.close(),
        () => server.close(),
      ];
      for (const cleanup of cleanups) {
        try {
          await cleanup();
        } catch (error) {
          cleanupError ||= error;
        }
      }
      assert.deepEqual(externalRequests, [], `瀏覽器曾嘗試外連：${externalRequests.join(", ")}`);
      if (cleanupError) throw cleanupError;
    },
  };
}
