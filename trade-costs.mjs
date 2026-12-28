import { isValidCompactCalendarDate } from "./verification-calendar.mjs";
import { TRADE_FEE_RATE, TRADE_TAX_RATES } from "./verification-metrics.mjs";
import { toCompactDate } from "./date-utils.mjs";

const TRADE_INSTRUMENT_TYPES = new Set([
  "stock",
  "equityEtf",
  "unknownEtf",
  "bondIndexEtf",
  "leveragedInverseEtf",
  "activeEtf",
  "otherEtf",
  "etn",
  "other",
]);
const TRADE_DAY_TRADE_STATUSES = new Set([
  "none",
  "brokerConfirmed",
  "userConfirmed",
  "legacyDeclared",
]);
export const isTradeInstrumentType = value => TRADE_INSTRUMENT_TYPES.has(value);
export const isDayTradeStatus = value => TRADE_DAY_TRADE_STATUSES.has(value);

const STOCK_DAY_TRADE_TAX_FROM = "20170428";
const STOCK_DAY_TRADE_TAX_TO = "20271231";
const BOND_INDEX_ETF_TAX_EXEMPT_FROM = "20170101";
const BOND_INDEX_ETF_TAX_EXEMPT_TO = "20261231";
export function computeTradeFee(price, shares, settings) {
  const discount = Number.isFinite(settings?.feeDiscount) ? settings.feeDiscount : 0.6;
  const minFee = Number.isFinite(settings?.minFee) ? settings.minFee : 20;
  return Math.max(minFee, Math.round(price * shares * TRADE_FEE_RATE * discount));
}

export function computeTradeTax(price, shares, kind = "stock") {
  const rate = TRADE_TAX_RATES[kind] || TRADE_TAX_RATES.stock;
  return Math.floor(price * shares * rate);
}

function legacyInstrumentType(kind) {
  if (kind === "etf") return "unknownEtf";
  return "stock";
}

export function normalizeTradeInstrumentType(raw) {
  const explicit = String(raw?.instrumentType || "");
  if (TRADE_INSTRUMENT_TYPES.has(explicit)) return explicit;
  return legacyInstrumentType(raw?.kind);
}

export function isEtfLikeInstrument(instrumentType) {
  return new Set([
    "equityEtf",
    "unknownEtf",
    "bondIndexEtf",
    "leveragedInverseEtf",
    "activeEtf",
    "otherEtf",
  ]).has(instrumentType);
}

export function hasTrustedOfficialInstrumentProvenance(raw) {
  return raw?.instrumentSource === "official"
    && Boolean(String(raw?.instrumentRuleId || "").trim())
    && isValidCompactCalendarDate(toCompactDate(raw?.instrumentAsOf));
}

// 債券指數 ETF 的停徵優惠必須有後端官方主檔 stamp；只有使用者選項時，
// 先按一般 ETF 0.1% 估算並要求覆核，避免把未確認優惠直接記成 0 元。
export function taxEstimateInstrumentType(instrumentType, raw) {
  if (instrumentType === "bondIndexEtf" && !hasTrustedOfficialInstrumentProvenance(raw)) return "equityEtf";
  return instrumentType;
}

export function normalizeTradeDayTrade(raw, shares) {
  const src = raw?.dayTrade && typeof raw.dayTrade === "object" ? raw.dayTrade : null;
  let status = src && TRADE_DAY_TRADE_STATUSES.has(src.status) ? src.status : "none";
  let matchedShares = Number(src?.matchedShares);
  if (!Number.isInteger(matchedShares) || matchedShares < 0) matchedShares = 0;
  matchedShares = Math.min(Math.max(0, matchedShares), Number.isInteger(shares) ? shares : 0);
  if (!src && raw?.kind === "dayTrade") {
    status = "legacyDeclared";
    matchedShares = 0;
  }
  if (status === "none" || status === "legacyDeclared") matchedShares = 0;
  const pairId = String(src?.pairId || "").trim().slice(0, 48);
  return { status, matchedShares, pairId };
}

