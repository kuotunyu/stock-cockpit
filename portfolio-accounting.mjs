import { nextScheduledTradingDate } from "./verification-calendar.mjs";
import { roundTo } from "./verification-metrics.mjs";
import { toTaipeiCompactDate, toCompactDate, addDaysCompact } from "./date-utils.mjs";
import { TRADE_CORPORATE_ACTION_SIDE, sharesHeldBeforeExDate } from "./trade-ledger.mjs";

// 重放整份紀錄算持股與已實現損益。任何時點「賣出股數 > 當下庫存」→ ok:false（PUT 會被 400 擋下），
// 這同時保護「刪掉舊買單導致後面的賣單變賣超」的情境。
export function buildPortfolio(payload) {
  const records = Array.isArray(payload?.records) ? payload.records : [];
  const positions = new Map(); // code → { shares, cost }
  const dividendsByCode = new Map(); // code → { recognizedGross, receivableGross, receivedNet }
  const realized = [];
  for (const t of records) {
    const pos = positions.get(t.code) || { shares: 0, cost: 0 };
    if (t.side === TRADE_CORPORATE_ACTION_SIDE) {
      // 會計上：無償配股＝以 0 元取得股票，現增＝以認購價取得股票。兩者都只是「加股數、加成本」，
      // 均價自然稀釋，所以這裡不需要任何特殊公式。除息不走這裡（現金股利不動持股與成本）。
      // 權利股數要按「除權基準日**之前**的持股」算，不能用重放到這一筆時的 pos.shares。
      // 兩者在同日交易上會分岔，而且一定會分岔：compareTradeChronology 在缺 executedAt 時
      // 退回 createdAt 排序，而補登配股的快速鈕填的是「按下去的當下」——必然排在同日買賣之後。
      //   6/1 買 1000、7/10 再買 1000、7/10 除權 0.1 → 正確 +100 股，舊寫法給 +200
      //   6/1 買 1000、7/10 賣 600、7/10 除權 0.1   → 正確 +100 股，舊寫法給 +40
      //   6/1 買 2000、7/10 全賣、7/10 除權 0.5     → 正確 +1000 股，舊寫法 pos.shares 是 0
      //                                                → 整批蒸發，之後想賣還會被賣超檢查擋下
      // 基準日當天賣出仍然享有權利（那天的價格已經是除權後的參考價），所以守衛也要看
      // sharesBefore 而不是 pos.shares——否則「當天賣光」這個情境會被整個跳過。
      const entitledShares = sharesHeldBeforeExDate(records, t.code, toCompactDate(t.tradeDate || t.date));
      if (entitledShares > 0) {
        // 不足一股的部分不會給零股而是折現金發放；帳本只追蹤股數，所以無條件捨去，
        // 寧可少算不要多算。
        const bonusShares = Math.floor(entitledShares * (Number(t.stockRatio) || 0));
        const subscribedShares = Math.floor(entitledShares * (Number(t.subscriptionRatio) || 0));
        pos.shares += bonusShares + subscribedShares;
        pos.cost += subscribedShares * (Number(t.subscriptionPrice) || 0);
        positions.set(t.code, pos);
      }
      continue;
    }
    if (t.side === "dividend") {
      // 除息日先認列應收，實際匯入後才進 receivedNet；兩者都不動持股與成本。
      const dividend = dividendsByCode.get(t.code) || { recognizedGross: 0, receivableGross: 0, receivedNet: 0 };
      const gross = t.price * t.shares;
      dividend.recognizedGross += gross;
      if (t.status === "receivable") {
        dividend.receivableGross += gross;
      } else {
        const fallbackNet = Math.max(0, gross - (Number(t.fee) || 0));
        dividend.receivedNet += Number.isFinite(Number(t.receivedAmount))
          ? Math.max(0, Number(t.receivedAmount))
          : fallbackNet;
      }
      dividendsByCode.set(t.code, dividend);
      continue;
    }
    if (t.side === "buy") {
      pos.shares += t.shares;
      pos.cost += t.price * t.shares + t.fee;
    } else {
      if (t.shares > pos.shares) {
        return {
          ok: false,
          // D-31：同日多筆買賣的先後，只在**每一筆都填了成交時間**時才靠 executedAt 判斷；
          // 任一筆缺值就整組退回「記帳時刻／輸入順序」。使用者照對帳單謄寫時常常先記賣出、
          // 後記買進，順序就反了，於是明明合法的紀錄被判成賣超、整包 PUT 被 400 擋下。
          // 補填成交時間就能解，但以前完全沒告訴使用者——這裡把自救路徑直接寫進錯誤訊息。
          error: `${t.date.slice(4, 6)}/${t.date.slice(6, 8)} 賣出 ${t.code} ${t.shares} 股，但當時庫存只有 ${pos.shares} 股（賣超）。`
            + "請檢查買賣紀錄的日期與股數；若同一天有多筆買賣，請在每一筆補填「成交時間」，"
            + "否則系統只能依記帳先後排序，可能把當天較晚的買進排在賣出之後。"
            + "另外，若這檔曾經除權配股或現增，也要補登公司行動，否則股數會停在配股前。",
        };
      }
      const avgCost = pos.cost / pos.shares;
      const costOfSold = avgCost * t.shares;
      const grossProceeds = t.price * t.shares;
      const proceeds = grossProceeds - t.fee - t.tax;
      realized.push({
        id: t.id,
        code: t.code,
        date: t.date,
        shares: t.shares,
        sellPrice: t.price,
        avgCost: Math.round(avgCost * 100) / 100,
        grossProceeds: Math.round(grossProceeds),
        fee: t.fee,
        tax: t.tax,
        netProceeds: Math.round(proceeds),
        costOfSold: Math.round(costOfSold),
        feeSource: t.feeSource || "legacy",
        taxSource: t.taxSource || "legacy",
        taxRuleId: t.taxRuleId || "legacy-unknown",
        reviewStatus: t.reviewStatus || "needsReview",
        pnl: Math.round(proceeds - costOfSold),
        pnlPct: costOfSold > 0 ? Math.round(((proceeds - costOfSold) / costOfSold) * 10000) / 100 : null,
      });
      pos.shares -= t.shares;
      pos.cost -= costOfSold;
      if (pos.shares === 0) pos.cost = 0; // 清倉時歸零，避免浮點殘渣
    }
    positions.set(t.code, pos);
  }
  const holdings = [...positions.entries()]
    .filter(([, pos]) => pos.shares > 0)
    .map(([code, pos]) => {
      const dividend = dividendsByCode.get(code) || { recognizedGross: 0, receivableGross: 0, receivedNet: 0 };
      return {
        code,
        shares: pos.shares,
        avgCost: Math.round((pos.cost / pos.shares) * 100) / 100,
        cost: Math.round(pos.cost),
        dividendsRecognizedGross: Math.round(dividend.recognizedGross),
        dividendsReceivableGross: Math.round(dividend.receivableGross),
        dividends: Math.round(dividend.receivedNet), // 舊欄名保留：現在明確代表「已入帳淨額」
      };
    })
    .sort((a, b) => b.cost - a.cost);
  let dividendRecognizedGross = 0;
  let dividendReceivableGross = 0;
  let dividendReceivedNet = 0;
  for (const value of dividendsByCode.values()) {
    dividendRecognizedGross += value.recognizedGross;
    dividendReceivableGross += value.receivableGross;
    dividendReceivedNet += value.receivedNet;
  }
  return {
    ok: true,
    holdings,
    realized: realized.reverse(), // 最新的在前
    totals: {
      cost: holdings.reduce((sum, h) => sum + h.cost, 0),
      realizedPnl: Math.round(realized.reduce((sum, r) => sum + r.pnl, 0)),
      buyFees: Math.round(records.reduce((sum, record) => record.side === "buy" ? sum + (Number(record.fee) || 0) : sum, 0)),
      sellFees: Math.round(records.reduce((sum, record) => record.side === "sell" ? sum + (Number(record.fee) || 0) : sum, 0)),
      securitiesTax: Math.round(records.reduce((sum, record) => record.side === "sell" ? sum + (Number(record.tax) || 0) : sum, 0)),
      dividendRecognizedGross: Math.round(dividendRecognizedGross),
      dividendReceivableGross: Math.round(dividendReceivableGross),
      dividendReceivedNet: Math.round(dividendReceivedNet),
      dividendIncome: Math.round(dividendReceivedNet), // 舊 API 欄名相容：只代表已入帳淨額
    },
  };
}

