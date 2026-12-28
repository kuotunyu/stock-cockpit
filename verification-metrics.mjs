// 驗證與回測共用的價格、成本與統計計算。費率估算與實際交易帳本分開。
import {
  toCompactDate,
} from "./date-utils.mjs";
import {
  isValidCompactCalendarDate, unique, officialCalendarCoversInterval,
} from "./verification-calendar.mjs";

const TRADE_FEE_RATE = 0.001425; // 只作預設估算基準；實際費率、折讓與最低費用由券商自訂。
// 舊版相容常數；v2 正式估算改走 effective-dated computeTradeTaxRule()。
const TRADE_TAX_RATES = { stock: 0.003, etf: 0.001, dayTrade: 0.0015 };

// ---- 前向驗證／回測的交易成本估算（D-20）----
// 驗證單與回測樣本只有價格，沒有股數或部位金額，所以只能做**費率版**淨報酬：
// 買進手續費＋賣出手續費（各 TRADE_FEE_RATE × 預設折數）＋賣出證交稅（一般股票 3‰）。
// 因此它**套不上 computeTradeFee 的每筆最低 20 元**——成交金額低於約 23,400 元時實際費率更高，
// 小額部位的真實成本會比這個數字大。也不等同交易帳本口徑，文案一律標「估算」。
// 隔日沖是「今日收盤買、次日賣」，不是現股當沖，所以用全額 3‰ 而非減半的 1.5‰。
const VERIFY_ROUND_TRIP_FEE_PCT = TRADE_FEE_RATE * 0.6 * 2 * 100;   // 0.171%
const VERIFY_ROUND_TRIP_TAX_PCT = TRADE_TAX_RATES.stock * 100;       // 0.3%
const VERIFY_ROUND_TRIP_COST_PCT = roundTo(VERIFY_ROUND_TRIP_FEE_PCT + VERIFY_ROUND_TRIP_TAX_PCT, 3); // 0.471%
const VERIFY_COST_NOTE = `淨報酬為估算：已扣一買一賣的手續費與證交稅合計約 ${VERIFY_ROUND_TRIP_COST_PCT}%`
  + "（以預設 6 折（乘 0.6）、一般股票 3‰ 計；未計每筆最低 20 元手續費與滑價，小額部位實際成本更高）。";
// 毛報酬扣成本；null 進 null 出，不可讓缺值變成 -0.471。
function netReturnPct(grossPct) {
  return Number.isFinite(grossPct) ? roundTo(grossPct - VERIFY_ROUND_TRIP_COST_PCT) : null;
}
// 額外成本是已含基準成本之報酬的假設壓力，100 bps = 1 個百分點。
function applyCostScenario({ baseReturnPct, extraCostBps } = {}) {
  if (!Number.isFinite(baseReturnPct) || !Number.isFinite(extraCostBps) || extraCostBps < 0) return null;
  const result = baseReturnPct - extraCostBps / 100;
  return Number.isFinite(result) ? result : null;
}
function calculateNetR({ netPnl, initialRiskCash } = {}) {
  if (!Number.isFinite(netPnl) || !Number.isFinite(initialRiskCash) || initialRiskCash <= 0) return null;
  const result = netPnl / initialRiskCash;
  return Number.isFinite(result) ? result : null;
}

// 與波段的 WIN_RATE_MIN_SAMPLES 同精神：累計天數低於此，成績單的百分比不當結論呈現（不染色）。
const OVERNIGHT_MIN_DAYS = 20;

// Student t 的 97.5% 分位數（雙尾 95%）。成績單的有效樣本是「天數」，20 天用 1.96 會讓區間窄約 7%。
const T_QUANTILE_975 = [12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.16, 2.145, 2.131, 2.12, 2.11, 2.101, 2.093, 2.086, 2.08, 2.074, 2.069, 2.064, 2.06, 2.056, 2.052, 2.048, 2.045, 2.042];
function tQuantile975(df) {
  if (!Number.isFinite(df) || df <= 0) return NaN;
  if (df <= 30) return T_QUANTILE_975[Math.floor(df) - 1];
  if (df <= 40) return 2.021;
  if (df <= 60) return 2.0;
  if (df <= 120) return 1.98;
  return 1.96;
}

