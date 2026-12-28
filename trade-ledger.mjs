import { cleanCode, SECURITY_CODE_PATTERN } from "./quote-quality.mjs";
import { isValidCompactCalendarDate } from "./verification-calendar.mjs";
import { toTaipeiCompactDate, toCompactDate } from "./date-utils.mjs";
import { stableJson } from "./stable-json.mjs";
import {
  isTradeInstrumentType, isDayTradeStatus, computeTradeFee, computeTradeTax,
  normalizeTradeInstrumentType, isEtfLikeInstrument, hasTrustedOfficialInstrumentProvenance,
  taxEstimateInstrumentType, normalizeTradeDayTrade, isConfirmedDayTradeStatus,
  computeTradeTaxRule
} from "./trade-costs.mjs";

// ===== 持股損益（完整交易紀錄）=====
// 每人一份 { settings, records }，整包同步（比照自選股/到價提醒）。
// 成本採台股散戶慣用的「加權平均法」：買進手續費計入成本；賣出以平均成本結轉、算已實現損益。
// 費用在「寫入當下」就算好存進紀錄（之後改折數不追溯），使用者也可自行覆寫。
export const TRADE_SCHEMA_VERSION = 2;
const TRADE_MONEY_SOURCES = new Set(["estimated", "broker", "manual", "legacy"]);
const TRADE_REVIEW_STATUSES = new Set(["ok", "needsReview"]);
const TRADE_INSTRUMENT_SOURCES = new Set(["official", "user", "legacy"]);
const TRADE_MARKETS = new Set(["TWSE", "TPEx", "unknown"]);
const TRADE_SESSIONS = new Set(["regular", "afterHoursFixed", "oddLot", "block", "unknown"]);
export const MAX_TRADE_RECORDS = 500;

// ---- 公司行動紀錄（D-22）----
// 帳本原本只認 buy/sell/dividend，而 dividend 只有「每股現金 × 股數」一種語意、不動持股與成本。
// 於是無償配股與現增之後，帳本的股數永遠停在配股前：
//   (a) 顯示面——1000 股均價 100 的持股配股 10% 後，實際是 1100 股均價 90.91、未實現 0，
//       帳本卻仍是 1000 股成本 100,000 配上 90.91 的現價 → 顯示未實現 −9,090（−9.1%）的假虧損；
//   (b) 功能面（更嚴重）——買 1000 股、配股後實際持有 1100 股，想賣 1100 股會被
//       buildPortfolio 的賣超檢查擋下，錯誤訊息還叫使用者「檢查買賣紀錄」，但紀錄是對的。
// 會計上其實很單純：無償配股＝以 0 元取得股票，現增＝以認購價取得股票，兩者都只是
// 「加股數、加成本」，均價自然稀釋。所以這裡只新增一種紀錄型別，portfolio 的數學保持單純。
// 比率欄位刻意與官方歸檔（corporateActionHistoryForCode）一致，之後才能由官方資料直接帶入。
// **減資尚未支援**：本機官方歸檔不涵蓋減資（見 stock1-domain），使用者得手填；而且現金減資的
// 成本處理（沖減成本 vs 認列已實現）是會計口徑選擇，需要使用者拍板，不在這批。
export const TRADE_CORPORATE_ACTION_SIDE = "corporateAction";
const TRADE_SIDES = new Set(["buy", "sell", "dividend", TRADE_CORPORATE_ACTION_SIDE]);
function readCorporateActionRatios(raw) {
  const num = (value) => {
    if (value === null || value === undefined || String(value).trim() === "") return 0;
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : NaN;
  };
  return {
    stockRatio: num(raw?.stockRatio),
    subscriptionRatio: num(raw?.subscriptionRatio),
    subscriptionPrice: num(raw?.subscriptionPrice),
  };
}
// 回傳錯誤字串陣列；空陣列＝通過。驗證與正規化共用同一套規則，避免兩邊分岔。
export function corporateActionErrors(raw) {
  const errors = [];
  const { stockRatio, subscriptionRatio, subscriptionPrice } = readCorporateActionRatios(raw);
  if (!Number.isFinite(stockRatio)) errors.push("無償配股率必須是 0 或正數");
  if (!Number.isFinite(subscriptionRatio)) errors.push("現增配股率必須是 0 或正數");
  if (!Number.isFinite(subscriptionPrice)) errors.push("現增認購價必須是 0 或正數");
  if (Number.isFinite(stockRatio) && Number.isFinite(subscriptionRatio)
    && stockRatio === 0 && subscriptionRatio === 0) {
    errors.push("公司行動至少要有無償配股率或現增配股率其中一項大於 0");
  }
  // 單次無償配股率超過 1（每股配超過 1 股）極為罕見，多半是把「每仟股配股數」當成比率填進來。
  if (Number.isFinite(stockRatio) && stockRatio > 1) errors.push("無償配股率大於 1，請確認不是每仟股配股數");
  if (Number.isFinite(subscriptionRatio) && subscriptionRatio > 1) errors.push("現增配股率大於 1，請確認單位");
  if (Number.isFinite(subscriptionRatio) && subscriptionRatio > 0
    && (!Number.isFinite(subscriptionPrice) || subscriptionPrice <= 0)) {
    errors.push("有現增配股率時必須提供大於 0 的認購價");
  }
  return errors;
}

function normalizeTradeSettings(input) {
  const src = input && typeof input === "object" ? input : {};
  const feeDiscount = Number(src.feeDiscount);
  const minFee = Number(src.minFee);
  return {
    feeDiscount: Number.isFinite(feeDiscount) && feeDiscount > 0 && feeDiscount <= 1
      ? Math.round(feeDiscount * 100) / 100
      : 0.6,
    minFee: Number.isFinite(minFee) && minFee >= 0 && minFee <= 100 ? Math.round(minFee) : 20,
  };
}

function effectiveDividendStatus(raw) {
  if (raw?.status === "receivable" || raw?.status === "received") return raw.status;
  const official = Boolean(String(raw?.eventId || "").trim()) || raw?.source === "official-event";
  return official ? "receivable" : "received";
}

function effectiveTradeFee(raw, side, price, shares, settings, dividendStatus = effectiveDividendStatus(raw)) {
  if (side === "dividend" && raw?.fee === null) return null;
  const supplied = Number(raw?.fee);
  if (Number.isFinite(supplied) && supplied >= 0) return Math.round(supplied);
  if (side === "dividend") return dividendStatus === "received" ? 10 : null;
  return computeTradeFee(price, shares, settings);
}

