import { previousScheduledTradingDate } from "./trading-calendar.mjs";
import { fetchJsonWithRetry } from "./upstream-json.mjs";
import { singleFlight } from "./request-scheduler.mjs";
import { cleanCode } from "./quote-quality.mjs";
import { unique } from "./verification-calendar.mjs";
import { toTaipeiCompactDate, toCompactDate, addDaysCompact } from "./date-utils.mjs";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

// 處置期間文字 "115/05/28～115/06/10" 或 "1150626~1150709" → {start,end}（西元 compact）
export function parseDispositionPeriod(text) {
  const parts = String(text || "").split(/[~～至]/);
  return { start: toCompactDate(parts[0] || ""), end: toCompactDate(parts[1] || parts[0] || "") };
}


// 上市注意股端點（`/announcement/notice`，官方說明就寫「集中市場**當日**公布注意股票」）
// 在沒有當日公布時**不是回空陣列，而是回一列所有欄位都是空字串／"0" 的哨兵**
// （2026-07-26 實測：`{"Number":"0","Code":"","Name":"","NumberOfAnnouncement":"0",…}`）。
// 舊寫法用 `/^\d{4}$/` 過濾代號，哨兵被靜默濾掉 → 變成「今天沒有任何上市注意股」這個**事實陳述**。
//
// 這不是假想問題：本機 45 天快照裡 11 個日子共 299 筆注意股，**上市 0 筆、上櫃 299 筆**
// （兩份官方 4 碼清單零重疊，分類可靠）。上市 1,092 檔／上櫃 889 檔，連續 11 天上市掛零
// 而上櫃每天 16~39 檔，機率上不可能——同期 `/announcement/notetrans` 還回著
// 「115年7月23日至115年7月24日連續二次」，證明上市那兩天確實公布過注意資訊。
// 也就是說這份名單一直是空的，而畫面把它當成「乾淨」。
//
// 同一類陷阱在這個專案已經記錄過三次（逐月歷史的 `X0.00`、MIS 的 `0.0000`、
// 整批收盤的 `Change:"0.0000"`）：**上游用「看得像資料的東西」表達「沒有資料」**。
// 回 null 代表「拿不到」，讓呼叫端走 last-good ＋ 警告，而不是宣稱零。
export function twseNoticeRowsOrNull(rows) {
  if (!Array.isArray(rows)) return null;
  if (!rows.length) return rows;               // 真正的空陣列（RWD 版就是這樣回）→ 尊重它
  const usable = rows.filter((row) => /^\d{4,6}$/.test(cleanCode(row?.Code)));
  return usable.length ? usable : null;        // 有列但沒有一個代號 → 哨兵，不是零
}

// 把來源名稱（"…注意股"/"…處置股"/"…變更交易"）正規化成統一的監視標籤。
// 同一檔多重命中時取嚴重度較高者（處置 > 全額交割 > 注意）當主標籤。
export const SURVEILLANCE_RANK = { attention: 1, changed: 2, disposition: 3 };
// 注意股的風險名單條目：`code|累計次數|公布日|理由`。理由是交易所公布的「注意交易資訊」原文
//（例：最近六個營業日累積漲幅達 27.11%…(第三款)），使用者要知道「為什麼注意」就靠它；放最後一段，裡面有 | 也不會切壞。
export function attentionEntry(code, count, date, reason) {
  if (!/^\d{4}$/.test(code)) return null;
  const text = String(reason || "").replace(/\s+/g, " ").trim();
  return `${code}|${Math.max(1, Number(count) || 1)}|${toCompactDate(date ?? "") || ""}|${text}`;
}
// 連續被列天數：只沿著相鄰「排定交易日」的歷史快照往回數（處置看板與風險名單共用）；漏開一天或週末快照都不虛增。
export function consecutiveListDays(history, today, holidayRows, code, field) {
  let n = 1;
  let cursor = today;
  for (let step = 0; step < 45; step += 1) {
    cursor = previousScheduledTradingDate(cursor, holidayRows || []);
    if (!cursor) break;
    const snap = history?.[cursor];
    if (!snap) break;
    const inIt = field === "attention" ? !!(snap.attention && code in snap.attention) : (snap[field] || []).includes(code);
    if (inIt) n += 1; else break;
  }
  return n;
}
export function attentionInfoFromEntry(info, parts) {
  const count = Math.max(1, Number(parts[1]) || 1);
  const noticeDate = /^\d{8}$/.test(parts[2] || "") ? parts[2] : "";
  const reason = parts.slice(3).join("|").trim();
  return { ...info, count, noticeDate, reason };
}
export function classifySurveillance(sourceName) {
  if (sourceName.includes("處置")) {
    return { kind: "disposition", label: "處置", note: "分盤撮合・預收款券・多不可當沖" };
  }
  if (sourceName.includes("變更交易")) {
    return { kind: "changed", label: "全額交割", note: "預收全額款券" };
  }
  return { kind: "attention", label: "注意", note: "" };
}

