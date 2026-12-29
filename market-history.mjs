import { fetchJson, fetchJsonWithRetry } from "./upstream-json.mjs";
import { singleFlight } from "./request-scheduler.mjs";
import { loadWithLastGood } from "./market-cache.mjs";
import { average } from "./technical-analysis.mjs";
import { parseNumber } from "./quote-quality.mjs";
import { isValidCompactCalendarDate } from "./verification-calendar.mjs";
import { roundTo } from "./verification-metrics.mjs";
import {
  formatDate, toTaipeiCompactDate, toCompactDate, compactToSlashDate, addMonthsCompact,
  addDaysCompact, compactMonthsBefore
} from "./date-utils.mjs";

// 兩個市場的「漲跌價差」欄在除權息日語意完全不同（2026-07-26 用真實 API 實測 60 檔）：
//   TWSE：整欄被遮成 "X0.00"（X＝除權息，不計算漲跌）→ parseNumber 回 null。實測 28/28 檔皆然，
//         非事件日一律是 "+0.30"／"-1.45" 這種正常數字。所以「close 有值但 change 解析不出來」
//         在上市逐檔歷史裡就是交易所給的除權息日標記，涵蓋全部歷史（本機預告歸檔只從部署後累積）。
//         實測 1140 列裡漏報 0 檔，還額外抓到台積電／鴻海／中華電等歸檔完全沒有的事件。
//         但它只說「有事件」，不說比率——比率要另外查 TWT49U 計算結果表。
//   TPEx：沒有任何標記，change 是相對除權息參考價算的正常數字 → close − change 就是官方參考價
//         （實測 24/32 完全吻合，另 7 檔差在交易所把參考價套了升降單位）。
// addPreviousClose 會把 previousClose 改寫成「前一列的收盤」，等於銷毀上面兩種官方資訊，
// 所以另外保留一份 exchangePreviousClose，它永遠不被覆寫。
export function normalizeTwseHistoryRow(row, code, name) {
  const close = parseNumber(row[6]);
  const change = parseNumber(row[7]);
  const previousClose = close !== null && change !== null ? close - change : null;
  return {
    date: formatDate(row[0]),
    rawDate: row[0],
    code,
    name,
    exchange: "TWSE",
    open: parseNumber(row[3]),
    high: parseNumber(row[4]),
    low: parseNumber(row[5]),
    close,
    previousClose,
    exchangePreviousClose: previousClose,
    // 有收盤價卻沒有漲跌價差＝官方的除權息日標記（上市限定）。
    exchangeCorporateActionMark: close !== null && change === null,
    change,
    volumeShares: parseNumber(row[1]),
    volumeLots: Math.round((parseNumber(row[1]) || 0) / 1000),
    tradeValue: parseNumber(row[2]),
    transactions: parseNumber(row[8]),
    source: "TWSE STOCK_DAY",
  };
}

export function normalizeTpexHistoryRow(row, code, name) {
  const close = parseNumber(row[6]);
  const change = parseNumber(row[7]);
  const previousClose = close !== null && change !== null ? close - change : null;
  const volumeLots = parseNumber(row[1]);
  return {
    date: formatDate(row[0]),
    rawDate: row[0],
    code,
    name,
    exchange: "TPEx",
    open: parseNumber(row[3]),
    high: parseNumber(row[4]),
    low: parseNumber(row[5]),
    close,
    previousClose,
    // 上櫃沒有 X 標記，但 change 是相對參考價算的，所以這個值在除權息日就是官方參考價。
    exchangePreviousClose: previousClose,
    exchangeCorporateActionMark: false,
    change,
    volumeShares: volumeLots !== null ? volumeLots * 1000 : null,
    volumeLots,
    tradeValue: (parseNumber(row[2]) || 0) * 1000,
    transactions: parseNumber(row[8]),
    source: "TPEx tradingStock",
  };
}

