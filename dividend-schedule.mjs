import { fetchJsonWithRetry } from "./upstream-json.mjs";
import { cleanCode, parseNumber } from "./quote-quality.mjs";
import { officialSourceDate } from "./verification-calendar.mjs";
import { toTaipeiCompactDate } from "./date-utils.mjs";

// 未來除權息日程（TWSE TWT48U_ALL 滾動未來窗＋TPEx tpex_exright_prepost）。
// 兩市場各自 single-flight＋last-good：一邊故障不會把另一邊的半包結果凍結六小時。
const DIVIDEND_SCHEDULE_TTL_MS = 6 * 3600e3;
const DIVIDEND_SCHEDULE_DEGRADED_TTL_MS = 30 * 1000;
export const DIVIDEND_SOURCES = {
  TWSE: { url: "https://openapi.twse.com.tw/v1/exchangeReport/TWT48U_ALL", label: "上市" },
  TPEx: { url: "https://www.tpex.org.tw/openapi/v1/tpex_exright_prepost", label: "上櫃" },
};
export function normalizeDividendKind(value) {
  const text = String(value || "").replace(/除/g, "").trim();
  if (text.includes("權") && text.includes("息")) return "除權息";
  if (text.includes("權")) return "除權";
  if (text.includes("息")) return "除息";
  return text ? `除${text}` : "";
}

// 單次無償配股率／現增比率大於 1（＝配股超過 100%）本來就極罕見。真正要防的不是罕見事件，
// 是**上游把單位從「比率」改成「每仟股股數」**：欄位名叫 Ratio，但同一份報表的網頁版是以
// 「每仟股無償配股（股）」呈現，兩者差 100 倍。若上游改版，referencePrice 的除數會從 1.1 變成 101，
// 整段 K 線塌陷，而且 formulaComplete 仍是 true、source 仍蓋著 official 章——不會有任何告警。
//
// 下游（plausibleShareFactor / officialCorporateActionRatio）已經會把 >1 當成「推導不出來」而
// 走未定案，所以災難分支已經擋住了。這裡補的是**告警**：讓它在資料進來的當下就喊出來，
// 而不是等使用者發現整條均線塌了才去讀 JSON。
//
// 2026-07-27 實測（TWSE 125 筆＋TPEx 138 筆預告）：29 筆真實配股全部落在 (0, 1)，最大 0.5；
// 並用官方計算結果表反推驗證 7 個案例，比率單位算出的參考價與交易所公布值誤差都 ≤ 0.01
// （7740 熙特爾：(157−2.05)/1.12782 = 137.39，官方 137.38）。單位確認是比率。
// 2026-08-21 重新校準：**1 是錯的**。它是 2026-07-27 那次量測的樣本上限（29 筆最大 0.5）
// 被當成了領域性質，但真實市場會出現超過 100% 的無償配股。實測三筆：
//   TWSE 6669 緯穎 1.9827946、TPEx 5314 世紀* 3.15702936、TPEx 8084 巨虹（現增）1.51393639。
// 用官方參考價反推驗證過 5314（除權日 2026-08-14 已過，官方數字已存在）：
//   前收 61.30 ÷ (1 + 3.15702936) = 14.746，官方參考價 14.75（8/14 收 16.20 − 漲跌 1.45）。
//   誤差 0.004——比率確實是比率，公式在 >1 完全成立，1 這個位置沒有任何不連續。
// 新的 10 是「單筆絕對不可能是比率」的線（＝1000% 配股）。單位改版的偵測改由
// dividendRatioUnitLooksShifted() 的分佈檢查負責，見下方註解。
export const DIVIDEND_RATIO_MAX_PLAUSIBLE = 10;