function tradeEconomicFingerprint(raw, settings) {
  const side = raw.side;
  const kind = raw.kind == null || raw.kind === "" ? "stock" : raw.kind;
  const instrumentType = normalizeTradeInstrumentType(raw);
  const priceValue = Number(raw.price);
  const shares = Number(raw.shares);
  const price = side === "dividend"
    ? Math.round(priceValue * 1e6) / 1e6
    : Math.round(priceValue * 100) / 100;
  const date = toCompactDate(raw.tradeDate || raw.date);
  const dayTrade = normalizeTradeDayTrade(raw, shares);
  const dividendStatus = side === "dividend" ? effectiveDividendStatus(raw) : "";
  const suppliedFee = readSuppliedTradeMoney(raw, "feeAmountTwd", "fee", { allowNull: side === "dividend" });
  const suppliedTax = readSuppliedTradeMoney(raw, "taxAmountTwd", "tax");
  const fee = suppliedFee.valid
    ? suppliedFee.value
    : effectiveTradeFee({}, side, priceValue, shares, settings, dividendStatus);
  const estimatedTax = computeTradeTaxRule({
    side,
    price: priceValue,
    shares,
    date,
    instrumentType: taxEstimateInstrumentType(instrumentType, raw),
    dayTrade,
  });
  const tax = side !== "sell"
    ? 0
    : suppliedTax.valid
      ? suppliedTax.value
      : kind === "dayTrade" && !raw.instrumentType
        ? computeTradeTax(priceValue, shares, "dayTrade")
        : estimatedTax.amount;
  const suppliedReceivedDate = raw.receivedDate ? toCompactDate(raw.receivedDate) : "";
  const receivedDate = dividendStatus === "received"
    ? (suppliedReceivedDate || date)
    : "";
  const suppliedReceivedAmount = Number(raw.receivedAmount);
  const receivedAmount = dividendStatus === "received"
    ? (Number.isFinite(suppliedReceivedAmount) && suppliedReceivedAmount >= 0
        ? Math.round(suppliedReceivedAmount * 100) / 100
        : Math.max(0, Math.round((priceValue * shares - (fee || 0)) * 100) / 100))
    : null;
  return JSON.stringify({
    code: cleanCode(raw.code),
    side,
    kind,
    instrumentType,
    instrumentSource: String(raw.instrumentSource || ""),
    date,
    price,
    shares,
    dayTrade,
    fee,
    feeSource: String(raw.feeSource || ""),
    feeRuleId: String(raw.feeRuleId || ""),
    tax,
    taxSource: String(raw.taxSource || ""),
    taxRuleId: String(raw.taxRuleId || ""),
    market: String(raw.market || ""),
    brokerAccountId: String(raw.brokerAccountId || ""),
    session: String(raw.session || ""),
    executedAt: String(raw.executedAt || ""),
    eventId: side === "dividend" ? String(raw.eventId || "").trim() : "",
    status: dividendStatus,
    receivedDate,
    receivedAmount,
  });
}

