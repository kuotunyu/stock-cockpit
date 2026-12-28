import { roundTo, roundToStockTick } from "./verification-metrics.mjs";
import { toCompactDate, compactToSlashDate } from "./date-utils.mjs";
import { isOfficialCorporateActionSource, applyPriceAdjustments } from "./price-adjustments.mjs";

export function average(values) {
  const clean = values.filter((value) => Number.isFinite(value));
  if (!clean.length) return null;
  return clean.reduce((sum, value) => sum + value, 0) / clean.length;
}

export function normalizeAnalysisPeriod(value) {
  if (value === "week" || value === "weekly") return "week";
  if (value === "month" || value === "monthly") return "month";
  return "day";
}

export function getWeekKey(dateText) {
  const compact = toCompactDate(dateText);
  if (!compact) return String(dateText || "");
  const date = new Date(Date.UTC(Number(compact.slice(0, 4)), Number(compact.slice(4, 6)) - 1, Number(compact.slice(6, 8))));
  const day = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() - day + 1);
  const year = date.getUTCFullYear();
  return `${year}-W${String(Math.ceil((((date - Date.UTC(year, 0, 1)) / 86400000) + 1) / 7)).padStart(2, "0")}`;
}

export function aggregateHistoryByPeriod(history, period) {
  if (period === "day") return history.map((row) => ({ ...row }));
  const groups = new Map();
  for (const row of history) {
    const key = period === "month" ? toCompactDate(row.date).slice(0, 6) : getWeekKey(row.date);
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  return [...groups.values()].map((rows) => {
    const sorted = rows.slice().sort((a, b) => toCompactDate(a.date).localeCompare(toCompactDate(b.date)));
    const first = sorted[0];
    const last = sorted.at(-1);
    return {
      date: last.date,
      rawDate: last.rawDate,
      code: last.code,
      name: last.name,
      exchange: last.exchange,
      open: first.open,
      high: Math.max(...sorted.map((row) => row.high).filter(Number.isFinite)),
      low: Math.min(...sorted.map((row) => row.low).filter(Number.isFinite)),
      close: last.close,
      previousClose: first.previousClose,
      change: last.close !== null && first.previousClose !== null ? last.close - first.previousClose : null,
      volumeShares: sorted.reduce((sum, row) => sum + (Number(row.volumeShares) || 0), 0),
      volumeLots: sorted.reduce((sum, row) => sum + (Number(row.volumeLots) || 0), 0),
      tradeValue: sorted.reduce((sum, row) => sum + (Number(row.tradeValue) || 0), 0),
      transactions: sorted.reduce((sum, row) => sum + (Number(row.transactions) || 0), 0),
      source: last.source,
    };
  }).sort((a, b) => toCompactDate(a.date).localeCompare(toCompactDate(b.date)));
}

export function addPreviousClose(history) {
  return history.map((row, index) => ({
    ...row,
    previousClose: index > 0 ? history[index - 1].close : row.previousClose,
  }));
}

export function emaSeries(values, span) {
  const multiplier = 2 / (span + 1);
  const output = [];
  let previous = null;
  for (const value of values) {
    if (!Number.isFinite(value)) {
      output.push(previous);
      continue;
    }
    previous = previous === null ? value : value * multiplier + previous * (1 - multiplier);
    output.push(previous);
  }
  return output;
}

export function movingAverageSeries(rows, field, windowSize) {
  return rows.map((_, index) => {
    const slice = rows.slice(Math.max(0, index - windowSize + 1), index + 1).map((row) => row[field]);
    return slice.length >= windowSize ? average(slice) : null;
  });
}

// emaSeries 直接把第一個值當 seed，沒有「期數未滿」保護，所以 MACD 從第 0 根就會吐數字，
// 而那個數字被 seed 主導、不是真的動能。movingAverageSeries 本來就有這道保護（放大圖前幾根
// MA 顯示 "--" 就是它），MACD 卻沒有。技術分析頁月 K 只抓 24 個月，seed 在第 24 根權重仍有
// 6.66%——不是邊緣個股偶發，是月 K 常態；實測 18 根月 K、後 17 根零波動時 dif 仍高達 +6.05
// （相當於股價 6% 的憑空動能），buildTechnicalSignals 會據此吐「MACD 負轉正」給使用者。
// 遮罩規則：dif 要等慢線滿期（index >= slow-1）；dea 是 dif 再取一次 EMA，
// 所以要再等 signal-1 根（index >= slow+signal-2）。兩個消費端都已用 Number.isFinite 守著，
// 資料不足時訊號不觸發即可，不會讓整頁失敗。
export function computeMacd(rows, fast = 8, slow = 17, signal = 9) {
  const closes = rows.map((row) => row.close);
  const fastEma = emaSeries(closes, fast);
  const slowEma = emaSeries(closes, slow);
  const difWarmupIndex = Math.max(fast, slow) - 1;
  const deaWarmupIndex = difWarmupIndex + signal - 1;
  const dif = closes.map((_, index) => {
    if (index < difWarmupIndex) return null;
    const fastValue = fastEma[index];
    const slowValue = slowEma[index];
    return Number.isFinite(fastValue) && Number.isFinite(slowValue) ? fastValue - slowValue : null;
  });
  const deaRaw = emaSeries(dif, signal);
  const dea = deaRaw.map((value, index) => (index < deaWarmupIndex ? null : value));
  return rows.map((row, index) => ({
    date: row.date,
    dif: dif[index],
    dea: dea[index],
    histogram: Number.isFinite(dif[index]) && Number.isFinite(dea[index]) ? dif[index] - dea[index] : null,
  }));
}

export function findSwingPoints(rows, windowSize = 2) {
  const highs = [];
  const lows = [];
  for (let index = windowSize; index < rows.length - windowSize; index += 1) {
    const current = rows[index];
    const around = rows.slice(index - windowSize, index + windowSize + 1);
    const isHigh = around.every((row, aroundIndex) => aroundIndex === windowSize || current.high > row.high);
    const isLow = around.every((row, aroundIndex) => aroundIndex === windowSize || current.low < row.low);
    if (isHigh) highs.push({ index, date: current.date, price: current.high });
    if (isLow) lows.push({ index, date: current.date, price: current.low });
  }
  return { highs, lows };
}

export function buildTrendLine(points, type, lastIndex) {
  const usable = points.slice(-5);
  if (usable.length < 2) return null;
  const first = usable.at(-2);
  const second = usable.at(-1);
  if (!first || !second || first.index === second.index) return null;
  const slope = (second.price - first.price) / (second.index - first.index);
  const intercept = first.price - slope * first.index;
  const valueAtLast = slope * lastIndex + intercept;
  return {
    type,
    points: [first, second],
    slope,
    intercept,
    valueAtLast,
  };
}

function valueOnLine(line, index) {
  if (!line) return null;
  return line.slope * index + line.intercept;
}

export function buildFibonacci(rows, swings, breakout) {
  if (!breakout || rows.length < 10) return { active: false, levels: [], observation: null };
  const lastIndex = rows.length - 1;
  const recentLow = swings.lows.filter((point) => point.index < lastIndex).at(-1);
  const highCandidates = recentLow
    ? rows.slice(recentLow.index, lastIndex + 1).map((row, offset) => ({ index: recentLow.index + offset, date: row.date, price: row.high }))
    : rows.slice(-60).map((row, offset) => ({ index: Math.max(0, rows.length - 60) + offset, date: row.date, price: row.high }));
  const recentHigh = highCandidates.reduce((best, point) => (!best || point.price > best.price ? point : best), null);
  if (!recentLow || !recentHigh || recentHigh.price <= recentLow.price) return { active: false, levels: [], observation: null };
  const range = recentHigh.price - recentLow.price;
  const lastClose = rows.at(-1).close;
  const tolerance = Math.max(lastClose * 0.015, range * 0.04);
  const levels = [0.382, 0.5, 0.618].map((ratio) => {
    const price = recentHigh.price - range * ratio;
    return {
      ratio,
      price,
      near: Math.abs(lastClose - price) <= tolerance,
    };
  });
  const observation = levels.find((level) => level.near) || null;
  return {
    active: true,
    swingLow: recentLow,
    swingHigh: recentHigh,
    levels,
    observation,
    tolerance,
  };
}

export function buildTechnicalSignals(rows, macd, maShort, maMid, swings, supportLine, resistanceLine) {
  const lastIndex = rows.length - 1;
  const last = rows[lastIndex];
  const previous = rows[lastIndex - 1];
  const lastMacd = macd[lastIndex] || {};
  const previousMacd = macd[lastIndex - 1] || {};
  const previous2Macd = macd[lastIndex - 2] || {};
  const supportNow = valueOnLine(supportLine, lastIndex);
  const supportPrevious = valueOnLine(supportLine, lastIndex - 1);
  const resistanceNow = valueOnLine(resistanceLine, lastIndex);
  const resistancePrevious = valueOnLine(resistanceLine, lastIndex - 1);
  const breakout = Number.isFinite(resistanceNow) && last.close > resistanceNow && (!previous || previous.close <= resistancePrevious);
  const breakdown = Number.isFinite(supportNow) && last.close < supportNow && (!previous || previous.close >= supportPrevious);
  const histogramTurnPositive = Number.isFinite(lastMacd.histogram) && Number.isFinite(previousMacd.histogram) && previousMacd.histogram <= 0 && lastMacd.histogram > 0;
  const histogramExpanding = Number.isFinite(lastMacd.histogram)
    && Number.isFinite(previousMacd.histogram)
    && Number.isFinite(previous2Macd.histogram)
    && lastMacd.histogram > previousMacd.histogram
    && previousMacd.histogram > previous2Macd.histogram;
  const histogramShrinking = Number.isFinite(lastMacd.histogram)
    && Number.isFinite(previousMacd.histogram)
    && Number.isFinite(previous2Macd.histogram)
    && lastMacd.histogram < previousMacd.histogram
    && previousMacd.histogram < previous2Macd.histogram;
  const avgVol20 = average(rows.slice(Math.max(0, lastIndex - 20), lastIndex).map((row) => row.volumeLots));
  const volumeAbove20 = Number.isFinite(avgVol20) && last.volumeLots > avgVol20;
  const aboveMa = Number.isFinite(maShort[lastIndex])
    && Number.isFinite(maMid[lastIndex])
    && last.close > maShort[lastIndex]
    && last.close > maMid[lastIndex];
  const previousSwingLow = swings.lows.filter((point) => point.index < lastIndex).at(-1);
  const brokePreviousSwingLow = previousSwingLow ? last.close < previousSwingLow.price : false;
  const bodyPct = previous?.close ? ((last.close - last.open) / previous.close) * 100 : 0;
  const longBlackVolume = last.close < last.open && bodyPct <= -3 && Number.isFinite(avgVol20) && last.volumeLots > avgVol20 * 1.5;
  const longWatch = breakout && (histogramTurnPositive || histogramExpanding) && volumeAbove20 && aboveMa;
  const risks = [];
  if (breakdown) risks.push("收盤價跌破上升趨勢線");
  if (histogramShrinking) risks.push("MACD 柱狀圖連續縮小");
  if (brokePreviousSwingLow) risks.push("跌破前一個波段低點");
  if (longBlackVolume) risks.push("放量長黑K");
  const signals = [];
  if (breakout) signals.push("突破壓力線");
  if (breakdown) signals.push("跌破支撐線");
  if (histogramTurnPositive) signals.push("MACD 負轉正");
  if (histogramExpanding) signals.push("MACD 持續放大");
  if (volumeAbove20) signals.push("成交量大於 20 日均量");
  if (aboveMa) signals.push("站上短中期均線");
  return {
    breakout,
    breakdown,
    // 「站在線的哪一側」是**狀態**，「今天剛穿過」是**事件**（breakout/breakdown 要求前一根還在線的另一側）。
    // 舊寫法只回事件，於是價格早就站上壓力線之後，畫面同時顯示「壓力 3669.71」與
    // 「目前沒有明確突破或跌破」——使用者看到收盤 3750 高於壓力 3670 卻被告知沒突破。
    // 邏輯沒錯（那次突破不是今天），但那句話把「不是今天」講成了「沒有」。
    // 實例：2454 聯發科 2026-07-24（收 3750／壓力線 3669.71）。
    aboveResistance: Number.isFinite(resistanceNow) && last.close > resistanceNow,
    belowSupport: Number.isFinite(supportNow) && last.close < supportNow,
    longWatch,
    risks,
    signals,
    checks: {
      closeAboveResistance: breakout,
      macdOk: histogramTurnPositive || histogramExpanding,
      volumeAbove20,
      aboveMovingAverages: aboveMa,
      histogramTurnPositive,
      histogramExpanding,
      histogramShrinking,
      brokePreviousSwingLow,
      longBlackVolume,
    },
  };
}

function standardDeviationValues(values) {
  const usable = values.filter(Number.isFinite);
  if (usable.length < 2) return null;
  const mean = average(usable);
  return Math.sqrt(average(usable.map((value) => (value - mean) ** 2)));
}

// 布林通道：中軌 = MA20，上/下軌 = 中軌 ± mult×σ。回傳逐列序列。
export function bollingerSeries(rows, period = 20, mult = 2) {
  const closes = rows.map((row) => row.close);
  return rows.map((_, index) => {
    if (index < period - 1) return { mid: null, upper: null, lower: null, bandwidth: null };
    const window = closes.slice(index - period + 1, index + 1);
    const mid = average(window);
    const sd = standardDeviationValues(window);
    if (!Number.isFinite(mid) || !Number.isFinite(sd)) return { mid: null, upper: null, lower: null, bandwidth: null };
    const upper = mid + mult * sd;
    const lower = mid - mult * sd;
    return { mid, upper, lower, bandwidth: mid ? (upper - lower) / mid : null };
  });
}

export function averageTrueRange(rows, period = 14) {
  if (rows.length < 2) return null;
  const trueRanges = rows.map((row, index) => {
    if (index === 0) return row.high - row.low;
    const prev = rows[index - 1];
    return Math.max(row.high - row.low, Math.abs(row.high - prev.close), Math.abs(row.low - prev.close));
  });
  return average(trueRanges.slice(-period));
}

// 還原權息必須在「日 K」層完成，再彙總成週／月，順序不可顛倒。
// 先彙總再還原的話，除權息當天會先跟同週（同月）其他交易日混成一根，事件前後的價格被平均掉，
// 還原因子就再也套不到正確的邊界上：那根週 K 會同時留著「還原前的開盤」與「還原後的收盤」，
// 憑空長出一根假長黑，而且之後每一根的相對位置全歪。
export function buildAdjustedPeriodRows(resolveCorporateActionAdjustments, dailyHistory, officialActions, {
  period = "day",
  allowHeuristicFallback = false,
  maxBars = 180,
} = {}) {
  const complete = (row) => [row.open, row.high, row.low, row.close].every(Number.isFinite);
  // 先在日線層濾掉半根 K：缺 close 會直接斷掉還原因子的推導鏈（前收拿不到就算不出比率），
  // 留著只會讓某個事件被靜默跳過。
  const dailyRows = (dailyHistory || []).filter(complete);
  const options = { allowHeuristicFallback };
  const adjustments = resolveCorporateActionAdjustments(dailyRows, officialActions, options);
  const adjustedDaily = applyPriceAdjustments(dailyRows, adjustments);
  const allPeriods = addPreviousClose(aggregateHistoryByPeriod(adjustedDaily, period)).filter(complete);
  const rows = maxBars > 0 ? allPeriods.slice(-maxBars) : allPeriods;

  // 只有落在可見區間內的事件會影響畫面：還原因子從最後一根往回累乘，一個事件只調整
  // 「它之前」的 K。所以比第一根可見 K 更早的事件對這張圖毫無作用，列出來只會讓使用者
  // 以為圖上有他看不到的調整。事件正好落在第一根可見 K 當天也一樣——被調整的全在畫面外。
  const cut = allPeriods.length - rows.length;
  const lastHiddenDate = cut > 0 ? toCompactDate(allPeriods[cut - 1]?.date) : "";
  // 週／月 K 的 date 是該期間的最後一個交易日，所以可見起點要換算回「日」層再比。
  const firstVisibleDate = dailyRows
    .map((row) => toCompactDate(row.date))
    .find((date) => date && (!lastHiddenDate || date > lastHiddenDate)) || "";
  const dateAt = (index) => toCompactDate(dailyRows[index]?.date);
  const inWindow = (index) => {
    const date = dateAt(index);
    return Boolean(date) && Boolean(firstVisibleDate) && date > firstVisibleDate;
  };
  const events = [...adjustments.entries()]
    .filter(([index]) => inWindow(index))
    .map(([index, adjustment]) => ({
      date: dateAt(index),
      source: adjustment.source,
      ratio: roundTo(adjustment.ratio, 4),
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
  const unresolvedDates = (adjustments.unresolvedIndices || [])
    .filter((index) => inWindow(index))
    .map((index) => dateAt(index))
    .filter(Boolean);

  const hasOfficial = events.some((event) => isOfficialCorporateActionSource(event.source));
  const hasEstimated = events.some((event) => !isOfficialCorporateActionSource(event.source));
  const officialCount = events.filter((event) => isOfficialCorporateActionSource(event.source)).length;
  const estimatedCount = events.length - officialCount;
  // 用詞受 stock1-domain 約束：只有官方公告可以講「除權息」，跳空推測一律寫「疑似／估算還原」，
  // 不能讓使用者以為那天一定發生過公司行動。
  const notes = [];
  if (officialCount > 0) {
    notes.push(`圖上歷史價格已依官方除權息公告還原 ${officialCount} 次，與當時的實際成交價不同；最新一根維持實際價格。`);
  }
  if (estimatedCount > 0) {
    notes.push(`另有 ${estimatedCount} 次為「疑似公司行動」的跳空估算還原（非官方確認），僅供圖形參考。`);
  }
  if (unresolvedDates.length > 0) {
    notes.push(`${unresolvedDates.map(compactToSlashDate).join("、")} 官方公司行動的公式欄位尚未齊備，該日之前的價格未經正確還原，暫不提供型態結論。`);
  }
  if (!allowHeuristicFallback) {
    notes.push("ETF／權證等商品沒有 ±10% 漲跌幅前提，不套用跳空估算還原，只在有官方公告時還原。");
  }
  return {
    rows,
    corporateActions: {
      adjusted: events.length > 0,
      source: hasOfficial && hasEstimated ? "mixed" : hasOfficial ? "official" : hasEstimated ? "heuristic" : "",
      events,
      unresolvedDates,
      heuristicAllowed: Boolean(allowHeuristicFallback),
      // 升級成醒目提示的條件：只要圖上有「非官方確認」的估算還原，或有算不出來的官方事件。
      // 純官方還原是正常且精確的，天天都會發生（台股大多年年配息），不該長年掛著警示。
      alert: unresolvedDates.length > 0 || hasEstimated,
      notes,
    },
  };
}

// 台股漲停＝前收 × 1.1，再**向下**取到合法申報價位。所以「漲幅 ≥ 9.5%」判漲停並不精確：
// 實測前收 99.5 的漲停是 109（+9.55%）、前收 990 是 1085（+9.60%），低價股更接近 9.5 的邊界。
// 一定要反推真實漲停價再比對。
export function stockLimitUpPrice(previousClose) {
  if (!Number.isFinite(previousClose) || previousClose <= 0) return null;
  return roundToStockTick(previousClose * 1.1, "down");
}

// 「收在漲停」不等於「買不到」——實測 240 檔逐日回放 3,571 個合格 pick 裡有 233 個（6.52%）
// 收在漲停價，但其中 231 個盤中有開（high > low），整天都買得到，只是收盤剛好落在漲停。
// 真正買不到的是**一價鎖死**：整天只有漲停這一個成交價（2 個，0.06%）。
export function isLimitUpLockedBar(row, previousRow) {
  const limit = stockLimitUpPrice(Number(previousRow?.close));
  if (limit === null) return false;
  const high = Number(row?.high);
  const low = Number(row?.low);
  const close = Number(row?.close);
  if (![high, low, close].every(Number.isFinite)) return false;
  return high === low && Math.abs(close - limit) < 1e-9;
}
