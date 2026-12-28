import { pct, isOrdinaryStock } from "./quote-quality.mjs";
import { netReturnPct } from "./verification-metrics.mjs";
import { toCompactDate } from "./date-utils.mjs";
import { average, isLimitUpLockedBar } from "./technical-analysis.mjs";
import { CORPORATE_ACTION_RATIO_TOLERANCE } from "./price-adjustments.mjs";

export function computeMetrics(history) {
  if (history.length < 21) return null;
  const today = history.at(-1);
  const previousRows = history.slice(0, -1);
  const previous = previousRows.at(-1);
  if (!today || !previous || !today.close || !previous.close) return null;

  const last5 = history.slice(-5);
  const last20 = history.slice(-20);
  const previous5 = previousRows.slice(-5);
  const previous20 = previousRows.slice(-20);
  const ma5 = average(last5.map((row) => row.close));
  const ma20 = average(last20.map((row) => row.close));
  const avgVol5 = average(previous5.map((row) => row.volumeLots));
  const avgVol20 = average(previous20.map((row) => row.volumeLots));
  const changePct = pct(today.close - previous.close, previous.close);
  const amplitudePct = pct(today.high - today.low, previous.close);
  const closePosition = today.high === today.low ? 1 : (today.close - today.low) / (today.high - today.low);
  const volumeRatio5 = avgVol5 ? today.volumeLots / avgVol5 : null;
  const volumeRatio20 = avgVol20 ? today.volumeLots / avgVol20 : null;
  const turnover = null;

  return {
    date: today.date,
    code: today.code,
    name: today.name,
    exchange: today.exchange,
    source: today.source,
    open: today.open,
    high: today.high,
    low: today.low,
    close: today.close,
    previousClose: previous.close,
    change: today.close - previous.close,
    changePct,
    volumeLots: today.volumeLots,
    tradeValue: today.tradeValue,
    transactions: today.transactions,
    ma5,
    ma20,
    avgVol5,
    avgVol20,
    volumeRatio5,
    volumeRatio20,
    closePosition,
    amplitudePct,
    turnover,
  };
}

export function scoreStrong(metrics) {
  let score = 0;
  score += Math.min(35, (metrics.changePct - 3) * 7);
  score += Math.min(25, (metrics.volumeRatio5 - 1.5) * 12);
  score += Math.min(20, metrics.closePosition * 20);
  score += metrics.close > metrics.ma5 ? 10 : 0;
  score += metrics.close > metrics.ma20 ? 10 : 0;
  return Math.round(Math.max(0, score));
}

export function scoreDanger(metrics) {
  let score = 0;
  score += Math.min(30, Math.max(metrics.changePct, 0) * 4);
  score += Math.min(30, metrics.volumeRatio5 * 8);
  score += Math.min(20, metrics.amplitudePct * 2);
  score += metrics.closePosition < 0.55 ? 15 : 0;
  score += metrics.volumeRatio5 >= 5 ? 10 : 0;
  return Math.round(Math.max(0, score));
}

export function scoreReversal(metrics) {
  let score = 0;
  score += Math.min(20, Math.max(metrics.changePct, 0) * 5);
  score += metrics.close > metrics.open ? 18 : 0;
  score += Math.min(22, metrics.closePosition * 22);
  score += metrics.close > metrics.ma5 ? 20 : 0;
  score += metrics.close > metrics.ma20 ? 15 : 0;
  score += Math.min(15, metrics.volumeRatio5 * 6);
  return Math.round(Math.max(0, score));
}

export function buildRiskTags(metrics) {
  const tags = [];
  // 「查不到成交值」和「成交值真的很低」是兩件事，不能都叫低流動性——舊寫法用 falsy 判斷，
  // 當日 K 缺 tradeValue 時整份清單每一檔都會掛低流動性，標籤變雜訊、真正的警示跟著失效。
  if (!Number.isFinite(metrics.tradeValue)) tags.push("成交值未知");
  else if (metrics.tradeValue < 30_000_000) tags.push("低流動性");
  if (metrics.volumeRatio5 >= 5) tags.push("爆量過熱");
  if (metrics.amplitudePct >= 8) tags.push("高振幅");
  if (metrics.closePosition < 0.45) tags.push("收盤轉弱");
  if (metrics.turnover === null) tags.push("週轉率N/A");
  return tags;
}