// 以「日」為叢集的 95% 信賴區間。中心是 Σ達成 ÷ Σ驗證——**與畫面上的勝率是同一個數**；
// 標準誤用叢集穩健公式：Var = G/(G−1) · Σ(x_g − p·n_g)² / (Σn)²，G＝有驗證數的天數，臨界值 t(G−1)。
// 舊寫法拿「每日達成率的等權平均」當中心：實機每日 12～60 檔、差五倍，小樣本日的極端值被放大，
// 曾算出下界 41.5% 高於畫面顯示的 38.7%、還把它染成綠色。回 null 代表「算不出來」（不足 2 天），不是 0。
function dayClusterCi(records, countField, denomField = "verified") {
  const clusters = (records || [])
    .map((record) => ({ n: Number(record?.[denomField]), x: Number(record?.[countField] || 0) }))
    .filter((item) => Number.isFinite(item.n) && item.n > 0 && Number.isFinite(item.x));
  const groups = clusters.length;
  if (groups < 2) return null;
  const totalN = clusters.reduce((sum, item) => sum + item.n, 0);
  const p = clusters.reduce((sum, item) => sum + item.x, 0) / totalN;
  const residualSq = clusters.reduce((sum, item) => sum + (item.x - p * item.n) ** 2, 0);
  const variance = (groups / (groups - 1)) * residualSq / (totalN * totalN);
  const se = Math.sqrt(variance);
  const t = tQuantile975(groups - 1);
  return {
    n: groups,
    mean: roundTo(p, 4),
    se: roundTo(se, 4),
    t,
    low: roundTo(Math.max(0, p - t * se), 4),
    high: roundTo(Math.min(1, p + t * se), 4),
  };
}

// 不做 Number coercion：空字串、null、布林值不是數值觀察，合法0保留。
function summarizeFiniteMetric(values) {
  const valid = values.filter(Number.isFinite);
  return { value: valid.length ? valid.reduce((sum, value) => sum + value, 0) / valid.length : null,
    validCount: valid.length, totalCount: values.length, missingCount: values.length - valid.length,
    reason: !valid.length ? 'no-valid-values' : valid.length < values.length ? 'partial-field-coverage' : null };
}

function datedMetric(rows, read, dateField = 'tradeDate') {
  const metric = summarizeFiniteMetric(rows.map(read));
  return { ...metric, validDays: new Set(rows.filter(row => Number.isFinite(read(row))).map(row => row[dateField]).filter(Boolean)).size };
}

function classifyCohort(capture, { asOf, tradingDates, maxSessions = 15 }) {
  const start = toCompactDate(capture.tradeDate || capture.asOf || '');
  const end = toCompactDate(asOf || '');
  const array = Array.isArray(tradingDates);
  const days = unique((array ? tradingDates : tradingDates?.tradingDays || []).map(toCompactDate).filter(isValidCompactCalendarDate)).sort();
  const knownSessions = days.filter(day => day > start && day <= end).length;
  const unknown = { mature: null, ageSessions: null, reason: 'official-calendar-coverage-unknown' };
  if (!isValidCompactCalendarDate(start) || !isValidCompactCalendarDate(end) || end < start) return unknown;
  if (array) return knownSessions >= maxSessions
    ? { mature: true, ageSessions: null, reason: 'known-sessions-lower-bound', knownSessions } : unknown;
  if (!officialCalendarCoversInterval(tradingDates, start, end) || !days.includes(start) || toCompactDate(tradingDates?.through || '') < end) return knownSessions >= maxSessions
    ? { mature: true, ageSessions: null, reason: 'known-sessions-lower-bound', knownSessions } : unknown;
  return { mature: knownSessions >= maxSessions, ageSessions: knownSessions, reason: knownSessions >= maxSessions ? null : 'window-not-complete' };
}

// 次日開盤進場的毛報酬：新列直接有 openEntryReturn；2026-09-13 之前落盤的 final 列沒有這一欄，
// 由「收盤相對基準」與「開盤相對基準」推回 close/open − 1（同一個數，不需要重觀察）。一價漲停鎖死的列回 null。
function openEntryReturnOf(row) {
  if (!row || row.openEntrySkipped) return null;
  if (Number.isFinite(row.openEntryReturn)) return row.openEntryReturn;
  // 缺值是 null／undefined，不是 0：Number(null) === 0 會把「沒有開盤價」當成開盤等於基準價。
  const open = row.openReturn;
  const close = row.currentReturn;
  if (typeof open !== "number" || typeof close !== "number" || !Number.isFinite(open) || !Number.isFinite(close) || 1 + open / 100 <= 0) return null;
  return roundTo(((1 + close / 100) / (1 + open / 100) - 1) * 100, 4);
}

