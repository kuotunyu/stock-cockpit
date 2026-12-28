import { emptyTradePlans } from "./trade-plan-policy.mjs";
import { assertTradePlanLinkAllocations, buildTradePlanLinkEvidence } from "./trade-review.mjs";
import { validatePortableTradePlans } from "./trade-plans.mjs";
import { validateTradesMutationInput, normalizeTradesPayload, canonicalizeTradeMoneyProvenance } from "./trade-ledger.mjs";
import { buildPortfolio } from "./portfolio-accounting.mjs";
import { SECURITY_CODE_PATTERN, cleanCode } from "./quote-quality.mjs";
import { cloneJson } from "./verification-metrics.mjs";
import { stableJson } from "./stable-json.mjs";
import {
  portableError, countWatchListCodes, normalizePortableNotes, normalizePortableCompanyProfiles,
  validateRestoreOptions, validatePersonalBackupEnvelope, validatePortableQuarantine
} from "./personal-backup.mjs";
import { currentPersonalRevisions } from "./data-revisions.mjs";

export function planPortableNotes(db, user, notes) {
  const additions = [];
  let duplicateCount = 0;
  let conflictCount = 0;
  const additionsPerCode = new Map();
  const existingById = new Map(Object.values(db.stockNotes || {}).flat()
    .map((note) => [String(note?.id || ""), note]));
  for (const note of notes) {
    const sameId = existingById.get(note.id);
    if (sameId) {
      if (sameId.userId === user.id && sameId.code === note.code
        && sameId.text === note.text && sameId.createdAt === note.createdAt) duplicateCount += 1;
      else conflictCount += 1;
      continue;
    }
    additions.push(note);
    additionsPerCode.set(note.code, (additionsPerCode.get(note.code) || 0) + 1);
  }
  for (const [code, count] of additionsPerCode) {
    const currentCount = (db.stockNotes?.[code] || []).length;
    if (currentCount + count > 50) conflictCount += currentCount + count - 50;
  }
  if (conflictCount) {
    throw portableError("BACKUP_NOTE_CONFLICT", "共享備註發生 id 或容量衝突；未修改任何資料", 409, {
      addCount: additions.length,
      duplicateCount,
      conflictCount,
    });
  }
  return { additions, addCount: additions.length, duplicateCount, conflictCount: 0 };
}

