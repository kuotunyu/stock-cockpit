import { isOrdinaryStock } from "./quote-quality.mjs";
import { VERIFY_ROUND_TRIP_COST_PCT, roundTo, roundToStockTick } from "./verification-metrics.mjs";
import { toCompactDate } from "./date-utils.mjs";
import {
  average, movingAverageSeries, computeMacd, findSwingPoints, bollingerSeries,
  averageTrueRange, isLimitUpLockedBar
} from "./technical-analysis.mjs";
import { isOfficialCorporateActionSource, applyPriceAdjustments } from "./price-adjustments.mjs";

export function computeSwingFeatures(resolveCorporateActionAdjustments, rawRows, officialActions, options) {
  if (rawRows.length < 60) return null;
  const adjustments = resolveCorporateActionAdjustments(rawRows, officialActions, options);
  const recentStart = Math.max(1, rawRows.length - 21);
  const recentAdjustments = [...adjustments.entries()].filter(([index]) => index >= recentStart);
  const recentCorporateGap = recentAdjustments.length > 0; // 舊欄名相容；現在可由官方或降級估算觸發
  const hasRecentOfficial = recentAdjustments.some(([, adjustment]) => isOfficialCorporateActionSource(adjustment.source));
  const hasRecentHeuristic = recentAdjustments.some(([, adjustment]) => !isOfficialCorporateActionSource(adjustment.source));
  const recentCorporateActionSource = hasRecentOfficial && hasRecentHeuristic
    ? "mixed"
    : hasRecentOfficial ? "official" : hasRecentHeuristic ? "heuristic" : "";
  const corporateActionUnresolvedIndices = adjustments.unresolvedIndices || [];
  // 漲停鎖死：整天只有一個成交價、而且那個價就是漲停價 → 掛買單根本排不到，
  // 而 plan.entry 取的正是當日收盤（D-23）。必須用**原始價**判斷：rows 是還原後的，
  // 還原會把事件前的價格整段縮放，拿它比漲停價一定不準。
  const limitUpLocked = isLimitUpLockedBar(rawRows.at(-1), rawRows.at(-2));
  const rows = applyPriceAdjustments(rawRows, adjustments);
  const lastIndex = rows.length - 1;
  const last = rows[lastIndex];
  const prev = rows[lastIndex - 1];
  if (!last || !prev || !Number.isFinite(last.close) || !Number.isFinite(prev.close)) return null;

  const ma5Series = movingAverageSeries(rows, "close", 5);
  const ma10Series = movingAverageSeries(rows, "close", 10);
  const ma20Series = movingAverageSeries(rows, "close", 20);
  const ma60Series = movingAverageSeries(rows, "close", 60);
  const boll = bollingerSeries(rows, 20, 2);
  const macd = computeMacd(rows, 8, 17, 9);
  const swings = findSwingPoints(rows, 2);

  const ma5 = ma5Series[lastIndex];
  const ma10 = ma10Series[lastIndex];
  const ma20 = ma20Series[lastIndex];
  const ma60 = ma60Series[lastIndex];
  const ma20Prev5 = ma20Series[lastIndex - 5];
  const lastBoll = boll[lastIndex];

  // MACD 金叉狀態與維持天數（DIF 在 DEA 之上）。
  const difDea = macd.map((row) => (Number.isFinite(row.dif) && Number.isFinite(row.dea) ? row.dif - row.dea : null));
  const goldenCross = Number.isFinite(difDea[lastIndex]) && difDea[lastIndex] > 0;
  let goldenCrossDays = 0;
  for (let index = lastIndex; index > 0; index -= 1) {
    if (!(Number.isFinite(difDea[index]) && difDea[index] > 0)) break;
    goldenCrossDays += 1;
  }
  const histRising = Number.isFinite(macd[lastIndex]?.histogram)
    && Number.isFinite(macd[lastIndex - 1]?.histogram)
    && macd[lastIndex].histogram >= macd[lastIndex - 1].histogram;

  // 連續站穩中軌（收盤 ≥ MA20）的天數。
  let daysAboveMid = 0;
  for (let index = lastIndex; index >= 0; index -= 1) {
    const mid = boll[index]?.mid;
    if (Number.isFinite(mid) && rows[index].close >= mid) daysAboveMid += 1;
    else break;
  }

  // 回檔深度：近 20 日高點，到**那個高點之後**的最低價（D-11）。
  // 舊寫法 recentHigh 取近 20 根、pullbackLow 取近 12 根——兩個視窗長度不同，而且完全沒有
  // 要求低點發生在高點之後。算出來的是「區間振幅」，不是回檔深度；註解自稱「高點到站穩前的
  // 回檔低點」，程式沒有實作那個「之後」。實測 240 檔逐日回放 29,616 次：46.4% 的數值會變，
  // 例如 3481 群創 2026/05/25 由 41.65% 變成 0.00%——那 41.65% 是整段漲勢的振幅，
  // 該股當天還在創新高，根本沒有回檔過。
  // 視窗統一成 20 根：時序約束本身就會把搜尋範圍收斂到高點之後，不需要第二個長度。
  const window20 = rows.slice(-20);
  let recentHigh = -Infinity;
  let highIndex = -1;
  for (let index = 0; index < window20.length; index += 1) {
    const high = Number(window20[index].high);
    // 用 `>` 保留**最早**出現的那根高點：同價位再次觸及時，從第一次算起才涵蓋得到中間的回檔。
    if (Number.isFinite(high) && high > recentHigh) { recentHigh = high; highIndex = index; }
  }
  // 高點就是最後一根＝還在創新高，**還沒有一段完成的回檔**。這時 pullbackLow 是 null 而不是
  // 「今天的最低價」——拿當日的上影線當回檔會憑空生出一個幅度，量測幅度也會跟著失真。
  let pullbackLow = highIndex >= 0 && highIndex < window20.length - 1 ? Infinity : null;
  if (pullbackLow !== null) {
    for (let index = highIndex + 1; index < window20.length; index += 1) {
      const low = Number(window20[index].low);
      if (Number.isFinite(low) && low < pullbackLow) pullbackLow = low;
    }
    if (!Number.isFinite(pullbackLow)) pullbackLow = null;
  }
  if (highIndex < 0) recentHigh = NaN;
  const pullbackDepthPct = Number.isFinite(recentHigh) && recentHigh > 0 && Number.isFinite(pullbackLow)
    ? ((recentHigh - pullbackLow) / recentHigh) * 100
    : 0;

  const avgVol5 = average(rows.slice(-6, -1).map((row) => row.volumeLots));
  const avgVol20 = average(rows.slice(-21, -1).map((row) => row.volumeLots));
  const volumeRatio5 = avgVol5 ? last.volumeLots / avgVol5 : null;
  const changePct = prev.close ? ((last.close - prev.close) / prev.close) * 100 : 0;
  const ma20Slope = Number.isFinite(ma20) && Number.isFinite(ma20Prev5) && ma20Prev5
    ? ((ma20 - ma20Prev5) / ma20Prev5) * 100
    : 0;
  const distToMidPct = Number.isFinite(lastBoll?.mid) && lastBoll.mid
    ? ((last.close - lastBoll.mid) / lastBoll.mid) * 100
    : null;
  // 距中軌以「σ（標準差）」衡量：0=貼中軌、2=站上軌。比固定 % 更能反映個股波動，
  // 用來判斷是否真的「貼著中軌防守」而非已經噴出去。
  const sigmaUp = Number.isFinite(lastBoll?.upper) && Number.isFinite(lastBoll?.mid)
    ? (lastBoll.upper - lastBoll.mid) / 2
    : null;
  const bandSigma = Number.isFinite(sigmaUp) && sigmaUp > 0
    ? (last.close - lastBoll.mid) / sigmaUp
    : null;

  return {
    last,
    prev,
    changePct,
    ma5,
    ma10,
    ma20,
    ma60,
    ma20Slope,
    boll: lastBoll,
    bollSeries: boll,
    macd,
    swings,
    goldenCross,
    goldenCrossDays,
    histRising,
    daysAboveMid,
    recentHigh,
    pullbackLow,
    pullbackDepthPct,
    avgVol5,
    avgVol20,
    volumeRatio5,
    distToMidPct,
    bandSigma,
    recentCorporateGap,
    recentCorporateActionSource,
    corporateActionUnresolved: corporateActionUnresolvedIndices.length > 0,
    corporateActionUnresolvedDates: corporateActionUnresolvedIndices.map((index) => toCompactDate(rawRows[index]?.date)).filter(Boolean),
    // 歷史序列有日期缺口（多半是逐檔月歷史被限流、失敗被吞成空陣列）：跳空不套 heuristic，
    // 但均線／通道會跨越缺口計算，數值仍不完全可信，必須讓上層看得到。
    historyGap: (adjustments.historyGapIndices || []).length > 0,
    historyGapDates: (adjustments.historyGapIndices || [])
      .map((index) => toCompactDate(rawRows[index]?.date)).filter(Boolean),
    // 配股／現增／減資會改變股數，成交量要按同一個倍數還原才可比。倍數推導不出來時
    // （官方結果表說有「權」但歸檔沒有那一筆，或整段只有跳空推測）沿用 1——這會讓事件前的
    // 均量偏低、量比偏高。只有落在量比視窗（前 20 根）內的才影響得到數字。
    // 進場價（＝當日收盤）今天根本掛不到單：整天只有漲停這一個成交價。
    limitUpLocked,
    volumeFactorUnknown: (adjustments.shareFactorUnknownIndices || [])
      .some((index) => index >= rawRows.length - 20),
    volumeFactorUnknownDates: (adjustments.shareFactorUnknownIndices || [])
      .filter((index) => index >= rawRows.length - 20)
      .map((index) => toCompactDate(rawRows[index]?.date)).filter(Boolean),
    atr: averageTrueRange(rows, 14),
    rows,
  };
}