// ===== 我的成績單（帳本側）=====
// 策略成績單量的是系統訊號；這裡量的是「你自己」的成交：已實現損益按月／按年、勝率、獲利因子、每筆平均（期望值）、
// 最長連虧、費稅、股利入帳。已實現損益＝賣出價金−賣出費稅−加權平均成本（成本含買進手續費），與 buildPortfolio 同一個數。
// 未滿 minTrades 筆只講「累積中」，不當結論（和策略成績單的 20 天門檻同一個精神）。
const PERSONAL_SCORECARD_MIN_TRADES = 20;
// 股利稅務估算（只是估算、不是申報依據，規則每年要對一次）：
// 二代健保補充保費對「單筆給付 ≥ 2 萬」的股利按 2.11% 扣；股利所得可選「合併計稅、股利 8.5% 可抵減、每戶上限 8 萬」
// 或「28% 分離課稅」。這裡兩種都算給使用者看，不替他選。
export const DIVIDEND_TAX_RULES = Object.freeze({ nhiRate: 0.0211, nhiThreshold: 20000, creditRate: 0.085, creditCap: 80000, separateRate: 0.28, basis: "2026-estimate" });
export function estimateDividendTax(summary) {
  const gross = Math.round(summary?.gross || 0);
  return {
    dividendGross: gross, payments: summary?.payments || 0,
    nhiQualifyingCount: summary?.nhiQualifyingCount || 0, nhiPremiumEstimate: Math.round(summary?.nhiPremium || 0),
    creditableEstimate: Math.round(Math.min(gross * DIVIDEND_TAX_RULES.creditRate, DIVIDEND_TAX_RULES.creditCap)),
    separateTaxEstimate: Math.round(gross * DIVIDEND_TAX_RULES.separateRate),
    rates: { ...DIVIDEND_TAX_RULES }, note: "估算、非申報依據；補充保費看單筆給付是否 ≥ 2 萬，抵減上限是每戶合計",
  };
}
export function buildPersonalScorecard(payload, portfolio = buildPortfolio(payload)) {
  const records = Array.isArray(payload?.records) ? payload.records : [];
  // buildPortfolio 把最新的放前面；勝率／連虧要按時間序
  const realized = Array.isArray(portfolio?.realized) ? [...portfolio.realized].reverse() : [];
  const num = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);
  const buckets = new Map();
  const bucket = (key) => {
    if (!buckets.has(key)) buckets.set(key, { key, realizedPnl: 0, trades: 0, wins: 0, losses: 0, fees: 0, taxes: 0, dividendsNet: 0, buyAmount: 0, sellAmount: 0 });
    return buckets.get(key);
  };
  for (const t of records) {
    const month = String(t.date || "").slice(0, 6);
    if (month.length !== 6) continue;
    const gross = num(t.price) * num(t.shares);
    if (t.side === "buy") {
      const m = bucket(month); m.fees += num(t.fee); m.buyAmount += gross;
    } else if (t.side === "sell") {
      const m = bucket(month); m.fees += num(t.fee); m.taxes += num(t.tax); m.sellAmount += gross;
    } else if (t.side === "dividend") {
      const m = bucket(month);
      if (t.status !== "receivable") m.dividendsNet += Number.isFinite(Number(t.receivedAmount)) ? Math.max(0, Number(t.receivedAmount)) : Math.max(0, gross - num(t.fee));
    }
  }
  // 股利稅務：每筆股利紀錄＝一次給付（毛額＝每股股利 × 股數），按年彙總
  const dividendByYear = new Map();
  for (const t of records) {
    if (t.side !== "dividend") continue;
    const year = String(t.date || "").slice(0, 4);
    if (year.length !== 4) continue;
    const gross = num(t.price) * num(t.shares);
    const d = dividendByYear.get(year) || { gross: 0, payments: 0, nhiQualifyingCount: 0, nhiPremium: 0 };
    d.gross += gross; d.payments += 1;
    if (gross >= DIVIDEND_TAX_RULES.nhiThreshold) { d.nhiQualifyingCount += 1; d.nhiPremium += gross * DIVIDEND_TAX_RULES.nhiRate; }
    dividendByYear.set(year, d);
  }
  let run = 0; let longest = 0; let best = null; let worst = null; let total = 0;
  for (const r of realized) {
    const pnl = num(r.pnl);
    const m = bucket(String(r.date || "").slice(0, 6));
    m.realizedPnl += pnl; m.trades += 1; total += pnl;
    if (pnl > 0) m.wins += 1; else if (pnl < 0) m.losses += 1;
    // 平盤（0）不算虧也不重置連虧
    if (pnl < 0) { run += 1; longest = Math.max(longest, run); } else if (pnl > 0) run = 0;
    if (!best || pnl > best.pnl) best = { code: r.code, date: r.date, pnl, pnlPct: r.pnlPct ?? null };
    if (!worst || pnl < worst.pnl) worst = { code: r.code, date: r.date, pnl, pnlPct: r.pnlPct ?? null };
  }
  const wins = realized.filter((r) => num(r.pnl) > 0);
  const losses = realized.filter((r) => num(r.pnl) < 0);
  const gain = wins.reduce((sum, r) => sum + num(r.pnl), 0);
  const loss = losses.reduce((sum, r) => sum - num(r.pnl), 0);
  const avgPct = (rows) => { const valid = rows.map((r) => r.pnlPct).filter(Number.isFinite); return valid.length ? roundTo(valid.reduce((a, b) => a + b, 0) / valid.length) : null; };
  const finish = (m) => ({ ...m, realizedPnl: Math.round(m.realizedPnl), fees: Math.round(m.fees), taxes: Math.round(m.taxes), dividendsNet: Math.round(m.dividendsNet),
    buyAmount: Math.round(m.buyAmount), sellAmount: Math.round(m.sellAmount), winRate: m.trades ? roundTo((m.wins / m.trades) * 100, 1) : null });
  const months = [...buckets.values()].sort((a, b) => b.key.localeCompare(a.key)).map(finish);
  const years = new Map();
  for (const m of months) {
    const key = m.key.slice(0, 4);
    const y = years.get(key) || { key, realizedPnl: 0, trades: 0, wins: 0, losses: 0, fees: 0, taxes: 0, dividendsNet: 0, buyAmount: 0, sellAmount: 0 };
    for (const field of ["realizedPnl", "trades", "wins", "losses", "fees", "taxes", "dividendsNet", "buyAmount", "sellAmount"]) y[field] += m[field];
    years.set(key, y);
  }
  return {
    basis: "realized-avg-cost-net-of-fees-v1",
    minTrades: PERSONAL_SCORECARD_MIN_TRADES,
    overall: {
      trades: realized.length, wins: wins.length, losses: losses.length, flat: realized.length - wins.length - losses.length,
      winRate: realized.length ? roundTo((wins.length / realized.length) * 100, 1) : null,
      profitFactor: loss > 0 ? roundTo(gain / loss) : null,
      profitFactorReason: loss > 0 ? null : realized.length ? "no-losing-trade" : "no-trades",
      expectancy: realized.length ? Math.round(total / realized.length) : null,
      avgWin: wins.length ? Math.round(gain / wins.length) : null,
      avgLoss: losses.length ? Math.round(loss / losses.length) : null,
      avgWinPct: avgPct(wins), avgLossPct: avgPct(losses),
      maxConsecutiveLosses: longest, currentLossStreak: run, best, worst, realizedPnl: Math.round(total),
    },
    months,
    years: [...years.values()].sort((a, b) => b.key.localeCompare(a.key)).map((y) => ({ ...finish(y), dividendTax: estimateDividendTax(dividendByYear.get(y.key)) })),
  };
}

