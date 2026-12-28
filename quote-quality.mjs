import { roundTo } from "./verification-metrics.mjs";
import { isValidCompactCalendarDate } from "./verification-calendar.mjs";
import { formatDate, toTaipeiTime, toCompactDate, compactToIsoDate } from "./date-utils.mjs";

export const SECURITY_CODE_PATTERN = /^[0-9A-Z]{4,6}$/;

export function cleanCode(value) {
  return String(value || "")
    .trim()
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, "");
}

export function parseNumber(value) {
  if (value === undefined || value === null) return null;
  const text = String(value).replace(/,/g, "").trim();
  if (!text || text === "-" || text === "--") return null;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : null;
}

// 行情價格不可能是 0 或負數。部分 MIS 欄位（實例：7782 的 oz="0.0000"）
// 會用 0 表示沒有試撮／參考價；若沿用一般 parseNumber，會被誤算成 -100%。
// 數量欄位仍可合法為 0，因此只在價格邊界使用這個 helper。
export function parsePositivePrice(value) {
  const parsed = parseNumber(value);
  return parsed !== null && parsed > 0 ? parsed : null;
}

export function pct(numerator, denominator) {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator === 0) return null;
  return (numerator / denominator) * 100;
}

export function isOrdinaryStock(quote) {
  if (!quote || !/^\d{4}$/.test(quote.code)) return false;
  // 00 開頭的四碼是 ETF（0050、0056 等），不屬於普通股母體。
  // 特別股（2002A 之類帶字母）與權證（六碼）本來就過不了四碼檢查，
  // 不能用名稱關鍵字「特」排除——會誤殺特力、邦特這種正常公司。
  if (quote.code.startsWith("00")) return false;
  const name = String(quote.name || "");
  const excluded = ["ETF", "ETN", "債", "權證", "購", "售", "牛", "熊", "DR", "受益", "指數"];
  return !excluded.some((token) => name.includes(token));
}

// 整批收盤檔在除權息日把「漲跌」欄設成 "0.0000"——那是一個**可以正常解析的零**，不是遮罩。
// 於是 previousClose 被算成「今天的收盤」、漲跌變成 0.00%，看起來就像一個正常的平盤日。
// 2026-07-27 實測 07/24 除息的六檔：畫面全部顯示 0.00%／中性灰，實際相對官方參考價
// 是 +1.06%（中鋼）到 -2.68%（榮星）。台股慣例是除權息日的漲跌以**除權息參考價**為基準
// （交易所與券商都這樣報），所以 0.00% 不只是不精確，是錯的。
// 連帶影響：preselectQuotes 的 momentumValue = |changePct| × log10(量) 變成 0 → 排序墊底
// → 除權息當天的股票實質上進不了隔日沖候選池。
//
// 這與專案早就記錄過的「MIS 的 0.0000 是無成交哨兵」是同一類陷阱，只是沒人檢查過這個欄位。
//
// **一定要靠官方事件表判斷，不能看到 0 就當事件**：真正的平盤日同樣回 "0.0000"。
// 查不到官方參考價時維持原值（並由掃描端的降級揭露負責告知）。
export function applyCorporateActionQuoteBaseline(quote, corporateActionResultFor) {
  if (!quote || quote.change !== 0) return quote;
  const price = Number(quote.price);
  if (!Number.isFinite(price) || price <= 0) return quote;
  const item = corporateActionResultFor(quote.code, quote.rawDate || quote.asOf);
  if (!item) return quote;
  const previousClose = item.referencePrice;
  if (!Number.isFinite(previousClose) || previousClose <= 0) return quote;
  const change = price - previousClose;
  return {
    ...quote,
    previousClose,
    change,
    changePct: (change / previousClose) * 100,
    // 讓下游（UI／揭露）知道這個漲跌是相對除權息參考價算的，不是相對前一日收盤。
    corporateActionBaseline: true,
  };
}

