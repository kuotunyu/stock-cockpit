import { createDailyReport, checkReportDate } from "./daily-report.mjs";
import { fetchJson } from "./upstream-json.mjs";
import { cleanCode, parseNumber } from "./quote-quality.mjs";
import { compactToSlashDate, compactToRocSlashDate } from "./date-utils.mjs";

export function normalizeTwseInstitutionalRow(row, dateCompact) {
  return {
    code: cleanCode(row[0]),
    name: String(row[1] || "").trim(),
    exchange: "TWSE",
    source: "TWSE T86",
    sourceKind: "institutional",
    asOf: compactToSlashDate(dateCompact),
    unit: "shares",
    foreignBuy: parseNumber(row[2]),
    foreignSell: parseNumber(row[3]),
    foreignNet: parseNumber(row[4]),
    foreignDealerBuy: parseNumber(row[5]),
    foreignDealerSell: parseNumber(row[6]),
    foreignDealerNet: parseNumber(row[7]),
    trustBuy: parseNumber(row[8]),
    trustSell: parseNumber(row[9]),
    trustNet: parseNumber(row[10]),
    dealerNet: parseNumber(row[11]),
    dealerProprietaryBuy: parseNumber(row[12]),
    dealerProprietarySell: parseNumber(row[13]),
    dealerProprietaryNet: parseNumber(row[14]),
    dealerHedgeBuy: parseNumber(row[15]),
    dealerHedgeSell: parseNumber(row[16]),
    dealerHedgeNet: parseNumber(row[17]),
    totalNet: parseNumber(row[18]),
  };
}

export function normalizeTpexInstitutionalRow(row, dateCompact) {
  return {
    code: cleanCode(row[0]),
    name: String(row[1] || "").trim(),
    exchange: "TPEx",
    source: "TPEx 三大法人買賣明細",
    sourceKind: "institutional",
    asOf: compactToSlashDate(dateCompact),
    unit: "shares",
    foreignBuy: parseNumber(row[2]),
    foreignSell: parseNumber(row[3]),
    foreignNet: parseNumber(row[4]),
    foreignDealerBuy: parseNumber(row[5]),
    foreignDealerSell: parseNumber(row[6]),
    foreignDealerNet: parseNumber(row[7]),
    foreignTotalBuy: parseNumber(row[8]),
    foreignTotalSell: parseNumber(row[9]),
    foreignTotalNet: parseNumber(row[10]),
    trustBuy: parseNumber(row[11]),
    trustSell: parseNumber(row[12]),
    trustNet: parseNumber(row[13]),
    dealerProprietaryBuy: parseNumber(row[14]),
    dealerProprietarySell: parseNumber(row[15]),
    dealerProprietaryNet: parseNumber(row[16]),
    dealerHedgeBuy: parseNumber(row[17]),
    dealerHedgeSell: parseNumber(row[18]),
    dealerHedgeNet: parseNumber(row[19]),
    dealerBuy: parseNumber(row[20]),
    dealerSell: parseNumber(row[21]),
    dealerNet: parseNumber(row[22]),
    totalNet: parseNumber(row[23]),
  };
}

export function createInstitutional({ defaultCodes }) {
  async function fetchTwseInstitutional(dateCompact) {
    const url = `https://www.twse.com.tw/rwd/zh/fund/T86?date=${dateCompact}&selectType=ALLBUT0999&response=json`;
    const payload = await fetchJson(url, {
      headers: {
        referer: "https://www.twse.com.tw/zh/trading/foreign/t86.html",
      },
    });
    const rows = Array.isArray(payload.data) ? payload.data : [];
    if (payload.stat !== "OK" || !rows.length) {
      throw new Error(payload.stat || "TWSE T86 payload is empty");
    }
    checkReportDate(payload.date, dateCompact);
    return rows
      .map((row) => normalizeTwseInstitutionalRow(row, dateCompact))
      .filter((row) => row.code);
  }

  async function fetchTpexInstitutional(dateCompact) {
    const rocDate = encodeURIComponent(compactToRocSlashDate(dateCompact));
    const url = `https://www.tpex.org.tw/web/stock/3insti/daily_trade/3itrade_hedge_result.php?l=zh-tw&o=json&se=EW&t=D&d=${rocDate}&s=0,asc`;
    const payload = await fetchJson(url, {
      headers: {
        referer: "https://www.tpex.org.tw/zh-tw/mainboard/trading/major-institutional/detail/day.html",
      },
    });
    const table = Array.isArray(payload.tables) ? payload.tables[0] : null;
    const rows = Array.isArray(table?.data) ? table.data : [];
    if (!rows.length) throw new Error("TPEx institutional payload is empty");
    checkReportDate(table.date, dateCompact);
    return rows
      .map((row) => normalizeTpexInstitutionalRow(row, dateCompact))
      .filter((row) => row.code);
  }

  async function fetchInstitutionalForDate(queryDate) {
    const warnings = [];
    const [twseResult, tpexResult] = await Promise.allSettled([
      fetchTwseInstitutional(queryDate),
      fetchTpexInstitutional(queryDate),
    ]);
    const rows = [];
    if (twseResult.status === "fulfilled") {
      rows.push(...twseResult.value);
    } else {
      warnings.push(`TWSE 三大法人抓取失敗：${twseResult.reason.message}`);
    }
    if (tpexResult.status === "fulfilled") {
      rows.push(...tpexResult.value);
    } else {
      warnings.push(`TPEx 三大法人抓取失敗：${tpexResult.reason.message}`);
    }
    return { rows, warnings };
  }

  const getInstitutionalData = createDailyReport({
    defaultCodes, fetchDay: fetchInstitutionalForDate, ttlMs: 5 * 60 * 1000,
    source: "TWSE T86 + TPEx 三大法人買賣明細", label: "官方明細",
  });

  return { getInstitutionalData };
}