// Yahoo 自己回報的分割事件。這是「Yahoo 到底對這檔做了什麼調整」的權威來源——
// 它的 indicators.quote 已經把台股配股當成分割還原過（實測 6944 回 1300:1000＝配股 30%），
// 而我們要把官方座標系的還原因子換算到 Yahoo 座標系時，需要的正是「Yahoo 實際套了多少」，
// 不是「真實的配股率」。用它比用本機歸檔的公告更準，也不需要歸檔剛好有那一筆。
// 2026-07-27 實測：split 時間戳換算成台北日期正好等於除權息日；純現金個股（2002 中鋼）
// 有 events 區塊但沒有 splits 鍵 → 代表「Yahoo 確認沒有做分割調整」，倍數應視為 1。
export function parseYahooSplitFactors(result) {
  const events = result?.events;
  if (!events) return null; // 整個 events 區塊都沒回 → 不能斷言 Yahoo 沒調整
  const byDate = new Map();
  for (const split of Object.values(events.splits || {})) {
    const compact = toCompactDate(new Date(Number(split?.date) * 1000));
    const numerator = parseNumber(split?.numerator);
    const denominator = parseNumber(split?.denominator);
    if (!isValidCompactCalendarDate(compact)) continue;
    if (!Number.isFinite(numerator) || numerator <= 0) continue;
    if (!Number.isFinite(denominator) || denominator <= 0) continue;
    byDate.set(compact, numerator / denominator);
  }
  return byDate;
}

export function normalizeYahooHistoryRows(payload, quote, maxDateCompact) {
  const result = payload?.chart?.result?.[0];
  const timestamps = Array.isArray(result?.timestamp) ? result.timestamp : [];
  const quoteBlock = result?.indicators?.quote?.[0] || {};
  const splitFactors = parseYahooSplitFactors(result);
  const rows = [];
  for (let index = 0; index < timestamps.length; index += 1) {
    const date = new Date(Number(timestamps[index]) * 1000);
    const compact = toCompactDate(date);
    if (maxDateCompact && compact > maxDateCompact) continue;
    const open = parseNumber(quoteBlock.open?.[index]);
    const high = parseNumber(quoteBlock.high?.[index]);
    const low = parseNumber(quoteBlock.low?.[index]);
    const close = parseNumber(quoteBlock.close?.[index]);
    const volumeShares = parseNumber(quoteBlock.volume?.[index]);
    if (![open, high, low, close].every(Number.isFinite)) continue;
    rows.push({
      date: compactToSlashDate(compact),
      rawDate: compact,
      code: quote.code,
      name: quote.name,
      exchange: quote.exchange,
      open,
      high,
      low,
      close,
      previousClose: null,
      // Yahoo 沒有「交易所昨收」這個概念，而且它的原始 OHLC 已經自己把配股當分割還原過
      // （2026-07-26 實測），語意跟官方逐檔歷史不同，不可混用。
      exchangePreviousClose: null,
      exchangeCorporateActionMark: false,
      // Yahoo 對這一天實際套用的分割倍數。有 events 區塊卻沒列這天＝Yahoo 沒調整（倍數 1）；
      // 整個 events 區塊都沒回才是 null（未知），此時不可假設它沒調整。
      yahooSplitFactor: splitFactors ? (splitFactors.get(compact) ?? 1) : null,
      change: null,
      volumeShares,
      volumeLots: volumeShares !== null ? Math.round(volumeShares / 1000) : null,
      tradeValue: null,
      transactions: null,
      source: "Yahoo Finance chart fallback",
    });
  }
  rows.sort((a, b) => toCompactDate(a.date).localeCompare(toCompactDate(b.date)));
  for (let index = 0; index < rows.length; index += 1) {
    const previous = rows[index - 1];
    rows[index].previousClose = previous?.close ?? null;
    rows[index].change = previous ? rows[index].close - previous.close : null;
  }
  return rows;
}