// PUT /api/trades 專用的嚴格驗證：任何一筆錯誤都拒絕整包，避免正規化時
// 靜默丟資料後仍回 200。GET 仍走 normalizeTradesPayload 容錯讀取舊資料。
export function validateTradesMutationInput(input, todayCompact = toTaipeiCompactDate()) {
  const errors = [];
  const addError = (field, message, index = null) => {
    if (errors.length >= 20) return;
    const error = { field, message };
    if (index != null) error.index = index;
    errors.push(error);
  };
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    addError("body", "交易帳本格式不正確");
    return { ok: false, errors };
  }
  const suppliedSchemaVersion = input.schemaVersion == null ? 1 : Number(input.schemaVersion);
  if (!Number.isInteger(suppliedSchemaVersion) || suppliedSchemaVersion < 1 || suppliedSchemaVersion > TRADE_SCHEMA_VERSION) {
    addError("schemaVersion", `不支援的交易帳本版本；目前最高支援 v${TRADE_SCHEMA_VERSION}`);
  }

  const settingsInput = input.settings;
  if (!settingsInput || typeof settingsInput !== "object" || Array.isArray(settingsInput)) {
    addError("settings", "settings 必須是物件");
  } else {
    const discount = settingsInput.feeDiscount;
    const minFee = settingsInput.minFee;
    if (typeof discount !== "number" || !Number.isFinite(discount) || discount <= 0 || discount > 1) {
      addError("settings.feeDiscount", "手續費折數必須是 0 到 1 之間的數字");
    }
    if (typeof minFee !== "number" || !Number.isInteger(minFee) || minFee < 0 || minFee > 100) {
      addError("settings.minFee", "最低手續費必須是 0 到 100 的整數");
    }
  }

  if (!Array.isArray(input.records)) {
    addError("records", "records 必須是陣列");
    return { ok: false, errors };
  }
  if (input.records.length > MAX_TRADE_RECORDS) {
    addError("records", `交易紀錄最多 ${MAX_TRADE_RECORDS} 筆，請先刪除舊紀錄再新增`);
  }

  const settings = normalizeTradeSettings(settingsInput);
  const today = isValidCompactCalendarDate(String(todayCompact || ""))
    ? String(todayCompact)
    : toTaipeiCompactDate();
  const idFingerprints = new Map();
  const eventFingerprints = new Map();
  for (let index = 0; index < input.records.length && errors.length < 20; index += 1) {
    const raw = input.records[index];
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      addError("record", "每筆交易紀錄都必須是物件", index);
      continue;
    }
    const before = errors.length;
    const code = cleanCode(raw.code);
    const side = raw.side;
    const kind = raw.kind == null || raw.kind === "" ? "stock" : raw.kind;
    const hasExplicitInstrument = raw.instrumentType != null && raw.instrumentType !== "";
    const instrumentType = normalizeTradeInstrumentType(raw);
    const price = Number(raw.price);
    const shares = Number(raw.shares);
    const date = toCompactDate(raw.tradeDate || raw.date);
    const id = String(raw.id || "").trim();
    const eventId = String(raw.eventId || "").trim();
    const dividendStatus = side === "dividend" ? effectiveDividendStatus(raw) : "";

    if (!SECURITY_CODE_PATTERN.test(code)) addError("code", "股票代號必須是 4～6 碼英數字", index);
    if (!TRADE_SIDES.has(side)) addError("side", "買賣類型只接受 buy、sell、dividend 或 corporateAction", index);
    // 公司行動（除權／現增）沒有成交價與股數，走獨立規則；其餘欄位驗證一律跳過，
    // 避免為了遷就它而放寬買賣紀錄的既有防線。
    if (side === TRADE_CORPORATE_ACTION_SIDE) {
      if (!date || !isValidCompactCalendarDate(date)) addError("tradeDate", "除權基準日不是有效日期", index);
      else if (date > today) addError("tradeDate", "除權基準日位於未來", index);
      for (const message of corporateActionErrors(raw)) addError("corporateAction", message, index);
      // 沿用買賣紀錄同一套「同 id 內容衝突」規則：同一筆公司行動重送要冪等，內容不同才是錯誤。
      if (id) {
        const fingerprint = stableJson({
          side, code, date,
          ...readCorporateActionRatios(raw),
        });
        const previous = idFingerprints.get(id);
        if (previous && previous !== fingerprint) addError("id", `重複 id「${id}」的公司行動內容互相衝突`, index);
        else idFingerprints.set(id, fingerprint);
      }
      continue;
    }
    if (raw.kind != null && raw.kind !== "" && !new Set(["stock", "etf", "dayTrade"]).has(kind)) {
      addError("kind", "舊版商品類型只接受 stock、etf 或 dayTrade", index);
    }
    if (hasExplicitInstrument && !isTradeInstrumentType(String(raw.instrumentType))) {
      addError("instrumentType", "商品類型無法辨識", index);
    } else if (suppliedSchemaVersion === TRADE_SCHEMA_VERSION && !hasExplicitInstrument) {
      addError("instrumentType", "v2 交易紀錄必須提供商品類型", index);
    }
    if (!Number.isFinite(price) || price <= 0) addError("price", "成交價必須是大於 0 的數字", index);
    if (!Number.isInteger(shares) || shares <= 0) addError("shares", "股數必須是大於 0 的整數", index);
    if (raw.instrumentSource != null && !TRADE_INSTRUMENT_SOURCES.has(raw.instrumentSource)) {
      addError("instrumentSource", "商品分類來源無法辨識", index);
    }
    if (raw.instrumentSource === "official" && !hasTrustedOfficialInstrumentProvenance(raw)) {
      addError("instrumentSource", "官方商品分類缺少後端驗證憑據", index);
    }
    if (raw.instrumentRuleId != null && String(raw.instrumentRuleId).length > 80) {
      addError("instrumentRuleId", "商品分類規則代號過長", index);
    }
    if (raw.instrumentAsOf != null && raw.instrumentAsOf !== "") {
      const instrumentAsOf = toCompactDate(raw.instrumentAsOf);
      if (!isValidCompactCalendarDate(instrumentAsOf) || instrumentAsOf > today) {
        addError("instrumentAsOf", "商品分類資料日不是有效日期", index);
      }
    }
    if (raw.market != null && !TRADE_MARKETS.has(raw.market)) addError("market", "市場別無法辨識", index);
    if (raw.session != null && !TRADE_SESSIONS.has(raw.session)) addError("session", "交易時段無法辨識", index);
    if (raw.currency != null && raw.currency !== "TWD") addError("currency", "目前交易帳本只支援新台幣 TWD", index);
    if (raw.brokerAccountId != null && (typeof raw.brokerAccountId !== "string" || raw.brokerAccountId.trim().length > 48)) {
      addError("brokerAccountId", "券商帳戶識別格式不正確", index);
    }
    if (raw.executedAt != null) {
      const executedAt = typeof raw.executedAt === "string" ? raw.executedAt.trim() : "";
      const invalidFormat = (
        typeof raw.executedAt !== "string"
        || raw.executedAt.length > 40
        || (executedAt && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(executedAt))
      );
      if (invalidFormat) {
        addError("executedAt", "成交時間必須是含時區的 ISO 日期時間，或留白", index);
      } else if (executedAt) {
        const executedInstant = new Date(executedAt);
        if (Number.isNaN(executedInstant.getTime())) {
          addError("executedAt", "成交時間不是有效的 ISO 日期時間", index);
        } else if (date && isValidCompactCalendarDate(date) && toTaipeiCompactDate(executedInstant) !== date) {
          addError("executedAt", "成交時間換算後的台北成交日必須與成交日一致", index);
        }
      }
    }
    if (raw.dayTrade != null) {
      if (!raw.dayTrade || typeof raw.dayTrade !== "object" || Array.isArray(raw.dayTrade)) {
        addError("dayTrade", "當沖資料必須是物件", index);
      } else {
        const matched = raw.dayTrade.matchedShares;
        if (!isDayTradeStatus(raw.dayTrade.status)) addError("dayTrade.status", "當沖確認狀態無法辨識", index);
        if (!Number.isInteger(matched) || matched < 0 || (Number.isInteger(shares) && matched > shares)) {
          addError("dayTrade.matchedShares", "當沖配對股數必須是 0 到成交股數之間的整數", index);
        }
        if (isConfirmedDayTradeStatus(raw.dayTrade.status)) {
          if (side !== "sell") addError("dayTrade.status", "當沖優惠只標記在實際沖銷的賣出紀錄", index);
          if (instrumentType !== "stock") addError("dayTrade.status", "股票當沖減半稅率不適用此商品", index);
          if (!Number.isInteger(matched) || matched <= 0) addError("dayTrade.matchedShares", "已確認當沖時必須填實際配對股數", index);
          if (raw.session === "oddLot" || raw.session === "block") addError("session", "零股或鉅額交易不適用現股當沖", index);
        } else if (Number(matched) > 0) {
          addError("dayTrade.matchedShares", "未確認當沖時配對股數必須為 0", index);
        }
        if (raw.dayTrade.pairId != null && (typeof raw.dayTrade.pairId !== "string" || raw.dayTrade.pairId.length > 48)) {
          addError("dayTrade.pairId", "當沖配對識別碼不可超過 48 字元", index);
        }
      }
    } else if (suppliedSchemaVersion === TRADE_SCHEMA_VERSION) {
      addError("dayTrade", "v2 交易紀錄必須提供當沖資料", index);
    }
    if (raw.reviewStatus != null && !TRADE_REVIEW_STATUSES.has(raw.reviewStatus)) {
      addError("reviewStatus", "覆核狀態無法辨識", index);
    }
    if (raw.reviewReasons != null && (
      !Array.isArray(raw.reviewReasons)
      || raw.reviewReasons.length > 12
      || raw.reviewReasons.some((reason) => typeof reason !== "string" || reason.length > 120)
    )) addError("reviewReasons", "覆核原因必須是最多 12 筆、每筆不超過 120 字的文字陣列", index);
    for (const ruleField of ["feeRuleId", "taxRuleId"]) {
      if (raw[ruleField] != null && (typeof raw[ruleField] !== "string" || raw[ruleField].length > 80)) {
        addError(ruleField, "費稅規則識別碼不可超過 80 字元", index);
      }
    }
    if (side === "dividend" && raw.status != null && !["receivable", "received"].includes(raw.status)) {
      addError("status", "股利狀態只接受 receivable 或 received", index);
    }
    if (!date || !isValidCompactCalendarDate(date)) {
      addError("date", "成交日不是有效日期", index);
    } else if (date > today) {
      addError("date", "成交日不可晚於台北今天（不可輸入未來日期）", index);
    }
    for (const [field, label] of [["fee", "手續費"], ["tax", "稅額"], ["feeAmountTwd", "手續費"], ["taxAmountTwd", "證交稅"]]) {
      if (!Object.prototype.hasOwnProperty.call(raw, field)) continue;
      const value = raw[field];
      if ((field === "fee" || field === "feeAmountTwd") && side === "dividend" && value === null) continue;
      if (value === null || value === "" || !Number.isFinite(Number(value)) || Number(value) < 0) {
        addError(field, `${label}若有提供，必須是大於或等於 0 的數字`, index);
      }
    }
    for (const [field, amountFields] of [["feeSource", ["feeAmountTwd", "fee"]], ["taxSource", ["taxAmountTwd", "tax"]]]) {
      if (raw[field] == null) continue;
      if (!TRADE_MONEY_SOURCES.has(raw[field])) {
        addError(field, "費稅來源無法辨識", index);
        continue;
      }
      if (["manual", "broker"].includes(raw[field])) {
        const hasAmount = amountFields.some((amountField) => {
          if (!Object.prototype.hasOwnProperty.call(raw, amountField)) return false;
          const amount = raw[amountField];
          return amount !== null && amount !== "" && Number.isFinite(Number(amount)) && Number(amount) >= 0;
        });
        if (!hasAmount) addError(field, "手填或券商實際來源必須同時提供非負金額", index);
      }
    }
    const suppliedTaxAmount = Object.prototype.hasOwnProperty.call(raw, "taxAmountTwd")
      ? Number(raw.taxAmountTwd)
      : Object.prototype.hasOwnProperty.call(raw, "tax") ? Number(raw.tax) : 0;
    if (side !== "sell" && Number.isFinite(suppliedTaxAmount) && suppliedTaxAmount !== 0) {
      addError("taxAmountTwd", "非賣出交易的證交稅必須為 0", index);
    }
    if (id.length > 48) addError("id", "交易識別碼不可超過 48 字元", index);
    if (eventId.length > 64) addError("eventId", "股利事件識別碼不可超過 64 字元", index);
    if (side === "dividend" && raw.exDate != null && raw.exDate !== "") {
      const exDate = toCompactDate(raw.exDate);
      if (!exDate || !isValidCompactCalendarDate(exDate) || exDate > today) {
        addError("exDate", "除息日不是有效日期，或晚於台北今天", index);
      }
    }
    if (side === "dividend" && raw.receivedDate != null && raw.receivedDate !== "") {
      const receivedDate = toCompactDate(raw.receivedDate);
      if (!receivedDate || !isValidCompactCalendarDate(receivedDate) || receivedDate > today) {
        addError("receivedDate", "股利入帳日不是有效日期，或晚於台北今天", index);
      } else if (date && receivedDate < date) {
        addError("receivedDate", "股利入帳日不可早於認列日", index);
      } else if (dividendStatus === "receivable") {
        addError("receivedDate", "待入帳股利不可先填入帳日", index);
      }
    }
    if (side === "dividend" && Object.prototype.hasOwnProperty.call(raw, "receivedAmount")) {
      const receivedAmount = raw.receivedAmount;
      if (receivedAmount === null) {
        // null 是明確未知，不是 0 元；receivable 與舊 received 紀錄都可相容。
      } else if (typeof receivedAmount !== "number" || !Number.isFinite(receivedAmount) || receivedAmount < 0) {
        addError("receivedAmount", "股利實收金額必須是大於或等於 0 的數字", index);
      } else if (dividendStatus === "receivable") {
        addError("receivedAmount", "待入帳股利不可先填實收金額", index);
      }
    }
    if (errors.length !== before) continue;

    const fingerprint = tradeEconomicFingerprint(raw, settings);
    if (id) {
      const previous = idFingerprints.get(id);
      if (previous && previous !== fingerprint) addError("id", `重複 id「${id}」的交易內容互相衝突`, index);
      else idFingerprints.set(id, fingerprint);
    }
    if (side === "dividend" && eventId) {
      const previous = eventFingerprints.get(eventId);
      if (previous && previous !== fingerprint) addError("eventId", `重複股利事件「${eventId}」的內容互相衝突`, index);
      else eventFingerprints.set(eventId, fingerprint);
    }
  }
  return { ok: errors.length === 0, errors };
}

