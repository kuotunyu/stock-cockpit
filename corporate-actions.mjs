import { fetchJson } from "./upstream-json.mjs";
import { mapLimit, singleFlight } from "./request-scheduler.mjs";
import { SECURITY_CODE_PATTERN, cleanCode, parseNumber, parsePositivePrice } from "./quote-quality.mjs";
import { isValidCompactCalendarDate } from "./verification-calendar.mjs";
import { cloneJson } from "./verification-metrics.mjs";
import { toTaipeiCompactDate, toCompactDate, addMonthsCompact, addDaysCompact } from "./date-utils.mjs";
import { stableJson } from "./stable-json.mjs";
import { normalizeDividendKind } from "./dividend-schedule.mjs";

// === 官方除權除息「計算結果表」（TWSE TWT49U）===
//
// 這是事後結果表，不是事前預告表，兩者的價值完全不同：
//   TWT48U_ALL（預告）：只有未來滾動窗，除息日一過就查不到，而且欄位會用 null 表達
//                      「沒有這件事」，得自己套公式還原參考價。
//   TWT49U（結果）  ：可依任意歷史日期區間查詢，直接給「除權息前收盤價」與「除權息參考價」。
//                      兩者相除就是精確的還原因子，不必套公式、不受欄位留空影響，
//                      而且是交易所自己套過升降單位的數字。ETF 的配息也涵蓋在內。
//
// 2026-07-26 實測（真實 API）：
//   - 任意歷史區間都查得到（試到 2024-03 仍有資料），單次六個月回 598 列。
//   - 逐月抓最穩，而且一次請求就涵蓋全市場所有代號，掃描 240 檔候選也只要同樣的月份數。
//   - 這條來源之所以重要：本機預告歸檔只從部署後才累積，實測連台積電（2026-06-11）、
//     鴻海（07-02）、中華電（07-09）的除息日都沒抓到，而它們的跳空（-0.22%／-3.63%／-4.30%）
//     全部遠低於 10.5% heuristic 門檻 → 目前這些股票的均線完全沒有還原。
export const CORPORATE_ACTION_RESULT_URL = "https://www.twse.com.tw/rwd/zh/exRight/TWT49U";
const CORPORATE_ACTION_RESULT_CURRENT_TTL_MS = 6 * 3600e3;
export const CORPORATE_ACTION_RESULT_MAX_MONTHS = 30; // 技術頁最長抓 24 個月，留一點餘裕
// 補齊範圍必須涵蓋「歷史真正可能退到多遠」，不是「正常情況抓幾個月」。
// 掃描、隔日沖、驗證推進三個入口都開了 allowExternalFallback + fallbackRange "1y"：
// 官方逐檔歷史被限流時整包會退成 Yahoo 的一年序列。只補 5~8 個月的話，第 9~13 個月的
// 除權息在同步的 corporateActionResultFor() 查不到、Yahoo 列又沒有 X 標記與交易所昨收、
// 跳空多半也低於 10.5% → **完全不還原**；而且那幾個月根本沒被請求過，degraded 仍是 false，
// 揭露機制會在最常見的降級情境下回報「一切正常」。
export const CORPORATE_ACTION_RESULT_FALLBACK_MONTHS = 13; // Yahoo 備援上限 1y ＋ 1 個月邊界餘裕
const CORPORATE_ACTION_RESULT_RETRY_MS = 5 * 60e3;
// 併發只壓到 2。冷啟動總共也才 8~24 個請求、抓完就落盤永久有效，快個兩秒毫無意義；
// 但證交所會限流，實測併發 6 在掃描流程裡會整批失敗（8 個月全掛），
// 而失敗的代價是那些月份的除權息全部還原不到。穩定遠比快重要。
const CORPORATE_ACTION_RESULT_CONCURRENCY = 2;
export function normalizeCorporateActionResultRows(rows) {
  const byCode = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    // 欄位順序：資料日期 / 股票代號 / 股票名稱 / 除權息前收盤價 / 除權息參考價 / 權值+息值 / 權息 / …
    const exDate = toCompactDate(row?.[0] ?? "");
    const code = cleanCode(row?.[1]);
    const preClose = parsePositivePrice(row?.[3]);
    const referencePrice = parsePositivePrice(row?.[4]);
    if (!isValidCompactCalendarDate(exDate) || !SECURITY_CODE_PATTERN.test(code)) continue;
    // 兩個價格缺一就沒有比率可言；不要留半筆讓下游以為「官方確認過」。
    if (preClose === null || referencePrice === null) continue;
    const slot = byCode.get(code) || {};
    slot[exDate] = {
      preClose,
      referencePrice,
      value: parseNumber(row?.[5]),
      kind: normalizeDividendKind(row?.[6]),
    };
    byCode.set(code, slot);
  }
  return byCode;
}