export function buildReasons(metrics, group) {
  const reasons = [];
  if (group === "strongContinuation") {
    reasons.push(`漲幅 ${metrics.changePct.toFixed(2)}%`);
    reasons.push(`量比5 ${metrics.volumeRatio5.toFixed(2)}`);
    reasons.push(`收盤位置 ${(metrics.closePosition * 100).toFixed(0)}%`);
    reasons.push("站上 MA5/MA20");
  }
  if (group === "volumeDanger") {
    reasons.push(`量比5 ${metrics.volumeRatio5.toFixed(2)}`);
    reasons.push(`振幅 ${metrics.amplitudePct.toFixed(2)}%`);
    reasons.push(metrics.closePosition < 0.55 ? "收盤位置偏低" : "爆量過熱");
  }
  if (group === "pullbackReversal") {
    reasons.push(`漲幅 ${metrics.changePct.toFixed(2)}%`);
    reasons.push("收紅K");
    reasons.push(`收盤位置 ${(metrics.closePosition * 100).toFixed(0)}%`);
    reasons.push(metrics.close > metrics.ma5 ? "站回 MA5" : "守住 MA20");
  }
  return reasons;
}

export function evaluateGroups(metrics) {
  const groups = [];
  const commonOk = [metrics.changePct, metrics.volumeRatio5, metrics.volumeRatio20, metrics.closePosition, metrics.ma5, metrics.ma20, metrics.amplitudePct]
    .every((value) => Number.isFinite(value));
  if (!commonOk) return groups;

  if (
    metrics.changePct >= 3 &&
    metrics.changePct <= 9.5 &&
    metrics.volumeRatio5 >= 1.5 &&
    metrics.closePosition >= 0.7 &&
    metrics.close > metrics.ma5 &&
    metrics.close > metrics.ma20
  ) {
    groups.push({
      group: "strongContinuation",
      groupName: "強勢續攻",
      score: scoreStrong(metrics),
      reasons: buildReasons(metrics, "strongContinuation"),
    });
  }

  if (
    (metrics.changePct >= 5 || metrics.amplitudePct >= 6) &&
    metrics.volumeRatio5 >= 3 &&
    (metrics.closePosition < 0.55 || metrics.volumeRatio5 >= 5 || metrics.amplitudePct >= 9)
  ) {
    groups.push({
      group: "volumeDanger",
      groupName: "爆量高危",
      score: scoreDanger(metrics),
      reasons: buildReasons(metrics, "volumeDanger"),
    });
  }

  if (
    metrics.changePct >= 0 &&
    metrics.changePct <= 5 &&
    metrics.close > metrics.open &&
    metrics.closePosition >= 0.65 &&
    (metrics.close > metrics.ma5 || metrics.close > metrics.ma20)
  ) {
    groups.push({
      group: "pullbackReversal",
      groupName: "回檔轉強",
      score: scoreReversal(metrics),
      reasons: buildReasons(metrics, "pullbackReversal"),
    });
  }
  return groups;
}

export function summarizeRecentBacktest(history, group, days = 30) {
  const performances = [];
  const startIndex = Math.max(20, history.length - days - 1);
  for (let index = startIndex; index < history.length - 1; index += 1) {
    const metrics = computeMetrics(history.slice(0, index + 1));
    if (!metrics) continue;
    if (!evaluateGroups(metrics).some((item) => item.group === group)) continue;
    const performance = nextDayPerformance(history, index);
    if (performance) performances.push(performance);
  }
  if (!performances.length) {
    return {
      sampleSize: 0,
      hitPlus2Rate: null,
      avgOpenReturn: null,
      avgHighReturn: null,
      avgCloseReturn: null,
      brokeMinus2Rate: null,
    };
  }
  return {
    sampleSize: performances.length,
    hitPlus2Rate: performances.filter((item) => item.hitPlus2).length / performances.length,
    avgOpenReturn: average(performances.map((item) => item.openReturn)),
    avgHighReturn: average(performances.map((item) => item.highReturn)),
    avgCloseReturn: average(performances.map((item) => item.closeReturn)),
    avgCloseReturnNet: netReturnPct(average(performances.map((item) => item.closeReturn))),
    brokeMinus2Rate: performances.filter((item) => item.brokeMinus2).length / performances.length,
  };
}

export function buildPick(metrics, groupInfo, nextDay = null, recentBacktest = null) {
  return {
    code: metrics.code,
    name: metrics.name,
    exchange: metrics.exchange,
    group: groupInfo.group,
    groupName: groupInfo.groupName,
    score: groupInfo.score,
    reasons: groupInfo.reasons,
    riskTags: buildRiskTags(metrics),
    source: metrics.source,
    asOf: metrics.date,
    price: metrics.close,
    changePct: metrics.changePct,
    volumeLots: metrics.volumeLots,
    metrics: {
      volumeRatio5: metrics.volumeRatio5,
      volumeRatio20: metrics.volumeRatio20,
      closePosition: metrics.closePosition,
      ma5: metrics.ma5,
      ma20: metrics.ma20,
      amplitudePct: metrics.amplitudePct,
      turnover: metrics.turnover,
    },
    nextDayPerformance: nextDay,
    recentBacktest,
    // 訊號日整天只有漲停一個成交價：盤後想追也追不到，和波段同一個標記。
    ...(isLimitUpLockedBar({ high: metrics.high, low: metrics.low, close: metrics.close }, { close: metrics.previousClose }) ? { fillRisk: "limit-up-locked" } : {}),
  };
}

