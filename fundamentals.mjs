import { createDividendSchedule, DIVIDEND_SOURCES, DIVIDEND_HISTORY_MAX_EVENTS_PER_CODE } from "./dividend-schedule.mjs";
import { fetchJsonWithRetry } from "./upstream-json.mjs";
import { createFundamentalsCache } from "./market-cache.mjs";
import { cleanCode, parseNumber } from "./quote-quality.mjs";
import { isValidCompactCalendarDate, officialSourceDate, unique } from "./verification-calendar.mjs";
import { rocYearToWestern, toTaipeiCompactDate, compactToSlashDate } from "./date-utils.mjs";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

// ===== 基本面（月營收／EPS／估值／除權息）=====
// 一律走官方 OpenAPI（欄名為 2026-07-02 實測真值，TWSE/TPEx 常不一致、還有官方拼錯的欄位）。
// 月營收與 EPS 端點「只回最新一期」→ 每抓到新的資料年月/年季就寫進
// .data/fundamentals-cache.json 累積歷史（技術頁長條圖用；冷啟動時歷史會從部署日開始長出來）。
// 民國 5 碼年月 "11505" → "2026-05"
export function rocYearMonthToIso(value) {
  const m = String(value || "").trim().match(/^(\d{2,3})(\d{2})$/);
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) return "";
  return `${rocYearToWestern(m[1])}-${m[2]}`;
}