// 「中軌攻防」型態的可調參數：
const SWING_NEAR_BAND_SIGMA = 1.0; // 距中軌 ≤1.0σ 才算「貼著中軌防守」（0=中軌、2σ=上軌；>1σ 已往上軌走，屬突破/追高，不是中軌攻防）
const SWING_MIN_GOLDEN_DAYS = 2;   // MACD 需「連續≥2天」維持金叉，濾掉單根 K 的臨界假訊號（whipsaw）
const SWING_MAX_DOWN_DAY = -6;     // 「站穩」要件：當日(還原後)跌幅不得超過 6%，擋掉雖在中軌上方但今天正在破底/跌停的股
export const SWING_MIN_RR = 1;            // 盈虧比下限，套在**淨** RR（已扣來回成本）上：報酬至少要等於風險才入選。也順帶淘汰「離中軌過遠→停損遠→RR爛」的股
export const SWING_MIN_SCAN_COVERAGE = 0.7; // 至少 70% 候選有當日新鮮歷史，才可寫正式每日快照／驗證單。

// 場景偵測器：每個偵測器看 features，命中就回傳 {key,name,desc,warns}。
// 波段場景集中在同一組偵測器：目前提供「中軌攻防」與「上軌續攻」。
// 把帶正負號的數字格式化（給檢核明細用，例「+0.5σ」「-3.2%」）。
function signed(value, digits = 1) {
  if (!Number.isFinite(value)) return "—";
  const v = roundTo(value);
  return `${v >= 0 ? "+" : ""}${v.toFixed(digits)}`;
}

