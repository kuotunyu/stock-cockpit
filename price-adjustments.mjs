import { compactDaysDiff, HEURISTIC_MAX_GAP_DAYS } from "./verification-calendar.mjs";
import { toCompactDate } from "./date-utils.mjs";

export const CORPORATE_ACTION_RATIO_TOLERANCE = 0.002; // 0.2%：小於此視為捨入誤差，不動計畫價

// 由日K列推算波段選股需要的所有指標／型態特徵。
// 還原股價優先使用官方除權息公告；只有呼叫端沒有官方證據時，才以 >10.5% 異常跳空降級估算。
// 大跌／大漲也可能形成跳空，因此 heuristic 只能標「疑似」，絕不能宣稱一定是除息。
// 錨定最新棒（factor 從最後一根的 1 往回累乘）：最近的價格不動，只調整事件以前的歷史。
// 10.5% 跳空 heuristic 的前提是「這兩根是相鄰交易日」。逐月歷史抓取失敗會被
// `.catch(() => [])` 吞成空陣列，`flat().sort()` 直接把缺月前後接起來，於是跨月的正常漲跌
// 會被誤判成公司行動：缺口以前所有價格被乘上假比率，MA60／布林／MACD 一起錯，
// 前端還會顯示「近期疑似權息跳空(估算還原)」這個不存在的事件。而且誤觸發後 source 只會是
// heuristic、不進 unresolvedIndices，scanSwingBoard 的攔截也擋不到。
// 門檻取 14 天：一般週末是 3 天、農曆春節連假約 5～10 天，而缺一整月是 28～31 天，區隔充分。
// 官方事件有明確 exDate 可比對，不受影響；只有 heuristic 需要這道相鄰性檢查。
export function corporateActionGapRatio(row, previousClose, thresholdPct = 10.5) {
  if (!row || !Number.isFinite(previousClose) || previousClose <= 0) return null;
  const open = Number(row.open);
  const close = Number(row.close);
  const openGap = Number.isFinite(open) && open > 0 ? Math.abs(open / previousClose - 1) * 100 : 0;
  const closeGap = Number.isFinite(close) && close > 0 ? Math.abs(close / previousClose - 1) * 100 : 0;
  if (Math.max(openGap, closeGap) <= thresholdPct) return null;
  const reference = Number.isFinite(open) && open > 0 ? open : close;
  const ratio = reference / previousClose;
  return Number.isFinite(ratio) && ratio > 0 ? ratio : null;
}

// 證交所／櫃買中心公告公式：
// 除權息參考價＝[(前收－息值)＋(現增認購價×現增配股率)]／(1＋無償配股率＋現增配股率)。
// 回傳「參考價／前收」作為事件前所有價格的回溯調整因子。
// 2026-08-21 從 1 調到 10，與 DIVIDEND_RATIO_MAX_PLAUSIBLE 一致（兩者必須同步，
// 否則價格那條與股數倍數那條會對同一筆事件給出不同的可信度判斷——那正是這個常數
// 當初被抽出來的理由）。校準證據見 DIVIDEND_RATIO_MAX_PLAUSIBLE 的註解：
// 已用官方參考價反推驗證 ratio=3.157 的真實案例，誤差 0.004。
// 下方註解 (b) 描述的「真正合法的 >100% 無償配股會被擋成未定案」在 2026-08-21 實際發生了
// 三次（6669／5314／8084），這次調整就是為了它。
const CORPORATE_ACTION_MAX_PLAUSIBLE_RATIO = 10;