function readSuppliedTradeMoney(raw, canonicalField, legacyField, { allowNull = false } = {}) {
  for (const field of [canonicalField, legacyField]) {
    if (!Object.prototype.hasOwnProperty.call(raw, field)) continue;
    const supplied = raw[field];
    if (allowNull && supplied === null) return { present: true, valid: true, value: null, field };
    if (supplied === null || supplied === "") return { present: true, valid: false, value: null, field };
    const value = Number(supplied);
    if (Number.isFinite(value) && value >= 0) {
      return { present: true, valid: true, value: Math.round(value), field };
    }
    return { present: true, valid: false, value: null, field };
  }
  return { present: false, valid: false, value: null, field: "" };
}

export function normalizeReviewReasons(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((item) => String(item || "").trim()).filter(Boolean))]
    .slice(0, 12)
    .map((item) => item.slice(0, 120));
}

function safeQuarantinedRecord(raw) {
  try {
    const text = JSON.stringify(raw);
    if (!text || text.length > 8_000) return { id: String(raw?.id || "").slice(0, 48) };
    return JSON.parse(text);
  } catch {
    return { id: String(raw?.id || "").slice(0, 48) };
  }
}

function normalizeQuarantinedRecords(value) {
  if (!Array.isArray(value)) return [];
  return value.slice(0, MAX_TRADE_RECORDS).map((item, index) => ({
    index: Number.isInteger(item?.index) ? item.index : index,
    reasons: normalizeReviewReasons(item?.reasons).length
      ? normalizeReviewReasons(item.reasons)
      : ["舊資料格式無法安全轉換"],
    record: safeQuarantinedRecord(item?.record ?? item),
  }));
}