export function normalizeDailyTwse(row) {
  const close = parsePositivePrice(row.ClosingPrice);
  const shares = parseNumber(row.TradeVolume);
  const change = parseNumber(row.Change);
  const previousCloseCandidate = close !== null && change !== null ? close - change : null;
  const previousClose = previousCloseCandidate > 0 ? previousCloseCandidate : null;
  return {
    code: cleanCode(row.Code),
    name: row.Name,
    exchange: "TWSE",
    source: "TWSE OpenAPI",
    sourceKind: "daily-close",
    priceOrigin: "daily-close",
    asOf: formatDate(row.Date),
    price: close,
    previousClose,
    open: parsePositivePrice(row.OpeningPrice),
    high: parsePositivePrice(row.HighestPrice),
    low: parsePositivePrice(row.LowestPrice),
    change,
    changePct: close !== null && previousClose ? (change / previousClose) * 100 : null,
    unitLots: null,
    volumeLots: shares === null ? null : Math.round(shares / 1000),
    // 官方整批收盤本來就有成交金額，只是以前沒解析 → 補當日 K 時 tradeValue 恆為 null，
    // 導致每一檔（含成交數百億的權值股）都被 buildRiskTags 標成「低流動性」。
    tradeValue: parseNumber(row.TradeValue),
    transactions: parseNumber(row.Transaction),
    rawDate: row.Date,
  };
}

export function normalizeDailyTpex(row) {
  const close = parsePositivePrice(row.Close);
  const shares = parseNumber(row.TradingShares);
  const change = parseNumber(row.Change);
  const previousCloseCandidate = close !== null && change !== null ? close - change : null;
  const previousClose = previousCloseCandidate > 0 ? previousCloseCandidate : null;
  return {
    code: cleanCode(row.SecuritiesCompanyCode),
    name: row.CompanyName,
    exchange: "TPEx",
    source: "TPEx OpenAPI",
    sourceKind: "daily-close",
    priceOrigin: "daily-close",
    asOf: formatDate(row.Date),
    price: close,
    previousClose,
    open: parsePositivePrice(row.Open),
    high: parsePositivePrice(row.High),
    low: parsePositivePrice(row.Low),
    change,
    changePct: close !== null && previousClose ? (change / previousClose) * 100 : null,
    unitLots: null,
    volumeLots: shares === null ? null : Math.round(shares / 1000),
    tradeValue: parseNumber(row.TransactionAmount), // 同上：上櫃側的成交金額欄位
    transactions: parseNumber(row.TransactionNumber),
    rawDate: row.Date,
  };
}

export function normalizeMisQuote(row, fallback) {
  const misDate = row.d || row["^"] || "";
  const day = toCompactDate(misDate);
  const sameDay = isValidCompactCalendarDate(day)
    && day === toCompactDate(fallback?.rawDate || fallback?.asOf || "");
  const daily = sameDay ? fallback : null;
  // z＝最新成交價、pz/oz＝試撮/參考價。三者皆無代表「目前沒有即時成交價」，
  // 這時只能退回用官方收盤價(fallback.price)當顯示值——但那不是真的現價，也不該算成「0% 平盤」。
  // 標記 priceStale，前端才能誠實顯示「暫無即時成交（顯示收盤價）」而非綠/紅/灰的假漲跌。
  const field = ["z", "pz", "oz"].find(key => parsePositivePrice(row[key]) !== null);
  const livePrice = field ? parsePositivePrice(row[field]) : null;
  const fallbackPrice = parsePositivePrice(fallback?.price);
  const price = livePrice ?? fallbackPrice;
  const priceStale = livePrice == null && fallbackPrice !== null;
  const previousClose = parsePositivePrice(row.y) ?? parsePositivePrice(daily?.previousClose);
  const change = price !== null && previousClose !== null ? price - previousClose : null;
  const exchange = row.ex === "otc" ? "TPEx" : "TWSE";
  const date = formatDate(misDate);
  const time = row.t || row.ot || row["%"] || "";
  const misOpen = parsePositivePrice(row.o);
  const misHigh = parsePositivePrice(row.h);
  const misLow = parsePositivePrice(row.l);
  const officialIntraday = date && [misOpen, misHigh, misLow].every(Number.isFinite)
    ? { date, open: misOpen, high: misHigh, low: misLow, current: field === "z" ? livePrice : null }
    : null;
  // 退回整批收盤時保留其來源和時間，即使同日也不能套用本輪 MIS 的時分。
  if (priceStale) {
    return { ...fallback, priceOrigin: "daily-close", priceStale: true, officialIntraday };
  }
  return {
    code: cleanCode(row.c || fallback?.code),
    name: row.n || fallback?.name || "",
    exchange,
    source: "TWSE MIS",
    sourceKind: "realtime",
    priceOrigin: field ? `mis-${field}` : "missing",
    corporateActionBaseline: Boolean(daily?.corporateActionBaseline && previousClose === daily.previousClose),
    asOf: `${date}${time ? ` ${time}` : ""}`.trim(),
    price,
    priceStale,
    previousClose,
    open: misOpen ?? parsePositivePrice(daily?.open),
    high: misHigh ?? parsePositivePrice(daily?.high),
    low: misLow ?? parsePositivePrice(daily?.low),
    change,
    changePct: change !== null && previousClose ? (change / previousClose) * 100 : null,
    unitLots: parseNumber(row.s),
    volumeLots: parseNumber(row.v) ?? daily?.volumeLots ?? null,
    transactions: daily?.transactions ?? null,
    rawDate: misDate,
    officialIntraday,
  };
}

