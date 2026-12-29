/* global autoRefreshInFlight:writable, watchLists, state, stocks, priceAlertsState, crossSamples,
   window,
   fetchApi:writable, mergeOfficialQuote:writable, checkPriceAlerts:writable, getTrackedQuoteCodes:writable,
   getSelectedStock:writable, quoteMonitor, marketDataController, loadMarketData, renderLiveDataUpdate:writable,
   renderDetail, eligibleAlertQuoteCodes, dataState, document, requestAnimationFrame, olderQuote */
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { webkit, chromium } from "playwright";
import { createBrowserFixture, visibleNav } from "../tests/helpers/browser-fixtures.mjs";
import { FIXED_NOW } from "../tests/helpers/market-fixtures.mjs";
import { plan, validate, summarize } from "./quote-latency-model.mjs";

// Runs in a disposable page. Only a clone is exposed to renderDetail while the
// rest of the round is in flight. Never pass partial eligibility to checkPriceAlerts.
async function measure({ size, mode }) {
  const stock = stocks.find(s => s.code === "2330");
  stock.price = 1210;
  stock.asOf = "2026/09/07 09:59:50";
  stock.priceOrigin = "mis-z";
  stock.sourceKind = "realtime";
  stock.priceStale = stock.quoteMissing = false;
  crossSamples.clear();
  priceAlertsState.alerts = [{ id: "test", code: "2330", op: ">=", price: 1225, active: true,
    createdAt: "2026-09-07T01:58:00Z" }];
  const codes = ["2330", ...Array.from({ length: size - 1 }, (_, i) => String(3000 + i))];
  const original = { fetchApi, mergeOfficialQuote, checkPriceAlerts, getTrackedQuoteCodes, getSelectedStock, renderLiveDataUpdate };
  getTrackedQuoteCodes = () => codes;
  const result = { batches: [], applied: null, preview: null, dom: null, frame: null,
    decision: null, checks: 0, fired: 0, complete: null };
  const price = document.querySelector("#detailPrice");
  const frame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  let start, painted;
  const elapsed = () => Math.round((performance.now() - start) * 10) / 10;
  function observe() {
    if (result.dom !== null || price.textContent !== "1230") return;
    result.dom = elapsed();
    painted = frame().then(() => {
      if (price.textContent === "1230" && price.getBoundingClientRect().width > 0) result.frame = elapsed();
    });
  }
  try {
    renderLiveDataUpdate();
    await frame();
    if (price.textContent !== "1210" || price.getBoundingClientRect().width <= 0) throw new Error("incorrect starting price");
    fetchApi = async (path, options) => {
      if (!path.startsWith("/api/quotes?")) return original.fetchApi(path, options);
      const params = new URL(path, "https://example.invalid").searchParams;
      const batch = { count: params.get("codes").split(",").length, sent: elapsed() };
      const first = result.batches.push(batch) === 1;
      let payload;
      try {
        payload = await original.fetchApi(path, options);
        batch.ok = payload.ok;
      } catch (error) {
        batch.ok = false;
        throw error;
      } finally {
        batch.received = elapsed();
      }
      if (first && size > 100 && mode === "preview" && payload.ok) {
        const q = payload.quotes.find(row => row.code === stock.code);
        if (q && eligibleAlertQuoteCodes([q]).has(stock.code) && !olderQuote(stock, q)) {
          const copy = structuredClone(stock);
          original.mergeOfficialQuote(copy, q);
          result.preview = elapsed();
          getSelectedStock = () => copy;
          try { renderDetail({ preserveDrafts: true }); } finally { getSelectedStock = original.getSelectedStock; }
          observe();
          if (stock.price !== 1210 || !priceAlertsState.alerts[0].active) throw new Error("preview mutated state");
        }
      }
      return payload;
    };
    mergeOfficialQuote = (target, q) => {
      original.mergeOfficialQuote(target, q);
      if (target === stock && target.price === 1230) result.applied = elapsed();
    };
    checkPriceAlerts = (...args) => {
      const fired = original.checkPriceAlerts(...args);
      result.checks++;
      result.fired += fired;
      if (mode !== "incremental" || !args[1]?.scope || args[1].scope.has("2330")) result.decision = elapsed();
      return fired;
    };
    renderLiveDataUpdate = () => {
      original.renderLiveDataUpdate();
      observe();
    };
    start = performance.now();
    await loadMarketData({ renderNow: false, live: true });
    renderLiveDataUpdate();
    result.complete = elapsed();
    await painted;
    result.error = Boolean(dataState.error);
    result.failedCount = quoteMonitor.failedCount ?? 0;
    result.finalPrice = price.textContent;
    result.history = priceAlertsState.alerts[0].history?.length || 0;
    return result;
  } finally {
    ({ fetchApi, mergeOfficialQuote, checkPriceAlerts, getTrackedQuoteCodes, getSelectedStock, renderLiveDataUpdate } = original);
  }
}

export async function runExperiment({ engine = "chromium", width = 1440, repeats = 20, historical = false } = {}) {
  const fixture = await createBrowserFixture({ scenario: "populated", browserType: engine === "webkit" ? webkit : chromium });
  const { page, context, browser } = fixture;
  try {
    await context.tracing.stop();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    if (historical) {
      const body = execFileSync("git", ["show", "8a29b20:app.js"], { maxBuffer: 3_000_000 });
      await page.route("**/app.js*", route => route.fulfill({ body, contentType: "text/javascript" }));
      await page.reload();
    }
    await page.waitForFunction(() => quoteMonitor.received && !marketDataController && !autoRefreshInFlight);
    await page.evaluate(() => {
      autoRefreshInFlight = true;
      watchLists[1] = new Set(["2330"]);
      state.watchList = "1";
      window.notifyPriceAlert = window.playAlertBeep = window.scheduleAlertSync = window.showToast = () => {};
    });
    await visibleNav(page, "watchlist").click();
    await page.setViewportSize({ width, height: width < 600 ? 844 : 900 });
    await page.locator('#watchRows .stock-row[data-code="2330"] .quote-stock-open').click();
    let scenario;
    await page.route("**/api/quotes?*", async route => {
      const codes = new URL(route.request().url()).searchParams.get("codes").split(",");
      const target = codes.includes("2330");
      const last = codes.includes(String(2998 + scenario.size));
      const { fault, lag } = scenario;
      await delay((fault === "reverse" ? target : last) ? lag : 0);
      if (fault === "failure" && last) {
        await route.fulfill({ status: 503, json: { ok: false, error: "fixture" } });
        return;
      }
      const quotes = codes.filter(code => code !== "2330" || fault !== "missing").map(code => ({
        code, name: code, exchange: "TWSE", previousClose: 1190, price: 1230,
        source: "TWSE MIS", sourceKind: "realtime", priceOrigin: code === "2330" && fault === "fallback" ? "mis-pz" : "mis-z",
        asOf: code === "2330" && fault === "old" ? "2026/09/07 09:58:00" : "2026/09/07 10:00:00",
      }));
      await route.fulfill({ json: { ok: true, sourceKey: "official", quotes, generatedAt: FIXED_NOW } });
    });
    const samples = [];
    for (scenario of plan(repeats, !historical)) {
      const row = { ...scenario, ...await page.evaluate(measure, scenario) };
      try { validate(row); } catch (cause) { throw new Error(JSON.stringify(row), { cause }); }
      samples.push(row);
    }
    assert.deepEqual(errors, []);
    return { node: process.version, platform: process.platform, arch: process.arch, engine, version: browser.version(), width, repeats, summary: summarize(samples), samples };
  } finally {
    await fixture.close();
  }
}
