import { holidayCalendarCoversYear, isScheduledTradingDate } from "./trading-calendar.mjs";
import { fetchJsonWithRetry } from "./upstream-json.mjs";
import { singleFlight } from "./request-scheduler.mjs";
import { cleanCode, normalizeMisQuote } from "./quote-quality.mjs";
import { unique, compactDaysDiff, nextScheduledTradingDate, resolveNextTradingDate } from "./verification-calendar.mjs";
import { toTaipeiCompactDate, toCompactDate, compactToIsoDate, compactToSlashDate } from "./date-utils.mjs";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { twseNoticeRowsOrNull, consecutiveListDays, parseDispositionPeriod } from "./market-risk.mjs";

// TPEx 的鉅額與變更交易端點回的是「最近一個公布日」的整批資料，不是可以指定日期的查詢。
// 以前硬比對日曆今天（toTaipeiCompactDate），於是週末、國定假日與盤中尚未公布的時段，
// 這兩類就只剩上市股票、上櫃整批消失，counts 跟著少算，畫面卻仍標著今天的日期——
// 看起來像「上櫃今天真的沒有全額交割股」。改成取 payload 內「不晚於查詢日的最新日期」。
export function latestUpstreamDate(rows, getDate, notAfter = "") {
  let latest = "";
  for (const row of rows || []) {
    const date = toCompactDate(getDate(row) ?? "");
    if (!date || (notAfter && date > notAfter)) continue;
    if (date > latest) latest = date;
  }
  return latest;
}
// 分盤間隔：處置內容含「每5/五分鐘」→5、「每20/二十分鐘」→20
export function parseDispositionInterval(text) {
  const t = String(text || "");
  if (/二十分鐘|20\s*分鐘/.test(t)) return 20;
  if (/五分鐘|5\s*分鐘/.test(t)) return 5;
  return null;
}

function surveillanceQuoteFields(quote, fallbackCode = "") {
  if (!quote) return { name: fallbackCode };
  const price = Number(quote.price);
  const previousClose = Number(quote.previousClose);
  const changePct = Number.isFinite(price) && Number.isFinite(previousClose) && previousClose
    ? Number((((price - previousClose) / previousClose) * 100).toFixed(2))
    : Number.isFinite(Number(quote.changePct)) ? Number(Number(quote.changePct).toFixed(2)) : null;
  const quoteDay = toCompactDate(quote.rawDate || quote.asOf || "");
  return {
    name: quote.name || fallbackCode,
    exchange: quote.exchange,
    price: Number.isFinite(price) ? price : null,
    changePct,
    turnover: Number.isFinite(Number(quote.turnoverPct)) ? Number(quote.turnoverPct) : null,
    volumeLots: Number.isFinite(Number(quote.volumeLots)) ? Number(quote.volumeLots) : null,
    quoteAsOf: compactToIsoDate(quoteDay),
    quoteTimestamp: quote.asOf || compactToIsoDate(quoteDay),
    quoteSourceKind: quote.sourceKind || "daily-close",
    priceStale: quote.priceStale === true,
  };
}