// 同一檔同日可能同時進兩群（強勢續攻的條件是回檔轉強的超集），以「檔」為單位去重、同檔取分數最高那筆代表。
function dedupeRowsByCode(rows) {
  const best = new Map();
  for (const row of rows || []) {
    const current = best.get(row.code);
    if (!current || (Number(row.score) || 0) > (Number(current.score) || 0)) best.set(row.code, row);
  }
  return [...best.values()];
}

// 一天的開盤進場淨報酬摘要：獲利總和／虧損總和（算獲利因子用）、平均（算連虧用）。
function openEntryNetSummary(rows, costKnown) {
  const values = costKnown ? (rows || []).map((row) => netReturnPct(openEntryReturnOf(row))).filter(Number.isFinite) : [];
  if (!values.length) return null;
  const gain = values.filter((value) => value > 0).reduce((sum, value) => sum + value, 0);
  const loss = values.filter((value) => value < 0).reduce((sum, value) => sum - value, 0);
  return { count: values.length, gain: roundTo(gain, 4), loss: roundTo(loss, 4), avg: roundTo(values.reduce((sum, value) => sum + value, 0) / values.length, 4) };
}

function overnightMetricCoverage(rows, knownCost = true, holding = false) {
  const price = (row, field) => Number.isFinite(row[field]) ? row[field] : null;
  const costKnown = knownCost || holding;
  const openEntryNet = (row) => costKnown ? netReturnPct(openEntryReturnOf(row)) : null;
  const event = (row, field, evidence) => Number.isFinite(price(row, evidence)) && typeof row[field] === 'boolean' ? Number(row[field]) : null;
  return Object.fromEntries(Object.entries({
    avgOpenReturn: row => price(row, 'openReturn'), avgCloseReturn: row => price(row, 'currentReturn'),
    avgHighReturn: row => price(row, 'highReturn'),
    hitPlus2: row => event(row, 'hitPlus2', 'highReturn'), brokeMinus2: row => event(row, 'brokeMinus2', 'lowReturn'),
    // 原布林不改寫；只有成本模型已知且相應價格有效時才衍生淨勝負分母。
    winAtOpen: row => holding ? (Number.isFinite(row.holdingOutcomes?.open?.netPnl) ? Number(row.holdingOutcomes.open.netPnl > 0) : null) : knownCost ? event(row, 'winAtOpen', 'openReturn') : null,
    winAtClose: row => holding ? (Number.isFinite(row.holdingOutcomes?.close?.netPnl) ? Number(row.holdingOutcomes.close.netPnl > 0) : null) : knownCost ? event(row, 'winAtClose', 'currentReturn') : null,
    avgOpenReturnNet: row => holding ? row.holdingOutcomes?.open?.holdingReturnPct ?? null : knownCost ? netReturnPct(price(row, 'openReturn')) : null,
    avgCloseReturnNet: row => holding ? row.holdingOutcomes?.close?.holdingReturnPct ?? null : knownCost ? netReturnPct(price(row, 'currentReturn')) : null,
    // 次日開盤進場（可執行口徑）：價格觀察，含息模型也用同一條 0.471% 扣法（現金模型沒有開盤進場的部位定義）。
    avgOpenEntryReturn: row => openEntryReturnOf(row),
    avgOpenEntryReturnNet: row => openEntryNet(row),
    winAtOpenEntry: row => Number.isFinite(openEntryNet(row)) ? Number(openEntryNet(row) > 0) : null,
  }).map(([key, read]) => [key, { ...datedMetric(rows, read, 'observationDate'),
    ...(!knownCost && !holding && ['winAtOpen','winAtClose','avgOpenReturnNet','avgCloseReturnNet','avgOpenEntryReturnNet','winAtOpenEntry'].includes(key) ? { reason: 'legacy-unknown-cost-model' } : {}) }]));
}