// 隔日沖候選池的絕對成交量下限（D-33，2026-07-26 使用者拍板）。
// 為什麼需要：排序權重是 |漲跌%| × log10(量+10)，量那一項的值域只有 1~5，壓不過 0~10 的
// 漲幅項——冷門股靠「相對爆量」很容易擠進 260 檔，而候選池有上限，它們會**擠掉**流動性
// 好的股票。實測基準日 2026-07-24：6103 合邦整天成交 5 張（17 萬元）拿到 78 分登上強勢續攻。
// 門檻刻意設得低（波段是 500 張）：只擋「真的買不到」的，其餘維持「低流動性」標籤讓使用者
// 自己判斷，與注意／處置股「顯示＋標示」的政策一致。實測 260 檔候選池擋掉 12 檔、上板少 3 檔。
const OVERNIGHT_MIN_VOLUME_LOTS = 100;
export function preselectQuotes(reference, riskSets, dateCompact, maxCandidates = 260) {
  // 注意/處置股不再剔除，改在 pick 上標示（前端可切換隱藏）。
  // 停牌/下市股則硬排除：掛單也不會成交，出現在清單只會誤導。
  return [...reference.byCode.values()]
    .filter(isOrdinaryStock)
    .filter((quote) => !riskSets?.halted?.has(quote.code) && !riskSets?.delisted?.has(quote.code))
    .filter((quote) => !dateCompact || toCompactDate(quote.asOf || quote.rawDate) === dateCompact)
    .filter((quote) => Number.isFinite(quote.price) && Number.isFinite(quote.previousClose))
    .filter((quote) => (Number(quote.volumeLots) || 0) >= OVERNIGHT_MIN_VOLUME_LOTS)
    .map((quote) => {
      const changePct = pct(quote.price - quote.previousClose, quote.previousClose) || 0;
      const amplitudePct = pct((quote.high || quote.price) - (quote.low || quote.price), quote.previousClose) || 0;
      const momentumValue = Math.abs(changePct) * Math.log10((quote.volumeLots || 0) + 10);
      return { quote, changePct, amplitudePct, momentumValue };
    })
    .filter((item) => item.changePct >= 0 || item.amplitudePct >= 5.5)
    .sort((a, b) => b.momentumValue - a.momentumValue)
    .slice(0, maxCandidates)
    .map((item) => item.quote);
}

export function groupPicks(picks, maxPerGroup = 20) {
  const groups = {
    strongContinuation: [],
    volumeDanger: [],
    pullbackReversal: [],
  };
  for (const pick of picks) {
    groups[pick.group].push(pick);
  }
  for (const key of Object.keys(groups)) {
    groups[key].sort((a, b) => b.score - a.score || (b.changePct || 0) - (a.changePct || 0));
    groups[key] = groups[key].slice(0, maxPerGroup);
  }
  return groups;
}

export function nextDayPerformance(history, signalIndex) {
  const signal = history[signalIndex];
  const next = history[signalIndex + 1];
  if (!signal || !next || !signal.close) return null;
  // 隔日若是除權息／減資日，價格會機械性跳空，拿訊號日收盤當基準會憑空記出大跌。
  // 交易所自己的昨收在事件日就是官方參考價，而且與 signal.close 來自同一份逐檔歷史、
  // 是相鄰兩根，比較基礎一致（不像跨來源比對會誤判）。缺值時退回原行為。
  const officialPreviousClose = Number(next.previousClose);
  const base = Number.isFinite(officialPreviousClose)
    && officialPreviousClose > 0
    && Math.abs(officialPreviousClose / signal.close - 1) > CORPORATE_ACTION_RATIO_TOLERANCE
    ? officialPreviousClose
    : signal.close;
  const openReturn = pct(next.open - base, base);
  const highReturn = pct(next.high - base, base);
  const closeReturn = pct(next.close - base, base);
  const lowReturn = pct(next.low - base, base);
  return {
    date: next.date,
    openReturn,
    highReturn,
    closeReturn,
    lowReturn,
    // 「曾觸及」：盤中最高／最低碰到 ±2%。它是 MFE／MAE，不是可實現損益（要在最高價出場得預掛限價單，
    // 觸及也不保證成交），而且兩者不互斥——高振幅的日子常常同時成立。
    hitPlus2: highReturn !== null && highReturn >= 2,
    brokeMinus2: lowReturn !== null && lowReturn <= -2,
    // 「可執行」：開盤賣／收盤賣的淨報酬（扣 VERIFY_ROUND_TRIP_COST_PCT）> 0 才算贏。
    openReturnNet: netReturnPct(openReturn),
    closeReturnNet: netReturnPct(closeReturn),
    winAtOpen: openReturn !== null && netReturnPct(openReturn) > 0,
    winAtClose: closeReturn !== null && netReturnPct(closeReturn) > 0,
  };
}
