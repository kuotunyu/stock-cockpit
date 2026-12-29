// Run from the repository root. All network requests are intercepted, including the simulated broker feed.
/* global window, document, state, sourceState, quoteMonitor, render, openDetailPanel, technicalState, marketDataController, loadMarketData */
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importServer } from "../tests/helpers/test-server.mjs";
import { apiResponse } from "../tests/helpers/market-fixtures.mjs";
import { portfolioSample } from "../tests/helpers/portfolio-sample.mjs";
import { chart, quote, symbols } from "../replay/model.mjs";
import { buildPages } from "./build-pages.mjs";

const today = "2026-12-28", previous = "2026-12-24", comparison = "2026-12-23";
const time = today + "T02:00:00.000Z";
const base = "https://stock.invalid/";
const directory = await mkdtemp(join(tmpdir(), "stock1-gallery-"));
const site = join(directory, "pages");
const browser = await chromium.launch();
const errors = [];
const gallery = new Map();

// Validate the data the README describes before replacing any published images.
async function verifyScreen(page, name) {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), name);
  if (name.startsWith("quote-lab")) {
    assert.equal(await page.locator("#quotes > .quote[data-code]").count(), 1000);
    assert.equal(await page.locator("#movedCount").innerText(), "111");
    return;
  }
  const text = await page.locator("body").innerText();
  assert.ok(text.includes(today.slice(5).replace("-", "/")), name + " has a stale clock");
  if (["overview", "mobile-chart", "screen-technical"].includes(name)) {
    assert.ok(await page.locator("#technicalChart").isVisible());
    const last = await page.evaluate(() => technicalState.data.candles.at(-1));
    assert.equal(last.date, previous.replaceAll("-", "/"));
    assert.equal(last.close, 1190);
    assert.equal(await page.locator("#candleCompare").getAttribute("aria-pressed"), String(name === "screen-technical"));
    if (name === "screen-technical") {
      assert.match(await page.innerText("#comparisonBasis"), /相隔 11 根/);
      assert.equal(await page.locator(".candle-span:visible").count(), 2);
    }
  }
  if (name === "mobile-zoom") {
    assert.equal(await page.innerText(".zoom-readout-date"), previous.replaceAll("-", "/"));
    assert.equal(await page.locator('[data-zoom-step="lock"]').getAttribute("aria-pressed"), "true");
    assert.equal(await page.locator("#zoomOhlc tbody tr").count(), 30);
  }
  if (name === "screen-mobile" || name === "screen-watchlist") {
    assert.equal(await page.locator("#watchDensity").getAttribute("aria-pressed"), "true");
    assert.ok(await page.locator("#watchRows .watch-trace").first().isVisible());
    assert.match(await page.locator("#watchScope").innerText(), /8\/8/);
  }
  if (name === "mobile-detail" || name === "screen-watchlist") {
    assert.ok(await page.locator("#detailPulse").isVisible());
    assert.equal(await page.locator("#pulseVolume").innerText(), "83.1%");
    assert.equal(await page.locator("#detailGap").innerText(), "距高 5");
  }
  if (name.endsWith("-portfolio") || name.endsWith("-ledger")) {
    assert.doesNotMatch(text,/browser fixture|計畫未載入/);
    assert.equal(await page.locator(".mix-key:visible > span").count(),5);
    assert.equal(await page.locator(".book-expenses b").last().innerText(),"383");
  }
  if (name === "mobile-stream") {
    assert.match(await page.locator("#detailPanel").innerText(), /09:59:55/);
    assert.equal(await page.locator("#detailPrice").innerText(), "1210");
    assert.equal(await page.locator("#streamPrice").innerText(), "1215");
    assert.match(await page.locator("#streamTime").innerText(), /10:00:00/);
  }
}
const { mod, mock } = await importServer({ dataDir: directory });