function aggregateOvernightRecords(records) {
  const coverage = Object.fromEntries(['avgOpenReturn','avgCloseReturn','avgHighReturn','avgOpenReturnNet','avgCloseReturnNet','hitPlus2','brokeMinus2','winAtOpen','winAtClose','avgOpenEntryReturn','avgOpenEntryReturnNet','winAtOpenEntry'].map(field => {
    const parts = records.map(record => record.metricCoverage[field]);
    const validCount = parts.reduce((sum, part) => sum + part.validCount, 0);
    const totalCount = parts.reduce((sum, part) => sum + part.totalCount, 0);
    return [field, { value: validCount ? parts.reduce((sum, part) => sum + (part.value ?? 0) * part.validCount, 0) / validCount : null,
      validCount, totalCount, missingCount: totalCount - validCount,
      validDays: new Set(records.filter(record => record.metricCoverage[field].validCount > 0).map(record => record.observationDate)).size,
      reason: parts.some(part => part.reason === 'legacy-unknown-cost-model') ? 'legacy-unknown-cost-model' : !validCount ? 'no-valid-values' : validCount < totalCount ? 'partial-field-coverage' : null }];
  }));
  const ci = field => {
    const days = new Map();
    for (const record of records) {
      const metric = record.metricCoverage[field];
      const day = days.get(record.observationDate) || { n: 0, x: 0 };
      day.n += metric.validCount; day.x += (metric.value ?? 0) * metric.validCount;
      days.set(record.observationDate, day);
    }
    return dayClusterCi([...days.values()], 'x', 'n');
  };
  // 開盤進場的獲利因子與最長連虧（以「觀察日」為叢集）：只有帶 openEntryNet 的逐日紀錄算得出來。
  const openEntryDays = records.filter(record => record.openEntryNet && Number.isFinite(record.openEntryNet.avg))
    .slice().sort((a, b) => String(a.observationDate).localeCompare(String(b.observationDate)));
  let run = 0; let longest = 0; let worst = null;
  for (const record of openEntryDays) {
    if (record.openEntryNet.avg < 0) { run += 1; longest = Math.max(longest, run); } else run = 0;
    if (!worst || record.openEntryNet.avg < worst.avgNet) worst = { day: record.observationDate, avgNet: record.openEntryNet.avg, count: record.openEntryNet.count };
  }
  const gain = openEntryDays.reduce((sum, record) => sum + record.openEntryNet.gain, 0);
  const loss = openEntryDays.reduce((sum, record) => sum + record.openEntryNet.loss, 0);
  return { days: records.length, signals: records.reduce((sum, record) => sum + record.verified, 0),
    ...Object.fromEntries(['hitPlus2','brokeMinus2','winAtOpen','winAtClose','winAtOpenEntry'].map(field => [field, (coverage[field].value ?? 0) * coverage[field].validCount])),
    ...Object.fromEntries(['avgOpenReturn','avgCloseReturn','avgOpenReturnNet','avgCloseReturnNet','avgOpenEntryReturn','avgOpenEntryReturnNet'].map(field => [field, coverage[field].value])),
    metricCoverage: coverage, minDays: OVERNIGHT_MIN_DAYS,
    ci: Object.fromEntries(['hitPlus2','winAtOpen','winAtClose','winAtOpenEntry'].map(field => [field, ci(field)])),
    openEntry: openEntryDays.length
      ? { days: openEntryDays.length, profitFactorNet: loss > 0 ? roundTo(gain / loss) : null, profitFactorReason: loss > 0 ? null : 'no-losing-day',
          maxConsecutiveLossDays: longest, worstDay: worst }
      : null };
}