function tradeRecordCoreErrors(raw, today) {
  const errors = [];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return ["紀錄不是物件"];
  const code = cleanCode(raw.code);
  const side = TRADE_SIDES.has(raw.side) ? raw.side : "";
  if (side === TRADE_CORPORATE_ACTION_SIDE) {
    // 公司行動沒有成交價、股數與商品類型；共用 corporateActionErrors 避免與 validator 分岔。
    const actionErrors = [];
    if (!SECURITY_CODE_PATTERN.test(cleanCode(raw.code))) actionErrors.push("代號不是 4～6 碼英數字");
    const actionDate = toCompactDate(raw.tradeDate || raw.date);
    if (!actionDate || !isValidCompactCalendarDate(actionDate)) actionErrors.push("除權基準日不是有效日期");
    else if (actionDate > today) actionErrors.push("除權基準日位於未來");
    actionErrors.push(...corporateActionErrors(raw));
    return actionErrors;
  }
  const hasExplicitInstrument = raw.instrumentType != null && raw.instrumentType !== "";
  const legacyKind = raw.kind == null || raw.kind === "" ? "stock" : raw.kind;
  const instrumentType = normalizeTradeInstrumentType(raw);
  const price = Number(raw.price);
  const shares = Number(raw.shares);
  const date = toCompactDate(raw.tradeDate || raw.date);
  if (!SECURITY_CODE_PATTERN.test(code)) errors.push("代號不是 4～6 碼英數字");
  if (!side) errors.push("買賣別無法辨識");
  if (hasExplicitInstrument && !isTradeInstrumentType(String(raw.instrumentType))) errors.push("商品類型無法辨識");
  if (!hasExplicitInstrument && !["stock", "etf", "dayTrade"].includes(legacyKind)) errors.push("舊商品類型無法辨識");
  if (!isTradeInstrumentType(instrumentType)) errors.push("商品類型無法安全轉換");
  if (!Number.isFinite(price) || price <= 0) errors.push("成交價不是正數");
  if (!Number.isInteger(shares) || shares <= 0) errors.push("股數不是正整數");
  if (!date || !isValidCompactCalendarDate(date)) errors.push("成交日不是有效日期");
  else if (date > today) errors.push("成交日位於未來");
  return errors;
}