export function isConfirmedDayTradeStatus(status) {
  return status === "brokerConfirmed" || status === "userConfirmed";
}

// 現股當沖減半的合格股數必須是一個交易單位（1,000 股）的整數倍。
//
// 法源（2026-07-26 查證官方原文，不是二手新聞）：
//   《證券交易稅條例》§2-2 明文「適用前項規定稅率之股票交易，應依金融主管機關、證券交易所、
//     證券櫃檯買賣中心訂定之**有價證券當日沖銷交易作業相關規定**辦理」→ 作業辦法被稅法引用。
//   《有價證券當日沖銷交易作業辦法》§1 第 4 項：「**零股**、鉅額買賣、依證券交易所營業細則
//     第七十四條之交易…**不適用本辦法**。」TWSE「當日沖銷交易專區」同文。
//   普通交易與盤後定價交易的買賣單位都是 1,000 股，而「零股」的定義就是不足一個交易單位；
//   零股既然被排除，合格的沖銷數量必然是 1,000 的整數倍。
//
// ⚠ 最後一步是**推論**——法規沒有直接寫「配對股數必須是 1000 的倍數」。所以這個函式只用來
//   (a) 保守估稅：不足一整股單位的部分不給減半（與債券 ETF 缺官方 stamp 時「先按一般稅率估、
//       要求覆核」同一套處理），以及 (b) 標記待覆核讓使用者拿對帳單核對。**不硬擋輸入**，
//   因為券商實際稅額永遠優先，而且擋掉合法輸入的代價比高估稅額大。
//
// 順帶記錄兩件查證結果，避免後人重查或誤修：
//   • **盤後定價交易可以當沖**：作業辦法 §1 第 3 項「以普通交易收盤前之買賣間**及普通交易
//     收盤前之買賣與盤後定價交易間**之反向沖銷者為限」。所以 `afterHoursFixed` 不該被擋。
//   • **優惠期間到民國 116 年（2027）12 月 31 日**，`STOCK_DAY_TRADE_TAX_TO` 目前正確。
//     網路上仍能查到「到 2026 年底」的說法，那是舊版修法，已再次延長，不要照著改。
const STOCK_TRADING_UNIT_SHARES = 1000;
function dayTradeEligibleShares(matchedShares) {
  const shares = Number(matchedShares);
  if (!Number.isInteger(shares) || shares <= 0) return 0;
  return Math.floor(shares / STOCK_TRADING_UNIT_SHARES) * STOCK_TRADING_UNIT_SHARES;
}