export const SWING_SCENARIOS = [
  {
    key: "midBandDefense",
    name: "中軌攻防",
    // evaluate：攤出每一條判定門檻的通過與否與實際值，供「型態健檢」逐條顯示；detect 由 evaluate 推導，
    // 對外行為與舊版完全一致（全部通過才算命中）。
    evaluate(f) {
      const haveBase = Number.isFinite(f.ma20) && Number.isFinite(f.boll?.mid);
      const mid = f.boll?.mid;
      const checks = [
        { label: "站上中軌", pass: haveBase && f.last.close >= mid,
          detail: haveBase ? `收 ${roundTo(f.last.close)}・中軌 ${roundTo(mid)}` : "指標資料不足" },
        { label: "站穩中軌 ≥3 天", pass: f.daysAboveMid >= 3, detail: `已站穩 ${f.daysAboveMid} 天` },
        { label: `MACD 維持金叉 ≥${SWING_MIN_GOLDEN_DAYS} 天`, pass: f.goldenCrossDays >= SWING_MIN_GOLDEN_DAYS, detail: `連續 ${f.goldenCrossDays} 天` },
        { label: "曾回檔 ≥3%", pass: f.pullbackDepthPct >= 3, detail: `回檔 ${roundTo(f.pullbackDepthPct)}%` },
        { label: "多頭結構", pass: !Number.isFinite(f.ma60) || f.last.close >= f.ma60 || f.ma20Slope > 0,
          detail: `${Number.isFinite(f.ma60) ? `季線 ${roundTo(f.ma60)}・` : ""}斜率 ${signed(f.ma20Slope)}%` },
        { label: `貼近中軌 ≤${SWING_NEAR_BAND_SIGMA}σ`, pass: Number.isFinite(f.bandSigma) && f.bandSigma <= SWING_NEAR_BAND_SIGMA,
          detail: Number.isFinite(f.bandSigma) ? `距中軌 ${signed(f.bandSigma)}σ` : "指標資料不足" },
        { label: "今日沒大跌", pass: !Number.isFinite(f.changePct) || f.changePct >= SWING_MAX_DOWN_DAY, detail: `今日 ${signed(f.changePct)}%` },
      ];
      const passed = haveBase && checks.every((c) => c.pass);
      const warns = [];
      if (Number.isFinite(f.bandSigma) && f.bandSigma > 0.7) warns.push("略高於中軌");
      if (f.recentCorporateGap) warns.push(f.recentCorporateActionSource === "official"
        ? "近期除權息(官方已還原)"
        : f.recentCorporateActionSource === "mixed" ? "近期權息含疑似跳空(官方＋估算還原)" : "近期疑似權息跳空(估算還原)");
      if (f.corporateActionUnresolved) warns.push("公司行為公式資料未完整");
      if (f.historyGap) warns.push("官方歷史有日期缺口(均線可能失真)");
      if (f.volumeFactorUnknown) warns.push("配股比率未公告(量比可能偏高)");
      return { checks, passed, warns, desc: `回檔中軌後站穩${f.daysAboveMid}天，MACD連續${f.goldenCrossDays}天維持金叉` };
    },
    detect(f) {
      const r = this.evaluate(f);
      return r.passed ? { key: this.key, name: this.name, desc: r.desc, warns: r.warns } : null;
    },
  },
  {
    key: "strongContinuation",
    // 顯示名「上軌續攻」：與「中軌攻防」成對（都以布林軌道命名），也跟「隔日沖」分頁的「強勢續攻」
    // （看當日單根 K 夠不夠強、賭隔天）區隔，避免使用者把兩個不同週期的策略搞混。
    name: "上軌續攻",
    // 沿著布林上軌往上的強勢趨勢續攻：跟「中軌攻防」互補（強勢盤用這個）。
    // 與中軌攻防互斥（一個要 ≤1σ 貼中軌、一個要 ≥1.3σ 貼上軌）。
    evaluate(f) {
      const haveBase = Number.isFinite(f.ma20) && Number.isFinite(f.boll?.mid) && Number.isFinite(f.bandSigma);
      const mid = f.boll?.mid;
      const checks = [
        { label: "站上中軌", pass: haveBase && f.last.close >= mid,
          detail: haveBase ? `收 ${roundTo(f.last.close)}・中軌 ${roundTo(mid)}` : "指標資料不足" },
        { label: "貼上軌 1.3~3σ", pass: haveBase && f.bandSigma >= 1.3 && f.bandSigma <= 3.0,
          detail: Number.isFinite(f.bandSigma) ? `距中軌 ${signed(f.bandSigma)}σ` : "指標資料不足" },
        { label: "站上均線、中軌上揚", pass: f.last.close > f.ma20 && (!Number.isFinite(f.ma60) || f.last.close > f.ma60) && f.ma20Slope > 0,
          detail: `中線 ${roundTo(f.ma20)}・斜率 ${signed(f.ma20Slope)}%` },
        { label: "短均線在上", pass: !Number.isFinite(f.ma5) || !Number.isFinite(f.ma20) || f.ma5 >= f.ma20,
          detail: `MA5 ${roundTo(f.ma5)}・MA20 ${roundTo(f.ma20)}` },
        { label: `MACD 維持金叉 ≥${SWING_MIN_GOLDEN_DAYS} 天`, pass: f.goldenCrossDays >= SWING_MIN_GOLDEN_DAYS, detail: `連續 ${f.goldenCrossDays} 天` },
        { label: "量能不萎縮", pass: !Number.isFinite(f.volumeRatio5) || f.volumeRatio5 >= 0.8,
          detail: Number.isFinite(f.volumeRatio5) ? `量比 ${roundTo(f.volumeRatio5)}` : "指標資料不足" },
        { label: "今日沒大跌", pass: !Number.isFinite(f.changePct) || f.changePct >= SWING_MAX_DOWN_DAY, detail: `今日 ${signed(f.changePct)}%` },
      ];
      const passed = haveBase && checks.every((c) => c.pass);
      const warns = [];
      if (f.bandSigma > 2.0) warns.push("已突破上軌");
      if (Number.isFinite(f.volumeRatio5) && f.volumeRatio5 < 1) warns.push("量縮");
      if (f.recentCorporateGap) warns.push(f.recentCorporateActionSource === "official"
        ? "近期除權息(官方已還原)"
        : f.recentCorporateActionSource === "mixed" ? "近期權息含疑似跳空(官方＋估算還原)" : "近期疑似權息跳空(估算還原)");
      if (f.corporateActionUnresolved) warns.push("公司行為公式資料未完整");
      if (f.historyGap) warns.push("官方歷史有日期缺口(均線可能失真)");
      if (f.volumeFactorUnknown) warns.push("配股比率未公告(量比可能偏高)");
      return { checks, passed, warns, desc: `沿上軌強勢，MACD連續${f.goldenCrossDays}天維持金叉${f.histRising ? "、柱狀放大" : ""}` };
    },
    detect(f) {
      const r = this.evaluate(f);
      return r.passed ? { key: this.key, name: this.name, desc: r.desc, warns: r.warns } : null;
    },
  },
];

