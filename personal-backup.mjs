import { emptyTradePlans } from "./trade-plan-policy.mjs";
import { MAX_TRADE_RECORDS, normalizeTradesPayload } from "./trade-ledger.mjs";
import { SECURITY_CODE_PATTERN, cleanCode } from "./quote-quality.mjs";
import { cloneJson } from "./verification-metrics.mjs";
import { stableJson } from "./stable-json.mjs";
import { createHash } from "node:crypto";
import { currentPersonalRevisions } from "./data-revisions.mjs";

// ===== 個人資料可攜式備份／兩階段安全還原 =====
const PERSONAL_BACKUP_FORMAT = "stock1-personal-backup";
const PERSONAL_BACKUP_VERSION = 2;
const PERSONAL_BACKUP_MAX_BYTES = 16 * 1024 * 1024;
// HTTP body 還包含 { bundle, options } 包裝；檔案本身仍嚴格限制為 16 MiB。
export const PERSONAL_BACKUP_REQUEST_MAX_BYTES = PERSONAL_BACKUP_MAX_BYTES + (256 * 1024);
const PERSONAL_RESTORE_OPTIONS = Object.freeze({
  watchLists: "replace",
  alerts: "replace",
  trades: "replace",
  stockNotes: "merge",
  companyProfiles: "skip",
});
function personalBackupChecksum(bundle) {
  const { integrity: _integrity, ...unsigned } = bundle;
  return createHash("sha256").update(stableJson(unsigned), "utf8").digest("hex");
}

export function portableError(code, message, status = 422, details = undefined) {
  return Object.assign(new Error(message), { code, status, details });
}

export function countWatchListCodes(lists) {
  return Object.values(lists || {}).reduce((sum, codes) => sum + (Array.isArray(codes) ? codes.length : 0), 0);
}

export function normalizePortableNotes(input) {
  if (!Array.isArray(input)) throw portableError("BACKUP_FORMAT_INVALID", "sharedContributions.stockNotes 必須是陣列");
  const seen = new Set();
  return input.map((raw, index) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      throw portableError("BACKUP_FORMAT_INVALID", `第 ${index + 1} 則共享備註格式不正確`);
    }
    const rawId = String(raw.id || "").trim();
    const id = rawId;
    const code = cleanCode(raw.code);
    const text = String(raw.text || "").trim();
    const createdAt = String(raw.createdAt || "");
    if (!id || id.length > 64 || !/^[0-9A-Za-z_.-]+$/.test(id)
      || !SECURITY_CODE_PATTERN.test(code) || code !== String(raw.code || "").trim()
      || !text || text !== String(raw.text || "") || text.length > 500
      || !Number.isFinite(Date.parse(createdAt))) {
      throw portableError("BACKUP_FORMAT_INVALID", `第 ${index + 1} 則共享備註內容不正確`);
    }
    if (seen.has(id)) throw portableError("BACKUP_FORMAT_INVALID", `共享備註 id 重複：${id}`);
    seen.add(id);
    return { id, code, text, createdAt };
  });
}

export function normalizePortableCompanyProfiles(input) {
  if (!Array.isArray(input)) throw portableError("BACKUP_FORMAT_INVALID", "sharedContributions.companyProfiles 必須是陣列");
  return input.map((raw, index) => {
    const code = cleanCode(raw?.code);
    const summary = String(raw?.summary || "").trim();
    const updatedAt = String(raw?.updatedAt || "");
    if (!code || !summary || summary.length > 800 || !Number.isFinite(Date.parse(updatedAt))) {
      throw portableError("BACKUP_FORMAT_INVALID", `第 ${index + 1} 則公司簡介封存內容不正確`);
    }
    return { code, summary, updatedAt };
  });
}

export function validateRestoreOptions(options) {
  if (!options || typeof options !== "object" || Array.isArray(options)) {
    throw portableError("BACKUP_OPTIONS_INVALID", "缺少還原模式");
  }
  for (const [key, expected] of Object.entries(PERSONAL_RESTORE_OPTIONS)) {
    if (options[key] !== expected) {
      throw portableError("BACKUP_OPTIONS_INVALID", `不支援的 ${key} 還原模式`);
    }
  }
  return { ...PERSONAL_RESTORE_OPTIONS };
}