function normalizeTradeRecordV2(raw, { settings, today, index, payloadIsV2 }) {
  const code = cleanCode(raw.code);
  const side = raw.side;
  if (side === TRADE_CORPORATE_ACTION_SIDE) {
    // 公司行動是「事件」不是「成交」：沒有價金、沒有費稅、沒有商品分類與當沖。
    // 只保留代號、基準日與三個比率；不塞 price/shares 假值，免得下游誤把它當成一筆買賣。
    const ratios = readCorporateActionRatios(raw);
    return {
      id: String(raw.id || "").trim() || `ca-${code}-${toCompactDate(raw.tradeDate || raw.date)}`,
      code,
      side: TRADE_CORPORATE_ACTION_SIDE,
      tradeDate: toCompactDate(raw.tradeDate || raw.date),
      date: toCompactDate(raw.tradeDate || raw.date), // 舊 alias，排序與顯示共用
      stockRatio: ratios.stockRatio,
      subscriptionRatio: ratios.subscriptionRatio,
      subscriptionPrice: ratios.subscriptionPrice,
      source: TRADE_INSTRUMENT_SOURCES.has(raw.source) ? raw.source : "user",
      note: String(raw.note || "").slice(0, 60),
      createdAt: String(raw.createdAt || new Date().toISOString()),
      __inputOrder: index,
    };
  }
  const priceValue = Number(raw.price);
  const price = side === "dividend"
    ? Math.round(priceValue * 1e6) / 1e6
    : Math.round(priceValue * 100) / 100;
  const shares = Number(raw.shares);
  const date = toCompactDate(raw.tradeDate || raw.date);
  const instrumentType = normalizeTradeInstrumentType(raw);
  const legacyRecord = !payloadIsV2 && raw.instrumentType == null;
  const requestedInstrumentSource = TRADE_INSTRUMENT_SOURCES.has(raw.instrumentSource)
    ? raw.instrumentSource
    : legacyRecord ? "legacy" : "user";
  const invalidOfficialProvenance = requestedInstrumentSource === "official"
    && !hasTrustedOfficialInstrumentProvenance(raw);
  const instrumentSource = invalidOfficialProvenance ? (legacyRecord ? "legacy" : "user") : requestedInstrumentSource;
  const instrumentRuleId = instrumentSource === "official"
    ? String(raw.instrumentRuleId || "").trim().slice(0, 80)
    : "";
  const instrumentAsOf = instrumentSource === "official" ? toCompactDate(raw.instrumentAsOf) : "";
  const dayTrade = normalizeTradeDayTrade(raw, shares);
  const dividendStatus = side === "dividend" ? effectiveDividendStatus(raw) : "";
  const taxEstimate = computeTradeTaxRule({
    side,
    price,
    shares,
    date,
    instrumentType: taxEstimateInstrumentType(instrumentType, {
      instrumentSource,
      instrumentRuleId,
      instrumentAsOf,
    }),
    dayTrade,
  });
  const feeSupplied = readSuppliedTradeMoney(raw, "feeAmountTwd", "fee", { allowNull: side === "dividend" });
  const taxSupplied = readSuppliedTradeMoney(raw, "taxAmountTwd", "tax");
  const legacyNullFee = legacyRecord
    && side !== "dividend"
    && !Object.prototype.hasOwnProperty.call(raw, "feeAmountTwd")
    && Object.prototype.hasOwnProperty.call(raw, "fee")
    && raw.fee === null;
  const legacyNullTax = legacyRecord
    && !Object.prototype.hasOwnProperty.call(raw, "taxAmountTwd")
    && Object.prototype.hasOwnProperty.call(raw, "tax")
    && raw.tax === null;
  const reviewReasons = normalizeReviewReasons(raw.reviewReasons);

  let fee;
  if (feeSupplied.valid) fee = feeSupplied.value;
  else if (legacyNullFee) fee = 0;
  else fee = effectiveTradeFee({}, side, price, shares, settings, dividendStatus);
  let feeSource = TRADE_MONEY_SOURCES.has(raw.feeSource)
    ? raw.feeSource
    : feeSupplied.valid ? (legacyRecord ? "legacy" : "manual") : (legacyRecord ? "legacy" : "estimated");
  if (feeSupplied.present && !feeSupplied.valid) {
    reviewReasons.push(legacyNullFee
      ? "舊版 null 手續費曾被解讀為 0 元，已原值凍結並待覆核"
      : "原手續費欄位無效，已依舊版估算規則凍結替代值");
    feeSource = legacyRecord ? "legacy" : "estimated";
  }

  let tax;
  let taxSource;
  let taxRuleId;
  if (side !== "sell") {
    tax = 0;
    taxSource = "estimated";
    taxRuleId = "not-a-sale";
  } else if (taxSupplied.valid || legacyNullTax) {
    tax = legacyNullTax ? 0 : taxSupplied.value;
    taxSource = TRADE_MONEY_SOURCES.has(raw.taxSource)
      ? raw.taxSource
      : legacyRecord ? "legacy" : "manual";
    taxRuleId = String(raw.taxRuleId || `${taxSource}-frozen`).slice(0, 80);
  // 舊版 dayTrade 但沒帶 tax 的紀錄：這裡沒有任何金額可以「凍結」，是憑空產生一筆估算。
  // 舊寫法直接呼叫沒有日期參數的 computeTradeTax(..., "dayTrade")，繞過 computeTradeTaxRule 的
  // 有效日期判斷，讓 2017-04-28 減半上路前（以及 2027-12-31 之後）的成交日也享 1.5‰、稅短計一半，
  // 還和同一筆的「未自動套用優惠稅率」warning 自相矛盾。改為落到下方 taxEstimate：
  // legacyDeclared 的 matchedShares 已被 normalizeTradeDayTrade 歸零，自然回 tw-stock-general-0.003
  // 並保有有效日期邊界；taxSource 仍維持 legacy。
  } else {
    tax = taxEstimate.amount;
    taxSource = legacyRecord ? "legacy" : "estimated";
    taxRuleId = taxEstimate.ruleId;
  }
  if (taxSupplied.present && !taxSupplied.valid) {
    reviewReasons.push(legacyNullTax
      ? "舊版 null 證交稅曾被解讀為 0 元，已原值凍結並待覆核"
      : "原證交稅欄位無效，已依估算規則凍結替代值");
  }

  if (invalidOfficialProvenance) reviewReasons.push("舊版官方分類缺少後端驗證憑據，已降級為待覆核");
  if (instrumentSource === "legacy") reviewReasons.push("商品分類來自舊版使用者選項，尚未與官方商品主檔核對");
  if (instrumentSource === "user") reviewReasons.push("商品分類尚未由後端官方商品主檔確認");
  if (instrumentType === "unknownEtf") reviewReasons.push("舊版 ETF 未區分股票、債券、槓反或主動式類型");
  if (instrumentType === "bondIndexEtf" && instrumentSource !== "official" && taxSource !== "broker") {
    reviewReasons.push("債券指數 ETF 停徵資格尚未由官方商品主檔或券商實際稅額確認");
  }
  if (instrumentType === "other") reviewReasons.push("商品類型待確認，稅額僅為保守估算");
  if (dayTrade.status === "legacyDeclared") reviewReasons.push("舊版當沖缺少券商確認與實際配對股數");
  if (dayTrade.status === "userConfirmed" && taxSource !== "broker") reviewReasons.push("當沖資格尚未由券商實際資料確認");
  reviewReasons.push(...taxEstimate.warnings);
  const normalizedReasons = normalizeReviewReasons(reviewReasons);
  const reviewStatus = TRADE_REVIEW_STATUSES.has(raw.reviewStatus)
    ? (normalizedReasons.length ? "needsReview" : raw.reviewStatus)
    : normalizedReasons.length ? "needsReview" : "ok";
  const receivedDateRaw = raw.receivedDate ? toCompactDate(raw.receivedDate) : "";
  const receivedDate = side === "dividend" && dividendStatus === "received"
    ? (receivedDateRaw && isValidCompactCalendarDate(receivedDateRaw) && receivedDateRaw <= today ? receivedDateRaw : date)
    : null;
  const suppliedReceivedAmount = Number(raw.receivedAmount);
  const receivedAmount = side === "dividend" && dividendStatus === "received"
    ? (Number.isFinite(suppliedReceivedAmount) && suppliedReceivedAmount >= 0
        ? Math.round(suppliedReceivedAmount * 100) / 100
        : Math.max(0, Math.round((price * shares - (fee || 0)) * 100) / 100))
    : null;
  const market = TRADE_MARKETS.has(raw.market) ? raw.market : "unknown";
  const session = TRADE_SESSIONS.has(raw.session) ? raw.session : "unknown";
  const brokerAccountId = String(raw.brokerAccountId || (legacyRecord ? "legacy-unknown" : "default"))
    .trim().slice(0, 48) || "default";
  const id = String(raw.id || `${code}-${date}-${index}`).slice(0, 48);
  const normalizedRecord = {
    id,
    code,
    market,
    instrumentType,
    instrumentSource,
    ...(instrumentSource === "official" ? { instrumentRuleId, instrumentAsOf } : {}),
    side,
    kind: instrumentType === "stock" ? "stock" : isEtfLikeInstrument(instrumentType) || instrumentType === "etn" ? "etf" : "stock",
    date,
    tradeDate: date,
    executedAt: String(raw.executedAt || "").trim().slice(0, 40),
    session,
    brokerAccountId,
    currency: "TWD",
    price,
    shares,
    grossAmountTwd: Math.round(price * shares * 100) / 100,
    dayTrade,
    fee,
    feeAmountTwd: fee,
    feeSource,
    feeRuleId: String(raw.feeRuleId || (feeSource === "estimated" ? "broker-profile-default-estimate" : `${feeSource}-frozen`)).slice(0, 80),
    tax,
    taxAmountTwd: tax,
    taxSource,
    taxRuleId,
    reviewStatus,
    reviewReasons: normalizedReasons,
    note: String(raw.note || "").trim().slice(0, 60),
    createdAt: String(raw.createdAt || "").slice(0, 40),
  };
  if (legacyRecord || raw.legacyKind) {
    normalizedRecord.legacyKind = String(raw.legacyKind || (raw.kind == null || raw.kind === "" ? "stock" : raw.kind)).slice(0, 20);
  }
  if (side === "dividend") {
    normalizedRecord.status = dividendStatus;
    normalizedRecord.receivedDate = receivedDate;
    normalizedRecord.receivedAmount = receivedAmount;
    normalizedRecord.entitledShares = shares;
    const eventId = String(raw.eventId || "").trim().slice(0, 64);
    if (eventId) {
      normalizedRecord.eventId = eventId;
      normalizedRecord.exDate = toCompactDate(raw.exDate) || date;
      normalizedRecord.source = String(raw.source || "official-event").slice(0, 32);
    } else if (raw.source) {
      normalizedRecord.source = String(raw.source).slice(0, 32);
    }
  }
  return normalizedRecord;
}