// 不把還原座標報酬當作貨幣損益；費用與事件完整性由呼叫者顯式提供。
function calculateHoldingOutcome({ initialPosition = {}, exit = {}, events = [], costs = {}, eventCoverage = 'unknown' } = {}) {
  const missingReasons = [];
  // toCompactDate 的通用預設是今天；貨幣證據缺日期時絕不能沿用該預設。
  const holdingDate = value => value == null || value === '' ? '' : toCompactDate(value);
  const finite = value => typeof value === 'number' && Number.isFinite(value);
  const nonnegative = value => finite(value) && value >= 0;
  const start = holdingDate(initialPosition.date), end = holdingDate(exit.date);
  const evidence = { initialPosition: cloneJson(initialPosition), exit: cloneJson(exit), costs: cloneJson(costs),
    eventCoverage, inputEvents: cloneJson(events), events: [], initialNotional: null, initialInvestment: null, originalRiskMoney: null,
    finalShares: null, cashPaid: 0, cashReceivable: 0, additionalInvestment: 0, grossHoldingReturnPct: null };
  const unavailable = status => ({ status, netPnl: null, holdingReturnPct: null, returnBasis: 'cash-holding-return', missingReasons: unique(missingReasons), evidence });
  if (!isValidCompactCalendarDate(start) || !isValidCompactCalendarDate(end) || end < start) missingReasons.push('position-or-exit-date-missing');
  if (!(finite(initialPosition.price) && initialPosition.price > 0 && finite(initialPosition.shares) && initialPosition.shares > 0)) missingReasons.push('initial-position-missing');
  if (!(finite(exit.price) && exit.price > 0)) missingReasons.push('exit-price-missing');
  if (eventCoverage !== 'complete') missingReasons.push('corporate-action-coverage-unknown');
  if (missingReasons.length) return unavailable('unpriced');
  const notional = initialPosition.price * initialPosition.shares;
  evidence.initialNotional = notional;
  evidence.originalRiskMoney = finite(initialPosition.originalStop) ? (initialPosition.price - initialPosition.originalStop) * initialPosition.shares : null;
  let totalCost = null, buyFee = 0;
  if (costs.model === 'explicit-cash-fees-v1') {
    if (['buyFee','sellFee','tax'].every(key => nonnegative(costs[key]))) {
      buyFee = costs.buyFee; totalCost = costs.buyFee + costs.sellFee + costs.tax;
    } else missingReasons.push('explicit-cash-fees-incomplete');
  } else if (costs.model === 'initial-notional-flat-total-v1' && nonnegative(costs.total)) totalCost = costs.total;
  else missingReasons.push('cost-model-or-total-missing');
  evidence.initialInvestment = totalCost === null ? null : notional + buyFee;
  let shares = initialPosition.shares, unsupported = false;
  const pendingShares = [];
  const revisions = new Map();
  for (const event of events) {
    const key = event.id || event.exDate;
    const previous = revisions.get(key);
    if (!previous || (event.revision || 0) >= (previous.revision || 0)) revisions.set(key, event);
  }
  for (const event of [...revisions.values()].sort((a,b) => String(a.exDate).localeCompare(String(b.exDate)))) {
    const day = holdingDate(event.exDate);
    if (!day || !event.source) { missingReasons.push('event-evidence-missing'); continue; }
    if (event.status === 'withdrawn' || day <= start || day > end) continue;
    if (event.formulaComplete === false) { missingReasons.push('event-announcement-incomplete'); continue; }
    for (const credit of pendingShares) if (!credit.applied && credit.date < day) { shares += credit.shares; credit.applied = true; }
    if (pendingShares.some(credit => !credit.applied) && !Number.isFinite(event.eligibleShares)) missingReasons.push('event-eligibility-unproven');
    const eligibleShares = Number.isFinite(event.eligibleShares) && event.eligibleShares >= 0 ? event.eligibleShares : shares;
    const applied = { ...cloneJson(event), eligibleShares };
    evidence.events.push(applied);
    if (!['cash-dividend','stock-dividend','subscription','dividend'].includes(event.kind)) {
      unsupported = true; missingReasons.push('unsupported-corporate-action'); continue;
    }
    if (['cash-dividend','dividend'].includes(event.kind)) {
      if (!nonnegative(event.cashDividend)) missingReasons.push('cash-dividend-missing');
      else {
        const amount = eligibleShares * event.cashDividend;
        applied.cashEntitlement = amount;
        if (holdingDate(event.paymentDate) && holdingDate(event.paymentDate) <= end) evidence.cashPaid += amount;
        else evidence.cashReceivable += amount;
      }
    }
    if (event.kind === 'stock-dividend' || (event.kind === 'dividend' && event.stockRatio !== 0)) {
      const settlement = event.stockSettlement;
      if (!settlement?.source || !nonnegative(settlement.shares) || !Number.isInteger(settlement.shares) || !nonnegative(settlement.cashInLieu)
        || !isValidCompactCalendarDate(holdingDate(settlement.availableDate)) || holdingDate(settlement.availableDate) < day
        || holdingDate(settlement.availableDate) > end) missingReasons.push('stock-settlement-unproven');
      else { pendingShares.push({ date: holdingDate(settlement.availableDate), shares: settlement.shares }); evidence.cashReceivable += settlement.cashInLieu; }
    }
    if (event.kind === 'subscription' || (event.kind === 'dividend' && event.subscriptionRatio !== 0)) {
      if (event.participation === false) continue;
      if (event.participation !== true || !nonnegative(event.subscriptionShares) || !Number.isInteger(event.subscriptionShares)
        || !nonnegative(event.subscriptionInvestment) || !isValidCompactCalendarDate(holdingDate(event.subscriptionAvailableDate))
        || holdingDate(event.subscriptionAvailableDate) < day || holdingDate(event.subscriptionAvailableDate) > end) missingReasons.push('subscription-participation-or-settlement-missing');
      else { pendingShares.push({ date: holdingDate(event.subscriptionAvailableDate), shares: event.subscriptionShares }); evidence.additionalInvestment += event.subscriptionInvestment; }
    }
  }
  for (const credit of pendingShares) if (!credit.applied) shares += credit.shares;
  evidence.finalShares = shares;
  if (unsupported) return unavailable('unsupported');
  if (missingReasons.some(reason => !['explicit-cash-fees-incomplete','cost-model-or-total-missing'].includes(reason))) return unavailable('unpriced');
  const grossPnl = exit.price * shares + evidence.cashPaid + evidence.cashReceivable - notional - evidence.additionalInvestment;
  evidence.grossPnl = roundTo(grossPnl, 10);
  evidence.grossHoldingReturnPct = evidence.additionalInvestment ? null : grossPnl / notional * 100;
  if (totalCost === null) return unavailable('unpriced');
  const netPnl = roundTo(grossPnl - totalCost, 10);
  if (evidence.additionalInvestment) missingReasons.push('multiple-cash-flow-return-undefined');
  return { status: 'complete', netPnl, holdingReturnPct: evidence.additionalInvestment ? null : netPnl / evidence.initialInvestment * 100,
    returnBasis: 'cash-holding-return', missingReasons, evidence };
}

