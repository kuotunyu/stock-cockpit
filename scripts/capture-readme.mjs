// Run from the repository root. All network requests are intercepted, including the simulated broker feed.
/* global window, document, state, sourceState, quoteMonitor, render, openDetailPanel, technicalState, marketDataController */
import { chromium } from "playwright";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importServer } from "../tests/helpers/test-server.mjs";
import { apiResponse } from "../tests/helpers/market-fixtures.mjs";
import { chart, quote, symbols } from "../replay/model.mjs";
import { buildPages } from "./build-pages.mjs";

const today = "2026-12-28", previous = "2026-12-24", comparison = "2026-12-23";
const time = today + "T02:00:00.000Z";
const base = "https://stock.invalid/";
const directory = await mkdtemp(join(tmpdir(), "stock1-gallery-"));
const site = join(directory, "pages");
const browser = await chromium.launch();
const errors = [];
const { mod, mock } = await importServer({ dataDir: directory });

function response(url, method, broker) {
  const { body, status } = apiResponse(url, method, "populated");
  const route = url.pathname.slice(5);
  if (route === "sources") body.sources.broker = { configured: true, available: true, ready: true, message: "合成行情" };
  if (route === "markets") body.markets.tx = { ...body.markets.futures, key: "tx" };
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
    if (/^(index.html|app.js|manifest.json|icon.svg|styles.css|lucide.min.js|portfolio-risk.js|quote-alert-core.js|quote-renderer.js|fonts\/[\w.-]+\.woff2)$/.test(file)) return r.fulfill({ path: file });
    return r.fulfill({ path: join(site, file) });
  });
  const shot = async name => {
    await page.mouse.move(0, 0);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(500);
    await page.waitForSelector("#toastStack .toast", {state:"detached", timeout:12000});
    const text = await page.locator("body").innerText();
    if (!name.startsWith("quote-lab") && !text.includes("12/28")) throw Error("Check capture date: " + name);
    if (name === "mobile-stream" && !(await page.locator("#detailPanel").innerText()).includes("09:59:55")) throw Error("Check broker snapshot");
    console.log(name);
    await page.screenshot({ path: "docs/assets/" + name + ".png", animations: "disabled" });
  };
  const nav = screen => page.locator('.nav-action[data-screen="' + screen + '"]:visible').first().click();
  await page.goto(base + "?screen=overnight");
  await page.waitForFunction(() => quoteMonitor.received && !marketDataController);
  await shot(mobile ? "mobile-overview" : "screen-overnight");
  if (!mobile) for (const screen of ["screener", "strategy", "surveillance"]) {
    await nav(screen);
    if (screen === "surveillance") await page.click("[data-surv-tab=inDisposition]");
    await shot("screen-" + screen);
  }
  await nav("technical");
  await page.fill("#technicalCode", "2330");
  await page.press("#technicalCode", "Enter");
  await page.waitForFunction(() => technicalState.data?.candles?.length && technicalState.data.code === "2330");
  await page.locator("#technicalCode").blur();
  await shot(mobile ? "mobile-chart" : "overview");
  if (!mobile) await shot("screen-technical");
  await nav("watchlist");
  await page.waitForSelector("#watchRows .stock-row");
  await shot(mobile ? "screen-mobile" : "screen-watchlist");
  if (mobile) {
    await page.click("#watchBrief [data-watch-filter=near]");
    await page.click("#watchBrief [data-setting=alerts]");
    await page.waitForSelector("#moreDetail .center-stock");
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
    await page.getByText("1215", { exact: true }).first().waitFor();
    await shot("mobile-stream");
  }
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
} finally {
  mock.restore();
  await browser.close();
  await rm(directory, { recursive: true, force: true });
}
