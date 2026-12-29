import { createDailyReport, checkReportDate } from "./daily-report.mjs";
import { fetchJson } from "./upstream-json.mjs";
import { cleanCode, parseNumber, pct } from "./quote-quality.mjs";
import { compactToSlashDate } from "./date-utils.mjs";

export function normalizeTwseMarginRow(row, dateCompact) {
  const marginBalance = parseNumber(row[6]);
  const marginPrev = parseNumber(row[5]);
  const marginLimit = parseNumber(row[7]);
  const shortBalance = parseNumber(row[12]);
  const shortPrev = parseNumber(row[11]);
  return {
    code: cleanCode(row[0]),
    name: String(row[1] || "").trim(),
    exchange: "TWSE",
    source: "TWSE MI_MARGN",
    asOf: compactToSlashDate(dateCompact),
    unit: "lots",
    marginBalance,
    marginChange: marginBalance !== null && marginPrev !== null ? marginBalance - marginPrev : null,
    marginUsagePct: pct(marginBalance, marginLimit),
    shortBalance,
    shortChange: shortBalance !== null && shortPrev !== null ? shortBalance - shortPrev : null,
    shortMarginRatio: pct(shortBalance, marginBalance),
  };
}

export function createMargin({ defaultCodes, parsePercentNumber }) {
  function normalizeTpexMarginRow(row, dateCompact) {
    const marginBalance = parseNumber(row[6]);
    const marginPrev = parseNumber(row[2]);
    const shortBalance = parseNumber(row[14]);
    const shortPrev = parseNumber(row[10]);
    return {
      code: cleanCode(row[0]),
      name: String(row[1] || "").trim(),
      exchange: "TPEx",
      source: "TPEx 融資融券餘額",
      asOf: compactToSlashDate(dateCompact),
      unit: "lots",
      marginBalance,
      marginChange: marginBalance !== null && marginPrev !== null ? marginBalance - marginPrev : null,
      marginUsagePct: parsePercentNumber(row[8]),
      shortBalance,
      shortChange: shortBalance !== null && shortPrev !== null ? shortBalance - shortPrev : null,
      shortMarginRatio: pct(shortBalance, marginBalance),
    };
  }

  async function fetchMarginForDate(dateCompact) {
    const warnings = [];
    const [twseResult, tpexResult] = await Promise.allSettled([
      fetchJson(`https://www.twse.com.tw/rwd/zh/marginTrading/MI_MARGN?date=${dateCompact}&selectType=ALL&response=json`, {
        headers: { referer: "https://www.twse.com.tw/zh/trading/margin/mi-margn.html" },
      }).then((payload) => {
        if (payload.stat !== "OK") throw new Error(payload.stat || "TWSE MI_MARGN payload is empty");
        const table = (payload.tables || []).find((item) => Array.isArray(item.data) && item.data.length > 50) || payload.tables?.[1];
        checkReportDate(payload.date, dateCompact);
        checkReportDate(table?.date, dateCompact);
        if (!Array.isArray(table?.data)) throw new Error("TWSE MI_MARGN 缺少明細表");
        return table.data.map((row) => normalizeTwseMarginRow(row, dateCompact));
      }),
      fetchJson(`https://www.tpex.org.tw/www/zh-tw/margin/balance?date=${compactToSlashDate(dateCompact)}&response=json`, {
        headers: { referer: "https://www.tpex.org.tw/zh-tw/mainboard/trading/margin-trading/transactions.html" },
      }).then((payload) => {
        const table = Array.isArray(payload.tables) ? payload.tables[0] : null;
        const rows = Array.isArray(table?.data) ? table.data : [];
        if (!rows.length) throw new Error("TPEx margin payload is empty");
        checkReportDate(table.date, dateCompact);
        return rows.map((row) => normalizeTpexMarginRow(row, dateCompact));
      }),
    ]);
    const rows = [];
    if (twseResult.status === "fulfilled") {
      rows.push(...twseResult.value);
    } else {
      warnings.push(`TWSE 融資券抓取失敗：${twseResult.reason.message}`);
    }
    if (tpexResult.status === "fulfilled") {
      rows.push(...tpexResult.value);
    } else {
      warnings.push(`TPEx 融資券抓取失敗：${tpexResult.reason.message}`);
    }
    return { rows: rows.filter((row) => row.code), warnings };
  }

  const getMarginData = createDailyReport({
    defaultCodes, fetchDay: fetchMarginForDate, ttlMs: 10 * 60 * 1000,
    source: "TWSE MI_MARGN + TPEx 融資融券餘額", label: "融資券",
  });

  return { normalizeTpexMarginRow, getMarginData };
}