// T+2 交割：買進要付「價金＋手續費」、賣出收「價金−手續費−證交稅」，交割日＝成交日後第 2 個交易日。
// 只看最近兩週的成交（更早的早就交割完）；開休市表只用已快取的（帳本讀取不打上游），沒有就只跳週末並標明。
export function buildSettlementSchedule(records, todayCompact, holidayRows = []) {
  const today = toCompactDate(todayCompact) || toTaipeiCompactDate();
  const floor = addDaysCompact(today, -14);
  const items = [];
  for (const t of Array.isArray(records) ? records : []) {
    if (t.side !== "buy" && t.side !== "sell") continue;
    const date = toCompactDate(t.date);
    if (!date || date < floor) continue;
    const settleDate = nextScheduledTradingDate(nextScheduledTradingDate(date, holidayRows), holidayRows);
    if (!settleDate || settleDate < today) continue;
    const gross = (Number(t.price) || 0) * (Number(t.shares) || 0);
    const amount = t.side === "buy" ? -(gross + (Number(t.fee) || 0)) : gross - (Number(t.fee) || 0) - (Number(t.tax) || 0);
    items.push({ settleDate, tradeDate: date, code: t.code, side: t.side, shares: Number(t.shares) || 0, amount: Math.round(amount) });
  }
  const days = new Map();
  for (const item of items) {
    const day = days.get(item.settleDate) || { date: item.settleDate, payable: 0, receivable: 0, net: 0, items: [] };
    if (item.amount < 0) day.payable += -item.amount; else day.receivable += item.amount;
    day.net += item.amount;
    day.items.push(item);
    days.set(item.settleDate, day);
  }
  return {
    asOf: today,
    calendarSource: holidayRows.length ? "cached-official-holiday-schedule" : "weekends-only",
    days: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)),
  };
}