function resolveSurveillanceQuoteDate(items, fallbackDate = "") {
  const counts = new Map();
  const seenCodes = new Set();
  for (const item of items || []) {
    if (!item?.code || seenCodes.has(item.code)) continue;
    seenCodes.add(item.code);
    const day = toCompactDate(item.quoteAsOf || item.quoteTimestamp || "");
    if (day) counts.set(day, (counts.get(day) || 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || b[0].localeCompare(a[0]))[0]?.[0]
    || toCompactDate(fallbackDate);
}

export const SURVEILLANCE_HISTORY_FIELDS = [
  { field: "disposition", match: /處置/ },
  { field: "attention", match: /注意/ },
  { field: "block", match: /鉅額/ },
  { field: "changed", match: /全額交割/ },
];
// 同一個交易日會跑很多輪（10 分鐘快取到期、切回看板、盤中與盤後各一次）。這裡決定
// 「這一輪要不要蓋掉先前那一份」以及「哪幾類今天仍然不完整」。
//
// 抽成模組層純函式的理由是測不到：getSurveillanceBoard 有 10 分鐘快取又沒有 force 參數，
// 同一天呼叫兩次拿到的是快取，於是「早盤失敗、盤後成功」這條路徑沒有把手——
// 而那正是 partial 旗標黏住的現場。
export function mergeSurveillanceDaySnapshot(previousToday, snapshot, failedFields) {
  const previous = previousToday || {};
  const previousPartial = new Set(previous.partial || []);
  const merged = { ...snapshot };
  const partial = [];
  for (const { field } of SURVEILLANCE_HISTORY_FIELDS) {
    // 同一天內若某類別先前那一輪是完整的，就別讓這一輪的殘缺名單蓋過去。
    const wasComplete = previous[field] !== undefined && !previousPartial.has(field);
    if (failedFields.has(field) && wasComplete) {
      merged[field] = previous[field];   // 保留先前完整的那一份 → 這一份是完整的，不標 partial
      continue;
    }
    // 只看**這一輪**的結果。原本還 or 上 previousPartial：早盤失敗、下午同一天抓成功時，
    // snapshot[field] 明明已經是完整的整份取代，旗標卻撕不掉。後果落在隔天——
    // canCompare 對「昨天 partial、今天完整」刻意回 false（那道保護是對的，防的是
    // 「對照缺一半 → 今天全部看起來像新進」），於是隔天整個類別的新進與連 N 天靜默消失，
    // 而畫面圖例還寫著「新＝今日新進」。名單暴增時早盤沒公布、盤後才有正是最常見的樣態。
    if (failedFields.has(field)) partial.push(field);
  }
  // 必須明確覆寫而不是「有才展開」：`...(partial.length ? { partial } : {})` 在 partial 為空時
  // 什麼都不寫，舊旗標會從 `...previous` 原封不動被帶回來——只修上面那行沒有用。
  const record = { ...previous, ...merged, partial };
  if (!partial.length) delete record.partial;
  return record;
}

// 單檔處置/注意狀態（給技術分析頁的小標記用）
export function lookupStockSurveillance(code, board) {
  if (!board) return null;
  const clean = cleanCode(code);
  const disp = [...board.aboutToDispose, ...board.inDisposition].find((r) => r.code === clean);
  if (disp) {
    const isFuture = (disp.daysToStart ?? 0) > 0;
    return {
      kind: "disposition",
      label: "處置",
      status: isFuture ? "aboutToDispose" : "inDisposition",
      interval: disp.interval || null,
      startSlash: disp.startSlash, endSlash: disp.endSlash,
      daysToStart: disp.daysToStart, daysToRelease: disp.daysToRelease,
      startsNextTradingDay: Boolean(disp.startsNextTradingDay),
      releaseSoon: Boolean(disp.releaseSoon),
      releaseOnNextTradingDay: Boolean(disp.releaseOnNextTradingDay),
    };
  }
  const chg = board.changedTrading?.find((r) => r.code === clean);
  if (chg) return { kind: "changed", label: "全額交割", status: "changedTrading", note: "預收全額款券" };
  const att = board.attention.find((r) => r.code === clean);
  if (att) return { kind: "attention", label: "注意", status: "attention", count: att.count || 1,
    reason: String(att.reason || ""), noticeDate: att.noticeDate || "", daysOnList: att.daysOnList ?? null };
  return null;
}

export function createSurveillanceBoard({
  dataDir, getTradingCalendarEvidence, writeFileAtomic, sidecarState, loadSidecarJson,
  sidecarReadOnlyWarning, getReferenceData, openapiHeaders, fetchMisQuotes,
  resolveMarketCloseDate
}) {
  // ===== 處置看板「每日快照」持久化（給今日新進/出關、注意升溫、連續天數用）=====
  // 沿用 risk-cache.json 的 .data JSON 樣板。格式：{ "yyyymmdd": {disposition:[code], attention:{code:count}, changed:[code], block:[code]} }
  const surveillanceHistoryPath = join(dataDir, "surveillance-history.json");
  let surveillanceHistory = null;
  async function loadSurveillanceHistory() {
    if (surveillanceHistory) return surveillanceHistory;
    const loaded = await loadSidecarJson(surveillanceHistoryPath, "surveillance-history.json");
    sidecarState.surveillance = { readOnly: loaded.readOnly, reason: loaded.reason };
    surveillanceHistory = loaded.value;
    return surveillanceHistory;
  }
  async function saveSurveillanceHistory() {
    if (sidecarState.surveillance.readOnly) {
      sidecarReadOnlyWarning("surveillance-history.json");
      return false;
    }
    try {
      await mkdir(dataDir, { recursive: true });
      await writeFileAtomic(surveillanceHistoryPath, JSON.stringify(surveillanceHistory));
    } catch (error) {
      // 看板本身仍可回應，但一定等到持久化成功或明確失敗才結束這次請求，
      // 避免程序緊接著關閉時遺失「今日新進／出關」的比較基準。
      console.warn("[Stock1] surveillance-history.json 寫入失敗（今日新進/出關判斷可能少一天）：", error.message);
    }
  }

  let surveillanceBoardCache = { key: "", value: null, expiresAt: 0 };
  const surveillanceBoardInFlight = new Map();
  // 各來源「上次成功（同日）」的解析結果：官方公告端點偶爾 403 限流，
  // 同一天抓失敗就沿用稍早成功的資料（跨日才作廢），避免看板某分頁整個空掉。
  const survSourceMemory = new Map();
  async function survFetchRecords(key, today, label, warnings, fetcher) {
    try {
      const records = await fetcher();
      survSourceMemory.set(key, { date: today, records });
      return records;
    } catch (error) {
      const cached = survSourceMemory.get(key);
      if (cached && cached.date === today && Array.isArray(cached.records)) {
        warnings.push(`${label}暫時抓取失敗（${error.message}），已沿用稍早成功的資料。`);
        return cached.records;
      }
      warnings.push(`${label}抓取失敗：${error.message}`);
      return [];
    }
  }

  async function getSurveillanceBoard(dateCompact) {
    const today = dateCompact ? toCompactDate(dateCompact) : toTaipeiCompactDate();
    if (surveillanceBoardCache.value && surveillanceBoardCache.key === today && surveillanceBoardCache.expiresAt > Date.now()) {
      return surveillanceBoardCache.value;
    }
    const warnings = [];
    let reference;
    try {
      reference = await getReferenceData();
      warnings.push(...(reference.warnings || []));
    } catch (error) {
      warnings.push(`整批收盤行情抓取失敗：${error.message}；看板仍會顯示公告，但名稱與價量資料暫缺。`);
      reference = { byCode: new Map(), warnings: [], coverageComplete: false };
    }
    let tradingCalendar = { tradingDays: [], holidayRows: [], warnings: [], degraded: true };
    try {
      tradingCalendar = await getTradingCalendarEvidence();
      warnings.push(...(tradingCalendar.warnings || []));
    } catch (error) {
      warnings.push(`交易日日曆暫時抓取失敗（${error.message}），即將結束分類先依週末／平日保守判定。`);
    }
    const nextTradingDate = resolveNextTradingDate(today, tradingCalendar).date
      || nextScheduledTradingDate(today, tradingCalendar.holidayRows);
    // 開休市表沒涵蓋今年時不可硬判：判錯的方向是「把休市日當成交易日」，
    // 那會替一個沒有交易的日子寫入每日快照，讓下一個真實交易日的「連續 N 天」多算一天，
    // 45 天的保留額度也少掉一格。寧可那天不落盤（少一天比較基準），也不要塞一天假的。
    //
    // **「完全沒有表」與「有表但沒講到今年」要分開處理**：
    //   前者＝上游掛了。getTradingCalendarEvidence 已經推過警語，而且我們手上還有整批收盤這個
    //     間接證據（拿得到今天的行情本身就強烈暗示有開盤）。維持既有的週末推定，不改。
    //   後者＝表是新鮮的、只是還沒換年份（證交所一次只給一個民國年）。這時「不在表裡」
    //     完全不能當成「有開盤」，否則會替一個沒有交易的日子寫入每日快照，讓下一個真實交易日的
    //     「連續 N 天」多算一天，45 天的保留額度也少掉一格。
    const holidayRows = tradingCalendar.holidayRows || [];
    const holidayYearUncovered = holidayRows.length > 0 && !holidayCalendarCoversYear(holidayRows, today);
    const todayIsTradingDay = !holidayYearUncovered && isScheduledTradingDate(today, holidayRows);
    if (holidayYearUncovered) {
      warnings.push(
        `官方開休市表尚未涵蓋 ${today.slice(0, 4)} 年（目前只到 ${
          holidayRows.map((row) => toCompactDate(row.date || "")).filter(Boolean).sort().at(-1) || "不明"
        }），今天是否為交易日無法確認，本次不新增每日快照。`,
      );
    }
    // 先用整批收盤行情補上名稱與價量；名單完成後再批次用 MIS 覆蓋同日或較新的逐檔行情。
    const enrich = (code) => {
      const q = reference.byCode.get(code);
      return surveillanceQuoteFields(q, code);
    };

    // ---- 處置（TWSE punish + TPEx disposal）----
    const twsePunish = await survFetchRecords("twsePunish", today, "TWSE 處置", warnings, async () => {
      // 用官方 OpenAPI（openapi.twse.com.tw）：網頁版 www.twse.com.tw 會反爬蟲回 403。
      const rows = await fetchJsonWithRetry("https://openapi.twse.com.tw/v1/announcement/punish", { headers: openapiHeaders });
      return (rows || []).map((r) => {
        const code = cleanCode(r.Code);
        if (!/^\d{4}$/.test(code)) return null;
        const { start, end } = parseDispositionPeriod(r.DispositionPeriod);
        return { code, market: "TWSE", start, end, interval: parseDispositionInterval(r.Detail), reason: String(r.ReasonsOfDisposition || "").trim() };
      }).filter(Boolean);
    });
    const tpexDisposal = await survFetchRecords("tpexDisposal", today, "TPEx 處置", warnings, async () => {
      const rows = await fetchJsonWithRetry("https://www.tpex.org.tw/openapi/v1/tpex_disposal_information");
      return (rows || []).map((r) => {
        const code = cleanCode(r.SecuritiesCompanyCode);
        if (!/^\d{4}$/.test(code)) return null;
        const { start, end } = parseDispositionPeriod(r.DispositionPeriod);
        return { code, market: "TPEx", start, end, interval: parseDispositionInterval(r.DisposalCondition), reason: String(r.DispositionReasons || "").trim() };
      }).filter(Boolean);
    });
    const dispMap = new Map(); // code -> 取迄日最晚的那筆
    for (const rec of [...twsePunish, ...tpexDisposal]) {
      if (!rec.end) continue;
      const prev = dispMap.get(rec.code);
      if (!prev || rec.end > prev.end) dispMap.set(rec.code, rec);
    }

    const aboutToDispose = [], inDisposition = [], aboutToRelease = [];
    for (const rec of dispMap.values()) {
      const daysToStart = compactDaysDiff(today, rec.start);
      const daysToRelease = compactDaysDiff(today, rec.end);
      const item = {
        ...rec, ...enrich(rec.code), daysToStart, daysToRelease,
        startsNextTradingDay: rec.start === nextTradingDate,
        releaseSoon: rec.end === today || rec.end === nextTradingDate,
        releaseOnNextTradingDay: rec.end === nextTradingDate,
        startSlash: compactToSlashDate(rec.start), endSlash: compactToSlashDate(rec.end),
      };
      if (daysToStart != null && daysToStart > 0) aboutToDispose.push(item);
      else if (daysToRelease != null && daysToRelease >= 0) {
        inDisposition.push(item);
        if (item.releaseSoon) aboutToRelease.push(item);
      }
    }
    aboutToDispose.sort((a, b) => (a.daysToStart ?? 99) - (b.daysToStart ?? 99));
    inDisposition.sort((a, b) => (a.daysToRelease ?? 99) - (b.daysToRelease ?? 99));
    aboutToRelease.sort((a, b) => (a.daysToRelease ?? 99) - (b.daysToRelease ?? 99));

    // ---- 注意（TWSE notice + TPEx warning）----
    const twseNotice = await survFetchRecords("twseNotice", today, "TWSE 注意", warnings, async () => {
      const rows = await fetchJsonWithRetry("https://openapi.twse.com.tw/v1/announcement/notice", { headers: openapiHeaders });
      const usable = twseNoticeRowsOrNull(rows);
      if (usable === null) throw new Error("官方今天還沒公布名單（或已清空），這一類先留空、稍後自動重試");
      return usable.map((r) => {
        const code = cleanCode(r.Code);
        if (!/^\d{4}$/.test(code)) return null;
        // `Date` 欄位官方確實有給（D-44 原記錄說「沒有期間欄位」不精確）——它是**公布日**而不是期間。
        // 對照組：處置股的 tpex_disposal_information 給的是 `DispositionPeriod: "1150727~1150807"`。
        // 注意交易資訊本質上是「逐日公布」的旗標，沒有期間可言，所以 D-08 不給它加日期窗是對的；
        // 但公布日必須保留，否則無法分辨這份名單是今天的還是沿用舊的。
        return {
          code, market: "TWSE", count: Number(r.NumberOfAnnouncement) || 1,
          reason: String(r.TradingInfoForAttention || "").trim(),
          noticeDate: toCompactDate(r.Date || "") || "",
        };
      }).filter(Boolean);
    });
    const tpexWarning = await survFetchRecords("tpexWarning", today, "TPEx 注意", warnings, async () => {
      const rows = await fetchJsonWithRetry("https://www.tpex.org.tw/openapi/v1/tpex_trading_warning_information");
      return (rows || []).map((r) => {
        const code = cleanCode(r.SecuritiesCompanyCode);
        if (!/^\d{4}$/.test(code)) return null;
        // 上櫃同樣有公布日（民國 "1150724"），兩邊都留下來才比對得出「哪一邊沿用了舊名單」。
        return {
          code, market: "TPEx", count: 1, reason: String(r.TradingInformation || "").trim(),
          noticeDate: toCompactDate(r.Date || "") || "",
        };
      }).filter(Boolean);
    });
    const attMap = new Map();
    for (const rec of twseNotice) attMap.set(rec.code, rec);
    for (const rec of tpexWarning) if (!attMap.has(rec.code)) attMap.set(rec.code, rec);
    const attention = [...attMap.values()]
      .map((r) => ({ ...r, ...enrich(r.code) }))
      .sort((a, b) => (b.count || 0) - (a.count || 0));

    // ---- 鉅額交易（TWSE BFIAUU + TPEx 逐筆 → 依代號聚合）----
    const blockTwse = await survFetchRecords("blockTwse", today, "TWSE 鉅額交易", warnings, async () => {
      const rows = await fetchJsonWithRetry("https://openapi.twse.com.tw/v1/announcement/BFIAUU", { headers: openapiHeaders });
      const agg = new Map();
      for (const r of rows || []) {
        const code = cleanCode(r.Code);
        if (!/^\d{4}$/.test(code)) continue;
        const value = Number(String(r.TradeValue || "").replace(/,/g, "")) || 0;
        const o = agg.get(code) || { code, name: String(r.Name || "").trim(), count: 0, value: 0 };
        o.count += 1;
        o.value += value;
        agg.set(code, o);
      }
      return [...agg.values()];
    });
    const blockTpex = await survFetchRecords("blockTpex", today, "TPEx 鉅額交易", warnings, async () => {
      const rows = await fetchJsonWithRetry("https://www.tpex.org.tw/openapi/v1/tpex_daily_qutoes_block");
      // 取上游最近一個公布日（不晚於查詢日），而不是硬比對日曆今天——否則非交易日整批消失。
      const sourceDate = latestUpstreamDate(rows, (r) => r.Date, today);
      const agg = new Map();
      for (const r of rows || []) {
        const code = cleanCode(r.Code);
        if (!/^\d{4}$/.test(code)) continue;
        if (!sourceDate || toCompactDate(r.Date || "") !== sourceDate) continue;
        const value = Number(String(r.TradeValue || "").replace(/,/g, "")) || 0;
        const o = agg.get(code) || { code, name: String(r.Name || "").trim(), count: 0, value: 0, asOf: sourceDate };
        o.count += 1;
        o.value += value;
        agg.set(code, o);
      }
      return [...agg.values()];
    });
    // 合併兩市場（同代號相加，理論上不重疊）
    const blockMerged = new Map();
    for (const o of [...blockTwse, ...blockTpex]) {
      const prev = blockMerged.get(o.code);
      if (prev) { prev.count += o.count; prev.value += o.value; }
      else blockMerged.set(o.code, { ...o });
    }
    const blockTrades = [...blockMerged.values()]
      .map((o) => ({ ...o, ...enrich(o.code), valueYi: Number((o.value / 1e8).toFixed(2)) }))
      .sort((a, b) => b.value - a.value);

    // ---- 全額交割／變更交易（TWSE TWT85U 即全額交割股清單 + TPEx tpex_cmode 變更交易欄）----
    const changedTwse = await survFetchRecords("changedTwse", today, "TWSE 全額交割", warnings, async () => {
      const rows = await fetchJsonWithRetry("https://openapi.twse.com.tw/v1/exchangeReport/TWT85U", { headers: openapiHeaders });
      return (rows || []).map((r) => {
        const code = cleanCode(r.Code);
        if (!/^\d{4}$/.test(code)) return null;
        // PeriodicCallAuctionTrading 含「*」表示同時為分盤集合競價。
        return { code, market: "TWSE", srcName: String(r.Name || "").trim(), periodic: String(r.PeriodicCallAuctionTrading || "").includes("*") };
      }).filter(Boolean);
    });
    const changedTpex = await survFetchRecords("changedTpex", today, "TPEx 全額交割", warnings, async () => {
      const rows = await fetchJsonWithRetry("https://www.tpex.org.tw/openapi/v1/tpex_cmode");
      const sourceDate = latestUpstreamDate(rows, (r) => r.Date, today); // 同上：不硬比對日曆今天
      if (!sourceDate) return [];
      return (rows || [])
        .filter((r) => ["Ｙ", "Y"].includes(String(r.AlteredTrading || "").trim()) && toCompactDate(r.Date || "") === sourceDate) // 變更交易方法＝全額交割
        .map((r) => {
          const code = cleanCode(r.SecuritiesCompanyCode);
          if (!/^\d{4}$/.test(code)) return null;
          return { code, market: "TPEx", srcName: String(r.CompanyName || "").trim(), periodic: String(r.PeriodicTrading || "").trim() !== "", asOf: sourceDate };
        }).filter(Boolean);
    });
    // 上櫃兩類的資料日若落後查詢日（非交易日、或當日尚未公布），必須明講——否則使用者會
    // 以為「上櫃今天真的沒有鉅額／全額交割」。只在「確實有資料但日期較舊」時警告；
    // 完全沒有列時無法分辨「當天真的沒有」與「上游還沒公布」，不編造結論。
    for (const [label, records] of [["鉅額交易", blockTpex], ["全額交割", changedTpex]]) {
      const sourceDate = records.find((record) => record.asOf)?.asOf || "";
      if (sourceDate && sourceDate !== today) {
        warnings.push(`上櫃${label}目前是 ${compactToSlashDate(sourceDate)} 的公布資料（查詢日 ${compactToSlashDate(today)}）。`);
      }
    }

    const changedMap = new Map();
    for (const rec of [...changedTwse, ...changedTpex]) if (!changedMap.has(rec.code)) changedMap.set(rec.code, rec);
    const changedTrading = [...changedMap.values()]
      .map((r) => {
        const e = enrich(r.code);
        const found = e.exchange !== undefined || Number.isFinite(e.price);
        // 全額交割股偶爾不在整批報價裡：名稱／交易所用來源資料補回，避免顯示成代號或誤判市場。
        return { ...r, ...e, exchange: e.exchange || r.market, name: found ? e.name : (r.srcName || r.code) };
      })
      .sort((a, b) => String(a.code).localeCompare(String(b.code)));

    // STOCK_DAY_ALL 是整批端點，但個別股票可能仍停在更早日期；若只拿市場眾數當行情日，
    // 會出現卡片顯示舊價、右側 MIS 顯示新價，卻都被冠上同一個日期。這裡一次批次抓齊名單代號，
    // 只接受「不晚於查詢日、且不比該檔整批資料更舊」的成交價，讓卡片與右側明細使用相同語意。
    const quoteGroups = [aboutToDispose, inDisposition, aboutToRelease, attention, blockTrades, changedTrading];
    const itemsByCode = new Map();
    for (const group of quoteGroups) {
      for (const item of group) {
        if (!itemsByCode.has(item.code)) itemsByCode.set(item.code, new Set());
        itemsByCode.get(item.code).add(item);
      }
    }
    if (itemsByCode.size) {
      try {
        const realtimeRows = await fetchMisQuotes([...itemsByCode.keys()], reference);
        const realtimeByCode = new Map();
        for (const row of realtimeRows) {
          const code = cleanCode(row.c);
          if (!code) continue;
          realtimeByCode.set(code, normalizeMisQuote(row, reference.byCode.get(code)));
        }
        for (const [code, items] of itemsByCode) {
          const realtime = realtimeByCode.get(code);
          const realtimeDay = toCompactDate(realtime?.rawDate || realtime?.asOf || "");
          const referenceQuote = reference.byCode.get(code);
          const referenceDay = toCompactDate(referenceQuote?.rawDate || referenceQuote?.asOf || "");
          if (
            !realtime || realtime.priceOrigin !== "mis-z" || !Number.isFinite(realtime.price) ||
            !realtimeDay || realtimeDay > today || (referenceDay && realtimeDay < referenceDay)
          ) continue;
          const fields = surveillanceQuoteFields(realtime, code);
          // MIS 沒有發行股數，無法重算週轉率；保留整批行情已算出的值。
          delete fields.turnover;
          for (const item of items) Object.assign(item, fields);
        }
      } catch (error) {
        warnings.push(`即時行情抓取失敗（${error.message}），卡片暫以逐檔標示日期的官方收盤價顯示。`);
      }
    }

    const allQuoteItems = quoteGroups.flat();
    const boardQuoteDate = resolveSurveillanceQuoteDate(allQuoteItems, resolveMarketCloseDate(reference));
    for (const item of allQuoteItems) {
      const itemQuoteDate = toCompactDate(item.quoteAsOf || item.quoteTimestamp || "");
      item.quoteDateMismatch = Boolean(itemQuoteDate && boardQuoteDate && itemQuoteDate !== boardQuoteDate);
      item.quoteLagging = Boolean(itemQuoteDate && boardQuoteDate && itemQuoteDate < boardQuoteDate);
    }

    // ---- 歷史快照差異：今日新進/出關、注意升溫、連續天數 ----
    // 抓取失敗要**分類別**看。舊寫法一刀切（任何來源失敗 → prev 設 null、整份歷史停更），
    // 在「TWSE 注意股端點長期只回空白哨兵列」被揭露出來之後（見 twseNoticeRowsOrNull），
    // 等於把新進／出關／連 N 天／接近處置門檻**永久關掉**——而處置、全額交割、鉅額那幾類的
    // 資料其實是完整的，沒有理由陪葬。
    //   失敗的類別 → 不比對（避免把抓不到誤判成出關），也不寫進今天的快照（避免明天看到假新進）。
    //   成功的類別 → 照常比對與落盤。
    const failedFields = new Set();
    for (const warning of warnings) {
      const at = warning.indexOf("抓取失敗：");
      if (at < 0) continue;
      const label = warning.slice(0, at);
      for (const { field, match } of SURVEILLANCE_HISTORY_FIELDS) if (match.test(label)) failedFields.add(field);
    }
    const hadHardFailure = failedFields.size > 0;
    if (hadHardFailure) {
      const names = SURVEILLANCE_HISTORY_FIELDS
        .filter(({ field }) => failedFields.has(field))
        .map(({ match }) => String(match.source));
      warnings.push(`${names.join("、")}的公告來源目前沒有可用資料，這幾類本次不更新每日歷史、也不計算出關`
        + "（避免把抓取失敗誤判成名單異動）；其餘類別照常比對。");
    }
    const history = await loadSurveillanceHistory();
    const pastDates = Object.keys(history).filter((d) => d < today).sort();
    const comparisonAsOf = pastDates.length ? pastDates.at(-1) : "";
    const prev = comparisonAsOf ? history[comparisonAsOf] : null;
    // 兩種問題要分開，否則會關掉本來可信的資訊：
    //  (a) 對照快照**根本沒有這個欄位**（先前那一輪失敗被省略）→ 完全不能比，
    //      否則今天整批都會被標成「新進」。
    //  (b) 這一輪某個來源抓不到 → 該市場的代號今天整批缺席。這時
    //      **「新進」與「連 N 天」仍然可信**——今天出現在名單上的代號，它前一份快照在不在，
    //      是查得到的事實（缺席的市場在雙邊都缺席，不會產生假訊號）；
    //      但**「出關」不可信**，因為代號消失可能只是因為抓不到，不是真的解除。
    // 實例：TWSE 注意股端點長期只回哨兵列，歷史快照裡本來就只有上櫃代號，
    // 那 14 檔上櫃注意股的連續天數是真的，沒有理由一起關掉。
    // 還有第三個條件：**名單組成必須一致**。拿「缺了上市那一半」的名單跟「完整」的名單比，
    // 會把整批上市股當成新進。所以快照要記下當時哪幾類是不完整的（partial），
    // 只在組成相同時才比對。這讓長期缺一個市場的類別（例如上市注意股端點一直只回哨兵列）
    // 仍然能對上櫃那半算連續天數，而不是整個功能停擺；等哪天上市端點恢復，
    // 組成不一致會自動擋掉那一次比對，不會爆出一批假新進。
    // 而且組成不一致的風險是**單向**的：
    //   對照不完整 ＋ 今天完整 → 對照缺的那些代號今天全部看起來像「新進」→ 必須擋。
    //   對照完整 ＋ 今天不完整 → 今天的代號是對照的子集，「它昨天在不在」照樣查得到 → 可以比。
    // （這與 D-24 的裁決同一個形狀：看起來對稱的兩種情形，實際上只有一邊會產生假訊號。）
    const prevPartial = new Set(prev?.partial || []);
    const canCompare = (field) => Boolean(prev) && prev[field] !== undefined
      && !(prevPartial.has(field) && !failedFields.has(field));
    const canTrustRemovals = (field) => canCompare(field) && !failedFields.has(field);
    const comparisonIsPreviousTradingDay = Boolean(
      comparisonAsOf && resolveNextTradingDate(comparisonAsOf, tradingCalendar).date === today
    );
    // 連續天數只沿著相鄰「排定交易日」快照往回數；漏開一天或週末快照都不能虛增連續日。
    const consecutiveDays = (code, field) => consecutiveListDays(history, today, tradingCalendar.holidayRows, code, field);
    const dispItems = [...aboutToDispose, ...inDisposition]; // aboutToRelease 與 inDisposition 共用同一批物件
    const dispCodesToday = new Set(dispItems.map((i) => i.code));
    const newLabelFor = () => (comparisonIsPreviousTradingDay ? "今日新進" : `較 ${compactToIsoDate(comparisonAsOf)} 新增`);
    const compareDisposition = canCompare("disposition");
    for (const it of dispItems) {
      it.isNew = compareDisposition ? !(prev.disposition || []).includes(it.code) : false;
      it.newLabel = it.isNew ? newLabelFor() : "";
    }
    const compareAttention = canCompare("attention");
    for (const it of attention) {
      const prevCount = compareAttention ? prev.attention?.[it.code] : undefined;
      it.isNew = compareAttention ? !(prev.attention && it.code in prev.attention) : false;
      it.newLabel = it.isNew ? newLabelFor() : "";
      it.daysOnList = compareAttention ? consecutiveDays(it.code, "attention") : null;
      const rising = comparisonIsPreviousTradingDay && prevCount != null && Number(it.count || 0) > Number(prevCount);
      // 接近處置門檻（謹慎、僅供參考）：注意累計次數偏高，或連續多日在注意且次數還在升。
      // 累計次數是這一輪官方給的，即使比對不成立也仍然可信，所以那一半照算。
      it.nearDisposition = Number(it.count || 0) >= 3 || (rising && Number(it.daysOnList || 0) >= 2);
    }
    const compareChanged = canCompare("changed");
    for (const it of changedTrading) {
      it.isNew = compareChanged ? !(prev.changed || []).includes(it.code) : false;
      it.newLabel = it.isNew ? newLabelFor() : "";
    }
    const prevDisp = new Set(compareDisposition ? prev.disposition || [] : []);
    const enteredSinceComparison = compareDisposition ? [...dispCodesToday].filter((c) => !prevDisp.has(c)).length : 0;
    // 出關必須用更嚴的判準：代號從名單消失，可能只是這一輪抓不到。
    const releasedSinceComparison = canTrustRemovals("disposition")
      ? [...prevDisp].filter((c) => !dispCodesToday.has(c)).length
      : 0;
    const enteredToday = comparisonIsPreviousTradingDay ? enteredSinceComparison : 0;
    const releasedToday = comparisonIsPreviousTradingDay ? releasedSinceComparison : 0;

    // 落盤時把「哪幾類不完整」一起記下來（partial），組成不同的兩份名單才不會被拿來互比。
    // 不完整的那一類仍然寫入——長期缺一個市場時（例如上市注意股端點只回哨兵列）省略會讓
    // 隔天完全比不了，寫進去反而能讓上櫃那半持續算連續天數。
    // 同一交易日先抓到的真實資料不因後來失敗而丟掉，所以用 merge 而不是覆寫。
    if (todayIsTradingDay) {
      const snapshot = {
        disposition: [...dispCodesToday],
        attention: Object.fromEntries(attention.map((i) => [i.code, Number(i.count || 1)])),
        changed: changedTrading.map((i) => i.code),
        block: blockTrades.map((i) => i.code),
      };
      history[today] = mergeSurveillanceDaySnapshot(history[today], snapshot, failedFields);
      for (const k of Object.keys(history).sort().slice(0, -45)) delete history[k];
      await saveSurveillanceHistory();
    } else if (!holidayYearUncovered) {
      // 只有在「表確實涵蓋今年」時才敢說今天不是交易日；涵蓋範圍外的情形上面已經推過
      // 一條講「無法確認」的警語，不可再補一句斷言（那正是這條要修掉的說話方式）。
      warnings.push("今天不是排定交易日，本次只顯示公告，不新增每日快照或連續日數。");
    }

    const value = {
      ok: true,
      asOf: compactToIsoDate(today),
      queryDate: compactToIsoDate(today),
      quoteAsOf: compactToIsoDate(boardQuoteDate),
      nextTradingDate: compactToIsoDate(nextTradingDate),
      comparisonAsOf: compactToIsoDate(comparisonAsOf),
      comparisonIsPreviousTradingDay,
      generatedAt: new Date().toISOString(),
      counts: {
        aboutToDispose: aboutToDispose.length,
        inDisposition: inDisposition.length,
        aboutToRelease: aboutToRelease.length,
        attention: attention.length,
        blockTrades: blockTrades.length,
        changedTrading: changedTrading.length,
      },
      aboutToDispose, inDisposition, aboutToRelease, attention, blockTrades, changedTrading,
      // 「有沒有可用的歷史比對」——至少一個類別真的比對得出來才算，不是單看 prev 存不存在。
      hasHistory: SURVEILLANCE_HISTORY_FIELDS.some(({ field }) => canCompare(field)),
      // 完全無法比對的類別（對照快照缺該欄位）：這些的「新進」一律不標。
      staleHistoryFields: SURVEILLANCE_HISTORY_FIELDS.filter(({ field }) => !canCompare(field)).map(({ field }) => field),
      // 可以比「新進」但不能比「出關」的類別（這一輪來源抓不到，代號消失不代表解除）。
      unreliableRemovalFields: SURVEILLANCE_HISTORY_FIELDS
        .filter(({ field }) => canCompare(field) && !canTrustRemovals(field)).map(({ field }) => field),
      enteredToday,
      releasedToday,
      enteredSinceComparison,
      releasedSinceComparison,
      warnings: unique(warnings),
    };
    // 有「硬失敗」（連同日 last-good 都沒有）時縮短快取，讓它 2 分鐘後就重試、別卡 10 分鐘。
    surveillanceBoardCache = { key: today, value, expiresAt: Date.now() + (hadHardFailure ? 2 : 10) * 60 * 1000 };
    return value;
  }

  function getSurveillanceBoardSingleFlight(dateCompact) {
    const key = dateCompact ? toCompactDate(dateCompact) : toTaipeiCompactDate();
    return singleFlight(surveillanceBoardInFlight, key, () => getSurveillanceBoard(key));
  }

  const cachedBoard = () => surveillanceBoardCache.value;

  return {
    surveillanceHistoryPath, loadSurveillanceHistory, survFetchRecords, getSurveillanceBoard,
    getSurveillanceBoardSingleFlight, cachedBoard
  };
}