// 封月（該月結束之後才抓的）＝資料完整且永遠不會再變；未封月的只在 TTL 內算數。
export function corporateActionResultMonthUsable(state) {
  if (state?.status !== "ok") return false;
  if (state.sealed) return true;
  return Date.parse(state.observedAt || 0) + CORPORATE_ACTION_RESULT_CURRENT_TTL_MS > Date.now();
}

// TWSE RWD 對「查無符合資料」回 HTTP 200、`stat` 是一句中文抱歉、而且**完全沒有 data 欄位**
// （2026-07-26 實測 20260901~20260931：`{"stat":"很抱歉，沒有符合條件的資料!"}`）。
// 舊寫法只看 `Array.isArray(payload.data)`，於是這種回應被寫成「抓成功、零筆除權息」，
// 配合上面的封月邏輯就是一個**永遠補不回來的空月**。
// 真的沒有事件的月份長什麼樣？實測 2010-02 到 2026-06 共 10 個抽樣月份（含 2011-02、
// 2012-02 這種只有 1 筆的淡月）**全部**是 `stat:"OK"` 且帶 data，找不到 stat 非 OK 的合法空月。
// 所以這裡把 stat 非 OK 一律當上游失敗：最壞情況是某個真空月每 5 分鐘重試一次並亮降級警告，
// 遠好過靜默把一整個月的除權息當成不存在。
export function corporateActionResultPayloadRows(payload) {
  if (String(payload?.stat || "").trim().toUpperCase() !== "OK") return null;
  return Array.isArray(payload?.data) ? payload.data : [];
}