function holdingOutcomeCoverage(outcomes) {
  const valued = outcomes.filter(outcome => Number.isFinite(outcome?.netPnl));
  return { totalCount: outcomes.length, validCount: valued.length, missingCount: outcomes.length - valued.length,
    returnValidCount: outcomes.filter(outcome => Number.isFinite(outcome?.holdingReturnPct)).length,
    unsupportedCount: outcomes.filter(outcome => outcome?.status === 'unsupported').length,
    missingReasons: Object.fromEntries(unique(outcomes.flatMap(outcome => outcome?.missingReasons || ['holding-outcome-missing']))
      .map(reason => [reason, outcomes.filter(outcome => (outcome?.missingReasons || ['holding-outcome-missing']).includes(reason)).length])) };
}
function createHypotheticalHoldingPosition(date, price, originalStop = null) {
  return { date: toCompactDate(date), price, shares: 1, originalStop,
    initialNotional: price, originalRiskMoney: Number.isFinite(originalStop) ? price - originalStop : null,
    quantitySource: 'normalized-one-share-assumption-v1', source: 'frozen-signal-price',
    eligibilityRule: 'held-before-ex-date', reinvestment: false };
}
function modelHoldingOutcome(position, exit, events, coverage, costModelVersion) {
  return calculateHoldingOutcome({ initialPosition: position || {}, exit, events, eventCoverage: coverage,
    costs: { model: 'initial-notional-flat-total-v1', total: position && costModelVersion === 'initial-notional-flat-0.471pct-v1' ? position.price * position.shares * VERIFY_ROUND_TRIP_COST_PCT / 100 : null,
      source: 'initial-notional-flat-0.471pct-v1', note: '原始價款乘0.471%；非實際費稅；未計個人股利稅與補充保費' } });
}

// 成績單分層鍵：有距離就看距離——|收盤／MA60 − 1| ≤ 1% 歸「季線附近」（nearMa60），不硬塞上或下：
// 單日 close > MA60 在均線附近會抖（零漂移隨機漫步每年翻轉約 18 次），貼著均線那幾天分到哪一層都是噪音。
// 舊紀錄只有布林就照布林；缺值（沒抓到、舊紀錄）一律 unknown，不猜。
const REGIME_NEAR_MA60_BAND = 0.01;
function regimeBucket(regime) {
  if (!regime) return "unknown";
  if (Number.isFinite(regime.distMa60Pct)) {
    if (Math.abs(regime.distMa60Pct) <= REGIME_NEAR_MA60_BAND) return "nearMa60";
    return regime.distMa60Pct > 0 ? "aboveMa60" : "belowMa60";
  }
  if (typeof regime.aboveMa60 === "boolean") return regime.aboveMa60 ? "aboveMa60" : "belowMa60";
  return "unknown";
}

