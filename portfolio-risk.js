// Shared pure calculations for the classic browser app and server ESM test hooks.
// No account state, fetch, storage, or clock reads belong in this module.
(function (root) {
  'use strict';
  const QUOTE_TOLERANCE_MS = 120000; // Product display tolerance, not an exchange guarantee.
  const number = value => typeof value === 'number' && Number.isFinite(value) ? value : null;
  const positive = value => number(value) !== null && value > 0;
  const market = value => ['TWSE', 'TPEx'].includes(value) ? value : null;
  const officialCloseSource = quote => quote?.sourceKind === 'daily-close' && ['TWSE OpenAPI', 'TPEx OpenAPI'].includes(quote.source);
  const isoDay = ms => new Date(ms + 28800000).toISOString().slice(0, 10);
  function quoteStamp(value) {
    if (typeof value !== 'string') return null;
    const match = value.match(/^(\d{4})[-/](\d{2})[-/](\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:\d{2})?)?$/);
    if (!match) return null;
    const [, y, m, d, h, minute, second, fraction, zone] = match;
    const day = `${y}-${m}-${d}`;
    const calendar = Date.parse(`${day}T00:00:00Z`);
    if (!Number.isFinite(calendar) || new Date(calendar).toISOString().slice(0, 10) !== day || Number(h || 0) > 23 || Number(minute || 0) > 59 || Number(second || 0) > 59) return null;
    const ms = Date.parse(`${day}T${h || '00'}:${minute || '00'}:${second || '00'}${fraction ? `.${fraction}` : ''}${zone || '+08:00'}`);
    return Number.isFinite(ms) ? { ms, day: isoDay(ms), timed: h !== undefined } : null;
  }
  function portfolioQuoteEvidence(quote, { asOf, session, quoteToleranceMs = QUOTE_TOLERANCE_MS } = {}) {
    const now = quoteStamp(asOf), stamp = quoteStamp(quote?.asOf);
    const fail = reason => ({ valid: false, reason, quoteAsOf: quote?.asOf || null, quoteMode: null, recency: 'unknown' });
    if (!positive(quote?.price)) return fail('quote-missing');
    if (!now || !stamp) return fail('quote-date-unknown');
    if (stamp.ms > now.ms) return fail('quote-future');
    const minute = new Date(now.ms + 28800000).getUTCHours() * 60 + new Date(now.ms + 28800000).getUTCMinutes();
    const weekday = new Date(now.ms + 28800000).getUTCDay();
    const trading = session?.date === now.day && typeof session.tradingDay === 'boolean' ? session.tradingDay : weekday === 0 || weekday === 6 ? false : null;
    const intraday = trading !== false && minute >= 540 && minute <= 815;
    const live = ['realtime', 'broker-realtime'].includes(quote.sourceKind) && quote.priceStale !== true;
    if (intraday) {
      if (!live || !stamp.timed || stamp.day !== now.day || now.ms - stamp.ms > quoteToleranceMs) return fail('quote-stale');
      return { valid: true, quoteAsOf: quote.asOf, quoteMode: 'realtime', recency: 'within-tolerance' };
    }
    const officialClose = officialCloseSource(quote);
    // A historical official close remains a dated reference. Weekday arithmetic cannot
    // certify the latest trading day across holidays, so recency remains explicit.
    if (!officialClose && !(live && stamp.timed)) return fail('quote-source-unknown');
    return { valid: true, quoteAsOf: quote.asOf, quoteMode: officialClose ? 'close' : 'last-trade', recency: stamp.day === now.day && trading === true && minute > 815 ? 'same-day' : 'unknown' };
  }
  function positionsFromLedger(holdings, records) {
    const marketsByCode = new Map();
    for (const record of records) {
      if (!market(record.market)) continue;
      if (!marketsByCode.has(record.code)) marketsByCode.set(record.code, new Set());
      marketsByCode.get(record.code).add(record.market);
    }
    return holdings.map(holding => {
      const markets = marketsByCode.get(holding.code);
      return { ...holding, exchange: markets?.size === 1 ? [...markets][0] : null, marketConflict: markets?.size > 1 };
    });
  }

  function evaluateLossLimits(card, limits, today) {
    const month = card?.overall ? (card.months || []).find(item => item.key === today.slice(0, 6)) || null : null;
    const streak = Number(card?.overall?.currentLossStreak) || 0;
    return {
      month, streak,
      monthLossReached: limits.monthLossLimit > 0 && month !== null && month.realizedPnl <= -limits.monthLossLimit,
      streakReached: limits.maxConsecutiveLosses > 0 && streak >= limits.maxConsecutiveLosses,
    };
  }

  function calculatePortfolioPlanRisk({ positions = [], plans = [], quotes = [], capitalBasis, costPolicy, asOf, session, quoteToleranceMs } = {}) {
    const snapshot = quoteStamp(asOf), day = snapshot?.day;
    const grouped = new Map();
    for (const p of positions) {
      if (!positive(p?.shares)) continue;
      const row = grouped.get(p.code) || { code: p.code, shares: 0, markets: new Set(), marketConflict: false };
      row.shares += p.shares;
      if (market(p.exchange)) row.markets.add(p.exchange);
      if (p.marketConflict) row.marketConflict = true;
      grouped.set(p.code, row);
    }
    const result = { asOf: asOf || null, basis: 'gross-mark-to-stop', knownRiskCash: null, riskPct: null,
      coverage: { shares: 0, coveredShares: 0, unknownShares: 0, pricedValue: 0, totalValue: null, marketValuePct: null },
      breached: [], unknown: [], concentration: { denominatorKnown: false, byCode: [], byIndustry: [] }, positions: [] };
    let riskCash = 0, coveredValue = 0, allPriced = true;
    for (const group of grouped.values()) {
      const matches = quotes.filter(q => q.code === group.code);
      const markets = new Set(group.markets);
      for (const q of matches) if ((q.official === true || officialCloseSource(q)) && market(q.exchange)) markets.add(q.exchange);
      const exchange = markets.size === 1 ? [...markets][0] : null;
      const reasons = [];
      if (markets.size > 1 || group.marketConflict) reasons.push('market-conflict');
      else if (!exchange) reasons.push('market-unknown');
      const candidates = matches.filter(q => q.exchange === exchange);
      const quote = candidates.length === 1 ? candidates[0] : null;
      const evidence = portfolioQuoteEvidence(quote, { asOf, session, quoteToleranceMs });
      if (!evidence.valid) reasons.push(evidence.reason);
      const valueKnown = reasons.length === 0;
      const value = valueKnown ? group.shares * quote.price : null;
      if (value === null) allPriced = false; else result.coverage.pricedValue += value;
      const matchingPlans = plans.filter(p => p.code === group.code && (!exchange || p.exchange === exchange) && p.status === 'active');
      const current = matchingPlans.filter(p => quoteStamp(p.expiresOn) && day && p.expiresOn >= day);
      const row = { code: group.code, exchange, shares: group.shares, coveredShares: 0, unknownShares: group.shares, value, riskCash: null,
        planIds: (current.length ? current : matchingPlans).map(p => p.planId), ...evidence, reasons, industry: quote?.industry || null };
      if (current.length > 1) reasons.push('plan-conflict');
      else if (!current.length) reasons.push(matchingPlans.length ? 'plan-expired' : 'stop-missing');
      else {
        const p = current[0]; row.stopPrice = p.stopPrice;
        row.importedHistoryUnverified = p.provenance?.kind === 'imported';
        if (!positive(p.stopPrice)) reasons.push('stop-missing');
        if (!positive(p.quantity) || !Number.isInteger(p.quantity)) reasons.push('quantity-unknown');
        if (positive(p.stopPrice) && valueKnown && quote.price <= p.stopPrice) {
          reasons.push('stop-breached'); result.breached.push({ code: group.code, planIds: row.planIds, price: quote.price, stopPrice: p.stopPrice });
        }
        if (costPolicy?.basis !== 'gross-mark-to-stop') reasons.push('risk-basis-unknown');
        if (!reasons.length) {
          row.coveredShares = Math.min(group.shares, p.quantity);
          row.unknownShares = group.shares - row.coveredShares;
          row.riskCash = (quote.price - p.stopPrice) * row.coveredShares;
          riskCash += row.riskCash; coveredValue += quote.price * row.coveredShares;
          if (row.unknownShares) reasons.push('quantity-uncovered');
        }
      }
      result.coverage.shares += group.shares;
      result.coverage.coveredShares += row.coveredShares;
      if (row.unknownShares) result.unknown.push({ code: row.code, shares: row.unknownShares, reasons: [...reasons], planIds: row.planIds });
      result.positions.push(row);
    }
    const c = result.coverage;
    c.unknownShares = c.shares - c.coveredShares;
    c.totalValue = allPriced ? c.pricedValue : null;
    c.marketValuePct = allPriced && c.totalValue > 0 ? coveredValue / c.totalValue * 100 : null;
    result.knownRiskCash = c.coveredShares > 0 || c.shares === 0 ? riskCash : null;
    result.riskPct = result.knownRiskCash !== null && positive(capitalBasis) ? result.knownRiskCash / capitalBasis * 100 : null;
    result.concentration.denominatorKnown = allPriced;
    const industryGroups = new Map();
    for (const row of result.positions) {
      result.concentration.byCode.push({ code: row.code, value: row.value, pct: allPriced && c.totalValue > 0 ? row.value / c.totalValue * 100 : null });
      const industry = row.industry;
      const group = industryGroups.get(industry) || { industry, knownValue: 0, value: 0, pct: null, codes: [] };
      group.codes.push(row.code);
      if (row.value === null) group.value = null;
      else { group.knownValue += row.value; if (group.value !== null) group.value += row.value; }
      industryGroups.set(industry, group);
    }
    result.concentration.byIndustry = [...industryGroups.values()].map(group => ({ ...group, pct: allPriced && c.totalValue > 0 ? group.value / c.totalValue * 100 : null }));
    return result;
  }

  // 缺價部位不納入估值，也不進入報酬率的成本分母。
  function valueHoldings(holdings, priceFor) {
    let totalValue = 0, totalUnrealized = 0, pricedCost = 0, unpriced = 0;
    const holdingValues = [];
    const rows = holdings.map(holding => {
      const raw = priceFor(holding.code);
      const price = positive(raw) ? raw : null;
      const hasPrice = price !== null;
      const value = hasPrice ? price * holding.shares : null;
      const unrealized = hasPrice ? value - holding.cost : null;
      if (hasPrice) {
        totalValue += value;
        totalUnrealized += unrealized;
        pricedCost += holding.cost;
        holdingValues.push(value);
      } else {
        unpriced++;
      }
      const pct = hasPrice && holding.cost > 0 ? (unrealized / holding.cost) * 100 : null;
      return { holding, price, hasPrice, value, unrealized, pct };
    });
    // 分母必須與分子同口徑：totalUnrealized 只累加有報價的持股，若拿含未報價部位的 totalCost 當分母，
    // 報酬率會被灌水稀釋（例：+10,000 / 有報價成本 100,000 = +10%，用全部成本 200,000 算變 +5%）。
    const totalPct = pricedCost > 0 ? (totalUnrealized / pricedCost) * 100 : null;
    // 集中度：前三大持股占已報價市值的比例——散戶最常忽略的風險是「三檔就佔了八成」。
    const top3Share = totalValue > 0 && holdingValues.length > 1
      ? Math.round(([...holdingValues].sort((a, b) => b - a).slice(0, 3).reduce((sum, v) => sum + v, 0) / totalValue) * 100)
      : null;
    return { rows, totalValue, totalUnrealized, pricedCost, unpriced, totalPct, top3Share };
  }

  // 與 verification-metrics.mjs 的 VERIFY_ROUND_TRIP_COST_PCT 同一個數：手續費 0.0855% × 2 ＋ 證交稅 0.3%。
  const ROUND_TRIP_COST_PCT = 0.471;
  function positionSizeLots(capital, riskPct, entry, stop) {
    // Number(null)===0 的陷阱：缺停損或缺進場一律「算不出來」，不是 0 元停損。
    if ([capital, riskPct, entry, stop].some((value) => value === null || value === undefined || value === "")) return null;
    const cap = Number(capital);
    const risk = Number(riskPct);
    const e = Number(entry);
    const s = Number(stop);
    if (![cap, risk, e, s].every(Number.isFinite) || cap <= 0 || risk <= 0 || e <= s || e <= 0) return null;
    // 打到停損的真實損失＝價差＋一買一賣的費稅；不算費稅時 4 張＝風險預算的 1.10%，停損越近超得越多（1% 停損超 47%）。
    const perShareLoss = (e - s) + e * (ROUND_TRIP_COST_PCT / 100);
    const perLotLoss = perShareLoss * 1000;
    const budget = cap * (risk / 100);
    const lots = Math.floor(budget / perLotLoss);
    // 不到 1 張時給零股股數：盤中零股每分鐘撮合，千元股對 50 萬資金不該只寫「不到 1 張」。
    const shares = Math.floor(budget / perShareLoss);
    return {
      lots,
      shares,
      budget: Math.round(budget),
      perLotLoss: Math.round(perLotLoss),
      perShareLoss: Math.round(perShareLoss * 1000) / 1000,
      lotCost: Math.round(e * 1000),
    };
  }

  function calculateNewPositionSize({ capital, riskPct, entry, stop, availableCash = null, costPolicy, unitShares = 1 } = {}) {
    if (![capital, riskPct, entry, stop].every(positive) || entry <= stop || ![1, 1000].includes(unitShares)) return null;
    if (number(costPolicy?.feeDiscount) === null || costPolicy.feeDiscount < 0 || number(costPolicy?.minFee) === null || costPolicy.minFee < 0) return null;
    if (availableCash !== null && (number(availableCash) === null || availableCash < 0)) return null;
    const budget = capital * riskPct / 100, perShareLoss = entry - stop + entry * (ROUND_TRIP_COST_PCT / 100);
    const buyFee = shares => shares ? Math.max(costPolicy.minFee, Math.round(shares * entry * 0.001425 * costPolicy.feeDiscount)) : 0;
    const initialRisk = shares => shares * perShareLoss + Math.max(0, buyFee(shares) - shares * entry * 0.000855);
    // Use integer cents for quoted prices so an exactly funded lot fits (32.2 * 1000 > 32200).
    const entryCents = Math.round(entry * 100);
    const cash = shares => {
      const fee = buyFee(shares);
      const totalCents = shares * entryCents + fee * 100;
      if (entryCents / 100 === entry && Number.isInteger(fee) && Number.isSafeInteger(totalCents)) return totalCents / 100;
      return shares * entry + fee;
    };
    let low = 0, high = Math.min(Math.floor(budget / perShareLoss / unitShares), Math.floor(Number.MAX_SAFE_INTEGER / entry / unitShares));
    while (low < high) {
      const mid = Math.floor((low + high + 1) / 2), shares = mid * unitShares;
      if (initialRisk(shares) <= budget && (availableCash === null || cash(shares) <= availableCash)) low = mid; else high = mid - 1;
    }
    const shares = low * unitShares;
    return { shares, lots: Math.floor(shares / 1000), unitShares, budget, requiredCash: cash(shares), buyFee: buyFee(shares), initialRiskCash: initialRisk(shares), cashChecked: availableCash !== null, availableCash, costBasis: 'round-trip-0.471pct-plus-buy-fee-excess' };
  }
  root.Stock1Risk = Object.freeze({ positionsFromLedger, evaluateLossLimits, valueHoldings, positionSizeLots, ROUND_TRIP_COST_PCT, calculatePortfolioPlanRisk, calculateNewPositionSize, portfolioQuoteEvidence, quoteStamp, QUOTE_TOLERANCE_MS });
})(globalThis);