export function createFundamentals({
  dataDir, writeFileAtomic, trackBackgroundTask, parsePercentNumber,
  assertReasonableSnapshotSize, getCompanyDirectory, sidecarState, loadSidecarJson,
  sidecarReadOnlyWarning, openapiHeaders
}) {
  const {
    fetchFundamentalsSource, fundamentalsSourceState, resetFundamentalsSourceCacheForTest,
    peekDividends, storeDividends,
  } = createFundamentalsCache();
  const fundamentalsHistoryPath = join(dataDir, "fundamentals-cache.json");
  let fundamentalsHistory = null;
  let fundamentalsHistoryPromise = null;

  // single-flight：月營收與 EPS 的 append 會在 Promise.all 裡「並發」第一次載入，
  // 若各自惰性初始化，後完成的會把先完成那邊剛寫入的快照整個蓋掉。
  function loadFundamentalsHistory() {
    fundamentalsHistoryPromise ||= (async () => {
      const loaded = await loadSidecarJson(fundamentalsHistoryPath, "fundamentals-cache.json");
      sidecarState.fundamentals = { readOnly: loaded.readOnly, reason: loaded.reason };
      fundamentalsHistory = loaded.value;
      fundamentalsHistory.revenue ||= {};
      fundamentalsHistory.eps ||= {};
      fundamentalsHistory.valuation ||= {};
      fundamentalsHistory.dividends ||= {};
      // 官方除權除息計算結果表（TWT49U）的歸檔：與「預告」分開存，
      // 免得事後結果的欄位被預告表的 withdrawn／formulaComplete 邏輯掃到。
      fundamentalsHistory.corporateActionResults ||= {};
      fundamentalsHistory.corporateActionResultMonths ||= {};
      return fundamentalsHistory;
    })();
    return fundamentalsHistoryPromise;
  }
  async function saveFundamentalsHistory() {
    if (sidecarState.fundamentals.readOnly) {
      sidecarReadOnlyWarning("fundamentals-cache.json");
      return false;
    }
    try {
      await mkdir(dataDir, { recursive: true });
      await writeFileAtomic(fundamentalsHistoryPath, JSON.stringify(fundamentalsHistory));
      return true;
    } catch (error) {
      console.warn("[Stock1] fundamentals-cache.json 寫入失敗（營收/EPS/估值/除息歷史這輪沒存到）：", error.message);
      return false;
    }
  }


  // 月營收（TWSE t187ap05_L＋TPEx mopsfin_t187ap05_O，兩邊都是中文欄名且同名）。
  // 注意：月初～約 10 日官方仍是「上上月」資料，UI 一律顯示實際資料年月、不要寫死「上月」。
  async function getMonthlyRevenue() {
    return fetchFundamentalsSource("revenue", 6 * 3600e3, async () => {
      const map = new Map();
      const results = await Promise.allSettled([
        fetchJsonWithRetry("https://openapi.twse.com.tw/v1/opendata/t187ap05_L", { headers: openapiHeaders }),
        fetchJsonWithRetry("https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap05_O", { headers: openapiHeaders }),
      ]);
      for (const result of results) {
        if (result.status !== "fulfilled" || !Array.isArray(result.value)) continue;
        for (const row of result.value) {
          const code = cleanCode(row["公司代號"]);
          if (!/^\d{4}$/.test(code)) continue;
          const yearMonth = rocYearMonthToIso(row["資料年月"]);
          const revenue = parseNumber(row["營業收入-當月營收"]); // 千元
          if (!yearMonth || !Number.isFinite(revenue)) continue;
          map.set(code, {
            yearMonth,
            revenue,
            mom: parsePercentNumber(row["營業收入-上月比較增減(%)"]),
            yoy: parsePercentNumber(row["營業收入-去年同月增減(%)"]),
            cumYoy: parsePercentNumber(row["累計營業收入-前期比較增減(%)"]),
          });
        }
      }
      if (map.size) await appendFundamentalsHistory("revenue", map, (item) => item.yearMonth, 13);
      return map;
    });
  }

  // 季 EPS。TWSE 與 TPEx 欄名不同：`基本每股盈餘(元)`+`公司代號` vs `基本每股盈餘`+`SecuritiesCompanyCode`。
  async function getQuarterlyEps() {
    return fetchFundamentalsSource("eps", 12 * 3600e3, async () => {
      const map = new Map();
      const [twse, tpex] = await Promise.allSettled([
        fetchJsonWithRetry("https://openapi.twse.com.tw/v1/opendata/t187ap14_L", { headers: openapiHeaders }),
        fetchJsonWithRetry("https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap14_O", { headers: openapiHeaders }),
      ]);
      const ingest = (rows, codeField, epsField, yearField) => {
        if (!Array.isArray(rows)) return;
        for (const row of rows) {
          const code = cleanCode(row[codeField]);
          if (!/^\d{4}$/.test(code)) continue;
          const year = Number(String(row[yearField] || "").trim());
          const quarter = Number(String(row["季別"] || "").trim());
          const eps = parseNumber(row[epsField]);
          if (!year || !Number.isInteger(quarter) || quarter < 1 || quarter > 4 || !Number.isFinite(eps)) continue;
          map.set(code, { period: `${rocYearToWestern(year)}Q${quarter}`, eps });
        }
      };
      if (twse.status === "fulfilled") ingest(twse.value, "公司代號", "基本每股盈餘(元)", "年度");
      if (tpex.status === "fulfilled") ingest(tpex.value, "SecuritiesCompanyCode", "基本每股盈餘", "Year");
      if (map.size) await appendFundamentalsHistory("eps", map, (item) => item.period, 9);
      return map;
    });
  }

  // 本益比／殖利率／股價淨值比（日更；虧損股 PE 官方給空值 → null）。TPEx 版多每股股利。
  async function getValuations() {
    return fetchFundamentalsSource("valuation", 3600e3, async () => {
      const map = new Map();
      const [twse, tpex] = await Promise.allSettled([
        fetchJsonWithRetry("https://openapi.twse.com.tw/v1/exchangeReport/BWIBBU_ALL", { headers: openapiHeaders }),
        fetchJsonWithRetry("https://www.tpex.org.tw/openapi/v1/tpex_mainboard_peratio_analysis", { headers: openapiHeaders }),
      ]);
      if (twse.status === "fulfilled" && Array.isArray(twse.value)) {
        for (const row of twse.value) {
          const code = cleanCode(row.Code);
          if (!/^\d{4}$/.test(code)) continue;
          map.set(code, {
            pe: parseNumber(row.PEratio),
            dividendYield: parseNumber(row.DividendYield),
            pbr: parseNumber(row.PBratio),
            dps: null,
            asOf: officialSourceDate(String(row.Date ?? "")),
          });
        }
      }
      if (tpex.status === "fulfilled" && Array.isArray(tpex.value)) {
        for (const row of tpex.value) {
          const code = cleanCode(row.SecuritiesCompanyCode);
          if (!/^\d{4}$/.test(code)) continue;
          map.set(code, {
            pe: parseNumber(row.PriceEarningRatio),
            dividendYield: parseNumber(row.YieldRatio),
            pbr: parseNumber(row.PriceBookRatio),
            dps: parseNumber(row.DividendPerShare),
            asOf: officialSourceDate(String(row.Date ?? "")),
          });
        }
      }
      if (map.size) {
        await appendFundamentalsHistory(
          "valuation",
          map,
          (item) => item.asOf,
          7,
        );
      }
      return map;
    });
  }

  // 除權息公告只存在「未來滾動窗」，除息日一過官方端點就查不到了 → 見一筆存一筆。
  // 這是日後把還原權息從「>10.5% 跳空猜測」升級成「官方日期＋金額精確校正」的資料地基。
  let dividendHistoryMutationQueue = Promise.resolve();
  let dividendHistoryMutationPendingCount = 0;
  function appendDividendHistory(map, options = {}) {
    dividendHistoryMutationPendingCount += 1;
    const operation = dividendHistoryMutationQueue.then(
      () => appendDividendHistoryNow(map, options),
      () => appendDividendHistoryNow(map, options),
    );
    dividendHistoryMutationQueue = operation
      .catch(() => {})
      .finally(() => {
        dividendHistoryMutationPendingCount = Math.max(0, dividendHistoryMutationPendingCount - 1);
      });
    return operation;
  }

  async function appendDividendHistoryNow(map, { successfulSources = [] } = {}) {
    const history = await loadFundamentalsHistory();
    history.dividends ||= {};
    let dirty = false;
    const observedAt = new Date().toISOString();
    const today = toTaipeiCompactDate();
    const seen = new Set();
    for (const [code, list] of map) {
      const slot = (history.dividends[code] ||= {});
      for (const item of list) {
        if (!item.exDate) continue;
        if (item.source) seen.add(`${item.source}:${code}:${item.exDate}`);
        const kind = String(item.kind || "");
        const hasFiniteField = (value) => value !== null && value !== undefined
          && String(value).trim() !== "" && Number.isFinite(Number(value)) && Number(value) >= 0;
        const hasSubscriptionRatio = hasFiniteField(item.subscriptionRatio);
        const subscriptionRatio = item.subscriptionRatio == null ? 0 : Number(item.subscriptionRatio);
        const formulaComplete = (
          // 同一代號同一除權息日出現多列時，下面的 slot[item.exDate] 是**後者覆蓋前者**，
          // 會靜默丟掉另外那一半（例如上游把除權息拆成「除權一列＋除息一列」），
          // 於是參考價只用半個事件算出來，卻蓋著 formulaComplete=true 與 official 章。
          // 目前實測 0 次（見 normalizeDividendMarketRows），但真的發生時是無聲的錯答案，
          // 所以一律當成算不出來——unresolved 優於算錯。合併公式等確認上游真的拆列再做。
          !item.duplicateRows
          && (!kind.includes("息") || hasFiniteField(item.cashDividend))
          && (!kind.includes("權") || hasFiniteField(item.stockRatio) || hasSubscriptionRatio)
          && Number.isFinite(subscriptionRatio)
          && subscriptionRatio >= 0
          && (subscriptionRatio === 0 || hasFiniteField(item.subscriptionPrice))
        );
        const next = {
          kind: item.kind,
          cashDividend: item.cashDividend,
          stockRatio: item.stockRatio,
          subscriptionRatio: item.subscriptionRatio,
          subscriptionPrice: item.subscriptionPrice,
          source: item.source || "",
          schemaVersion: 2,
          formulaComplete,
          status: "active",
        };
        const previous = slot[item.exDate];
        const changed = !previous || Object.entries(next).some(([key, value]) => previous[key] !== value);
        if (changed || previous?.lastSeenAt !== observedAt) {
          slot[item.exDate] = {
            ...next,
            observedAt: changed ? observedAt : previous.observedAt || observedAt,
            lastSeenAt: observedAt,
            revision: changed && previous ? Math.max(1, Number(previous.revision) || 1) + 1 : Math.max(1, Number(previous?.revision) || 1),
          };
          dirty = true;
        }
      }
      const keys = Object.keys(slot).sort();
      // 每檔保留幾筆事件。40 是與官方計算結果表（corporateActionResults，下方同名上限）
      // 對齊的數字，理由在那裡寫過：月配息 ETF 兩年就累積 24 筆，12 筆會把還原需要的資料吃掉。
      //
      // 這一份比結果表更不能省：**TWT48U_ALL 是滾動未來窗，除息日一過就查不到**
      // （見 DIVIDEND_SOURCES 的註解），被淘汰掉就是永久消失、沒有任何端點補得回來；
      // 而 TWT49U 只涵蓋上市，**上櫃的月配 ETF 只有這一份歸檔**。
      // 消費端（corporateActionHistoryForCode）要的窗是 13 個月到 5 年，12 筆遠遠不夠。
      //
      // 失效時完全沒有徵兆：corporateActionHistoryForCode 對「被淘汰掉」與「那天本來就沒事件」
      // 都回空陣列，unresolved 不會亮，補登提示（findMissingCorporateActions）也一起失效。
      while (keys.length > DIVIDEND_HISTORY_MAX_EVENTS_PER_CODE) {
        delete slot[keys.shift()];
        dirty = true;
      }
    }
    const sourceSet = new Set(successfulSources);
    if (sourceSet.size) {
      for (const [code, slot] of Object.entries(history.dividends)) {
        for (const [exDate, event] of Object.entries(slot || {})) {
          if (
            !sourceSet.has(event?.source)
            || event.status === "withdrawn"
            || exDate < today
            || seen.has(`${event.source}:${code}:${exDate}`)
          ) continue;
          slot[exDate] = {
            ...event,
            status: "withdrawn",
            withdrawnAt: observedAt,
            revision: Math.max(1, Number(event.revision) || 1) + 1,
          };
          dirty = true;
        }
      }
    }
    if (dirty) await saveFundamentalsHistory();
  }

  // 把「只有最新一期」的官方資料累積成歷史（同期去重、每檔只留最近 keep 期）。
  async function appendFundamentalsHistory(kind, map, periodOf, keep) {
    const history = await loadFundamentalsHistory();
    let dirty = false;
    const observedAt = new Date().toISOString();
    for (const [code, item] of map) {
      const slot = (history[kind][code] ||= {});
      const period = periodOf(item);
      if (!period) continue;
      const previous = slot[period];
      const changed = !previous || Object.entries(item).some(([key, value]) => previous[key] !== value);
      if (changed) {
        slot[period] = {
          ...item,
          observedAt,
          revision: previous ? Math.max(1, Number(previous.revision) || 1) + 1 : 1,
        };
        dirty = true;
      }
      const keys = Object.keys(slot).sort();
      while (keys.length > keep) {
        delete slot[keys.shift()];
        dirty = true;
      }
    }
    if (dirty) await saveFundamentalsHistory();
  }

  function fundamentalsHistoryList(kind, code) {
    const slot = fundamentalsHistory?.[kind]?.[code];
    if (!slot) return [];
    return Object.keys(slot).sort().map((period) => ({ period, ...slot[period] }));
  }

  function latestFundamentalsHistoryItem(kind, code) {
    const slot = fundamentalsHistory?.[kind]?.[code];
    if (!slot) return null;
    const period = Object.keys(slot).sort().at(-1);
    return period ? { period, ...slot[period] } : null;
  }

  function futureDividendHistory(code, today = toTaipeiCompactDate()) {
    const slot = fundamentalsHistory?.dividends?.[code];
    if (!slot) return [];
    return Object.keys(slot)
      .filter((exDate) => isValidCompactCalendarDate(exDate) && exDate >= today && slot[exDate]?.status !== "withdrawn")
      .sort()
      .map((exDate) => ({ exDate, ...slot[exDate] }));
  }

  async function buildFundamentals(codeRaw) {
    const code = cleanCode(codeRaw);
    const warnings = [];
    const [revenueMap, epsMap, valuationMap, dividendMap, companyDirectory] = await Promise.all([
      getMonthlyRevenue(),
      getQuarterlyEps(),
      getValuations(),
      getDividendSchedule(),
      getCompanyDirectory(),
    ]);
    await loadFundamentalsHistory();
    warnings.push(...(companyDirectory.warnings || []));
    const metaMap = companyDirectory.companyMeta;
    const meta = metaMap.get(code) || {};
    const liveRevenue = revenueMap.get(code) || null;
    const liveEps = epsMap.get(code) || null;
    const liveValuation = valuationMap.get(code) || null;
    const liveDividends = dividendMap.get(code) || null;
    const storedRevenue = liveRevenue ? null : latestFundamentalsHistoryItem("revenue", code);
    const storedEps = liveEps ? null : latestFundamentalsHistoryItem("eps", code);
    const storedValuation = liveValuation ? null : latestFundamentalsHistoryItem("valuation", code);
    const storedDividends = liveDividends ? [] : futureDividendHistory(code);
    const dividendSourceStatus = dividendMap.sourceStatus || {};
    const dividendSource = liveDividends?.find((item) => item?.source)?.source
      || storedDividends.find((item) => item?.source)?.source
      || companyDirectory.marketByCode?.get(code)
      || "";
    const dividendMarketStatus = dividendSource
      ? dividendSourceStatus[dividendSource] || (liveDividends ? "fresh" : "unavailable")
      : "";
    const dividendFreshnessStatus = dividendSource
      ? dividendMarketStatus === "fresh" ? "fresh" : dividendMarketStatus === "stale" || storedDividends.length ? "stale" : "unavailable"
      : Object.keys(dividendSourceStatus).length && Object.values(dividendSourceStatus).every((status) => status === "fresh")
        ? "fresh"
        : storedDividends.length ? "stale" : "unavailable";
    const revenue = liveRevenue || storedRevenue;
    const eps = liveEps || storedEps;
    const valuation = liveValuation || storedValuation;
    const dividends = liveDividends || storedDividends;
    // 這一輪來源失敗但快取還在（stale）：資料看起來「有」，其實是幾小時前抓到的。要說出來。
    const sourceStatus = {
      revenue: fundamentalsSourceState("revenue").status,
      eps: fundamentalsSourceState("eps").status,
      valuation: fundamentalsSourceState("valuation").status,
    };
    if (liveRevenue && sourceStatus.revenue === "stale") warnings.unshift("月營收來源這輪更新失敗，顯示的是最近一次成功抓到的資料（可能不是最新一期）。");
    if (liveEps && sourceStatus.eps === "stale") warnings.unshift("EPS 來源這輪更新失敗，顯示的是最近一次成功抓到的資料（可能不是最新一季）。");
    if (liveValuation && sourceStatus.valuation === "stale") warnings.unshift("本益比／殖利率來源這輪更新失敗，顯示的是最近一次成功抓到的資料。");
    if (!liveRevenue && storedRevenue) warnings.unshift(`月營收來源暫時抓不到，已沿用本機最後保存的 ${storedRevenue.yearMonth || storedRevenue.period} 資料。`);
    if (!liveEps && storedEps) warnings.unshift(`EPS 來源暫時抓不到，已沿用本機最後保存的 ${storedEps.period} 資料。`);
    if (!liveValuation && storedValuation) warnings.unshift(`本益比／殖利率來源暫時抓不到，已沿用本機最後保存的 ${compactToSlashDate(storedValuation.asOf || storedValuation.period)} 資料。`);
    // 比率量級異常是「資料可能整批算錯」等級的事，優先於各來源的新鮮度警告。
    for (const warning of dividendMap.shapeWarnings || []) warnings.unshift(warning);
    const dividendSourcesToWarn = dividendSource
      ? [dividendSource]
      : Object.keys(DIVIDEND_SOURCES).filter((source) => dividendSourceStatus[source] !== "fresh");
    for (const source of dividendSourcesToWarn) {
      const status = dividendSourceStatus[source] || "unavailable";
      const label = DIVIDEND_SOURCES[source]?.label || source;
      if (status === "stale") {
        warnings.unshift(`${label}除權息公告暫時更新失敗，已沿用最近一次成功抓取的資料。`);
      } else if (status === "unavailable") {
        const hasStoredSource = storedDividends.some((item) => !item?.source || item.source === source);
        warnings.unshift(hasStoredSource
          ? `${label}除權息公告暫時抓不到，已沿用本機最後保存的未來公告。`
          : `${label}除權息公告抓取失敗，目前無法確認是否有未來公告，稍後會自動重試。`);
      }
    }
    if (!revenue && !revenueMap.size) warnings.push("月營收來源暫時抓不到，稍後會自動重試。");
    if (!eps && !epsMap.size) warnings.push("EPS 來源暫時抓不到，稍後會自動重試。");
    if (!valuation && !valuationMap.size) warnings.push("本益比／殖利率來源暫時抓不到，稍後會自動重試。");
    return {
      ok: true,
      generatedAt: new Date().toISOString(),
      code,
      sourceStatus,
      shortName: meta.shortName || "",
      industry: meta.industry || "",
      revenue: revenue ? { latest: revenue, history: fundamentalsHistoryList("revenue", code), stale: !liveRevenue || sourceStatus.revenue === "stale" } : null,
      eps: eps ? { latest: eps, history: fundamentalsHistoryList("eps", code), stale: !liveEps || sourceStatus.eps === "stale" } : null,
      valuation: valuation ? { ...valuation, stale: !liveValuation || sourceStatus.valuation === "stale" } : null,
      dividends,
      freshness: {
        revenue: { status: liveRevenue ? sourceStatus.revenue : storedRevenue ? "stale" : "unavailable", asOf: revenue?.yearMonth || revenue?.period || null },
        eps: { status: liveEps ? sourceStatus.eps : storedEps ? "stale" : "unavailable", asOf: eps?.period || null },
        valuation: { status: liveValuation ? sourceStatus.valuation : storedValuation ? "stale" : "unavailable", asOf: valuation?.asOf || valuation?.period || null },
        dividends: { status: dividendFreshnessStatus, asOf: dividends[0]?.exDate || null },
      },
      warnings: unique(warnings),
    };
  }

  const { getDividendSchedule, peekDividendSchedule } = createDividendSchedule({
    trackBackgroundTask, assertReasonableSnapshotSize, peekDividends, storeDividends,
    appendDividendHistory, openapiHeaders
  });

  const currentHistory = () => fundamentalsHistory;
  const dividendWrites = () => dividendHistoryMutationQueue;
  const pendingDividendWrites = () => dividendHistoryMutationPendingCount;

  return {
    fundamentalsSourceState, resetFundamentalsSourceCacheForTest, fundamentalsHistoryPath,
    loadFundamentalsHistory, saveFundamentalsHistory, getMonthlyRevenue, getQuarterlyEps,
    getValuations, appendDividendHistory, buildFundamentals, getDividendSchedule,
    peekDividendSchedule, currentHistory, dividendWrites, pendingDividendWrites
  };
}