export async function prepareRestorePreview(db, user, bundle, options, {
  MAX_WATCHLIST_CODES_PER_LIST, MAX_PRICE_ALERTS, normalizeWatchListsPayload, normalizeAlertsPayload,
  canonicalizeTradeInstrumentProvenance,
}) {
  validateRestoreOptions(options);
  validatePersonalBackupEnvelope(bundle);
  if (bundle.formatVersion === 1 && Object.hasOwn(bundle.data, 'tradePlans')) throw portableError('BACKUP_PLAN_INVALID', '舊版備份不可包含未定義的計畫區段');
  const currentPlans = db.tradePlans?.[user.id] || emptyTradePlans();
  const tradePlans = bundle.formatVersion === 1 ? cloneJson(currentPlans) : validatePortableTradePlans(bundle.data.tradePlans);

  const rawLists = bundle.data.watchLists;
  if (!rawLists || typeof rawLists !== "object" || Array.isArray(rawLists)
    || ["1", "2", "3"].some((key) => !Array.isArray(rawLists[key]))) {
    throw portableError("BACKUP_FORMAT_INVALID", "自選股備份格式不正確");
  }
  for (const key of ["1", "2", "3"]) {
    const rawCodes = rawLists[key];
    if (rawCodes.length > MAX_WATCHLIST_CODES_PER_LIST
      || rawCodes.some((code) => typeof code !== "string" || !SECURITY_CODE_PATTERN.test(code) || cleanCode(code) !== code)
      || new Set(rawCodes).size !== rawCodes.length) {
      throw portableError("BACKUP_FORMAT_INVALID", `自選股清單 ${key} 含有無效、重複或過量代號`);
    }
  }
  const watchLists = normalizeWatchListsPayload(rawLists);
  const overLimit = Object.entries(watchLists).find(([, codes]) => codes.length > MAX_WATCHLIST_CODES_PER_LIST);
  if (overLimit) throw portableError("BACKUP_CAPACITY_EXCEEDED", `自選股清單 ${overLimit[0]} 超過容量上限`);

  if (!Array.isArray(bundle.data.alerts)) throw portableError("BACKUP_FORMAT_INVALID", "到價提醒備份格式不正確");
  const alerts = normalizeAlertsPayload(bundle.data.alerts);
  if (alerts.length !== bundle.data.alerts.length) throw portableError("BACKUP_FORMAT_INVALID", "到價提醒含有無效或重複資料");
  if (alerts.length > MAX_PRICE_ALERTS) throw portableError("BACKUP_CAPACITY_EXCEEDED", "到價提醒超過容量上限");

  const rawTrades = bundle.data.trades;
  if (!rawTrades || typeof rawTrades !== "object" || Array.isArray(rawTrades)) {
    throw portableError("BACKUP_FORMAT_INVALID", "交易帳本備份格式不正確");
  }
  validatePortableQuarantine(rawTrades.quarantinedRecords || []);
  const untrustedTrades = {
    ...rawTrades,
    records: Array.isArray(rawTrades.records) ? rawTrades.records.map((record) => {
      if (!record || typeof record !== "object" || Array.isArray(record)) return record;
      const copy = { ...record };
      copy.instrumentSource = copy.instrumentType == null || copy.instrumentType === "" ? "legacy" : "user";
      delete copy.instrumentRuleId;
      delete copy.instrumentAsOf;
      return copy;
    }) : rawTrades.records,
  };
  const preliminary = validateTradesMutationInput(untrustedTrades);
  if (!preliminary.ok) {
    throw portableError("BACKUP_TRADE_INVALID", preliminary.errors[0]?.message || "交易帳本內容不正確", 422, preliminary.errors);
  }
  // 匯入檔一律視為新來源，不能因 id 撞到目標帳號紀錄而繼承目標端的官方 stamp／凍結費稅。
  const emptyExistingTrades = normalizeTradesPayload();
  const instrumentCanonical = await canonicalizeTradeInstrumentProvenance(rawTrades, emptyExistingTrades);
  const moneyCanonical = canonicalizeTradeMoneyProvenance(instrumentCanonical.payload, emptyExistingTrades);
  const validation = validateTradesMutationInput(moneyCanonical);
  if (!validation.ok) {
    throw portableError("BACKUP_TRADE_INVALID", validation.errors[0]?.message || "交易帳本內容不正確", 422, validation.errors);
  }
  const trades = normalizeTradesPayload({
    ...moneyCanonical,
    quarantinedRecords: rawTrades.quarantinedRecords,
  });
  assertTradePlanLinkAllocations(tradePlans,trades.records);
  const restoredLinkEvidence=buildTradePlanLinkEvidence(tradePlans,trades.records);
  const invalidatedLinkCount=Object.values(restoredLinkEvidence).reduce((n,e)=>n+e.links.filter(link=>link.status!=='valid').length,0);
  const portfolio = buildPortfolio(trades);
  if (!portfolio.ok) throw portableError("BACKUP_TRADE_INVALID", portfolio.error);
  const importedInstrumentTypes = new Set(trades.records.map((record) => record.instrumentType));
  const relevantInstrumentWarnings = instrumentCanonical.warnings.filter((warning) => {
    // 官方目錄會一次查股票與 ETF；未匯入 ETF 時，不把無關的 ETF 來源降級誤報給使用者。
    if (/ETF/i.test(warning) && !importedInstrumentTypes.has("etf")) return false;
    return true;
  });

  const portableNotes = normalizePortableNotes(bundle.sharedContributions.stockNotes || []);
  const archivedProfiles = normalizePortableCompanyProfiles(bundle.sharedContributions.companyProfiles || []);
  const notesPlan = planPortableNotes(db, user, portableNotes);
  const revisions = currentPersonalRevisions(db, user.id);
  const currentLists = normalizeWatchListsPayload(db.watchLists?.[user.id]);
  const currentAlerts = normalizeAlertsPayload(db.priceAlerts?.[user.id]);
  const currentTrades = normalizeTradesPayload(db.trades?.[user.id]);
  const publicPlan = {
    sections: {
      tradePlans: { invalidatedLinkCount, mode: bundle.formatVersion === 1 ? 'preserve' : 'replace',
        changed: stableJson(currentPlans) !== stableJson(tradePlans), beforeCount: currentPlans.plans.length, afterCount: tradePlans.plans.length,
        policy: bundle.formatVersion === 1 ? '舊版備份未含交易計畫，保留目前計畫' : '取代計畫；匯入歷史與來源未驗證，不視為事前證據' },
      watchLists: {
        mode: "replace",
        changed: stableJson(currentLists) !== stableJson(watchLists),
        beforeCount: countWatchListCodes(currentLists),
        afterCount: countWatchListCodes(watchLists),
      },
      alerts: {
        mode: "replace",
        changed: stableJson(currentAlerts) !== stableJson(alerts),
        beforeCount: currentAlerts.length,
        afterCount: alerts.length,
      },
      trades: {
        mode: "replace",
        changed: stableJson(currentTrades) !== stableJson(trades),
        beforeCount: currentTrades.records.length,
        afterCount: trades.records.length,
        quarantinedCount: trades.quarantinedRecords.length,
        portfolio: { ok: true, holdingsCount: portfolio.holdings.length, realizedCount: portfolio.realized.length },
      },
      stockNotes: {
        mode: "merge",
        addCount: notesPlan.addCount,
        duplicateCount: notesPlan.duplicateCount,
        conflictCount: notesPlan.conflictCount,
      },
      companyProfiles: { mode: "skip", archivedCount: archivedProfiles.length },
    },
    warnings: relevantInstrumentWarnings,
  };
  return { publicPlan, revisions, canonical: { watchLists, alerts, trades, tradePlans, portableNotes } };
}