// ===== 大盤 regime（加權指數 vs MA20／MA60）=====
// 兩個選股引擎的「多頭結構」只看個股 MA60，成績單把多頭與空頭母體混成一個（Simpson）。
// 這裡**只做分層、不做濾網**：濾網會改變選股結果、必須升版；分層只是把同一批紀錄拆成兩欄。
// 資料源：TWSE rwd FMTQIK 逐月（OpenAPI 版只回當月，算不到 MA60），與 TWT49U 同族端點。
export const TAIEX_HISTORY_URL = (yyyymm) => `https://www.twse.com.tw/rwd/zh/afterTrading/FMTQIK?date=${yyyymm}01&response=json`;
const TAIEX_HISTORY_MONTHS = 5; // 60 根交易日約 3 個月，多抓兩個月保險
export function parseTaiexMonthlyPayload(payload) {
  if (payload?.stat !== "OK" || !Array.isArray(payload.data)) {
    throw new Error(`加權指數月資料抓取失敗：${payload?.stat || "回應沒有 data"}`);
  }
  return payload.data
    .map((row) => ({
      date: toCompactDate(String(row?.[0] || "")),
      close: parseNumber(String(row?.[4] || "").replace(/,/g, "")),
    }))
    .filter((row) => row.date && Number.isFinite(row.close) && row.close > 0);
}

export function taiexRegime(history, asOf) {
  const rows = (history || []).filter((row) => row?.date && row.date <= asOf && Number.isFinite(row.close));
  if (rows.length < 60) return null;
  const closes = rows.slice(-60).map((row) => row.close);
  const close = closes.at(-1);
  const ma20 = roundTo(average(closes.slice(-20)), 2);
  const ma60 = roundTo(average(closes), 2);
  return { asOf: rows.at(-1).date, close, ma20, ma60, aboveMa20: close > ma20, aboveMa60: close > ma60 };
}

// 同期加權指數：每個已完成觀察日「訊號日收盤 → 觀察日收盤」的指數報酬，日等權平均。
// 成績單的「平均隔日收 +0.3%」旁邊要有「同期大盤 +0.5%」——訊號跑輸大盤時，數字自己會講；
// 兩邊都是價格觀察、不是可成交回測。指數缺哪一天就少算哪一天並回報 missingDays，不用鄰近日補。
export function taiexPeriodBenchmark(history, records) {
  const closes = new Map((history || []).filter((row) => row?.date && Number.isFinite(row.close) && row.close > 0).map((row) => [String(row.date), Number(row.close)]));
  const returns = [];
  const strategyReturns = [];
  for (const record of records || []) {
    const from = closes.get(toCompactDate(record.asOf));
    const to = closes.get(toCompactDate(record.observationDate));
    if (!(from > 0 && to > 0)) continue;
    returns.push((to / from - 1) * 100);
    // 同一批日子、同一段期間（訊號日收盤→觀察日收盤）、同樣日等權、同樣不扣成本：這樣並列才是同口徑。
    if (Number.isFinite(record.avgCloseReturn)) strategyReturns.push(record.avgCloseReturn);
  }
  if (!returns.length) return null;
  return { source: "taiex-close-to-close", basis: "day-equal-weight-gross-close-to-close", days: returns.length, missingDays: (records || []).length - returns.length,
    avgReturn: roundTo(average(returns), 2), strategyAvgReturn: strategyReturns.length ? roundTo(average(strategyReturns), 2) : null };
}

function hasHistoryDate(row) {
  return isValidCompactCalendarDate(toCompactDate(row.date ?? ""));
}