export function formatFubonTime(value) {
  const text = String(value || "").replace(/\D/g, "");
  if (!text) return "";
  if (text.length >= 10) {
    const numeric = Number(text);
    const epochMs = text.length >= 16 ? numeric / 1000 : text.length >= 13 ? numeric : numeric * 1000;
    return toTaipeiTime(epochMs);
  }
  const padded = text.padStart(6, "0");
  const hh = padded.slice(0, 2);
  const mm = padded.slice(2, 4);
  const ss = padded.slice(4, 6);
  return `${hh}:${mm}:${ss}`;
}

export function normalizeFubonQuote(row, fallback) {
  const last = parsePositivePrice(row.lastPrice);
  const brokerPrice = last ?? parsePositivePrice(row.closePrice);
  const fallbackPrice = parsePositivePrice(fallback?.price);
  const usesFallback = brokerPrice === null && fallbackPrice !== null;
  const price = brokerPrice ?? fallbackPrice;
  // 有券商價時，只能使用同筆的漲跌與量，官方備援可能屬於另一個交易日。
  const reportedChange = parseNumber(row.change);
  const brokerPrevious = parsePositivePrice(row.previousClose);
  const change = brokerPrice !== null ? reportedChange ?? (brokerPrevious ? brokerPrice - brokerPrevious : null) : fallback?.change ?? null;
  const previousClose = brokerPrice !== null
    ? brokerPrevious ?? (change !== null ? parsePositivePrice(brokerPrice - change) : null)
    : parsePositivePrice(fallback?.previousClose);
  const exchange = row.exchange === "OTC" || row.market === "OTC" ? "TPEx" : "TWSE";
  const tradeVolume = parseNumber(row.total?.tradeVolume ?? row.tradeVolume);
  // 富邦 market-data 的 tradeVolume 單位是張；不可用數值大小猜股/張，否則 100000→100000、100001→100 會斷崖。
  const volumeLots = brokerPrice !== null ? tradeVolume : fallback?.volumeLots ?? null;
  const date = formatDate(brokerPrice !== null ? row.date : fallback?.rawDate);
  const time = brokerPrice !== null ? formatFubonTime(row.lastUpdated || row.closeTime || row.total?.time) : "";
  return {
    code: cleanCode(row.symbol || fallback?.code),
    name: row.name || fallback?.name || "",
    exchange,
    source: brokerPrice !== null ? "Fubon Neo market data" : fallback?.source || "Official daily close fallback",
    sourceKind: brokerPrice !== null ? "broker-realtime" : fallback?.sourceKind || "daily-close",
    priceOrigin: brokerPrice !== null ? (last !== null ? "broker-last" : "broker-close") : usesFallback ? fallback.priceOrigin || "daily-close" : "missing",
    corporateActionBaseline: Boolean(usesFallback && fallback.corporateActionBaseline),
    asOf: brokerPrice !== null ? `${date}${time ? ` ${time}` : ""}`.trim() : fallback?.asOf || date,
    price,
    priceStale: brokerPrice !== null ? false : usesFallback ? fallback?.priceStale ?? true : false,
    previousClose,
    open: brokerPrice !== null ? parsePositivePrice(row.openPrice) : parsePositivePrice(fallback?.open),
    high: brokerPrice !== null ? parsePositivePrice(row.highPrice) : parsePositivePrice(fallback?.high),
    low: brokerPrice !== null ? parsePositivePrice(row.lowPrice) : parsePositivePrice(fallback?.low),
    change,
    changePct: brokerPrice !== null ? parseNumber(row.changePercent) ?? (change !== null && previousClose ? (change / previousClose) * 100 : null) : fallback?.changePct ?? null,
    unitLots: brokerPrice !== null ? parseNumber(row.lastSize) : fallback?.unitLots ?? null,
    volumeLots,
    transactions: brokerPrice !== null ? parseNumber(row.total?.transaction) : fallback?.transactions ?? null,
    rawDate: brokerPrice !== null ? row.date : fallback?.rawDate,
  };
}