// 價格來源的舊 usable 章不保證完整負向事件證據；貨幣估值另驗原始回應。
// TWT49U 無總筆數/分頁欄，無法偵測合法 JSON 中上游未宣告的漏列。
const TWSE_HOLDING_FIELDS = ['資料日期','股票代號','股票名稱','除權息前收盤價','除權息參考價','權值+息值','權/息','漲停價格','跌停價格','開盤競價基準','減除股利參考價','詳細資料','最近一次申報資料 季別/日期','最近一次申報每股 (單位)淨值','最近一次申報每股 (單位)盈餘'];
export function twseHoldingCoverage(payload, from, through) {
  const unknown = { status: 'unknown', reason: 'twse-response-incomplete', schemaVersion: 1 };
  if (String(payload?.stat || '').trim().toUpperCase() !== 'OK' || !Array.isArray(payload.data)
    || stableJson(payload.fields) !== stableJson(TWSE_HOLDING_FIELDS)
    || payload.strDate !== from || payload.endDate !== through
    || payload.partial === true || payload.hasMore === true || payload.nextPage || payload.nextCursor
    || ['page','pageSize','totalPages','pages'].some(key => key in payload)
    || ['total','totalCount'].some(key => key in payload && (payload[key] == null || String(payload[key]).trim() === ''
      || !['number','string'].includes(typeof payload[key]) || Number(payload[key]) !== payload.data.length))) return unknown;
  const seen = new Set();
  for (const row of payload.data) {
    if (!Array.isArray(row) || row.length !== TWSE_HOLDING_FIELDS.length) return unknown;
    const date = row[0] == null || row[0] === '' ? '' : toCompactDate(row[0]), code = cleanCode(row[1]), key = `${code}:${date}`;
    if (!isValidCompactCalendarDate(date) || date < from || date > through || !SECURITY_CODE_PATTERN.test(code)
      || parsePositivePrice(row[3]) === null || parsePositivePrice(row[4]) === null || parseNumber(row[5]) === null
      || !['除息','除權','除權息'].includes(normalizeDividendKind(row[6])) || seen.has(key)) return unknown;
    seen.add(key);
  }
  return { status: 'complete', schemaVersion: 1, coveredFrom: from,
    coveredThrough: [through, toTaipeiCompactDate()].sort()[0], rows: payload.data.length,
    scope: 'official-ex-right-dividend-only', source: 'TWSE-TWT49U', observedAt: new Date().toISOString() };
}
const TPEX_HOLDING_FIELDS = ['除權息日期','代號','名稱','除權息前收盤價','除權息參考價','權值','息值','權值+息值','權/息','漲停價','跌停價','開始交易基準價','減除股利參考價','現金股利','每仟股無償配股','現金增資股數','現金增資認購價','公開承銷股數','員工認購股數','原股東認購股數','按持股比例仟股認購'];
export function parseTpexHoldingActions(payload, from, through) {
  const table = payload?.tables?.[0];
  const invalid = () => { throw new Error('上櫃歷史除權息表不完整'); };
  if (payload?.stat !== 'ok' || payload.date !== `${from}~${through}` || payload.tables.length !== 1
    || stableJson(table?.fields) !== stableJson(TPEX_HOLDING_FIELDS) || !Array.isArray(table.data)
    || table.totalCount !== table.data.length) return invalid();
  const seen = new Set();
  return table.data.map(row => {
    const date = toCompactDate(row?.[0] ?? ""), code = cleanCode(row?.[1]);
    if (!Array.isArray(row) || row.length !== 21 || typeof row[0] !== 'string' || !row[0] || !isValidCompactCalendarDate(date) || date < from || date > through
      || !SECURITY_CODE_PATTERN.test(code) || seen.has(`${code}:${date}`)) return invalid();
    seen.add(`${code}:${date}`);
    const number = index => { const value = parseNumber(row[index]); if (value === null || value < 0) return invalid(); return value; };
    return { id: `${code}:${date}`, code, exDate: date, kind: row[8] === '除息' ? 'cash-dividend' : ['除權','除權息'].includes(row[8]) ? 'dividend' : 'unknown',
      cashDividend: number(13), stockRatio: number(14) / 1000, subscriptionRatio: number(20) / 1000,
      subscriptionPrice: number(16), source: 'TPEx-exDailyQ', valuationBasis: 'announced-dividend-receivable-assumption' };
  });
}