// 單筆超標＝罕見但合法的大額配股；**整份分佈一起位移＝上游換了單位**。
// 這是兩件事，用同一個閾值兩邊都會做錯：
//   閾值設 1 → 把真實的 315% 配股誤報成單位改版（2026-08-21 實際發生，test:live 轉紅）。
//   閾值放寬 → 單位改版會從底下溜過去（0.0089 的比率換成每仟股股數只有 8.9，小於 10）。
// 中位數對離群值免疫，正好是這裡要的：比率單位下中位數必然遠小於 1
// （實測 TWSE 26 筆非零、TPEx 25 筆非零，主體都落在 0.0089～0.5），
// 每仟股股數單位下則會整個跳到數十以上。
function dividendRatioUnitLooksShifted(ratios) {
  const values = ratios.filter((value) => Number.isFinite(value) && value > 0).sort((a, b) => a - b);
  // 樣本太少時中位數沒有意義（單一筆大額配股就會讓它超過 1）——那種情況交給單筆門檻。
  if (values.length < 8) return false;
  const middle = Math.floor(values.length / 2);
  const median = values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2;
  return median >= 1;
}
// 每檔除權息事件的歸檔上限。與官方計算結果表（corporateActionResults）的 40 對齊——
// 月配息 ETF 兩年就累積 24 筆，舊的 12 筆會把還原需要的資料吃掉。
export const DIVIDEND_HISTORY_MAX_EVENTS_PER_CODE = 40;
function implausibleDividendRatioLabel(item) {
  const stockRatio = Number(item?.stockRatio);
  const subscriptionRatio = Number(item?.subscriptionRatio);
  if (Number.isFinite(stockRatio) && stockRatio > DIVIDEND_RATIO_MAX_PLAUSIBLE) return `無償配股率 ${stockRatio}`;
  if (Number.isFinite(subscriptionRatio) && subscriptionRatio > DIVIDEND_RATIO_MAX_PLAUSIBLE) return `現增比率 ${subscriptionRatio}`;
  return "";
}

