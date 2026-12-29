import { officialSourceDate } from "./verification-calendar.mjs";
import { singleFlight } from "./request-scheduler.mjs";
import { setBoundedDateCache } from "./cache-utils.mjs";
import { cleanCode } from "./quote-quality.mjs";
import { toCompactDate, toTaipeiCompactDate, compactToIsoDate, compactToSlashDate, addDaysCompact } from "./date-utils.mjs";

// 部分端點只以查詢參數指定日期。若來源另有明示日期，必須一致才可合併。
export function checkReportDate(value, requestedDate) {
  if (value == null || value === "") return;
  const actual = officialSourceDate(String(value));
  if (actual !== requestedDate) throw new Error("來源日期與查詢日不符");
}

// 全市場報表按查詢日期共用，快取命中與首次載入都在最後才依各自的股票清單篩選。
export function createDailyReport({ defaultCodes, fetchDay, source, label, ttlMs }) {
  const cache = new Map();
  const pending = new Map();

  async function load(requestedDate) {
    // 官方明細收盤後才公布；盤中或假日查不到當天時，往前找最近一個有資料的交易日。
    let usedDate = requestedDate;
    let rows = [];
    let warnings = [];
    for (let offset = 0; offset <= 6; offset += 1) {
      const tryDate = addDaysCompact(requestedDate, -offset);
      const result = await fetchDay(tryDate);
      if (result.rows.length) {
        usedDate = tryDate;
        rows = result.rows;
        warnings = result.warnings;
        if (offset > 0) warnings.push(`${compactToSlashDate(requestedDate)} ${label}未取得有效資料，已改用 ${compactToSlashDate(tryDate)} 的資料。`);
        break;
      }
      warnings = result.warnings;
    }
    const allRecords = Object.fromEntries(rows.map((row) => [row.code, row]));
    const body = {
      ok: rows.length > 0,
      generatedAt: new Date().toISOString(),
      date: compactToIsoDate(usedDate),
      requestedDate: compactToIsoDate(requestedDate),
      source,
      totalCount: rows.length,
      warnings,
    };
    const entry = { expiresAt: Date.now() + ttlMs, records: allRecords, body };
    setBoundedDateCache(cache, requestedDate, entry);
    return entry;
  }

  return async function report({ codes = defaultCodes, dateCompact = "" } = {}) {
    const requestedDate = toCompactDate(dateCompact) || toTaipeiCompactDate();
    const selected = new Set((codes || defaultCodes).map(cleanCode).filter(Boolean));
    const cached = cache.get(requestedDate);
    const loaded = cached && cached.expiresAt > Date.now()
      ? cached
      : await singleFlight(pending, requestedDate, () => load(requestedDate));
    const records = Object.fromEntries(
      Object.entries(loaded.records).filter(([code]) => !selected.size || selected.has(code))
    );
    return { ...loaded.body, records, recordCount: Object.keys(records).length };
  };
}