export function classifySwingScenario(features, scenarioKey = "") {
  for (const detector of SWING_SCENARIOS) {
    if (scenarioKey && detector.key !== scenarioKey) continue;
    const hit = detector.detect(features);
    if (hit) return hit;
  }
  return null;
}

// 交易計畫：進場=收盤；建議停損固定 -5%、啟動移停固定 +5%（對齊參考 App 的簡單規則）；
// 結構停損取「擺動低點 / 布林下軌 / MA20」中最接近價格的支撐；目標取擺動高點，否則用量測幅度。
export function buildSwingPlan(features) {
  const entry = roundToStockTick(features.last.close);
  const initialStop = roundToStockTick(entry * 0.95, "down");
  const trailingTrigger = roundToStockTick(entry * 1.05, "up");

  const swingLow = features.swings.lows.at(-1)?.price;
  const supports = [swingLow, features.boll?.lower, features.ma20]
    .filter((value) => Number.isFinite(value) && value < entry);
  let structuralStop = supports.length ? Math.max(...supports) : entry * 0.9;
  structuralStop = Math.max(structuralStop, entry * 0.82);  // 結構停損不超過 -18%
  structuralStop = Math.min(structuralStop, entry * 0.98);  // 也至少留 2% 風險，避免 RR 爆量
  structuralStop = roundToStockTick(structuralStop, "down");

  const risk = entry - structuralStop;
  // 目標優先用「上方最近的壓力」（擺動高點中高於現價者取最低的那個）；
  // 若已創新高、上方無壓力，改用「量測幅度」（本波回檔前的高低差往上投射）。
  // 這樣盈虧比會隨個股結構自然變化（接近壓力 RR 小、剛起漲 RR 大），而不是恆等於 2R。
  // `> entry × 1.02` 這道過濾**刻意保留**，而且它不是 D-25 那類的缺陷。
  // 「上軌續攻」選的就是貼著近期高點的股票，所以最近的擺動高點必然貼著收盤價：
  // 實測 2026-07-24 通過的 16 檔裡有 11 檔的最近擺動高點在 +0.11%~+1.81%（陽明 +0.11%、
  // 聯強 +0.23%、興富發 +0.34%），拿它們當目標算出來的 RR 是 0.00~0.53，整批會被剔除。
  // 那些價位不是「可以獲利了結的壓力」，是收盤價本身的雜訊。
  // 與 D-25 的差別：+3% 下限是把目標**抬到壓力之上**（憑空造出報酬）；這道過濾是**跳過
  // 不能用的價位**改用量測幅度，是不同的操作。
  // 但被跳過的價位仍然是真實的關卡（例如威強電壓力在 +1.81%、目標卻在 +15%），
  // 所以下面把它一起回傳，讓畫面說出來——不改數字，只是不再隱瞞。
  const upperHighs = features.swings.highs
    .map((point) => point.price)
    .filter((price) => Number.isFinite(price) && price > entry);
  const nearestResistance = upperHighs.length ? Math.min(...upperHighs) : null;
  const overheadHighs = upperHighs.filter((price) => price > entry * 1.02);
  const overhead = overheadHighs.length ? Math.min(...overheadHighs) : null;
  // 量測幅度＝「本波回檔的高低差」往上投射。加上 D-11 的時序約束之後，這個幅度可能退化成 0
  // （高點就是最後一根，還沒回檔過）——那時量測幅度是**沒有定義**，不是零。
  // 舊寫法沒有區分，rawTarget 會等於 entry、target 取整後 reward=0、rr=0。
  // 順帶修掉一個死碼：`entry + risk * 2` 這條兜底原本永遠到不了（measuredMove 在兩個呼叫端
  // 都不可能是 null，因為它們已先把列過濾成 OHLC 全部有限），現在它才真的會被用到。
  const swingRange = Number.isFinite(features.recentHigh) && Number.isFinite(features.pullbackLow)
    ? features.recentHigh - features.pullbackLow
    : null;
  const measuredMove = Number.isFinite(swingRange) && swingRange > 0 ? entry + swingRange : null;
  // 結構停損至少留 2% 風險（見上面的 clamp），所以 2R 一定大於一個升降單位，不會退化成 entry。
  const rawTarget = overhead ?? measuredMove ?? entry + risk * 2;
  // D-25：舊寫法是 Math.max(conservativeTarget, roundToStockTick(entry * 1.03, "up"))，
  // 也就是「目標至少 +3%」的下限。它與同一行註解宣稱的「向下取整避免高估報酬」正好相反：
  // 上方壓力若只在 +1%，下限會把目標硬抬到壓力之上，reward 憑空變大、RR 跟著虛胖，
  // 於是本該被 SWING_MIN_RR 剔除的設定剛好通過。實測 2026-07-24：現行 13 檔通過 RR≥1，
  // 其中 6 檔的目標是被這道下限抬上去的（中租-KY 1.0→1.6、興富發 1.0→1.5）。
  // 下限的用意應該是「不要提出目標太小的交易」，但正確的回應是**拒絕這筆交易**（RR 不足），
  // 不是把目標膨脹到通過門檻。拿掉之後 RR≥1 這道關才真的在做它宣稱的事。
  const target = roundToStockTick(rawTarget, "down"); // 一律向下取整，不再有下限

  const reward = target - entry;
  const rr = risk > 0 ? roundTo(reward / risk) : null;
  // 淨盈虧比：來回成本打**兩邊**——它同時吃掉報酬、又墊高實際虧損。
  //   淨報酬 = 目標 − 進場 − 成本×進場       淨風險 = 進場 − 停損 + 成本×進場
  // 所以淨 RR = 1 的臨界是「reward − risk > 2 × 成本 × 進場價」＝ 進場價的 0.942%。
  // 這是 `SWING_MIN_RR` 真正該把關的數字：那道門檻宣稱「風險大於報酬的設定不值得做」，
  // 用毛價算的話在邊緣區間根本沒做到——實測 2026-07-24 通過毛 RR≥1 的 16 檔裡，
  // 5 檔的淨 RR 其實 <1（中租-KY 1.00→0.63、至上 1.10→0.75、聯強 1.10→0.75）。
  // 這與 D-25 拿掉 +3% 下限是同一類問題：一道門檻沒有在做它宣稱的事。
  // 毛 RR 仍然保留並顯示——它是「圖上的結構」；淨 RR 是「值不值得做」，用它把關。
  // 成本本身仍是低估：VERIFY_COST_NOTE 已載明未計每筆最低 20 元手續費與滑價。
  const costPerShare = entry * (VERIFY_ROUND_TRIP_COST_PCT / 100);
  const netRisk = risk + costPerShare;
  const rrNet = netRisk > 0 ? roundTo((reward - costPerShare) / netRisk) : null;
  return {
    entry, initialStop, trailingTrigger, structuralStop, target, rr, rrNet,
    // 被 2% 過濾跳過的最近壓力：不影響目標，但使用者該知道上方還有關卡。
    nearestResistance: nearestResistance !== null && (overhead === null || nearestResistance < overhead)
      ? roundTo(nearestResistance)
      : null,
  };
}