export function normalizeDividendMarketRows(source, rows, today = toTaipeiCompactDate(), warnings = []) {
  if (!Array.isArray(rows) || !rows.length) throw new Error(`${DIVIDEND_SOURCES[source].label}除權息來源回傳空資料`);
  const archiveMap = new Map();
  const futureMap = new Map();
  const implausible = [];
  const observedRatios = [];
  for (const row of rows) {
    const code = cleanCode(source === "TWSE" ? row.Code : row.SecuritiesCompanyCode);
    if (!/^\d{4}$/.test(code)) continue;
    const item = source === "TWSE" ? {
      exDate: officialSourceDate(String(row.Date ?? "")),
      kind: normalizeDividendKind(row.Exdividend),
      cashDividend: parseNumber(row.CashDividend),
      stockRatio: parseNumber(row.StockDividendRatio),
      subscriptionRatio: parseNumber(row.SubscriptionRatio),
      subscriptionPrice: parseNumber(row.SubscriptionPricePerShare),
      source,
    } : {
      exDate: officialSourceDate(String(row.ExRrightsExDividendDate ?? "")), // 官方欄名就拼錯 Rrights
      kind: normalizeDividendKind(row.ExRrightsExDividend),
      cashDividend: parseNumber(row.CashDividend),
      stockRatio: parseNumber(row.StockDividendRatio),
      subscriptionRatio: parseNumber(row.SubscriptionRatioToNewSharesIssued),
      subscriptionPrice: parseNumber(row.SubscriptionPricePerShare),
      source,
    };
    if (!item.exDate) throw new Error("除權息公告缺少有效日期");
    observedRatios.push(Number(item.stockRatio), Number(item.subscriptionRatio));
    const implausibleLabel = implausibleDividendRatioLabel(item);
    if (implausibleLabel && implausible.length < 5) implausible.push(`${code} ${item.exDate} 的${implausibleLabel}`);
    const archiveList = archiveMap.get(code) || [];
    archiveList.push(item);
    archiveMap.set(code, archiveList);
    if (item.exDate >= today) {
      const futureList = futureMap.get(code) || [];
      futureList.push(item);
      futureMap.set(code, futureList);
    }
  }
  if (!archiveMap.size) throw new Error(`${DIVIDEND_SOURCES[source].label}除權息來源沒有有效股票代號`);
  // 同一代號同一除權息日的多列。appendDividendHistoryNow 寫的是 slot[exDate]，**後者覆蓋前者**，
  // 所以多列會靜默丟掉一半——若上游哪天把除權息拆成「除權一列＋除息一列」，
  // 參考價就只用半個事件算出來，而且蓋著 official 章、沒有任何告警。
  //
  // 2026-07-27 實測：TWSE 125 列＋TPEx 138 列，**(代號, 除權息日) 全部唯一、0 組重複**。
  // 也就是說這是防禦性偵測，不是已觀察到的錯誤——歸檔裡 revision ≥3 的 7 筆（最高 4）
  // 有更簡單的解釋：7 筆裡 5 筆是除權／除權息，配股條件本來就會分次定案。
  // 刻意**不合併**：合併公式要先確認上游真的怎麼拆，猜錯比不算更糟。
  const duplicates = [];
  for (const [code, list] of archiveMap) {
    const byDate = new Map();
    for (const item of list) byDate.set(item.exDate, (byDate.get(item.exDate) || 0) + 1);
    for (const [exDate, count] of byDate) {
      if (count <= 1) continue;
      for (const item of list) if (item.exDate === exDate) item.duplicateRows = true;
      if (duplicates.length < 5) duplicates.push(`${code} ${exDate}（${count} 列）`);
    }
  }
  if (duplicates.length) {
    warnings.push(
      `${DIVIDEND_SOURCES[source].label}除權息有同一代號同一天多列的情形（${duplicates.join("、")}）`
      + "，資料結構無法表達同日多事件；這些事件已標為未定案，不會用半個事件算出參考價。",
    );
  }
  // 不 throw：真的出現合法的 >100% 配股時，把整個市場的除權息資料丟掉會比算錯更糟。
  // 記 warning 讓它浮到畫面上，實際的比率仍由下游判成未定案。
  // 分佈整體位移＝上游換單位。這是真正的災難情境（整段 K 線會塌陷卻仍蓋著 official 章），
  // 所以擺在單筆告警之前，而且措辭要明確指向單位，不要跟「罕見大額配股」混為一談。
  if (dividendRatioUnitLooksShifted(observedRatios)) {
    warnings.push(
      `${DIVIDEND_SOURCES[source].label}除權息的配股／現增比率**整份分佈**都大於 1`
      + "，極可能是上游把單位從比率改成每仟股股數（差 1000 倍）。這會讓還原倍數整個算錯，"
      + "請先查官方原文再採信任何還原後的價格。",
    );
  }
  if (implausible.length) {
    warnings.push(
      `${DIVIDEND_SOURCES[source].label}除權息有單筆配股／現增比率超過 1000%（${implausible.join("、")}）`
      + "，這在真實市場幾乎不可能出現（若整份資料都是這種量級，那就是上游把單位從比率改成每仟股股數）；"
      + "這些事件的還原會標為未定案，請查官方原文。",
    );
  }
  for (const map of [archiveMap, futureMap]) {
    for (const list of map.values()) list.sort((a, b) => a.exDate.localeCompare(b.exDate));
  }
  return { archiveMap, futureMap };
}