function response(url, method, broker) {
  if (url.pathname === "/api/trade-plans") return { json: { ok:true, rev:1, schemaVersion:1, plans:[
    { planId:"sample-plan", code:"2330", exchange:"TWSE", strategy:"swing", status:"active", quantity:100, stopPrice:1100, entryPrice:1150, expiresOn:"2026-12-31", reason:"合成示範", initial:null, revisions:[] }
  ] } };
  const { body, status } = apiResponse(url, method, "populated");
  const route = url.pathname.slice(5);
  if (route === "sources") body.sources.broker = { configured: true, available: true, ready: true, message: "合成行情" };
  if (route === "markets") body.markets.tx = { ...body.markets.futures, key: "tx" };
  if (route === "trades") Object.assign(body,portfolioSample());
  if (route === "auth/me") body.user.displayName = "看盤示範";
  if (route === "watchlists") body.lists[1] = symbols.slice(0, 8).map(s => s.code);
  if (route === "alerts") body.alerts = [
    { id: "a", code: "2330", op: ">=", price: 1220, active: true },
    { id: "b", code: "2317", op: "<=", price: 190, active: true },
    { id: "c", code: "2454", op: ">=", price: 1400, active: false, triggeredAt: today + "T01:50:00Z" }
  ].map(a => ({ ...a, createdAt: today + "T01:00:00Z" }));
  if (route === "quotes") {
    if (broker) body.sourceKey = "broker";
    body.quotes = body.quotes.map(q => {
      const symbol = symbols.find(s => s.code === q.code);
      const sample = symbol ? { ...quote(symbol, 3580), asOf: time } : q;
      if (broker) Object.assign(sample, { sourceKind: "broker-realtime", source: "富邦", priceOrigin: "broker-last",
        asOf: today + "T01:59:55.000Z" });
      return sample;
    });
  }
  if (route === "technical-analysis") {
    const symbol = symbols.find(s => s.code === url.searchParams.get("code")) || symbols[0];
    const data = chart(symbol, "day");
    const day = new Date(previous + "T00:00:00Z");
    for (const bar of [...data.candles].reverse()) {
      bar.date = day.toISOString().slice(0, 10).replaceAll("-", "/");
      do { day.setUTCDate(day.getUTCDate() - 1); } while ([0, 6].includes(day.getUTCDay()));
    }
    const bars = data.candles;
    const short = mod.movingAverageSeries(bars, "close", 5), mid = mod.movingAverageSeries(bars, "close", 20);
    const macd = mod.computeMacd(bars, 8, 17, 9), swings = mod.findSwingPoints(bars, 2);
    const support = mod.buildTrendLine(swings.lows, "support", bars.length - 1);
    const resistance = mod.buildTrendLine(swings.highs, "resistance", bars.length - 1);
    bars.forEach((bar, i) => Object.assign(bar, { maShort: short[i], maMid: mid[i], macd: macd[i] }));
    data.trendLines = { support, resistance };
    data.signals = mod.buildTechnicalSignals(bars, macd, short, mid, swings, support, resistance);
    return { json: data };
  }
  return { status: status || 200, contentType: "application/json",
    body: JSON.stringify(body).replaceAll("2026-09-07", today).replaceAll("2026-09-04", previous)
      .replaceAll("2026-09-03", comparison).replaceAll("20260904", previous.replaceAll("-", ""))
      .replaceAll("2026/09/01", "2026/12/21").replaceAll("2026/09/10", "2026/12/31")
      .replaceAll("台灣高效能運算系統整合股份有限公司", "羅麗芬-KY")
      .replaceAll("環球晶圓先進材料科技股份有限公司", "環球晶").replaceAll("固定 fixture", "合成行情") };
}