// 0~100 連續評分：趨勢結構 + MACD 動能 + 攻防區位置 + 量能 + 流動性。權重可調。
// 用連續量（斜率、天數、距中軌幅度、量比、成交值）而非單純過門檻，排行榜才有鑑別度。
export function scoreSwing(features, plan, scenarioKey = "midBandDefense") {
  let score = 0;
  // 趨勢結構（上限 ~26）
  if (Number.isFinite(features.ma20)) score += features.last.close > features.ma20 ? 8 : 0;
  if (Number.isFinite(features.ma60)) score += features.last.close > features.ma60 ? 6 : 0;
  if (Number.isFinite(features.ma5) && Number.isFinite(features.ma20)) score += features.ma5 > features.ma20 ? 6 : 0;
  score += Math.max(0, Math.min(6, features.ma20Slope * 3));            // 中軌斜率，越陡越高
  // MACD 動能（上限 ~22）
  if (features.goldenCross) score += 6;
  if (features.histRising) score += 6;
  score += Math.max(0, Math.min(10, features.goldenCrossDays));         // 金叉維持天數，封頂 10
  // 位置分（上限 ~16）：依場景不同。中軌攻防越貼中軌越好；強勢續攻越貼上軌越好（沿上軌續攻）。
  if (Number.isFinite(features.bandSigma)) {
    const s = Math.abs(features.bandSigma);
    if (scenarioKey === "strongContinuation") {
      score += s <= 1.8 ? Math.min(14, s * 8) : Math.max(0, 14 - (s - 1.8) * 10); // 約 1.8σ（貼上軌）最高，過度延伸扣分
    } else {
      score += Math.max(0, 16 - s * 8); // 0σ→16、1σ→8、2σ→0
    }
  }
  // 量能（上限 ~10）
  if (Number.isFinite(features.volumeRatio5)) {
    score += Math.max(0, Math.min(10, (features.volumeRatio5 - 0.8) * 8));
  }
  // 流動性（上限 ~10）
  if (Number.isFinite(features.last.tradeValue) && features.last.tradeValue > 0) {
    score += Math.max(0, Math.min(10, Math.log10(features.last.tradeValue / 1e7) * 5));
  } else if (Number.isFinite(features.avgVol20) && features.avgVol20 > 0) {
    score += Math.max(0, Math.min(10, Math.log10(features.avgVol20) * 2.5));
  }
  // 盈虧比（上限 ~16）：把風險報酬納入排名，RR 越高越前面（RR 1→0、2→8、3→16）。
  // 這樣評分＝「型態品質 × 划不划算」，排名才不會把 RR 爛的設定排到前面。
  // v22 起用**淨** RR（與 SWING_MIN_RR 的門檻同一口徑）：毛 RR 1.10 的設定淨值可能只剩 0.75，
  // 排序若用毛值會把邊緣設定排到前面；沒有 rrNet 的舊計畫才退回毛 RR。
  const rr = Number(Number.isFinite(Number(plan?.rrNet)) ? plan.rrNet : plan?.rr);
  if (Number.isFinite(rr)) score += Math.max(0, Math.min(16, (rr - 1) * 8));
  return Math.round(Math.max(0, Math.min(100, score)));
}