export function createMarketHistory() {
  const historyCache = new Map();
  const historyInFlight = new Map();
  const taiexHistoryCache = { value: null, expiresAt: 0, retryAt: 0, lastError: "", inFlight: null };

  async function fetchStockHistoryMonth(code, exchange, monthCompact, name = "", options = {}) {
    const cacheKey = `${exchange}:${code}:${monthCompact}${options.requireSourceSuccess ? ":verified-source" : ""}`;
    const cached = historyCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      historyCache.delete(cacheKey);
      historyCache.set(cacheKey, cached);
      return cached.value;
    }
    return singleFlight(historyInFlight, cacheKey, async () => {
      let rows;
      if (exchange === "TPEx") {
        const url = `https://www.tpex.org.tw/www/zh-tw/afterTrading/tradingStock?code=${encodeURIComponent(code)}&date=${compactToSlashDate(monthCompact)}&id=&response=json`;
        const payload = await fetchJsonWithRetry(url, {}, 1);
        const table = Array.isArray(payload.tables) ? payload.tables[0] : null;
        if (options.requireSourceSuccess && !Array.isArray(table?.data)) throw new Error("上櫃月歷史回應缺少資料表");
        rows = Array.isArray(table?.data) ? table.data.map((row) => normalizeTpexHistoryRow(row, code, payload.name || name)) : [];
      } else {
        const url = `https://www.twse.com.tw/exchangeReport/STOCK_DAY?date=${monthCompact}&stockNo=${encodeURIComponent(code)}&response=json`;
        const payload = await fetchJsonWithRetry(url, {}, 1);
        // TWSE STOCK_DAY 的已證明空月份（7855 上市前 202607）；不外推至其他端點或所有 total=0 回應。
        const confirmedEmpty = payload?.stat === '很抱歉，沒有符合條件的資料!'
          && payload.total === 0 && !Object.hasOwn(payload, 'data');
        if (options.requireSourceSuccess && !confirmedEmpty
          && (payload?.stat !== "OK" || !Array.isArray(payload.data))) throw new Error("上市月歷史來源未成功");
        rows = Array.isArray(payload.data) ? payload.data.map((row) => normalizeTwseHistoryRow(row, code, name)) : [];
      }

      // 保留原始列供逐筆核對。整月有列卻沒有有效日期，不能當成已確認空月。
      if (options.requireSourceSuccess && rows.length && !rows.some(hasHistoryDate)) {
        throw new Error("月歷史來源含無效日期");
      }

      // 當月資料收盤後會新增今天的 K 棒，快取縮短；過去月份不會再變，可以放久一點。
      const now = Date.now();
      rows = rows.map(row => ({ ...row, observedAt: new Date(now).toISOString() }));
      const isCurrentMonth = String(monthCompact).slice(0, 6) === toTaipeiCompactDate().slice(0, 6);
      for (const [key, entry] of historyCache) if (!entry || entry.expiresAt <= now) historyCache.delete(key);
      historyCache.delete(cacheKey);
      historyCache.set(cacheKey, {
        expiresAt: now + (isCurrentMonth ? 5 : 30) * 60 * 1000,
        value: rows,
      });
      while (historyCache.size > 4096) historyCache.delete(historyCache.keys().next().value);
      return rows;
    });
  }

  async function fetchYahooHistory(quote, dateCompact, range = "2y") {
    const suffix = quote.exchange === "TPEx" ? "TWO" : "TW";
    const symbol = `${quote.code}.${suffix}`;
    // events=div|split：要 Yahoo 一併回報它自己認定的分割與配息事件。分割倍數是把官方還原因子
    // 換算到 Yahoo 座標系的必要輸入（見 parseYahooSplitFactors），少了它，有配股又不在本機
    // 歸檔裡的股票會整檔被判 unresolved 而從板子上消失。
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${encodeURIComponent(range)}&interval=1d&events=div%7Csplit`;
    const payload = await fetchJson(url, {
      headers: {
        "user-agent": "Mozilla/5.0",
      },
    });
    const rows = normalizeYahooHistoryRows(payload, quote, dateCompact);
    if (!rows.length) throw new Error(`Yahoo history payload is empty for ${symbol}`);
    return rows;
  }

  async function getStockHistory(quote, dateCompact, monthsBack = 3, options = {}) {
    const months = [];
    for (let offset = 0; offset > -monthsBack; offset -= 1) {
      months.push(addMonthsCompact(dateCompact, offset));
    }
    // 逐月失敗原本被無聲吞成空陣列，於是「上游限流／逾時」與「這個月本來就沒有這檔的資料」
    // 對呼叫端長得一模一樣。多數呼叫端（畫圖、型態計算）確實只要盡力而為，但驗證推進不行——
    // 它會把我方的抓取失敗當成官方缺 K 寫進 dataGap 並永久停等。想分辨的呼叫端傳一個陣列進來收。
    const failedMonths = [];
    const sourceEvidence = options.sourceEvidence;
    if (sourceEvidence) Object.assign(sourceEvidence, { official: [], fallback: { status: 'not-requested' } });
    const monthRows = await Promise.all(
      months.map((month) => fetchStockHistoryMonth(quote.code, quote.exchange, month, quote.name, { requireSourceSuccess: options.requireSourceSuccess || Boolean(sourceEvidence) })
        .then(rows => {
          sourceEvidence?.official.push({ month, status: rows.length ? 'success' : 'confirmed-empty' });
          return rows;
        })
        .catch((error) => {
          failedMonths.push({ month, message: error?.message || String(error) });
          sourceEvidence?.official.push({ month, status: 'failed', reason: error?.message || String(error) });
          return [];
        }))
    );
    sourceEvidence?.official.sort((a,b) => a.month.localeCompare(b.month));
    if (Array.isArray(options.failedMonths)) options.failedMonths.push(...failedMonths);
    const rows = monthRows
      .flat()
      .filter((row) => hasHistoryDate(row) && row.close !== null && row.open !== null && toCompactDate(row.date) <= dateCompact)
      .sort((a, b) => toCompactDate(a.date).localeCompare(toCompactDate(b.date)));
    // 新鮮度檢查：官方「逐檔月歷史」的當月資料偶爾比 STOCK_DAY_ALL（整體收盤）晚更新，或在大量並發抓取時
    // 被證交所限流而失敗（fetchStockHistoryMonth 失敗會被上層 .catch 吞成空陣列）。這時 rows 雖有上百筆、
    // 最新一筆卻停在數週前——只看筆數會放行這種「過期但筆數足夠」的歷史，用它算出的距中軌/漲跌幅全是過去式
    // （例：瑞昱 5/29 貼中軌、6/15 早已噴出）。所以最後一筆不夠新時，也要視為資料不足、改走外部備援。
    const latestRowDate = rows.length ? toCompactDate(rows[rows.length - 1].date) : "";
    const stale = !latestRowDate || latestRowDate < addDaysCompact(dateCompact, -(options.freshnessDays ?? 5));
    if (options.allowExternalFallback && (rows.length < (options.fallbackMinRows || 60) || stale)) {
      try {
        const fallback = await fetchYahooHistory(quote, dateCompact, options.fallbackRange || "2y");
        if (sourceEvidence) sourceEvidence.fallback = { status: fallback.length ? 'success' : 'confirmed-empty' };
        return fallback;
      } catch (error) {
        if (sourceEvidence) sourceEvidence.fallback = { status: 'failed', reason: error?.message || String(error) };
        return rows;
      }
    }
    return rows;
  }

  async function getTaiexHistory() {
    return loadWithLastGood(taiexHistoryCache, {
      ttlMs: 24 * 60 * 60 * 1000,
      retryMs: 30 * 60 * 1000,
      load: async () => {
        const today = toTaipeiCompactDate();
        const rows = [];
        for (let back = TAIEX_HISTORY_MONTHS - 1; back >= 0; back -= 1) {
          const month = compactMonthsBefore(today, back).slice(0, 6);
          rows.push(...parseTaiexMonthlyPayload(await fetchJson(TAIEX_HISTORY_URL(month))));
        }
        const byDate = new Map(rows.map((row) => [row.date, row]));
        return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
      },
    });
  }

  async function getCurrentRegime(asOf) {
    try {
      const result = await getTaiexHistory();
      return taiexRegime(result.value, toCompactDate(asOf) || toTaipeiCompactDate());
    } catch {
      return null;
    }
  }

  function resetHistoryCacheForTest() {
    historyCache.clear();
    historyInFlight.clear();
  }

  return {
    fetchStockHistoryMonth, fetchYahooHistory, getStockHistory, getTaiexHistory, getCurrentRegime,
    resetHistoryCacheForTest
  };
}
