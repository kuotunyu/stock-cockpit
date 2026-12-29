import { fetchJson } from "./upstream-json.mjs";
import { loadWithLastGood } from "./market-cache.mjs";
import { unique, isCalendarOpenOverride, isValidCompactCalendarDate } from "./verification-calendar.mjs";
import { toTaipeiCompactDate, toCompactDate, compactToIsoDate, addDaysCompact } from "./date-utils.mjs";

// 缺欄不能傳 undefined 給 toCompactDate，否則會把今天當成官方證據。
function evidenceDate(value) {
  const day = toCompactDate(value ?? "");
  return isValidCompactCalendarDate(day) ? day : "";
}

export function buildStockMarketCalendarStatus(evidence, dateCompact = toTaipeiCompactDate()) {
  const day = evidenceDate(dateCompact);
  if (!day) return null;
  const tradingDays = unique((evidence?.tradingDays || []).map(evidenceDate).filter(Boolean));
  const holidayRows = evidence?.holidayRows || [];
  const explicitTradingDay = tradingDays.includes(day);
  const holiday = holidayRows.find((row) => evidenceDate(row?.date) === day && !isCalendarOpenOverride(row));
  const openOverride = holidayRows.find((row) => evidenceDate(row?.date) === day && isCalendarOpenOverride(row));
  const holidaysUsable = ["fresh", "stale"].includes(evidence?.sources?.holidays?.status);
  const date = new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(4, 6)) - 1, Number(day.slice(6, 8))));
  const weekend = date.getUTCDay() === 0 || date.getUTCDay() === 6;
  let stockTradingDay = null;
  let confidence = "unknown";
  if (explicitTradingDay || openOverride) {
    stockTradingDay = true;
    confidence = explicitTradingDay ? "actual-session" : "calendar-open-override";
  } else if (holiday) {
    stockTradingDay = false;
    confidence = "official-holiday";
  } else if (holidaysUsable && holidayCalendarCoversYear(holidayRows, day)) {
    // 只有在這份表確實講到那一年時，「不在表裡」才等於「有開盤」。
    // 涵蓋範圍外會自然掉到下面的 weekend-fallback（週末→休市）或維持 unknown（平日→不知道），
    // 兩者都比用 official-schedule 講一句錯話好。
    stockTradingDay = isScheduledTradingDate(day, holidayRows);
    confidence = "official-schedule";
  } else if (weekend) {
    stockTradingDay = false;
    confidence = "weekend-fallback";
  }
  return {
    date: compactToIsoDate(day),
    stockTradingDay,
    holidayName: holiday?.name || holiday?.description || "",
    confidence,
    degraded: Boolean(evidence?.degraded),
  };
}

const TRADING_CALENDAR_SOURCES = {
  sessions: {
    label: "證交所實際交易日",
    url: "https://openapi.twse.com.tw/v1/exchangeReport/FMTQIK",
    ttlMs: 5 * 60 * 1000,
    retryMs: 60 * 1000,
  },
  holidays: {
    label: "證交所開休市表",
    url: "https://openapi.twse.com.tw/v1/holidaySchedule/holidaySchedule",
    ttlMs: 24 * 60 * 60 * 1000,
    retryMs: 5 * 60 * 1000,
  },
};
export function parseTradingCalendarSource(key, rows) {
  const source = TRADING_CALENDAR_SOURCES[key];
  if (!Array.isArray(rows) || !rows.length) throw new Error(`${source.label}回傳空資料`);
  if (key === "sessions") {
    const tradingDays = unique(rows.map((row) => evidenceDate(row?.Date)).filter(Boolean)).sort();
    if (!tradingDays.length) throw new Error(`${source.label}沒有有效日期`);
    return { tradingDays, rows: [], fetchedAt: new Date().toISOString() };
  }
  // 缺一筆休市日就可能把休市推成開盤，交由上層沿用上次完整資料。
  const holidayRows = rows
    .map((row) => ({
      date: evidenceDate(row?.Date),
      name: String(row?.Name || "").trim(),
      description: String(row?.Description || "").trim(),
    }))
    .filter((row) => row.date);
  if (holidayRows.length !== rows.length) throw new Error(`${source.label}含無效日期`);
  return { tradingDays: [], rows: holidayRows, fetchedAt: new Date().toISOString() };
}