export function buildSwingPick(quote, features, scenario, plan, score) {
  return {
    code: quote.code,
    name: quote.name,
    exchange: quote.exchange,
    market: quote.exchange === "TPEx" ? "上櫃" : "上市",
    scenario,
    score,
    price: roundTo(features.last.close),
    changePct: roundTo(features.changePct),
    avgVolLots: Math.round(features.avgVol20 || 0),
    volumeRatio5: roundTo(features.volumeRatio5),
    // 今天整天只有漲停這一個成交價 → plan.entry 掛不到單。標示而不剔除：訊號本身是真的
    //（這檔確實強勢），只是今天這個價位進不去，明天的價格也不會是這個 entry。
    fillRisk: features.limitUpLocked ? "limit-up-locked" : null,
    plan,
    indicators: {
      ma5: roundTo(features.ma5),
      ma20: roundTo(features.ma20),
      ma60: roundTo(features.ma60),
      bollMid: roundTo(features.boll?.mid),
      bollUpper: roundTo(features.boll?.upper),
      bollLower: roundTo(features.boll?.lower),
      goldenCrossDays: features.goldenCrossDays,
      pullbackDepthPct: roundTo(features.pullbackDepthPct),
    },
    asOf: features.last.date,
  };
}

// 波段候選池：不限當日紅黑（要找回檔），只用流動性過濾再取前 N 檔送去抓歷史。
export function preselectSwingQuotes(reference, riskSets, dateCompact, maxCandidates = 240) {
  // 注意/處置股不再剔除，改在 pick 上標示（前端可切換隱藏）。
  // 停牌/下市股則硬排除：掛單也不會成交，出現在清單只會誤導。
  return [...reference.byCode.values()]
    .filter(isOrdinaryStock)
    .filter((quote) => !riskSets?.halted?.has(quote.code) && !riskSets?.delisted?.has(quote.code))
    .filter((quote) => !dateCompact || !quote.rawDate || toCompactDate(quote.rawDate) <= dateCompact)
    .filter((quote) => Number.isFinite(quote.price) && Number.isFinite(quote.previousClose))
    .filter((quote) => (quote.volumeLots || 0) >= 500)
    .sort((a, b) => (b.volumeLots || 0) - (a.volumeLots || 0))
    .slice(0, maxCandidates)
    .map((quote) => quote);
}