async function capture(mobile) {
  const viewport = mobile ? { width: 430, height: 932 } : { width: 1440, height: 1030 };
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1.5, locale: "zh-TW",
    timezoneId: "Asia/Taipei", serviceWorkers: "block", reducedMotion: "reduce", hasTouch: mobile });
  page.setDefaultTimeout(8000);
  page.on("pageerror", e => errors.push(e.message));
  await page.clock.setFixedTime(new Date(time));
  await page.addInitScript(date => {
    window.localStorage.setItem("stock1-selected-code-v1", JSON.stringify({ date, code: "2330" }));
  }, today);
  let broker = false;
  await page.route("**/*", async r => {
    const url = new URL(r.request().url());
    if (url.origin !== new URL(base).origin) return r.abort();
    if (url.pathname.startsWith("/api/")) return r.fulfill(response(url, r.request().method(), broker));
    const file = url.pathname.slice(1) || "index.html";
    if (/^(index.html|app.js|manifest.json|icon.svg|styles.css|appearance.css|appearance.js|lucide.min.js|portfolio-risk.js|quote-alert-core.js|quote-renderer.js|fonts\/[\w.-]+\.woff2)$/.test(file)) return r.fulfill({ path: file });
    return r.fulfill({ path: join(site, file) });
  });
  const shot = async name => {
    await page.mouse.move(0, 0);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(500);
    await page.waitForSelector("#toastStack .toast", {state:"detached", timeout:12000});
    await verifyScreen(page, name);
    gallery.set(name, await page.screenshot({ animations: "disabled" }));
    console.log(name);
  };
  const nav = screen => page.locator('.nav-action[data-screen="' + screen + '"]:visible').first().click();
  await page.goto(base + "?screen=overnight");
  await page.waitForFunction(() => quoteMonitor.received && !marketDataController);
  await shot(mobile ? "mobile-overview" : "screen-overnight");
  async function capturePulse() {
    await page.click("#marketPulse summary");
    await page.locator("#poolLeaders button").first().waitFor();
    await page.locator("#poolGroups div").first().waitFor();
    await shot(mobile ? "mobile-pulse" : "screen-pulse");
    await page.click("#marketPulse summary");
  }
  if (mobile) {
    await nav("strategy");
    await page.locator(".radar-row").first().waitFor();
    await shot("mobile-strategy");
    await nav("more");
    await page.click("[data-go-screen=screener]");
    await capturePulse();
  }
  if (!mobile) for (const screen of ["screener", "strategy", "surveillance"]) {
    await nav(screen);
    if (screen === "surveillance") await page.click("[data-surv-tab=inDisposition]");
    await shot("screen-" + screen);
    if (screen === "screener") await capturePulse();
  }
  await nav("technical");
  await page.fill("#technicalCode", "2330");
  await page.press("#technicalCode", "Enter");
  await page.waitForFunction(() => technicalState.data?.candles?.length && technicalState.data.code === "2330");
  await page.locator("#technicalCode").blur();
  await shot(mobile ? "mobile-chart" : "overview");
  if (mobile) {
    await page.evaluate(() => window.localStorage.setItem("stock1.zoomHelpSeen.v1", "1"));
    await page.selectOption("#candleRange", "30");
    await page.tap("#technicalZoomOpen");
    await page.waitForSelector("#zoomChartReadout");
    await page.tap('[data-zoom-step="lock"]');
    await shot("mobile-zoom");
    await page.tap("#zoomChartClose");
  } else {
    await page.click("#candleCompare");
    for (let i = 0; i < 11; i++) await page.click('[data-candle-step="-1"]');
    await shot("screen-technical");
    await page.click("#candleCompare");
  }
  await nav("watchlist");
  await page.waitForSelector("#watchRows .stock-row");
  await shot(mobile ? "screen-mobile" : "screen-watchlist");
  if (mobile) {
    await page.tap('#watchRows [data-code="2330"] .quote-stock-open');
    await page.locator("#pulseGauge").waitFor();
    await shot("mobile-detail");
    await page.tap("#detailClose");
    await page.waitForSelector("#detailPanel.is-open", { state: "detached" });
    await page.click("#watchBrief [data-watch-filter=near]");
    await page.click("#watchBrief [data-setting=alerts]");
    await page.waitForSelector("#moreDetail .center-stock");
    await page.evaluate(() => loadMarketData());
    await page.waitForSelector("#alertCenterList .alert-monitor.is-ok");
    await shot("mobile-alerts");
    broker = true;
    await page.goto(base + "?screen=watchlist");
    await page.waitForFunction(() => quoteMonitor.received && !marketDataController);
    await page.evaluate(() => {
      window.EventSource = class {
        constructor() { window.feed = this; }
        close() {}
      };
      state.selectedCode = "2330";
      sourceState.selected = quoteMonitor.source = "broker";
      render();
      openDetailPanel();
    });
    await page.click("#streamToggle");
    await page.evaluate(() => {
      for (const kind of ["ready", "trade"]) window.feed.onmessage({
        data: JSON.stringify({ kind, code: "2330", price: 1215, size: 2, time: Date.now() * 1000 })
      });
    });
    await page.locator("#streamPrice").filter({ hasText: /^1215$/ }).waitFor();
    await shot("mobile-stream");
  }
  broker = false;
  await page.goto(base + "?screen=watchlist");
  await page.waitForFunction(() => quoteMonitor.received && !marketDataController);
  await page.click("[data-watch-list=hold]");
  await page.waitForSelector(".portfolio-mix");
  await shot(mobile ? "mobile-portfolio" : "screen-portfolio");
  await page.click('[data-book-jump="ledger"]');
  await shot(mobile ? "mobile-ledger" : "screen-ledger");
  await page.setViewportSize(mobile ? viewport : { width: 1160, height: 704 });
  await page.goto(base + "lab.html");
  await page.waitForSelector('#results[data-source="report"]');
  await shot(mobile ? "quote-lab-mobile" : "quote-lab");
  await page.close();
}
try {
  await buildPages(site);
  await capture(false);
  await capture(true);
  if (errors.length) throw new Error(errors.join("\n"));
  assert.equal(gallery.size, 23);
  for (const [name, png] of gallery) {
    if (process.argv.includes("--alerts-only") && name !== "mobile-alerts") continue;
    await writeFile(join("docs/assets", name + ".png"), png);
  }
} finally {
  mock.restore();
  await browser.close();
  await rm(directory, { recursive: true, force: true });
}