// Effective-dated estimate only. Broker statement amounts always take precedence in normalization.
export function computeTradeTaxRule({
  side = "sell",
  price,
  shares,
  date,
  instrumentType = "stock",
  dayTrade = { status: "none", matchedShares: 0 },
} = {}) {
  const unitPrice = Number(price);
  const quantity = Number(shares);
  const tradeDate = toCompactDate(date);
  const warnings = [];
  if (side !== "sell") {
    return {
      ruleId: "not-a-sale", rate: 0, taxableShares: 0, dayTradeShares: 0,
      amount: 0, effectiveTo: null, warnings,
    };
  }
  if (!Number.isFinite(unitPrice) || unitPrice <= 0 || !Number.isInteger(quantity) || quantity <= 0) {
    return {
      ruleId: "invalid-trade", rate: null, taxableShares: 0, dayTradeShares: 0,
      amount: 0, effectiveTo: null,
      warnings: ["成交價或股數不正確，無法估算證交稅"],
    };
  }

  if (instrumentType === "stock") {
    const requestedMatched = isConfirmedDayTradeStatus(dayTrade?.status)
      ? Math.min(quantity, Math.max(0, Number(dayTrade?.matchedShares) || 0))
      : 0;
    const inReliefPeriod = Boolean(tradeDate)
      && tradeDate >= STOCK_DAY_TRADE_TAX_FROM
      && tradeDate <= STOCK_DAY_TRADE_TAX_TO;
    // 零股不適用當沖（作業辦法 §1(4)），所以不足一個交易單位的部分不給減半。
    const eligibleMatched = dayTradeEligibleShares(requestedMatched);
    const dayTradeShares = inReliefPeriod ? eligibleMatched : 0;
    if (requestedMatched > 0 && !inReliefPeriod) {
      warnings.push("成交日不在現股當沖減半課稅期間，已按一般股票稅率估算");
    }
    if (requestedMatched > eligibleMatched) {
      const oddShares = requestedMatched - eligibleMatched;
      warnings.push(`當沖配對股數 ${requestedMatched} 股不是 ${STOCK_TRADING_UNIT_SHARES} 股的整數倍，`
        + `其中 ${oddShares} 股按一般稅率估算（零股不適用現股當沖）。請與券商對帳單核對。`);
    }
    if (dayTrade?.status === "legacyDeclared") {
      warnings.push("舊版當沖標記缺少券商、帳戶與配對股數，未自動套用優惠稅率");
    }
    const regularShares = quantity - dayTradeShares;
    const amount = Math.floor(unitPrice * regularShares * TRADE_TAX_RATES.stock)
      + Math.floor(unitPrice * dayTradeShares * TRADE_TAX_RATES.dayTrade);
    return {
      ruleId: dayTradeShares > 0
        ? "tw-stock-daytrade-20170428-20271231"
        : "tw-stock-general-0.003",
      rate: dayTradeShares === quantity
        ? TRADE_TAX_RATES.dayTrade
        : dayTradeShares === 0 ? TRADE_TAX_RATES.stock : null,
      taxableShares: quantity,
      dayTradeShares,
      amount,
      effectiveTo: dayTradeShares > 0 ? STOCK_DAY_TRADE_TAX_TO : null,
      warnings,
    };
  }

  if (instrumentType === "bondIndexEtf") {
    const exempt = Boolean(tradeDate)
      && tradeDate >= BOND_INDEX_ETF_TAX_EXEMPT_FROM
      && tradeDate <= BOND_INDEX_ETF_TAX_EXEMPT_TO;
    if (!tradeDate) warnings.push("缺少有效成交日，無法判斷債券 ETF 停徵期間，已按 0.1% 估算");
    return {
      ruleId: exempt
        ? "tw-bond-index-etf-exempt-20170101-20261231"
        : "tw-etf-general-0.001",
      rate: exempt ? 0 : TRADE_TAX_RATES.etf,
      taxableShares: exempt ? 0 : quantity,
      dayTradeShares: 0,
      amount: exempt ? 0 : Math.floor(unitPrice * quantity * TRADE_TAX_RATES.etf),
      effectiveTo: exempt ? BOND_INDEX_ETF_TAX_EXEMPT_TO : null,
      warnings,
    };
  }

  if (isEtfLikeInstrument(instrumentType) || instrumentType === "etn") {
    if (isConfirmedDayTradeStatus(dayTrade?.status) && Number(dayTrade?.matchedShares) > 0) {
      warnings.push("股票當沖減半稅率不適用此商品；已依商品的一般稅率估算");
    }
    if (instrumentType === "unknownEtf") warnings.push("舊 ETF 類型未細分，請依官方商品資料覆核");
    return {
      ruleId: "tw-etf-etn-general-0.001",
      rate: TRADE_TAX_RATES.etf,
      taxableShares: quantity,
      dayTradeShares: 0,
      amount: Math.floor(unitPrice * quantity * TRADE_TAX_RATES.etf),
      effectiveTo: null,
      warnings,
    };
  }

  warnings.push("商品類型未能確認；未自動套用任何優惠，暫按一般股票 0.3% 估算");
  return {
    ruleId: "tw-unknown-conservative-0.003",
    rate: TRADE_TAX_RATES.stock,
    taxableShares: quantity,
    dayTradeShares: 0,
    amount: Math.floor(unitPrice * quantity * TRADE_TAX_RATES.stock),
    effectiveTo: null,
    warnings,
  };
}