export function evaluateSwingCandidate(quote, features, latestDate, scenarioKey) {
  if (!features) return { hits: [], pick: null, outcome: "feature-insufficient", historySuccess: true, freshHistory: false, featureReady: false };
  if (features.corporateActionUnresolved) {
    return { hits: [], pick: null, outcome: "corporate-action-unresolved", historySuccess: true, freshHistory: false, featureReady: false };
  }
  // 嚴格新鮮度：只收「資料有到當日（latestDate）」的標的。大量並發抓官方逐檔歷史時，當日 K 常被
  // 證交所限流漏抓→退回前一交易日，而那種「拉回、看似貼中軌」的過期價會選出根本已噴出的假標的
  // （例：玉晶光 6/12 收 662 看似貼中軌，6/15 其實已 728、距中軌 +18%）。寧可少幾檔，也不要用過期價算。
  // （append 已盡量用整批收盤把當日那根補上；補不到、Yahoo 也沒有的就在這裡剔除。）
  if (toCompactDate(features.last.date) < latestDate) {
    return { hits: [], pick: null, outcome: "history-stale", historySuccess: true, freshHistory: false, featureReady: true };
  }
  const plan = buildSwingPlan(features);
  // 盈虧比下限：風險>報酬的設定不值得做，直接剔除（也自然淘汰離中軌過遠→停損遠→RR 爛的股）。
  // 用**淨** RR 把關：門檻宣稱「風險大於報酬的設定不值得做」，那就得算進來回成本，
  // 否則毛 RR 1.0~1.2 這一段全部是「看起來剛好過關、實際上賠錢」（見 buildSwingPlan 的說明）。
  if (!Number.isFinite(plan.rrNet) || plan.rrNet < SWING_MIN_RR) {
    return { hits: [], pick: null, outcome: "rr-filtered", historySuccess: true, freshHistory: true, featureReady: true };
  }
  // 對「所有場景」分類做命中計數：讓分頁能同時顯示兩個場景今天各有幾檔（兩場景互斥、理論上不重疊）。
  // 場景判定不影響 plan，RR 過濾對所有場景一致，所以計數與選股套用的是完全相同的門檻。
  const hits = SWING_SCENARIOS.filter((detector) => detector.detect(features)).map((d) => d.key);
  if (!hits.length) return { hits: [], pick: null, outcome: "no-match", historySuccess: true, freshHistory: true, featureReady: true };
  // 只為「要求的場景」建完整 pick（沒指定就取第一個命中的）；其餘命中只計數、不進榜單。
  const scenario = scenarioKey
    ? (hits.includes(scenarioKey) ? classifySwingScenario(features, scenarioKey) : null)
    : classifySwingScenario(features);
  let pick = null;
  if (scenario) {
    const score = scoreSwing(features, plan, scenario.key);
    pick = buildSwingPick(quote, features, scenario, plan, score);
  }
  return { hits, pick, outcome: "matched", historySuccess: true, freshHistory: true, featureReady: true };
}

// 一次掃描涵蓋所有場景：把命中依場景分組、各自依分數排名（每個場景都有自己的 RANK 1），
// 整份存進同一個快照，回傳時再依「要求的場景＋limit」切片。這樣兩個分頁共用同一次掃描，
// 命中數與計算時間天生一致，不會因為各自掃描而對不上（場景互斥，每檔只屬於一個場景）。
export function rankSwingPicks(matched) {
  const byScenario = new Map();
  for (const pick of matched) {
    const key = pick.scenario.key;
    if (!byScenario.has(key)) byScenario.set(key, []);
    byScenario.get(key).push(pick);
  }
  const picks = [];
  for (const list of byScenario.values()) {
    list
      .sort((a, b) => b.score - a.score || (b.plan.rr || 0) - (a.plan.rr || 0))
      .slice(0, 80)
      .forEach((pick, index) => picks.push({ ...pick, rank: index + 1 }));
  }
  return picks;
}