// 量級檢查要由價格公式與股數倍數**共用**，否則同一筆事件會被兩條路判出相反的結論。
// 舊寫法只把上限寫在 officialCorporateActionRatio 裡，於是：
//   (a) 上游若把比率改成「每仟股股數」（帳本那側 2026 年就有同名防呆，見「無償配股率大於 1」），
//       價格那條被擋下標未定案，但 1＋stockRatio＋subscriptionRatio 仍算出 101，
//       直接餵給 Yahoo 座標系換算（ratio × 101）與成交量還原因子；
//   (b) 反過來，真正合法的 >100% 無償配股會被價格那條擋成未定案，股數倍數卻照樣給出 2.x。
// 回 null＝「這筆的股數倍數不可信」，呼叫端一律當成推導不出來處理。
export function plausibleShareFactor(action) {
  if (!action) return null;
  const clamp = (value) => {
    const number = Number(value);
    return Number.isFinite(number) && number >= 0 ? number : 0;
  };
  const stockRatio = clamp(action.stockRatio);
  const subscriptionRatio = clamp(action.subscriptionRatio);
  if (stockRatio > CORPORATE_ACTION_MAX_PLAUSIBLE_RATIO || subscriptionRatio > CORPORATE_ACTION_MAX_PLAUSIBLE_RATIO) return null;
  return 1 + stockRatio + subscriptionRatio;
}

export function officialCorporateActionRatio(action, previousClose) {
  if (!action || !Number.isFinite(previousClose) || previousClose <= 0) return null;
  if (action.formulaComplete === false || action.status === "withdrawn") return null;
  const numericOrNull = (value) => {
    if (value === null || value === undefined || String(value).trim() === "") return null;
    const number = Number(value);
    return Number.isFinite(number) && number >= 0 ? number : null;
  };
  const kind = String(action.kind || "");
  const cashRaw = numericOrNull(action.cashDividend);
  const stockRaw = numericOrNull(action.stockRatio);
  const hasSubscriptionSchema = Object.prototype.hasOwnProperty.call(action, "subscriptionRatio");
  const subscriptionRaw = numericOrNull(action.subscriptionRatio);
  const subscriptionPrice = numericOrNull(action.subscriptionPrice);
  // 舊 archive 沒保存現增欄位；不論權或息都不能把「未知」擅自當 0。
  if (!hasSubscriptionSchema) return null;
  if (kind.includes("息") && cashRaw === null) return null;
  // 除權至少要有一個明確的比率欄位。這裡刻意是 AND 不是 OR——
  // 官方對「沒有現增」的表達方式就是把現增欄位留空，而「配股但不配現增」是除權息的常態
  // （2026-07 實測歸檔：59 筆除權事件裡有 31 筆是 stockRatio 有值、subscriptionRatio 為 null）。
  // 要求兩欄都有值等於把過半配股公司判成「公式不齊」，波段健檢打不開、掃描也把它們剔除。
  // 至於原本擔心的「缺漏欄位被當成 0 → ratio 算出 1，一根價都不調卻蓋上 official 章」，
  // 由下方的「兩個比率都是 0 的除權在定義上不成立」防呆負責，這裡不需要重複把關。
  if (kind.includes("權") && stockRaw === null && subscriptionRaw === null) return null;
  const cashDividend = cashRaw || 0;
  const stockRatio = stockRaw || 0;
  const subscriptionRatio = subscriptionRaw || 0;
  // 量級防呆。官方欄位名叫 Ratio，但同一份報表的網頁版是以「每仟股無償配股（股）」呈現。
  // 2026-07-26 實測確認 OpenAPI 回的是比率（0.09999999＝配股 10%），但上游哪天改版成每仟股股數，
  // 除數就會從 1.1 變成 101，整段 K 線塌陷卻仍蓋著 official 章、不走 heuristic、也沒有任何告警。
  // 單次無償配股／現增比率超過 1（＝配股超過 100%）本來就極罕見，一律當資料異常擋下來標未定案，
  // 寧可讓人去查，也不要無聲算出一條塌掉的均線。
  if (stockRatio > CORPORATE_ACTION_MAX_PLAUSIBLE_RATIO || subscriptionRatio > CORPORATE_ACTION_MAX_PLAUSIBLE_RATIO) return null;
  // 現增比率存在但認購價尚未公告時不能假裝精確；留給呼叫端日後資料修訂後再算。
  if (subscriptionRatio > 0 && subscriptionPrice === null) return null;
  const referencePrice = (
    previousClose - cashDividend + (subscriptionPrice || 0) * subscriptionRatio
  ) / (1 + stockRatio + subscriptionRatio);
  // 除權事件算出「完全不用調整」是可疑值（兩個比率都 0 的除權在定義上不成立）→ 當成資料不完整。
  if (kind.includes("權") && stockRatio === 0 && subscriptionRatio === 0) return null;
  const ratio = referencePrice / previousClose;
  return Number.isFinite(ratio) && ratio > 0 ? ratio : null;
}