export function createDividendSchedule({
  trackBackgroundTask, assertReasonableSnapshotSize, peekDividends, storeDividends,
  appendDividendHistory, openapiHeaders
}) {
  const dividendMarketCache = {
    TWSE: { value: null, expiresAt: 0, inFlight: null, lastError: "", shapeWarnings: [] },
    TPEx: { value: null, expiresAt: 0, inFlight: null, lastError: "", shapeWarnings: [] },
  };

  async function loadDividendMarket(source) {
    const state = dividendMarketCache[source];
    const now = Date.now();
    if (state.value && state.expiresAt > now) return { status: "fresh", value: state.value, error: "" };
    if (state.inFlight) return state.inFlight;
    state.inFlight = (async () => {
      try {
        const rows = await fetchJsonWithRetry(DIVIDEND_SOURCES[source].url, { headers: openapiHeaders });
        const today = toTaipeiCompactDate();
        // 比率量級異常要浮到畫面上，不能只在下游默默判成未定案（見 implausibleDividendRatioLabel）。
        const shapeWarnings = [];
        const normalized = normalizeDividendMarketRows(source, rows, today, shapeWarnings);
        for (const warning of shapeWarnings) console.warn(`[Stock1] ${warning}`);
        state.shapeWarnings = shapeWarnings;
        // 成功 HTTP 不等於完整資料：若尚未到期的公告總數突然少掉四成以上，先視為上游半包。
        // 分母只算「以本次台北今日仍屬未來」的 last-good，已過除權息日的自然縮減不應被誤擋。
        const countUpcoming = (map) => [...(map?.values?.() || [])].reduce(
          (sum, list) => sum + (list || []).filter((item) => item?.exDate >= today).length,
          0,
        );
        assertReasonableSnapshotSize(
          `${DIVIDEND_SOURCES[source].label}除權息公告`,
          countUpcoming(normalized.futureMap),
          countUpcoming(state.value),
        );
        await appendDividendHistory(normalized.archiveMap, { successfulSources: [source] });
        state.value = normalized.futureMap;
        state.expiresAt = Date.now() + DIVIDEND_SCHEDULE_TTL_MS;
        state.lastError = "";
        return { status: "fresh", value: state.value, error: "" };
      } catch (error) {
        state.lastError = String(error?.message || error || "未知錯誤");
        return { status: state.value ? "stale" : "unavailable", value: state.value || new Map(), error: state.lastError };
      }
    })().finally(() => {
      state.inFlight = null;
    });
    return state.inFlight;
  }

  async function getDividendSchedule() {
    const [twse, tpex] = await Promise.all([loadDividendMarket("TWSE"), loadDividendMarket("TPEx")]);
    const combined = new Map();
    for (const result of [twse, tpex]) {
      for (const [code, list] of result.value) {
        const merged = [...(combined.get(code) || []), ...list]
          .sort((a, b) => a.exDate.localeCompare(b.exDate));
        combined.set(code, merged);
      }
    }
    combined.sourceStatus = { TWSE: twse.status, TPEx: tpex.status };
    // 比率量級異常（疑似上游把單位從比率改成每仟股股數）要跟著資料一起往上傳，
    // 否則它只會留在伺服器 console 裡，使用者看不到自己的均線為什麼塌了。
    combined.shapeWarnings = [
      ...(dividendMarketCache.TWSE.shapeWarnings || []),
      ...(dividendMarketCache.TPEx.shapeWarnings || []),
    ];
    const degraded = twse.status !== "fresh" || tpex.status !== "fresh";
    storeDividends({
      expiresAt: Date.now() + (degraded ? DIVIDEND_SCHEDULE_DEGRADED_TTL_MS : DIVIDEND_SCHEDULE_TTL_MS),
      value: combined,
    });
    return combined;
  }

  // 熱路徑（10 秒級的 getQuotes）用的非阻塞版：只讀快取，過期就背景刷新、先回舊值。
  // 冷啟動第一輪拿不到旗標（回 null），6 小時內都是熱的——設計取捨，UI 不承諾「保證顯示」。
  let dividendRefreshInFlight = null;
  function peekDividendSchedule() {
    const cached = peekDividends();
    if (cached && cached.expiresAt > Date.now()) return cached.value;
    if (!dividendRefreshInFlight) {
      const task = getDividendSchedule().catch(() => null);
      dividendRefreshInFlight = trackBackgroundTask(task, "除權息背景更新");
      void dividendRefreshInFlight.finally(() => {
        if (dividendRefreshInFlight === task) dividendRefreshInFlight = null;
      });
    }
    return cached?.value || null; // stale-while-revalidate
  }

  return { getDividendSchedule, peekDividendSchedule };
}