export function validatePersonalBackupEnvelope(bundle) {
  if (!bundle || typeof bundle !== "object" || Array.isArray(bundle) || bundle.format !== PERSONAL_BACKUP_FORMAT) {
    throw portableError("BACKUP_FORMAT_INVALID", "這不是有效的 Stock1 個人備份檔");
  }
  if (![1, PERSONAL_BACKUP_VERSION].includes(bundle.formatVersion)) {
    throw portableError("BACKUP_VERSION_UNSUPPORTED", "此備份版本尚未支援，請使用相容版本的 Stock1");
  }
  if (!bundle.data || typeof bundle.data !== "object" || Array.isArray(bundle.data)
    || !bundle.sharedContributions || typeof bundle.sharedContributions !== "object") {
    throw portableError("BACKUP_FORMAT_INVALID", "備份檔缺少必要資料區段");
  }
  if (Buffer.byteLength(JSON.stringify(bundle), "utf8") > PERSONAL_BACKUP_MAX_BYTES) {
    throw portableError("BACKUP_TOO_LARGE", "備份檔超過 16 MB 上限", 413);
  }
  const hash = String(bundle.integrity?.contentHash || "").toLowerCase();
  if (bundle.integrity?.algorithm !== "sha256" || !/^[a-f0-9]{64}$/.test(hash)) {
    throw portableError("BACKUP_FORMAT_INVALID", "備份檔缺少有效的完整性資訊");
  }
  if (hash !== personalBackupChecksum(bundle)) {
    throw portableError("BACKUP_CHECKSUM_MISMATCH", "備份檔內容已變更或損壞，無法安全還原");
  }
}

export function buildPersonalBackup(db, user, { appVersion, normalizeWatchListsPayload, normalizeAlertsPayload }) {
  const trades = normalizeTradesPayload(db.trades?.[user.id]);
  const stockNotes = Object.values(db.stockNotes || {})
    .flat()
    .filter((note) => note?.userId === user.id)
    .map(({ id, code, text, createdAt }) => ({ id, code, text, createdAt }))
    .sort((a, b) => `${a.code}\u0000${a.createdAt}\u0000${a.id}`.localeCompare(`${b.code}\u0000${b.createdAt}\u0000${b.id}`));
  const companyProfiles = Object.values(db.companyProfiles || {})
    .filter((profile) => profile?.updatedBy === user.id)
    .map(({ code, summary, updatedAt }) => ({ code, summary, updatedAt }))
    .sort((a, b) => a.code.localeCompare(b.code));
  const bundle = {
    format: PERSONAL_BACKUP_FORMAT,
    formatVersion: PERSONAL_BACKUP_VERSION,
    appVersion,
    exportedAt: new Date().toISOString(),
    sourceAccount: {
      username: user.username,
      displayName: user.displayName || user.username,
    },
    sourceRevisions: currentPersonalRevisions(db, user.id),
    data: {
      watchLists: cloneJson(normalizeWatchListsPayload(db.watchLists?.[user.id])),
      alerts: cloneJson(normalizeAlertsPayload(db.priceAlerts?.[user.id])),
      trades: cloneJson(trades),
      tradePlans: cloneJson(db.tradePlans?.[user.id] || emptyTradePlans()),
    },
    sharedContributions: { stockNotes, companyProfiles },
  };
  bundle.integrity = { algorithm: "sha256", contentHash: personalBackupChecksum(bundle) };
  return bundle;
}

export function validatePortableQuarantine(value) {
  if (!Array.isArray(value)) throw portableError("BACKUP_FORMAT_INVALID", "交易隔離區必須是陣列");
  if (value.length > MAX_TRADE_RECORDS) throw portableError("BACKUP_CAPACITY_EXCEEDED", "交易隔離區超過容量上限");
  value.forEach((item, index) => {
    const reasons = item?.reasons;
    let recordSize;
    try {
      recordSize = Buffer.byteLength(JSON.stringify(item?.record ?? item), "utf8");
    } catch {
      recordSize = Infinity;
    }
    if (!item || typeof item !== "object" || Array.isArray(item)
      || !Number.isInteger(item.index) || item.index < 0
      || !Array.isArray(reasons) || reasons.length < 1 || reasons.length > 12
      || reasons.some((reason) => typeof reason !== "string" || !reason.trim() || reason.length > 120)
      || recordSize > 8_000) {
      throw portableError("BACKUP_FORMAT_INVALID", `第 ${index + 1} 筆交易隔離資料不正確`);
    }
  });
}