// 時間不完整回 null，不拿收到時間代替報價時間。
export function misRowTime(row) {
  const day = toCompactDate(row?.d || row?.["^"] || "");
  const time = String(row?.t || row?.ot || row?.["%"] || "");
  if (!isValidCompactCalendarDate(day) || !/^\d{2}:\d{2}:\d{2}$/.test(time)) return null;
  const at = Date.parse(`${compactToIsoDate(day)}T${time}+08:00`);
  return Number.isFinite(at) ? at : null;
}

// 呼叫端先確認 Yahoo 成交屬於今日且比保留成交新。
export function normalizeYahooQuote(y, row, ref) {
  const todayClose = toCompactDate(ref?.rawDate || ref?.asOf || "") === y.rawDate ? ref : null;
  const base = row && toCompactDate(row.d || row["^"] || "") === y.rawDate
    ? normalizeMisQuote(row, todayClose)
    : ref || {};
  // base 可能是「前一交易日」的整批收盤（盤中 STOCK_DAY_ALL 還沒推進，且 MIS 這輪沒回這檔）。
  // 那份 previousClose 是「前前一個交易日」的收盤，拿來配今天的 Yahoo 價會把漲跌算成兩天份。
  const baseDate = toCompactDate(base.rawDate || base.asOf || "");
  const baseIsSameDay = Boolean(baseDate) && baseDate === y.rawDate;
  // previousClose 是價格欄位，必須走 parsePositivePrice：base.previousClose 合法為 null
  //（官方整批列的 Change 是 "--"、或 MIS 沒有 y 值時），Number(null)===0 是有限值，
  // 舊寫法會挑到 0 而讓 change 變成「整個股價」，changePct 又因為 0 falsy 靜靜變 null。
  const previousClose = (baseIsSameDay ? parsePositivePrice(base.previousClose) : null)
    ?? y.previousClose ?? null;
  const change = previousClose != null ? roundTo(y.price - previousClose) : null;
  // 量能欄位同理：不同交易日的量不能冠上今天的日期。Yahoo chart meta 沒有可用成交量，只能標未知。
  const staleVolumeFields = baseIsSameDay
    ? {}
    : { volumeLots: null, transactions: null, unitLots: null, turnoverPct: null };
  const sameDayIntraday = Boolean(base.officialIntraday)
    && toCompactDate(base.officialIntraday.date) === y.rawDate;
  return {
    ...base,
    name: base.name || ref?.name || "",
    source: "Yahoo Finance 即時",
    sourceKind: "realtime",
    priceOrigin: "yahoo",
    corporateActionBaseline: Boolean(baseIsSameDay && base.corporateActionBaseline),
    asOf: y.asOf,
    rawDate: y.rawDate,
    price: y.price,
    priceStale: false,
    previousClose,
    change,
    changePct: change != null && previousClose ? roundTo((change / previousClose) * 100) : null,
    open: sameDayIntraday ? base.officialIntraday.open : y.open,
    high: sameDayIntraday ? base.officialIntraday.high : y.high,
    low: sameDayIntraday ? base.officialIntraday.low : y.low,
    ...staleVolumeFields,
  };
}