function validTradeInstantMs(value) {
  if (!String(value || "").trim()) return null;
  const instant = Date.parse(String(value));
  return Number.isFinite(instant) ? instant : null;
}

function compareTradeChronology(a, b) {
  const dateSort = String(a?.date || "").localeCompare(String(b?.date || ""));
  if (dateSort) return dateSort;
  const executionA = validTradeInstantMs(a?.executedAt);
  const executionB = validTradeInstantMs(b?.executedAt);
  if (executionA !== null && executionB !== null && executionA !== executionB) return executionA - executionB;
  const createdA = validTradeInstantMs(a?.createdAt);
  const createdB = validTradeInstantMs(b?.createdAt);
  if (createdA !== null && createdB !== null && createdA !== createdB) return createdA - createdB;
  return Number(a?.__inputOrder || 0) - Number(b?.__inputOrder || 0);
}

export function normalizeTradesPayload(input, options = {}) {
  const src = input && typeof input === "object" ? input : {};
  const settings = normalizeTradeSettings(src.settings);
  const today = isValidCompactCalendarDate(String(options.todayCompact || ""))
    ? String(options.todayCompact)
    : toTaipeiCompactDate();
  const payloadIsV2 = Number(src.schemaVersion) === TRADE_SCHEMA_VERSION;
  const records = [];
  const quarantinedRecords = normalizeQuarantinedRecords(src.quarantinedRecords);
  const seenIds = new Set();
  const seenDividendEvents = new Set();
  const list = Array.isArray(src.records) ? src.records : [];
  list.forEach((raw, index) => {
    const reasons = tradeRecordCoreErrors(raw, today);
    if (reasons.length) {
      quarantinedRecords.push({ index, reasons, record: safeQuarantinedRecord(raw) });
      return;
    }
    const record = normalizeTradeRecordV2(raw, { settings, today, index, payloadIsV2 });
    if (seenIds.has(record.id)) {
      quarantinedRecords.push({ index, reasons: ["重複交易 id"], record: safeQuarantinedRecord(raw) });
      return;
    }
    if (record.eventId && seenDividendEvents.has(record.eventId)) {
      quarantinedRecords.push({ index, reasons: ["重複官方股利事件"], record: safeQuarantinedRecord(raw) });
      return;
    }
    seenIds.add(record.id);
    if (record.eventId) seenDividendEvents.add(record.eventId);
    records.push({ ...record, __inputOrder: index });
  });
  records.sort(compareTradeChronology);
  records.forEach((record) => { delete record.__inputOrder; });
  // 權利股數要看全部紀錄，所以只能在逐筆正規化完、排序好之後再算。
  recomputeDividendEntitlements(records);
  const existingMigration = src.migration && typeof src.migration === "object" ? src.migration : null;
  const migration = existingMigration
    ? {
        fromVersion: Number(existingMigration.fromVersion) || 1,
        migratedAt: String(existingMigration.migratedAt || "").slice(0, 40),
      }
    : payloadIsV2 ? null : {
        fromVersion: Number(src.schemaVersion) || 1,
        migratedAt: String(options.migratedAt || new Date().toISOString()).slice(0, 40),
      };
  return {
    schemaVersion: TRADE_SCHEMA_VERSION,
    settings,
    records,
    quarantinedRecords: quarantinedRecords.slice(0, MAX_TRADE_RECORDS),
    ...(migration ? { migration } : {}),
  };
}

export function migrateTradesPayloadToV2(input, options = {}) {
  const payload = normalizeTradesPayload(input, options);
  return {
    payload,
    changed: JSON.stringify(input && typeof input === "object" ? input : {}) !== JSON.stringify(payload),
  };
}

// 配股／現增的權利股數，一律按「除權基準日**之前**的持股」計算——基準日當天買進不享有權利，
// 基準日當天賣出仍然享有（那天的價格已經是除權後的參考價）。
//
// 這個函式刻意做成兩個呼叫端共用：buildPortfolio 真正加股數的地方，與 findMissingCorporateActions
// 提示「你漏登了 +N 股」的地方。以前後者對、前者用「重放到那一筆時的 pos.shares」，
// 兩邊在同日交易上會給出不同答案：畫面承諾 +100 股、實際加 40 股，而且沒有任何徵兆。
export function sharesHeldBeforeExDate(records, code, exDate) {
  let shares = 0;
  for (const record of records) {
    if (record.code !== code) continue;
    const date = toCompactDate(record.tradeDate || record.date);
    if (!date || date >= exDate) continue;
    if (record.side === "buy") shares += Number(record.shares) || 0;
    else if (record.side === "sell") shares -= Number(record.shares) || 0;
    else if (record.side === TRADE_CORPORATE_ACTION_SIDE) {
      shares += Math.floor(shares * (Number(record.stockRatio) || 0))
        + Math.floor(shares * (Number(record.subscriptionRatio) || 0));
    }
  }
  return shares;
}

// 官方除息事件的權利股數由**伺服器覆算**，不採信客戶端送來的數字。
// 理由與 D-09 同一條：規格上由伺服器管理的欄位不能由客戶端決定。
//
// 實際咬到的現場：前端的 `dividendEntitlementShares` 少了 corporateAction 分支，配過股的持股
// 每年除息都少記——買 10,000 股、之後連兩年各配股 10%，正確權利股數是 12,100，前端算 10,000，
// 少 17.4%。而後端明明有正確的 `sharesHeldBeforeExDate`，卻只用在 findMissingCorporateActions
// 與 buildPortfolio，收到股利紀錄時是 `normalizedRecord.entitledShares = shares` 照單全收。
// 兩份實作走岔，錯的那份正好是寫進帳本的那份；前端已一併修好，這裡是不讓它再岔開的鎖。
//
// 只覆算**尚未入帳**的官方事件：
//   已入帳（received）的實收金額以券商對帳單為準，不可回頭改；
//   手動新增的股利沒有 eventId，使用者自己填的數字就是他要的，不能覆寫。
// 每次 PUT 都重算是刻意的：使用者事後補登除息日之前的買賣或配股時，應收金額要跟著修正。
function recomputeDividendEntitlements(records) {
  for (const record of records) {
    if (record.side !== "dividend" || !record.eventId || record.status !== "receivable") continue;
    const exDate = toCompactDate(record.exDate || record.tradeDate || record.date);
    if (!exDate) continue;
    const entitled = sharesHeldBeforeExDate(records, record.code, exDate);
    // **重放不出股數時保留客戶端的值，不可覆寫成 0。** 帳本裡沒有除息日之前的買賣時
    // （只記股利不記買進、或匯入了不完整的歷史），正確答案是「算不出來」而不是「0」。
    // 覆寫成 0 會直接摧毀一筆真實的應收，而且下一關的 validateTradesMutationInput
    // 會以「股數必須是大於 0 的整數」擋下**整包** PUT，使用者連別的紀錄都存不進去。
    // 實測：既有的兩支 trades 測試（股利紀錄沒有配買進）就是這樣紅的。
    if (!Number.isFinite(entitled) || entitled <= 0) continue;
    // shares 同時是金額基準（buildPortfolio 的 `gross = price * shares`），兩個欄位要一起更新。
    record.shares = entitled;
    record.entitledShares = entitled;
  }
}