// 來源可信度分級（高到低）。前兩級都是交易所自己算出來的參考價，比我們套公式更可信：
//   exchange-result 上市 TWT49U 計算結果表：直接給前收盤價與參考價，已套過升降單位。
//   exchange-quote  上櫃逐檔歷史：漲跌價差是相對參考價算的 → close − change 就是參考價。
//   official        本機歸檔的除權息預告 ＋ 官方公式。
//   heuristic*      >10.5% 跳空推測，只對有漲跌幅限制的普通股成立，一律標「疑似」。
const EXCHANGE_CORPORATE_ACTION_SOURCES = new Set(["exchange-result", "exchange-quote"]);
export function isOfficialCorporateActionSource(source) {
  return source === "official" || EXCHANGE_CORPORATE_ACTION_SOURCES.has(source);
}

// Yahoo 備援序列的還原語意跟官方逐檔歷史不同（2026-07-26 實測 4 檔配股個股全部吻合）：
// Yahoo 的 indicators.quote 已經把台股「配股」當成分割自行還原了（30% 配股＝1300:1000），
// 但「現金股利」沒有還原（純現金的對照組 2002 中鋼與官方收盤完全相等）。
// 所以在 Yahoo 的座標系裡，正確的回溯因子是「官方因子 × 配股倍數」——
// 把官方因子裡已經被 Yahoo 做掉的那一段乘回去，否則配股會被還原兩次、事件前的價格被壓低。
function yahooSpaceRatio(rawRatio, shareFactor) {
  if (!Number.isFinite(rawRatio) || rawRatio <= 0) return null;
  if (!Number.isFinite(shareFactor) || shareFactor <= 0) return null;
  const ratio = rawRatio * shareFactor;
  return Number.isFinite(ratio) && ratio > 0 ? ratio : null;
}