// `isScheduledTradingDate` 的判準是「不在休市表裡且不是週末 ＝ 有開盤」，但**沒有人檢查
// 這份表涵不涵蓋你問的那一天**。證交所的 holidaySchedule 一次只給一個民國年
// （2026-07-31 實測：27 列全部民國 115，範圍 1150101~1151225，一筆 2027 年的都沒有），
// 所以進入 2027、證交所還沒換資料集之前，**元旦會被判成交易日**——而且是用
// `confidence: "official-schedule"` 這個最高信心等級、`degraded: false`、零警語說出來的。
//
// 「表裡沒有」有兩種意思：這一天要開盤、或這份表根本沒講到這一年。分不開就會拿後者當前者。
// 涵蓋範圍直接從資料本身推導，不必另外傳狀態進來。
// ⚠ `toCompactDate(value = new Date())` 的預設參數是**今天**——傳 undefined 會拿到今天的日期，
// 不是空字串。所以這裡每個輸入都要先自己擋掉空值，否則「沒有 date 欄位的列」會被算成
// 「涵蓋今年」，這道檢查就永遠不會觸發（實測：測試第一版就是這樣綠的）。
export function holidayCalendarCoversYear(holidayRows, dateCompact) {
  if (!dateCompact) return false;
  const year = String(evidenceDate(dateCompact) || "").slice(0, 4);
  if (year.length !== 4) return false;
  return (Array.isArray(holidayRows) ? holidayRows : [])
    .some((row) => Boolean(row?.date) && String(evidenceDate(row.date) || "").slice(0, 4) === year);
}

export function isScheduledTradingDate(dateText, holidayRows = []) {
  const day = evidenceDate(dateText);
  if (!day) return false;
  const openOverrides = new Set(holidayRows.filter(isCalendarOpenOverride).map((row) => evidenceDate(row.date)));
  const closures = new Set(holidayRows.filter((row) => !isCalendarOpenOverride(row)).map((row) => evidenceDate(row.date)));
  const date = new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(4, 6)) - 1, Number(day.slice(6, 8))));
  const weekend = date.getUTCDay() === 0 || date.getUTCDay() === 6;
  return openOverrides.has(day) || (!weekend && !closures.has(day));
}

export function previousScheduledTradingDate(dateText, holidayRows = []) {
  let day = evidenceDate(dateText);
  if (!day) return "";
  for (let offset = 0; offset < 60; offset += 1) {
    day = addDaysCompact(day, -1);
    if (isScheduledTradingDate(day, holidayRows)) return day;
  }
  return "";
}

export function createTradingCalendar() {
  const tradingCalendarSourceCache = {
    sessions: { value: null, expiresAt: 0, retryAt: 0, lastError: "", inFlight: null },
    holidays: { value: null, expiresAt: 0, retryAt: 0, lastError: "", inFlight: null },
  };
  let tradingCalendarCache = { expiresAt: 0, value: null };
  let tradingCalendarInFlight = null;

  async function loadTradingCalendarSource(key) {
    const source = TRADING_CALENDAR_SOURCES[key];
    return loadWithLastGood(tradingCalendarSourceCache[key], {
      ttlMs: source.ttlMs,
      retryMs: source.retryMs,
      load: async () => parseTradingCalendarSource(key, await fetchJson(source.url)),
    });
  }

  async function getTradingCalendarEvidence() {
    const now = Date.now();
    if (tradingCalendarCache.value && tradingCalendarCache.expiresAt > now) return tradingCalendarCache.value;
    if (tradingCalendarInFlight) return tradingCalendarInFlight;
    tradingCalendarInFlight = (async () => {
      const [sessions, holidays] = await Promise.all([
        loadTradingCalendarSource("sessions"),
        loadTradingCalendarSource("holidays"),
      ]);
      const warnings = [];
      for (const [key, result] of Object.entries({ sessions, holidays })) {
        const source = TRADING_CALENDAR_SOURCES[key];
        if (result.status === "stale") warnings.push(`${source.label}暫時更新失敗（${result.error}），已沿用最近成功資料。`);
        else if (result.status === "unavailable") warnings.push(`${source.label}抓取失敗（${result.error}），下一交易日將以其餘官方證據保守判定。`);
      }
      const degraded = sessions.status !== "fresh" || holidays.status !== "fresh";
      const finishedAt = Date.now();
      const value = {
        tradingDays: sessions.value?.tradingDays || [],
        holidayRows: holidays.value?.rows || [],
        warnings: unique(warnings),
        degraded,
        sources: {
          sessions: { status: sessions.status, fetchedAt: sessions.value?.fetchedAt || null },
          holidays: { status: holidays.status, fetchedAt: holidays.value?.fetchedAt || null },
        },
      };
      const fullExpiry = Math.min(
        tradingCalendarSourceCache.sessions.expiresAt || finishedAt + TRADING_CALENDAR_SOURCES.sessions.ttlMs,
        tradingCalendarSourceCache.holidays.expiresAt || finishedAt + TRADING_CALENDAR_SOURCES.holidays.ttlMs,
      );
      tradingCalendarCache = {
        expiresAt: degraded ? finishedAt + 60 * 1000 : fullExpiry,
        value,
      };
      return value;
    })().finally(() => {
      tradingCalendarInFlight = null;
    });
    return tradingCalendarInFlight;
  }

  const cachedHolidayRows = () => tradingCalendarCache.value?.holidayRows || [];

  return { getTradingCalendarEvidence, cachedHolidayRows };
}