// estimated／legacy 金額與 rule id 都是伺服器管理欄位。這個 fingerprint 只含
// 會影響費稅估算或交易身分的欄位，刻意不含全域 settings：既有估值寫入後應凍結，
// 日後調整折數不能追溯改寫歷史紀錄。
export function tradeMoneyEstimateFingerprint(raw) {
  const side = String(raw?.side || "");
  const shares = Number(raw?.shares);
  const priceValue = Number(raw?.price);
  const price = side === "dividend"
    ? Math.round(priceValue * 1e6) / 1e6
    : Math.round(priceValue * 100) / 100;
  const instrumentSource = TRADE_INSTRUMENT_SOURCES.has(raw?.instrumentSource)
    ? raw.instrumentSource
    : "user";
  const dayTrade = normalizeTradeDayTrade(raw, shares);
  return JSON.stringify({
    code: cleanCode(raw?.code),
    market: TRADE_MARKETS.has(raw?.market) ? raw.market : "unknown",
    instrumentType: normalizeTradeInstrumentType(raw),
    instrumentSource,
    instrumentRuleId: instrumentSource === "official" ? String(raw?.instrumentRuleId || "") : "",
    side,
    tradeDate: toCompactDate(raw?.tradeDate || raw?.date),
    price: Number.isFinite(price) ? price : null,
    shares: Number.isInteger(shares) ? shares : null,
    dayTradeStatus: dayTrade.status,
    dayTradeMatchedShares: dayTrade.matchedShares,
    session: TRADE_SESSIONS.has(raw?.session) ? raw.session : "unknown",
    brokerAccountId: String(raw?.brokerAccountId || "default").trim().slice(0, 48) || "default",
    currency: "TWD",
  });
}

export function canonicalizeTradeMoneyProvenance(input, existingPayload) {
  const source = input && typeof input === "object" ? input : {};
  const existingRecords = Array.isArray(existingPayload?.records) ? existingPayload.records : [];
  const existingById = new Map(existingRecords
    .map((record) => [String(record?.id || ""), record]));
  const records = Array.isArray(source.records)
    ? source.records.map((record) => (record && typeof record === "object" ? { ...record } : record))
    : [];

  const canonicalizeAmount = (record, existing, sameEconomics, {
    amountField, legacyField, sourceField, ruleField,
  }) => {
    const requestedSource = TRADE_MONEY_SOURCES.has(record[sourceField]) ? record[sourceField] : "";
    const supplied = readSuppliedTradeMoney(record, amountField, legacyField);

    // 只有明確宣告 manual／broker 且帶非負金額，才視為實際帳單值；rule id 仍由後端產生。
    if (requestedSource === "manual" || requestedSource === "broker") {
      if (supplied.valid) {
        record[amountField] = supplied.value;
        record[legacyField] = supplied.value;
      }
      delete record[ruleField];
      return;
    }

    const existingSource = TRADE_MONEY_SOURCES.has(existing?.[sourceField]) ? existing[sourceField] : "";
    const existingAmount = existing
      ? readSuppliedTradeMoney(existing, amountField, legacyField)
      : { valid: false };
    if (
      sameEconomics
      && (existingSource === "estimated" || existingSource === "legacy")
      && existingAmount.valid
    ) {
      record[amountField] = existingAmount.value;
      record[legacyField] = existingAmount.value;
      record[sourceField] = existingSource;
      if (String(existing[ruleField] || "")) record[ruleField] = String(existing[ruleField]).slice(0, 80);
      else delete record[ruleField];
      return;
    }

    // 新紀錄、經濟欄位有變更，或 client 嘗試偽造 estimated／legacy：清掉金額與來源，
    // 交給 normalizeTradeRecordV2 依當下伺服器規則重新估算。
    delete record[amountField];
    delete record[legacyField];
    delete record[sourceField];
    delete record[ruleField];
  };

  for (const record of records) {
    if (!record || typeof record !== "object" || Array.isArray(record)) continue;
    if (record.side === "dividend") {
      // 股利只有匯費、沒有證交稅，而且前端固定送 `fee: null`＝「未知，交給後端決定」——
      // normalizeTradeRecordV2 用 allowNull 特別尊重那個 null，把它 canonicalize 掉會讓
      // 已入帳股利的匯費從 null 變成預設 10，直接改到 dividendReceivedNet。
      // 所以這裡只堵真正的破口：client 宣稱 estimated／legacy（規格上由伺服器管理的來源）
      // 卻自帶金額，那是偽造，必須清掉並交回後端重算。現行前端從不帶 feeSource，
      // 因此這條規則對既有資料是 no-op。
      const claimedSource = String(record.feeSource || "");
      if (claimedSource === "estimated" || claimedSource === "legacy") {
        delete record.feeAmountTwd;
        delete record.fee;
        delete record.feeSource;
        delete record.feeRuleId;
      }
      continue;
    }
    const existing = existingById.get(String(record.id || ""));
    const sameEconomics = Boolean(existing)
      && tradeMoneyEstimateFingerprint(existing) === tradeMoneyEstimateFingerprint(record);
    canonicalizeAmount(record, existing, sameEconomics, {
      amountField: "feeAmountTwd",
      legacyField: "fee",
      sourceField: "feeSource",
      ruleField: "feeRuleId",
    });
    canonicalizeAmount(record, existing, sameEconomics, {
      amountField: "taxAmountTwd",
      legacyField: "tax",
      sourceField: "taxSource",
      ruleField: "taxRuleId",
    });
  }

  return { ...source, records };
}