export function createCorporateActions({ currentHistory, loadFundamentalsHistory, saveFundamentalsHistory }) {
  const corporateActionResultInFlight = new Map();
  // 失敗的月份短期內不再重試：冷啟動要補 24 個月，上游掛掉時若每次開頁都重打
  // 就會變成「一次頁面載入打 24 次必失敗的請求」，把頁面拖到不能用。
  const corporateActionResultFailures = new Map();

  function corporateActionHistoryForCode(code, fromDate = "", throughDate = "") {
    const slot = currentHistory()?.dividends?.[cleanCode(code)];
    if (!slot) return [];
    const from = toCompactDate(fromDate);
    const through = toCompactDate(throughDate);
    return Object.keys(slot)
      .filter((exDate) => (
        isValidCompactCalendarDate(exDate)
        && slot[exDate]?.status !== "withdrawn"
        && (!from || exDate >= from)
        && (!through || exDate <= through)
      ))
      .sort()
      .map((exDate) => ({ exDate, ...slot[exDate] }));
  }

  function corporateActionResultMonthState(monthCompact) {
    return currentHistory()?.corporateActionResultMonths?.[monthCompact] || null;
  }

  function twseHoldingDateCovered(date, batchCoverage = null) {
    const state = corporateActionResultMonthState(date.slice(0,6));
    const evidence = batchCoverage ? batchCoverage.get(date.slice(0,6))
      : corporateActionResultMonthUsable(state) ? state?.monetaryCoverage : null;
    return evidence?.schemaVersion === 1 && evidence.status === 'complete'
      && evidence.coveredFrom <= date && date <= evidence.coveredThrough;
  }

  async function loadCorporateActionResultMonth(monthCompact) {
    const month = String(monthCompact || "").slice(0, 6);
    if (!/^\d{6}$/.test(month)) return { status: "skipped", rows: 0 };
    await loadFundamentalsHistory();
    const state = corporateActionResultMonthState(month);
    // 「過去月份永遠不會再變」只對**該月結束之後才抓的那一份**成立。當月抓的必然是半成品
    // ——TWT49U 只公布到約 T+1（2026-07-26 查 202607，最後一列是 115年07月27日）。
    // 舊寫法用 `month < currentMonth` 判斷，於是「7 月 3 日抓的 7 月」一跨到 8 月就被鎖成
    // 永久真相，7 月 4 日之後的除權息再也補不回來。改成看抓取當下是不是已經跨月（sealed）。
    // 既有歸檔沒有 sealed 欄位 → 一律當未封月重抓一次，正好把舊資料裡的半成品洗掉。
    if (corporateActionResultMonthUsable(state)) {
      return { status: "cached", rows: state.rows || 0 };
    }
    const failedAt = corporateActionResultFailures.get(month);
    if (failedAt && failedAt + CORPORATE_ACTION_RESULT_RETRY_MS > Date.now()) {
      return { status: "unavailable", rows: 0, error: "上游近期失敗，暫不重試" };
    }
    return singleFlight(corporateActionResultInFlight, month, async () => {
      const start = `${month}01`;
      const end = `${month}31`;
      try {
        // 刻意不重試（fetchJsonWithRetry 的退避是 900ms）。這條來源是「讓還原更精確」的增益，
        // 而且抓成功的過去月份會永久落盤、失敗的月份 5 分鐘後自然會再試。
        // 在這裡重試等於讓上游一掛掉，每次驗證推進與掃描都先空睡好幾秒——
        // 補齊 5 個月 × 900ms 就讓 swing-verify 整合測試在滿載時超時（2026-07-27 實際踩到）。
        const payload = await fetchJson(
          `${CORPORATE_ACTION_RESULT_URL}?startDate=${start}&endDate=${end}&response=json`,
          { headers: { "user-agent": "Mozilla/5.0" } },
        );
        const rows = corporateActionResultPayloadRows(payload);
        if (rows === null) throw new Error(`上游回 stat=${String(payload?.stat || "").slice(0, 40)}`);
        const byCode = normalizeCorporateActionResultRows(rows);
        const history = await loadFundamentalsHistory();
        history.corporateActionResults ||= {};
        history.corporateActionResultMonths ||= {};
        for (const [code, slot] of byCode) {
          const target = (history.corporateActionResults[code] ||= {});
          for (const [exDate, item] of Object.entries(slot)) target[exDate] = item;
          // 每檔只留最近 40 筆：月配息 ETF 兩年就會累積 24 筆，12 筆的舊上限會把還原需要的資料吃掉。
          const keys = Object.keys(target).sort();
          while (keys.length > 40) delete target[keys.shift()];
        }
        history.corporateActionResultMonths[month] = {
          status: "ok",
          monetaryCoverage: twseHoldingCoverage(payload, start, addDaysCompact(addMonthsCompact(start, 1), -1)),
          rows: rows.length,
          codes: byCode.size,
          observedAt: new Date().toISOString(),
          // 抓取當下已經跨月＝這份資料是完整的、之後不會再變。
          sealed: month < toTaipeiCompactDate().slice(0, 6),
        };
        await saveFundamentalsHistory();
        corporateActionResultFailures.delete(month);
        return { status: "fresh", rows: rows.length };
      } catch (error) {
        // 抓不到就沿用既有歸檔：這條來源是「讓還原更精確」的增益，不該讓整頁失敗。
        corporateActionResultFailures.set(month, Date.now());
        return { status: "unavailable", rows: 0, error: String(error?.message || error || "未知錯誤") };
      }
    });
  }

  // 把 [fromDate, throughDate] 涵蓋的月份補齊。呼叫端必須 await 過這個之後，
  // 才能用同步的 corporateActionResultFor() 查表。
  async function ensureCorporateActionResults(fromDate, throughDate) {
    const from = toCompactDate(fromDate);
    const through = toCompactDate(throughDate) || toTaipeiCompactDate();
    if (!from) return { months: 0, degraded: false };
    const months = [];
    let year = Number(from.slice(0, 4));
    let month = Number(from.slice(4, 6));
    const endYear = Number(through.slice(0, 4));
    const endMonth = Number(through.slice(4, 6));
    while (year < endYear || (year === endYear && month <= endMonth)) {
      months.push(`${year}${String(month).padStart(2, "0")}`);
      month += 1;
      if (month > 12) { month = 1; year += 1; }
      if (months.length > CORPORATE_ACTION_RESULT_MAX_MONTHS * 4) break; // 參數壞掉時的煞車
    }
    // 上限要從**新的那一端**留。舊寫法在迴圈條件裡就停，砍掉的是離今天最近的月份
    // ——那正是還原權息最需要的一段，而且被砍掉的月份根本沒進 results，degraded 還是 false。
    const truncated = Math.max(0, months.length - CORPORATE_ACTION_RESULT_MAX_MONTHS);
    const wanted = truncated ? months.slice(-CORPORATE_ACTION_RESULT_MAX_MONTHS) : months;
    // 一次請求就涵蓋全市場所有代號，所以月份數就是請求數。冷啟動要補 24 個月，
    // 序列化會讓第一次開頁等太久，並行度壓在 6 是「別把官方端點打爆」與「別卡住使用者」的折衷。
    // 抓過的過去月份會落盤，之後每個月只會多一次請求。
    const results = await mapLimit(wanted, CORPORATE_ACTION_RESULT_CONCURRENCY, (item) => loadCorporateActionResultMonth(item));
    // 被上限砍掉的月份等同「沒抓到」，一樣要算降級——否則揭露機制會在最需要它的時候說「一切正常」。
    const degraded = truncated > 0 || results.some((result) => result?.status === "unavailable");
    return { months: wanted.length, degraded, truncated };
  }

  // 「這個月真的抓成功過」才算查得過。這道區分很重要：
  // 上市逐檔歷史的 X 標記說「這天有事件」，但比率要另外查計算結果表。若上游暫時掛掉，
  // 那是「沒查到」而不是「查了發現資料不完整」——把它當成 unresolved 會直接把一批大型股
  // 踢出候選池（2026-07-26 實測：整批抓取失敗時有 39 檔被誤剔，含聯電、緯創、台塑化、台化）。
  // 抓不到時維持舊行為（歸檔公式／跳空估算）並靠 warnings 揭露，不要因為上游打嗝就砍覆蓋率。
  function corporateActionResultMonthCovered(dateCompact) {
    const month = String(toCompactDate(dateCompact) || "").slice(0, 6);
    if (!/^\d{6}$/.test(month)) return false;
    // 用與快取同一條「可用」判準：封月的永遠算數；當月抓的那一份只到 T+1，過期就不能再宣稱
    // 「查得過」——否則月底那幾天的除權息會被當成「查了但拿不到比率」而誤標未定案。
    return corporateActionResultMonthUsable(corporateActionResultMonthState(month));
  }

  function corporateActionResultFor(code, exDate) {
    const slot = currentHistory()?.corporateActionResults?.[cleanCode(code)];
    const item = slot?.[toCompactDate(exDate)];
    if (!item) return null;
    const preClose = Number(item.preClose);
    const referencePrice = Number(item.referencePrice);
    if (!Number.isFinite(preClose) || preClose <= 0) return null;
    if (!Number.isFinite(referencePrice) || referencePrice <= 0) return null;
    return { ...item, preClose, referencePrice };
  }

  // 交易所自己算的還原因子：參考價 ÷ 除權息前收盤價。
  // 比自己套公式可靠——它已經套過升降單位，也不需要現金／配股／現增四個欄位都齊備。
  function corporateActionResultRatio(code, exDate) {
    const item = corporateActionResultFor(code, exDate);
    if (!item) return null;
    const ratio = item.referencePrice / item.preClose;
    return Number.isFinite(ratio) && ratio > 0 ? ratio : null;
  }

  // 公告是模型應收假設，不能作為已支付或可處分新股的證據。
  function holdingActionEvidence(code, date, detected = false) {
    const withdrawn = currentHistory()?.dividends?.[cleanCode(code)]?.[date];
    const actions = withdrawn?.status === 'withdrawn' ? [{ exDate: date, ...withdrawn }] : corporateActionHistoryForCode(code, date, date);
    if (!actions.length) return detected ? [{ id: `${code}:${date}`, exDate: date, kind: 'unknown', source: 'official-price-event' }] : [];
    return actions.map(action => ({ ...cloneJson(action), id: `${code}:${action.exDate}`, source: action.source || 'official-dividend-archive',
      kind: action.kind === '除息' ? 'cash-dividend' : 'dividend',
      valuationBasis: 'announced-dividend-receivable-assumption',
      // 純除息種類能證無配股；含權缺欄不能以0補齊。
      ...(action.kind === '除息' ? { stockRatio: 0, subscriptionRatio: 0 } : {}) }));
  }

  const tpexHoldingMonths = new Map();
  const tpexHoldingFlights = new Map();
  async function getTpexHoldingActionMonth(month) {
    if (!/^\d{6}$/.test(month)) return { status: 'unavailable', events: null, reason: 'invalid-month' };
    const cached = tpexHoldingMonths.get(month);
    if (cached?.expiresAt > Date.now()) return cached.value;
    return singleFlight(tpexHoldingFlights, month, async () => {
      let value;
      const from = `${month}01`, through = addDaysCompact(addMonthsCompact(from, 1), -1);
      const slash = date => `${date.slice(0,4)}/${date.slice(4,6)}/${date.slice(6,8)}`;
      try {
        const payload = await fetchJson(`https://www.tpex.org.tw/www/zh-tw/bulletin/exDailyQ?startDate=${slash(from)}&endDate=${slash(through)}&response=json`, { timeoutMs: 20000 });
        value = { status: 'complete', events: parseTpexHoldingActions(payload, from, through), from, through,
          coveredThrough: [through, toTaipeiCompactDate()].sort()[0],
          scope: 'official-ex-right-dividend-only', source: 'TPEx-exDailyQ', observedAt: new Date().toISOString() };
      } catch (error) { value = { status: 'unavailable', events: null, from, through, reason: 'corporate-action-source-unavailable', error: error.message }; }
      tpexHoldingMonths.delete(month);
      tpexHoldingMonths.set(month, { value, expiresAt: Date.now() + (value.status === 'complete' ? 5 * 60 * 1000 : 60 * 1000) });
      while (tpexHoldingMonths.size > 12) tpexHoldingMonths.delete(tpexHoldingMonths.keys().next().value);
      return value;
    });
  }

  return {
    corporateActionHistoryForCode, corporateActionResultMonthState, twseHoldingDateCovered,
    loadCorporateActionResultMonth, ensureCorporateActionResults,
    corporateActionResultMonthCovered, corporateActionResultFor, corporateActionResultRatio,
    holdingActionEvidence, getTpexHoldingActionMonth
  };
}