export function createMarketRisk({
  dataDir, cachedHolidayRows, writeFileAtomic, trackBackgroundTask, sidecarState,
  loadSidecarJson, sidecarReadOnlyWarning, loadSurveillanceHistory
}) {
  let riskCache = {
    key: "",
    expiresAt: 0,
    value: null,
  };
  const riskInFlight = new Map();

  // 風險名單的「最後成功快取」：官方公告端點偶爾會 403 限流，
  // 注意/處置名單一天才更新一次，被擋時改用上次成功的名單既安全又不嚇人。
  const riskSourceMemory = new Map();
  const riskMemoryPath = join(dataDir, "risk-cache.json");
  let riskMemoryLoaded = false;

  async function loadRiskSourceMemory() {
    if (riskMemoryLoaded) return;
    riskMemoryLoaded = true;
    const loaded = await loadSidecarJson(riskMemoryPath, "risk-cache.json");
    sidecarState.risk = { readOnly: loaded.readOnly, reason: loaded.reason };
    for (const [name, entry] of Object.entries(loaded.value || {})) {
      if (entry && Array.isArray(entry.codes)) riskSourceMemory.set(name, entry);
    }
  }

  function saveRiskSourceMemory() {
    if (sidecarState.risk.readOnly) {
      sidecarReadOnlyWarning("risk-cache.json");
      return Promise.resolve();
    }
    const task = mkdir(dataDir, { recursive: true })
      .then(() => writeFileAtomic(riskMemoryPath, JSON.stringify(Object.fromEntries(riskSourceMemory), null, 1)))
      .catch((error) => console.warn("[Stock1] risk-cache.json 寫入失敗（沿用記憶體快取，重啟後會重抓）：", error.message));
    return trackBackgroundTask(task, "risk-cache.json 背景寫入");
  }

  // 名單一天才公布一次：一小時內抓過就直接用，不再打官方端點（降低被 403 限流的機率）。
  const RISK_SOURCE_FRESH_MS = 60 * 60 * 1000;
  const RISK_SOURCE_STALE_MS = 26 * 60 * 60 * 1000;
  async function resolveRiskSource(name, fetcher, warnings) {
    const cached = riskSourceMemory.get(name);
    const cacheAge = cached ? Date.now() - new Date(cached.fetchedAt).getTime() : Infinity;
    if (Array.isArray(cached?.codes) && cacheAge < RISK_SOURCE_FRESH_MS) {
      return cached.codes;
    }
    try {
      const codes = unique(await fetcher());
      riskSourceMemory.set(name, { codes, fetchedAt: new Date().toISOString() });
      while (riskSourceMemory.size > 64) riskSourceMemory.delete(riskSourceMemory.keys().next().value);
      return codes;
    } catch (error) {
      if (cached?.codes?.length) {
        // 同一天內的快取與最新名單等價，靜默沿用；超過一天才需要提醒使用者。
        if (cacheAge < RISK_SOURCE_STALE_MS) {
          return cached.codes;
        }
        const cachedLabel = new Date(cached.fetchedAt).toLocaleString("zh-TW", {
          month: "2-digit",
          day: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
        });
        warnings.push(`${name}已超過一天無法更新，目前沿用 ${cachedLabel} 的名單，內容可能略舊。`);
        return cached.codes;
      }
      warnings.push(`${name}抓取失敗：${error.message}`);
      return [];
    }
  }

  async function loadRiskSets(riskDate) {
    const key = riskDate;
    const cached = riskCache.value && riskCache.key === key && riskCache.expiresAt > Date.now();
    if (cached) return riskCache.value;
    await loadRiskSourceMemory();

    // surveillance：注意/處置/變更交易名單改為「標示」而非「排除」（前端可切換隱藏）。
    // halted/delisted：停牌/下市名單則是「硬排除」——掛單也不會成交，出現在選股清單只會誤導。
    const surveillance = new Map();
    const halted = new Map(); // code → 停牌起日（西元 compact，可能為空字串）
    const delisted = new Set();
    const warnings = [];

    const sources = [
      {
        // 改用官方 OpenAPI：www.twse.com.tw 網頁版對程式化請求會反爬蟲回 403。
        name: "TWSE 注意股",
        fetcher: async () => {
          const rows = await fetchJsonWithRetry("https://openapi.twse.com.tw/v1/announcement/notice");
          const usable = twseNoticeRowsOrNull(rows);
          // 拿不到就要拋，讓 resolveRiskSource 走 last-good ＋ 警告；靜默回 [] 等於宣稱「沒有注意股」。
          if (usable === null) throw new Error("官方今天還沒公布名單（或已清空），這一類先留空、稍後自動重試");
          // 2026-09-16：帶著官方「注意交易資訊」原文（為什麼被列注意），格式 code|累計次數|公布日|理由；理由放最後。
          return usable.map((r) => attentionEntry(cleanCode(r.Code), r.NumberOfAnnouncement, r.Date, r.TradingInfoForAttention)).filter(Boolean);
        },
        detailed: true,
      },
      {
        // 處置公告清單同時含「已結束」與「尚未開始」的列——看板自己就把它切成即將處置／
        // 處置中／即將出關三桶，代表程式早就預期清單裡有非當期的列。這裡以前卻無條件全收，
        // 已出關的股票今天仍被標「處置・分盤・預收」，開了隱藏開關還會誤刪正常交易的標的。
        // 日期窗在消費端套用（見下方迴圈）而不是塞進 fetcher：riskSourceMemory 以 name 為鍵
        // 並持久化，若把結果變成跟日期相關就必須把 riskDate 加進 name，last-good 會變成每日
        // 獨立、上游失敗時反而沒有備援。改用既有的 `code|...` 字串慣例夾帶期間。
        name: "TWSE 處置股",
        windowed: true,
        fetcher: async () => {
          const rows = await fetchJsonWithRetry("https://openapi.twse.com.tw/v1/announcement/punish");
          return rows
            .map((r) => {
              const period = parseDispositionPeriod(r.DispositionPeriod);
              return `${cleanCode(r.Code)}|${period.start}|${period.end}`;
            })
            .filter((entry) => /^\d{4}\|/.test(entry));
        },
      },
      {
        name: "TWSE 變更交易",
        fetcher: async () => {
          const rows = await fetchJsonWithRetry("https://openapi.twse.com.tw/v1/exchangeReport/TWT85U");
          return rows.map((row) => cleanCode(row.Code)).filter((code) => /^\d{4}$/.test(code));
        },
      },
      {
        name: "TPEx 注意股",
        fetcher: async () => {
          const rows = await fetchJsonWithRetry("https://www.tpex.org.tw/openapi/v1/tpex_trading_warning_information");
          return rows.map((row) => attentionEntry(cleanCode(row.SecuritiesCompanyCode), 1, row.Date, row.TradingInformation)).filter(Boolean);
        },
        detailed: true,
      },
      {
        name: "TPEx 處置股",
        windowed: true,
        fetcher: async () => {
          const rows = await fetchJsonWithRetry("https://www.tpex.org.tw/openapi/v1/tpex_disposal_information");
          return rows
            .map((row) => {
              const period = parseDispositionPeriod(row.DispositionPeriod);
              return `${cleanCode(row.SecuritiesCompanyCode)}|${period.start}|${period.end}`;
            })
            .filter((entry) => /^\d{4}\|/.test(entry));
        },
      },
      {
        name: `TPEx 變更交易:${riskDate}`,
        fetcher: async () => {
          const rows = await fetchJsonWithRetry("https://www.tpex.org.tw/openapi/v1/tpex_cmode");
          return rows
            .filter((row) => ["Ｙ", "Y"].includes(String(row.AlteredTrading || "").trim()))
            .filter((row) => toCompactDate(row.Date ?? "") === riskDate)
            .map((row) => cleanCode(row.SecuritiesCompanyCode))
            .filter((code) => /^\d{4}$/.test(code));
        },
      },
    ];

    // 停牌/下市來源。日期窗判斷必須在 fetcher 內做（resolveRiskSource 只存字串陣列）；
    // 停牌來源用 "code|起日" 夾帶停牌日，給技術頁顯示「停牌中（自 MM/DD）」。
    const todayCompact = toTaipeiCompactDate();
    const tradabilitySources = [
      {
        // 清單含「已恢復交易」的歷史列（恢復日已過仍在列），必須用日期窗過濾。
        name: "TWSE 暫停交易",
        target: "halted",
        fetcher: async () => {
          const rows = await fetchJsonWithRetry("https://openapi.twse.com.tw/v1/exchangeReport/TWTAWU");
          return rows
            .map((row) => ({ code: cleanCode(row.Code), halt: toCompactDate(row.TradingHaltDate ?? ""), resume: toCompactDate(row.TradingResumptionDate ?? "") }))
            .filter((r) => /^\d{4}$/.test(r.code) && r.halt && r.halt <= todayCompact && (!r.resume || r.resume > todayCompact))
            .map((r) => `${r.code}|${r.halt}`);
        },
      },
      {
        // DateOfResumedTrading 空字串＝仍停牌中。（tpex_spendi_today 無資料時會回一筆全空白列，別用它）
        name: "TPEx 暫停交易",
        target: "halted",
        fetcher: async () => {
          const rows = await fetchJsonWithRetry("https://www.tpex.org.tw/openapi/v1/tpex_spendi_history");
          return rows
            .map((row) => ({ code: cleanCode(row.SecuritiesCompanyCode), halt: toCompactDate(row.DateOfSuspendedTrading ?? ""), resume: toCompactDate(row.DateOfResumedTrading ?? "") }))
            .filter((r) => /^\d{4}$/.test(r.code) && r.halt && r.halt <= todayCompact && (!r.resume || r.resume > todayCompact))
            .map((r) => `${r.code}|${r.halt}`);
        },
      },
      {
        // 上櫃「停止交易」旗標（官方值是全形Ｙ）；TPEx 沒有下櫃名單端點，停止交易通常是下櫃前置。
        name: "TPEx 停止交易",
        target: "halted",
        fetcher: async () => {
          const rows = await fetchJsonWithRetry("https://www.tpex.org.tw/openapi/v1/tpex_cmode");
          return rows
            .filter((row) => ["Ｙ", "Y"].includes(String(row.SuspensionOfTrading || "").trim()))
            .map((row) => cleanCode(row.SecuritiesCompanyCode))
            .filter((code) => /^\d{4}$/.test(code));
        },
      },
      {
        // 264 筆含 2001 年以來全部下市股：只取近兩年，避免誤殺被回收再發的代號。
        name: "TWSE 終止上市",
        target: "delisted",
        fetcher: async () => {
          const rows = await fetchJsonWithRetry("https://openapi.twse.com.tw/v1/company/suspendListingCsvAndHtml");
          const cutoff = addDaysCompact(todayCompact, -730);
          return rows
            .map((row) => ({ code: cleanCode(row.Code), date: toCompactDate(row.DelistingDate ?? "") }))
            .filter((r) => /^\d{4}$/.test(r.code) && r.date && r.date >= cutoff && r.date <= todayCompact)
            .map((r) => r.code);
        },
      },
    ];

    await Promise.all([
      ...sources.map(async ({ name, fetcher, windowed = false, detailed = false }) => {
        const entries = await resolveRiskSource(name, fetcher, warnings);
        const info = classifySurveillance(name);
        for (const entry of entries) {
          // 一般來源存純代號；windowed 來源存 `code|起日|迄日`（沿用停牌來源的 `|` 慣例）；
          // detailed（注意股）存 `code|累計次數|公布日|理由`。舊的 risk-cache.json 只有純代號，
          // 讀到時其餘欄位為空 → 保留、理由留空，向後相容。
          const parts = String(entry).split("|");
          const code = parts[0];
          if (!/^\d{4}$/.test(code)) continue;
          const [start = "", end = ""] = windowed ? parts.slice(1) : [];
          // 期間可解析且不涵蓋基準日 → 已出關或尚未開始，今天不該掛處置標籤。
          // 期間解析不出來時保守保留：對風險標籤而言，寧可多標也不要漏標。
          if (windowed && start && end && !(start <= riskDate && riskDate <= end)) continue;
          const entryInfo = detailed ? attentionInfoFromEntry(info, parts) : info;
          const prev = surveillance.get(code);
          if (!prev || SURVEILLANCE_RANK[entryInfo.kind] > SURVEILLANCE_RANK[prev.kind]) {
            surveillance.set(code, entryInfo);
          }
        }
      }),
      ...tradabilitySources.map(async ({ name, target, fetcher }) => {
        const entries = await resolveRiskSource(name, fetcher, warnings);
        for (const entry of entries) {
          const [code, since = ""] = String(entry).split("|");
          if (!/^\d{4}$/.test(code)) continue;
          if (target === "delisted") {
            delisted.add(code);
          } else if (!halted.has(code) || (since && !halted.get(code))) {
            halted.set(code, since);
          }
        }
      }),
    ]);
    saveRiskSourceMemory();
    // 注意股「連 N 天」（2026-09-16）：與處置看板同一套算法，只讀已落盤的歷史快照（不寫、不抓網路）；
    // 交易日曆沒快取就只用週末規則。以前只有從技術分析頁進明細才看得到，清單頁進來只有累計次數。
    try {
      const history = await loadSurveillanceHistory();
      const holidayRows = cachedHolidayRows();
      for (const [code, info] of surveillance) {
        if (info.kind === "attention") surveillance.set(code, { ...info, daysOnList: consecutiveListDays(history, riskDate, holidayRows, code, "attention") });
      }
    } catch {
      // 歷史快照讀不到就沒有連續天數，其餘標籤照常
    }

    riskCache = {
      key,
      expiresAt: Date.now() + 10 * 60 * 1000,
      value: {
        surveillance,
        halted,
        delisted,
        warnings,
      },
    };
    return riskCache.value;
  }

  function getRiskSets(dateCompact) {
    const riskDate = toCompactDate(dateCompact) || toTaipeiCompactDate();
    if (riskCache.value && riskCache.key === riskDate && riskCache.expiresAt > Date.now()) return Promise.resolve(riskCache.value);
    return singleFlight(riskInFlight, riskDate, () => loadRiskSets(riskDate));
  }

  return { loadRiskSourceMemory, getRiskSets };
}