// 寫進快照／驗證單的精簡版：兩個布林＋與均線的距離（close/ma − 1）。單日 close > MA60 的判定在均線附近會抖
//（零漂移隨機漫步每年翻轉約 18 次），存了距離之後日後可以用 ±1% 遲滯或連續 N 日重切，不必重抓歷史。
function regimeStamp(regime) {
  if (!regime) return null;
  const dist = (ma) => (Number.isFinite(regime.close) && Number.isFinite(ma) && ma > 0 ? roundTo(regime.close / ma - 1, 4) : null);
  return { asOf: regime.asOf, aboveMa20: regime.aboveMa20, aboveMa60: regime.aboveMa60, distMa20Pct: dist(regime.ma20), distMa60Pct: dist(regime.ma60) };
}

function roundTo(value, digits = 2) {
  if (!Number.isFinite(value)) return null;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

// 跌停價：前收 ×0.9 **向上**取合法申報價位（鏡像漲停的向下）。
function stockLimitDownPrice(previousClose) {
  if (!Number.isFinite(previousClose) || previousClose <= 0) return null;
  return roundToStockTick(previousClose * 0.9, "up");
}

// 一價跌停鎖死：整天只有跌停這一個成交價（high === low === 跌停價）。掛在停損價的單那天賣不掉，
// 記「當天 loss@stop」會把損失尾端截短；正確是順延到下一個可成交日的開盤（D-23 只做了進場那一半）。
function isLimitDownLockedBar(row, previousRow) {
  const limit = stockLimitDownPrice(Number(previousRow?.close ?? previousRow?.price));
  if (limit === null) return false;
  const high = Number(row?.high);
  const low = Number(row?.low);
  const close = Number(row?.close ?? row?.price);
  if (![high, low, close].every(Number.isFinite)) return false;
  return high === low && Math.abs(low - limit) < 1e-6;
}

// 台股普通股升降單位：策略建議價必須是交易所可申報的價格，不能只四捨五入到小數二位。
function stockTickSize(price) {
  const value = Number(price);
  if (!Number.isFinite(value) || value <= 0) return null;
  if (value < 10) return 0.01;
  if (value < 50) return 0.05;
  if (value < 100) return 0.1;
  if (value < 500) return 0.5;
  if (value < 1000) return 1;
  return 5;
}

function roundToStockTick(price, direction = "nearest") {
  const tick = stockTickSize(price);
  if (!tick) return null;
  const units = Number(price) / tick;
  const roundedUnits = direction === "down"
    ? Math.floor(units + 1e-9)
    : direction === "up"
      ? Math.ceil(units - 1e-9)
      : Math.round(units);
  return Number((roundedUnits * tick).toFixed(2));
}

// ---- 波段統計的分佈指標（等權平均看不出「策略壞了」還是「那兩週大盤跌」）----
function median(values) {
  const sorted = (values || []).filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : roundTo((sorted[mid - 1] + sorted[mid]) / 2);
}

function cloneJson(value) {
  return JSON.parse(JSON.stringify(value));
}

export {
  TRADE_FEE_RATE, TRADE_TAX_RATES, VERIFY_ROUND_TRIP_COST_PCT, VERIFY_COST_NOTE, netReturnPct,
  applyCostScenario, calculateNetR, cloneJson, OVERNIGHT_MIN_DAYS, tQuantile975, dayClusterCi,
  summarizeFiniteMetric, classifyCohort, openEntryReturnOf, dedupeRowsByCode, openEntryNetSummary,
  overnightMetricCoverage, aggregateOvernightRecords, calculateHoldingOutcome, holdingOutcomeCoverage,
  modelHoldingOutcome, REGIME_NEAR_MA60_BAND, regimeBucket, regimeStamp, roundTo, stockLimitDownPrice,
  isLimitDownLockedBar, stockTickSize, roundToStockTick, median, datedMetric,
  createHypotheticalHoldingPosition,
};