export function createAdjustmentResolver({ corporateActionResultMonthCovered, corporateActionResultFor, corporateActionResultRatio }) {
  return function resolveCorporateActionAdjustments(rows, officialActions, { allowHeuristicFallback = false } = {}) {
    const officialAvailable = Array.isArray(officialActions);
    const actionsByDate = new Map();
    if (officialAvailable) {
      for (const action of officialActions) {
        const exDate = toCompactDate(action?.exDate);
        if (exDate) actionsByDate.set(exDate, action);
      }
    }
    const adjustments = new Map(); // row index → { ratio, source, shareFactor }
    const unresolvedIndices = [];
    const historyGapIndices = [];
    const shareFactorUnknownIndices = [];
    for (let index = 1; index < rows.length; index += 1) {
      const row = rows[index];
      const previousRow = rows[index - 1];
      const rowDate = toCompactDate(row?.date);
      const previousDate = toCompactDate(previousRow?.date);
      const gapDays = rowDate && previousDate ? compactDaysDiff(previousDate, rowDate) : null;
      const contiguous = gapDays !== null && gapDays >= 1 && gapDays <= HEURISTIC_MAX_GAP_DAYS;
      if (!contiguous) historyGapIndices.push(index);
      const priorClose = Number(previousRow?.close);
      const officialAction = rowDate ? actionsByDate.get(rowDate) : null;
      // Yahoo 備援序列不能沿用官方逐檔歷史的語意（見 yahooSpaceRatio）。
      // **兩個問法不一樣，不可共用一個旗標**：
      //   fromYahoo（事件日那一列）→ 決定「這一列自己的欄位可不可信」，例如 exchangePreviousClose。
      //   priorFromYahoo（前一列）→ 決定「即將被乘上因子的那些列在哪個座標系」，因子只作用在
      //     index 之前的列，所以座標系要問前一列。
      // 混用會在接縫上取反：三個入口都是 getStockHistory(allowExternalFallback) → appendTodayCloseBar，
      // 官方逐檔被限流時會產生「一整串 Yahoo 列 ＋ 一根官方當日 K」；事件正好落在那根時
      // fromYahoo 是 false，rawSpace 的換算被整組跳過。實測（6944，Yahoo 已套 1.3 分割）：
      // 事件前收盤被壓成 599.41 而不是 779.23——整段歷史低 23%，而且 unresolvedIndices 是空的、
      // source 還蓋著 exchange-result 官方章，掃描端與健檢端都不會攔。
      const fromYahoo = String(row?.source || "").startsWith("Yahoo");
      const priorFromYahoo = String(previousRow?.source || "").startsWith("Yahoo");

      // 無償配股／現增會同時改變股數，成交量要按這個倍數反向調整。
      // 走與價格公式同一道量級檢查（plausibleShareFactor）：比率明顯不像比率時回 null，
      // 讓下游當成「推導不出來」，而不是拿一個 101 倍去乘成交量或 Yahoo 換算倍數。
      const archiveShareFactor = plausibleShareFactor(officialAction);

      // Yahoo 的價格座標系跟官方逐檔歷史差了一個配股倍數（它已自行把配股當分割還原）。
      // 官方來源（計算結果表、公告公式）算出來的因子是「原始座標系」的，必須換算；
      // 由 Yahoo 自身資料推出來的跳空 heuristic 本來就在 Yahoo 座標系，換算會變成錯上加錯。
      const resultKind = rowDate && row?.code ? String(corporateActionResultFor(row.code, rowDate)?.kind || "") : "";
      // 換算倍數的三個來源，依可信度排序：
      //   1. Yahoo 自己回報的分割倍數——我們要的正是「Yahoo 實際套了多少」，這是定義上的答案。
      //   2. 本機歸檔公告的 1＋配股率＋現增率——真實比率，通常等於 Yahoo 套的，但歸檔覆蓋率有限。
      //   3. 官方計算結果表的 kind：純除息代表沒有配股，倍數必為 1。
      // 三者都拿不到就回 null，寧可不調也不要把配股還原兩次。
      // 問的是「前一列（會被乘上因子的那些）在哪個座標系」，所以用 priorFromYahoo；
      // 但分割倍數本身要讀事件日那一列——Yahoo 是在事件當天套上分割的。
      const rowSplitFactor = Number(row?.yahooSplitFactor);
      // 結果表的順位高於歸檔：它說這天有配股（kind 含「權」）而歸檔卻推出「股數沒變」（倍數 1），
      // 代表歸檔缺了配股欄位，不是真的沒配股——這種矛盾一律當推導不出來，別拿 1 去換算。
      const archiveContradictsResult = resultKind.includes("權") && archiveShareFactor === 1;
      const yahooShareFactor = !priorFromYahoo
        ? 1
        : (Number.isFinite(rowSplitFactor) && rowSplitFactor > 0 ? rowSplitFactor : null)
          ?? (archiveContradictsResult ? null : archiveShareFactor)
          ?? ((resultKind && !resultKind.includes("權")) ? 1 : null);
      // 官方公式要用「原始座標系的前收」去算，否則現金股利會被拿去跟已經除過配股的價格相減。
      const rawPriorClose = Number.isFinite(yahooShareFactor) && yahooShareFactor > 0
        ? priorClose * yahooShareFactor
        : priorClose;

      // ---- 第一順位：交易所自己算的參考價 ----
      let ratio = null;
      let source = "";
      let rawSpace = false; // 這個因子是不是「原始座標系」的（Yahoo 需要換算）
      const resultRatio = rowDate && row?.code ? corporateActionResultRatio(row.code, rowDate) : null;
      if (resultRatio !== null) {
        // TWT49U 給的前收盤價本身就是原始價，所以這個比值一定是原始座標系。
        ratio = resultRatio;
        source = "exchange-result";
        rawSpace = true;
      } else if (Number.isFinite(priorClose) && priorClose > 0) {
        // 上櫃：exchangePreviousClose 在事件日就是官方參考價，與前一列實際收盤不符即為事件。
        // 用與波段驗證同一套 0.2% 容忍度，避免把升降單位造成的捨入誤差當成公司行動。
        // 必須要求相鄰：逐月歷史抓取失敗會被吞成空陣列，缺月前後直接接起來之後，
        // 「交易所昨收」講的是真正的前一個交易日、priorClose 卻是幾週前那根，
        // 兩者本來就對不上，沒有這道檢查就會把整段缺口誤判成一次巨大的公司行動。
        const exchangePrev = Number(row?.exchangePreviousClose);
        if (!fromYahoo && contiguous && Number.isFinite(exchangePrev) && exchangePrev > 0) {
          const candidate = exchangePrev / priorClose;
          if (Math.abs(candidate - 1) > CORPORATE_ACTION_RATIO_TOLERANCE) {
            ratio = candidate;
            source = "exchange-quote";
          }
        }
      }

      // ---- 第二順位：本機歸檔的官方公告＋公式 ----
      if (ratio === null && officialAction) {
        const formulaRatio = officialCorporateActionRatio(officialAction, rawPriorClose);
        if (formulaRatio !== null) {
          ratio = formulaRatio;
          source = "official";
          rawSpace = true;
        }
      }

      // 「交易所說今天有事件」但我們算不出比率 → 不能當作沒事發生。
      // 上市的官方標記涵蓋全部歷史，比本機歸檔可靠得多（歸檔只從部署後累積）。
      // 但只有在「該月的計算結果表真的抓成功過」時才算數——否則是我們沒查到，不是資料不完整，
      // 不該因為上游打嗝就把一批股票踢出候選池（見 corporateActionResultMonthCovered）。
      const exchangeMarked = Boolean(row?.exchangeCorporateActionMark);
      const markerActionable = exchangeMarked && corporateActionResultMonthCovered(rowDate);
      const officialUnresolved = Boolean((officialAction || markerActionable) && ratio === null);

      // ---- 第三順位：跳空推測（只對有漲跌幅限制的普通股成立）----
      // 跨越資料缺口時不得套 heuristic：那個「跳空」是缺了幾週的正常漲跌，不是公司行動。
      if (ratio === null && contiguous && (!officialAvailable || allowHeuristicFallback)) {
        ratio = corporateActionGapRatio(row, priorClose);
        source = ratio !== null ? (officialAction || exchangeMarked ? "heuristic-incomplete-official" : "heuristic") : "";
      }

      if (ratio !== null) {
        let shareFactor = archiveShareFactor ?? 1;
        // 股數倍數有三種狀態，前兩種是「知道」，第三種一直被當成「知道是 1」——那是 D-29 的核心。
        //   確定 1     ：官方計算結果表的 kind 不含「權」＝官方認定沒有配股／現增／減資。
        //   確定精確值 ：本機歸檔有完整且合理的配股率＋現增率（1＋r＋q）。
        //   不知道     ：kind 含「權」但歸檔沒有那一筆；或整段只有跳空 heuristic。
        // 第三種目前只能沿用 1（沒有更好的值），但**不可以假裝那是事實**：實測 2026-07-26 的
        // 2,717 筆官方事件裡，256 筆含權、其中 233 筆歸檔查不到，量比在事件後 20 天內被高估。
        // 為什麼不用「前收 ÷ 參考價」推：那個等式只對純無償配股成立。實測 6 筆有現增的事件全部
        // 偏低，最大偏 14.7%（3149 正達：精確 1.2652、估計 1.0787）。TWT49U 的「權值＋息值」欄
        // 恆等於「前收 − 參考價」，對兩種情形都成立，所以這張表在數學上分不出配股與現增。
        let shareFactorKnown = archiveShareFactor !== null
          || Boolean(resultKind && !resultKind.includes("權"));
        // 但「不知道」不等於「該警告」。既有價格路徑的 TWT49U 僅覆蓋上市（實測：1065 個收錄代號裡只有
        // 1 個上櫃）；含息貨幣路徑另用 TPEx exDailyQ，本段維持逐檔參考價。原量測全市場 90.6%
        // 的事件是純除息、股數根本沒變。對它們全部掛標籤等於在 260 檔裡標 44 檔（實測 16.9%），
        // 那是雜訊不是訊號。只有拿得到**正面證據**說股數真的變了、卻量不出倍數時才值得說。
        const shareChangeLikely = resultKind.includes("權")
          || String(officialAction?.kind || "").includes("權")
          || String(source || "").startsWith("heuristic"); // 跳空 >10.5%，純配息解釋不了
        // 同樣是「被調整的那些列在哪個座標系」的問題 → priorFromYahoo。
        if (priorFromYahoo) {
          if (rawSpace) {
            // 知道配股倍數才能換算到 Yahoo 座標系；換算不出來就寧可不調——
            // 寧可少還原一次現金股利，也不要把配股還原兩次（那會把事件前的價格整段壓低）。
            const converted = yahooSpaceRatio(ratio, yahooShareFactor);
            if (converted === null) {
              unresolvedIndices.push(index);
              continue;
            }
            ratio = converted;
          }
          // Yahoo 的成交量同樣已經按分割調整過，不可再乘一次——這是定義上的 1，不是猜的。
          shareFactor = 1;
          shareFactorKnown = true;
        }
        adjustments.set(index, { ratio, source, shareFactor, shareFactorKnown });
        if (!shareFactorKnown && shareChangeLikely) shareFactorUnknownIndices.push(index);
      }
      if (officialUnresolved) {
        unresolvedIndices.push(index);
      }
    }
    adjustments.unresolvedIndices = unresolvedIndices;
    adjustments.historyGapIndices = historyGapIndices;
    // 有正面證據說股數變了、卻量不出倍數的那些天：成交量沒有按股數還原，
    // 量比（今日量 ÷ 前 N 日均量）會被高估。
    adjustments.shareFactorUnknownIndices = shareFactorUnknownIndices;
    return adjustments;
  };
}

export function applyPriceAdjustments(rows, adjustments) {
  if (rows.length < 2) return rows;
  const adjusted = rows.map((row) => ({ ...row }));
  let factor = 1;
  let volumeFactor = 1;
  for (let i = rows.length - 1; i >= 0; i -= 1) {
    if (factor !== 1) {
      for (const field of ["open", "high", "low", "close", "previousClose"]) {
        if (Number.isFinite(rows[i][field])) adjusted[i][field] = rows[i][field] * factor;
      }
    }
    if (volumeFactor !== 1) {
      for (const field of ["volumeLots", "volumeShares", "volume"]) {
        if (Number.isFinite(rows[i][field])) adjusted[i][field] = rows[i][field] * volumeFactor;
      }
    }
    const adjustment = adjustments.get(i);
    if (adjustment) {
      factor *= adjustment.ratio;
      volumeFactor *= adjustment.shareFactor || 1;
    }
  }
  return adjusted;
}
