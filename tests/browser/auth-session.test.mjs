import test from "node:test";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { bootServer } from "../helpers/test-server.mjs";
import { visibleNav } from "../helpers/browser-fixtures.mjs";

const engines = process.env.STOCK1_QUOTE_WEBKIT === "1" ? [chromium, webkit] : [chromium];
for (const engine of engines) test(`全站登入、重新整理及登出 · ${engine.name()}`, { timeout: 120000 }, async t => {
  const server = await bootServer({ env: { REQUIRE_LOGIN: "on", UPDATE_CHECK: "off", DISABLE_CLOSE_SCHEDULER: "1" } });
  t.after(() => server.close());
  const browser = await engine.launch();
  t.after(() => browser.close());
  for (const width of [390, 1440]) {
    const mobile = width === 390;
    const page = await browser.newPage({ viewport: { width, height: 844 }, serviceWorkers: "block",
      isMobile: mobile, hasTouch: mobile, reducedMotion: "reduce" });
    page.setDefaultTimeout(15000);
    const press = locator => mobile ? locator.tap() : locator.click();
    const gate = page.locator("#loginGate");
    const read = () => page.request.get(server.baseUrl + "/api/watchlists");
    await page.goto(server.baseUrl);
    await gate.waitFor({ state: "visible" });
    assert.equal((await read()).status(), 401);
    await page.fill("#loginUsername", "admin");
    await page.fill("#loginPassword", "test-admin-pw");
    await press(page.locator("#loginSubmit"));
    await gate.waitFor({ state: "hidden" });
    await page.reload();
    assert.equal((await read()).status(), 200);
    await press(visibleNav(page, "more"));
    await press(page.locator('[data-setting="system"]'));
    await press(page.locator('[data-action="logout"]:visible').first());
    await gate.waitFor({ state: "visible" });
    assert.equal((await read()).status(), 401);
    await page.close();
  }
});
