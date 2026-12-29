import { createFundamentals, rocYearMonthToIso } from "./fundamentals.mjs";
import {
  createMarketRisk, twseNoticeRowsOrNull, SURVEILLANCE_RANK, attentionEntry,
  consecutiveListDays, attentionInfoFromEntry, classifySurveillance, parseDispositionPeriod
} from "./market-risk.mjs";
import {
  createSurveillanceBoard, latestUpstreamDate, parseDispositionInterval,
  SURVEILLANCE_HISTORY_FIELDS, mergeSurveillanceDaySnapshot, lookupStockSurveillance
} from "./surveillance-board.mjs";
import {
  createChipSignals, parseDayTradeStatsPayload, CHIP_THRESHOLDS, dividendAheadFor, buildChipTags
} from "./chip-signals.mjs";
import { createInstitutional, normalizeTwseInstitutionalRow, normalizeTpexInstitutionalRow } from "./institutional-flows.mjs";
import { createMargin, normalizeTwseMarginRow } from "./margin-trading.mjs";
import {
  createTradingCalendar, buildStockMarketCalendarStatus, holidayCalendarCoversYear,
  isScheduledTradingDate, previousScheduledTradingDate
} from "./trading-calendar.mjs";
import {
  createMarketHistory, parseYahooSplitFactors, normalizeYahooHistoryRows, TAIEX_HISTORY_URL,
  parseTaiexMonthlyPayload, taiexRegime, taiexPeriodBenchmark
} from "./market-history.mjs";
import {
  createCorporateActions, CORPORATE_ACTION_RESULT_URL, CORPORATE_ACTION_RESULT_MAX_MONTHS,
  CORPORATE_ACTION_RESULT_FALLBACK_MONTHS, normalizeCorporateActionResultRows,
  corporateActionResultMonthUsable, corporateActionResultPayloadRows, twseHoldingCoverage,
  parseTpexHoldingActions
} from "./corporate-actions.mjs";
import {
  DIVIDEND_RATIO_MAX_PLAUSIBLE,
  DIVIDEND_HISTORY_MAX_EVENTS_PER_CODE, normalizeDividendMarketRows
} from "./dividend-schedule.mjs";
import { fetchJson, withPromiseTimeout } from "./upstream-json.mjs";
import { mapLimit, singleFlight } from "./request-scheduler.mjs";
import { loadWithLastGood } from "./market-cache.mjs";
import {
  createAccountService, SEEDED_ADMIN_PASSWORD, PASSWORD_SOURCE_SEEDED, PASSWORD_SOURCE_USER,
  passwordSourceOf, usesSeededPassword, hashPassword, verifyPassword, sanitizeUser,
  isValidUsername
} from "./account-auth.mjs";
import { createSessionService, MAX_SESSIONS_PER_USER, hashToken, parseCookies } from "./auth-sessions.mjs";
import { authorizeRoute, canManageNote, requireCurrentMutationAuth } from "./access-policy.mjs";
import { createLoginLimits, ADDRESS_FAIL_LIMIT, LOGIN_FAIL_WINDOW_MS, LOGIN_FAILURE_MAX_ENTRIES } from "./login-limits.mjs";
import { getDataRev, bumpDataRev, bumpSharedRev, currentPersonalRevisions } from "./data-revisions.mjs";
import { PERSONAL_BACKUP_REQUEST_MAX_BYTES, portableError, buildPersonalBackup } from "./personal-backup.mjs";
import { createPersonalRestore } from "./personal-restore.mjs";
import { emptyTradePlans } from "./trade-plan-policy.mjs";
import { buildTradePlanLinkEvidence } from "./trade-review.mjs";
import { resolveTradePlanSource, canonicalizeTradePlans, validatePortableTradePlans } from "./trade-plans.mjs";
import {
  computeTradeFee, computeTradeTax, normalizeTradeInstrumentType,
  hasTrustedOfficialInstrumentProvenance, computeTradeTaxRule
} from "./trade-costs.mjs";
import {
  TRADE_SCHEMA_VERSION, MAX_TRADE_RECORDS, TRADE_CORPORATE_ACTION_SIDE, corporateActionErrors,
  validateTradesMutationInput, normalizeReviewReasons, normalizeTradesPayload,
  migrateTradesPayloadToV2, sharesHeldBeforeExDate, tradeMoneyEstimateFingerprint,
  canonicalizeTradeMoneyProvenance
} from "./trade-ledger.mjs";
import {
  buildPortfolio, DIVIDEND_TAX_RULES, estimateDividendTax, buildPersonalScorecard,
  buildSettlementSchedule
} from "./portfolio-accounting.mjs";
import {
  average, normalizeAnalysisPeriod, getWeekKey, aggregateHistoryByPeriod, addPreviousClose,
  emaSeries, movingAverageSeries, computeMacd, findSwingPoints, buildTrendLine, buildFibonacci,
  buildTechnicalSignals, averageTrueRange, buildAdjustedPeriodRows as preparePeriods, stockLimitUpPrice,
  isLimitUpLockedBar
} from "./technical-analysis.mjs";
import {
  computeMetrics, scoreStrong, scoreDanger, scoreReversal, buildRiskTags, buildReasons,
  evaluateGroups, summarizeRecentBacktest, buildPick, preselectQuotes, groupPicks,
  nextDayPerformance
} from "./overnight-strategy.mjs";
import {
  corporateActionGapRatio, plausibleShareFactor, officialCorporateActionRatio,
  createAdjustmentResolver, applyPriceAdjustments
} from "./price-adjustments.mjs";
import {
  computeSwingFeatures as prepareSwingFeatures, SWING_MIN_SCAN_COVERAGE, SWING_SCENARIOS, classifySwingScenario,
  buildSwingPlan, scoreSwing, buildSwingPick, preselectSwingQuotes, evaluateSwingCandidate,
  rankSwingPicks
} from "./swing-strategy.mjs";
import { SECURITY_CODE_PATTERN, cleanCode, parseNumber, pct, isOrdinaryStock, applyCorporateActionQuoteBaseline as correctQuoteBaseline, normalizeDailyTwse, normalizeDailyTpex, normalizeMisQuote, formatFubonTime, normalizeFubonQuote } from "./quote-quality.mjs";
import { createMisFeed } from "./mis-feed.mjs";
import { createQuoteProviders } from "./quote-providers.mjs";
import { createForwardVerification } from "./forward-verification.mjs";
import {
  isValidCompactCalendarDate, unique, compactDaysDiff, nextScheduledTradingDate,
  CALENDAR_EVIDENCE_POLICY_VERSION, officialCalendarCoversInterval, officialSourceDate,
  officialSessionCandidates, resolveNextTradingDate,
} from "./verification-calendar.mjs";
import {
  VERIFY_ROUND_TRIP_COST_PCT, VERIFY_COST_NOTE, netReturnPct,
  applyCostScenario, calculateNetR, cloneJson, OVERNIGHT_MIN_DAYS, tQuantile975, dayClusterCi,
  summarizeFiniteMetric, classifyCohort, openEntryReturnOf, dedupeRowsByCode, openEntryNetSummary,
  overnightMetricCoverage, aggregateOvernightRecords, calculateHoldingOutcome, holdingOutcomeCoverage,
  modelHoldingOutcome, REGIME_NEAR_MA60_BAND, regimeBucket, regimeStamp, roundTo, stockLimitDownPrice,
  isLimitDownLockedBar, stockTickSize, roundToStockTick, median,
} from "./verification-metrics.mjs";
import { createBrokerCredentials } from "./broker-credentials.mjs";
import { createBrokerClients } from "./broker-clients.mjs";
import { createBrokerFeed } from "./broker-feed.mjs";
import { createServer } from "node:http";
import { execFileSync } from "node:child_process";
import './portfolio-risk.js';
import {
  prepareCompletedBenchmark, readCaptureCandidates, hasCaptureCandidates, readPublicationSignals,
  writePublicationSignals, publicationSignalCount, unpackPublicationView,
} from "./verification-evidence.mjs";
import {
  rocYearToWestern, westernYearToRoc, formatDate, toTaipeiCompactDate, toCompactDate,
  compactToIsoDate, compactToSlashDate, compactToRocSlashDate, addMonthsCompact, addDaysCompact,
  compactMonthsBefore,
} from "./date-utils.mjs";
import { setBoundedDateCache, getFreshTtlCacheEntry } from './cache-utils.mjs';
import { stableJson } from './stable-json.mjs';
import {
  OVERNIGHT_FORMULA_VERSION, SWING_FORMULA_VERSION, overnightSnapshotFormulaVersion,
  verificationIdentity, verificationModelKey, priceVerificationIdentity, currentVerificationIdentity,
  isHoldingIdentity, knownPriceCost, canonicalVerificationScope, verificationPublicationKey,
  verificationInputContent,
} from "./verification-policy.mjs";
const { calculatePortfolioPlanRisk, calculateNewPositionSize } = globalThis.Stock1Risk;
import { createWriterLease } from "./writer-lease.mjs";
import { createPersistence } from "./persistence.mjs";
import { lstat, readFile, copyFile } from "node:fs/promises";
import { appendFileSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync } from "node:fs";
import { format as formatLogArgs } from "node:util";
import { createRequire } from "node:module";
import { networkInterfaces } from "node:os";
import { extname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import {
  createHash,
  randomBytes,
} from "node:crypto";

const root = fileURLToPath(new URL(".", import.meta.url));
const instanceId = randomBytes(16).toString("hex");
const require = createRequire(import.meta.url);
const appVersion = String(require("./package.json")?.version || "0.0.0");
const port = Number(process.env.PORT || 5174);
const host = process.env.HOST || (process.env.NODE_ENV === "production" ? "0.0.0.0" : "127.0.0.1");
const dataDir = process.env.DATA_DIR || join(root, ".data");
const dbPath = process.env.DB_PATH || join(dataDir, "stock1-db.json");
const sessionMaxAgeMs = Number(process.env.SESSION_MAX_AGE_MS || 1000 * 60 * 60 * 24 * 14);
// REQUIRE_LOGIN=on（對外部署用）：除了健康探針與登入本身，所有 /api 都要有登入狀態，未登入連唯讀行情也不給。
// 本機／LAN 預設 off：看盤不必登入，登入只影響自選股同步與券商設定。
const requireLoginMode = /^(1|on|true|yes)$/i.test(String(process.env.REQUIRE_LOGIN || "").trim());
const unsafeExampleSecrets = new Set([
  "replace-with-a-strong-password",
  "replace-with-a-long-random-secret",
]);
const configuredAdminPassword = String(process.env.ADMIN_PASSWORD || "");
const configuredAppSecret = String(process.env.APP_SECRET || process.env.ENCRYPTION_KEY || "");
const usingDefaultAdminPassword = !configuredAdminPassword || unsafeExampleSecrets.has(configuredAdminPassword);
const usingDefaultAppSecret = !configuredAppSecret || unsafeExampleSecrets.has(configuredAppSecret);
const appSecret = usingDefaultAppSecret ? "stock1-local-development-secret" : configuredAppSecret;
let lifecycleStatus = "idle";
let serverStartedAt = "";
let startPromise = null;
let shutdownPromise = null;
let shutdownRequested = false;
let serverCloseCleanupPromise = null;
let activeServerClosePromise = null;
let resolveActiveServerClose = null;

function isLoopbackHost(value) {
  let normalized = String(value || "").trim().toLowerCase();
  if (normalized.startsWith("[") && normalized.endsWith("]")) normalized = normalized.slice(1, -1);
  return normalized === "127.0.0.1" || normalized === "::1" || normalized === "localhost";
}

// ---- Host 白名單（DNS rebinding 防線）----
// 瀏覽器裡任何網頁都能把自己的網域指到 127.0.0.1，再對本機伺服器發 same-origin 請求；
// 那時 Origin 與 Host 都是攻擊者的網域，舊寫法的 requestPublicOrigin 拿 Host 當「預期來源」
// 反而讓 CSRF 檢查通過。唯一分得出「這是不是使用者自己打開的位址」的線索就是 Host header：
// 不在白名單一律 421（Misdirected Request），API 與靜態都套，而且要在 OPTIONS 之前。
// 白名單＝loopback、PUBLIC_ORIGIN 的 host、ALLOWED_HOSTS 環境變數，以及非 loopback listen
// （start:lan）時由 startServer 列舉的本機介面位址。port 刻意不比對（同一台機器可能換 port）。
// TRUST_PROXY：off（預設）｜on｜cloudflare。on 才採信 x-forwarded-*，且一律取「最右邊第 TRUST_PROXY_HOPS 段」——
// 代理是附加不是取代，最左段由客戶端自填；cloudflare 模式優先 cf-connecting-ip。
const trustProxyMode = (() => {
  const raw = String(process.env.TRUST_PROXY || "").trim().toLowerCase();
  if (raw === "cloudflare") return "cloudflare";
  return ["1", "true", "yes", "on"].includes(raw) ? "on" : "off";
})();
const trustProxy = trustProxyMode !== "off";
const trustProxyHops = Math.max(1, Math.floor(Number(process.env.TRUST_PROXY_HOPS) || 1));

// 逗號清單取「從右數第 hops 段」；清單比跳點數短就取最左（能拿到的最外層）。
function forwardedListValue(headerValue, hops = trustProxyHops) {
  const parts = String(headerValue || "").split(",").map((part) => part.trim()).filter(Boolean);
  if (!parts.length) return "";
  return parts[Math.max(0, parts.length - Math.max(1, hops))];
}

function forwardedClientAddress(headers, socketAddress, { mode = trustProxyMode, hops = trustProxyHops } = {}) {
  if (mode === "off") return String(socketAddress || "");
  if (mode === "cloudflare") {
    const cf = String(headers?.["cf-connecting-ip"] || "").trim();
    if (cf) return cf;
  }
  return forwardedListValue(headers?.["x-forwarded-for"], hops) || String(socketAddress || "");
}
const runtimeAllowedHosts = new Set();

function hostnameOfHeader(value) {
  let text = String(value || "").trim().toLowerCase();
  if (!text) return "";
  if (text.startsWith("[")) {
    const end = text.indexOf("]");
    return end > 0 ? text.slice(1, end) : "";
  }
  const colon = text.indexOf(":");
  if (colon >= 0 && text.indexOf(":", colon + 1) === -1) text = text.slice(0, colon);
  return text;
}

const configuredAllowedHosts = new Set(
  String(process.env.ALLOWED_HOSTS || "")
    .split(",")
    .map((item) => hostnameOfHeader(item))
    .filter(Boolean),
);

function isAllowedHost(hostHeader) {
  const name = hostnameOfHeader(hostHeader);
  if (!name) return false;
  if (isLoopbackHost(name)) return true;
  if (configuredAllowedHosts.has(name)) return true;
  if (runtimeAllowedHosts.has(name)) return true;
  const publicOrigin = String(process.env.PUBLIC_ORIGIN || "").trim();
  if (publicOrigin) {
    try {
      if (new URL(publicOrigin).hostname.toLowerCase() === name) return true;
    } catch {
      // 無效的 PUBLIC_ORIGIN 由 validateStartupSecurity 擋在啟動時。
    }
  }
  return false;
}

// 登入限流的第二層鍵。只有明確放在反向代理後面（TRUST_PROXY=on|cloudflare）才信 x-forwarded-for，
// 否則任何人都能靠自填 header 換一個「來源」繞過計次；採信時也只取最右可信跳點（見 forwardedClientAddress）。
function clientAddressOf(request) {
  return forwardedClientAddress(request.headers, request.socket?.remoteAddress);
}

// 對外啟動的判準：production、綁非 loopback 位址，或設了 PUBLIC_ORIGIN。
// 環境變數（validateStartupSecurity）與資料庫帳號（assertNoSeededPassword）兩道檢查共用。
function isExposedStart(listenHost) {
  return process.env.NODE_ENV === "production"
    || !isLoopbackHost(listenHost)
    || Boolean(String(process.env.PUBLIC_ORIGIN || "").trim());
}

// ADMIN_PASSWORD 只在空資料庫建立 admin 時生效，所以環境變數合格不代表既有帳號已換掉預設密碼。
// 這一道要等 loadDb 之後、listen 之前，直接看資料庫裡的帳號；純本機啟動不擋，只在 ready 後印警告。
function assertNoSeededPassword(listenHost) {
  if (!isExposedStart(listenHost)) return;
  // 舊版會把手動設的 admin1234 標成 user-set，所以除了標記也直接核對密碼。
  const seededAccounts = dbCache.users.filter((user) => usesSeededPassword(user)
    || verifyPassword(SEEDED_ADMIN_PASSWORD, user.passwordHash));
  if (!seededAccounts.length) return;
  throw new Error(
    `[Stock1] 帳號「${seededAccounts.map((item) => item.username).join("、")}」仍在使用 README 公開寫著的預設密碼，不能對外啟動。`
    + "請先在自己的電腦用 npm start 啟動（HOST 用 127.0.0.1、PUBLIC_ORIGIN 留空、NODE_ENV 不要設 production），"
    + "登入後到「更多 → 帳號管理」改密碼，再對外啟動。"
    + "只改 ADMIN_PASSWORD 不會換掉既有帳號的密碼。伺服器已拒絕啟動。",
  );
}

function validateStartupSecurity(listenHost) {
  if (!isExposedStart(listenHost)) return;
  const production = process.env.NODE_ENV === "production";
  const publicOrigin = String(process.env.PUBLIC_ORIGIN || "").trim();

  const problems = [];
  if (configuredAdminPassword.length < 12 || unsafeExampleSecrets.has(configuredAdminPassword)) {
    problems.push("ADMIN_PASSWORD 至少需要 12 個字元且不可沿用範例值");
  }
  if (configuredAppSecret.length < 32 || unsafeExampleSecrets.has(configuredAppSecret)) {
    problems.push("APP_SECRET 至少需要 32 個字元且不可沿用範例值");
  }
  if (publicOrigin) {
    try {
      const parsed = new URL(publicOrigin);
      if (!["http:", "https:"].includes(parsed.protocol) || parsed.origin === "null") throw new Error("invalid origin");
    } catch {
      problems.push("PUBLIC_ORIGIN 必須是有效的 http/https 網址");
    }
  }
  if (problems.length) {
    const context = production ? "production " : "對外啟動 ";
    throw new Error(`[Stock1] ${context}安全設定不足：${problems.join("；")}。伺服器已拒絕啟動。`);
  }
  // 對外部署（production 或設了 PUBLIC_ORIGIN）而沒開 REQUIRE_LOGIN：不是錯，但要講清楚——
  // 訊號、成績單與所有唯讀行情端點會攤給任何人看，而且每個訪客都能讓伺服器替他打上游。
  if ((production || publicOrigin) && !requireLoginMode) {
    console.warn("[Stock1] REQUIRE_LOGIN 未開：對外可達時，唯讀行情與成績單免登入可讀、訪客可觸發上游請求。對外部署建議設 REQUIRE_LOGIN=on。");
  }
}

// API 未帶 codes 參數時的示範代碼組（權值股＋ETF），正常使用下前端都會帶明確代碼。
const defaultCodes = ["2330", "0050", "2317", "2454", "2603", "2882"];

const securityHeaders = {
  "content-security-policy": [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "style-src-attr 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "manifest-src 'self'",
    "worker-src 'self'",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; "),
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
  "cross-origin-opener-policy": "same-origin",
  "cross-origin-resource-policy": "same-origin",
  "x-frame-options": "DENY",
  "x-content-type-options": "nosniff",
  "referrer-policy": "same-origin",
};

// 刻意沒有任何 access-control-allow-*：這個 API 只給同源前端用，不開 CORS。
// 以前帶著 allow-methods／allow-headers 卻沒有 allow-origin，是「看起來開了一半」的殘件。
const jsonHeaders = {
  ...securityHeaders,
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
};

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
};

// 靜態面只需要這些 app shell 檔案。明確 allowlist，避免把 server.mjs、package.json、tests
// 或未來新增的內部檔案意外當成公開下載。
const publicStaticFiles = new Map([
  ["/", "index.html"],
  ["/index.html", "index.html"],
  ["/app.js", "app.js"],
  ["/portfolio-risk.js", "portfolio-risk.js"],
  ["/quote-alert-core.js", "quote-alert-core.js"],
  ["/quote-renderer.js", "quote-renderer.js"],
  ["/styles.css", "styles.css"],
  ["/lucide.min.js", "lucide.min.js"],
  ["/sw.js", "sw.js"],
  ["/manifest.json", "manifest.json"],
  ["/icon.svg", "icon.svg"],
  ["/fonts/IBMPlexMono-Medium-Latin1.woff2", "fonts/IBMPlexMono-Medium-Latin1.woff2"],
  ["/fonts/IBMPlexMono-SemiBold-Latin1.woff2", "fonts/IBMPlexMono-SemiBold-Latin1.woff2"],
  ["/fonts/IBMPlexMono-Bold-Latin1.woff2", "fonts/IBMPlexMono-Bold-Latin1.woff2"],
]);

const REFERENCE_TTL_MS = 5 * 60 * 1000;
const REFERENCE_RETRY_MS = 30 * 1000;
const referenceMarketCache = {
  twse: { value: null, expiresAt: 0, retryAt: 0, lastError: "", inFlight: null },
  tpex: { value: null, expiresAt: 0, retryAt: 0, lastError: "", inFlight: null },
};
let referenceCache = { expiresAt: 0, value: null };
let referenceInFlight = null;

let marketCache = {
  expiresAt: 0,
  value: null,
  inFlight: null,
};

const { getTradingCalendarEvidence, cachedHolidayRows } = createTradingCalendar();
const {
  fetchStockHistoryMonth, fetchYahooHistory, getStockHistory, getTaiexHistory, getCurrentRegime,
  resetHistoryCacheForTest
} = createMarketHistory();
const {
  corporateActionHistoryForCode, corporateActionResultMonthState, twseHoldingDateCovered,
  loadCorporateActionResultMonth, ensureCorporateActionResults,
  corporateActionResultMonthCovered, corporateActionResultFor, corporateActionResultRatio,
  holdingActionEvidence, getTpexHoldingActionMonth
} = createCorporateActions({
  currentHistory: () => currentHistory(), loadFundamentalsHistory: () => loadFundamentalsHistory(),
  saveFundamentalsHistory: () => saveFundamentalsHistory(),
});
const overnightCache = new Map();
const overnightInFlight = new Map();
const backtestCache = new Map();
const backtestInFlight = new Map();
const OVERNIGHT_CACHE_MAX_ENTRIES = 32;
const BACKTEST_CACHE_MAX_ENTRIES = 8;
const BACKTEST_CACHE_TTL_MS = 5 * 60 * 1000;
const SWING_CACHE_MAX_ENTRIES = 16; // UI共用1個canonical key，預留近期交易日與研究scope。
const swingCache = new Map();
const swingScanInFlight = new Map();
const SWING_FORCE_REFRESH_COOLDOWN_MS = 5 * 60 * 1000;
let lastSwingForceRefreshAt = 0;

let verifyHistoryCache = {
  expiresAt: 0,
  value: null,
};

const COMPANY_DIRECTORY_TTL_MS = 24 * 60 * 60 * 1000;
const COMPANY_DIRECTORY_RETRY_MS = 5 * 60 * 1000;
const companyDirectoryMarketCache = {
  twse: { value: null, expiresAt: 0, retryAt: 0, lastError: "", inFlight: null },
  tpex: { value: null, expiresAt: 0, retryAt: 0, lastError: "", inFlight: null },
};
let companyDirectoryCache = { expiresAt: 0, value: null };
let companyDirectoryInFlight = null;

// ETF 官方商品主檔的更新頻率遠低於行情；逐市場保留 last-good，避免其中一站
// 暫時故障時，把「查不到」誤當成「不是 ETF」。
const PRODUCT_DIRECTORY_TTL_MS = 24 * 60 * 60 * 1000;
const PRODUCT_DIRECTORY_RETRY_MS = 5 * 60 * 1000;
const productDirectoryMarketCache = {
  twse: { value: null, expiresAt: 0, retryAt: 0, lastError: "", inFlight: null },
  tpex: { value: null, expiresAt: 0, retryAt: 0, lastError: "", inFlight: null },
};
let productDirectoryCache = { expiresAt: 0, value: null };
let productDirectoryInFlight = null;

// 上市/上櫃共用的產業別數字代碼 → 中文名稱。官方 t187ap03_L 的「產業別」與
// 上櫃 mopsfin_t187ap03_O 的 SecuritiesIndustryCode 都是這套編碼（例：01=水泥、33=農業科技）。
const INDUSTRY_NAMES = {
  "01": "水泥工業", "02": "食品工業", "03": "塑膠工業", "04": "紡織纖維", "05": "電機機械",
  "06": "電器電纜", "08": "玻璃陶瓷", "09": "造紙工業", "10": "鋼鐵工業", "11": "橡膠工業",
  "12": "汽車工業", "14": "建材營造", "15": "航運業", "16": "觀光餐旅", "17": "金融保險業",
  "18": "貿易百貨", "19": "綜合", "20": "其他業", "21": "化學工業", "22": "生技醫療業",
  "23": "油電燃氣業", "24": "半導體業", "25": "電腦及週邊設備業", "26": "光電業",
  "27": "通信網路業", "28": "電子零組件業", "29": "電子通路業", "30": "資訊服務業",
  "31": "其他電子業", "32": "文化創意業", "33": "農業科技業", "34": "電子商務",
  "35": "綠能環保", "36": "數位雲端", "37": "運動休閒", "38": "居家生活", "80": "管理股票",
};

function resolveIndustryName(code) {
  const key = String(code ?? "").trim();
  if (!key) return "";
  return INDUSTRY_NAMES[key] || INDUSTRY_NAMES[key.padStart(2, "0")] || key;
}

const dataSourceLabels = {
  official: "官方資料",
  broker: "券商資料",
};

function normalizeDataSource(value) {
  return value === "broker" ? "broker" : "official";
}

function textResponse(response, status, body, contentType = "text/plain; charset=utf-8") {
  response.writeHead(status, { ...securityHeaders, "content-type": contentType });
  response.end(body);
}

function jsonResponse(response, status, body) {
  response.writeHead(status, jsonHeaders);
  response.end(JSON.stringify(body));
}

function isSecureRequest(request) {
  const forwardedProto = trustProxy ? forwardedListValue(request.headers["x-forwarded-proto"]) : "";
  return forwardedProto === "https" || process.env.COOKIE_SECURE === "true";
}

const mutationMethods = new Set(["POST", "PUT", "PATCH", "DELETE"]);
// 走到這裡的請求都已通過 isAllowedHost（handler 入口就擋），所以由 Host 推導預期來源是安全的；
// x-forwarded-* 只在 TRUST_PROXY 時採信——否則任何人送 x-forwarded-proto: https 就能讓 cookie
// 被標 Secure、在 http 下被瀏覽器丟掉（自我阻斷）。
function requestPublicOrigin(request) {
  const configured = String(process.env.PUBLIC_ORIGIN || "").trim();
  if (configured) {
    try { return new URL(configured).origin; } catch { return ""; }
  }
  const forwardedProto = trustProxy ? forwardedListValue(request.headers["x-forwarded-proto"]) : "";
  const proto = forwardedProto || (request.socket?.encrypted ? "https" : "http");
  const forwardedHost = trustProxy ? forwardedListValue(request.headers["x-forwarded-host"]) : "";
  const requestHost = forwardedHost || String(request.headers.host || "").trim();
  if (!requestHost) return "";
  try { return new URL(`${proto}://${requestHost}`).origin; } catch { return ""; }
}

// Cookie 驗證的寫入 API 再加同源邊界。SameSite=Lax 能擋多數 cross-site 表單，
// 但同站不同 origin（子網域/不同 port）仍可能帶 cookie；有 Origin 時必須精確相同。
function rejectUnsafeMutation(request, response) {
  if (!mutationMethods.has(request.method || "")) return false;
  const fetchSite = String(request.headers["sec-fetch-site"] || "").toLowerCase();
  const origin = String(request.headers.origin || "").trim();
  const expectedOrigin = requestPublicOrigin(request);
  let originMismatch = fetchSite === "cross-site";
  if (origin) {
    try {
      originMismatch ||= !expectedOrigin || new URL(origin).origin !== expectedOrigin;
    } catch {
      originMismatch = true;
    }
  }
  if (originMismatch) {
    jsonResponse(response, 403, { ok: false, error: "拒絕跨來源的資料修改請求", code: "ORIGIN_FORBIDDEN" });
    return true;
  }
  const hasBody = Number(request.headers["content-length"] || 0) > 0 || Boolean(request.headers["transfer-encoding"]);
  if (hasBody && ["POST", "PUT", "PATCH"].includes(request.method || "")) {
    const contentType = String(request.headers["content-type"] || "").toLowerCase();
    if (!contentType.startsWith("application/json")) {
      jsonResponse(response, 415, { ok: false, error: "資料修改請求必須使用 application/json", code: "JSON_REQUIRED" });
      return true;
    }
  }
  return false;
}

function createEmptyDb() {
  return {
    version: 1,
    createdAt: new Date().toISOString(),
    users: [],
    sessions: [],
    watchLists: {},
    priceAlerts: {},
    trades: {},
    tradePlans: {},
    dataRevs: {},
    sharedRevs: {},
    brokerCredentials: {},
    stockNotes: {},
    companyProfiles: {},
    swingSnapshots: {},
    swingVerification: {},
  };
}

// 新帳號的起手清單：兩檔指標性標的當示範，其餘留白讓使用者自己建。
function defaultWatchListPayload() {
  return {
    1: ["2330", "0050"],
    2: [],
    3: [],
  };
}

const MAX_WATCHLIST_CODES_PER_LIST = 100;
const MAX_PRICE_ALERTS = 50;

function normalizeWatchListsPayload(input) {
  const source = input && typeof input === "object" ? input : {};
  const normalized = {};
  for (const key of ["1", "2", "3"]) {
    const list = Array.isArray(source[key]) ? source[key] : [];
    normalized[key] = [...new Set(list.map(cleanCode).filter((code) => SECURITY_CODE_PATTERN.test(code)))];
  }
  return normalized;
}

// 到價提醒：每人一份、整包同步（比照 watchLists）。伺服器只負責存放與清洗，
// 觸價判斷在前端 10 秒報價輪詢裡做（頁面開著才提醒，本 App 沒有背景推播）。
// 紀錄由瀏覽器觀測。只保留有界的數字與時間，不接受任意來源文字。
function normalizeAlertHistory(input, op, target, cross) {
  if (!Array.isArray(input)) return [];
  const history = [];
  const iso = value => typeof value === "string" && value.length <= 40 && Number.isFinite(Date.parse(value))
    ? new Date(value).toISOString() : "";
  for (const e of input.slice(0, 10)) {
    const triggeredAt = iso(e?.triggeredAt);
    if (!triggeredAt) continue;
    if (e.price === undefined) {
      history.push({ triggeredAt }); // 舊提醒沒有報價證據
      continue;
    }
    const quotedAt = iso(e.quotedAt);
    const lag = Date.parse(triggeredAt) - Date.parse(quotedAt);
    if (!quotedAt || lag < 0 || lag > 120000 || !Number.isFinite(e.price) || e.price <= 0
      || !(op === "<=" ? e.price <= target : e.price >= target)
      || !["mis-z", "broker-last", "broker-stream", "realtime", "broker-realtime", "unknown"].includes(e.source)) continue;
    const record = { triggeredAt, price: e.price, quotedAt, source: e.source };
    if (cross) {
      const fromQuotedAt = iso(e.fromQuotedAt);
      const gap = Date.parse(quotedAt) - Date.parse(fromQuotedAt);
      if (!fromQuotedAt || gap <= 0 || gap > 60000 || !Number.isFinite(e.fromPrice) || e.fromPrice <= 0
        || !(op === "<=" ? e.fromPrice > target : e.fromPrice < target)) continue;
      Object.assign(record, { fromPrice: e.fromPrice, fromQuotedAt });
    }
    history.push(record);
  }
  return history;
}

function normalizeAlertsPayload(input) {
  const list = Array.isArray(input) ? input : [];
  const seen = new Set();
  const out = [];
  for (const raw of list) {
    if (!raw || typeof raw !== "object") continue;
    const code = cleanCode(raw.code);
    const op = raw.op === "<=" ? "<=" : ">=";
    const price = Number(raw.price);
    if (!SECURITY_CODE_PATTERN.test(code) || !Number.isFinite(price) || price <= 0) continue;
    const target = Math.round(price * 100) / 100;
    if (!Number.isFinite(target) || target <= 0) continue;
    const history = normalizeAlertHistory(raw.history, op, target, raw.cross === true);
    const id = String(raw.id || `${code}${op}${price}`).slice(0, 48);
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      code,
      op,
      price: target,
      note: String(raw.note || "").trim().slice(0, 60),
      active: raw.active !== false,
      createdAt: String(raw.createdAt || "").slice(0, 40),
      triggeredAt: String(raw.triggeredAt || "").slice(0, 40),
      ...(raw.cross === true ? { cross: true } : {}),
      ...(history.length ? { history } : {}),
    });
  }
  return out;
}

function capacityValidationError(message, details) {
  return {
    ok: false,
    code: "VALIDATION_ERROR",
    error: message,
    details,
  };
}

// D-22 補登入口：比對「官方公司行動歸檔」與「帳本已登錄的 corporateAction」，找出漏記的事件。
// 為什麼需要這個：報價層的 quote.dividend 只帶最近一筆**未來**事件，除權日一過就滾出視窗，
// 快速鈕因此只有一天的視窗期。漏記的後果不只是顯示假虧損，而是之後想賣掉含配股的股數會被
// 賣超檢查擋下。所以改由伺服器用本機歸檔回溯比對，讓使用者事後也補得回來。
// 只回報「使用者在該事件基準日之前確實持有」的檔位——沒持股就沒有配股可言。
async function findMissingCorporateActions(payload) {
  const records = Array.isArray(payload?.records) ? payload.records : [];
  if (!records.length) return [];
  await loadFundamentalsHistory();
  const logged = new Set(records
    .filter((record) => record.side === TRADE_CORPORATE_ACTION_SIDE)
    .map((record) => `${record.code}|${toCompactDate(record.tradeDate || record.date)}`));
  const sharesBefore = (code, exDate) => sharesHeldBeforeExDate(records, code, exDate);
  const missing = [];
  for (const code of new Set(records.map((record) => record.code))) {
    for (const action of corporateActionHistoryForCode(code)) {
      const exDate = toCompactDate(action.exDate);
      if (!exDate || logged.has(`${code}|${exDate}`)) continue;
      const stockRatio = Number(action.stockRatio) || 0;
      const subscriptionRatio = Number(action.subscriptionRatio) || 0;
      // 純現金股利不影響股數，不在這裡回報（它走既有的股利流程）。
      if (stockRatio <= 0 && subscriptionRatio <= 0) continue;
      const shares = sharesBefore(code, exDate);
      if (shares <= 0) continue;
      missing.push({
        code,
        exDate,
        stockRatio,
        subscriptionRatio,
        subscriptionPrice: Number(action.subscriptionPrice) || 0,
        sharesBefore: shares,
        bonusShares: Math.floor(shares * stockRatio),
        subscribedShares: Math.floor(shares * subscriptionRatio),
      });
    }
  }
  return missing.sort((a, b) => a.exDate.localeCompare(b.exDate)).slice(0, 20);
}

// 共享備註對外的形狀：拿掉內部 userId（免登入端點也回，會讓 LAN 上任何人枚舉到
// PATCH/DELETE /api/admin/users 要用的 u_xxxx），mine 僅表示作者；canManage 另表示本人或管理者的操作權。
function publicNotes(notes, auth) {
  const viewer = auth?.user || null;
  return (notes || []).map(({ userId, ...rest }) => ({
    ...rest,
    mine: Boolean(viewer) && userId === viewer.id,
    canManage: canManageNote(viewer, userId),
  }));
}

let dbCache = null;
let dbLoadPromise = null;
// 驗證引擎只查詢已取得的公司行動資料。讀取上游與提交草稿由服務負責。
const {
  migrateVerificationMetadata, sourceTimesFor, freezeVerificationCandidates, buildCaptureManifest,
  fixedBenchmarkSpec, benchmarkModelKey, benchmarkPeriod, buildFixedHorizonObservation,
  buildMatchedBenchmark, authoritativeBenchmarkCaptures, benchmarkMemoKey,
  summarizeVerificationBenchmarks, summarizeCaptureCoverage, recordCaptureGaps,
  compareVerificationAttempts, recordCaptureAttempt, summarizeVerificationPopulation,
  swingMetricCoverage, summarizeMatureVerification, stripDuplicatedPublicationEvidence,
  packStoredCaptureEvidence, publicSignalsView, publishVerification, observationIdentityFor,
  observationInputFingerprint, storedObservationFor, authoritativeOvernightSnapshots,
  selectSwingVerificationWindow, swingVerificationFillModel, recordSwingVerification,
  WIN_RATE_MIN_SAMPLES, SWING_VERIFY_MAX_DAYS, supportsSwingEvaluation, markUnsupportedSwingEvaluation,
  advanceSwingVerificationEntry, CORPORATE_ACTION_RATIO_TOLERANCE, applySwingCorporateAction,
  replaySwingVerificationHistory, SWING_VERIFY_STALLED_DAYS, isStalledVerificationEntry,
} = createForwardVerification({
  corporateActionHistoryForCode, twseHoldingDateCovered, corporateActionResultMonthCovered,
  corporateActionResultRatio, holdingActionEvidence,
  invalidateSwingVerifySummaryCache,
});

const dbBackupDir = join(dataDir, "backups");
const writerLease = createWriterLease({
  dataDir, dbPath, dbBackupDir, appVersion,
  serviceActive: () => startPromise || server.listening,
  onLeaseLost(resourceLabel, error) {
    lifecycleStatus = "failed";
    console.error(`[Stock1] ${resourceLabel} writer lease 意外失效，服務立即 fail-stop：`, error?.message || error);
    if (!process.env.STOCK1_SKIP_LISTEN) {
      // 任一 writer lease 遺失時，只有立刻終止才能保證不會與接手程序重疊寫入。
      process.exit(1);
    }
    void closeHttpServer().catch((closeError) => {
      console.error("[Stock1] lease 失效後停止 HTTP 失敗：", closeError?.message || closeError);
    });
  },
});
const {
  acquireDataDirLease, validateDbPathWithinDataDir, acquireDbPathLeases,
  acquireBackupSourceLease, releaseDataDirLease,
} = writerLease;

const persistence = createPersistence({ dataDir, dbPath, dbBackupDir, createEmptyDb, loadDb, canWrite: writerLease.canWrite });
const {
  saveDb, commitDbMutation, skipDbMutation, writeFileAtomic,
  SIDECAR_BACKUPS, coarsePersistenceErrorCode,
  resetDailyBackupThrottleForTest, getDbMutationEpochForTest,
} = persistence;

const backgroundTasks = new Map();

function mutationErrorResponse(response, error, fallbackStatus = 400) {
  if (error?.code === "PERSISTENCE_FAILED") {
    jsonResponse(response, 503, {
      ok: false,
      code: "PERSISTENCE_FAILED",
      error: "資料暫時無法安全儲存，請稍後再試。",
    });
    return;
  }
  jsonResponse(response, Number(error?.status) || fallbackStatus, {
    ok: false,
    ...(error?.code ? { code: error.code } : {}),
    error: error?.message || "資料處理失敗",
  });
}
function trackBackgroundTask(promise, label = "background task") {
  const task = Promise.resolve(promise);
  backgroundTasks.set(task, label);
  void task
    .catch((error) => console.warn(`[Stock1] ${label} 失敗：`, error?.message || error))
    .finally(() => backgroundTasks.delete(task));
  return task;
}

const MACHINE_EXPORT_FORMAT = "stock1-machine-export";
async function buildMachineExport() {
  const weakSecret = configuredAppSecret.length < 32 || usingDefaultAppSecret;
  const sources = [
    { file: "stock1-db.json", path: dbPath, required: true },
    { file: "fundamentals-cache.json", path: fundamentalsHistoryPath, required: false },
    { file: "surveillance-history.json", path: surveillanceHistoryPath, required: false },
  ];
  const files = [];
  let brokerCredentialsStripped = false;
  for (const source of sources) {
    let bytes;
    try {
      bytes = await readFile(source.path);
    } catch (error) {
      if (!source.required && error?.code === "ENOENT") continue;
      throw error;
    }
    let content = JSON.parse(bytes.toString("utf8"));
    if (!content || typeof content !== "object" || Array.isArray(content)) throw new Error(`${source.file} 不是 JSON 物件`);
    // 與 scripts/backup.mjs 同一條規則：弱／未設定 APP_SECRET 時券商憑證等同明文，不放進匯出。
    if (source.required && weakSecret && Object.hasOwn(content, "brokerCredentials")) {
      delete content.brokerCredentials;
      brokerCredentialsStripped = true;
      bytes = Buffer.from(JSON.stringify(content));
    }
    files.push({ file: source.file, format: "json", bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex"), content });
  }
  return {
    format: MACHINE_EXPORT_FORMAT, version: 1, createdAt: new Date().toISOString(),
    consistency: "live-committed", pendingWrites: pendingPersistenceCount(),
    brokerCredentialsStripped, instanceId, appVersion, files,
  };
}

function pendingPersistenceCount() {
  return persistence.pendingCount
    + backgroundTasks.size
    + pendingDividendWrites();
}

async function flushPersistence() {
  // 等待期間可能有背景工作再排入下一個 atomic write，因此以「快照→等待→重驗」收斂。
  const failures = [];
  const observed = new Set();
  for (let pass = 0; pass < 24; pass += 1) {
    const pending = [
      ...(dbLoadPromise ? [dbLoadPromise] : []),
      ...persistence.pendingWrites(),
      dividendWrites(),
      ...backgroundTasks.keys(),
    ];
    const results = await Promise.allSettled(pending);
    results.forEach((result, index) => {
      if (result.status === "rejected" && !observed.has(pending[index])) {
        observed.add(pending[index]);
        failures.push(result.reason);
      }
    });
    await Promise.resolve();
    if (pendingPersistenceCount() === 0) {
      if (failures.length) throw new AggregateError(failures, "一或多個持久化工作失敗");
      return;
    }
  }
  throw new AggregateError(failures, "持久化工作未能在安全關機前排空");
}

async function loadDbOnce() {
  const { db, recoveredFromCorruption } = await persistence.readDatabase();
  dbCache = db;
  dbCache.users ||= [];
  dbCache.sessions ||= [];
  dbCache.watchLists ||= {};
  dbCache.priceAlerts ||= {};
  dbCache.trades ||= {};
  dbCache.tradePlans ||= {};
  dbCache.dataRevs ||= {};
  dbCache.sharedRevs ||= {};
  dbCache.brokerCredentials ||= {};
  dbCache.stockNotes ||= {};
  dbCache.companyProfiles ||= {};
  dbCache.swingSnapshots ||= {};
  dbCache.swingVerification ||= {};

  const migratedVerification = migrateVerificationMetadata({ signalSnapshots: dbCache.signalSnapshots || [], swingVerification: dbCache.swingVerification });
  const verificationChanged = stableJson(migratedVerification) !== stableJson({ signalSnapshots: dbCache.signalSnapshots || [], swingVerification: dbCache.swingVerification });
  Object.assign(dbCache, migratedVerification);
  let changed = recoveredFromCorruption || verificationChanged;
  // 2026-09-12：發布紀錄裡與擷取清單重複的 260 列證據剝掉（每策略每天 177 KB、無讀取端）。
  if (stripDuplicatedPublicationEvidence(dbCache)) changed = true;
  // 2026-09-12：inline 的 outcomes 壓成 outcomesBlob（先剝重複再壓，剝除的比對走 readCaptureOutcomes 兩種格式都認）；
  // 2026-09-16 起同一步也壓 candidates 與發布紀錄的 signals。
  if (packStoredCaptureEvidence(dbCache)) changed = true;
  // 既有 DB 補標 passwordSource：這個欄位是 2026-07-31 才加的，在那之前建立的帳號沒有。
  // 唯一可靠的判準就是實際驗一次 hash——不能用 createdAt === updatedAt 這種啟發式，
  // 那只說明「沒改過任何欄位」，不代表密碼是哪一組。
  // 成本：pbkdf2 210,000 輪約 0.1 秒／帳號，而且**只有沒標記過的帳號才算**，
  // 算完就落盤，之後每次啟動都是 O(1) 的字串比對。
  for (const user of dbCache.users) {
    if (user.passwordSource === PASSWORD_SOURCE_SEEDED || user.passwordSource === PASSWORD_SOURCE_USER) continue;
    user.passwordSource = verifyPassword(SEEDED_ADMIN_PASSWORD, user.passwordHash)
      ? PASSWORD_SOURCE_SEEDED
      : PASSWORD_SOURCE_USER;
    // **刻意不動 updatedAt**：密碼沒有被改，只是把一個既有事實記下來。
    // 動了它會把「這個帳號從建立以來沒被改過」這個訊號抹掉。
    changed = true;
  }
  const migrationStamp = new Date().toISOString();
  for (const [userId, tradePayload] of Object.entries(dbCache.trades)) {
    if (!tradePayload || typeof tradePayload !== "object" || Array.isArray(tradePayload)) continue;
    const migrated = migrateTradesPayloadToV2(tradePayload, { migratedAt: migrationStamp });
    if (!migrated.changed) continue;
    dbCache.trades[userId] = migrated.payload;
    bumpDataRev(dbCache, userId, "trades");
    changed = true;
  }
  if (!dbCache.users.length) {
    const now = new Date().toISOString();
    const username = process.env.ADMIN_USERNAME || "admin";
    const password = usingDefaultAdminPassword ? SEEDED_ADMIN_PASSWORD : configuredAdminPassword;
    const admin = {
      id: `u_${randomBytes(8).toString("hex")}`,
      username,
      displayName: "管理者",
      role: "admin",
      passwordHash: hashPassword(password),
      // 是不是預設密碼：警告燈看這個欄位，對外啟動時另外會核對密碼本身。
      passwordSource: passwordSourceOf(password),
      createdAt: now,
      updatedAt: now,
    };
    dbCache.users.push(admin);
    dbCache.watchLists[admin.id] = defaultWatchListPayload();
    changed = true;
    console.warn(`[Stock1] Created initial admin user "${username}". Set ADMIN_PASSWORD before cloud deployment.`);
  }

  const nowTime = Date.now();
  const activeSessions = dbCache.sessions.filter((session) => new Date(session.expiresAt).getTime() > nowTime);
  if (activeSessions.length !== dbCache.sessions.length) {
    dbCache.sessions = activeSessions;
    changed = true;
  }

  if (changed) await saveDb(dbCache);
  return dbCache;
}

function loadDb() {
  if (dbLoadPromise) return dbLoadPromise;
  if (dbCache) return Promise.resolve(dbCache);
  dbLoadPromise = loadDbOnce()
    .catch((error) => {
      // 啟動遷移／初始 admin 落盤失敗時不能留下只活在 RAM 的 cache；下一次必須重讀並重試。
      dbCache = null;
      throw error;
    })
    .finally(() => {
      dbLoadPromise = null;
    });
  return dbLoadPromise;
}

async function readJsonBody(request, maxBytes = 128 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > maxBytes) throw new Error("Request body too large");
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString("utf8").trim();
  return text ? JSON.parse(text) : {};
}

// 路由用（auth 已解析）：沒登入 → 回 401 並回 false，呼叫端直接 `return true` 結束該路由。
function ensureAuthed(auth, response) {
  if (auth.user) return true;
  jsonResponse(response, 401, { ok: false, error: "需要先登入", code: "AUTH_REQUIRED" });
  return false;
}

// ===== 個人備份與復原身分確認=====
function portableErrorResponse(response, error) {
  jsonResponse(response, Number(error?.status) || 422, {
    ok: false,
    code: error?.code || "BACKUP_FORMAT_INVALID",
    error: error?.message || "備份檔格式不正確",
    ...(error?.details === undefined ? {} : { details: error.details }),
  });
}

const limits = createLoginLimits();
const {
  pruneLoginFailures, isLoginBlocked, recordLoginFailure, isAddressBlocked, recordAddressFailure,
  resetLoginFailuresForTest, getLoginFailureSnapshotForTest,
} = limits;
const { getAuthContext, createSession, setSessionCookie, clearSessionCookie, revokeSession } = createSessionService({
  loadDb, commitDbMutation, skipDbMutation, sessionMaxAgeMs, isSecureRequest,
});
const accounts = createAccountService({ loadDb, commitDbMutation, createSession, defaultWatchListPayload, limits });
const { reauthenticateRestore, recheckRestorePassword } = accounts;

const backupPolicy = { appVersion, normalizeWatchListsPayload, normalizeAlertsPayload };
const { buildPersonalRestorePreview, commitPersonalRestore, isBusy: isPersonalRestoreBusy } = createPersonalRestore({
  persistence, dbBackupDir, requireCurrentMutationAuth,
  reauthenticate: reauthenticateRestore, recheckPassword: recheckRestorePassword,
  previewPolicy: { ...backupPolicy, MAX_WATCHLIST_CODES_PER_LIST, MAX_PRICE_ALERTS, canonicalizeTradeInstrumentProvenance },
});

function rejectPersonalRestoreBusy(response) {
  if (!isPersonalRestoreBusy()) return false;
  jsonResponse(response, 409, {
    ok: false,
    code: "PERSONAL_RESTORE_IN_PROGRESS",
    error: "個人資料正在還原，請稍後再試。",
  });
  return true;
}

// PUT 前置檢查：rev 不符 → 回 409（帶目前 rev，客戶端重新 GET 後重試）並回 true 結束路由。
function rejectStaleRev(db, userId, key, inputRev, response) {
  const currentRev = getDataRev(db, userId, key);
  const clientRev = Number(inputRev) || 0;
  if (clientRev === currentRev) return false;
  jsonResponse(response, 409, {
    ok: false,
    code: "REV_CONFLICT",
    error: "資料已在其他視窗更新過，請先同步最新版再操作。",
    rev: currentRev,
  });
  return true;
}

const apiFailureOperations = new WeakMap();
// 路由用：統一的失敗回應（502=上游抓不到、4xx=客戶端問題）。
function apiFailure(response, status, error) {
  if (status === 500) {
    console.error('[Stock1] API 非預期錯誤', { operation: apiFailureOperations.get(response) || 'unclassified', code: coarsePersistenceErrorCode(error),
      type: ['Error','TypeError','RangeError','SyntaxError'].includes(error?.name) ? error.name : 'Error' });
    jsonResponse(response, 500, { ok: false, code: 'INTERNAL_ERROR', error: '服務暫時無法完成請求，請稍後重試；若持續發生，請查看伺服器診斷記錄。' });
    return;
  }
  jsonResponse(response, status, {
    ok: false,
    generatedAt: new Date().toISOString(),
    error: typeof error === "string" ? error : error.message,
  });
}

const MAX_REQUESTED_CODES = 100;
function parseRequestedCodes(value, fallback = defaultCodes, maxCodes = MAX_REQUESTED_CODES) {
  if (value === null || value === undefined || value === "") return [...fallback];
  const raw = Array.isArray(value) ? value : String(value).split(",");
  if (!raw.length || raw.length > maxCodes) {
    throw new Error(`股票代號一次最多 ${maxCodes} 檔`);
  }
  const normalized = raw.map((item) => String(item || "").trim().toUpperCase());
  if (normalized.some((code) => !SECURITY_CODE_PATTERN.test(code))) {
    throw new Error("股票代號格式不正確（限 4–6 碼英數字）");
  }
  const codes = [...new Set(normalized)];
  if (!codes.length) throw new Error("至少需要一個股票代號");
  return codes;
}

function parsePercentNumber(value) {
  if (value === undefined || value === null) return null;
  const text = String(value).replace(/[% ,]/g, "").trim();
  if (!text || text === "-" || text === "--") return null;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : null;
}

// 日期原語（rocYearToWestern／toCompactDate／addDaysCompact…）已搬到 ./date-utils.mjs，
// 由檔首 import 帶進來；本檔其餘位置的呼叫方式完全不變。

function parseHistoricalQueryDate(value, maxPastDays = 3660) {
  if (value === null || value === undefined || value === "") return "";
  const compact = toCompactDate(value);
  if (!/^\d{8}$/.test(compact)) throw new Error("日期格式不正確，請使用 YYYY-MM-DD");
  const year = Number(compact.slice(0, 4));
  const month = Number(compact.slice(4, 6));
  const day = Number(compact.slice(6, 8));
  const date = new Date(Date.UTC(year, month - 1, day));
  const valid = date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  const today = toTaipeiCompactDate();
  if (!valid || compact > today || compact < addDaysCompact(today, -maxPastDays)) {
    throw new Error(`日期必須是最近 ${Math.floor(maxPastDays / 365)} 年內、不晚於台北今日的有效日期`);
  }
  return compact;
}

function applyCorporateActionQuoteBaseline(quote) {
  return correctQuoteBaseline(quote, corporateActionResultFor);
}

// 上櫃除權息日：整批收盤的 Change 是中文「除息」／「除權」→ parseNumber 回 null → previousClose null →
// 兩個候選池的 Number.isFinite(previousClose) 把它濾掉（D-48 的新面向，2026-07-24 實測 6 檔上櫃事件那天
// 整批缺席；除息日常有填息強勢行情）。applyCorporateActionQuoteBaseline 只救上市的 "0.0000" 哨兵，
// 這裡用逐檔月歷史當日列的 exchangePreviousClose（上櫃逐檔的 close − change 就是官方參考價，實測 5/5）
// 補基準。走 fetchStockHistoryMonth 而不是 getStockHistory：後者會回頭呼叫 getReferenceData，
// 在 referenceInFlight 內會等到自己、死鎖。
const TPEX_BASELINE_MAX_CODES = 40;
// 某一天的官方參考價不會變，所以以 code:date 為鍵記一整天。以前只靠 historyCache（當月 5 分鐘），
// 與 REFERENCE_TTL_MS 同時到期，等於每 5 分鐘對同一批除權息股重抓一次逐檔月歷史。
const TPEX_BASELINE_BUDGET_MS = 8000;
const TPEX_BASELINE_CACHE_LIMIT = 512;
const tpexBaselineCache = new Map(); // "code:date" → { previousClose, expiresAt }
function rememberTpexBaseline(code, date, previousClose) {
  const key = `${code}:${date}`;
  tpexBaselineCache.delete(key);
  tpexBaselineCache.set(key, { previousClose, expiresAt: Date.now() + 24 * 60 * 60 * 1000 });
  while (tpexBaselineCache.size > TPEX_BASELINE_CACHE_LIMIT) tpexBaselineCache.delete(tpexBaselineCache.keys().next().value);
}
function cachedTpexBaseline(code, date) {
  const key = `${code}:${date}`;
  const hit = tpexBaselineCache.get(key);
  if (!hit) return null;
  if (hit.expiresAt <= Date.now()) {
    tpexBaselineCache.delete(key);
    return null;
  }
  return hit.previousClose;
}

// 這段跑在 getReferenceData 的 single-flight 內：所有依賴參考資料的端點都在後面排隊，所以
// 整批要有預算（fetchJson 單檔最壞 20 秒 ×2，40 檔併發 3 可以卡 9 分鐘）。逾時後晚到的結果只寫快取、
// 不再動 byCode——下一輪刷新就是零成本命中。
async function restoreTpexCorporateActionBaselines(byCode, tpexDate, warnings, { budgetMs = TPEX_BASELINE_BUDGET_MS } = {}) {
  const date = toCompactDate(tpexDate);
  if (!date) return { restored: 0, unresolved: [], cached: 0, timedOut: false };
  const targets = [...byCode.values()].filter((quote) => (
    quote.exchange === "TPEx"
    && quote.change === null
    && (quote.previousClose === null || quote.previousClose === undefined)
    && Number.isFinite(quote.price) && quote.price > 0
    && toCompactDate(quote.rawDate || quote.asOf) === date
  ));
  const unresolved = [];
  let restored = 0;
  let cached = 0;
  let timedOut = false;
  let expired = false;
  const apply = (quote, reference) => {
    const change = quote.price - reference;
    byCode.set(quote.code, {
      ...quote,
      previousClose: reference,
      change,
      changePct: (change / reference) * 100,
      corporateActionBaseline: true,
    });
    restored += 1;
  };
  const pending = [];
  for (const quote of targets.slice(0, TPEX_BASELINE_MAX_CODES)) {
    const hit = cachedTpexBaseline(quote.code, date);
    if (hit) {
      apply(quote, hit);
      cached += 1;
    } else {
      pending.push(quote);
    }
  }
  const settled = new Set();
  if (pending.length) {
    const batch = mapLimit(pending, 3, async (quote) => {
      try {
        const rows = await fetchStockHistoryMonth(quote.code, "TPEx", `${date.slice(0, 6)}01`, quote.name);
        const exact = (rows || []).find((row) => toCompactDate(row.date) === date);
        const reference = Number(exact?.exchangePreviousClose);
        if (!Number.isFinite(reference) || reference <= 0) {
          if (!expired) unresolved.push(quote.code);
          return;
        }
        rememberTpexBaseline(quote.code, date, reference);
        if (expired) return;
        apply(quote, reference);
      } catch {
        if (!expired) unresolved.push(quote.code);
      } finally {
        if (!expired) settled.add(quote.code);
      }
    });
    try {
      await withPromiseTimeout(batch, budgetMs, "上櫃參考價補抓");
    } catch {
      expired = true;
      timedOut = true;
      const late = pending.filter((quote) => !settled.has(quote.code)).map((quote) => quote.code);
      unresolved.push(...late);
      warnings.push(`上櫃除權息日補參考價逾時（超過 ${Math.round(budgetMs / 1000)} 秒），${late.length} 檔這輪不進候選池：${late.slice(0, 5).join("、")}${late.length > 5 ? "…" : ""}`);
    }
  }
  if (targets.length > TPEX_BASELINE_MAX_CODES) unresolved.push(...targets.slice(TPEX_BASELINE_MAX_CODES).map((quote) => quote.code));
  const missing = unresolved.filter((code) => !warnings.some((text) => text.includes("逾時") && text.includes(code)));
  if (missing.length) {
    warnings.push(`上櫃除權息日有 ${missing.length} 檔查不到官方參考價，這輪不進候選池：${missing.slice(0, 5).join("、")}${missing.length > 5 ? "…" : ""}`);
  }
  return { restored, unresolved, cached, timedOut };
}

function normalizeTaiexIndex(row) {
  const price = parseNumber(row.z);
  const previousClose = parseNumber(row.y);
  const change = price !== null && previousClose !== null ? price - previousClose : null;
  const changePct = change !== null && previousClose ? (change / previousClose) * 100 : null;
  const date = formatDate(row.d || row["^"]);
  const time = row.t || row["%"] || "";
  return {
    key: "taiex",
    label: "加權",
    name: row.n || "發行量加權股價指數",
    price,
    previousClose,
    change,
    changePct,
    asOf: `${date}${time ? ` ${time}` : ""}`.trim(),
    source: "TWSE MIS",
    sourceKind: "realtime-index",
  };
}

async function fetchTaiexIndex() {
  // 同一個上游的請求都記在同一本帳上；指數 15 秒才一次，不因預算用完而不抓，只扣 token 讓個股那邊少打一次。
  takeMisToken();
  const timestamp = Date.now();
  const url = `https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch=tse_t00.tw&json=1&delay=0&_=${timestamp}`;
  const payload = await fetchJson(url, {
    headers: {
      referer: "https://mis.twse.com.tw/stock/index.jsp",
    },
  });
  const row = Array.isArray(payload.msgArray) ? payload.msgArray[0] : null;
  if (!row) throw new Error("TWSE MIS index payload is empty");
  return normalizeTaiexIndex(row);
}

function normalizeTxFuture(row) {
  const price = parseNumber(row.Last);
  const change = parseNumber(row.Change);
  const changePct = parsePercentNumber(row["%"]);
  return {
    key: "tx",
    label: "台指",
    name: `台股期貨 ${row["ContractMonth(Week)"] || ""}`.trim(),
    price,
    previousClose: price !== null && change !== null ? price - change : null,
    change,
    changePct,
    asOf: `${formatDate(row.Date)} ${row.TradingSession || "日盤"}`.trim(),
    source: "TAIFEX DailyMarketReportFut",
    sourceKind: "daily-futures",
    realtime: false,
    freshnessLabel: "期交所日資料",
    contract: row.Contract,
    contractMonth: row["ContractMonth(Week)"],
    volume: parseNumber(row.Volume),
    settlementPrice: parseNumber(row.SettlementPrice),
  };
}

async function fetchTxFuture() {
  const rows = await fetchJson("https://openapi.taifex.com.tw/v1/DailyMarketReportFut");
  const candidates = (Array.isArray(rows) ? rows : [])
    .filter((row) => row.Contract === "TX" && row.TradingSession === "一般" && parseNumber(row.Last) !== null)
    .sort((a, b) => {
      const dateSort = String(b.Date || "").localeCompare(String(a.Date || ""));
      if (dateSort) return dateSort;
      return String(a["ContractMonth(Week)"] || "").localeCompare(String(b["ContractMonth(Week)"] || ""));
    });
  if (!candidates.length) throw new Error("TAIFEX TX daily payload is empty");
  return normalizeTxFuture(candidates[0]);
}

function taifexContractMonthLabel(symbolId) {
  const match = /^TXF([A-L])(\d)/.exec(String(symbolId || ""));
  if (!match) return "";
  const month = match[1].charCodeAt(0) - 64;
  const yearDigit = Number(match[2]);
  const nowYear = Number(toTaipeiCompactDate().slice(0, 4));
  let year = Math.floor(nowYear / 10) * 10 + yearDigit;
  if (year < nowYear - 5) year += 10;
  return `${year}/${String(month).padStart(2, "0")}`;
}

function normalizeTaifexMisTx(row, sessionLabel) {
  const price = parseNumber(row.CLastPrice);
  const previousClose = parseNumber(row.CRefPrice);
  const change = parseNumber(row.CDiff) ?? (price !== null && previousClose !== null ? price - previousClose : null);
  const changePct = parseNumber(row.CDiffRate) ?? (change !== null && previousClose ? (change / previousClose) * 100 : null);
  const date = formatDate(row.CDate);
  const time = formatFubonTime(row.CTime);
  return {
    key: "tx",
    label: "台指",
    name: `台指期 ${taifexContractMonthLabel(row.SymbolID)} ${sessionLabel}`.trim(),
    price,
    previousClose,
    change,
    changePct,
    asOf: `${date}${time ? ` ${time}` : ""}`.trim(),
    source: "TAIFEX MIS",
    sourceKind: "realtime-futures",
    realtime: true,
    session: sessionLabel,
    contract: "TX",
    contractMonth: taifexContractMonthLabel(row.SymbolID),
    volume: parseNumber(row.CTotalVolume),
  };
}

async function fetchTaifexMisTxSession(marketType) {
  const payload = await fetchJson("https://mis.taifex.com.tw/futures/api/getQuoteList", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      referer: "https://mis.taifex.com.tw/futures/",
    },
    body: JSON.stringify({
      MarketType: marketType,
      SymbolType: "F",
      KindID: "1",
      CID: "",
      ExpireMonth: "",
      RowSize: "全部",
      PageNo: "",
      SortColumn: "",
      AscDesc: "A",
    }),
  });
  const rows = Array.isArray(payload?.RtData?.QuoteList) ? payload.RtData.QuoteList : [];
  // 只留月份契約（TXF + 月份碼 + 年碼），排除現貨列與價差單。
  return rows.filter((row) => /^TXF[A-L]\d-(F|M)$/.test(String(row.SymbolID || "")) && parseNumber(row.CLastPrice) !== null);
}

// 從期交所 MIS 抓台指期近即時報價：日盤與夜盤都查，
// 取資料日期最新的時段，再用成交量挑近月契約。
async function fetchTxRealtime() {
  const [dayResult, nightResult] = await Promise.allSettled([
    fetchTaifexMisTxSession("0"),
    fetchTaifexMisTxSession("1"),
  ]);
  const candidates = [];
  if (dayResult.status === "fulfilled") {
    dayResult.value.forEach((row) => candidates.push({ row, session: "日盤" }));
  }
  if (nightResult.status === "fulfilled") {
    nightResult.value.forEach((row) => candidates.push({ row, session: "夜盤" }));
  }
  if (!candidates.length) throw new Error("TAIFEX MIS TX payload is empty");

  const stamp = (item) => `${item.row.CDate || ""}${String(item.row.CTime || "").padStart(6, "0")}`;
  const latest = candidates.reduce((best, item) => (stamp(item) > stamp(best) ? item : best), candidates[0]);
  const sameSession = candidates.filter((item) => item.session === latest.session && item.row.CDate === latest.row.CDate);
  const best = sameSession.reduce(
    (top, item) => ((parseNumber(item.row.CTotalVolume) || 0) > (parseNumber(top.row.CTotalVolume) || 0) ? item : top),
    sameSession[0]
  );
  return normalizeTaifexMisTx(best.row, best.session);
}

async function fetchTxQuote() {
  try {
    return await fetchTxRealtime();
  } catch (error) {
    const daily = await fetchTxFuture();
    daily.staleReason = `台指期即時行情暫時失敗（${error.message}），改用期交所日報表。`;
    return daily;
  }
}

async function getMarketSummary() {
  if (marketCache.value && marketCache.expiresAt > Date.now()) {
    return marketCache.value;
  }
  // single-flight：只有 15 秒快取時，到期瞬間 N 個並發 /api/markets 會打 2N 次 MIS／期交所。
  if (marketCache.inFlight) return marketCache.inFlight;
  marketCache.inFlight = buildMarketSummary().finally(() => { marketCache.inFlight = null; });
  return marketCache.inFlight;
}

async function buildMarketSummary() {
  const now = Date.now();
  const warnings = [];
  const [taiexResult, txResult] = await Promise.allSettled([fetchTaiexIndex(), fetchTxQuote()]);
  const markets = {};
  if (taiexResult.status === "fulfilled") {
    markets.taiex = taiexResult.value;
  } else {
    warnings.push(`加權指數更新失敗：${taiexResult.reason.message}`);
  }
  if (txResult.status === "fulfilled") {
    markets.tx = txResult.value;
  } else {
    warnings.push(`台指期更新失敗：${txResult.reason.message}`);
  }

  const taiexDate = toCompactDate(markets.taiex?.asOf);
  const txDate = toCompactDate(markets.tx?.asOf);
  if (markets.tx && taiexDate && txDate && txDate < taiexDate) {
    markets.tx.stale = true;
    markets.tx.staleReason = `台指期資料日期 ${compactToSlashDate(txDate)} 早於加權指數 ${compactToSlashDate(taiexDate)}`;
    warnings.push(markets.tx.staleReason);
  }

  const body = {
    ok: Boolean(markets.taiex || markets.tx),
    generatedAt: new Date().toISOString(),
    sourceKey: "official",
    sourceLabel: dataSourceLabels.official,
    source: "TWSE MIS + TAIFEX MIS",
    markets,
    warnings,
    notes: [
      "加權 uses TWSE MIS tse_t00.tw.",
      "台指 uses TAIFEX MIS realtime quotes (day + after-hours session); falls back to DailyMarketReportFut when MIS is unavailable.",
    ],
  };

  marketCache = {
    expiresAt: now + 15 * 1000,
    value: body,
    inFlight: marketCache.inFlight,
  };
  return body;
}

async function getMarketSessionStatus() {
  const evidence = await getTradingCalendarEvidence();
  const status = buildStockMarketCalendarStatus(evidence);
  return {
    ok: true,
    generatedAt: new Date().toISOString(),
    timezone: "Asia/Taipei",
    stock: status ? {
      date: status.date,
      tradingDay: status.stockTradingDay,
      holidayName: status.holidayName,
      confidence: status.confidence,
      degraded: status.degraded,
    } : null,
    warnings: evidence.warnings || [],
  };
}

function assertReasonableSnapshotSize(label, nextSize, previousSize) {
  // 上游偶爾回半包 200；只有已經看過足夠大的正常快照時才套比例防護，
  // 避免測試／小型新市場被單筆差異誤判，同時不讓上千筆清單突然縮成幾十筆覆蓋 last-good。
  if (previousSize >= 10 && nextSize < Math.ceil(previousSize * 0.6)) {
    throw new Error(`${label}有效筆數 ${nextSize}，低於最近成功資料的 60%`);
  }
}

const COMPANY_DIRECTORY_SOURCES = {
  twse: {
    label: "上市",
    url: "https://openapi.twse.com.tw/v1/opendata/t187ap03_L",
  },
  tpex: {
    label: "上櫃",
    url: "https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap03_O",
  },
};

function parseCompanyDirectorySnapshot(marketKey, rows, previous) {
  const source = COMPANY_DIRECTORY_SOURCES[marketKey];
  if (!Array.isArray(rows) || !rows.length) throw new Error(`${source.label}公司主檔回傳空資料`);
  const issuedShares = new Map();
  const companyMeta = new Map();
  for (const row of rows) {
    const code = cleanCode(marketKey === "twse" ? row["公司代號"] : row.SecuritiesCompanyCode);
    if (!code) continue;
    const issued = parseNumber(marketKey === "twse"
      ? row["已發行普通股數或TDR原股發行股數"]
      : row.IssueShares);
    if (issued > 0) issuedShares.set(code, issued);
    const industry = resolveIndustryName(marketKey === "twse" ? row["產業別"] : row.SecuritiesIndustryCode);
    const shortName = String(marketKey === "twse" ? row["公司簡稱"] || "" : row.CompanyAbbreviation || "").trim();
    if (industry || shortName || issued > 0) companyMeta.set(code, { industry, shortName });
  }
  const validCodes = new Set([...issuedShares.keys(), ...companyMeta.keys()]);
  if (!validCodes.size) throw new Error(`${source.label}公司主檔沒有有效公司代號`);
  assertReasonableSnapshotSize(source.label, validCodes.size, previous?.validCount || 0);
  return {
    issuedShares,
    companyMeta,
    count: rows.length,
    validCount: validCodes.size,
    fetchedAt: new Date().toISOString(),
  };
}

// ===== 版本與更新檢查 =====
// 三個人各自 git pull、各自 npm start，出事時第一個要問的是「你那份是哪一版」。
// package.json 的 version 幾乎不會動，真正能辨識一份 code 的是 commit——所以直接讀 .git。
// commit 直接讀 Git；dirty 用有界 Git 查詢，無 CLI 時明示未知。來源指紋不依賴 Git。
const GIT_SHA_PATTERN = /^[0-9a-f]{40}$/;
const GIT_REF_PATTERN = /^refs\/[A-Za-z0-9._\-/]+$/;
const UPDATE_CHECK_TTL_MS = 6 * 60 * 60 * 1000;
const UPDATE_CHECK_RETRY_MS = 30 * 60 * 1000;
// 對外查 GitHub 是唯一會離開本機的「非行情」請求，給一個明確的關閉開關。
const updateCheckDisabled = ["off", "0", "false", "no"].includes(
  String(process.env.UPDATE_CHECK || "").trim().toLowerCase(),
);
let updateCheckCache = { value: null, expiresAt: 0, retryAt: 0, lastError: "", inFlight: null };

function resolveGitDir(buildRoot = root) {
  const candidate = join(buildRoot, ".git");
  let stats;
  try {
    stats = statSync(candidate);
  } catch {
    return "";
  }
  if (stats.isDirectory()) return candidate;
  if (!stats.isFile()) return "";
  // worktree／submodule 的 .git 是一個寫著 `gitdir: <path>` 的檔案。
  try {
    const pointer = readFileSync(candidate, "utf8").trim();
    if (!pointer.startsWith("gitdir:")) return "";
    const target = pointer.slice("gitdir:".length).trim();
    if (!target) return "";
    return isAbsolute(target) ? target : resolve(buildRoot, target);
  } catch {
    return "";
  }
}

function readPackedRef(gitDir, ref) {
  // 剛 clone 完的 repo，refs/heads/main 常常只存在 packed-refs 裡，沒有獨立檔案。
  try {
    const packed = readFileSync(join(gitDir, "packed-refs"), "utf8");
    for (const line of packed.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith("^")) continue;
      const [sha, name] = trimmed.split(/\s+/);
      if (name === ref && GIT_SHA_PATTERN.test(String(sha))) return sha;
    }
  } catch {
    // 沒有 packed-refs 是正常狀態，不是錯誤。
  }
  return "";
}

function readGitHubRepo(gitDir) {
  // 只認 github.com 的 origin：沒有可比對的上游就不做更新檢查，也不猜其他 host 的 API 形狀。
  let config;
  try {
    config = readFileSync(join(gitDir, "config"), "utf8");
  } catch {
    return null;
  }
  let inOrigin = false;
  let url = "";
  for (const line of config.split("\n")) {
    const trimmed = line.trim();
    if (trimmed.startsWith("[")) {
      inOrigin = /^\[remote\s+"origin"\]$/.test(trimmed);
      continue;
    }
    if (!inOrigin) continue;
    const match = /^url\s*=\s*(.+)$/.exec(trimmed);
    if (match) {
      url = match[1].trim();
      break;
    }
  }
  if (!url) return null;
  const parsed = /^(?:https:\/\/github\.com\/|ssh:\/\/git@github\.com\/|git@github\.com:)([^/]+)\/(.+?)(?:\.git)?$/.exec(url);
  if (!parsed) return null;
  return { owner: parsed[1], repo: parsed[2] };
}

function readAppBuildInfo(buildRoot = root) {
  const gitDir = resolveGitDir(buildRoot);
  // 固定的後端來源／相依宣告範圍；不含文件、前端、環境設定或 node_modules 的實際 bytes。
  const sourceFiles = [
    "server.mjs", "portfolio-risk.js", "verification-evidence.mjs", "verification-policy.mjs",
    "stable-json.mjs", "date-utils.mjs", "cache-utils.mjs", "broker-stream.mjs", "persistence.mjs", "writer-lease.mjs", "verification-calendar.mjs", "verification-metrics.mjs", "forward-verification.mjs", "quote-quality.mjs", "mis-feed.mjs", "quote-providers.mjs", "technical-analysis.mjs", "price-adjustments.mjs", "overnight-strategy.mjs", "swing-strategy.mjs", "trade-costs.mjs", "trade-ledger.mjs", "portfolio-accounting.mjs", "trade-plan-policy.mjs", "trade-review.mjs", "trade-plans.mjs", "data-revisions.mjs", "personal-backup.mjs", "restore-preview.mjs", "personal-restore.mjs", "account-auth.mjs", "auth-sessions.mjs", "access-policy.mjs", "login-limits.mjs", "broker-credentials.mjs", "broker-clients.mjs", "broker-feed.mjs", "market-cache.mjs", "request-scheduler.mjs", "upstream-json.mjs", "trading-calendar.mjs", "market-history.mjs", "corporate-actions.mjs", "dividend-schedule.mjs", "fundamentals.mjs", "institutional-flows.mjs", "margin-trading.mjs", "chip-signals.mjs", "market-risk.mjs", "surveillance-board.mjs", "daily-report.mjs", "package.json", "package-lock.json",
  ];
  let fingerprint = "";
  try {
    const hash = createHash("sha256");
    for (const file of sourceFiles) {
      const bytes = readFileSync(join(buildRoot, file));
      hash.update(`${file}\0${bytes.length}\0`).update(bytes);
    }
    fingerprint = hash.digest("hex");
  } catch { /* 缺檔不把部分 hash 當完整身份。 */ }
  let dirty = null;
  if (gitDir) {
    try {
      dirty = Boolean(execFileSync("git", ["-C", buildRoot, "status", "--porcelain", "--untracked-files=normal"], {
        encoding: "utf8", timeout: 2000, maxBuffer: 1024 * 1024, windowsHide: true, stdio: ["ignore", "pipe", "ignore"],
      }).trim());
    } catch { /* 無 Git CLI／查詢失敗：未知，不宣稱乾淨。 */ }
  }
  const empty = { available: false, commit: "", shortCommit: "", branch: "", repo: null, dirty, fingerprint, sourceFiles };
  if (!gitDir) return empty;
  let commonDir = gitDir;
  try { commonDir = resolve(gitDir, readFileSync(join(gitDir, "commondir"), "utf8").trim()); } catch { /* 一般 repo */ }
  let head;
  try {
    head = readFileSync(join(gitDir, "HEAD"), "utf8").trim();
  } catch {
    return empty;
  }
  const repo = readGitHubRepo(commonDir);
  if (GIT_SHA_PATTERN.test(head)) {
    // detached HEAD：有 commit 但沒有分支名。
    return { ...empty, available: true, commit: head, shortCommit: head.slice(0, 7), branch: "", repo };
  }
  if (!head.startsWith("ref:")) return { ...empty, repo };
  const ref = head.slice(4).trim();
  if (!GIT_REF_PATTERN.test(ref) || ref.includes("..")) return { ...empty, repo };
  const branch = ref.startsWith("refs/heads/") ? ref.slice("refs/heads/".length) : "";
  let commit;
  try {
    commit = readFileSync(join(gitDir, ref), "utf8").trim();
  } catch {
    try { commit = readFileSync(join(commonDir, ref), "utf8").trim(); } catch { commit = readPackedRef(commonDir, ref); }
  }
  if (!GIT_SHA_PATTERN.test(commit)) return { ...empty, branch, repo };
  return { ...empty, available: true, commit, shortCommit: commit.slice(0, 7), branch, repo };
}

// 模組求值時立即固定，不能等第一個 health/version 請求才讀更新後的磁碟。
// 這是載入時來源快照，並非 V8 bytecode／套件／設定證明；更新檔案期間請先停服務。
const appBuild = Object.freeze({ ...readAppBuildInfo(), capturedAt: new Date().toISOString() });
function getAppBuild() {
  return appBuild;
}

async function getAppIdentity() {
  const disk = readAppBuildInfo();
  let shellVersion = "";
  try { shellVersion = await computeShellVersion(); } catch { /* 未知 */ }
  return {
    runtime: getAppBuild(), disk, shellVersion,
    restartRequired: appBuild.fingerprint && disk.fingerprint ? appBuild.fingerprint !== disk.fingerprint : null,
  };
}

// GitHub 的 compare 是 `base...head`，回傳的 status／ahead_by 描述的是 **head 相對於 base**。
// 我們把 base 設成本機 commit、head 設成上游分支，所以 status="ahead" 代表「上游比我新」，
// ahead_by 就是本機落後的 commit 數（2026-08-21 對真實 API 實測確認過語意）。
function normalizeUpdateComparison(payload, build) {
  const status = String(payload?.status || "");
  const aheadBy = Number(payload?.ahead_by);
  const behindBy = Number(payload?.behind_by);
  if (status === "identical") return { state: "current", behindBy: 0, localAhead: 0 };
  if (status === "ahead") {
    return { state: "behind", behindBy: Number.isFinite(aheadBy) ? aheadBy : 0, localAhead: 0 };
  }
  if (status === "behind") {
    // 本機比上游新：自己還沒 push 的 commit，不該說成「有新版」。
    return { state: "ahead", behindBy: 0, localAhead: Number.isFinite(behindBy) ? behindBy : 0 };
  }
  if (status === "diverged") {
    return {
      state: "diverged",
      behindBy: Number.isFinite(aheadBy) ? aheadBy : 0,
      localAhead: Number.isFinite(behindBy) ? behindBy : 0,
    };
  }
  return { state: "unknown", behindBy: 0, localAhead: 0, note: build.branch ? "" : "detached HEAD" };
}

async function getUpdateStatus() {
  const build = getAppBuild();
  if (updateCheckDisabled) return { state: "disabled", reason: "UPDATE_CHECK=off" };
  if (!build.available || !build.repo) {
    return { state: "unavailable", reason: build.repo ? "讀不到本機 commit" : "沒有 GitHub origin" };
  }
  const branch = build.branch || "HEAD";
  const result = await loadWithLastGood(updateCheckCache, {
    ttlMs: UPDATE_CHECK_TTL_MS,
    retryMs: UPDATE_CHECK_RETRY_MS,
    load: async () => {
      const url = `https://api.github.com/repos/${encodeURIComponent(build.repo.owner)}/${encodeURIComponent(build.repo.repo)}`
        + `/compare/${encodeURIComponent(build.commit)}...${encodeURIComponent(branch)}`;
      const payload = await fetchJson(url, {
        timeoutMs: 8000,
        headers: { accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28" },
      });
      return {
        ...normalizeUpdateComparison(payload, build),
        comparedCommit: build.shortCommit,
        latestCommit: String(payload?.commits?.at?.(-1)?.sha || "").slice(0, 7),
        checkedAt: new Date().toISOString(),
      };
    },
  });
  if (result.value) return { ...result.value, freshness: result.status };
  // 本機 commit 還沒推上去時 compare 會 404——那不是故障，是「上游沒有這個起點可比」。
  return { state: "unavailable", reason: result.error || "無法連線 GitHub" };
}

async function loadCompanyDirectoryMarket(marketKey) {
  const source = COMPANY_DIRECTORY_SOURCES[marketKey];
  return loadWithLastGood(companyDirectoryMarketCache[marketKey], {
    ttlMs: COMPANY_DIRECTORY_TTL_MS,
    retryMs: COMPANY_DIRECTORY_RETRY_MS,
    load: async (previous) => parseCompanyDirectorySnapshot(marketKey, await fetchJson(source.url), previous),
  });
}

// 公司主檔只抓一次，同時產生「發行股數」與「產業／簡稱」兩種視圖；
// 每個市場獨立 last-good，單一市場故障不會把另一市場的半包結果凍結 24 小時。
async function getCompanyDirectory() {
  const now = Date.now();
  if (companyDirectoryCache.value && companyDirectoryCache.expiresAt > now) return companyDirectoryCache.value;
  if (companyDirectoryInFlight) return companyDirectoryInFlight;
  companyDirectoryInFlight = (async () => {
    const [twse, tpex] = await Promise.all([
      loadCompanyDirectoryMarket("twse"),
      loadCompanyDirectoryMarket("tpex"),
    ]);
    const results = { twse, tpex };
    const issuedShares = new Map();
    const companyMeta = new Map();
    const marketByCode = new Map();
    const warnings = [];
    const markets = {};
    for (const marketKey of ["twse", "tpex"]) {
      const result = results[marketKey];
      const source = COMPANY_DIRECTORY_SOURCES[marketKey];
      if (result.value) {
        for (const [code, shares] of result.value.issuedShares) issuedShares.set(code, shares);
        for (const [code, meta] of result.value.companyMeta) companyMeta.set(code, meta);
        const exchange = marketKey === "twse" ? "TWSE" : "TPEx";
        for (const code of new Set([
          ...result.value.issuedShares.keys(),
          ...result.value.companyMeta.keys(),
        ])) marketByCode.set(code, exchange);
      }
      markets[marketKey] = {
        available: Boolean(result.value),
        stale: result.status === "stale",
        count: result.value?.count || 0,
        validCount: result.value?.validCount || 0,
        fetchedAt: result.value?.fetchedAt || null,
        observedAt: result.value?.fetchedAt || null,
        sourceAsOfPrecision: result.value?.asOf ? "date" : "unknown",
      };
      if (result.status === "stale") {
        warnings.push(`${source.label}公司主檔暫時更新失敗（${result.error}），已沿用最近成功資料。`);
      } else if (result.status === "unavailable") {
        warnings.push(`${source.label}公司主檔抓取失敗（${result.error}），相關產業與週轉率資料暫缺。`);
      }
    }
    const degraded = Object.values(results).some((result) => result.status !== "fresh");
    const finishedAt = Date.now();
    const fullExpiry = Math.min(
      companyDirectoryMarketCache.twse.expiresAt || finishedAt + COMPANY_DIRECTORY_TTL_MS,
      companyDirectoryMarketCache.tpex.expiresAt || finishedAt + COMPANY_DIRECTORY_TTL_MS,
    );
    const value = { issuedShares, companyMeta, marketByCode, warnings: unique(warnings), degraded, markets };
    companyDirectoryCache = {
      expiresAt: degraded ? finishedAt + COMPANY_DIRECTORY_RETRY_MS : fullExpiry,
      value,
    };
    return value;
  })().finally(() => {
    companyDirectoryInFlight = null;
  });
  return companyDirectoryInFlight;
}

async function getIssuedShares() {
  return (await getCompanyDirectory()).issuedShares;
}

async function getCompanyMeta() {
  return (await getCompanyDirectory()).companyMeta;
}

function computeTurnoverPct(volumeLots, issuedShares) {
  if (!Number.isFinite(volumeLots) || !Number.isFinite(issuedShares) || issuedShares <= 0) return null;
  return (volumeLots * 1000 / issuedShares) * 100;
}

// ===== 官方 ETF 商品主檔（交易帳本商品分類）=====
const PRODUCT_DIRECTORY_RULE_VERSION = "official-product-directory-v1";
const TWSE_ETF_DIRECTORY_URL = "https://openapi.twse.com.tw/v1/opendata/t187ap47_L";
const TPEX_ETF_DIRECTORY_URL = "https://www.tpex.org.tw/www/zh-tw/ETF/list";
const TPEX_ETF_CATEGORIES = ["domestic", "foreign", "bond", "futures", "leveraged", "active", "multi"];
const TPEX_ETF_FIELDS = ["證券代號", "ETF簡稱", "上櫃日期"];
const TWSE_ETF_FUND_TYPES = new Set([
  "指數股票型期貨信託基金",
  "國內成分證券主動式交易所交易基金(股票)",
  "國內成分證券指數股票型基金",
  "國外成分證券主動式交易所交易基金(股票)",
  "國外成分證券主動式交易所交易基金(債券)",
  "國外成分證券平衡型指數股票型基金",
  "國外成分證券指數股票型基金",
  "國外成份/加掛外幣證券指數股票型基金",
  "連結式證券指數股票型基金",
  "境外指數股票型基金",
  "槓桿/反向指數股票型基金",
]);

function classifyOfficialEtf(code, { fundType = "", memberships = [] } = {}) {
  const securityCode = cleanCode(code);
  const typeText = String(fundType || "").trim();
  const groups = new Set(Array.isArray(memberships) ? memberships : []);
  if (groups.has("active") || /主動式/.test(typeText) || /[AD]$/.test(securityCode)) return "activeEtf";
  if (groups.has("leveraged") || /槓桿|反向/.test(typeText) || /[LMRS]$/.test(securityCode)) {
    return "leveragedInverseEtf";
  }
  if (/期貨|平衡型|多資產/.test(typeText) || groups.has("futures") || groups.has("multi") || /[UVT]$/.test(securityCode)) {
    return "otherEtf";
  }
  if (groups.has("bond") || /[BC]$/.test(securityCode)) return "bondIndexEtf";
  return "equityEtf";
}

function parseTwseEtfDirectorySnapshot(rows, previous = null) {
  if (!Array.isArray(rows) || !rows.length) throw new Error("上市 ETF 官方主檔回傳空資料");
  const byCode = new Map();
  const sourceDates = new Set();
  for (const row of rows) {
    if (!row || typeof row !== "object" || Array.isArray(row)) throw new Error("上市 ETF 官方主檔含有非物件資料列");
    for (const field of ["出表日期", "基金代號", "基金簡稱", "基金類型", "基金中文名稱", "成立日期", "上市日期"]) {
      if (typeof row[field] !== "string" || !row[field].trim()) throw new Error(`上市 ETF 官方主檔缺少必要欄位：${field}`);
    }
    const rawCode = String(row["基金代號"] || "").trim().toUpperCase();
    if (!SECURITY_CODE_PATTERN.test(rawCode)) throw new Error(`上市 ETF 官方主檔含無效代號：${rawCode || "空白"}`);
    const asOf = toCompactDate(row["出表日期"]);
    const listingDate = toCompactDate(row["上市日期"]);
    const inceptionDate = toCompactDate(row["成立日期"]);
    if (!isValidCompactCalendarDate(asOf) || !isValidCompactCalendarDate(listingDate) || !isValidCompactCalendarDate(inceptionDate)) {
      throw new Error(`上市 ETF ${rawCode} 含無效日期`);
    }
    sourceDates.add(asOf);
    const fundType = String(row["基金類型"] || "").trim();
    if (!TWSE_ETF_FUND_TYPES.has(fundType)) throw new Error(`上市 ETF 官方主檔出現未知基金類型：${fundType}`);
    if (byCode.has(rawCode)) throw new Error(`上市 ETF 官方主檔代號重複：${rawCode}`);
    // t187ap47_L 也保留歷史基金；未到 sourceAsOf 上市日的列不當成當時已上市商品。
    if (listingDate > asOf) continue;
    byCode.set(rawCode, {
      code: rawCode,
      name: String(row["基金簡稱"] || row["基金中文名稱"] || "").trim(),
      market: "TWSE",
      instrumentType: classifyOfficialEtf(rawCode, { fundType }),
      officialCategory: fundType,
      memberships: [],
      listingDate,
      membershipStatus: "unknown",
      instrumentSource: "official",
      instrumentRuleId: `${PRODUCT_DIRECTORY_RULE_VERSION}:twse-t187ap47`,
      instrumentAsOf: asOf,
    });
  }
  if (!byCode.size) throw new Error("上市 ETF 官方主檔沒有有效商品");
  if (sourceDates.size !== 1) throw new Error("上市 ETF 官方主檔資料日不一致");
  assertReasonableSnapshotSize("上市 ETF 官方主檔", byCode.size, previous?.validCount || 0);
  return {
    byCode,
    count: rows.length,
    validCount: byCode.size,
    asOf: [...sourceDates][0],
    fetchedAt: new Date().toISOString(),
  };
}

function parseTpexEtfCategory(category, payload) {
  if (!TPEX_ETF_CATEGORIES.includes(category)) throw new Error(`未知的上櫃 ETF 分類：${category}`);
  const asOf = toCompactDate(payload?.date);
  if (!isValidCompactCalendarDate(asOf)) throw new Error(`上櫃 ETF ${category} 缺少有效資料日`);
  const stat = String(payload?.stat || "").trim();
  if (stat.toLowerCase() !== "ok" && stat !== "暫無相關商品") {
    throw new Error(`上櫃 ETF ${category} 回傳狀態異常：${stat || "空白"}`);
  }
  const table = Array.isArray(payload?.tables) ? payload.tables[0] : null;
  const fields = Array.isArray(table?.fields) ? table.fields.map((field) => String(field).trim()) : [];
  const data = Array.isArray(table?.data) ? table.data : null;
  if (!data || TPEX_ETF_FIELDS.some((field, index) => fields[index] !== field)) {
    throw new Error(`上櫃 ETF ${category} 欄位契約已變更`);
  }
  const totalCount = Number(table.totalCount);
  if (!Number.isInteger(totalCount) || totalCount !== data.length) {
    throw new Error(`上櫃 ETF ${category} 筆數與 totalCount 不一致`);
  }
  const rows = [];
  const seenCodes = new Set();
  for (const row of data) {
    if (!Array.isArray(row)) continue;
    const code = String(row[0] || "").trim().toUpperCase();
    if (!SECURITY_CODE_PATTERN.test(code)) continue;
    if (seenCodes.has(code)) throw new Error(`上櫃 ETF ${category} 代號重複：${code}`);
    seenCodes.add(code);
    const listingDate = toCompactDate(row[2]);
    if (!isValidCompactCalendarDate(listingDate)) throw new Error(`上櫃 ETF ${category} ${code} 含無效上櫃日期`);
    rows.push({ code, name: String(row[1] || "").trim(), listingDate });
  }
  if (totalCount > 0 && rows.length === 0) throw new Error(`上櫃 ETF ${category} 沒有有效商品代號`);
  return { category, asOf, totalCount, rows };
}

function parseTpexEtfDirectorySnapshot(payloads, previous = null) {
  const parsed = TPEX_ETF_CATEGORIES.map((category) => parseTpexEtfCategory(category, payloads?.[category]));
  const sourceDates = new Set(parsed.map((entry) => entry.asOf));
  if (sourceDates.size !== 1) throw new Error("上櫃 ETF 各分類資料日不一致");
  const membershipsByCode = new Map();
  const metaByCode = new Map();
  for (const entry of parsed) {
    for (const row of entry.rows) {
      if (!membershipsByCode.has(row.code)) membershipsByCode.set(row.code, new Set());
      membershipsByCode.get(row.code).add(entry.category);
      const current = metaByCode.get(row.code);
      if (!current || (!current.name && row.name)) metaByCode.set(row.code, row);
    }
  }
  if (!membershipsByCode.size) throw new Error("上櫃 ETF 官方主檔沒有有效商品");
  assertReasonableSnapshotSize("上櫃 ETF 官方主檔", membershipsByCode.size, previous?.validCount || 0);
  const asOf = [...sourceDates][0];
  const byCode = new Map();
  for (const [code, membershipSet] of membershipsByCode) {
    const memberships = TPEX_ETF_CATEGORIES.filter((category) => membershipSet.has(category));
    const meta = metaByCode.get(code) || {};
    byCode.set(code, {
      code,
      name: meta.name || "",
      market: "TPEx",
      instrumentType: classifyOfficialEtf(code, { memberships }),
      officialCategory: memberships.join("+"),
      memberships,
      listingDate: meta.listingDate || "",
      membershipStatus: "current",
      instrumentSource: "official",
      instrumentRuleId: `${PRODUCT_DIRECTORY_RULE_VERSION}:tpex-etf-list`,
      instrumentAsOf: asOf,
    });
  }
  return {
    byCode,
    count: parsed.reduce((sum, entry) => sum + entry.totalCount, 0),
    validCount: byCode.size,
    asOf,
    fetchedAt: new Date().toISOString(),
  };
}

async function fetchTpexEtfDirectoryPayloads() {
  const entries = await Promise.all(TPEX_ETF_CATEGORIES.map(async (category) => {
    const body = new URLSearchParams({ type: category });
    if (category === "bond") body.set("bondType", "0");
    body.set("response", "json");
    const payload = await fetchJson(TPEX_ETF_DIRECTORY_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded;charset=UTF-8" },
      body: body.toString(),
    });
    return [category, payload];
  }));
  return Object.fromEntries(entries);
}

async function loadProductDirectoryMarket(marketKey) {
  return loadWithLastGood(productDirectoryMarketCache[marketKey], {
    ttlMs: PRODUCT_DIRECTORY_TTL_MS,
    retryMs: PRODUCT_DIRECTORY_RETRY_MS,
    load: async (previous) => (marketKey === "twse"
      ? parseTwseEtfDirectorySnapshot(await fetchJson(TWSE_ETF_DIRECTORY_URL), previous)
      : parseTpexEtfDirectorySnapshot(await fetchTpexEtfDirectoryPayloads(), previous)),
  });
}

async function getProductDirectory() {
  const now = Date.now();
  if (productDirectoryCache.value && productDirectoryCache.expiresAt > now) return productDirectoryCache.value;
  if (productDirectoryInFlight) return productDirectoryInFlight;
  productDirectoryInFlight = (async () => {
    const [twse, tpex] = await Promise.all([loadProductDirectoryMarket("twse"), loadProductDirectoryMarket("tpex")]);
    const results = { twse, tpex };
    const byCode = new Map();
    const warnings = [];
    const markets = {};
    for (const marketKey of ["twse", "tpex"]) {
      const result = results[marketKey];
      const label = marketKey === "twse" ? "上市 ETF" : "上櫃 ETF";
      if (result.value) {
        for (const [code, profile] of result.value.byCode) {
          if (byCode.has(code) && byCode.get(code).market !== profile.market) {
            warnings.push(`官方商品主檔代號 ${code} 同時出現在上市與上櫃，暫採上市資料`);
            continue;
          }
          byCode.set(code, profile);
        }
      }
      markets[marketKey] = {
        available: Boolean(result.value),
        stale: result.status === "stale",
        status: result.status,
        count: result.value?.count || 0,
        validCount: result.value?.validCount || 0,
        asOf: result.value?.asOf || null,
        fetchedAt: result.value?.fetchedAt || null,
      };
      if (result.status === "stale") warnings.push(`${label} 主檔更新失敗（${result.error}），沿用最近成功資料`);
      if (result.status === "unavailable") warnings.push(`${label} 主檔暫時無法取得（${result.error}）`);
    }
    const coverageComplete = twse.status === "fresh" && tpex.status === "fresh";
    const finishedAt = Date.now();
    const fullExpiry = Math.min(
      productDirectoryMarketCache.twse.expiresAt || finishedAt + PRODUCT_DIRECTORY_TTL_MS,
      productDirectoryMarketCache.tpex.expiresAt || finishedAt + PRODUCT_DIRECTORY_TTL_MS,
    );
    const value = {
      byCode,
      counts: { twse: twse.value?.validCount || 0, tpex: tpex.value?.validCount || 0 },
      warnings: unique(warnings),
      degraded: !coverageComplete,
      coverageComplete,
      markets,
    };
    productDirectoryCache = { expiresAt: coverageComplete ? fullExpiry : finishedAt + PRODUCT_DIRECTORY_RETRY_MS, value };
    return value;
  })().finally(() => {
    productDirectoryInFlight = null;
  });
  return productDirectoryInFlight;
}

function officialProfileForStock(code, companyDirectory) {
  const market = companyDirectory?.marketByCode?.get(code);
  if (!market) return null;
  const meta = companyDirectory.companyMeta?.get(code) || {};
  return {
    code,
    name: meta.shortName || "",
    market,
    instrumentType: "stock",
    officialCategory: "ordinary-stock-company-directory",
    memberships: [],
    membershipStatus: "current",
    instrumentSource: "official",
    instrumentRuleId: `${PRODUCT_DIRECTORY_RULE_VERSION}:company-directory`,
    instrumentAsOf: toTaipeiCompactDate(),
  };
}

function officialProfileForEtn(code, reference) {
  if (!/^02(?:\d{4}|\d{3}[LRB])$/.test(code)) return null;
  const quote = reference?.byCode?.get(code);
  if (!quote) return null;
  const market = quote.exchange === "TPEx" ? "TPEx" : quote.exchange === "TWSE" ? "TWSE" : "unknown";
  const asOf = toCompactDate(quote.date || quote.asOf) || toTaipeiCompactDate();
  return {
    code,
    name: String(quote.name || "").trim(),
    market,
    instrumentType: "etn",
    officialCategory: "exchange-traded-note",
    memberships: [],
    membershipStatus: "current",
    instrumentSource: "official",
    instrumentRuleId: `${PRODUCT_DIRECTORY_RULE_VERSION}:official-quote-etn-code`,
    instrumentAsOf: asOf,
  };
}

async function resolveOfficialInstruments(codes) {
  const requested = unique((Array.isArray(codes) ? codes : [codes])
    .map((code) => cleanCode(code))
    .filter((code) => SECURITY_CODE_PATTERN.test(code)));
  const [productResult, companyResult, referenceResult] = await Promise.allSettled([
    getProductDirectory(),
    getCompanyDirectory(),
    getReferenceData(),
  ]);
  const productDirectory = productResult.status === "fulfilled" ? productResult.value : null;
  const companyDirectory = companyResult.status === "fulfilled" ? companyResult.value : null;
  const reference = referenceResult.status === "fulfilled" ? referenceResult.value : null;
  const warnings = [
    ...(productDirectory?.warnings || []),
    ...(companyDirectory?.warnings || []),
    ...(reference?.warnings || []),
  ];
  if (productResult.status === "rejected") warnings.push(`ETF 官方主檔暫時無法取得（${productResult.reason?.message || productResult.reason}）`);
  if (companyResult.status === "rejected") warnings.push(`公司官方主檔暫時無法取得（${companyResult.reason?.message || companyResult.reason}）`);
  if (referenceResult.status === "rejected") warnings.push(`官方收盤主檔暫時無法取得（${referenceResult.reason?.message || referenceResult.reason}）`);
  const profiles = new Map();
  for (const code of requested) {
    const productProfile = productDirectory?.byCode?.get(code);
    let profile = productProfile ? { ...productProfile } : null;
    if (profile?.market === "TWSE") {
      if (reference?.byCode?.has(code)) profile.membershipStatus = "current";
      else if (reference?.markets?.twse?.status === "fresh") profile.membershipStatus = "notCurrent";
      else profile.membershipStatus = "unknown";
    }
    profile ||= officialProfileForEtn(code, reference) || officialProfileForStock(code, companyDirectory);
    if (profile) profiles.set(code, profile);
  }
  return {
    profiles,
    warnings: unique(warnings),
    dataQuality: {
      degraded: Boolean(
        !productDirectory?.coverageComplete
        || companyDirectory?.degraded
        || !reference?.coverageComplete
      ),
      productDirectory: productDirectory ? {
        coverageComplete: productDirectory.coverageComplete,
        markets: productDirectory.markets,
      } : { coverageComplete: false, markets: {} },
      companyDirectory: companyDirectory ? {
        degraded: Boolean(companyDirectory.degraded),
        markets: companyDirectory.markets,
      } : { degraded: true, markets: {} },
      reference: reference ? {
        coverageComplete: reference.coverageComplete,
        markets: reference.markets,
      } : { coverageComplete: false, markets: {} },
    },
  };
}

const SYSTEM_INSTRUMENT_REVIEW_PREFIXES = [
  "商品分類尚未由後端官方商品主檔確認",
  "舊版官方分類缺少後端驗證憑據",
  "成交日早於官方商品掛牌日",
  "債券指數 ETF 停徵資格尚未由官方商品主檔或券商實際稅額確認",
];

function withoutSystemInstrumentReviewReasons(value) {
  return normalizeReviewReasons(value).filter((reason) => (
    !SYSTEM_INSTRUMENT_REVIEW_PREFIXES.some((prefix) => reason.startsWith(prefix))
  ));
}

// 僅在已通過 rev 檢查的 PUT 路徑呼叫。客戶端的 official/rule/as-of 一律不是證據：
// 同一筆既有商品沿用伺服器已保存的 stamp；新商品或換代號才查官方主檔重核。
async function canonicalizeTradeInstrumentProvenance(input, existingPayload) {
  const source = input && typeof input === "object" ? input : {};
  const existingById = new Map((existingPayload?.records || []).map((record) => [String(record.id || ""), record]));
  const records = Array.isArray(source.records)
    ? source.records.map((record) => (record && typeof record === "object" ? { ...record } : record))
    : [];
  const pendingCodes = new Set();
  const pendingIndexes = [];

  records.forEach((record, index) => {
    if (!record || typeof record !== "object" || Array.isArray(record)) return;
    const hasExplicitInstrument = record.instrumentType != null && record.instrumentType !== "";
    if (!hasExplicitInstrument) {
      record.instrumentSource = "legacy";
      delete record.instrumentRuleId;
      delete record.instrumentAsOf;
      return;
    }
    const code = cleanCode(record.code);
    const instrumentType = normalizeTradeInstrumentType(record);
    const existing = existingById.get(String(record.id || ""));
    const sameIdentity = existing
      && cleanCode(existing.code) === code
      && normalizeTradeInstrumentType(existing) === instrumentType
      && toCompactDate(existing.tradeDate || existing.date) === toCompactDate(record.tradeDate || record.date);
    if (sameIdentity) {
      record.market = existing.market || "unknown";
      record.instrumentSource = existing.instrumentSource || "user";
      record.reviewStatus = existing.reviewStatus;
      record.reviewReasons = unique([
        ...normalizeReviewReasons(existing.reviewReasons),
        ...normalizeReviewReasons(record.reviewReasons),
      ]);
      if (hasTrustedOfficialInstrumentProvenance(existing)) {
        record.instrumentRuleId = existing.instrumentRuleId;
        record.instrumentAsOf = existing.instrumentAsOf;
      } else {
        delete record.instrumentRuleId;
        delete record.instrumentAsOf;
      }
      return;
    }
    pendingCodes.add(code);
    pendingIndexes.push(index);
  });

  const resolution = pendingIndexes.length
    ? await resolveOfficialInstruments([...pendingCodes])
    : { profiles: new Map(), warnings: [], dataQuality: { degraded: false } };
  for (const index of pendingIndexes) {
    const record = records[index];
    const code = cleanCode(record.code);
    const profile = resolution.profiles.get(code);
    const tradeDate = toCompactDate(record.tradeDate || record.date);
    const listedForTrade = !profile?.listingDate || !tradeDate || tradeDate >= profile.listingDate;
    record.reviewReasons = withoutSystemInstrumentReviewReasons(record.reviewReasons);
    delete record.reviewStatus;
    if (profile && listedForTrade) {
      record.market = profile.market;
      record.instrumentType = profile.instrumentType;
      record.instrumentSource = "official";
      record.instrumentRuleId = profile.instrumentRuleId;
      record.instrumentAsOf = profile.instrumentAsOf;
    } else {
      record.instrumentSource = "user";
      delete record.instrumentRuleId;
      delete record.instrumentAsOf;
      record.reviewReasons.push(profile && !listedForTrade
        ? `成交日早於官方商品掛牌日 ${compactToIsoDate(profile.listingDate)}，分類保留待覆核`
        : "商品分類尚未由後端官方商品主檔確認");
    }
  }
  return {
    payload: { ...source, records },
    warnings: resolution.warnings,
    dataQuality: resolution.dataQuality,
  };
}

// ---- sidecar JSON 的統一載入：只有「檔案不存在」才是空白的第一次啟動 ----
// 舊寫法 catch 全吞成 {}，於是防毒隔離／OneDrive 鎖檔／磁碟錯誤一次，
// 月營收／EPS 的歷史累積（官方只回最新一期，過去是 App 一天一天存下來的）就被下一次 save
// 用空物件蓋掉，而且沒有任何訊息。現在：ENOENT → 空物件可寫；壞 JSON → 另存 .corrupt-* 副本、
// 標唯讀；其他 I/O 錯誤 → 唯讀。唯讀期間記憶體照常運作（看盤不受影響），只是不落盤，
// /api/health 的 sidecars 會說出來。
const sidecarState = {
  fundamentals: { readOnly: false, reason: "" },
  surveillance: { readOnly: false, reason: "" },
  risk: { readOnly: false, reason: "" },
};

async function loadSidecarJson(path, label) {
  let raw;
  try {
    raw = await readFile(path, "utf8");
  } catch (error) {
    if (error?.code === "ENOENT") return { value: {}, readOnly: false, reason: "" };
    console.warn(`[Stock1] ${label} 讀取失敗（${error?.code || error?.message}），本輪改為唯讀，不會覆寫原檔。`);
    return { value: {}, readOnly: true, reason: coarsePersistenceErrorCode(error) };
  }
  try {
    return { value: JSON.parse(raw) || {}, readOnly: false, reason: "" };
  } catch {
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    await copyFile(path, `${path}.corrupt-${stamp}`).catch(() => {});
    console.warn(`[Stock1] ${label} 內容不是有效 JSON，已另存 .corrupt-${stamp} 副本；本輪唯讀，不會覆寫原檔。`);
    return { value: {}, readOnly: true, reason: "corrupt" };
  }
}

function sidecarReadOnlyWarning(label) {
  console.warn(`[Stock1] ${label} 目前唯讀（讀取失敗保護），本輪沒存。重啟後若檔案已修復會恢復寫入。`);
}


const REFERENCE_SOURCES = {
  twse: {
    label: "上市",
    url: "https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL",
    normalize: normalizeDailyTwse,
  },
  tpex: {
    label: "上櫃",
    url: "https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes",
    normalize: normalizeDailyTpex,
  },
};

function parseReferenceSnapshot(marketKey, rows, previous) {
  const source = REFERENCE_SOURCES[marketKey];
  if (!Array.isArray(rows) || !rows.length) throw new Error(`${source.label}整批收盤回傳空資料`);
  const byCode = new Map();
  for (const row of rows) {
    // 除權息日的漲跌欄是可解析的 "0.0000"，要用官方參考價校正基準（見 applyCorporateActionQuoteBaseline）。
    const quote = applyCorporateActionQuoteBaseline(source.normalize(row));
    if (quote.code && Number.isFinite(quote.price)) byCode.set(quote.code, quote);
  }
  if (!byCode.size) throw new Error(`${source.label}整批收盤沒有有效代號與價格`);
  assertReasonableSnapshotSize(source.label, byCode.size, previous?.validCount || 0);
  return {
    byCode,
    count: rows.length,
    validCount: byCode.size,
    asOf: resolveMarketCloseDate({ byCode }) || "",
    fetchedAt: new Date().toISOString(),
  };
}

async function loadReferenceMarket(marketKey) {
  const source = REFERENCE_SOURCES[marketKey];
  return loadWithLastGood(referenceMarketCache[marketKey], {
    ttlMs: REFERENCE_TTL_MS,
    retryMs: REFERENCE_RETRY_MS,
    load: async (previous) => parseReferenceSnapshot(marketKey, await fetchJson(source.url), previous),
  });
}

// 上市／上櫃各自 single-flight＋last-good。單一市場失敗時回部分成功與明確 warning；
// 只有兩市場都冷失敗才硬失敗。日期未對齊也視為 provisional，短 TTL 重試落後市場。
async function getReferenceData() {
  const now = Date.now();
  if (referenceCache.value && referenceCache.expiresAt > now) return referenceCache.value;
  if (referenceInFlight) return referenceInFlight;
  referenceInFlight = (async () => {
    const [twse, tpex] = await Promise.all([
      loadReferenceMarket("twse"),
      loadReferenceMarket("tpex"),
    ]);
    const results = { twse, tpex };
    const byCode = new Map();
    const warnings = [];
    const markets = {};
    for (const marketKey of ["twse", "tpex"]) {
      const result = results[marketKey];
      const source = REFERENCE_SOURCES[marketKey];
      if (result.value) {
        for (const [code, quote] of result.value.byCode) byCode.set(code, quote);
      }
      markets[marketKey] = {
        available: Boolean(result.value),
        stale: result.status === "stale",
        status: result.status,
        count: result.value?.count || 0,
        validCount: result.value?.validCount || 0,
        asOf: result.value?.asOf ? compactToIsoDate(result.value.asOf) : null,
        fetchedAt: result.value?.fetchedAt || null,
      };
      if (result.status === "stale") {
        const asOf = result.value?.asOf ? compactToSlashDate(result.value.asOf) : "日期不明";
        warnings.push(`${source.label}整批收盤暫時抓取失敗（${result.error}），已沿用 ${asOf} 的最近成功資料。`);
      } else if (result.status === "unavailable") {
        warnings.push(`${source.label}整批收盤抓取失敗（${result.error}），目前結果暫時不含${source.label}市場。`);
      }
    }
    if (!byCode.size) {
      const errors = [twse.error, tpex.error].filter(Boolean).join("；");
      throw new Error(`上市與上櫃整批收盤皆無法取得${errors ? `：${errors}` : ""}`);
    }

    const twseDate = twse.value?.asOf || "";
    const tpexDate = tpex.value?.asOf || "";
    // 上櫃除權息日的股票以前在這裡就結構性消失（見 restoreTpexCorporateActionBaselines）。
    // 只改合併後的 byCode，不動各市場的 last-good 快照。
    if (tpex.value) await restoreTpexCorporateActionBaselines(byCode, tpexDate, warnings);
    const datesKnown = Boolean(twseDate && tpexDate);
    const datesAligned = datesKnown && twseDate === tpexDate;
    if (twse.value && tpex.value && !datesKnown) {
      warnings.push("上市與上櫃整批收盤資料缺少可驗證的資料日，目前結果視為暫時資料。");
    } else if (twse.value && tpex.value && !datesAligned) {
      warnings.push(`上市與上櫃整批收盤資料日尚未對齊（上市 ${compactToSlashDate(twseDate)}、上櫃 ${compactToSlashDate(tpexDate)}），稍後會自動補齊。`);
      const laggingKey = twseDate < tpexDate ? "twse" : "tpex";
      referenceMarketCache[laggingKey].expiresAt = Math.min(
        referenceMarketCache[laggingKey].expiresAt,
        Date.now() + REFERENCE_RETRY_MS,
      );
    }
    const coverageComplete = Boolean(
      twse.value && tpex.value &&
      twse.status === "fresh" && tpex.status === "fresh" &&
      datesAligned
    );
    const degraded = !coverageComplete;
    const finishedAt = Date.now();
    const fullExpiry = Math.min(
      referenceMarketCache.twse.expiresAt || finishedAt + REFERENCE_TTL_MS,
      referenceMarketCache.tpex.expiresAt || finishedAt + REFERENCE_TTL_MS,
    );
    const value = {
      byCode,
      counts: {
        twse: twse.value?.count || 0,
        tpex: tpex.value?.count || 0,
      },
      warnings: unique(warnings),
      degraded,
      coverageComplete,
      markets,
    };
    referenceCache = {
      expiresAt: degraded ? finishedAt + REFERENCE_RETRY_MS : fullExpiry,
      value,
    };
    return value;
  })().finally(() => {
    referenceInFlight = null;
  });
  return referenceInFlight;
}

// 一律走官方 OpenAPI（openapi.twse.com.tw / tpex.org.tw/openapi）：
// 網頁版 www.twse.com.tw 對程式化請求有反爬蟲、會回 403。
const openapiHeaders = {
  "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
  "accept": "application/json",
};

const {
  fundamentalsSourceState, resetFundamentalsSourceCacheForTest, fundamentalsHistoryPath,
  loadFundamentalsHistory, saveFundamentalsHistory, getMonthlyRevenue, getQuarterlyEps,
  getValuations, appendDividendHistory, buildFundamentals, getDividendSchedule,
  peekDividendSchedule, currentHistory, dividendWrites, pendingDividendWrites
} = createFundamentals({
  dataDir, writeFileAtomic, trackBackgroundTask, parsePercentNumber,
  assertReasonableSnapshotSize, getCompanyDirectory, sidecarState, loadSidecarJson,
  sidecarReadOnlyWarning, openapiHeaders
});

const { takeMisToken, configureMisBudgetForTest, fetchMisQuotesBudgeted, fetchMisQuotes, quoteExpiry } = createMisFeed({
  fetchJson, misTestDefaults: process.env.NODE_ENV === "test",
});

const {
  surveillanceHistoryPath, loadSurveillanceHistory, survFetchRecords, getSurveillanceBoard,
  getSurveillanceBoardSingleFlight, cachedBoard
} = createSurveillanceBoard({
  dataDir, getTradingCalendarEvidence, writeFileAtomic, sidecarState, loadSidecarJson,
  sidecarReadOnlyWarning, getReferenceData, openapiHeaders, fetchMisQuotes,
  resolveMarketCloseDate
});
const { loadRiskSourceMemory, getRiskSets } = createMarketRisk({
  dataDir, cachedHolidayRows, writeFileAtomic, trackBackgroundTask, sidecarState,
  loadSidecarJson, sidecarReadOnlyWarning, loadSurveillanceHistory
});

const {
  getFubonStockClient, closeFubonClient, closeAllFubonClients, readyClient, stopSessionStream, stopAllStreams,
} = createBrokerClients({
  brokerCertFilePath: credentials => brokerCertFilePath(credentials),
  withPromiseTimeout,
  isCurrent: (id, version) => lifecycleStatus === "ready" && dbCache?.brokerCredentials?.[id]?.updatedAt === version,
});
const {
  encryptJson, decryptJson, brokerCertFilePath, resolveBrokerCertPath, safeBrokerCredentialStatus,
  getUserBrokerCredentials, getBrokerSettingsStatus, saveBrokerSettings, deleteBrokerSettings,
} = createBrokerCredentials({ dataDir, appSecret, usingDefaultAppSecret, loadDb, commitDbMutation, closeFubonClient });
const apiBrokerStream = createBrokerFeed({
  readyClient, requestPublicOrigin, jsonResponse,
  sessionActive: (id, sessionId, now) => dbCache.sessions.some(s =>
    s.id === sessionId && s.userId === id && Date.parse(s.expiresAt) > now),
});

const { getQuotes, getConfiguredBrokerQuotes, getDataProvider } = createQuoteProviders({
  dataSourceLabels, normalizeDataSource, safeBrokerCredentialStatus, getUserBrokerCredentials,
  fetchJson, withPromiseTimeout, getMarketSummary, getCompanyDirectory,
  computeTurnoverPct, peekDividendSchedule, getReferenceData, mapLimit,
  closeFubonClient, getFubonStockClient, fetchMisQuotesBudgeted, quoteExpiry,
});

async function getBrokerTestQuote(auth, code = "2330") {
  return getConfiguredBrokerQuotes([code], auth);
}

async function buildSourceStatus(auth) {
  const brokerStatus = auth?.user
    ? await getBrokerSettingsStatus(auth.user.id)
    : { configured: false, status: "auth_required" };
  const brokerConfigured = Boolean(brokerStatus.configured);
  return {
    ok: true,
    generatedAt: new Date().toISOString(),
    defaultSource: "official",
    selectedFallback: brokerConfigured ? "" : "official",
    sources: {
      official: {
        key: "official",
        label: "官方資料",
        configured: true,
        available: true,
        status: "ready",
        refreshSeconds: 10,
        description: "TWSE MIS 即時/收盤報價，搭配 TWSE/TPEx 官方收盤與歷史資料。",
      },
      broker: {
        key: "broker",
        label: "券商資料",
        configured: brokerConfigured,
        available: brokerConfigured,
        status: brokerStatus.status || (brokerConfigured ? "configured" : "not_configured"),
        refreshSeconds: 10,
        provider: brokerStatus.provider || "fubon",
        providerLabel: brokerStatus.providerLabel || "富邦新一代 API",
        description: brokerConfigured
          ? "已設定富邦新一代 API；只讀取行情，不接下單、庫存或帳務。"
          : "尚未設定富邦 API。切到券商資料時會自動回官方資料，避免誤會。",
        message: brokerConfigured ? "券商 API 已設定" : "券商 API 未設定",
        updatedAt: brokerStatus.updatedAt || "",
      },
    },
  };
}

const { getInstitutionalData } = createInstitutional({ defaultCodes });
const { normalizeTpexMarginRow, getMarginData } = createMargin({ defaultCodes, parsePercentNumber });
const { getDayTradeStats, loadChipSources } = createChipSignals({ getInstitutionalData, getMarginData, getDividendSchedule });

// 一年份交易日。以前是 15：成績單永遠「累計 ≤15 天」，同一天 40~60 檔共享大盤 beta，
// 有效樣本 ≈ 天數，15 天的 95% 信賴區間約 ±8 個百分點——50% 與 57% 分不開，卻一個染色一個不染。
// 這是成績單的讀取窗口；儲存的歷史不再依份數裁剪。
const OVERNIGHT_SNAPSHOT_LIMIT = 260;
async function buildOvernightSignalsUncached({
  dateCompact = "", maxPerGroup = 20, maxCandidates = 260, persistSnapshot = true,
  reference, latestDate,
} = {}) {
  const riskSets = await getRiskSets(latestDate);
  // 籌碼標籤來源（法人、融資券、當沖、除權息預告）：只標示不進評分，抓不到就少那一類，不擋掃描。
  const chipSources = await loadChipSources(latestDate);

  // 上市與上櫃的整批收盤檔更新時間不同（傍晚常出現上櫃已更新、上市還是前一日）。
  // 落後的市場會被日期過濾掉，清單只剩半個市場——必須明確警示，避免誤判「今天訊號特別少」。
  const exchangeLatest = new Map();
  for (const quote of reference.byCode.values()) {
    const quoteDate = toCompactDate(quote.asOf || quote.rawDate);
    if (!quoteDate) continue;
    if (quoteDate > (exchangeLatest.get(quote.exchange) || "")) exchangeLatest.set(quote.exchange, quoteDate);
  }
  const laggingMarkets = [...exchangeLatest.entries()]
    .filter(([, date]) => date < latestDate)
    .map(([exchange]) => (exchange === "TWSE" ? "上市" : "上櫃"));

  const candidates = preselectQuotes(reference, riskSets, latestDate, maxCandidates).map(quote => ({ ...quote }));
  const candidatePool = freezeVerificationCandidates(candidates, reference);
  const companyDirectory = await getCompanyDirectory();
  const issuedShares = companyDirectory.issuedShares;
  // 卡片旁的「近 30 日回測」是歷史統計，必須跑在還原權息後的序列上，
  // 否則除權息當天的機械性跳空會被算成真實跌幅，直接墊高 brokeMinus2Rate、壓低達成率。
  const [, corporateActionCoverage] = await Promise.all([
    loadFundamentalsHistory(),
    // 下面 getStockHistory 開了 fallbackRange "1y"，補齊範圍要跟得上最遠可能退到的月份。
    ensureCorporateActionResults(compactMonthsBefore(latestDate, CORPORATE_ACTION_RESULT_FALLBACK_MONTHS), latestDate),
  ]);
  const unresolvedToday = [];
  const inputEvidence = [];
  const enriched = await mapLimit(candidates, 3, async (quote, index) => {
    const failedMonths = [];
    const sourceEvidence = {};
    let history = await getStockHistory(quote, latestDate, 4, {
      failedMonths, sourceEvidence, requireSourceSuccess: true,
      allowExternalFallback: true,
      fallbackMinRows: 60,
      fallbackRange: "1y",
    });
    history = appendTodayCloseBar(history, quote, latestDate);
    const evidence = { ...candidatePool[index], sourceEvidence,
      sourceAsOf: quote.asOf || null, outcome: 'data-insufficient', failedMonths: failedMonths.map(item => item.month),
      historyFingerprint: createHash('sha256').update(stableJson(history.map(({observedAt,...row}) => row))).digest('hex'),
      observedAt: history.map(row => row.observedAt).filter(Boolean).sort().at(-1) || null };
    inputEvidence.push(evidence);
    // 訊號判定與歷史統計都跑在還原權息後的序列上（D-02）。
    // 沒還原時 computeMetrics 的「前一根收盤」是除權息**前**的價格，算出來的是一個機械性
    // 跌幅而不是真實漲跌——同一天同一檔因此有兩個漲跌幅：候選池用交易所口徑的
    // quote.previousClose（＝參考價），metrics 用前一根 close。還原後前一根 close 就是官方
    // 參考價，兩個數字終於是同一件事。
    // 今天那一根本身永遠不會被還原：factor 從 1 起算、事件當根在 factor 更新前就寫入，
    // 所以卡片上的開高低收與成交量仍是真實成交數字（pinned in overnight-back-adjust.test）。
    const officialActions = corporateActionHistoryForCode(quote.code, history[0]?.date, history.at(-1)?.date);
    evidence.corporateActionsFingerprint = createHash("sha256").update(stableJson(officialActions)).digest("hex");
    evidence.issuedShares = issuedShares.get(quote.code) ?? null;
    const adjustOptions = { allowHeuristicFallback: isOrdinaryStock(quote) };
    const adjustments = resolveCorporateActionAdjustments(history, officialActions, adjustOptions);
    // 交易所說「今天有事件」但比率算不出來 → 還原不會發生，changePct 就退回機械性跌幅，
    // 而且畫面上毫無跡象。與波段掃描同一條規則：算不出來就不給結論，寧可少一檔。
    // 實測 2026-07-24（260 檔／31,137 根 K）：unresolved 只佔 0.016%，落在訊號日的 0 檔。
    if ((adjustments.unresolvedIndices || []).includes(history.length - 1)) {
      unresolvedToday.push(quote.code);
      evidence.reason = "corporate-action-unresolved";
      return [];
    }
    const adjustedHistory = applyPriceAdjustments(history, adjustments);
    const metrics = computeMetrics(adjustedHistory);
    if (!metrics || toCompactDate(metrics.date) !== latestDate) {
      evidence.reason = metrics ? 'history-stale' : 'history-insufficient';
      return [];
    }
    evidence.outcome = "condition-not-met";
    metrics.turnover = computeTurnoverPct(metrics.volumeLots, issuedShares.get(metrics.code) ?? NaN);
    // 訊號日本身就是事件日時，畫面上的漲跌幅是相對參考價算的，要說出來——
    // 使用者對照券商 App 看到的是同一個口徑，但對照「昨天的收盤價」會兜不起來。
    const todayAdjustment = adjustments.get(adjustedHistory.length - 1) || null;
    const basisTag = !todayAdjustment ? "" :
      String(todayAdjustment.source || "").startsWith("heuristic") ? "疑似公司行動・漲跌為估算" : "除權息日・漲跌對參考價";
    // 量比的兩道門檻（強勢續攻 ≥1.5、爆量高危 ≥3）拿的是「今日量 ÷ 前 N 日均量」。配股／現增
    // 會改變股數，事件前的量要按同一個倍數放大才可比；倍數推導不出來時沿用 1，均量偏低、
    // 量比就**偏高**——失效方向是「不該出現的標的出現了」。官方那張表分不出配股與現增
    // （見 D-29），所以只能標示不能修正；20 根是量比視窗的長度。
    const volumeUnknown = (adjustments.shareFactorUnknownIndices || [])
      .some((index) => index >= history.length - 20);
    return evaluateGroups(metrics).map((groupInfo) => {
      evidence.outcome = "selected";
      const pick = buildPick(metrics, groupInfo, null, summarizeRecentBacktest(adjustedHistory, groupInfo.group, 30));
      if (basisTag) {
        pick.riskTags = [...pick.riskTags, basisTag];
        pick.corporateActionBasis = { source: todayAdjustment.source, referencePrice: metrics.previousClose };
      }
      if (volumeUnknown) pick.riskTags = [...pick.riskTags, "配股比率未公告・量比偏高"];
      return pick;
    });
  });

  const picks = enriched.flat();
  // 注意/處置/變更交易股保留並標示（前端可切換隱藏）。
  for (const pick of picks) {
    pick.surveillance = riskSets.surveillance.get(pick.code) || null;
    pick.chips = buildChipTags(chipSources, pick.code, pick.volumeLots);
    pick.dividendAhead = dividendAheadFor(pick.code, chipSources.dividends, latestDate);
  }
  const groups = groupPicks(picks, maxPerGroup);
  inputEvidence.sort((a,b) => `${a.exchange}:${a.code}`.localeCompare(`${b.exchange}:${b.code}`));
  const readyCount = inputEvidence.filter(item => item.outcome !== 'data-insufficient').length;
  const scanQuality = { candidateCount: candidates.length, completedCount: inputEvidence.length,
    readyCount, coverageRate: candidates.length ? roundTo(readyCount / candidates.length * 100) : 100,
    // 完整 terminal accounting 與成功率分開；已有可評估結果可發布 degraded，全部失敗仍不可冒充零訊號。
    reliable: inputEvidence.length === candidates.length && (readyCount > 0 || inputEvidence.every(item =>
      item.sourceEvidence.official.every(source => source.status !== 'failed')
      || ['success', 'confirmed-empty'].includes(item.sourceEvidence.fallback.status))),
    corporateActionResultsComplete: !corporateActionCoverage?.degraded };
  const body = {
    ok: true,
    generatedAt: new Date().toISOString(),
    asOf: compactToIsoDate(latestDate),
    source: "證交所／櫃買中心官方收盤＋官方歷史",
    universe: "上市櫃普通股",
    riskPolicy: "注意股、處置股、變更交易改為標示、不再排除（前端可切換隱藏）；低流動性只標示",
    formulaVersion: OVERNIGHT_FORMULA_VERSION,
    candidateCount: candidates.length,
    surveillanceCount: picks.filter((p) => p.surveillance).length,
    provisional: !reference.coverageComplete || !scanQuality.reliable,
    requestScope: { maxCandidates, maxPerGroup }, sourceTimes: sourceTimesFor(reference), candidatePool, inputEvidence, scanQuality,
    coverage: {
      complete: Boolean(reference.coverageComplete),
      markets: reference.markets,
    },
    warnings: unique([
      ...(reference.warnings || []),
      ...(companyDirectory.warnings || []),
      ...riskSets.warnings,
      ...(laggingMarkets.length
        ? [`${laggingMarkets.join("、")}的收盤資料尚未更新到 ${compactToSlashDate(latestDate)}，這份清單暫時只涵蓋已更新的市場，稍晚會自動補齊。`]
        : []),
      // 訊號判定與卡片旁的「近 30 日回測」都跑在還原後的序列上（D-02）；來源沒抓齊時，
      // 除權息當天的機械性跳空會被算成真實跌幅，回測百分比偏低、當天的訊號也可能整個跑掉。
      ...(corporateActionCoverage?.degraded
        ? ["官方除權除息計算結果表這一輪有部分月份沒抓到，除權息當天的漲跌幅與近 30 日回測數字可能失真；資料會在下一輪補齊。"]
        : []),
      // 「交易所說有事件、我們算不出比率」的股票被排除了，要說出來——否則使用者只會
      // 發現某一檔今天莫名其妙不見了。
      ...(unresolvedToday.length
        ? [`${unresolvedToday.length} 檔今天有官方公司行動但參考價尚未取得（${unresolvedToday.slice(0, 5).join("、")}${unresolvedToday.length > 5 ? "…" : ""}），這些暫時不列入清單，公告補齊後會自動恢復。`]
        : []),
    ]),
    groups,
  };

  if (!dateCompact && persistSnapshot) {
    try { body.publication = await saveSignalSnapshot(body); }
    catch { body.publication = { kind: 'not-persisted' }; body.warnings.push('正式隔日沖快照暫時無法儲存，將在下次更新重試。'); }
  }
  return body;
}

async function buildOvernightSignals({ dateCompact = "", maxPerGroup = 20, maxCandidates = 260, persistSnapshot = true } = {}) {
  const reference = await getReferenceData();
  const latestDate = dateCompact || [...reference.byCode.values()]
    .map((quote) => toCompactDate(quote.asOf || quote.rawDate))
    .filter(Boolean)
    .sort()
    .at(-1);
  const shouldPersistSnapshot = !dateCompact && persistSnapshot;
  const cacheKey = `${latestDate}:${maxPerGroup}:${maxCandidates}:${shouldPersistSnapshot ? "persist" : "read"}:${verificationModelKey(currentVerificationIdentity("overnight"))}`;
  const cached = getFreshTtlCacheEntry(overnightCache, cacheKey);
  if (cached) { cached.value = await confirmVerificationBody(cached.value); return cached.value; }
  return singleFlight(overnightInFlight, cacheKey, async () => {
    const body = await buildOvernightSignalsUncached({
      dateCompact,
      maxPerGroup,
      maxCandidates,
      persistSnapshot,
      reference,
      latestDate,
    });
    setBoundedDateCache(overnightCache, cacheKey, {
      expiresAt: Date.now() + (reference.coverageComplete && body.publication?.kind !== "not-persisted" ? 5 * 60 * 1000 : REFERENCE_RETRY_MS),
      value: body,
    }, OVERNIGHT_CACHE_MAX_ENTRIES);
    return body;
  });
}

// 一輪一cohort、四檔、最多三月份。Calendar 3 + action 3 + price 4×3×2(含retry) <= 30來源呼叫。
// 沿用已有月cache/single-flight；完成的逐檔證據存DB，不因LRU淘汰或日後來源修訂而重抓。
let verificationBenchmarkFlight = null;
const BENCHMARK_RETRY_MS = 10 * 60 * 1000;
function queueVerificationBenchmark() {
  if (shutdownRequested) return null;
  if (verificationBenchmarkFlight) return verificationBenchmarkFlight;
  const task = Promise.resolve().then(()=>runVerificationBenchmarkBatch());
  verificationBenchmarkFlight = trackBackgroundTask(task,'固定期間候選池觀察');
  void task.finally(()=>{if(verificationBenchmarkFlight===task)verificationBenchmarkFlight=null;}).catch(()=>{});
  return task;
}

async function runVerificationBenchmarkBatch() {
  if (shutdownRequested) return {status:'stopped'};
  const db = await loadDb(), now = Date.now();
  const store = db.verificationBenchmarks || {memos:{},cursor:''};
  const work = authoritativeBenchmarkCaptures(db).map(capture=>({capture,key:benchmarkMemoKey(capture)}))
    .filter(({key})=>store.memos?.[key]?.status !== 'complete' && !(store.memos?.[key]?.retryAt > now));
  if (!work.length) return {status:'idle'};
  const after = work.findIndex(item=>item.key === store.cursor);
  const {capture,key} = work[(after+1) % work.length];
  const spec = fixedBenchmarkSpec(capture.strategy);
  const prior = store.memos?.[key];
  const memo = cloneJson(prior || {captureId:capture.captureId,inputFingerprint:capture.inputFingerprint,
    modelKey:benchmarkModelKey(capture,spec),benchmarkSpec:spec,capture:cloneJson(capture),observations:[],cursor:0,status:'pending'});
  // 完成的calendar及capture證據也不會在後續批次被來源修訂替换。
  const frozen = memo.capture;
  const from = toCompactDate(frozen.tradeDate || '');
  const at = new Date(now), taipei = new Date(now+8*60*60*1000);
  const today = toTaipeiCompactDate(at);
  const closedThrough = taipei.getUTCHours()*60+taipei.getUTCMinutes() >= 13*60+35 ? today : addDaysCompact(today,-1);
  let attempted = 0;
  try {
    if (!memo.calendar) {
      const tradingDays=[],coveredMonths=[],monthEvidence={};
      for(let i=0;i<3;i++) {
        const month=addMonthsCompact(from,i).slice(0,6);
        if(month>closedThrough.slice(0,6))break;
        const evidence=await getSwingHistoricalCalendar(month+'01',month+'01',{includeSourceEvidence:true});
        coveredMonths.push(month);tradingDays.push(...evidence.tradingDays.filter(day=>day<=closedThrough));
        Object.assign(monthEvidence,evidence.monthEvidence);
        const sourceThrough=Object.values(monthEvidence).map(row=>row.coveredThrough).filter(Boolean).sort().at(-1) || '';
        const calendar={tradingDays:unique(tradingDays).sort(),coveredMonths:[...coveredMonths],monthEvidence:cloneJson(monthEvidence),
          through:sourceThrough<closedThrough?sourceThrough:closedThrough,source:spec.calendarVersion,computedAt:at.toISOString()};
        memo.calendarAttempt=calendar;
        if(benchmarkPeriod(frozen,calendar,spec)){memo.calendar=calendar;break;}
      }
      if(!memo.calendar) throw new Error('official-session-horizon-unavailable');
    }
    const period=benchmarkPeriod(frozen,memo.calendar,spec);
    const months=[];
    for(let month=period.entryDate.slice(0,6);month<=period.exitDate.slice(0,6);month=addMonthsCompact(month+'01',1).slice(0,6))months.push(month);
    const candidates=readCaptureCandidates(frozen)||[];
    const jobs=[];
    for(let walked=0;walked<candidates.length && jobs.length<4;walked++) {
      const index=(memo.cursor+walked)%candidates.length,candidate=candidates[index];
      if(!memo.observations.some(row=>row.code===candidate.code && row.exchange===candidate.exchange && row.status==='complete'))jobs.push({candidate,index});
    }
    if(jobs.some(({candidate})=>candidate.exchange==='TWSE')) {
      await loadFundamentalsHistory(); // 本機讀取；不啟動最新基本面或其他全市場來源。
      for(const month of months)await loadCorporateActionResultMonth(month);
    }
    const outputs=await mapLimit(jobs,2,async({candidate,index})=>{
      attempted++;
      try {
        const rows=[];
        for(const month of months)rows.push(...await fetchStockHistoryMonth(candidate.code,candidate.exchange,month+'01','',{requireSourceSuccess:true}));
        const actionResults={};
        if(candidate.exchange==='TWSE')for(const date of memo.calendar.tradingDays.filter(date=>date>period.entryDate && date<=period.exitDate)) {
          const action=corporateActionResultFor(candidate.code,date);
          // 舊價格歸檔的sealed不證明原response沒有缺欄/重複；借既有完整章，不增加來源。
          if(action && twseHoldingDateCovered(date))actionResults[date]={...cloneJson(action),source:'TWSE-TWT49U',
            observedAt:corporateActionResultMonthState(date.slice(0,6))?.observedAt || null,
            coverage:cloneJson(corporateActionResultMonthState(date.slice(0,6))?.monetaryCoverage || null)};
        }
        return {index,observation:buildFixedHorizonObservation({capture:frozen,candidate,rows,calendar:memo.calendar,benchmarkSpec:spec,actionResults})};
      } catch {
        return {index,observation:{captureId:frozen.captureId,inputFingerprint:frozen.inputFingerprint,modelKey:memo.modelKey,
          code:candidate.code,exchange:candidate.exchange,horizon:spec.horizon,returnBasis:spec.returnBasis,period,
          status:'unavailable',returnPct:null,missingReasons:['official-price-source-unavailable']}};
      }
    });
    for(const {index,observation} of outputs) {
      memo.observations=memo.observations.filter(row=>!(row.code===observation.code && row.exchange===observation.exchange));
      memo.observations.push(observation);memo.cursor=(index+1)%candidates.length;
    }
    memo.result=buildMatchedBenchmark({capture:frozen,observations:memo.observations,benchmarkSpec:spec});
    const completed=memo.observations.filter(row=>row.status==='complete').length;
    memo.status=completed===candidates.length ? 'complete' : memo.observations.length===candidates.length ? 'unavailable' : 'pending';
    memo.reason=memo.status==='unavailable'?'pool-evidence-incomplete':null;
    memo.retryAt=memo.status==='unavailable'?now+BENCHMARK_RETRY_MS:0;
    if(memo.status==='complete')memo.completedAt=at.toISOString();
  } catch(error) {
    memo.status='pending';memo.reason=error.message==='official-session-horizon-unavailable'?error.message:'official-calendar-source-unavailable';
    memo.retryAt=now+BENCHMARK_RETRY_MS;
    memo.result=buildMatchedBenchmark({capture:frozen,observations:memo.observations,benchmarkSpec:spec});
  }
  memo.updatedAt=at.toISOString();
  const storedMemo=prepareCompletedBenchmark(memo);
  const committed = await commitDbMutation(draft=>{
    const current=authoritativeBenchmarkCaptures(draft).find(c=>benchmarkMemoKey(c)===key);
    if(!current || stableJson(draft.verificationBenchmarks?.memos?.[key] || null)!==stableJson(prior || null))return skipDbMutation(false);
    draft.verificationBenchmarks ||= {memos:{},cursor:''};
    draft.verificationBenchmarks.memos[key]=storedMemo;draft.verificationBenchmarks.cursor=key;
    return true;
  });
  return {status:committed ? memo.status : 'discarded',attempted,cursor:memo.cursor,key};
}

async function withVerificationBenchmarks(body,strategy) {
  const benchmarks=summarizeVerificationBenchmarks(await loadDb(),strategy);
  // 回應消費已提交進度；開成績單不等260檔歷史補抓，也不污染原summary快取。
  queueVerificationBenchmark();
  return {...body,benchmarks};
}

async function verificationMeasurementSummary(strategy, calendar = null) {
  let db = await loadDb();
  const now = new Date(); const today = toTaipeiCompactDate(now);
  const taipei = new Date(now.getTime() + 8 * 60 * 60 * 1000);
  const lastClosed = taipei.getUTCHours() * 60 + taipei.getUTCMinutes() >= 13 * 60 + 35 ? today : addDaysCompact(today, -1);
  const fromDate = strategy === 'swing' ? addDaysCompact(today, -90)
    : toCompactDate(authoritativeOvernightSnapshots(db).slice(-OVERNIGHT_SNAPSHOT_LIMIT)[0]?.asOf || today);
  const started = Object.values(db.verificationCaptures || {}).some(m => m.strategy === strategy && m.kind === 'formal' && m.fullRecord);
  if (!calendar && started) calendar = await getTradingCalendarEvidence();
  // 僅使用已確認的官方交易日；不以週一至週五或今天候選池回建未採集日。
  const expectedDates = (calendar?.tradingDays || []).filter(day => day >= fromDate && day <= lastClosed);
  if (started && expectedDates.length) await commitDbMutation(draft => recordCaptureGaps(draft, strategy, expectedDates) ? true : skipDbMutation(false));
  db = cloneJson(await loadDb());
  const manifests = Object.values(db.verificationCaptures || {}).filter(m => m.strategy === strategy);
  for (const capture of Object.values(db.verificationPublications?.captures || {})) {
    if (capture.strategy === strategy && capture.kind === 'formal' && !db.verificationCaptures?.[capture.captureId]) {
      manifests.push({ captureId: capture.captureId, tradeDate: capture.tradeDate, canonical: true, kind: 'formal', status: 'legacy-unknown', fullRecord: false });
    }
  }
  return { db, captureCoverage: { ...summarizeCaptureCoverage(manifests, expectedDates, { fromDate, asOf: lastClosed }),
    expectedDateSource: calendar?.sources?.sessions?.status || 'unavailable',
    expectedDateReason: calendar?.tradingDays?.length ? 'official-session-dates-only' : 'expected-trading-dates-unavailable' },
    population: summarizeVerificationPopulation(db, strategy, { asOf: today, fromDate }) };
}

async function getMaturityCalendar(from, through) {
  const tradingDays = []; const coveredMonths = []; const monthEvidence = {};
  for (let month = from.slice(0,6); month <= through.slice(0,6); month = addMonthsCompact(`${month}01`, 1).slice(0,6)) {
    try {
      const evidence = await getSwingHistoricalCalendar(`${month}01`, `${month}01`, {includeSourceEvidence:true});
      tradingDays.push(...evidence.tradingDays.filter(day => day <= through)); coveredMonths.push(month);
      Object.assign(monthEvidence,evidence.monthEvidence);
    } catch { /* 日曆不足保留unknown，不改用平日或個股K推算。 */ }
  }
  const confirmedThrough = Object.values(monthEvidence).map(row=>row.coveredThrough).filter(Boolean).sort().at(-1) || '';
  return { tradingDays: unique(tradingDays).sort(), coveredMonths, monthEvidence, through: confirmedThrough < through ? confirmedThrough : through, source: 'TWSE-FMTQIK-official-monthly-sessions',
    reason: coveredMonths.includes(from.slice(0,6)) && coveredMonths.includes(through.slice(0,6)) ? null : 'official-calendar-coverage-unknown' };
}

// 首次落盤後才有「此刻已可讀」的上界證據；時間補證不是訊號清單修訂。
// 只在最新 draft 補空白時間，不能用第一次建立時的 entry 覆蓋已推進結果。
async function confirmVerificationPublication(publication) {
  if (publication?.availableConfirmedAt) return unpackPublicationView(publication);
  const availableConfirmedAt = new Date().toISOString();
  try {
    return await commitDbMutation(db => {
      const capture = db.verificationPublications?.captures?.[publication?.captureId];
      if (!capture || capture.inputFingerprint !== publication.inputFingerprint) {
        throw Object.assign(new Error('發布尚未提交或輸入已不同'), { code: 'PUBLICATION_NOT_COMMITTED' });
      }
      if (capture.availableConfirmedAt) return skipDbMutation(cloneJson(unpackPublicationView(capture)));
      // 系統時鐘倒退時不能編造上界；保持未知，待真實時間追上下界後再補證。
      if (Date.parse(availableConfirmedAt) < Date.parse(capture.publicationStartedAt)) return skipDbMutation(cloneJson(unpackPublicationView(capture)));
      const timing = {
        publicationStartedAt: capture.publicationStartedAt,
        availableConfirmedAt, publishedAt: availableConfirmedAt, decisionAvailableAt: availableConfirmedAt,
        publicationTimePrecision: 'confirmed-available-upper-bound', timingReason: null,
      };
      const fillTiming = item => {
        if (item.availableConfirmedAt) return;
        for (const [key,value] of Object.entries(timing)) {
          if (item[key] == null || key === 'publicationTimePrecision' || key === 'timingReason') item[key] = value;
        }
      };
      fillTiming(capture);
      if (db.verificationCaptures?.[capture.captureId]) fillTiming(db.verificationCaptures[capture.captureId]);
      // 訊號清單存的是 blob：解回、補時間、重新壓回同一個 draft 物件
      const storedSignals = readPublicationSignals(capture) || [];
      for (const signal of storedSignals) fillTiming(signal);
      writePublicationSignals(capture, storedSignals);
      for (const snapshot of db.signalSnapshots || []) {
        if (snapshot.captureId !== capture.captureId) continue;
        fillTiming(snapshot);
        for (const signal of snapshot.picks || []) fillTiming(signal);
      }
      for (const entries of Object.values(db.swingVerification || {})) {
        for (const entry of entries) if (entry.captureId === capture.captureId) fillTiming(entry);
      }
      for (const snapshot of Object.values(db.swingSnapshots || {})) {
        if (snapshot.body?.publication?.captureId !== capture.captureId) continue;
        fillTiming(snapshot.body.publication);
        for (const signal of snapshot.body.publication.signals || []) fillTiming(signal);
      }
      return cloneJson(unpackPublicationView(capture));
    });
  } catch (error) {
    if (error?.code !== 'PERSISTENCE_FAILED') throw error;
    // 清單本身已成功落盤；補證失敗不撤銷正式身份，也不回傳失敗 draft 的時間。
    const committed = (await loadDb()).verificationPublications?.captures?.[publication.captureId];
    return cloneJson(unpackPublicationView(committed));
  }
}

async function confirmVerificationCaptures(captureIds) {
  const db = await loadDb();
  for (const captureId of new Set(captureIds.filter(Boolean))) {
    const capture = db.verificationPublications?.captures?.[captureId];
    if (capture && !capture.availableConfirmedAt) await confirmVerificationPublication(capture);
  }
}

async function confirmVerificationBody(body) {
  if (!body?.publication?.captureId || body.publication.availableConfirmedAt) return body;
  return { ...body, publication: await confirmVerificationPublication(body.publication) };
}

// 每天把隔日沖訊號清單存進資料庫，隔天用真實行情驗證表現。
async function saveSignalSnapshot(body) {
  if (!body?.asOf || !body.groups) return;
  const regime = regimeStamp(await getCurrentRegime(body.asOf));
  const publication = await commitDbMutation(db => publishVerification(db, 'overnight', { ...body, regime }));
  invalidateVerifyHistoryCacheForTest();
  return confirmVerificationPublication(publication);
}

async function getOfficialObservationEvidence(quote, signalDate, observationDate) {
  const signal = toCompactDate(signalDate);
  const observation = toCompactDate(observationDate);
  if (!quote || !signal || !observation) return { status: "missing", bar: null, nextDate: "", source: "" };
  const quoteDate = officialSourceDate(quote.rawDate || quote.asOf);
  if (quoteDate === observation && Number.isFinite(quote.price) && quote.price > 0 && officialSessionCandidates([quote]).length) {
    return {
      status: "ok",
      bar: {
        date: observation, open: quote.open, high: quote.high, low: quote.low, close: quote.price, current: quote.price,
        // 交易所昨收：除權息／減資當天就是官方參考價，用來把訊號日基準價換算到同一尺度。
        previousClose: quote.previousClose ?? null,
      },
      nextDate: observation,
      source: quote.source,
      officialDays: officialSessionCandidates([quote]),
      phase: "final",
    };
  }
  if (!quote.exchange) return { status: "missing", bar: null, nextDate: "", source: "" };
  try {
    const rows = await fetchStockHistoryMonth(quote.code, quote.exchange, addMonthsCompact(observation, 0), quote.name);
    const officialDays = officialSessionCandidates(rows).filter(row => row.date > signal);
    const next = rows.find((row) => toCompactDate(row.date) > signal);
    const exact = rows.find((row) => toCompactDate(row.date) === observation);
    if (!exact || !officialSessionCandidates([exact]).length) {
      return { status: "missing", bar: null, nextDate: next ? toCompactDate(next.date) : "", officialDays, source: "official monthly history" };
    }
    return {
      status: "ok",
      bar: {
        date: observation, open: exact.open, high: exact.high, low: exact.low, close: exact.close, current: exact.close,
        previousClose: exact.previousClose ?? null,
      },
      nextDate: observation,
      officialDays,
      source: exact.source || "official monthly history",
      phase: "final",
    };
  } catch (error) {
    return {
      status: "source_error",
      bar: null,
      nextDate: "",
      source: "official monthly history",
      warning: `${quote.code} ${quote.name || ""} 的觀察日行情抓取失敗：${error.message}`.trim(),
    };
  }
}

// 觀察日若是除權息日，要用實測可靠的來源解出「事件後尺度的基準價」。
// 偵測（歸檔 或 計算結果表有這一筆）與量化（比率／官方參考價）分開，判準與波段驗證一致。
// 正常日子這裡不會多打任何請求：沒有候選就直接回空 Map。
async function resolveObservationActionBases(picks, observationCompact, reference) {
  const bases = new Map();
  if (!observationCompact || !Array.isArray(picks) || !picks.length) return bases;
  // 計算結果表既是量化來源、也是比歸檔更完整的偵測來源（歸檔只從部署後累積），所以先補齊當月。
  // 一次請求涵蓋全市場，且有 24 小時／TTL 快取，成本可忽略。
  await ensureCorporateActionResults(compactMonthsBefore(observationCompact, 1), observationCompact);
  const candidates = unique(picks.map((pick) => pick.code).filter(Boolean)).filter((code) => (
    corporateActionHistoryForCode(code, observationCompact, observationCompact).length > 0
    || corporateActionResultFor(code, observationCompact) !== null
  ));
  if (!candidates.length) return bases;
  await mapLimit(candidates, 4, async (code) => {
    // ① 上市：交易所自己算的比率（實測過去 228 筆事件 228 筆都查得到）。
    const ratio = corporateActionResultRatio(code, observationCompact);
    if (ratio !== null) {
      bases.set(code, { ratio, source: "exchange-result" });
      return;
    }
    // ② 上櫃：沒有 TWT49U 對應端點，改查官方逐檔月歷史——那裡的漲跌欄是相對參考價算出來的
    //    正常數字，close − change 就是官方參考價（實測 5/5）。**整批當日收盤不行**，
    //    它的漲跌欄在事件日是中文字串 `"除息"`／`"除權"`。
    const quote = reference?.byCode?.get(code);
    if (!quote?.exchange) {
      bases.set(code, { unresolved: true });
      return;
    }
    try {
      const rows = await fetchStockHistoryMonth(code, quote.exchange, observationCompact, quote.name);
      const exact = rows.find((row) => toCompactDate(row.date) === observationCompact);
      const exchangePreviousClose = Number(exact?.exchangePreviousClose);
      if (Number.isFinite(exchangePreviousClose) && exchangePreviousClose > 0) {
        bases.set(code, { base: exchangePreviousClose, source: "exchange-quote" });
        return;
      }
    } catch {
      // 抓取失敗與「抓到了但欄位被遮」都算解不出來——都不可以拿原始價當基準。
    }
    bases.set(code, { unresolved: true });
  });
  return bases;
}

async function observeSignalSnapshot(snapshot, { allowIntraday = false, reference = null, calendar = null } = {}) {
  const signalCompact = toCompactDate(snapshot?.asOf);
  const picks = Array.isArray(snapshot?.picks) ? snapshot.picks : [];
  const generatedAt = new Date().toISOString();
  if (!signalCompact || !picks.length) {
    return {
      available: false, status: "pending", generatedAt, signalDate: snapshot?.asOf || "",
      observationDate: "", observationPhase: "", expectedSignals: picks.length,
      verifiedSignals: 0, pendingSignals: picks.length, complete: false, rows: [], warnings: [],
    };
  }
  reference ||= await getReferenceData();
  calendar ||= await getTradingCalendarEvidence();
  const todayCompact = toTaipeiCompactDate();
  let resolution = resolveNextTradingDate(signalCompact, calendar);
  let observationCompact = resolution.date;
  const baseWarnings = unique([...(reference.warnings || []), ...(calendar.warnings || [])]);
  if (!observationCompact || observationCompact > todayCompact) {
    return {
      available: false,
      status: "pending",
      generatedAt,
      signalDate: snapshot.asOf,
      observationDate: observationCompact ? compactToIsoDate(observationCompact) : "",
      observationPhase: "pending",
      expectedSignals: picks.length,
      verifiedSignals: 0,
      pendingSignals: picks.length,
      complete: false,
      rows: picks.map((pick) => ({ ...pick, verified: false })),
      warnings: baseWarnings,
      evidence: { calendarSource: resolution.source || "", priceSources: [] },
    };
  }

  const codes = unique(picks.map((pick) => pick.code));
  let quoteBody = null;
  if (allowIntraday && observationCompact === todayCompact) {
    quoteBody = await getQuotes(codes);
  }
  const liveByCode = new Map((quoteBody?.quotes || []).map((quote) => [quote.code, quote]));
  const pickByCode = new Map();
  for (const pick of picks) if (!pickByCode.has(pick.code)) pickByCode.set(pick.code, pick);

  const collectEvidence = async (dateCompact) => {
    const evidenceByCode = new Map();
    await mapLimit(codes, 3, async (code) => {
      const pick = pickByCode.get(code) || {};
      const live = liveByCode.get(code);
      const descriptor = reference.byCode.get(code) || live || {
        code,
        name: pick.name || code,
        exchange: pick.exchange || "",
      };
      const finalExpected = dateCompact < todayCompact || calendar.tradingDays.includes(dateCompact);
      if (!finalExpected && allowIntraday) {
        const intraday = live?.officialIntraday;
        if (intraday && toCompactDate(intraday.date) === dateCompact
          && [intraday.open, intraday.high, intraday.low, intraday.current].every(value => Number.isFinite(value) && value > 0)) {
          evidenceByCode.set(code, {
            status: "ok",
            bar: {
              date: dateCompact,
              open: intraday.open,
              high: intraday.high,
              low: intraday.low,
              close: intraday.current,
              current: intraday.current,
            },
            nextDate: dateCompact,
            source: "TWSE MIS official intraday",
            phase: "intraday",
          });
          return;
        }
      }
      evidenceByCode.set(code, await getOfficialObservationEvidence(descriptor, signalCompact, dateCompact));
    });
    return evidenceByCode;
  };

  let evidenceByCode = await collectEvidence(observationCompact);
  const verifiedOfficialDays = [...evidenceByCode.values()].flatMap(e=>e.officialDays
    || (e.status==='ok' && e.bar?.date===e.nextDate ? [{date:e.nextDate,source:e.source,status:'ok'}] : []));
  let refined = resolveNextTradingDate(signalCompact, { ...calendar, verifiedOfficialDays, requireObservedSessions:true });
  if (!refined.date && observationCompact <= todayCompact) {
    // 最多訊號月及下一月；需要更遠期間時保留pending，不一次補抓全部歷史。
    const nextOfficial=(calendar.tradingDays||[]).filter(day=>day>signalCompact).sort()[0]||'';
    const hint=[observationCompact,nextOfficial,...[...evidenceByCode.values()].map(e=>e.nextDate||'')].filter(day=>day>signalCompact).sort().at(-1)||observationCompact;
    const through=[addDaysCompact(addMonthsCompact(signalCompact,2),-1),todayCompact,hint].sort()[0];
    try {
      const historical=await getSwingHistoricalCalendar(signalCompact,through,{includeSourceEvidence:true});
      calendar={...calendar,...historical};
      refined=resolveNextTradingDate(signalCompact,{...calendar,verifiedOfficialDays,requireObservedSessions:true});
    } catch { /* 失敗保留原證據，不能把缺章當成休市。 */ }
  }
  if (!refined.date) return {
    available:false,status:'pending',generatedAt,signalDate:snapshot.asOf,observationDate:compactToIsoDate(observationCompact),
    observationPhase:'pending',expectedSignals:picks.length,verifiedSignals:0,pendingSignals:picks.length,complete:false,
    rows:picks.map(pick=>({...pick,verified:false})),warnings:baseWarnings,
    unavailableReason:'calendar-coverage-unknown',evidence:{calendarEvidencePolicyVersion:CALENDAR_EVIDENCE_POLICY_VERSION,
      monthEvidence:cloneJson(calendar.monthEvidence||null),calendarSource:'',priceSources:[]},
  };
  resolution = refined;
  if (refined.date && refined.date !== observationCompact && refined.date <= todayCompact) {
    observationCompact = refined.date;
    evidenceByCode = await collectEvidence(observationCompact);
  }

  // 下面判定除權息基準要查官方歸檔，先確保它已載入（未載入時 corporateActionHistoryForCode 只會回空陣列）。
  await loadFundamentalsHistory();
  const actionBaseByCode = await resolveObservationActionBases(picks, observationCompact, reference);
  const tpexHoldingMonth = isHoldingIdentity(snapshot) && picks.some(pick => (pick.exchange || reference.byCode.get(pick.code)?.exchange) === 'TPEx')
    ? await getTpexHoldingActionMonth(observationCompact.slice(0,6)) : null;
  const evidenceWarnings = [...evidenceByCode.values()].map((evidence) => evidence.warning).filter(Boolean);
  const rows = picks.map((pick) => {
    const evidence = evidenceByCode.get(pick.code);
    const signalClose = Number(pick.price);
    const bar = evidence?.bar;
    if (evidence?.status !== "ok" || !bar || !Number.isFinite(signalClose) || signalClose <= 0) {
      return { ...pick, verified: false, pendingReason: evidence?.status || "missing" };
    }
    // 觀察日若是除權息日，價格會機械性跳空，拿訊號日原始收盤當基準會直接記成大跌
    //（配息 5% 就必然觸發 brokeMinus2）。價格觀察換成事件後的同一尺度；含息持有另算貨幣結果。
    //
    // **絕不可用 `bar.previousClose`**（2026-07-27 實測 20260724 的 18 筆真實事件）：
    //   整批當日收盤／上市：`Change` 是 `"0.0000"` 哨兵（12/12）→ previousClose ＝ 當日收盤，
    //     基準價會變成「觀察日自己的收盤」，currentReturn 恆為 0、高低報酬改成相對收盤衡量。
    //   整批當日收盤／上櫃：`Change` 是**中文字串** `"除息"`／`"除權"`（6/6）→ parseNumber 回 null
    //     → 換不了基準 → 退回訊號日收盤 → 假大跌（6435 配息 7.5 元／股價 270 → −2.7%，觸發 brokeMinus2）。
    //   逐檔月歷史／上市：漲跌欄被遮成 `"X0.00"` → 同樣是 null → 假大跌。
    // 四種組合裡只有「逐檔月歷史／上櫃」是對的，所以基準改由 resolveObservationActionBases
    // 用兩個實測可靠的來源解（上市 TWT49U 228/228、上櫃逐檔月歷史 5/5）。
    //
    // 偵測仍然先行、且擴大為「歸檔 或 計算結果表有這一筆」——歸檔只從部署後累積，
    // 而 TWT49U 涵蓋全部歷史（D-43 實測抓到台積電／鴻海／中華電等歸檔完全沒有的事件）。
    // 偵測到卻解不出基準時**不給結論**：標 unverified 讓它留在 pending，
    // 寧可少一筆樣本，也不要把假大跌灌進成績單（partial 不污染分母是既有設計）。
    const action = actionBaseByCode.get(pick.code) || null;
    if (action?.unresolved) {
      return { ...pick, verified: false, pendingReason: "corporate-action-unresolved" };
    }
    // 結果表給的是比率（參考價 ÷ 除權息前收盤），乘在快照價上；快照價與官方收盤的正常差異
    // 因此不會被吸進報酬裡。上櫃走逐檔月歷史時拿到的是絕對的官方參考價。
    const base = action
      ? (action.ratio != null ? signalClose * action.ratio : action.base)
      : signalClose;
    const corporateActionAdjusted = Boolean(action)
      && Math.abs(base / signalClose - 1) > CORPORATE_ACTION_RATIO_TOLERANCE;
    const openReturn = pct((bar.open ?? NaN) - base, base);
    const highReturn = pct((bar.high ?? NaN) - base, base);
    const lowReturn = pct((bar.low ?? NaN) - base, base);
    const closeValue = evidence.phase === "intraday" ? bar.current : bar.close;
    const currentReturn = pct((closeValue ?? NaN) - base, base);
    // 可執行口徑：次日開盤買、當日收盤賣。訊號要等 13:30 後整批收盤資料才算得出來，訊號日收盤是買不到的，
    // 「開盤觀察／收盤觀察」只是價格觀察；這一欄才是散戶真的做得到的交易。
    // 觀察日一價漲停鎖死（整天只有漲停一個成交價）＝開盤就買不到：記 openEntrySkipped、不進這一欄的分母，其他觀察口徑照舊。
    const openEntryLocked = isLimitUpLockedBar({ high: bar.high, low: bar.low, close: bar.close }, { close: base });
    const openEntryReturn = !openEntryLocked && Number.isFinite(bar.open) && bar.open > 0 && Number.isFinite(closeValue)
      ? roundTo(pct(closeValue - bar.open, bar.open), 4) : null;
    let holdingOutcomes;
    if (isHoldingIdentity(snapshot)) {
      const exchange = pick.exchange || reference.byCode.get(pick.code)?.exchange;
      const events = exchange === 'TPEx' && tpexHoldingMonth?.status === 'complete'
        ? tpexHoldingMonth.events.filter(event => event.code === pick.code && event.exDate === observationCompact)
        : holdingActionEvidence(pick.code, observationCompact, Boolean(action));
      const covered = exchange === 'TPEx' ? tpexHoldingMonth?.status === 'complete' && observationCompact <= tpexHoldingMonth.coveredThrough
        : exchange === 'TWSE' && twseHoldingDateCovered(observationCompact);
      const coverage = evidence.phase !== 'intraday' && covered ? 'complete' : 'unknown';
      holdingOutcomes = Object.fromEntries([['open',bar.open],['close',closeValue]].map(([key,price]) => [key,
        modelHoldingOutcome(pick.holdingPosition, { date: observationCompact, price, source: evidence.source }, events, coverage, verificationIdentity(snapshot).costModelVersion)]));
      for (const outcome of Object.values(holdingOutcomes)) outcome.evidence.coverageSource = {
        source: exchange === 'TPEx' ? 'TPEx-exDailyQ' : 'TWSE-TWT49U', scope: 'official-ex-right-dividend-only',
        status: coverage, observationDate: observationCompact, observedAt: tpexHoldingMonth?.observedAt || generatedAt };
    }
    return {
      ...pick,
      verified: true,
      currentPrice: closeValue,
      openReturn,
      highReturn,
      lowReturn,
      currentReturn,
      ...(holdingOutcomes ? { holdingOutcomes, priceObservationIdentity: priceVerificationIdentity('overnight') } : {}),
      hitPlus2: highReturn !== null && highReturn >= 2,
      brokeMinus2: lowReturn !== null && lowReturn <= -2,
      // 可執行勝率（同 nextDayPerformance）：淨報酬 > 0 才算贏；盤中階段 currentReturn 是現價。
      openReturnNet: netReturnPct(openReturn),
      currentReturnNet: netReturnPct(currentReturn),
      winAtOpen: openReturn !== null && netReturnPct(openReturn) > 0,
      winAtClose: currentReturn !== null && netReturnPct(currentReturn) > 0,
      openEntryReturn,
      openEntryReturnNet: netReturnPct(openEntryReturn),
      winAtOpenEntry: openEntryReturn !== null && netReturnPct(openEntryReturn) > 0,
      ...(openEntryLocked ? { openEntrySkipped: "limit-up-locked" } : {}),
      observationSource: evidence.source,
      observationPhase: evidence.phase || "final",
      ...(corporateActionAdjusted
        ? { corporateActionAdjusted: true, adjustedBase: roundTo(base), signalClose: roundTo(signalClose) }
        : {}),
    };
  });
  const verifiedRows = rows.filter((row) => row.verified);
  const pendingRows = rows.filter((row) => !row.verified);
  const phase = verifiedRows.some((row) => row.observationPhase === "intraday") ? "intraday" : "final";
  const status = !verifiedRows.length ? "pending" : pendingRows.length ? "partial" : phase;
  const warnings = unique([
    ...baseWarnings,
    ...(quoteBody?.warnings || []),
    ...evidenceWarnings,
    ...(pendingRows.length
      ? [`${compactToSlashDate(observationCompact)} 觀察日目前已驗證 ${verifiedRows.length}/${rows.length} 檔，其餘官方行情待補。`]
      : []),
  ]);
  return {
    available: verifiedRows.length > 0,
    status,
    generatedAt,
    signalDate: snapshot.asOf,
    observationDate: compactToIsoDate(observationCompact),
    observationCompact,
    observationPhase: phase,
    expectedSignals: rows.length,
    verifiedSignals: verifiedRows.length,
    pendingSignals: pendingRows.length,
    complete: pendingRows.length === 0 && phase === "final",
    rows,
    warnings,
    evidence: {
      calendarSource: resolution.source || "",
      calendarEvidencePolicyVersion: CALENDAR_EVIDENCE_POLICY_VERSION,
      monthEvidence: cloneJson(calendar.monthEvidence || null),
      scheduledDate: resolution.scheduledDate ? compactToIsoDate(resolution.scheduledDate) : "",
      priceSources: unique(verifiedRows.map((row) => row.observationSource)),
    },
    dataQuality: {
      referenceComplete: Boolean(reference.coverageComplete),
      referenceMarkets: reference.markets,
      calendarDegraded: Boolean(calendar.degraded),
    },
  };
}

async function verificationObservation(snapshot, options) {
  const stored = storedObservationFor(snapshot) || storedObservationFor(snapshot, observationIdentityFor(snapshot));
  let observed;
  if (stored) observed = { ...stored, available: true, generatedAt: new Date().toISOString(), signalDate: snapshot.asOf,
    expectedSignals: snapshot.picks.length, verifiedSignals: stored.rows.filter(row => row.verified).length,
    pendingSignals: stored.rows.filter(row => !row.verified).length,
    rows: stored.rows.map((row,index) => ({ ...snapshot.picks[index], ...row })) };
  else if (snapshot.captureId && ![currentVerificationIdentity('overnight'), priceVerificationIdentity('overnight')].some(identity => verificationModelKey(snapshot) === verificationModelKey(identity))) {
    observed = { identity: verificationIdentity(snapshot), available: false, status: 'unavailable', complete: false,
      unavailableReason: 'unsupported-verification-model', rows: [], warnings: ['此評估模型目前不支援補算，保留原版本與輸入。'] };
  } else observed = { ...await observeSignalSnapshot(snapshot, options),
    identity: observationIdentityFor(snapshot), computedAt: new Date().toISOString(),
    kind: snapshot.captureId ? 'forward-observation' : 'retrospective-observation' };
  return { ...observed, modelKey: verificationModelKey(observed.identity),
    captureId: snapshot.captureId || null, inputFingerprint: observationInputFingerprint(snapshot),
    publishedAt: snapshot.publishedAt || null, decisionAvailableAt: snapshot.decisionAvailableAt || null,
    publicationStartedAt: snapshot.publicationStartedAt || null, publicationTimePrecision: snapshot.publicationTimePrecision || 'unknown',
    kind: observed.kind || (snapshot.captureId ? 'forward-observation' : 'legacy-observation') };
}

// 寫回快照的精簡版：只留成績單用得到的欄位（不把整個 pick 與證據再存一份）。一次 mutation 寫全部。
async function persistFinalObservations(entries) {
  const compactRows = (rows) => rows.map((row) => ({
    code: row.code,
    verified: Boolean(row.verified),
    ...(row.pendingReason ? { pendingReason: row.pendingReason } : {}),
    hitPlus2: Boolean(row.hitPlus2),
    brokeMinus2: Boolean(row.brokeMinus2),
    winAtOpen: Boolean(row.winAtOpen),
    winAtClose: Boolean(row.winAtClose),
    openReturn: Number.isFinite(row.openReturn) ? row.openReturn : null,
    highReturn: Number.isFinite(row.highReturn) ? row.highReturn : null,
    currentReturn: Number.isFinite(row.currentReturn) ? row.currentReturn : null,
    ...Object.fromEntries(['currentPrice', 'lowReturn', 'openReturnNet', 'currentReturnNet', 'openEntryReturn', 'openEntryReturnNet', 'winAtOpenEntry', 'openEntrySkipped', 'observationPhase', 'adjustedBase', 'signalClose', 'holdingOutcomes', 'priceObservationIdentity']
      .filter(key => key in row).map(key => [key, row[key]])),
    observationSource: row.observationSource || "",
    ...(row.corporateActionAdjusted ? { corporateActionAdjusted: true } : {}),
  }));
  await commitDbMutation((db) => {
    let changed = false;
    for (const { snapshot, observed } of entries) {
      const version = overnightSnapshotFormulaVersion(snapshot);
      const item = (Array.isArray(db.signalSnapshots) ? db.signalSnapshots : [])
        .find((candidate) => snapshot.captureId ? candidate.captureId === snapshot.captureId
          : candidate.asOf === snapshot.asOf && overnightSnapshotFormulaVersion(candidate) === version && !candidate.captureId);
      if (item && observationInputFingerprint(item) !== observationInputFingerprint(snapshot)) continue;
      if (!item || storedObservationFor(item) || storedObservationFor(item, observed.identity)) continue;
      const memo = {
        formulaVersion: version,
        identity: observed.identity, inputFingerprint: observationInputFingerprint(snapshot),
        kind: snapshot.captureId ? 'forward-observation' : 'retrospective-observation',
        computedAt: observed.computedAt || new Date().toISOString(),
        observationDate: observed.observationDate,
        observationCompact: observed.observationCompact,
        observationPhase: "final",
        status: "final",
        complete: true,
        recordedAt: new Date().toISOString(),
        rows: compactRows(observed.rows || []),
        warnings: observed.warnings || [],
        evidence: observed.evidence || null,
      };
      if (snapshot.captureId && !item.observed) item.observed = memo;
      else (item.observationRevisions ||= []).push({ ...memo, revision: (item.observationRevisions?.length || 0) + 1 });
      changed = true;
    }
    return changed ? true : skipDbMutation(false);
  });
}

function invalidateVerifyHistoryCacheForTest() {
  verifyHistoryCache = { expiresAt: 0, value: null };
}
async function buildVerificationHistory() {
  const now = Date.now();
  let db = await loadDb();
  await confirmVerificationCaptures((db.signalSnapshots || []).slice(-OVERNIGHT_SNAPSHOT_LIMIT).map(snapshot => snapshot.captureId));
  const cacheKey = stableJson({day: toTaipeiCompactDate(), model: currentVerificationIdentity('overnight'), snapshots: db.signalSnapshots || [], captures: db.verificationCaptures});
  if (verifyHistoryCache.value && verifyHistoryCache.expiresAt > now && verifyHistoryCache.key === cacheKey) return verifyHistoryCache.value;
  const generatedAt = new Date().toISOString();
  const allSnapshots = (Array.isArray(db.signalSnapshots) ? db.signalSnapshots : [])
    .slice()
    .sort((a, b) => String(a.asOf).localeCompare(String(b.asOf)));
  const formulaVersions = {};
  for (const snapshot of allSnapshots) {
    const version = overnightSnapshotFormulaVersion(snapshot);
    formulaVersions[version] = (formulaVersions[version] || 0) + 1;
  }
  // 成績單只統計畫面目前使用的公式；舊版保留計數但不可混入分母。
  let snapshots = authoritativeOvernightSnapshots(db).slice(-OVERNIGHT_SNAPSHOT_LIMIT);
  if (!snapshots.length) {
    const measurement = await verificationMeasurementSummary('overnight');
    const cohort = summarizeMatureVerification(measurement.db, 'overnight', { asOf: toTaipeiCompactDate(), population: measurement.population });
    return {
      ok: true,
      generatedAt,
      records: [],
      totals: null,
      formulaVersion: OVERNIGHT_FORMULA_VERSION,
      formulaVersions,
      modelGroups: [], selectedModelKey: verificationModelKey(currentVerificationIdentity("overnight")),
      captureCoverage: measurement.captureCoverage, population: measurement.population,
      cohort, metricCoverage: cohort.headline.metricCoverage,
      message: "尚未累積訊號快照，每天看一次隔日沖清單就會自動記錄。",
    };
  }
  const [reference, calendar] = await Promise.all([getReferenceData(), getTradingCalendarEvidence()]);
  // final 且 complete 的觀察結果不會再變：用快照裡落盤的那份，只重觀察 pending／partial 的日子。
  // 以前每次重建都重觀察全部（260 份 ≈ 5,000 個 code:month 鍵 > historyCache 4,096），冷重建
  // 要抓十幾分鐘，而且哪一天上游抓失敗、那一天就從分母消失——分母損耗跟市場無關、跟伺服器狀態有關。
  let observations = [];
  const finalized = [];
  for (const snapshot of snapshots) {
    const observed = await verificationObservation(snapshot, { allowIntraday: false, reference, calendar });
    observations.push(observed);
    if (observed.status === "final" && observed.complete) finalized.push({ snapshot, observed });
  }
  if (finalized.length) {
    await persistFinalObservations(finalized).catch((error) => {
      console.warn("[Stock1] 成績單觀察結果落盤失敗（下次重建再試）：", error?.message || error);
    });
  }
  const measurement = await verificationMeasurementSummary('overnight', calendar);
  db = measurement.db;
  const previousObservations = new Map(snapshots.map((snapshot,index) => [observationInputFingerprint(snapshot), observations[index]]));
  snapshots = authoritativeOvernightSnapshots(db).slice(-OVERNIGHT_SNAPSHOT_LIMIT);
  observations = snapshots.map(snapshot => storedObservationFor(snapshot) || previousObservations.get(observationInputFingerprint(snapshot))
    || { rows: [], complete: false, status: 'pending', warnings: [] });
  const cohort = summarizeMatureVerification(db, 'overnight', { asOf: toTaipeiCompactDate(), population: measurement.population });
  const records = observations.map((observed, index) => {
    const snapshot = snapshots[index];
    // 長期分母以「檔」為單位去重（與單日摘要一致）：同一檔同日進兩群會貢獻兩筆完全相同的漲跌，樣本虛胖、變異被壓低。
    const perfsAll = observed.rows.filter((row) => row.verified);
    const perfs = dedupeRowsByCode(perfsAll);
    const rowKnownCost = knownPriceCost(observed.identity || snapshot);
    const rowHolding = isHoldingIdentity(observed.identity || snapshot);
    const metricCoverage = overnightMetricCoverage(perfs.map(row => ({ ...row, observationDate: observed.observationDate })), rowKnownCost, rowHolding);
    const count = field => (metricCoverage[field].value ?? 0) * metricCoverage[field].validCount;
    return {
      asOf: snapshot.asOf,
      formulaVersion: overnightSnapshotFormulaVersion(snapshot),
      identity: observed.identity || verificationIdentity(snapshot), modelKey: verificationModelKey(observed.identity || verificationIdentity(snapshot)),
      captureId: snapshot.captureId || null, inputFingerprint: observationInputFingerprint(snapshot),
      publishedAt: snapshot.publishedAt || null, kind: observed.kind || (snapshot.captureId ? 'forward-observation' : 'legacy-observation'),
      regime: regimeBucket(snapshot.regime),
      observationDate: observed.observationDate,
      observationPhase: observed.observationPhase,
      status: observed.status,
      signals: snapshot.picks.length,
      verified: perfs.length,
      duplicatedSignals: perfsAll.length - perfs.length,
      unverified: Math.max(0, snapshot.picks.length - perfsAll.length),
      openEntrySkipped: perfs.filter((row) => row.openEntrySkipped).length,
      openEntryNet: openEntryNetSummary(perfs, rowKnownCost || rowHolding),
      complete: observed.status === "final" && observed.complete,
      pending: observed.status !== "final",
      hitPlus2: count('hitPlus2'), brokeMinus2: count('brokeMinus2'),
      winAtOpen: count('winAtOpen'), winAtClose: count('winAtClose'),
      avgOpenReturn: average(perfs.map((item) => item.openReturn)),
      avgHighReturn: average(perfs.map((item) => item.highReturn)),
      avgCloseReturn: average(perfs.map((item) => item.currentReturn)),
      metricCoverage,
      warnings: observed.warnings,
    };
  });

  // 長期正式統計只納入「觀察日已收盤且全部訊號都完成」的日子；partial 先顯示、不污染分母。
  const currentModelKey = verificationModelKey(currentVerificationIdentity('overnight'));
  const selectedModelKey = records.some(record => record.modelKey === currentModelKey) ? currentModelKey : records.at(-1)?.modelKey;
  const modelGroups = [...new Set(records.map(record => record.modelKey))].map(modelKey => ({ modelKey,
    identity: records.find(record => record.modelKey === modelKey).identity,
    days: records.filter(record => record.modelKey === modelKey).length,
    completeDays: records.filter(record => record.modelKey === modelKey && record.complete).length }));
  const done = records.filter((record) => record.complete && record.modelKey === selectedModelKey);
  const selectedIdentity = records.find(record => record.modelKey === selectedModelKey)?.identity || {};
  const knownCost = knownPriceCost(selectedIdentity) || isHoldingIdentity(selectedIdentity);
  // 同期加權指數（訊號日收盤→觀察日收盤、日等權平均）：抓不到就 null，不擋成績單。
  const taiexHistory = done.length ? await getTaiexHistory().then((result) => result?.value || null).catch(() => null) : null;
  const totals = done.length
    ? {
        ...aggregateOvernightRecords(done),
        netUnavailableReason: knownCost ? null : "legacy-unknown-cost-model",
        indexBenchmark: taiexPeriodBenchmark(taiexHistory, done),
        // 低於 minDays 前端不染色；達到後附以「日」為叢集的 95% 信賴區間，染色看下界。
        minDays: OVERNIGHT_MIN_DAYS,
        // 依「快照建立當天大盤在季線上／下」分層——同一批紀錄拆兩欄，不改任何選股。
        byRegime: Object.fromEntries(["aboveMa60", "nearMa60", "belowMa60", "unknown"].map((bucket) => {
          const subset = done.filter((record) => record.regime === bucket);
          return [bucket, {
            ...aggregateOvernightRecords(subset),
            // 分層也套同一個最小天數與區間——否則會出現「季線下 1 天：開盤賣 60%」，與同一面板的門檻矛盾。
            minDays: OVERNIGHT_MIN_DAYS,
          }];
        })),
      }
    : null;

  const body = {
    ok: true,
    generatedAt,
    formulaVersion: OVERNIGHT_FORMULA_VERSION,
    formulaVersions,
    captureCoverage: measurement.captureCoverage, population: measurement.population,
    cohort, metricCoverage: cohort.headline.metricCoverage,
    records: [...records].reverse(),
    modelGroups, selectedModelKey,
    totals,
    warnings: unique(observations.flatMap((observed) => observed.warnings || [])),
    dataQuality: {
      degraded: Boolean(reference.degraded),
      referenceComplete: Boolean(reference.coverageComplete),
      markets: reference.markets,
    },
    notes: [
      "觀察日依證交所實際交易日／開休市表判定，且只接受日期完全相等的官方 OHLC。",
      "基準＝訊號日收盤。「曾達 +2%／曾破 −2%」看觀察日最高／最低，是盤中曾觸及、不是可實現損益，兩者可同時成立；觀察淨獲利率看「開盤賣／收盤賣」的淨報酬是否 > 0。partial 不納入長期正式統計。",
      `百分比附的 ± 是以「日」為叢集的 95% 信賴區間（同一天的訊號共享大盤走勢，有效樣本≈天數）；累計未滿 ${OVERNIGHT_MIN_DAYS} 天不當結論呈現。`,
      `所有百分比預設為未扣費稅的毛報酬；${VERIFY_COST_NOTE}`,
    ],
  };
  const hasPending = records.some((record) => !record.complete);
  verifyHistoryCache = {
    key: cacheKey,
    expiresAt: now + (hasPending ? 60 * 1000 : 10 * 60 * 1000),
    value: body,
  };
  return body;
}

async function buildSignalVerification() {
  const generatedAt = new Date().toISOString();
  const db = await loadDb();
  await confirmVerificationCaptures((db.signalSnapshots || []).slice(-OVERNIGHT_SNAPSHOT_LIMIT).map(snapshot => snapshot.captureId));
  const snapshots = authoritativeOvernightSnapshots(db);
  const todayCompact = toTaipeiCompactDate();
  const snapshot = [...snapshots]
    .sort((a, b) => String(b.asOf).localeCompare(String(a.asOf)))
    .find((item) => toCompactDate(item.asOf) < todayCompact);
  if (!snapshot) {
    return {
      ok: true,
      available: false,
      generatedAt,
      message: snapshots.length
        ? "最新的訊號是今天收盤後產生的，下一個交易日開盤後就能驗證。"
        : "今天開始記錄每日訊號，下一個交易日起會自動比對隔日表現。",
    };
  }

  const observed = await verificationObservation(snapshot, { allowIntraday: true });
  if (observed.status === 'final' && observed.complete) await persistFinalObservations([{ snapshot, observed }]).catch(error => {
    console.warn('[Stock1] 成績單觀察結果落盤失敗（下次重建再試）：', error?.message || error);
  });
  if (!observed.available) {
    return {
      ok: true,
      ...observed,
      message: observed.unavailableReason === 'unsupported-verification-model' ? observed.warnings[0] : observed.observationDate
        ? `${observed.observationDate} 是實際下一交易日，目前官方行情尚未足以完成驗證。`
        : "尚無法確認下一個實際交易日，稍後會依官方交易日資料自動重試。",
    };
  }
  const verifiedRows = observed.rows.filter((row) => row.verified);
  const unverifiedRows = observed.rows.filter((row) => !row.verified);
  const observationNet = value => knownPriceCost(observed.identity) ? netReturnPct(value) : null;
  const summarize = (items) => ({
    total: items.length,
    hitPlus2: items.filter((row) => row.hitPlus2).length,
    brokeMinus2: items.filter((row) => row.brokeMinus2).length,
    winAtOpen: items.filter((row) => row.winAtOpen).length,
    winAtClose: items.filter((row) => row.winAtClose).length,
    // 可執行口徑：次日開盤買→當日收盤（盤中為現價）賣；一價漲停鎖死的列不進分母。
    openEntryTotal: items.filter((row) => openEntryReturnOf(row) !== null).length,
    openEntrySkipped: items.filter((row) => row.openEntrySkipped).length,
    winAtOpenEntry: items.filter((row) => Number.isFinite(observationNet(openEntryReturnOf(row))) && observationNet(openEntryReturnOf(row)) > 0).length,
    avgOpenEntryReturn: average(items.map((row) => openEntryReturnOf(row))),
    avgOpenEntryReturnNet: observationNet(average(items.map((row) => openEntryReturnOf(row)))),
    avgOpenReturn: average(items.map((row) => row.openReturn)),
    avgOpenReturnNet: observationNet(average(items.map((row) => row.openReturn))),
    avgCurrentReturn: average(items.map((row) => row.currentReturn)),
    avgHighReturn: average(items.map((row) => row.highReturn)),
    // 毛報酬保留原值不動；並陳扣掉來回費稅的估算淨值（見 VERIFY_COST_NOTE）。
    // 隔日沖平均報酬本來就在 ±0.5% 這個量級，0.471% 的成本足以讓正負號翻轉。
    avgCurrentReturnNet: observationNet(average(items.map((row) => row.currentReturn))),
    avgHighReturnNet: observationNet(average(items.map((row) => row.highReturn))),
    ...(isHoldingIdentity(observed.identity) ? { holdingCoverage: Object.fromEntries(['open','close'].map(key => [key,
      holdingOutcomeCoverage(items.map(row => row.holdingOutcomes?.[key]))])),
      holdingMetrics: overnightMetricCoverage(items, false, true) } : {}),
  });
  // 三個分群是平行判定、沒有 else：strongContinuation 的條件是 pullbackReversal 的超集，
  // 所以溫和上漲的紅 K 必定同時進兩群，同一檔會出現兩筆、貢獻完全相同的漲跌結果。
  // 分群統計（summaryByGroup）以 pick 為單位是對的，但整體 summary 的分母必須以「檔」為單位
  // 去重，否則樣本數虛胖、變異數被人為壓低。同檔取分數最高的那筆代表。
  const uniqueVerifiedRows = dedupeRowsByCode(verifiedRows);
  const groups = {};
  for (const row of verifiedRows) {
    groups[row.group] ||= { groupName: row.groupName, rows: [] };
    groups[row.group].rows.push(row);
  }
  const summaryByGroup = Object.fromEntries(
    Object.entries(groups).map(([key, value]) => [key, { groupName: value.groupName, ...summarize(value.rows) }])
  );

  return {
    ok: true,
    ...observed,
    summary: summarize(uniqueVerifiedRows),
    uniqueSignals: uniqueVerifiedRows.length,
    duplicatedSignals: verifiedRows.length - uniqueVerifiedRows.length,
    summaryByGroup,
    rows: verifiedRows.sort((a, b) => (b.currentReturn ?? -999) - (a.currentReturn ?? -999)),
    unverified: unverifiedRows.map((row) => ({ code: row.code, name: row.name, group: row.group, groupName: row.groupName })),
    notes: [
      "觀察日依證交所實際交易日／開休市表判定，且每檔行情日期必須完全等於該日；不會把重新開啟 App 的日期當成隔日。",
      "報酬以訊號日收盤價為基準；達 +2% 用觀察日最高價判定，破 -2% 用觀察日最低價判定。",
      `所有百分比預設為未扣費稅的毛報酬；${VERIFY_COST_NOTE}`,
    ],
  };
}

async function buildBacktestUncached({ days = 30 } = {}) {
  // 回測是唯讀研究，不應因呼叫端點而順帶寫入今日正式訊號快照。
  const overnight = await buildOvernightSignals({ maxPerGroup: 20, maxCandidates: 220, persistSnapshot: false });
  const codes = unique(Object.values(overnight.groups).flat().map((pick) => pick.code));
  const reference = await getReferenceData();
  const records = [];

  // D-01：回測是第三條獨立路徑，掃描與前向驗證都已還原權息，只有它還在用原始價。
  // 除權息日的機械性跳空會被算成真實跌幅，直接灌進「隔日開盤平均報酬」這種結論數字。
  // 實測（2026-07-26）候選池裡半數以上的股票 6 個月內都有除權息，這不是邊緣案例。
  const asOfCompact = toCompactDate(overnight.asOf);
  await Promise.all([
    loadFundamentalsHistory(),
    ensureCorporateActionResults(compactMonthsBefore(asOfCompact, 5), asOfCompact),
  ]);

  await mapLimit(codes, 6, async (code) => {
    const quote = reference.byCode.get(code);
    if (!quote) return;
    const rawHistory = await getStockHistory(quote, asOfCompact, 4);
    // 跳空 heuristic 的前提是 ±10% 漲跌幅限制，只對普通股成立。
    const officialActions = corporateActionHistoryForCode(code, rawHistory[0]?.date, rawHistory.at(-1)?.date);
    const history = backAdjustForCorporateActions(rawHistory, officialActions, {
      allowHeuristicFallback: isOrdinaryStock(quote),
    });
    const startIndex = Math.max(20, history.length - days - 1);
    for (let index = startIndex; index < history.length - 1; index += 1) {
      const metrics = computeMetrics(history.slice(0, index + 1));
      if (!metrics) continue;
      for (const groupInfo of evaluateGroups(metrics)) {
        records.push(buildPick(metrics, groupInfo, nextDayPerformance(history, index)));
      }
    }
  });

  const byGroup = groupPicks(records, 500);
  const summary = {};
  for (const [group, groupRecords] of Object.entries(byGroup)) {
    const perf = groupRecords.map((record) => record.nextDayPerformance).filter(Boolean);
    summary[group] = {
      groupName: groupRecords[0]?.groupName || group,
      sampleSize: perf.length,
      avgOpenReturn: average(perf.map((item) => item.openReturn)),
      avgHighReturn: average(perf.map((item) => item.highReturn)),
      avgCloseReturn: average(perf.map((item) => item.closeReturn)),
      // 毛報酬保留原值；並陳扣掉來回費稅的估算淨值（見 VERIFY_COST_NOTE）。
      avgOpenReturnNet: netReturnPct(average(perf.map((item) => item.openReturn))),
      avgHighReturnNet: netReturnPct(average(perf.map((item) => item.highReturn))),
      avgCloseReturnNet: netReturnPct(average(perf.map((item) => item.closeReturn))),
      hitPlus2Rate: perf.length ? perf.filter((item) => item.hitPlus2).length / perf.length : null,
      brokeMinus2Rate: perf.length ? perf.filter((item) => item.brokeMinus2).length / perf.length : null,
      winAtOpenRate: perf.length ? perf.filter((item) => item.winAtOpen).length / perf.length : null,
      winAtCloseRate: perf.length ? perf.filter((item) => item.winAtClose).length / perf.length : null,
    };
  }

  return {
    ok: true,
    generatedAt: new Date().toISOString(),
    days,
    source: "Official history for current signal candidates",
    formulaVersion: OVERNIGHT_FORMULA_VERSION,
    sampleCodes: codes,
    warnings: unique([...(overnight.warnings || []), ...(reference.warnings || [])]),
    dataQuality: {
      degraded: Boolean(reference.degraded),
      referenceComplete: Boolean(reference.coverageComplete),
      markets: reference.markets,
    },
    summary,
    records: Object.values(byGroup).flat().sort((a, b) => a.asOf.localeCompare(b.asOf)).slice(-1000),
    notes: [
      "Backtest v1 runs on current signal candidates to keep official endpoint usage practical.",
      "Returns use signal-day close as the observation baseline and next trading day OHLC.",
      "歷史序列已還原權息：除權息日的機械性跳空不是真實跌幅，不還原會直接灌進下方的平均報酬。",
      `所有百分比預設為未扣費稅的毛報酬；${VERIFY_COST_NOTE}`,
    ],
  };
}

async function buildBacktest({ days = 30 } = {}) {
  const cacheKey = String(days);
  const cached = getFreshTtlCacheEntry(backtestCache, cacheKey);
  if (cached) return cached.value;
  return singleFlight(backtestInFlight, cacheKey, async () => {
    const body = await buildBacktestUncached({ days });
    setBoundedDateCache(backtestCache, cacheKey, {
      expiresAt: Date.now() + BACKTEST_CACHE_TTL_MS,
      value: body,
    }, BACKTEST_CACHE_MAX_ENTRIES);
    return body;
  });
}

const resolveCorporateActionAdjustments = createAdjustmentResolver({
  corporateActionResultMonthCovered, corporateActionResultFor, corporateActionResultRatio,
});

function backAdjustForCorporateActions(rows, officialActions, options) {
  if (rows.length < 2) return rows;
  return applyPriceAdjustments(rows, resolveCorporateActionAdjustments(rows, officialActions, options));
}

const buildAdjustedPeriodRows = preparePeriods.bind(null, resolveCorporateActionAdjustments);
const computeSwingFeatures = prepareSwingFeatures.bind(null, resolveCorporateActionAdjustments);

async function buildTechnicalAnalysis({ code, period = "day" } = {}) {
  const clean = cleanCode(code);
  // 用全站共用的 4～6 碼英數規則：純數字 regex 會把 00631L／00632R 這類槓反 ETF 擋在門外，
  // 但前端 isValidSecurityCode、/api/symbols 與自選股都認得它們，使用者會看到「請輸入有效的台股代號」。
  if (!SECURITY_CODE_PATTERN.test(clean)) {
    return { ok: false, generatedAt: new Date().toISOString(), error: "請輸入有效的台股代號" };
  }
  const analysisPeriod = normalizeAnalysisPeriod(period);
  const reference = await getReferenceData();
  const quote = reference.byCode.get(clean);
  if (!quote) {
    if (reference.degraded) {
      return {
        ok: false,
        retryable: true,
        generatedAt: new Date().toISOString(),
        code: clean,
        error: "目前官方股票清單只取得部分市場，暫時無法確認這個代號，請稍後重試。",
        warnings: reference.warnings || [],
      };
    }
    return {
      ok: false,
      generatedAt: new Date().toISOString(),
      code: clean,
      error: "官方資料查不到這個代號",
      warnings: reference.warnings || [],
    };
  }
  // 用「今天」當歷史資料上限，而不是整批收盤參考資料的日期：
  // STOCK_DAY_ALL 更新比個股月歷史慢，照它過濾會把今天已公布的收盤 K 砍掉。
  const dateCompact = toTaipeiCompactDate();
  // 本機公司行動歸檔（還原權息的依據）要先載入，否則第一次開技術頁會拿到空 archive。
  await loadFundamentalsHistory();
  // 跳空 heuristic 的前提是「台股有 ±10% 漲跌幅限制」，只對普通股成立。
  // 技術頁跟波段健檢不同，它本來就接受 ETF／權證代號（00631L 這類槓反 ETF 無漲跌幅限制），
  // 對它們套跳空猜測會把一天的真實大漲追認成除權息，事件前的歷史全被乘上假比率。
  const allowHeuristicFallback = isOrdinaryStock(quote);
  const prepareRows = (dailyHistory) => buildAdjustedPeriodRows(
    dailyHistory,
    corporateActionHistoryForCode(clean, dailyHistory[0]?.date, dailyHistory.at(-1)?.date),
    { period: analysisPeriod, allowHeuristicFallback },
  );
  let rawHistory = await getStockHistory(quote, dateCompact, 24, {
    allowExternalFallback: true,
    fallbackMinRows: 60,
    fallbackRange: "2y",
  });
  // 官方除權除息計算結果表：resolveCorporateActionAdjustments 是同步的，所以要先把
  // 這段期間的月份補齊，它才查得到。抓過的月份會落盤，之後只會多抓當月。
  let resultCoverage = await ensureCorporateActionResults(rawHistory[0]?.date, rawHistory.at(-1)?.date);
  let historySource = rawHistory.some((row) => row.source === "Yahoo Finance chart fallback")
    ? "Yahoo Finance chart fallback (official history unavailable)"
    : "TWSE/TPEx official history";
  let prepared = prepareRows(rawHistory);
  let rows = prepared.rows;
  const minBars = analysisPeriod === "month" ? 18 : 30;
  if (rows.length < minBars && !rawHistory.some((row) => row.source === "Yahoo Finance chart fallback")) {
    try {
      const fallbackHistory = await fetchYahooHistory(quote, dateCompact, analysisPeriod === "month" ? "5y" : "2y");
      // 這一份比上面那次抓的長很多（月K 退到 5 年），加長的那段月份從來沒被補齊過，
      // 而 prepareRows → resolveCorporateActionAdjustments 是**同步查表**，
      // 所以不先 ensure 就等於那幾十個月一律查不到官方參考價、完全不還原，
      // 而 resultCoverage 還停在第一次的範圍上（degraded 是 false），揭露不會觸發。
      const extendedCoverage = await ensureCorporateActionResults(fallbackHistory[0]?.date, fallbackHistory.at(-1)?.date);
      const fallbackPrepared = prepareRows(fallbackHistory);
      if (fallbackPrepared.rows.length > rows.length) {
        rawHistory = fallbackHistory;
        historySource = "Yahoo Finance chart fallback (official history unavailable)";
        prepared = fallbackPrepared;
        rows = fallbackPrepared.rows;
        resultCoverage = extendedCoverage;
      }
    } catch {
      // Keep the official rows and return the normal insufficient-data message below.
    }
  }
  const corporateActions = prepared.corporateActions;
  // 「Yahoo 的原始 OHLC 是否已自行還原過配股」在這個專案裡從未實測（見 DOMAIN-BACKLOG D-42）。
  // 掃描端早就對兩種來源一視同仁，技術頁跟進不是新的風險類別；但既然這頁現在顯示的是還原後的
  // 價格，就得讓使用者知道這段數字疊了兩層未經核對的處理，不能默默端出去。
  if (corporateActions.adjusted && historySource.startsWith("Yahoo")) {
    corporateActions.notes.push("這段歷史來自 Yahoo 備援序列，它的原始價已自行把配股當分割還原過，"
      + "本頁只補回現金股利那一段；換算不出配股倍數的事件會直接標為未定案。");
    corporateActions.alert = true;
  }
  if (resultCoverage.degraded) {
    // 「抓不到」與「超出補齊範圍」是兩件事：後者在月K 退到 5 年時是必然的（上限 30 個月），
    // 講成「暫時抓不到」會讓使用者以為等一下重整就好。
    corporateActions.notes.push(resultCoverage.truncated
      ? `這張圖最舊的 ${resultCoverage.truncated} 個月超出官方除權除息計算結果表的補齊範圍，那一段改用公告公式或跳空估算還原。`
      : "官方除權除息計算結果表有部分月份暫時抓不到，這段期間改用公告公式或跳空估算還原。");
    corporateActions.alert = true;
  }
  if (rows.length < minBars) {
    const periodLabel = analysisPeriod === "month" ? "月K" : analysisPeriod === "week" ? "週K" : "日K";
    const suggestion = analysisPeriod === "day"
      ? "請稍後重新抓官方資料。"
      : "這通常是官方歷史資料端點暫時擋住較舊月份，不是這檔股票沒有資料。請先切回日K，或之後改用券商/授權歷史行情。";
    return {
      ok: false,
      generatedAt: new Date().toISOString(),
      code: clean,
      name: quote.name,
      period: analysisPeriod,
      source: historySource,
      requiredBars: minBars,
      availableBars: rows.length,
      error: `官方${periodLabel}歷史資料不足：目前只抓到 ${rows.length} 根，至少需要 ${minBars} 根。${suggestion}`,
      candles: rows,
      corporateActions,
      warnings: reference.warnings || [],
    };
  }
  const maShort = movingAverageSeries(rows, "close", 5);
  const maMid = movingAverageSeries(rows, "close", 20);
  const macd = computeMacd(rows, 8, 17, 9);
  const swings = findSwingPoints(rows, 2);
  const supportLine = buildTrendLine(swings.lows, "support", rows.length - 1);
  const resistanceLine = buildTrendLine(swings.highs, "resistance", rows.length - 1);
  // 官方已公告當天有公司行動、但公式欄位還不齊 → 事件之前的 K 只能估算或根本沒還原。
  // 依 stock1-domain：圖形可以先估算著看，但不得提供單檔型態結論。
  // 這裡把突破／跌破／做多觀察整組停掉並標 suppressed，前端才不會把「沒評估」畫成「沒滿足條件」。
  const conclusionsSuppressed = corporateActions.unresolvedDates.length > 0;
  const signals = conclusionsSuppressed
    ? {
      breakout: false,
      breakdown: false,
      // suppressed 時連「站在線的哪一側」都不能講：那條線畫在沒有正確還原的價格上。
      aboveResistance: false,
      belowSupport: false,
      longWatch: false,
      suppressed: "corporate-action-unresolved",
      risks: [],
      signals: [],
      checks: {
        closeAboveResistance: false,
        macdOk: false,
        volumeAbove20: false,
        aboveMovingAverages: false,
        histogramTurnPositive: false,
        histogramExpanding: false,
        histogramShrinking: false,
        brokePreviousSwingLow: false,
        longBlackVolume: false,
      },
    }
    : buildTechnicalSignals(rows, macd, maShort, maMid, swings, supportLine, resistanceLine);
  const fibonacci = buildFibonacci(rows, swings, signals.breakout);
  const candles = rows.map((row, index) => ({
    date: row.date,
    open: row.open,
    high: row.high,
    low: row.low,
    close: row.close,
    volumeLots: row.volumeLots,
    maShort: maShort[index],
    maMid: maMid[index],
    macd: macd[index],
  }));
  // 單檔處置/注意狀態（給技術頁小標記）：優先用看板快取（含期間/出關天數），
  // 沒快取就退回較輕的 getRiskSets（只有 注意/處置 標籤），不額外拖慢技術頁。
  // 停牌狀態一定要查 getRiskSets（10 分快取，通常已熱）。
  let surveillanceStatus = lookupStockSurveillance(clean, cachedBoard());
  let haltedStatus = null;
  try {
    const riskSets = await getRiskSets();
    if (!surveillanceStatus) {
      const m = riskSets.surveillance.get(clean);
      if (m) surveillanceStatus = { ...m, status: m.kind };
    }
    if (riskSets.halted?.has(clean)) {
      const since = riskSets.halted.get(clean) || "";
      haltedStatus = { since: since ? compactToIsoDate(since) : null };
    }
  } catch { /* 抓不到就不顯示標記 */ }
  return {
    ok: true,
    generatedAt: new Date().toISOString(),
    code: clean,
    name: quote.name,
    exchange: quote.exchange,
    surveillance: surveillanceStatus,
    halted: haltedStatus,
    period: analysisPeriod,
    source: historySource,
    warnings: reference.warnings || [],
    dataQuality: {
      degraded: Boolean(reference.degraded),
      referenceComplete: Boolean(reference.coverageComplete),
      markets: reference.markets,
    },
    parameters: {
      maShort: 5,
      maMid: 20,
      macd: [8, 17, 9],
      swingWindow: 2,
    },
    asOf: rows.at(-1).date,
    // 還原權息揭露：技術頁與波段健檢從此跑在同一組還原後的價格上，
    // 兩頁不會再對同一檔同一天給出相反的型態結論（除息造成的假跌破／假死叉）。
    corporateActions,
    candles,
    swingHighs: swings.highs.slice(-12),
    swingLows: swings.lows.slice(-12),
    trendLines: {
      support: supportLine,
      resistance: resistanceLine,
    },
    fibonacci,
    signals,
    disclaimer: "本功能只做技術分析與提醒，不提供買賣建議，也不保證股價上漲。",
  };
}

// latestDate：取「最多個股共有的官方收盤日」（眾數），而非最新的單一日期。
// 當日剛收盤時 STOCK_DAY_ALL 常只先更新部分個股、或夾雜少數較新的即時報價日期；用 max 會讓板子
// 標成最新日，但多數個股其實只到前一個交易日的官方收盤 → 標籤與內容對不上（瑞昱事件的延伸）。
// 用眾數＝整體市場真正已結算的收盤日，再配合逐檔歷史一律 cap 在 latestDate，標籤與選股資料才一致。
function resolveMarketCloseDate(reference) {
  const dateCounts = new Map();
  for (const quote of reference.byCode.values()) {
    const day = toCompactDate(quote.rawDate || quote.asOf);
    if (day) dateCounts.set(day, (dateCounts.get(day) || 0) + 1);
  }
  return [...dateCounts.entries()]
    .sort((a, b) => b[1] - a[1] || b[0].localeCompare(a[0]))[0]?.[0];
}

// 補上「今日官方收盤」這一根：逐檔月歷史的當天 K 常比 STOCK_DAY_ALL（整批收盤）晚一天才更新，
// 但整批收盤參考資料(quote)早就有今天的 OHLC。差一天時直接補進去（免額外請求、不會被限流），
// 確保每檔都算到 latestDate；大缺口(>5天)已在 getStockHistory 走 Yahoo 取得完整序列，這裡不會重複補。
// 日期優先取 quote.asOf，只有 rawDate 的測試／備援資料也能經 toCompactDate 正規化。
function appendTodayCloseBar(history, quote, latestDate) {
  const latestHistDate = history.length ? toCompactDate(history[history.length - 1].date) : "";
  const quoteDate = toCompactDate(quote.asOf || quote.rawDate);
  // 歷史已經涵蓋到報價那一天 → 不必補一根，但**成交金額要補回去**。
  // Yahoo 備援序列的每一根 tradeValue 都是 null（chart API 根本沒有這個欄位），走到那條
  // 路徑時整批收盤的成交金額就進不了最後一根 K，下游的「低流動性」全部退化成「成交值未知」
  // ——實測連台積電都會這樣，流動性標籤等於失效，而它正是 D-33 要用來判斷的依據。
  // 兩者是同一個交易日、同一個官方來源（STOCK_DAY_ALL／上櫃整批收盤），補進去就是同一個數字。
  // 用 slice+concat 換掉最後一根而不是就地改：history 可能來自模組級快取，不可就地變更。
  if (quoteDate && quoteDate === latestHistDate && Number.isFinite(quote.tradeValue)
    && !Number.isFinite(history[history.length - 1]?.tradeValue)) {
    history = history.slice(0, -1).concat([{ ...history[history.length - 1], tradeValue: quote.tradeValue }]);
  }
  if (
    !quoteDate || quoteDate <= latestHistDate || quoteDate > latestDate ||
    ![quote.open, quote.high, quote.low, quote.price].every(Number.isFinite)
  ) {
    return history;
  }
  return history.concat([{
    date: compactToSlashDate(quoteDate),
    rawDate: quoteDate,
    code: quote.code,
    name: quote.name,
    exchange: quote.exchange,
    open: quote.open,
    high: quote.high,
    low: quote.low,
    close: quote.price,
    previousClose: quote.previousClose ?? null,
    // 這是用整批收盤現價補出來的當日 K，不是逐檔歷史，沒有交易所漲跌價差欄可依據。
    exchangePreviousClose: null,
    exchangeCorporateActionMark: false,
    change: null,
    volumeShares: Number.isFinite(quote.volumeLots) ? quote.volumeLots * 1000 : null,
    volumeLots: Number.isFinite(quote.volumeLots) ? quote.volumeLots : null,
    tradeValue: Number.isFinite(quote.tradeValue) ? quote.tradeValue : null,
    transactions: quote.transactions ?? null,
    source: "STOCK_DAY_ALL official close (appended)",
  }]);
}

// 回傳時依「要求的場景＋limit」切片：整份快照含所有場景的 picks，只給該場景的前 limit 檔，
// 並把 matchedCount 設成該場景的命中數（scenarios 那份計數整份共用、兩分頁一致）。
// 同一份快照可服務不同場景與不同 limit。
function sliceSwingBody(body, limit, scenarioKey = "") {
  const all = body.picks || [];
  const filtered = scenarioKey ? all.filter((pick) => pick.scenario?.key === scenarioKey) : all;
  const scenarioMatched = scenarioKey
    ? (body.scenarios || []).find((item) => item.key === scenarioKey)?.count ?? filtered.length
    : body.matchedCount;
  return {
    ...body,
    scenario: scenarioKey || "all",
    picks: filtered.slice(0, Math.max(1, limit)),
    matchedCount: scenarioMatched,
  };
}

// 只保留最近幾個交易日的快照，避免資料庫無限長大。
function pruneSwingSnapshots(store, keepDays = 7) {
  const cutoff = addDaysCompact(toTaipeiCompactDate(), -keepDays);
  for (const key of Object.keys(store)) {
    const datePart = String(key).split(":")[0];
    if (datePart && datePart < cutoff) delete store[key];
  }
}

// 批次推進：相鄰交易日直接用整批收盤；若漏開 App，則讀官方月 K 快取逐日補判。
// 每個完整收盤日只跑一次；缺中間日 K 會留 dataGap，下一次重試而不是跳日。
let lastSwingAdvanceKey = "";
// 測試掛鉤：同一個 (twse|tpex) 日期組合只推進一次，測試要連續推進同一天時先清掉。
function resetSwingAdvanceKeyForTest() {
  lastSwingAdvanceKey = "";
}
const SWING_VERIFY_RECENT_BATCH = 16;
const SWING_VERIFY_HISTORY_BATCH = 4;
const SWING_VERIFY_RETRY_MS = 5 * 60 * 1000;
const swingHistoricalCalendarCache = new Map();

// 月份＋代號去重，兩條佇列各有預算與游標；失敗的最舊單不會霸佔下一輪。
function selectSwingVerificationBatch(store, retryState, { asOf, now = Date.now(), includeRecent = true } = {}) {
  const cutoff = addDaysCompact(asOf, -90);
  const lanes = { recent: new Map(), historical: new Map() };
  for (const entries of Object.values(store || {})) {
    for (const entry of entries) {
      if (entry.status !== "pending" || !entry.lastChecked || entry.lastChecked >= asOf) continue;
      const historical = entry.lastChecked < cutoff;
      if ((!historical && !includeRecent) || (historical && Number(entry.verificationRetry?.nextRetryAt) > now)) continue;
      const lane = historical ? "historical" : "recent";
      const key = `${entry.code}:${entry.exchange || ""}:${historical ? entry.lastChecked.slice(0, 6) : "recent"}`;
      if (!lanes[lane].has(key)) lanes[lane].set(key, { key, historical, entries: [] });
      lanes[lane].get(key).entries.push(entry);
    }
  }
  const cursors = { ...retryState };
  const jobs = [];
  let recentRemaining = false;
  for (const [lane, limit] of [["recent", SWING_VERIFY_RECENT_BATCH], ["historical", SWING_VERIFY_HISTORY_BATCH]]) {
    const keys = [...lanes[lane].keys()].sort();
    const cursor = retryState?.[`${lane}Cursor`] || "";
    const ordered = [...keys.filter(key => key > cursor), ...keys.filter(key => key <= cursor)];
    const selected = ordered.slice(0, limit);
    if (selected.length) cursors[`${lane}Cursor`] = selected.at(-1);
    if (lane === "recent") recentRemaining = keys.length > selected.length;
    jobs.push(...selected.map(key => lanes[lane].get(key)));
  }
  return { jobs, cursors, recentRemaining };
}

// 已結束的月份才宣稱完整涵蓋；交易日證據不依賴指數 close。
// 每個原始日期列都須有效且屬於要求月份，不能 filter 後才驗完整性。
async function getSwingHistoricalCalendar(from, through, { includeSourceEvidence = false } = {}) {
  const months = [];
  for(let month=from.slice(0,6);month<=through.slice(0,6);month=addMonthsCompact(month+'01',1).slice(0,6)) {
    if(!/^\d{6}$/.test(month) || months.length>=4)throw new Error('歷史交易日查詢超出有界月份');
    months.push(month);
  }
  const tradingDays = [], monthEvidence = {};
  for (const month of months) {
    let state = swingHistoricalCalendarCache.get(month);
    if (!state) {
      state = { value: null, expiresAt: 0, retryAt: 0, lastError: "", inFlight: null };
      swingHistoricalCalendarCache.set(month, state);
      // 失敗月份也受上限約束，不能等成功返回才清理。
      for (const [key, cached] of swingHistoricalCalendarCache) {
        if (swingHistoricalCalendarCache.size <= 48) break;
        if (key !== month && !cached.inFlight) swingHistoricalCalendarCache.delete(key);
      }
    }
    const { value, status } = await loadWithLastGood(state, { ttlMs: 24 * 60 * 60 * 1000, retryMs: SWING_VERIFY_RETRY_MS, load: async () => {
      const requestedAt = new Date();
      const payload = await fetchJson(TAIEX_HISTORY_URL(month));
      const observedAt = new Date();
      if (payload?.stat !== "OK" || !Array.isArray(payload.data) || !payload.data.length) {
        throw new Error("歷史交易日月份覆蓋不明");
      }
      const rows = payload.data.map(row => {
        // 此官方欄位為民國 yyy/mm/dd；通用 toCompactDate 會剝掉任意文字且不驗日曆日期，
        // 不適合完整月份證據。指數 -- 不影響該日期確實開市的事實。
        const match = Array.isArray(row) && typeof row[0] === "string"
          ? row[0].trim().match(/^(\d{2,3})\/(\d{2})\/(\d{2})$/) : null;
        const date = match ? `${rocYearToWestern(match[1])}${match[2]}${match[3]}` : "";
        if (!isValidCompactCalendarDate(date) || !date.startsWith(month)) {
          throw new Error("歷史交易日含無效日期或非要求月份");
        }
        return { date };
      });
      // 完整月資格按請求起點判定；跨月慢回應和last-good皆不能擴張原始覆蓋。
      const requestedDay = toTaipeiCompactDate(requestedAt);
      const taipei = new Date(requestedAt.getTime() + 8*60*60*1000);
      const closedThrough = taipei.getUTCHours()*60+taipei.getUTCMinutes() >= 13*60+35 ? requestedDay : addDaysCompact(requestedDay,-1);
      const completeMonth = month < requestedDay.slice(0,6);
      const coveredThrough = completeMonth ? addDaysCompact(addMonthsCompact(month+'01',1),-1)
        : rows.map(row=>row.date).filter(date=>date<=closedThrough).sort().at(-1) || null;
      return {rows,evidence:{source:'TWSE FMTQIK',requestedAt:requestedAt.toISOString(),observedAt:observedAt.toISOString(),
        coveredFrom:month+'01',coveredThrough,completeMonth}};
    } });
    const rows = value?.rows;
    if (!rows?.length) throw new Error("歷史交易日無法確認");
    tradingDays.push(...rows.map(row => row.date));
    monthEvidence[month] = {...value.evidence,status};
  }
  for (const [key, state] of swingHistoricalCalendarCache) {
    if (swingHistoricalCalendarCache.size <= 48) break;
    if (!months.includes(key) && !state.inFlight) swingHistoricalCalendarCache.delete(key);
  }
  return { tradingDays: unique(tradingDays).sort(), holidayRows: [], coveredMonths: months,
    ...(includeSourceEvidence ? {monthEvidence} : {}) };
}
let swingVerifySummaryCache = { expiresAt: 0, value: null };
// 摘要有 10 分鐘快取，任何改動驗證單的路徑都必須讓它失效。抽成具名函式的理由：
// 原本兩處各自寫字面值，測試又沒有正當的把手，於是「只有第一個呼叫者拿到新鮮結果」
// 這種順序耦合會靜靜潛伏在測試裡（實測：加新案例時才發現舊案例其實靠排在第一個才過）。
function invalidateSwingVerifySummaryCache() {
  swingVerifySummaryCache = { expiresAt: 0, value: null };
}
// 「可以安全推進到哪一天」與「兩個市場對今天是哪天有沒有共識」是兩件事，原本混成同一個判斷。
//
// coverageComplete 要求 twseDate === tpexDate（見 getReferenceData），而**上櫃例行性比上市早發布**：
// 收盤後有一段時間上櫃已經是 D+1、上市還停在 D。那段時間 coverageComplete 為 false，整個推進被擋掉
// ——但那個當下兩個市場對 **D** 的資料都是完整的，推進到 D 完全安全。
//
// 實測（2026-07-31 使用者實機資料）：106 筆 pending 有 99 筆卡在 20260716／20260727 動不了，
// 而官方月檔那幾天的 K 一直都在；把這道閘門讓開之後，2.3 秒內 88 筆結案、卡住歸零。
//
// 原註解擔心的「同日另一市場稍後補齊也會被節流漏掉」仍然成立且必須保留，所以這裡取的是
// **兩市場都已涵蓋的最後一天**（較早的那個資料日）——推進到那天不需要任何補齊。落後市場追上來時
// advanceKey 會變，節流自然失效並接著推進，不會漏。
function swingAdvanceTargetDate(reference, latestDate) {
  const requested = toCompactDate(latestDate);
  if (!requested) return "";
  if (reference?.coverageComplete !== false) return requested;
  // 以下都是 coverageComplete === false：可能只是資料日未對齊，也可能是某個市場降級。
  // last-good（stale）或整個市場抓不到時一律不推進——那是原本就正確的保護。
  if (reference?.markets?.twse?.status !== "fresh" || reference?.markets?.tpex?.status !== "fresh") return "";
  const twseCompact = toCompactDate(reference.markets.twse.asOf || "");
  const tpexCompact = toCompactDate(reference.markets.tpex.asOf || "");
  if (!twseCompact || !tpexCompact) return "";
  const common = twseCompact < tpexCompact ? twseCompact : tpexCompact;
  return common < requested ? common : requested;
}
let swingAdvanceInFlight = null;
async function advanceSwingVerification(reference, latestDate, options = {}) {
  if (swingAdvanceInFlight) return swingAdvanceInFlight;
  const task = runSwingVerificationAdvance(reference, latestDate, options)
    .finally(() => { if (swingAdvanceInFlight === task) swingAdvanceInFlight = null; });
  swingAdvanceInFlight = task;
  return task;
}

async function runSwingVerificationAdvance(reference, latestDate, options = {}) {
  const targetDate = swingAdvanceTargetDate(reference, latestDate);
  if (!targetDate) return;
  const twseDate = reference?.markets?.twse?.asOf || "";
  const tpexDate = reference?.markets?.tpex?.asOf || "";
  const advanceKey = twseDate && tpexDate ? `${twseDate}|${tpexDate}` : targetDate;
  try {
    const db = await loadDb();
    const store = cloneJson(db.swingVerification || {});
    const originalStore = stableJson(store);
    const originalRetry = stableJson(cloneJson(db.swingVerificationRetry || {}));
    const eligibleStore = Object.fromEntries(Object.entries(store).map(([day, entries]) => [day, entries.filter(entry => {
      if (entry.status !== 'pending' || supportsSwingEvaluation(entry)) return true;
      markUnsupportedSwingEvaluation(entry);
      return false;
    })]));
    const batch = selectSwingVerificationBatch(eligibleStore, db.swingVerificationRetry, {
      asOf: targetDate, includeRecent: lastSwingAdvanceKey !== advanceKey,
    });
    if (!batch.jobs.length) {
      if (stableJson(store) !== originalStore) await commitDbMutation(currentDb => {
        if (stableJson(currentDb.swingVerification || {}) !== originalStore
          || stableJson(currentDb.swingVerificationRetry || {}) !== originalRetry) return skipDbMutation(false);
        currentDb.swingVerification = store;
        return true;
      });
      return;
    }
    const calendar = await getTradingCalendarEvidence();
    await loadFundamentalsHistory();
    if (batch.jobs.some(job => !job.historical)) {
      await ensureCorporateActionResults(compactMonthsBefore(targetDate, 3), targetDate);
    }
    const riskSets = "riskSets" in options ? options.riskSets : await getRiskSets(targetDate).catch(() => null);
    const actionMonths = new Map();
    const actionHoldingCoverage = new Map();
    const historicalActions = async (from, through) => {
      const results = new Map();
      for (const month of unique([from.slice(0, 6), through.slice(0, 6)])) {
        if (!actionMonths.has(month)) actionMonths.set(month, (async () => {
          const start = `${month}01`;
          const end = addDaysCompact(addMonthsCompact(start, 1), -1);
          const payload = await fetchJson(`${CORPORATE_ACTION_RESULT_URL}?startDate=${start}&endDate=${end}&response=json`);
          const rows = corporateActionResultPayloadRows(payload);
          if (rows === null) throw new Error("歷史公司行動來源無法確認");
          actionHoldingCoverage.set(month, twseHoldingCoverage(payload, start, end));
          return normalizeCorporateActionResultRows(rows);
        })());
        for (const [code, slot] of await actionMonths.get(month)) results.set(code, { ...results.get(code), ...slot });
      }
      return results;
    };
    let historyUnavailable = 0;
    await mapLimit(batch.jobs, 4, async ({ entries, historical }) => {
      const code = entries[0].code;
      const quote = reference.byCode.get(code);
      // 新單保存市場來源；舊單只在目前主檔確知市場時補查，不猜下市或消失代號的交易所。
      const exchange = entries[0].exchange || quote?.exchange;
      const identity = ["TWSE", "TPEx"].includes(exchange) ? { code, name: quote?.name || entries[0].name, exchange } : null;
      const quoteDay = quote ? toCompactDate(quote.rawDate || quote.asOf || "") : "";
      const directRows = quote && quoteDay ? [quote] : [];
      const from = historical ? entries[0].lastChecked.slice(0, 6) + "01" : compactMonthsBefore(targetDate, 3);
      const through = historical ? [addDaysCompact(addMonthsCompact(from, 2), -1), targetDate].sort()[0] : targetDate;
      const retry = (reason) => {
        for (const entry of entries) entry.verificationRetry = {
          from, through, reason, attemptedAt: new Date().toISOString(),
          ...(historical ? { nextRetryAt: Date.now() + SWING_VERIFY_RETRY_MS } : {}),
        };
      };
      // 停牌狀態是目前名單的事實，與有沒有抓到 K／歷史交易日分開更新。
      if (riskSets) for (const entry of entries) {
        const since = riskSets.halted?.has(code) ? (riskSets.halted.get(code) || targetDate) : "";
        if (since && !entry.halted) entry.halted = { since };
        else if (!since && entry.halted) delete entry.halted;
      }
      const needsHistory = historical || entries.some(entry => {
        const expected = resolveNextTradingDate(entry.lastChecked, { ...calendar, candidateDays: quoteDay ? [quoteDay] : [] }).date;
        return !expected || expected < targetDate || quoteDay !== targetDate;
      });
      if (needsHistory && !identity) {
        retry("market-unknown");
        historyUnavailable += 1;
        return;
      }
      let replayCalendar = calendar;
      let rows = directRows;
      if (historical) {
        try {
          replayCalendar = await getSwingHistoricalCalendar(from, through, {includeSourceEvidence:true});
        } catch {
          retry("calendar-unavailable");
          historyUnavailable += 1;
          return;
        }
        try {
          // 全域歸檔每代號有 40 筆上限；sealed 月份不代表舊事件仍在。
          // 舊月份重查的結果只屬本批，直接傳給 replay，不寫 capped archive、不覆蓋全域快取。
          replayCalendar.actionResults = await historicalActions(from, through);
          replayCalendar.actionHoldingCoverage = actionHoldingCoverage;
        } catch {
          retry("corporate-action-source-unavailable");
          historyUnavailable += 1;
          return;
        }
      }
      if (needsHistory) {
        const failedMonths = [];
        const history = await getStockHistory(identity, through, historical ? 2 : 4, { failedMonths, requireSourceSuccess: true });
        const historyLatest = history.length ? toCompactDate(history.at(-1).date) : "";
        const expectedLatest = historical ? replayCalendar.tradingDays.filter(day => day <= through).at(-1) || through : through;
        // 新鮮度比對本批的尾日；舊單不得用今天的四個月冒充已查過原始缺口。
        if (failedMonths.length || !historyLatest || historyLatest < addDaysCompact(expectedLatest, -5)) {
          retry(failedMonths.length ? "history-source-unavailable" : "history-stale");
          historyUnavailable += 1;
          return;
        }
        rows = historical ? history : [...history, ...directRows];
      }
      if (!historical && entries.some(entry=>entry.lastChecked.slice(0,6)!==through.slice(0,6) || !resolveNextTradingDate(entry.lastChecked,{...replayCalendar,
        requireObservedSessions:true,verifiedOfficialDays:officialSessionCandidates(rows)}).date)) {
        const start=entries.map(entry=>entry.lastChecked).sort()[0];
        const calendarThrough=[addDaysCompact(addMonthsCompact(start,2),-1),through].sort()[0];
        try { replayCalendar=await getSwingHistoricalCalendar(start,calendarThrough,{includeSourceEvidence:true}); }
        catch { retry('calendar-unavailable');historyUnavailable+=1;return; }
      }
      if (exchange === 'TPEx' && entries.some(isHoldingIdentity)) {
        const months = unique(rows.map(row => toCompactDate(row.rawDate || row.date || row.asOf).slice(0,6))).filter(Boolean).slice(-4);
        replayCalendar = { ...replayCalendar, holdingMonths: new Map(await Promise.all(months.map(async month => [month, await getTpexHoldingActionMonth(month)]))) };
      }
      for (const entry of entries) {
        const beforeEvaluation = stableJson(entry);
        const checkedBefore = entry.lastChecked;
        replaySwingVerificationHistory(entry, rows, through, replayCalendar);
        if (beforeEvaluation !== stableJson(entry) && (!entry.calendarEvidencePending || entry.lastChecked!==checkedBefore)) {
          entry.evaluationApplied = {
            evaluationVersion: isHoldingIdentity(entry) ? currentVerificationIdentity('swing').evaluationVersion : priceVerificationIdentity('swing').evaluationVersion,
            evaluatedAt: new Date().toISOString(),
            kind: entry.captureId ? 'forward-observation' : 'retrospective-legacy-evidence',
            inputFingerprint: createHash('sha256').update(stableJson(verificationInputContent({ rows, through, calendar: replayCalendar, beforeEvaluation }))).digest('hex'),
            scope: 'this-advance-only',
            calendarEvidencePolicyVersion: CALENDAR_EVIDENCE_POLICY_VERSION,
            calendarEvidence: cloneJson({monthEvidence:replayCalendar.monthEvidence||null,coveredMonths:replayCalendar.coveredMonths||[],tradingDays:replayCalendar.tradingDays||[]}),
          };
        }
        if (entry.calendarEvidencePending) historyUnavailable += 1;
        if (entry.status !== "pending") delete entry.verificationRetry;
        else entry.verificationRetry = {
          from, through,
          reason: entry.calendarEvidencePending ? "calendar-coverage-unknown" : entry.corporateActionPending ? "corporate-action-pending" : entry.dataGap ? "data-gap" : "awaiting-session",
          attemptedAt: new Date().toISOString(),
          ...(historical ? { nextRetryAt: Date.now() + SWING_VERIFY_RETRY_MS, calendarMonths: replayCalendar.coveredMonths } : {}),
        };
      }
    });
    const committed = await commitDbMutation(currentDb => {
      // 證據與游標原子提交；重入、其他紀錄寫入、失敗落盤都不可吃掉下一批或覆蓋新證據。
      if (stableJson(currentDb.swingVerification || {}) !== originalStore
        || stableJson(currentDb.swingVerificationRetry || {}) !== originalRetry) return skipDbMutation(false);
      currentDb.swingVerification = store;
      currentDb.swingVerificationRetry = batch.cursors;
      return true;
    });
    if (!committed) return;
    invalidateSwingVerifySummaryCache();
    // 批次尚有未處理近期單或來源失敗，不能宣稱整個資料日已完成。歷史批次始終可恢復。
    if (!historyUnavailable && !batch.recentRemaining) lastSwingAdvanceKey = advanceKey;
  } catch (error) {
    console.warn("[Stock1] 波段驗證推進失敗（下次看板重算時再試）：", error.message);
  }
}

// 各場景統計＋最近結案明細（10 分鐘快取；獨立於 /api/swing——那份 body 會被凍結存快照，不能內嵌會過期的數字）。
// 以「結案日」為叢集的最長連續虧損日數。同一天結案的單共享同一段大盤走勢，逐筆算會把一天的 3 筆停損
// 算成「3 連虧」、而且同日順序只是代號排序的巧合（換個代號就變 2 或 3）。當日平均**淨**結果 < 0 才算虧損日
//（毛 +0.3% 扣費後仍是虧），expired 的小虧也照算——它是實際結果，不是狀態。
function maxConsecutiveLossDays(results) {
  const byDay = new Map();
  for (const item of results || []) {
    const day = String(item?.resolvedAt || "");
    if (!day || !Number.isFinite(item.resultPct)) continue;
    const bucket = byDay.get(day) || { sum: 0, count: 0 };
    bucket.sum += item.resultPct;
    bucket.count += 1;
    byDay.set(day, bucket);
  }
  let best = 0;
  let run = 0;
  for (const day of [...byDay.keys()].sort()) {
    const { sum, count } = byDay.get(day);
    run = netReturnPct(sum / count) < 0 ? run + 1 : 0;
    if (run > best) best = run;
  }
  return best;
}
// 同一結案日的平均報酬最低的那天：讓「某一天整批被掃掉」看得見。
function worstResolvedDay(results) {
  const byDay = new Map();
  for (const item of results || []) {
    const day = String(item.resolvedAt || "");
    if (!day || !Number.isFinite(item.resultPct)) continue;
    const bucket = byDay.get(day) || { day, sum: 0, count: 0 };
    bucket.sum += item.resultPct;
    bucket.count += 1;
    byDay.set(day, bucket);
  }
  let worst = null;
  for (const bucket of byDay.values()) {
    const avg = bucket.sum / bucket.count;
    if (!worst || avg < worst.avgResultPct) worst = { day: bucket.day, avgResultPct: roundTo(avg), count: bucket.count };
  }
  return worst;
}

async function buildSwingVerificationSummary() {
  let db = await loadDb();
  const summaryToday = toTaipeiCompactDate();
  await confirmVerificationCaptures(Object.values(selectSwingVerificationWindow(db.swingVerification, { asOf: summaryToday, keepDays: 90 })).flat().map(entry => entry.captureId));
  const measurement = await verificationMeasurementSummary('swing');
  db = measurement.db;
  const store = selectSwingVerificationWindow(db.swingVerification, { asOf: summaryToday, keepDays: 90 });
  const cacheKey = stableJson({ summaryToday, store, captures: db.verificationCaptures, model: currentVerificationIdentity('swing') });
  if (swingVerifySummaryCache.value && swingVerifySummaryCache.expiresAt > Date.now() && swingVerifySummaryCache.key === cacheKey) return swingVerifySummaryCache.value;
  const modelEntries = Object.values(store).flat();
  const unavailableCount = modelEntries.filter(entry => entry.status === 'pending' && !supportsSwingEvaluation(entry)).length;
  const currentModelKey = verificationModelKey(currentVerificationIdentity('swing'));
  const matchingEntries = modelEntries.filter(entry => entry.formulaVersion === SWING_FORMULA_VERSION);
  const selectedModelKey = matchingEntries.some(entry => verificationModelKey(entry) === currentModelKey) ? currentModelKey
    : matchingEntries.length ? verificationModelKey(matchingEntries.at(-1)) : currentModelKey;
  const modelGroups = [...new Set(modelEntries.map(entry => verificationModelKey(entry)))].map(modelKey => ({modelKey,
    identity: verificationIdentity(modelEntries.find(entry => verificationModelKey(entry) === modelKey)),
    samples: modelEntries.filter(entry => verificationModelKey(entry) === modelKey).length}));
  const taipeiNow = new Date(Date.now() + 8 * 60 * 60 * 1000);
  const lastClosed = taipeiNow.getUTCHours() * 60 + taipeiNow.getUTCMinutes() >= 13 * 60 + 35 ? summaryToday : addDaysCompact(summaryToday, -1);
  const firstSignal = measurement.population.models.flatMap(model => model.rows.map(row => toCompactDate(row.tradeDate))).sort()[0];
  const maturityCalendar = firstSignal ? await getMaturityCalendar(firstSignal, lastClosed) : {};
  const cohort = summarizeMatureVerification(db, 'swing', { asOf: lastClosed, calendar: maturityCalendar, population: measurement.population });
  const byScenario = new Map();
  const all = [];
    const versionCounts = new Map();
  for (const [day, entries] of Object.entries(store)) {
    for (const entry of entries) {
      const formulaVersion = entry.formulaVersion || "legacy";
      const version = versionCounts.get(formulaVersion) || { formulaVersion, samples: 0, resolved: 0, pending: 0, dataGaps: 0, wins: 0 };
      version.samples += 1;
      if (entry.status === "pending") {
        version.pending += 1;
        if (entry.dataGap) version.dataGaps += 1;
      } else {
        version.resolved += 1;
        if (entry.status === "win") version.wins += 1;
      }
      versionCounts.set(formulaVersion, version);
      if (formulaVersion !== SWING_FORMULA_VERSION || verificationModelKey(entry) !== selectedModelKey) continue;
      const s = byScenario.get(entry.scenario) || {
        scenario: entry.scenario,
        samples: 0, wins: 0, losses: 0, expired: 0, pending: 0, stalled: 0,
        resolved: 0, sumResultPct: 0, sumDaysHeld: 0,
        periodicCallSamples: 0, periodicCallResolved: 0,
        // 每筆結案的明細：算 PF／中位數／連虧／最差單日，並把分盤撮合（處置股）從 headline 分母拿掉。
        results: [],
        // 依驗證單建立當天的大盤位階分層（同一批紀錄拆兩欄，不改選股）；舊紀錄沒有 regime → unknown。
        regimes: {
          aboveMa60: { resolved: 0, wins: 0 },
          nearMa60: { resolved: 0, wins: 0 },
          belowMa60: { resolved: 0, wins: 0 },
          unknown: { resolved: 0, wins: 0 },
        },
      };
      s.samples += 1;
      // D-30：分盤撮合的樣本照舊計入勝率（改口徑要另外決策），但必須數得出來。
      // 舊紀錄沒有 fillModel 欄位 → 當成 continuous，不追溯改寫歷史樣本。
      if (entry.fillModel && entry.fillModel !== "continuous") {
        s.periodicCallSamples += 1;
        if (entry.status !== "pending") s.periodicCallResolved += 1;
      }
      if (entry.status === "pending") {
        s.pending += 1;
        if (isStalledVerificationEntry(entry, summaryToday)) s.stalled += 1;
      } else {
        s.resolved += 1;
        s.sumResultPct += entry.resultPct || 0;
        s.sumDaysHeld += entry.daysHeld || 0;
        if (entry.status === "win") s.wins += 1;
        else if (entry.status === "loss") s.losses += 1;
        else s.expired += 1;
        const bucket = s.regimes[regimeBucket(entry.regime)];
        bucket.resolved += 1;
        if (entry.status === "win") bucket.wins += 1;
        s.results.push({
          code: entry.code,
          priceObservationIdentity: entry.priceObservationIdentity || (isHoldingIdentity(entry) ? null : verificationIdentity(entry)),
          tradeDate: day, regime: regimeBucket(entry.regime),
          status: entry.status,
          resultPct: Number.isFinite(entry.resultPct) ? entry.resultPct : null,
          resultPctNextOpen: Number.isFinite(entry.resultPctNextOpen) ? entry.resultPctNextOpen : null,
          nextOpenSkipped: entry.nextOpenSkipped || "",
          daysHeld: Number.isFinite(entry.daysHeld) ? entry.daysHeld : null,
          resolvedAt: entry.resolvedAt || day,
          periodic: Boolean(entry.fillModel && entry.fillModel !== "continuous"),
        });
      }
      byScenario.set(entry.scenario, s);
      all.push({ day, ...entry });
    }
  }
  const scenarios = [...byScenario.values()].map((s) => {
    // headline 的分母只算連續競價：處置期間是分盤集合競價，日 K 高低價只是幾十次撮合的極值，
    // 「觸價」判定的前提在那些樣本上不成立，而且處置股要預收款券、觀察用的散戶多半不會做。
    // 計數（resolved／wins／losses／expired）仍是全部，另回 withPeriodicCall 讓含處置股的口徑也看得到。
    const continuous = s.results.filter((item) => !item.periodic);
    // 這裡只投影保存的價格結果；cash cohort 的身份與費用不適用。
    const priceIdentities = unique(continuous.map(item => stableJson(item.priceObservationIdentity)));
    const priceIdentity = priceIdentities.length === 1 && continuous[0]?.priceObservationIdentity
      ? continuous[0].priceObservationIdentity : verificationIdentity({});
    const knownCost = knownPriceCost(priceIdentity);
    const valid = continuous.filter(item => Number.isFinite(item.resultPct));
    const cWins = valid.filter((item) => item.status === "win").length;
    const gains = continuous.filter((item) => item.resultPct > 0).reduce((sum, item) => sum + item.resultPct, 0);
    const lossesAbs = continuous.filter((item) => item.resultPct < 0).reduce((sum, item) => sum + Math.abs(item.resultPct), 0);
    const allWins = s.results.filter((item) => item.status === "win").length;
    return {
      scenario: s.scenario,
      priceObservationIdentity: priceIdentity,
      samples: s.samples,
      wins: s.wins,
      losses: s.losses,
      expired: s.expired,
      pending: s.pending,
      stalled: s.stalled,
      resolved: s.resolved,
      continuousResolved: continuous.length,
      // 低於最小樣本時回 null——不是「沒有資料」，而是「還不足以當成結論」。
      winRate: valid.length >= WIN_RATE_MIN_SAMPLES ? Math.round((cWins / valid.length) * 1000) / 10 : null,
      winRateMinSamples: WIN_RATE_MIN_SAMPLES,
      avgResultPct: roundTo(summarizeFiniteMetric(continuous.map(item => item.resultPct)).value),
      avgResultPctNet: knownCost ? netReturnPct(summarizeFiniteMetric(continuous.map(item => item.resultPct)).value) : null,
      metricCoverage: swingMetricCoverage(continuous.map(item => ({ ...item, status: 'resolved', exitReason: item.status, tradeDate: item.tradeDate })), priceIdentity),
      netUnavailableReason: knownCost ? null : "legacy-unknown-cost-model",
      avgDaysHeld: roundTo(summarizeFiniteMetric(continuous.map(item => item.daysHeld)).value, 1),
      // 分佈指標：等權平均會把「一週內 75/88 筆停損」和「平穩小虧」混成同一個數字。
      profitFactor: lossesAbs > 0 ? roundTo(gains / lossesAbs) : null,
      // 淨口徑：勝率用 status（淨）、PF 卻用毛正負分是同一批樣本兩種定義。淨 PF 與淨中位數並列，毛值仍保留。
      profitFactorNet: !knownCost ? null : (() => {
        const net = continuous.map((item) => netReturnPct(item.resultPct)).filter(Number.isFinite);
        const up = net.filter((value) => value > 0).reduce((sum, value) => sum + value, 0);
        const down = net.filter((value) => value < 0).reduce((sum, value) => sum + Math.abs(value), 0);
        return down > 0 ? roundTo(up / down) : null;
      })(),
      medianResultPct: median(continuous.map((item) => item.resultPct)),
      medianResultPctNet: knownCost ? median(continuous.map((item) => netReturnPct(item.resultPct))) : null,
      maxConsecutiveLossDays: knownCost ? maxConsecutiveLossDays(continuous) : null,
      worstDay: worstResolvedDay(valid),
      // 分盤撮合（處置期間）的樣本數：不進 headline 分母，但要能單獨看見（含處置股的口徑另列）。
      periodicCallSamples: s.periodicCallSamples,
      periodicCallResolved: s.periodicCallResolved,
      withPeriodicCall: {
        resolved: s.resolved,
        wins: allWins,
        winRate: s.results.filter(item => Number.isFinite(item.resultPct)).length >= WIN_RATE_MIN_SAMPLES
          ? roundTo(s.results.filter(item => Number.isFinite(item.resultPct) && item.status === 'win').length / s.results.filter(item => Number.isFinite(item.resultPct)).length * 100, 1) : null,
      },
      // 口徑並陳：「次日開盤進場」——訊號要等收盤後才算得出，真實進場多半是次日開盤。
      // 只有 2026-09-05 之後推進過的單有 nextOpen；勝負以該口徑的淨報酬 > 0 判定，同樣套最小樣本。
      nextOpenEntry: (() => {
        const rows = continuous.filter((item) => Number.isFinite(item.resultPctNextOpen));
        const wins = knownCost ? rows.filter((item) => netReturnPct(item.resultPctNextOpen) > 0).length : null;
        return {
          resolved: rows.length,
          wins,
          winRate: knownCost && rows.length >= WIN_RATE_MIN_SAMPLES ? Math.round((wins / rows.length) * 1000) / 10 : null,
          avgResultPct: rows.length ? roundTo(average(rows.map((item) => item.resultPctNextOpen))) : null,
          // 第一根開盤已穿過停損／目標、在這個口徑裡不會進場的筆數（不進分母，但要讓人看得到少了多少）。
          gapSkipped: continuous.filter((item) => item.nextOpenSkipped === "gap").length,
        };
      })(),
      // 大盤季線上／下分層；各自也套最小樣本門檻，低於門檻只給筆數不給百分比。
      byRegime: Object.fromEntries(Object.entries(s.regimes).map(([bucket, value]) => [bucket, {
        resolved: value.resolved,
        wins: value.wins,
        winRate: valid.filter(item => item.regime === bucket).length >= WIN_RATE_MIN_SAMPLES
          ? roundTo(valid.filter(item => item.regime === bucket && item.status === 'win').length / valid.filter(item => item.regime === bucket).length * 100, 1) : null,
        metricCoverage: swingMetricCoverage(continuous.filter(item => item.regime === bucket).map(item => ({ ...item, exitReason:item.status, status:'resolved' })), priceIdentity),
      }])),
    };
  });
  all.sort((a, b) => String(b.resolvedAt || b.day).localeCompare(String(a.resolvedAt || a.day)));
  const body = {
    ok: true,
    generatedAt: new Date().toISOString(),
    currentFormulaVersion: SWING_FORMULA_VERSION,
    captureCoverage: measurement.captureCoverage, population: measurement.population,
    cohort, metricCoverage: cohort.headline.metricCoverage,
    modelGroups, selectedModelKey, unavailableCount,
    formulaVersions: [...versionCounts.values()].sort((a, b) => b.formulaVersion.localeCompare(a.formulaVersion)),
    // 版本作為分層而非排除：headline 只用現版，這裡另給「全版本合併」讓改版不會把累積歸零。
    allVersions: (() => {
      const versions = [...versionCounts.values()];
      const resolved = versions.reduce((sum, item) => sum + item.resolved, 0);
      const wins = versions.reduce((sum, item) => sum + (item.wins || 0), 0);
      return {
        versions: versions.length,
        samples: versions.reduce((sum, item) => sum + item.samples, 0),
        resolved,
        wins,
        winRate: modelGroups.length === 1 && resolved >= WIN_RATE_MIN_SAMPLES ? Math.round((wins / resolved) * 1000) / 10 : null,
        reason: modelGroups.length > 1 ? "mixed-models" : null,
      };
    })(),
    scenarios,
    recent: all.filter((entry) => entry.status !== "pending").slice(0, 20),
    pendingCount: all.filter((entry) => entry.status === "pending").length,
    dataGapCount: all.filter((entry) => entry.status === "pending" && entry.dataGap).length,
    // 偵測到公司行動卻還算不出官方比率而停等的張數。它是自癒的暫時狀態（通常隔天解開），
    // 但必須數得出來——否則「今天沒有推進」看起來會和「今天沒有變化」一模一樣。
    corporateActionPendingCount: all.filter((entry) => entry.status === "pending" && entry.corporateActionPending).length,
    // 卡住＝資料缺口久到不可能再自行結案；它們永遠不會進 resolved 分母，必須讓使用者看得到。
    stalledCount: all.filter((entry) => isStalledVerificationEntry(entry, summaryToday)).length,
    // 停牌中：沒有日 K 也賣不掉，與「卡住」分開數（停牌多半是壞消息，排除方向是樂觀的，要看得見）。
    haltedCount: all.filter((entry) => entry.status === "pending" && entry.halted).length,
    // 跌停鎖死順延出場的結案數：exitModel="limit-down-deferred"（舊紀錄一律 same-day）。
    deferredExitCount: all.filter((entry) => entry.exitModel === "limit-down-deferred").length,
    // D-30：處置期間是分盤集合競價，觸價判定的前提（連續競價）在這些樣本上並不成立。
    periodicCallCount: all.filter((entry) => entry.fillModel && entry.fillModel !== "continuous").length,
    notes: [
      "驗證規則：進場＝訊號日收盤，之後每個交易日用官方日K高低價判定「先碰目標＝達標、先碰停損（結構停損）＝停損」；同一天兩邊都碰到，保守記停損。",
      `${SWING_VERIFY_MAX_DAYS} 個實際交易日內都沒碰到 → 以第 ${SWING_VERIFY_MAX_DAYS} 日收盤結案（超時）。漏開 App 會用官方日K依日期補判；若中間日K缺漏就停在缺口前並排除結案統計。`,
      `主要比較限正式訊號日已過 ${SWING_VERIFY_MAX_DAYS} 個官方交易日的成熟 cohort，快速達標、停損與超時共用窗口；日曆不足保留未知。淨獲利率與達標率分開，各欄至少 ${WIN_RATE_MIN_SAMPLES} 筆有效觀察才顯示。這只是呈現門檻，同日訊號共振及跨日持有重疊仍限制推論。`,
      `因官方日 K 缺漏而停在缺口前超過 ${SWING_VERIFY_STALLED_DAYS} 天的驗證單會標為「卡住」：它們不會自行結案，也永遠不會進入勝率分母，因此分母會比實際發出的訊號數少。`,
      "除權息／減資當天，若交易所公告說有事件但官方比率還沒發布（計算結果表約次一營業日才有），該張驗證單會暫停推進而不是拿事件前的進場／停損／目標去比事件後的價格——否則除息當天必然被記成假停損。等比率到齊後會自動接著判，觀察天數不會被停等吃掉。",
      "處置期間的標的是分盤集合競價（每 5 或 20 分鐘撮合一次），日 K 的最高／最低價只是幾十次撮合的極值，掛在停損／目標的單未必真的撮得到。這些樣本不進主要勝率的分母，改在「含處置股」另列；2026-07-27 之前建立的驗證單沒有記錄撮合方式，一律當成連續競價。",
      "PF（profit factor）＝連續競價樣本的獲利總和 ÷ 虧損總和；中位數與最長連虧用來看分佈，等權平均會把「一週內整批停損」和「平穩小虧」混成同一個數字。",
      `所有百分比預設為未扣費稅的毛報酬；${VERIFY_COST_NOTE}`,
    ],
  };
  swingVerifySummaryCache = { key: cacheKey, expiresAt: Date.now() + 10 * 60 * 1000, value: body };
  return body;
}

// 實際掃描全市場（重）：抓歷史、算特徵、分類、產生交易計畫與評分。
async function scanSwingBoard(reference, latestDate, scenarioKey, maxCandidates) {
  // 權息預告一旦過日就離開上游滾動窗；掃描前先刷新並落盤，讓同一輪 K 線可用官方參考價還原。
  // 官方除權除息計算結果表則是逐月、一次涵蓋全市場，所以在這裡補一次就夠整輪 240 檔共用。
  // 補齊範圍看的是「歷史最遠可能退到哪」而不是「正常抓幾個月」：下面 getStockHistory 開了
  // fallbackRange "1y"，被限流時整包會變成 Yahoo 的一年序列（見 CORPORATE_ACTION_RESULT_FALLBACK_MONTHS）。
  const scanFromDate = compactMonthsBefore(latestDate, CORPORATE_ACTION_RESULT_FALLBACK_MONTHS);
  const [riskSets, , corporateActionCoverage] = await Promise.all([
    getRiskSets(latestDate),
    getDividendSchedule(),
    loadFundamentalsHistory().then(() => ensureCorporateActionResults(scanFromDate, latestDate)),
  ]);
  const candidates = preselectSwingQuotes(reference, riskSets, latestDate, maxCandidates).map(quote => ({ ...quote }));
  // 籌碼標籤來源（只標示不進評分）；當沖比要用候選池當日成交張數當分母。
  const chipSources = await loadChipSources(latestDate);
  const volumeByCode = new Map(candidates.map((quote) => [quote.code, quote.volumeLots]));
  const candidatePool = freezeVerificationCandidates(candidates, reference);
  const inputEvidence = candidatePool.map(item => ({ ...item }));
  // 同時抓取數再調低（5→3）：當月逐檔 K 在高並發下最容易被證交所限流而退回前一交易日，
  // 降併發讓更多檔能抓到「當日」官方收盤（配合上面的嚴格新鮮度過濾，過期的會被剔除而非用錯價）。
  const enriched = await mapLimit(candidates, 3, async (quote,index) => {
    try {
      // 6 個月歷史：MACD(8,17,9)約 3~4 個月就收斂，6 個月足夠且與技術分析頁一致；
      // 比 9 個月少抓 1/3 的月份端點，明顯降低被證交所限流而漏抓 → 命中更完整、掃描間更穩定。
      let history = await getStockHistory(quote, latestDate, 6, {
        sourceEvidence: (inputEvidence[index].sourceEvidence = {}), requireSourceSuccess: true,
        allowExternalFallback: true,  // 當月被限流/漏抓時改用 Yahoo 補齊，避免拿到過期歷史
        fallbackMinRows: 60,
        fallbackRange: "1y",
      });
      history = appendTodayCloseBar(history, quote, latestDate);
      inputEvidence[index].historyFingerprint = createHash('sha256').update(stableJson(verificationInputContent(history))).digest('hex');
      inputEvidence[index].observedAt = history.map(row => row.observedAt).filter(Boolean).sort().at(-1) || null;
      if (!history.length) return { hits: [], pick: null, outcome: "history-empty", historySuccess: false, freshHistory: false, featureReady: false };
      const rows = addPreviousClose(history)
        .filter((row) => [row.open, row.high, row.low, row.close].every(Number.isFinite));
      const officialActions = corporateActionHistoryForCode(quote.code, rows[0]?.date, rows.at(-1)?.date);
      inputEvidence[index].corporateActionsFingerprint = createHash('sha256').update(stableJson(officialActions)).digest('hex');
      // 本機歸檔從部署後才開始累積、也不含減資；已知事件用官方公式，其餘大缺口仍保留「疑似」降級，
      // 不可把 archive 空白誤解成整段歷史都經官方確認沒有公司行為。
      const features = computeSwingFeatures(rows, officialActions, { allowHeuristicFallback: true });
      return evaluateSwingCandidate(quote, features, latestDate, scenarioKey);
    } catch {
      return { hits: [], pick: null, outcome: "source-error", historySuccess: false, freshHistory: false, featureReady: false };
    }
  });

  const enrichedResults = enriched.filter(Boolean);
  const matched = enrichedResults.map((result) => result.pick).filter(Boolean);
  const picks = rankSwingPicks(matched);
  // 注意/處置/變更交易股保留並標示（前端可切換隱藏）。
  // 另外把處置看板知道的分盤間隔補進來（riskSets 只有 kind/label）——驗證單要靠它記錄
  // 當時的撮合方式（D-30）。看板沒熱時拿不到間隔，那就只知道「處置中」而不知道是幾分盤。
  for (const pick of picks) {
    const info = riskSets.surveillance.get(pick.code) || null;
    if (!info) { pick.surveillance = null; continue; }
    const interval = lookupStockSurveillance(pick.code, cachedBoard())?.interval ?? null;
    pick.surveillance = interval ? { ...info, interval } : info;
  }
  for (const pick of picks) {
    pick.chips = buildChipTags(chipSources, pick.code, volumeByCode.get(pick.code));
    pick.dividendAhead = dividendAheadFor(pick.code, chipSources.dividends, latestDate);
  }

  // 各場景命中數：同一次掃描已對每檔跑過所有場景偵測，兩個分頁的數字都來自這一份、保證一致。
  const scenarioCounts = {};
  for (const result of enrichedResults) {
    for (const key of result.hits) scenarioCounts[key] = (scenarioCounts[key] || 0) + 1;
  }
  const failureOutcomes = new Set([
    "source-error",
    "history-empty",
    "history-stale",
    "feature-insufficient",
    "corporate-action-unresolved",
  ]);
  const failureReasons = {};
  for (const result of enrichedResults) {
    if (failureOutcomes.has(result.outcome)) failureReasons[result.outcome] = (failureReasons[result.outcome] || 0) + 1;
  }
  const historySuccessCount = enrichedResults.filter((result) => result.historySuccess).length;
  const freshHistoryCount = enrichedResults.filter((result) => result.freshHistory).length;
  const featureReadyCount = enrichedResults.filter((result) => result.featureReady).length;
  const failedCount = Object.values(failureReasons).reduce((sum, count) => sum + count, 0);
  const coverageRate = candidates.length ? freshHistoryCount / candidates.length : 1;
  const scanReliable = coverageRate >= SWING_MIN_SCAN_COVERAGE;
  const scanQuality = {
    candidateCount: candidates.length,
    completedCount: enrichedResults.length,
    historySuccessCount,
    freshHistoryCount,
    featureReadyCount,
    failedCount,
    failureReasons,
    coverageRate: roundTo(coverageRate * 100),
    reliable: scanReliable,
    // 官方除權除息計算結果表這一輪有沒有抓齊。抓不到不會讓掃描失敗（會退回歸檔公告與跳空估算），
    // 但那代表這批均線／布林／MACD 可能建立在沒還原的價格上——這件事必須看得見。
    // 這個失敗模式在開發期間三天內出現三次（證交所限流），而且畫面上完全沒有跡象。
    corporateActionResultsComplete: !corporateActionCoverage?.degraded,
  };
  const provisional = !reference.coverageComplete || !scanReliable;
  const scanWarnings = scanReliable
    ? []
    : [`本次只有 ${freshHistoryCount}/${candidates.length} 檔候選取得 ${compactToSlashDate(latestDate)} 的新鮮歷史，結果暫時顯示但不會寫入正式快照。`];
  // 還原權息的第一順位來源沒抓齊時一定要說。這一輪的均線／布林／MACD 可能建立在
  // 沒還原的價格上，而畫面上不會有任何其他跡象——刻意不擋掉結果（歸檔公告與跳空估算仍在），
  // 但使用者要知道這批數字的基礎比平常弱。已抓到的月份會落盤，下一輪通常就補齊了。
  if (corporateActionCoverage?.degraded) {
    scanWarnings.push("官方除權除息計算結果表這一輪有部分月份沒抓到，這批標的的還原權息改用公告公式或跳空估算，均線與布林可能不夠精確；資料會在下一輪補齊。");
  }

  return {
    ok: true,
    generatedAt: new Date().toISOString(),
    asOf: compactToIsoDate(latestDate),
    source: "證交所／櫃買中心官方收盤＋官方歷史",
    universe: "上市櫃普通股",
    riskPolicy: "注意股、處置股、變更交易改為標示、不再排除（前端可切換隱藏）；低流動性已先濾掉",
    surveillanceCount: picks.filter((p) => p.surveillance).length,
    formulaVersion: SWING_FORMULA_VERSION,
    requestScope: { maxCandidates, scenarioKey, limit: 40 },
    sourceTimes: sourceTimesFor(reference),
    candidatePool,
    inputEvidence: inputEvidence.map((evidence,index) => ({ ...evidence, outcome: enriched[index]?.outcome || "scan-incomplete" })),
    scenarios: SWING_SCENARIOS.map((detector) => ({
      key: detector.key,
      name: detector.name,
      count: scenarioCounts[detector.key] || 0,
    })),
    candidateCount: candidates.length,
    matchedCount: matched.length,
    provisional,
    coverage: {
      complete: Boolean(reference.coverageComplete && scanReliable),
      referenceComplete: Boolean(reference.coverageComplete),
      markets: reference.markets,
    },
    scanQuality,
    warnings: unique([...(reference.warnings || []), ...(riskSets.warnings || []), ...scanWarnings]),
    picks,
    disclaimer: "本功能只做技術分析與型態統計，提供進出參考價位，不是買賣建議，也不保證獲利。",
  };
}

function scanSwingBoardSingleFlight(reference, latestDate, maxCandidates) {
  const key = `${latestDate}:${maxCandidates}:${SWING_FORMULA_VERSION}`;
  return singleFlight(swingScanInFlight, key, () => scanSwingBoard(reference, latestDate, "", maxCandidates));
}

// 對外入口：同一交易日只算一次，算完存進資料庫快照、整天回同一份（收盤後就不再變動）。
// forceRefresh 另記修訂；顯示可採較完整結果，首次正式發布及其驗證單永遠保留。
async function buildSwingBoard({ scenarioKey = "", limit = 40, maxCandidates = 240, forceRefresh = false } = {}) {
  const reference = await getReferenceData();
  const latestDate = resolveMarketCloseDate(reference);
  // 波段驗證單逐日推進：不論後面走哪條快取路徑都要跑（每收盤日一次，內部有節流）。
  await advanceSwingVerification(reference, latestDate);
  // 整個板子共用一份快照（含所有場景），不再分場景各存一份 → 兩分頁的命中數與計算時間一定一致，
  // 而且一天只掃一次（切換分頁不重掃，只是把同一份快照換場景切片）。
  const snapshotKey = maxCandidates === 240 ? `${latestDate}:all` : `${latestDate}:research:${maxCandidates}`;
  const modelCacheKey = `${snapshotKey}:${verificationModelKey(currentVerificationIdentity("swing"))}`;

  // 1) 記憶體快取（最快路徑）
  const cached = getFreshTtlCacheEntry(swingCache, modelCacheKey);
  if (!forceRefresh && cached && cached.expiresAt > Date.now()) {
    cached.value = await confirmVerificationBody(cached.value);
    return sliceSwingBody(cached.value, limit, scenarioKey);
  }

  // 2) 當日資料庫快照（穩定）：同一交易日、同一選股邏輯版本算過就回同一份，不重掃。
  //    版本不符（改過公式）視同沒有快照，會重算。
  if (!forceRefresh) {
    const db = await loadDb();
    const stored = db.swingSnapshots?.[snapshotKey];
    if (stored?.body?.publication?.modelKey === verificationModelKey(currentVerificationIdentity("swing")) && stored.body.formulaVersion === SWING_FORMULA_VERSION) {
      const confirmedBody = await confirmVerificationBody(stored.body);
      setBoundedDateCache(swingCache, modelCacheKey, { expiresAt: Date.now() + 30 * 60 * 1000, value: confirmedBody }, SWING_CACHE_MAX_ENTRIES);
      return sliceSwingBody(confirmedBody, limit, scenarioKey);
    }
  }

  // 3) 重新掃描（當日第一次，或手動重新整理）：一次掃出所有場景（scenarioKey 傳空），整份存進同一快照。
  const body = await scanSwingBoardSingleFlight(reference, latestDate, maxCandidates);

  // 半市場或歷史覆蓋不足：可以讓使用者看 provisional 結果，但絕不寫 DB／建立不可回溯的驗證單。
  if (body.provisional || body.coverage?.complete === false) {
    // 未完成掃描也保存實際嘗試證據；不建立正式訊號或替換current。
    try { body.publication = await commitDbMutation(db => publishVerification(db, 'swing', body)); }
    catch { body.publication = { kind: 'not-persisted' }; }
    try {
      const db = await loadDb();
      const existing = db.swingSnapshots?.[snapshotKey];
      if (existing?.body && existing.body.formulaVersion === SWING_FORMULA_VERSION && !existing.body.provisional) {
        const fallbackBody = {
          ...existing.body,
          warnings: unique([
            ...(existing.body.warnings || []),
            ...(body.warnings || []),
            "本次更新資料覆蓋不足，已保留同日最近一次完整波段快照。",
          ]),
        };
        setBoundedDateCache(swingCache, modelCacheKey, { expiresAt: Date.now() + REFERENCE_RETRY_MS, value: fallbackBody }, SWING_CACHE_MAX_ENTRIES);
        return sliceSwingBody(fallbackBody, limit, scenarioKey);
      }
    } catch {
      // DB 暫時讀不到時仍可回 provisional 記憶體結果，不做持久化。
    }
    setBoundedDateCache(swingCache, modelCacheKey, { expiresAt: Date.now() + REFERENCE_RETRY_MS, value: body }, SWING_CACHE_MAX_ENTRIES);
    return sliceSwingBody(body, limit, scenarioKey);
  }

  // 4) 寫入快照：先比較掃描覆蓋率，再比較命中數，不能再把 picks 多寡當成資料完整度。
  // 建立驗證單前先拿當天的大盤位階（只分層、不濾網；抓不到就 null）——recordSwingVerification 是同步的。
  body.regime = regimeStamp(await getCurrentRegime(latestDate));
  try {
    let persistedBody = await commitDbMutation((db) => {
      db.swingSnapshots ||= {};
      const publication = publishVerification(db, 'swing', body);
      const publishedBody = { ...body, publication };
      const existing = db.swingSnapshots[snapshotKey];
      const sameVersion = existing?.body?.formulaVersion === SWING_FORMULA_VERSION;
      const incomingCoverage = body.scanQuality?.coverageRate ?? 0;
      const existingCoverage = existing?.body?.scanQuality?.coverageRate ?? 100;
      const shouldReplace = !existing || !sameVersion || incomingCoverage > existingCoverage ||
        (incomingCoverage === existingCoverage && body.matchedCount >= (existing.matchedCount || 0));
      if (!shouldReplace) return existing.body; // 修訂已在同一 draft 保存，顯示仍沿用較完整結果。
      db.swingSnapshots[snapshotKey] = {
        asOf: body.asOf,
        generatedAt: body.generatedAt,
        matchedCount: body.matchedCount,
        body: publishedBody,
      };
      pruneSwingSnapshots(db.swingSnapshots, 7);
      return publishedBody;
    });
    persistedBody = await confirmVerificationBody(persistedBody);
    setBoundedDateCache(swingCache, modelCacheKey, { expiresAt: Date.now() + 30 * 60 * 1000, value: persistedBody }, SWING_CACHE_MAX_ENTRIES);
    return sliceSwingBody(persistedBody, limit, scenarioKey);
  } catch (error) {
    // 寫入失敗仍回本次分析，但只短暫快取並明確提示；下次會重試正式快照。
    const retryBody = {
      ...body,
      publication: { kind: "not-persisted" },
      warnings: unique([...(body.warnings || []), "正式波段快照暫時無法儲存，將在下次更新重試。"]),
    };
    setBoundedDateCache(swingCache, modelCacheKey, { expiresAt: Date.now() + REFERENCE_RETRY_MS, value: retryBody }, SWING_CACHE_MAX_ENTRIES);
    return sliceSwingBody(retryBody, limit, scenarioKey);
  }
}

// 型態健檢：對「使用者指定的任意股票」跑同一套波段判定，回傳逐條檢核(✓/✗)、判定(符合/接近/不符合)、
// 以及交易計畫與型態分。單檔抓歷史（不走全市場並發、不會被限流），像技術分析頁一樣穩。
async function inspectSwingStock(rawCode) {
  const query = String(rawCode || "").trim();
  const reference = await getReferenceData();
  // 先用代碼，再退而用股名（完全相同優先，其次包含）。支援「2330」或「台積電」。
  let quote = reference.byCode.get(query) || reference.byCode.get(query.toUpperCase());
  if (!quote && query) {
    const all = [...reference.byCode.values()];
    quote = all.find((x) => x.name === query) || all.find((x) => x.name && x.name.includes(query));
  }
  if (!quote) {
    if (reference.degraded) {
      return {
        ok: false,
        retryable: true,
        error: `目前官方股票清單只取得部分市場，暫時無法確認「${query}」是否存在，請稍後重試。`,
        warnings: reference.warnings || [],
      };
    }
    return { ok: false, error: `找不到「${query}」（請輸入上市櫃普通股的代碼或股名，例：2330 或 台積電）` };
  }

  // 波段引擎的 10.5% 跳空 heuristic 前提是「台股有 ±10% 漲跌幅限制」，只對普通股成立。
  // 國外成分／槓桿反向 ETF 無漲跌幅限制，任何一天的真實大漲都會被追認成公司行動，
  // 該日以前的歷史全被乘上假比率，MA／布林／MACD 一起錯，前端還會顯示不存在的權息事件。
  // 掃描端本來就有 isOrdinaryStock 過濾，健檢是使用者手打代碼的入口，補上同一道門檻。
  if (!isOrdinaryStock(quote)) {
    return {
      ok: false,
      error: `波段型態健檢只支援上市櫃普通股；「${quote.name || quote.code}」是 ETF／權證等商品，`
        + "其漲跌幅限制與還原權息規則不同，套用同一套型態判讀會失真。",
    };
  }

  // latestDate：與 buildSwingBoard 一致，取「最多個股共有的官方收盤日」眾數。
  const latestDate = resolveMarketCloseDate(reference);

  await Promise.all([getDividendSchedule(), loadFundamentalsHistory()]);

  let history = await getStockHistory(quote, latestDate, 6, {
    allowExternalFallback: true,
    fallbackMinRows: 60,
    fallbackRange: "1y",
  });
  history = appendTodayCloseBar(history, quote, latestDate);
  const rows = addPreviousClose(history)
    .filter((row) => [row.open, row.high, row.low, row.close].every(Number.isFinite));
  // 同步的 resolveCorporateActionAdjustments 要查交易所計算結果表，得先把月份補齊。
  const resultCoverage = await ensureCorporateActionResults(rows[0]?.date, rows.at(-1)?.date);
  const officialActions = corporateActionHistoryForCode(quote.code, rows[0]?.date, rows.at(-1)?.date);
  const features = computeSwingFeatures(rows, officialActions, { allowHeuristicFallback: true });
  if (!features) {
    return {
      ok: false,
      error: `${quote.name} ${quote.code} 的歷史資料不足（波段判定需 ≥60 個交易日）`,
      code: quote.code,
      name: quote.name,
      warnings: reference.warnings || [],
    };
  }
  if (features.corporateActionUnresolved) {
    return {
      ok: false,
      retryable: true,
      error: `${quote.name} ${quote.code} 的公司行為公告欄位尚未完整，為避免錯算均線，暫不提供型態判定。`,
      code: quote.code,
      name: quote.name,
      warnings: unique([
        ...(reference.warnings || []),
        `待補日期：${features.corporateActionUnresolvedDates.map(compactToSlashDate).join("、")}`,
      ]),
    };
  }

  const plan = buildSwingPlan(features);
  const scenarios = SWING_SCENARIOS.map((detector) => {
    const result = detector.evaluate(features);
    const failCount = result.checks.filter((c) => !c.pass).length;
    return { key: detector.key, name: detector.name, passed: result.passed, failCount, checks: result.checks, warns: result.warns, desc: result.desc };
  });

  // 判定：有命中就「符合」；否則取「差最少項」的場景，差 ≤2 項算「接近」，更多算「不符合」。
  const matched = scenarios.find((s) => s.passed);
  const closest = scenarios.slice().sort((a, b) => a.failCount - b.failCount)[0];
  let verdict;
  if (matched) verdict = { status: "match", key: matched.key, name: matched.name, failCount: 0 };
  else if (closest && closest.failCount <= 2) verdict = { status: "near", key: closest.key, name: closest.name, failCount: closest.failCount };
  else verdict = { status: "none", key: closest?.key || "", name: closest?.name || "", failCount: closest?.failCount ?? null };

  const asOf = features.last.date;
  return {
    ok: true,
    generatedAt: new Date().toISOString(),
    asOf,
    boardAsOf: compactToIsoDate(latestDate),
    stale: toCompactDate(asOf) < latestDate,
    code: quote.code,
    name: quote.name,
    exchange: quote.exchange,
    market: quote.exchange === "TPEx" ? "上櫃" : "上市",
    price: roundTo(features.last.close),
    changePct: roundTo(features.changePct),
    avgVolLots: Math.round(features.avgVol20 || 0),
    volumeRatio5: roundTo(features.volumeRatio5),
    indicators: {
      bollMid: roundTo(features.boll?.mid),
      bollUpper: roundTo(features.boll?.upper),
      bollLower: roundTo(features.boll?.lower),
      bandSigma: roundTo(features.bandSigma),
      distToMidPct: roundTo(features.distToMidPct),
      ma5: roundTo(features.ma5),
      ma20: roundTo(features.ma20),
      ma60: roundTo(features.ma60),
      goldenCrossDays: features.goldenCrossDays,
      daysAboveMid: features.daysAboveMid,
    },
    plan,
    rr: roundTo(plan.rr),
    score: roundTo(scoreSwing(features, plan, verdict.key || "midBandDefense")),
    verdict,
    scenarios,
    // 掃描（scanQuality）、隔日沖（warnings）、技術頁（corporateActions.notes）都會揭露還原
    // 來源的降級，健檢原本是唯一漏掉的入口——而且 corporateActionResultMonthCovered 刻意讓
    // 「上游抓不到」不算未定案（否則會誤剔一批大型股），所以降級時上面那道
    // corporateActionUnresolved 擋門不會觸發，結果會以完全正常的樣子端出去。
    warnings: unique([
      ...(reference.warnings || []),
      ...(resultCoverage.degraded
        ? ["官方除權除息計算結果表這一輪沒抓齊，這檔的還原改用公告公式或跳空估算，均線與布林可能不夠精確。"]
        : []),
    ]),
    dataQuality: {
      degraded: Boolean(reference.degraded),
      referenceComplete: Boolean(reference.coverageComplete),
      corporateActionResultsComplete: !resultCoverage.degraded,
      markets: reference.markets,
    },
    disclaimer: "本功能只做技術型態檢測，提供進出參考價位，不是買賣建議，也不保證獲利。",
  };
}

// ===== API 路由表（2026-09-17）=====
// 以前 handleApi 是 1,256 行的 if 鏈：唯讀路由的方法白名單、REQUIRE_LOGIN 例外清單、各路由的登入檢查散在三處，
// README 的端點清單靠手寫。現在每條路由一列：方法、登入政策、handler；派發器統一回 405／401／403，
// scripts/api-routes.mjs 從這張表產 README 的端點清單（tests/backend/api-routes 釘住不漂移）。
// auth 政策：open＝免登入且 REQUIRE_LOGIN=on 也開放（handler 需要身份自己抓）；none＝不需身份（REQUIRE_LOGIN 下仍要登入）；
// optional＝帶身份但訪客可用（handler 內對需要登入的分支自己 ensureAuthed）；user＝必須登入；admin＝必須管理者。
// 行為與 if 鏈的差異只有：未宣告的方法一律 405（以前部分唯讀路由任何方法都當 GET 跑）。
const apiRoutes = [
  { path: "/api/operational-status", methods: ["GET"], auth: "none", handler: apiOperationalStatus },
  { path: "/api/health", methods: ["GET"], auth: "open", handler: apiHealth },
  { path: "/api/app-version", methods: ["GET"], auth: "none", handler: apiAppVersion },
  { path: "/api/auth/login", methods: ["POST"], auth: "open", handler: apiAuthLogin },
  { path: "/api/auth/logout", methods: ["POST"], auth: "open", handler: apiAuthLogout },
  { path: "/api/auth/me", methods: ["GET"], auth: "open", handler: apiAuthMe },
  { path: "/api/auth/password", methods: ["POST"], auth: "user", handler: apiAuthPassword },
  { path: "/api/personal-data/export", methods: ["GET"], auth: "user", handler: apiPersonalDataExport },
  { path: "/api/personal-data/restore/preview", methods: ["POST"], auth: "user", handler: apiPersonalDataRestorePreview },
  { path: "/api/personal-data/restore", methods: ["POST"], auth: "user", handler: apiPersonalDataRestore },
  { path: "/api/admin/machine-export", methods: ["GET"], auth: "admin", handler: apiAdminMachineExport },
  { path: "/api/admin/users", methods: ["GET", "POST", "PATCH", "DELETE"], auth: "admin", handler: apiAdminUsers },
  { path: "/api/watchlists", methods: ["GET", "PUT"], auth: "user", handler: apiWatchlists },
  { path: "/api/alerts", methods: ["GET", "PUT"], auth: "user", handler: apiAlerts },
  { path: "/api/instrument-profile", methods: ["GET"], auth: "none", handler: apiInstrumentProfile },
  { path: "/api/trade-plans", methods: ["GET", "PUT"], auth: "user", handler: apiTradePlans },
  { path: "/api/trades", methods: ["GET", "PUT"], auth: "user", handler: apiTrades },
  { path: "/api/broker/settings", methods: ["GET", "POST", "DELETE"], auth: "user", handler: apiBrokerSettings },
  { path: "/api/broker/stream", methods: ["GET"], auth: "user", handler: apiBrokerStream },
  { path: "/api/broker/test", methods: ["POST"], auth: "user", handler: apiBrokerTest },
  { path: "/api/symbols", methods: ["GET"], auth: "none", handler: apiSymbols },
  { path: "/api/sources", methods: ["GET"], auth: "optional", handler: apiSources },
  { path: "/api/market-session", methods: ["GET"], auth: "none", handler: apiMarketSession },
  { path: "/api/markets", methods: ["GET"], auth: "optional", handler: apiMarkets },
  { path: "/api/market/breadth", methods: ["GET"], auth: "none", handler: apiMarketBreadth },
  { path: "/api/quotes", methods: ["GET"], auth: "optional", handler: apiQuotes },
  { path: "/api/institutional", methods: ["GET"], auth: "none", handler: apiInstitutional },
  { path: "/api/overnight/verify", methods: ["GET"], auth: "none", handler: apiOvernightVerify },
  { path: "/api/overnight/verify/history", methods: ["GET"], auth: "none", handler: apiOvernightVerifyHistory },
  { path: "/api/margin", methods: ["GET"], auth: "none", handler: apiMargin },
  { path: "/api/notes/recent", methods: ["GET"], auth: "optional", handler: apiNotesRecent },
  { path: "/api/notes", methods: ["GET", "POST", "DELETE"], auth: "optional", authLabel: "讀取免登入；新增、刪除需登入", handler: apiNotes },
  { path: "/api/company", methods: ["GET", "PUT", "POST"], auth: "optional", authLabel: "讀取免登入；修改需登入", handler: apiCompany },
  { path: "/api/fundamentals", methods: ["GET"], auth: "none", handler: apiFundamentals },
  { path: "/api/overnight", methods: ["GET"], auth: "none", handler: apiOvernight },
  { path: "/api/backtest/overnight", methods: ["GET"], auth: "none", handler: apiBacktestOvernight },
  { path: "/api/swing/inspect", methods: ["GET"], auth: "none", handler: apiSwingInspect },
  { path: "/api/swing", methods: ["GET"], auth: "optional", handler: apiSwing },
  { path: "/api/swing/verify", methods: ["GET"], auth: "none", handler: apiSwingVerify },
  { path: "/api/surveillance-board", methods: ["GET"], auth: "none", handler: apiSurveillanceBoard },
  { path: "/api/technical-analysis", methods: ["GET"], auth: "none", handler: apiTechnicalAnalysis },
];
const apiRoutesByPath = new Map(apiRoutes.map(route => [route.path, route]));

// 固定 allowlist，只記已知路由；任意 URL／query／body 不進診斷。
const diagnosticApiPaths = new Set(apiRoutes.map(route => route.path));

async function handleApi(request, requestUrl, response) {
  const route = apiRoutesByPath.get(requestUrl.pathname);
  if (!route) return false;
  if (!route.methods.includes(request.method)) {
    jsonResponse(response, 405, { ok: false, error: "Method not allowed" });
    return true;
  }
  const { status, body, auth } = await authorizeRoute(route.auth, requireLoginMode, () => getAuthContext(request));
  if (status) {
    jsonResponse(response, status, body);
    return true;
  }
  await route.handler({ request, requestUrl, response, auth });
  return true;
}

// ───────────── 各路由 handler（順序同路由表；方法與登入檢查已由派發器做掉） ─────────────
async function apiOperationalStatus({ request, requestUrl, response, auth }) {
  // 只投影已提交 RAM；不可走含 save、補驗 queue 或解壓證據的成績單 wrapper。
  const now = new Date();
  const today = toTaipeiCompactDate(now);
  jsonResponse(response, 200, {
    ok: true, generatedAt: now.toISOString(),
    persistence: {
      basis: 'known-failures-this-process', writable: !persistence.lastFailure,
      pendingWrites: pendingPersistenceCount(),
      lastFailureAt: persistence.lastFailure?.at || null, lastFailureCode: persistence.lastFailure?.code || null,
    },
    sidecars: cloneJson(sidecarState),
    scheduler: { enabled: !schedulerDisabled, running: Boolean(closeSchedulerTimer),
      failures: schedulerFailures, failureDay: schedulerFailureDay || null,
      retryAt: schedulerRetryAt ? new Date(schedulerRetryAt).toISOString() : null,
      dailyLimitReached: schedulerFailureDay === today && schedulerFailures >= SCHEDULER_MAX_FAILURES_PER_DAY,
      lastRunDay: lastScheduledRunDay || null },
    ...summarizeOperationalStatus(dbCache, { today }),
  });
  return;
}

async function apiHealth({ request, requestUrl, response, auth }) {
  const ready = lifecycleStatus === "ready";
  const now = Date.now();
  const startedAtMs = Date.parse(serverStartedAt);
  jsonResponse(response, ready ? 200 : 503, {
    ok: ready,
    status: lifecycleStatus,
    requireLogin: requireLoginMode,
    instanceId,
    version: appVersion,
    // build 只讀本機 .git（有快取、不打網路），符合「探針不得觸發昂貴上游」。
    // 要比對上游有沒有新版請走 /api/app-version。
    build: { commit: getAppBuild().shortCommit, branch: getAppBuild().branch },
    startedAt: serverStartedAt || null,
    uptimeSeconds: Number.isFinite(startedAtMs) ? Math.max(0, Math.floor((now - startedAtMs) / 1000)) : 0,
    generatedAt: new Date(now).toISOString(),
    persistence: {
      pendingWrites: pendingPersistenceCount(),
      // 本程序沒有尚未恢復的已知失敗；這次 GET 不做磁碟寫入探測。
      // 刻意不改 status／HTTP 碼：磁碟滿了不是「服務沒起來」，讀行情仍然正常，
      // 而且重啟行程也修不好磁碟。這裡只如實報告，讓看的人自己判斷。
      writable: !persistence.lastFailure,
      ...(persistence.lastFailure
        ? { lastFailureAt: persistence.lastFailure.at, lastFailureCode: persistence.lastFailure.code }
        : {}),
    },
    // sidecar 讀檔失敗保護：readOnly 代表這一輪不落盤（記憶體照常），reason 只放 coarse code。
    sidecars: cloneJson(sidecarState),
  });
  return;
}

async function apiAppVersion({ request, requestUrl, response, auth }) {
  // 唯讀、免登入（比照其他唯讀端點）。更新檢查失敗一律降級成 state:"unavailable"，
  // 不讓「查不到 GitHub」變成使用者看得到的錯誤——它不影響任何看盤功能。
  const build = getAppBuild();
  const update = await getUpdateStatus();
  jsonResponse(response, 200, {
    ok: true,
    version: appVersion,
    build: {
      available: build.available,
      commit: build.shortCommit,
      branch: build.branch,
      repo: build.repo ? `${build.repo.owner}/${build.repo.repo}` : "",
    },
    update,
    identity: await getAppIdentity(),
    generatedAt: new Date().toISOString(),
  });
  return;
}

async function apiAuthLogin({ request, requestUrl, response, auth }) {
  try {
    const input = await readJsonBody(request);
    const committed = await accounts.login(input, clientAddressOf(request));
    const { token } = committed;
    setSessionCookie(response, request, token);
    jsonResponse(response, 200, {
      ok: true,
      user: sanitizeUser(committed.user),
      warnings: {
        // 以帳號自己的 passwordSource 為準，不再看環境變數，也不再比對使用者名稱
        // ——朋友那台若把 ADMIN_USERNAME 改掉，舊寫法連警告都不會出現。
        defaultAdminPassword: usesSeededPassword(committed.user),
        defaultAppSecret: usingDefaultAppSecret,
      },
    });
  } catch (error) {
    mutationErrorResponse(response, error, 400);
  }
  return;
}

async function apiAuthLogout({ request, requestUrl, response }) {
  const auth = await getAuthContext(request);
  if (auth.session) {
    await revokeSession(auth);
    stopSessionStream(auth.session);
  }
  clearSessionCookie(response, request);
  jsonResponse(response, 200, { ok: true });
  return;
}

async function apiAuthMe({ request, requestUrl, response }) {
  const auth = await getAuthContext(request);
  if (!auth.user) {
    // requireLogin 讓前端分得出「訪客可看行情」與「這個站台非登入不可」，兩者的 401 處理不同。
    jsonResponse(response, 401, { ok: false, error: requireLoginMode ? "這個站台需要先登入" : "需要先登入", code: "AUTH_REQUIRED", requireLogin: requireLoginMode });
    return;
  }
  jsonResponse(response, 200, {
    ok: true,
    requireLogin: requireLoginMode,
    user: sanitizeUser(auth.user),
    warnings: {
      defaultAdminPassword: usesSeededPassword(auth.user),
      defaultAppSecret: usingDefaultAppSecret,
    },
  });
  return;
}

async function apiAuthPassword({ request, requestUrl, response, auth }) {
  try {
    const input = await readJsonBody(request);
    await accounts.changePassword(auth, input, clientAddressOf(request));
    jsonResponse(response, 200, { ok: true });
  } catch (error) {
    mutationErrorResponse(response, error, 400);
  }
  return;
}

async function apiPersonalDataExport({ request, requestUrl, response, auth }) {
  const db = await loadDb();
  jsonResponse(response, 200, { ok: true, bundle: buildPersonalBackup(db, auth.user, backupPolicy) });
  return;
}

async function apiPersonalDataRestorePreview({ request, requestUrl, response, auth }) {
  if (rejectPersonalRestoreBusy(response)) return;
  try {
    const input = await readJsonBody(request, PERSONAL_BACKUP_REQUEST_MAX_BYTES);
    const db = await loadDb();
    jsonResponse(response, 200, await buildPersonalRestorePreview(
      db,
      auth.user,
      auth.session,
      input?.bundle,
      input?.options,
    ));
  } catch (error) {
    if (error?.message === "Request body too large") {
      portableErrorResponse(response, portableError("BACKUP_TOO_LARGE", "備份檔超過 16 MB 上限", 413));
    } else if (error instanceof SyntaxError) {
      portableErrorResponse(response, portableError("BACKUP_FORMAT_INVALID", "備份內容不是有效的 JSON"));
    } else if (error?.code) {
      portableErrorResponse(response, error);
    } else {
      apiFailure(response, 500, error);
    }
  }
  return;
}

async function apiPersonalDataRestore({ request, requestUrl, response, auth }) {
  if (rejectPersonalRestoreBusy(response)) return;
  try {
    const input = await readJsonBody(request);
    const db = await loadDb();
    jsonResponse(response, 200, await commitPersonalRestore(db, auth, input, clientAddressOf(request)));
  } catch (error) {
    if (error instanceof SyntaxError) {
      portableErrorResponse(response, portableError("BACKUP_FORMAT_INVALID", "請求內容不是有效的 JSON", 400));
    } else if (error?.code === "PERSISTENCE_FAILED") {
      // 還原點寫不進去＝磁碟／權限問題，統一 503 且不帶路徑（restore mutator 已把 fs 錯誤包好）。
      mutationErrorResponse(response, error, 503);
    } else if (error?.code) {
      // stale 回應把 currentRevisions 提升到頂層，方便前端直接更新本機 rev。
      if (error.code === "RESTORE_PREVIEW_STALE") {
        jsonResponse(response, error.status, {
          ok: false,
          code: error.code,
          error: error.message,
          currentRevisions: error.details?.currentRevisions || currentPersonalRevisions(await loadDb(), auth.user.id),
        });
      } else {
        portableErrorResponse(response, error);
      }
    } else {
      apiFailure(response, 500, error);
    }
  }
  return;
}

async function apiAdminMachineExport({ request, requestUrl, response, auth }) {
  try {
    const bundle = await buildMachineExport();
    jsonResponse(response, 200, { ok: true, bundle });
  } catch (error) {
    apiFailure(response, 500, error);
  }
  return;
}

async function apiAdminUsers({ request, requestUrl, response, auth }) {
  const db = await loadDb();
  if (request.method === "GET") {
    jsonResponse(response, 200, {
      ok: true,
      users: db.users.map(sanitizeUser),
    });
    return;
  }
  if (request.method === "POST") {
    try {
      const input = await readJsonBody(request);
      const user = await accounts.createUser(auth, input);
      jsonResponse(response, 201, { ok: true, user: sanitizeUser(user) });
    } catch (error) {
      mutationErrorResponse(response, error, 400);
    }
    return;
  }
  if (request.method === "PATCH") {
    // 管理者重設任一帳號密碼（朋友忘記密碼時用，免手改資料庫檔）。
    try {
      const input = await readJsonBody(request);
      const target = await accounts.resetPassword(auth, input);
      jsonResponse(response, 200, { ok: true, user: sanitizeUser(target) });
    } catch (error) {
      mutationErrorResponse(response, error, 400);
    }
    return;
  }
  if (request.method === "DELETE") {
    try {
      const id = String(requestUrl.searchParams.get("id") || "");
      // 連同個人資料一起清：session、自選股、到價提醒、交易紀錄、券商設定、備註、資料版本號。
      if (rejectPersonalRestoreBusy(response)) return;
      const result = await accounts.deleteUser(auth, id);
      await closeFubonClient(id);
      jsonResponse(response, 200, { ok: true, users: result.users });
    } catch (error) {
      mutationErrorResponse(response, error, 400);
    }
    return;
  }
}

async function apiWatchlists({ request, requestUrl, response, auth }) {
  const db = await loadDb();
  if (!db.watchLists[auth.user.id]) {
    await commitDbMutation((currentDb) => {
      const { user: currentUser } = requireCurrentMutationAuth(currentDb, auth);
      currentDb.watchLists ||= {};
      if (currentDb.watchLists[currentUser.id]) return skipDbMutation();
      currentDb.watchLists[currentUser.id] = defaultWatchListPayload();
      return undefined;
    });
  }
  if (request.method === "GET") {
    jsonResponse(response, 200, {
      ok: true,
      rev: getDataRev(db, auth.user.id, "watchLists"),
      lists: normalizeWatchListsPayload(db.watchLists[auth.user.id]),
    });
    return;
  }
  if (request.method === "PUT") {
    try {
      const input = await readJsonBody(request);
      if (rejectPersonalRestoreBusy(response)) return;
      if (!input?.lists || typeof input.lists !== "object" || Array.isArray(input.lists)) {
        jsonResponse(response, 422, capacityValidationError("lists 必須是包含三組自選股的物件", [
          { field: "lists", message: "lists 必須是物件" },
        ]));
        return;
      }
      const lists = normalizeWatchListsPayload(input.lists);
      const overLimit = Object.entries(lists).find(([, codes]) => codes.length > MAX_WATCHLIST_CODES_PER_LIST);
      if (overLimit) {
        const [key, codes] = overLimit;
        jsonResponse(response, 422, capacityValidationError(
          `自選股清單 ${key} 最多 ${MAX_WATCHLIST_CODES_PER_LIST} 檔，目前有 ${codes.length} 檔`,
          [{ field: `lists.${key}`, message: `清洗去重後不可超過 ${MAX_WATCHLIST_CODES_PER_LIST} 檔`, count: codes.length }],
        ));
        return;
      }
      const committed = await commitDbMutation((currentDb) => {
        const { user: currentUser } = requireCurrentMutationAuth(currentDb, auth);
        if (rejectStaleRev(currentDb, currentUser.id, "watchLists", input?.rev, response)) {
          return skipDbMutation(null);
        }
        currentDb.watchLists ||= {};
        currentDb.watchLists[currentUser.id] = lists;
        const rev = bumpDataRev(currentDb, currentUser.id, "watchLists");
        return { rev, lists: normalizeWatchListsPayload(currentDb.watchLists[currentUser.id]) };
      });
      if (!committed) return;
      jsonResponse(response, 200, {
        ok: true,
        rev: committed.rev,
        lists: committed.lists,
      });
    } catch (error) {
      mutationErrorResponse(response, error, 400);
    }
    return;
  }
}

async function apiAlerts({ request, requestUrl, response, auth }) {
  const db = await loadDb();
  db.priceAlerts ||= {};
  if (request.method === "GET") {
    jsonResponse(response, 200, {
      ok: true,
      rev: getDataRev(db, auth.user.id, "alerts"),
      alerts: normalizeAlertsPayload(db.priceAlerts[auth.user.id]),
    });
    return;
  }
  if (request.method === "PUT") {
    try {
      const input = await readJsonBody(request);
      if (rejectPersonalRestoreBusy(response)) return;
      if (!Array.isArray(input?.alerts)) {
        jsonResponse(response, 422, capacityValidationError("alerts 必須是陣列", [
          { field: "alerts", message: "alerts 必須是陣列" },
        ]));
        return;
      }
      const alerts = normalizeAlertsPayload(input.alerts);
      if (alerts.length > MAX_PRICE_ALERTS) {
        jsonResponse(response, 422, capacityValidationError(
          `到價提醒最多 ${MAX_PRICE_ALERTS} 筆，目前有 ${alerts.length} 筆`,
          [{ field: "alerts", message: `清洗去重後不可超過 ${MAX_PRICE_ALERTS} 筆`, count: alerts.length }],
        ));
        return;
      }
      const committed = await commitDbMutation((currentDb) => {
        const { user: currentUser } = requireCurrentMutationAuth(currentDb, auth);
        if (rejectStaleRev(currentDb, currentUser.id, "alerts", input?.rev, response)) {
          return skipDbMutation(null);
        }
        currentDb.priceAlerts ||= {};
        currentDb.priceAlerts[currentUser.id] = alerts;
        const rev = bumpDataRev(currentDb, currentUser.id, "alerts");
        return { rev, alerts: cloneJson(currentDb.priceAlerts[currentUser.id]) };
      });
      if (!committed) return;
      jsonResponse(response, 200, {
        ok: true,
        rev: committed.rev,
        alerts: committed.alerts,
      });
    } catch (error) {
      mutationErrorResponse(response, error, 400);
    }
    return;
  }
}

async function apiInstrumentProfile({ request, requestUrl, response, auth }) {
  const rawCode = String(requestUrl.searchParams.get("code") || "").trim().toUpperCase();
  if (!SECURITY_CODE_PATTERN.test(rawCode)) {
    jsonResponse(response, 400, { ok: false, error: "證券代號必須是 4～6 碼英數字" });
    return;
  }
  try {
    const resolved = await resolveOfficialInstruments([rawCode]);
    const profile = resolved.profiles.get(rawCode) || null;
    jsonResponse(response, 200, {
      ok: true,
      code: rawCode,
      status: profile ? "official" : "unresolved",
      profile,
      warnings: resolved.warnings,
      dataQuality: resolved.dataQuality,
    });
  } catch (error) {
    apiFailure(response, 502, error);
  }
  return;
}

async function apiTradePlans({ request, requestUrl, response, auth }) {
  const db = await loadDb();
  if (request.method === 'GET') {
    const plans = db.tradePlans?.[auth.user.id] || emptyTradePlans();
    jsonResponse(response, 200, { ok: true, rev: getDataRev(db, auth.user.id, 'tradePlans'), ...plans, linkEvidence:buildTradePlanLinkEvidence(plans,normalizeTradesPayload(db.trades?.[auth.user.id]).records) });
    return;
  }
  if (request.method === 'PUT') {
    try {
      const input = await readJsonBody(request);
      const result = await commitDbMutation(currentDb => {
        const { user } = requireCurrentMutationAuth(currentDb, auth);
        if (rejectPersonalRestoreBusy(response) || rejectStaleRev(currentDb, user.id, 'tradePlans', input?.rev, response)) return skipDbMutation(null);
        const existing = currentDb.tradePlans?.[user.id] || emptyTradePlans();
        const payload = canonicalizeTradePlans(input, existing, { db: currentDb, records:normalizeTradesPayload(currentDb.trades?.[user.id]).records });
        if (stableJson(payload) === stableJson(existing)) return skipDbMutation({ ok: true, rev: getDataRev(currentDb, user.id, 'tradePlans'), ...payload, linkEvidence:buildTradePlanLinkEvidence(payload,normalizeTradesPayload(currentDb.trades?.[user.id]).records) });
        currentDb.tradePlans ||= {};
        currentDb.tradePlans[user.id] = payload;
        return { ok: true, rev: bumpDataRev(currentDb, user.id, 'tradePlans'), ...payload, linkEvidence:buildTradePlanLinkEvidence(payload,normalizeTradesPayload(currentDb.trades?.[user.id]).records) };
      });
      if (result) jsonResponse(response, 200, result);
    } catch (error) {
      if (error?.message === 'Request body too large') {
        jsonResponse(response, 413, { ok: false, code: 'PLAN_BODY_TOO_LARGE', error: '計畫請求超過 128 KiB 上限；請先從個人資料備份匯出，未修改任何計畫' });
      } else mutationErrorResponse(response, error, 400);
    }
    return;
  }
}

async function apiTrades({ request, requestUrl, response, auth }) {
  const db = await loadDb();
  db.trades ||= {};
  if (request.method === "GET") {
    const payload = normalizeTradesPayload(db.trades[auth.user.id]);
    const portfolio = buildPortfolio(payload);
    jsonResponse(response, 200, {
      ok: true,
      rev: getDataRev(db, auth.user.id, "trades"),
      ...payload,
      portfolio,
      // 我的成績單（帳本側）與 T+2 交割都只從帳本算、不打上游；開休市表只用已快取的那份。
      scorecard: portfolio.ok ? buildPersonalScorecard(payload, portfolio) : null,
      settlement: buildSettlementSchedule(payload.records, toTaipeiCompactDate(), cachedHolidayRows()),
      // 官方歸檔裡有、但帳本沒登錄的除權／現增；前端據此提供事後補登。
      missingCorporateActions: await findMissingCorporateActions(payload),
    });
    return;
  }
  if (request.method === "PUT") {
    try {
      const input = await readJsonBody(request);
      if (rejectPersonalRestoreBusy(response)) return;
      if (rejectStaleRev(db, auth.user.id, "trades", input?.rev, response)) return;
      // official/rule/as-of 是伺服器管理欄位。先以「不信任 client provenance」的
      // 版本做結構驗證，避免壞資料觸發上游查詢；正式 stamp 後再驗一次完整契約。
      const untrustedInput = {
        ...input,
        records: Array.isArray(input?.records) ? input.records.map((record) => {
          if (!record || typeof record !== "object" || Array.isArray(record)) return record;
          const copy = { ...record };
          copy.instrumentSource = copy.instrumentType == null || copy.instrumentType === "" ? "legacy" : "user";
          delete copy.instrumentRuleId;
          delete copy.instrumentAsOf;
          return copy;
        }) : input?.records,
      };
      const preliminaryValidation = validateTradesMutationInput(untrustedInput);
      if (!preliminaryValidation.ok) {
        jsonResponse(response, 422, {
          ok: false,
          code: "VALIDATION_ERROR",
          error: preliminaryValidation.errors[0]?.message || "交易帳本內容不正確",
          details: preliminaryValidation.errors,
        });
        return;
      }
      const existingPayload = normalizeTradesPayload(db.trades[auth.user.id]);
      const canonical = await canonicalizeTradeInstrumentProvenance(input, existingPayload);
      const moneyCanonicalPayload = canonicalizeTradeMoneyProvenance(canonical.payload, existingPayload);
      const validation = validateTradesMutationInput(moneyCanonicalPayload);
      if (!validation.ok) {
        jsonResponse(response, 422, {
          ok: false,
          code: "VALIDATION_ERROR",
          error: validation.errors[0]?.message || "交易帳本內容不正確",
          details: validation.errors,
        });
        return;
      }
      const payload = normalizeTradesPayload({
        ...moneyCanonicalPayload,
        quarantinedRecords: existingPayload.quarantinedRecords,
      });
      const portfolio = buildPortfolio(payload);
      if (!portfolio.ok) {
        jsonResponse(response, 400, { ok: false, error: portfolio.error });
        return;
      }
      // 官方主檔查詢可能 await 很久；提交前必須再驗一次 rev，避免兩個同 rev PUT
      // 都通過入口檢查後相互覆蓋。重驗、bump 與 save 同在 transaction queue。
      const committed = await commitDbMutation((currentDb) => {
        const { user: currentUser } = requireCurrentMutationAuth(currentDb, auth);
        if (rejectPersonalRestoreBusy(response)) return skipDbMutation(null);
        if (rejectStaleRev(currentDb, currentUser.id, "trades", input?.rev, response)) {
          return skipDbMutation(null);
        }
        currentDb.trades ||= {};
        currentDb.trades[currentUser.id] = payload;
        return { rev: bumpDataRev(currentDb, currentUser.id, "trades") };
      });
      if (!committed) return;
      jsonResponse(response, 200, {
        ok: true,
        rev: committed.rev,
        ...payload,
        portfolio,
        scorecard: buildPersonalScorecard(payload, portfolio),
        settlement: buildSettlementSchedule(payload.records, toTaipeiCompactDate(), cachedHolidayRows()),
        instrumentWarnings: canonical.warnings,
        instrumentDataQuality: canonical.dataQuality,
      });
    } catch (error) {
      mutationErrorResponse(response, error, 400);
    }
    return;
  }
}

async function apiBrokerSettings({ request, requestUrl, response, auth }) {
  if (request.method === "GET") {
    jsonResponse(response, 200, await getBrokerSettingsStatus(auth.user.id));
    return;
  }
  if (request.method === "POST") {
    try {
      const input = await readJsonBody(request);
      jsonResponse(response, 200, await saveBrokerSettings(auth, input));
    } catch (error) {
      mutationErrorResponse(response, error, 400);
    }
    return;
  }
  if (request.method === "DELETE") {
    try {
      jsonResponse(response, 200, await deleteBrokerSettings(auth));
    } catch (error) {
      mutationErrorResponse(response, error, 400);
    }
    return;
  }
}

async function apiBrokerTest({ request, requestUrl, response, auth }) {
  const input = await readJsonBody(request).catch(() => ({}));
  const code = cleanCode(input.code || "2330") || "2330";
  const body = await getBrokerTestQuote(auth, code);
  jsonResponse(response, body.ok ? 200 : 503, body);
  return;
}

async function apiSymbols({ request, requestUrl, response, auth }) {
  const query = String(requestUrl.searchParams.get("q") || "").trim();
  if (!query) {
    jsonResponse(response, 400, { ok: false, error: "缺少搜尋關鍵字" });
    return;
  }
  try {
    const reference = await getReferenceData();
    const codeQuery = cleanCode(query);
    const upperQuery = query.toUpperCase();
    const matches = [];
    for (const quote of reference.byCode.values()) {
      const name = String(quote.name || "");
      const upperName = name.toUpperCase();
      const exactCode = codeQuery && quote.code === codeQuery;
      const codePrefix = codeQuery && quote.code.startsWith(codeQuery);
      const nameStarts = upperName.startsWith(upperQuery);
      const nameIncludes = upperName.includes(upperQuery);
      if (!exactCode && !codePrefix && !nameIncludes) continue;
      matches.push({
        weight: exactCode ? 0 : nameStarts ? 1 : codePrefix ? 2 : 3,
        code: quote.code,
        name,
        exchange: quote.exchange,
        price: quote.price,
        changePct: quote.changePct,
      });
    }
    matches.sort((a, b) => a.weight - b.weight || a.code.localeCompare(b.code));
    jsonResponse(response, 200, {
      ok: true,
      query,
      generatedAt: new Date().toISOString(),
      results: matches.slice(0, 20).map(({ weight, ...rest }) => rest),
      warnings: reference.warnings || [],
      dataQuality: {
        degraded: Boolean(reference.degraded),
        referenceComplete: Boolean(reference.coverageComplete),
        markets: reference.markets,
      },
    });
  } catch (error) {
    apiFailure(response, 502, error);
  }
  return;
}

async function apiSources({ request, requestUrl, response, auth }) {
  jsonResponse(response, 200, await buildSourceStatus(auth));
  return;
}

async function apiMarketSession({ request, requestUrl, response, auth }) {
  try {
    jsonResponse(response, 200, await getMarketSessionStatus());
  } catch (error) {
    // 開休市狀態不可拖垮行情：即使兩個日曆來源同時失敗也回 unknown，由前端短暫重試。
    jsonResponse(response, 200, {
      ok: true,
      generatedAt: new Date().toISOString(),
      timezone: "Asia/Taipei",
      stock: { date: compactToIsoDate(toTaipeiCompactDate()), tradingDay: null, holidayName: "", confidence: "unknown", degraded: true },
      warnings: [`開休市狀態暫時無法確認：${error.message}`],
    });
  }
  return;
}

async function apiMarkets({ request, requestUrl, response, auth }) {
  try {
    const provider = getDataProvider(requestUrl.searchParams.get("source"));
    const body = await provider.getMarkets(auth);
    jsonResponse(response, body.ok ? 200 : 503, body);
  } catch (error) {
    apiFailure(response, 502, error);
  }
  return;
}

async function apiMarketBreadth({ request, requestUrl, response, auth }) {
  // 唯讀、免登入（比照其他行情端點）：大盤位階、漲跌家數、期指基差、未來 7 天事件。
  try {
    jsonResponse(response, 200, await buildMarketBreadth());
  } catch (error) {
    apiFailure(response, 502, error);
  }
  return;
}

async function apiQuotes({ request, requestUrl, response, auth }) {
  try {
    const codes = parseRequestedCodes(requestUrl.searchParams.get("codes"));
    const provider = getDataProvider(requestUrl.searchParams.get("source"));
    const body = await provider.getQuotes(codes, auth, Number(requestUrl.searchParams.get("priority")));
    jsonResponse(response, body.ok ? 200 : 503, body);
  } catch (error) {
    const validationError = /股票代號|至少需要/.test(error.message || "");
    if (validationError) jsonResponse(response, 400, { ok: false, error: error.message });
    else apiFailure(response, 502, error);
  }
  return;
}

async function apiInstitutional({ request, requestUrl, response, auth }) {
  try {
    const codes = parseRequestedCodes(requestUrl.searchParams.get("codes"), defaultCodes, 300);
    const dateCompact = parseHistoricalQueryDate(requestUrl.searchParams.get("date"));
    const body = await getInstitutionalData({ codes, dateCompact });
    jsonResponse(response, body.ok ? 200 : 503, body);
  } catch (error) {
    if (/日期|股票代號|至少需要/.test(error.message || "")) jsonResponse(response, 400, { ok: false, error: error.message });
    else apiFailure(response, 502, error);
  }
  return;
}

async function apiOvernightVerify({ request, requestUrl, response, auth }) {
  try {
    jsonResponse(response, 200, await buildSignalVerification());
  } catch (error) {
    apiFailure(response, 502, error);
  }
  return;
}

async function apiOvernightVerifyHistory({ request, requestUrl, response, auth }) {
  try {
    jsonResponse(response, 200, await withVerificationBenchmarks(await buildVerificationHistory(),'overnight'));
  } catch (error) {
    apiFailure(response, 502, error);
  }
  return;
}

async function apiMargin({ request, requestUrl, response, auth }) {
  try {
    const codes = parseRequestedCodes(requestUrl.searchParams.get("codes"), defaultCodes, 300);
    const dateCompact = parseHistoricalQueryDate(requestUrl.searchParams.get("date"));
    const body = await getMarginData({ codes, dateCompact });
    jsonResponse(response, body.ok ? 200 : 503, body);
  } catch (error) {
    if (/日期|股票代號|至少需要/.test(error.message || "")) jsonResponse(response, 400, { ok: false, error: error.message });
    else apiFailure(response, 502, error);
  }
  return;
}

async function apiNotesRecent({ request, requestUrl, response, auth }) {
  const db = await loadDb();
  db.stockNotes ||= {};
  const limit = Math.min(50, Math.max(1, Number(requestUrl.searchParams.get("limit") || 20)));
  let reference = null;
  try {
    reference = await getReferenceData();
  } catch {
    // 名稱補不到就只顯示代號。
  }
  const notes = publicNotes(
    Object.values(db.stockNotes)
      .flat()
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
      .slice(0, limit)
      .map((note) => ({ ...note, name: reference?.byCode.get(note.code)?.name || "" })),
    auth,
  );
  jsonResponse(response, 200, { ok: true, notes });
  return;
}

async function apiNotes({ request, requestUrl, response, auth }) {
  const db = await loadDb();
  db.stockNotes ||= {};
  // 讀取開放未登入（本機看盤模式）；新增與刪除仍需要登入。
  if (request.method === "GET") {
    const code = cleanCode(requestUrl.searchParams.get("code"));
    if (!code) {
      jsonResponse(response, 400, { ok: false, error: "缺少股票代號" });
      return;
    }
    jsonResponse(response, 200, { ok: true, code, notes: publicNotes(db.stockNotes[code] || [], auth) });
    return;
  }
  if (!ensureAuthed(auth, response)) return;
  if (request.method === "POST") {
    try {
      const input = await readJsonBody(request);
      if (rejectPersonalRestoreBusy(response)) return;
      const code = cleanCode(input.code);
      const text = String(input.text || "").trim().slice(0, 500);
      if (!code || !text) throw new Error("需要股票代號與備註內容");
      if (!SECURITY_CODE_PATTERN.test(code)) {
        throw Object.assign(new Error("股票代號需為 4～6 碼英數"), { status: 400 });
      }
      const committed = await commitDbMutation((currentDb) => {
        const { user: currentUser } = requireCurrentMutationAuth(currentDb, auth);
        if (rejectPersonalRestoreBusy(response)) return skipDbMutation(null);
        currentDb.stockNotes ||= {};
        currentDb.stockNotes[code] ||= [];
        if (currentDb.stockNotes[code].length >= 50) {
          jsonResponse(response, 409, {
            ok: false,
            code: "NOTE_CAPACITY_REACHED",
            error: "這檔股票的共享備註已達 50 則上限；請先整理既有內容。",
          });
          return skipDbMutation(null);
        }
        const note = {
          id: `n_${randomBytes(6).toString("hex")}`,
          code,
          userId: currentUser.id,
          userName: currentUser.displayName || currentUser.username,
          text,
          createdAt: new Date().toISOString(),
        };
        currentDb.stockNotes[code].push(note);
        bumpSharedRev(currentDb, "stockNotes");
        return cloneJson(currentDb.stockNotes[code]);
      });
      if (!committed) return;
      jsonResponse(response, 201, { ok: true, code, notes: publicNotes(committed, auth) });
    } catch (error) {
      mutationErrorResponse(response, error, 400);
    }
    return;
  }
  if (request.method === "DELETE") {
    try {
      if (rejectPersonalRestoreBusy(response)) return;
      const code = cleanCode(requestUrl.searchParams.get("code"));
      const id = String(requestUrl.searchParams.get("id") || "");
      const notes = await commitDbMutation((currentDb) => {
        const { user: currentUser } = requireCurrentMutationAuth(currentDb, auth);
        if (rejectPersonalRestoreBusy(response)) return skipDbMutation(null);
        const currentNotes = currentDb.stockNotes?.[code] || [];
        const target = currentNotes.find((note) => note.id === id);
        if (!target) throw Object.assign(new Error("找不到這則備註"), { status: 404 });
        if (!canManageNote(currentUser, target.userId)) {
          throw Object.assign(new Error("只能刪除自己的備註"), { status: 403 });
        }
        currentDb.stockNotes[code] = currentNotes.filter((note) => note.id !== id);
        bumpSharedRev(currentDb, "stockNotes");
        return cloneJson(currentDb.stockNotes[code]);
      });
      if (!notes) return;
      jsonResponse(response, 200, { ok: true, code, notes: publicNotes(notes, auth) });
    } catch (error) {
      mutationErrorResponse(response, error, 400);
    }
    return;
  }
}

async function apiCompany({ request, requestUrl, response, auth }) {
  const db = await loadDb();
  db.companyProfiles ||= {};
  const buildBody = async (code) => {
    let meta = {};
    let directory = null;
    try {
      directory = await getCompanyDirectory();
      meta = directory.companyMeta.get(code) || {};
    } catch {
      // 官方基本資料端點失敗時，至少回手動簡介，不讓整頁壞掉。
    }
    const profile = db.companyProfiles[code] || null;
    return {
      ok: true,
      code,
      industry: meta.industry || "",
      shortName: meta.shortName || "",
      summary: profile?.summary || "",
      updatedAt: profile?.updatedAt || "",
      updatedByName: profile?.updatedByName || "",
      warnings: directory?.warnings || [],
      dataQuality: directory ? { degraded: directory.degraded, markets: directory.markets } : { degraded: true },
    };
  };
  // 讀取開放未登入（本機看盤模式）；編輯簡介仍需要登入。
  if (request.method === "GET") {
    const code = cleanCode(requestUrl.searchParams.get("code"));
    if (!code) {
      jsonResponse(response, 400, { ok: false, error: "缺少股票代號" });
      return;
    }
    jsonResponse(response, 200, await buildBody(code));
    return;
  }
  if (!ensureAuthed(auth, response)) return;
  if (request.method === "PUT" || request.method === "POST") {
    try {
      const input = await readJsonBody(request);
      const code = cleanCode(input.code);
      if (!code) throw new Error("需要股票代號");
      if (!SECURITY_CODE_PATTERN.test(code)) {
        throw Object.assign(new Error("股票代號需為 4～6 碼英數"), { status: 400 });
      }
      const summary = String(input.summary || "").trim().slice(0, 800);
      await commitDbMutation((currentDb) => {
        const { user: currentUser } = requireCurrentMutationAuth(currentDb, auth);
        currentDb.companyProfiles ||= {};
        if (summary) {
          currentDb.companyProfiles[code] = {
            code,
            summary,
            updatedAt: new Date().toISOString(),
            updatedBy: currentUser.id,
            updatedByName: currentUser.displayName || currentUser.username,
          };
        } else {
          // 清空視為刪除簡介。
          delete currentDb.companyProfiles[code];
        }
      });
      jsonResponse(response, 200, await buildBody(code));
    } catch (error) {
      mutationErrorResponse(response, error, 400);
    }
    return;
  }
}

async function apiFundamentals({ request, requestUrl, response, auth }) {
  // 讀取開放未登入（本機看盤模式），比照 /api/company。
  const code = cleanCode(requestUrl.searchParams.get("code"));
  if (!code) {
    jsonResponse(response, 400, { ok: false, error: "缺少股票代號" });
    return;
  }
  try {
    jsonResponse(response, 200, await buildFundamentals(code));
  } catch (error) {
    apiFailure(response, 502, error);
  }
  return;
}

async function apiOvernight({ request, requestUrl, response, auth }) {
  try {
    const dateCompact = toCompactDate(requestUrl.searchParams.get("date"));
    const maxPerGroup = Math.min(50, Math.max(1, Number(requestUrl.searchParams.get("limit") || 20)));
    const body = await buildOvernightSignals({ dateCompact, maxPerGroup });
    jsonResponse(response, 200, publicSignalsView(body));
  } catch (error) {
    apiFailure(response, 502, error);
  }
  return;
}

async function apiBacktestOvernight({ request, requestUrl, response, auth }) {
  try {
    const days = Math.min(90, Math.max(10, Number(requestUrl.searchParams.get("days") || 30)));
    const body = await buildBacktest({ days });
    jsonResponse(response, 200, body);
  } catch (error) {
    apiFailure(response, 502, error);
  }
  return;
}

async function apiSwingInspect({ request, requestUrl, response, auth }) {
  try {
    const code = requestUrl.searchParams.get("code") || "";
    if (!code.trim()) {
      jsonResponse(response, 400, { ok: false, error: "請提供股票代碼或股名" });
      return;
    }
    const body = await inspectSwingStock(code);
    jsonResponse(response, body.ok ? 200 : body.retryable ? 503 : 404, body);
  } catch (error) {
    apiFailure(response, 502, error);
  }
  return;
}

async function apiSwing({ request, requestUrl, response, auth }) {
  try {
    const scenarioKey = requestUrl.searchParams.get("scenario") || "";
    const limit = Math.min(80, Math.max(5, Number(requestUrl.searchParams.get("limit") || 40)));
    const forceRefresh = requestUrl.searchParams.get("refresh") === "1";
    if (forceRefresh && !ensureAuthed(auth, response)) return;
    if (forceRefresh) {
      // 有副作用的 GET：SameSite=Lax 在跨站「頂層導覽」時仍會帶 cookie，惡意頁 window.open 這個
      // 網址就能觸發全市場重掃（CPU＋官方配額）。只接受 App 內的 fetch。
      const fetchMode = String(request.headers["sec-fetch-mode"] || "").toLowerCase();
      const fetchSite = String(request.headers["sec-fetch-site"] || "").toLowerCase();
      if (fetchMode === "navigate" || fetchSite === "cross-site") {
        jsonResponse(response, 403, { ok: false, code: "SWING_REFRESH_FORBIDDEN", error: "重新掃描只能從 App 內觸發。" });
        return;
      }
      const elapsed = Date.now() - lastSwingForceRefreshAt;
      if (elapsed < SWING_FORCE_REFRESH_COOLDOWN_MS) {
        jsonResponse(response, 429, {
          ok: false,
          code: "SWING_REFRESH_COOLDOWN",
          error: "波段全市場掃描剛執行過，請稍後再重新整理。",
          retryAfterSeconds: Math.ceil((SWING_FORCE_REFRESH_COOLDOWN_MS - elapsed) / 1000),
        });
        return;
      }
      lastSwingForceRefreshAt = Date.now();
    }
    const body = await buildSwingBoard({ scenarioKey, limit, forceRefresh });
    jsonResponse(response, 200, publicSignalsView(body));
  } catch (error) {
    apiFailure(response, 502, error);
  }
  return;
}

async function apiSwingVerify({ request, requestUrl, response, auth }) {
  try {
    jsonResponse(response, 200, await withVerificationBenchmarks(await buildSwingVerificationSummary(),'swing'));
  } catch (error) {
    apiFailure(response, 502, error);
  }
  return;
}

async function apiSurveillanceBoard({ request, requestUrl, response, auth }) {
  try {
    const rawDate = requestUrl.searchParams.get("date");
    const today = toTaipeiCompactDate();
    if (rawDate !== null) {
      const requestedDate = toCompactDate(rawDate);
      if (!/^\d{8}$/.test(requestedDate) || requestedDate !== today) {
        jsonResponse(response, 400, {
          ok: false,
          error: "處置看板只提供伺服器今日資料；不可用 date 參數建立過去或未來快照。",
        });
        return;
      }
    }
    const body = await getSurveillanceBoardSingleFlight(today);
    jsonResponse(response, 200, body);
  } catch (error) {
    apiFailure(response, 502, error);
  }
  return;
}

async function apiTechnicalAnalysis({ request, requestUrl, response, auth }) {
  try {
    const body = await buildTechnicalAnalysis({
      code: requestUrl.searchParams.get("code"),
      period: requestUrl.searchParams.get("period"),
    });
    jsonResponse(response, body.ok ? 200 : body.retryable ? 503 : 400, body);
  } catch (error) {
    apiFailure(response, 502, error);
  }
  return;
}

// app shell 每次載入是 app.js 560KiB＋lucide 402KiB＋styles 200KiB＋html 45KiB ≈ 1.18MiB，
// 而原本每個 request 都重新 readFile 再原封不動吐出去。localhost 感覺不出來，
// 但「手機連家裡電腦看盤」時這 1.18MiB 是真的要走 Wi-Fi 的（壓縮後實測 314KiB，26%）。
// 這裡做兩件事，都不改變 `cache-control: no-cache` 的語意（仍然每次都回伺服器問）：
//   ① ETag：內容沒變就回 304，省掉整包傳輸（no-cache 是「要問」，不是「不能快取」）。
//   ② gzip：文字類資產壓縮後約剩 26%。woff2／png 已經是壓縮格式，再壓只會浪費 CPU。
// 快取以 mtimeMs＋size 判斷檔案有沒有換過——使用者改完 app.js 重整就要看到新版，
// 不能因為記憶體裡有舊的就一直吐舊檔。
const COMPRESSIBLE_STATIC_TYPES = /^(text\/|application\/(javascript|json)|image\/svg\+xml)/;
const staticFileCache = new Map();

// ===== 外殼版本（2026-09-17）=====
// 以前 app.js 的 APP_SHELL_VERSION 與 sw.js 的 CACHE_NAME 是手寫的 vN，每次改前端都要兩檔同步遞增
// （最近 60 次 commit 有 43 次在做這件事）。現在版本＝所有外殼資產（publicStaticFiles 列的檔）內容雜湊的前 12 碼，
// 伺服器送出 app.js／sw.js 時把佔位字串換掉：任何一個資產一改，快取名就換；什麼都沒改，重啟也不會換。
// 不靠 git（Zeabur 那種沒有 .git 的環境也一樣），也不需要 build 步驟。每次請求 lstat 十來個檔，成本可忽略。
const SHELL_VERSION_FILES = new Set(["app.js", "sw.js"]);
const SHELL_VERSION_PLACEHOLDER = /(const (?:APP_SHELL_VERSION|CACHE_NAME) = ")[^"]+(";)/;
const shellScriptCache = new Map();
function shellVersionFromParts(parts) {
  return `stock1-shell-${createHash("sha1").update(parts.join("\n")).digest("hex").slice(0, 12)}`;
}
async function computeShellVersion() {
  const names = [...new Set(publicStaticFiles.values())].sort();
  const parts = [];
  for (const name of names) parts.push(`${name}:${(await loadStaticAsset(join(root, name))).etag}`);
  return shellVersionFromParts(parts);
}
// 純函式：把佔位字串換成實際版本（app.js 與 sw.js 各一行）。
function applyShellVersion(source, version) {
  return source.replace(SHELL_VERSION_PLACEHOLDER, `$1${version}$2`);
}
// app.js／sw.js 代入版本後的資產：ETag 必須反映代入後的內容——只改 styles.css 時 app.js 原文沒變，
// 若沿用原文 ETag，瀏覽器會拿到 304、手上那份還是舊版本字串，Service Worker 就不會換快取。
async function loadShellScript(candidate, base, version) {
  const cached = shellScriptCache.get(candidate);
  if (cached?.baseVersion === base.version && cached.shellVersion === version) return cached;
  const raw = Buffer.from(applyShellVersion(base.raw.toString("utf8"), version), "utf8");
  const entry = {
    version: `${base.version}:${version}`, baseVersion: base.version, shellVersion: version, type: base.type,
    etag: `"${createHash("sha1").update(raw).digest("base64url")}"`,
    raw,
    gzip: raw.length >= 1024 ? gzipSync(raw, { level: 6 }) : null,
  };
  shellScriptCache.set(candidate, entry);
  return entry;
}

async function loadStaticAsset(candidate) {
  const stats = await lstat(candidate);
  const version = `${stats.mtimeMs}:${stats.size}`;
  const cached = staticFileCache.get(candidate);
  if (cached?.version === version) return cached;
  const raw = await readFile(candidate);
  const type = mimeTypes[extname(candidate).toLowerCase()] || "application/octet-stream";
  // 內容雜湊當 ETag：比 mtime 弱驗證器可靠（改完再改回來也能正確命中），
  // 而且只在檔案真的換過時才付這個成本。
  const etag = `"${createHash("sha1").update(raw).digest("base64url")}"`;
  const entry = {
    version,
    type,
    etag,
    raw,
    gzip: COMPRESSIBLE_STATIC_TYPES.test(type) && raw.length >= 1024 ? gzipSync(raw, { level: 6 }) : null,
  };
  staticFileCache.set(candidate, entry);
  return entry;
}

function acceptsGzip(request) {
  return /(^|,)\s*gzip\s*(;|,|$)/i.test(String(request.headers["accept-encoding"] || ""));
}

async function serveStatic(request, requestUrl, response) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    textResponse(response, 405, "Method not allowed");
    return;
  }
  const fileName = publicStaticFiles.get(requestUrl.pathname);
  if (!fileName) {
    textResponse(response, 404, "Not found");
    return;
  }
  const candidate = join(root, fileName);
  let asset = await loadStaticAsset(candidate);
  if (SHELL_VERSION_FILES.has(fileName)) asset = await loadShellScript(candidate, asset, await computeShellVersion());
  const headers = {
    ...securityHeaders,
    "content-type": asset.type,
    "cache-control": "no-cache",
    etag: asset.etag,
    vary: "accept-encoding",
  };
  // If-None-Match 可能帶多個值或 W/ 前綴；只要有一個對上就代表瀏覽器手上那份還是新的。
  const ifNoneMatch = String(request.headers["if-none-match"] || "");
  if (ifNoneMatch && ifNoneMatch.split(",").some((value) => value.trim().replace(/^W\//, "") === asset.etag)) {
    response.writeHead(304, headers);
    response.end();
    return;
  }
  const body = asset.gzip && acceptsGzip(request) ? asset.gzip : asset.raw;
  if (body === asset.gzip) headers["content-encoding"] = "gzip";
  headers["content-length"] = String(body.length);
  response.writeHead(200, headers);
  response.end(request.method === "HEAD" ? undefined : body);
}

const server = createServer(async (request, response) => {
  try {
    if (!isAllowedHost(request.headers.host)) {
      jsonResponse(response, 421, {
        ok: false,
        code: "HOST_NOT_ALLOWED",
        error: "這個網址不在允許清單內。請用 http://127.0.0.1 或啟動時列出的區域網路位址開啟；需要別的名稱請設定 ALLOWED_HOSTS。",
      });
      return;
    }
    if (request.method === "OPTIONS") {
      response.writeHead(204, jsonHeaders);
      response.end();
      return;
    }
    const requestUrl = new URL(request.url || "/", `http://${request.headers.host || "127.0.0.1"}`);
    if (diagnosticApiPaths.has(requestUrl.pathname)) {
      const method = ['GET','POST','PUT','DELETE','PATCH','HEAD','OPTIONS'].includes(request.method) ? request.method : 'OTHER';
      apiFailureOperations.set(response, `${method} ${requestUrl.pathname}`);
    }
    if (requestUrl.pathname.startsWith("/api/")) {
      if (rejectUnsafeMutation(request, response)) return;
      const handled = await handleApi(request, requestUrl, response);
      if (!handled) jsonResponse(response, 404, { ok: false, error: "API not found" });
      return;
    }
    await serveStatic(request, requestUrl, response);
  } catch (error) {
    if (error?.code === "PERSISTENCE_FAILED" || Number(error?.status) >= 400) {
      mutationErrorResponse(response, error, 500);
    }
    else {
      apiFailure(response, 500, error);
    }
  }
});
function ensureBrokerCleanup() {
  if (!serverCloseCleanupPromise) {
    serverCloseCleanupPromise = trackBackgroundTask(closeAllFubonClients(), "券商連線清理");
  }
  return serverCloseCleanupPromise;
}

server.on("close", () => {
  resolveActiveServerClose?.();
  resolveActiveServerClose = null;
  activeServerClosePromise = null;
  void ensureBrokerCleanup();
  if (lifecycleStatus !== "stopping") lifecycleStatus = "stopped";
});
server.on("listening", () => {
  activeServerClosePromise = new Promise((resolve) => {
    resolveActiveServerClose = resolve;
  });
});

function closeHttpServer() {
  if (!server.listening) return activeServerClosePromise || Promise.resolve();
  return new Promise((resolve, reject) => {
    server.close((error) => {
      if (error && error.code !== "ERR_SERVER_NOT_RUNNING") reject(error);
      else resolve();
    });
  });
}

async function performShutdown() {
  lifecycleStatus = "stopping";
  stopAllStreams();
  const failures = [];
  const starting = startPromise;
  if (starting) {
    const [result] = await Promise.allSettled([starting]);
    if (result.status === "rejected" && result.reason?.code !== "START_ABORTED") failures.push(result.reason);
  }
  // 先停止接受新請求；既有請求結束後，再把它們排入的寫入與券商 session 一併排空。
  const [closeResult] = await Promise.allSettled([closeHttpServer()]);
  if (closeResult.status === "rejected") failures.push(closeResult.reason);
  const cleanupResults = await Promise.allSettled([flushPersistence(), ensureBrokerCleanup()]);
  for (const result of cleanupResults) {
    if (result.status === "rejected") failures.push(result.reason);
  }
  await Promise.resolve();
  // 只有 HTTP 已確認停止且所有可能寫檔的工作歸零，才能把 lease 交給下一程序。
  // 若仍可能有活 writer，寧可保留 lease 並讓 shutdown fail-closed，也不能造成雙 writer。
  const safeToReleaseLease = closeResult.status === "fulfilled"
    && !server.listening
    && pendingPersistenceCount() === 0;
  if (safeToReleaseLease) {
    const [leaseResult] = await Promise.allSettled([releaseDataDirLease()]);
    if (leaseResult.status === "rejected") failures.push(leaseResult.reason);
  } else if (writerLease.required) {
    failures.push(Object.assign(
      new Error("HTTP 或持久化工作尚未安全停止；DATA_DIR lease 已保留，請勿啟動接手程序。"),
      { code: "DATA_DIR_LEASE_RETAINED" },
    ));
  }
  if (failures.length) {
    lifecycleStatus = "failed";
    throw new AggregateError(failures, "Stock1 安全關機未完整完成");
  }
  lifecycleStatus = "stopped";
}

// 刻意不是 async：同一輪多次呼叫必須拿到完全相同的 Promise，讓 signal／測試安全共用。
// ===== 事件日曆與市場位階（只用官方源；全部是既有資料的再組合）=====
// 期指最後結算日＝當月第三個星期三，遇休市順延至次一營業日；月營收截止 10 日、季報截止 3/31、5/15、
// 8/14、11/14（依法定期限，遇假日順延）。法說會需另接端點，這裡不做。
function thirdWednesday(year, month) {
  const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay(); // 0=日
  const day = 1 + ((3 - first + 7) % 7) + 14;
  return `${year}${String(month).padStart(2, "0")}${String(day).padStart(2, "0")}`;
}
function rollToTradingDate(day, holidayRows) {
  return isScheduledTradingDate(day, holidayRows) ? day : nextScheduledTradingDate(day, holidayRows);
}
function upcomingMarketEvents(todayCompact, holidayRows = [], horizonDays = 7) {
  const today = toCompactDate(todayCompact);
  if (!today) return [];
  const limit = addDaysCompact(today, horizonDays);
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(4, 6));
  const candidates = [];
  for (const offset of [0, 1]) {
    const m = month + offset;
    const y = m > 12 ? year + 1 : year;
    const mm = m > 12 ? m - 12 : m;
    candidates.push({ date: thirdWednesday(y, mm), label: "台指期最後結算日", kind: "settlement" });
    candidates.push({ date: `${y}${String(mm).padStart(2, "0")}10`, label: "上月營收公告截止", kind: "revenue" });
  }
  for (const [mmdd, label] of [["0331", "年報／Q4 財報截止"], ["0515", "Q1 財報截止"], ["0814", "Q2 財報截止"], ["1114", "Q3 財報截止"]]) {
    candidates.push({ date: `${year}${mmdd}`, label, kind: "report" });
    candidates.push({ date: `${year + 1}${mmdd}`, label, kind: "report" });
  }
  const seen = new Set();
  return candidates
    .map((item) => ({ ...item, date: rollToTradingDate(item.date, holidayRows) }))
    .filter((item) => item.date && item.date > today && item.date <= limit)
    .filter((item) => {
      const key = `${item.kind}:${item.date}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => a.date.localeCompare(b.date));
}

// 市場寬度：上漲／下跌／平盤家數（只算資料日等於基準日的列，避免落後市場的舊價混進來）。
function summarizeMarketBreadth(quotes, asOfCompact) {
  let up = 0;
  let down = 0;
  let flat = 0;
  for (const quote of quotes || []) {
    if (asOfCompact && toCompactDate(quote?.rawDate || quote?.asOf) !== asOfCompact) continue;
    // 只算普通股：整批收盤含 ETF／ETN／DR／特別股，債券 ETF 近百檔跟利率同向，升息日整批下跌會把家數拉偏。
    if (!isOrdinaryStock(quote)) continue;
    // Number(null)===0 的陷阱：除權息日還沒補參考價的列 change／previousClose 都是 null，不可算成平盤。
    if (quote?.change === null || quote?.change === undefined || quote?.previousClose === null || quote?.previousClose === undefined) continue;
    const change = Number(quote.change);
    const previousClose = Number(quote.previousClose);
    if (!Number.isFinite(change) || !Number.isFinite(previousClose) || previousClose <= 0) continue;
    if (change > 0) up += 1;
    else if (change < 0) down += 1;
    else flat += 1;
  }
  const total = up + down + flat;
  return { up, down, flat, total, upRatio: total ? roundTo(up / total, 4) : null };
}

let marketBreadthCache = { expiresAt: 0, value: null, inFlight: null };
async function buildMarketBreadth() {
  if (marketBreadthCache.value && marketBreadthCache.expiresAt > Date.now()) return marketBreadthCache.value;
  if (marketBreadthCache.inFlight) return marketBreadthCache.inFlight;
  marketBreadthCache.inFlight = (async () => {
    const warnings = [];
    const reference = await getReferenceData();
    const asOf = resolveMarketCloseDate(reference);
    warnings.push(...(reference.warnings || []));
    const [regime, summary, calendar] = await Promise.all([
      getCurrentRegime(asOf),
      getMarketSummary().catch((error) => { warnings.push(`大盤／期指摘要抓取失敗：${error.message}`); return null; }),
      getTradingCalendarEvidence().catch(() => null),
    ]);
    if (!regime) warnings.push("加權指數歷史暫時抓不到，位階（季線上／下）本輪無法判定。");
    const taiex = summary?.markets?.taiex;
    const tx = summary?.markets?.tx;
    // 15:00 後期交所 MIS 給的是夜盤價：減 13:30 的加權收盤 ＝ 夜盤變動 ＋ 真基差。時段與合約月份一律帶出去，
    // 前端只在日盤才稱「基差」；結算週換月時基差會跳一個月的持有成本，看得到月份才分得出來。
    const basis = Number.isFinite(Number(taiex?.price)) && Number.isFinite(Number(tx?.price)) && !tx?.stale
      ? {
          points: roundTo(Number(tx.price) - Number(taiex.price)),
          pct: roundTo(((Number(tx.price) - Number(taiex.price)) / Number(taiex.price)) * 100, 3),
          session: tx.session || "",
          contractMonth: tx.contractMonth || "",
          txAsOf: tx.asOf || null,
          taiexAsOf: taiex.asOf || null,
        }
      : null;
    // 開休市表抓不到時事件日期沒辦法順延（春節休市那週的結算日會直接印成休市日）：不能靜默，
    // 要警告並把每個事件標 rolled: "unknown"。
    const holidayStatus = calendar?.sources?.holidays?.status || "unavailable";
    const calendarKnown = Boolean(calendar) && holidayStatus !== "unavailable";
    if (!calendarKnown) warnings.push("開休市表暫時抓不到，事件日期未依休市順延（遇假日可能顯示成休市日）。");
    const events = upcomingMarketEvents(toTaipeiCompactDate(), calendar?.holidayRows || [], 7)
      .map((event) => (calendarKnown ? event : { ...event, rolled: "unknown" }));
    const body = {
      ok: true,
      generatedAt: new Date().toISOString(),
      asOf: compactToIsoDate(asOf),
      taiex: regime,
      breadth: summarizeMarketBreadth([...reference.byCode.values()], asOf),
      basis,
      events,
      warnings: unique(warnings),
    };
    marketBreadthCache = { expiresAt: Date.now() + 5 * 60 * 1000, value: body, inFlight: null };
    return body;
  })().finally(() => { marketBreadthCache.inFlight = null; });
  return marketBreadthCache.inFlight;
}

// ===== 收盤後排程 =====
// 以前整支 server 沒有任何 setInterval：隔日沖快照、波段快照、驗證推進全靠有人開 App。
// 後果有三：成績單的「有紀錄日」與使用者行為相關（大跌日沒人開就不進分母）；朋友第一次 clone
// 每個畫面都要等 10~60 秒冷計算；README 說的「每日收盤後自動凍結」其實是「有人開頁時」。
// 這裡每 10 分鐘看一次：交易日、兩市場整批收盤都是今天且對齊、今天還沒落盤 → 跑一次。
// 全部走既有的 builder（快照落盤邏輯不變），失敗只 warn、下一輪重試；SCHEDULER=off 可關。
const SCHEDULER_INTERVAL_MS = 10 * 60 * 1000;
// 失敗退避：10 → 20 → 40 分鐘，一天最多 3 次。以前 throw 就每 10 分鐘無退避重跑整個掃描，
// 上游正在限流你的時候這正是最不該做的事。
const SCHEDULER_MAX_FAILURES_PER_DAY = 3;
const schedulerDisabled = ["off", "0", "false", "no"].includes(String(process.env.SCHEDULER || "").trim().toLowerCase());
let closeSchedulerTimer = null;
let closeSchedulerBootstrapTimer = null;
let lastScheduledRunDay = "";
let schedulerFailures = 0;
let schedulerRetryAt = 0;
let schedulerFailureDay = "";

// 公開維護摘要僅讀小型 metadata，不複製整份 DB、不解析 observations/evidenceBlob。
// 待補數是已保存紀錄的工作狀態，沒有推定交易日、成熟度或個人資料統計。
function summarizeOperationalStatus(db, { today = toTaipeiCompactDate() } = {}) {
  const asOf = compactToIsoDate(today);
  if (!db) return { asOf, captures: null, input: null, history: null };
  const manifests = Object.values(db.verificationCaptures || {});
  const store = db.verificationPublications || {};
  const timestamp = value => value && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null;
  const reason = item => item?.reason === 'reference-not-today' ? 'reference-not-today'
    : item?.status === 'failed' ? 'source-unavailable' : item?.status === 'incomplete' ? 'input-incomplete' : null;
  const formal = capture => capture?.kind === 'formal' && capture.complete === true;
  const publication = capture => ({ status: 'published', tradeDate: compactToIsoDate(toCompactDate(capture.tradeDate)),
    signalCount: publicationSignalCount(capture),
    availableConfirmedAt: timestamp(capture.availableConfirmedAt) });
  const captures = Object.fromEntries(['overnight', 'swing'].map(strategy => {
    const version = currentVerificationIdentity(strategy).selectionVersion;
    const key = verificationPublicationKey(strategy, today, version);
    const current = store.captures?.[store.current?.[key]];
    const latest = Object.values(store.current || {}).map(id => store.captures?.[id]).filter(capture => formal(capture) && capture.strategy === strategy
        && capture.identity?.selectionVersion === version && toCompactDate(capture.tradeDate) <= today)
      .sort((a, b) => String(b.tradeDate).localeCompare(String(a.tradeDate)))[0];
    const attempt = manifests.filter(item => item.strategy === strategy && item.canonical
      && toCompactDate(item.tradeDate) === today && ['failed', 'incomplete', 'not-captured'].includes(item.status)
      && (!item.identity?.selectionVersion || item.identity.selectionVersion === version)).sort(compareVerificationAttempts)[0];
    return [strategy, { today: formal(current) ? publication(current) : { status: attempt?.status || 'unknown',
      reason: reason(attempt), attemptedAt: timestamp(attempt?.lastAttemptedAt || attempt?.capturedAt) },
      latest: latest ? publication(latest) : null }];
  }));
  const inputAttempt = manifests.filter(item => item.stage === 'reference' && toCompactDate(item.tradeDate) === today)
    .sort(compareVerificationAttempts)[0];
  const snapshots = db.signalSnapshots || [];
  const swing = Object.values(db.swingVerification || {}).flat();
  const benchmarkCounts = { total: 0, pending: 0, unavailable: 0, complete: 0 };
  const currentIds = new Set(Object.values(store.current || {}));
  for (const capture of manifests) {
    if (!currentIds.has(capture.captureId) || !capture.fullRecord || capture.kind !== 'formal' || !capture.canonical
      || !hasCaptureCandidates(capture)) continue;
    const memo = db.verificationBenchmarks?.memos?.[benchmarkMemoKey(capture)];
    benchmarkCounts.total += 1;
    const blocked = memo?.status === 'unavailable' || memo?.reason === 'official-calendar-source-unavailable';
    benchmarkCounts[memo?.status === 'complete' ? 'complete' : blocked ? 'unavailable' : 'pending'] += 1;
  }
  return { asOf, captures,
    input: inputAttempt ? { status: ['failed', 'incomplete'].includes(inputAttempt.status) ? inputAttempt.status : 'unknown',
      reason: reason(inputAttempt), attemptedAt: timestamp(inputAttempt.lastAttemptedAt || inputAttempt.capturedAt) } : null,
    history: { scope: 'all-stored-versions',
      overnight: { total: snapshots.length, withoutFinal: snapshots.filter(snapshot =>
        ![snapshot.observed, ...(snapshot.observationRevisions || [])].some(item => item?.complete === true && item.status === 'final')).length },
      swing: { total: swing.length, pending: swing.filter(entry => entry.status === 'pending').length },
      benchmarks: benchmarkCounts } };
}

function closeSchedulerStateForTest() {
  return { lastRunDay: lastScheduledRunDay, failures: schedulerFailures, retryAt: schedulerRetryAt, failureDay: schedulerFailureDay };
}
function resetCloseSchedulerStateForTest() {
  lastScheduledRunDay = "";
  schedulerFailures = 0;
  schedulerRetryAt = 0;
  schedulerFailureDay = "";
}

// 某策略在某個收盤日是否已有 canonical formal capture（排程「該不該跑」與「跑完有沒有落盤」共用同一個判準）。
function hasFormalCapture(db, strategy, tradeDate) {
  const key = verificationPublicationKey(strategy, tradeDate, strategy === 'swing' ? SWING_FORMULA_VERSION : OVERNIGHT_FORMULA_VERSION);
  const store = db?.verificationPublications;
  const capture = store?.captures?.[store?.current?.[key]];
  return capture?.kind === 'formal' && capture.complete === true;
}

// 純決策：這一輪該不該跑、缺什麼。reference 的 asOf 是 ISO 日期字串。
// 2026-09-16 起認「兩市場對齊的收盤日」，不再只認「今天」：那天證交所整批收盤檔（STOCK_DAY_ALL）到 20 點多還是前一日、
// 隔天早上才更新，以前這種日子伺服器明明開著也永遠沒有正式快照（隔天看到「對齊日 ≠ 今天」就跳過）。
// 對齊日是今天 → 照舊；是今天的前一個排定交易日且還缺正式快照 → 補採（builder 本來就以資料日落盤、不看牆上日期，
// 發布時刻另有 publicationStartedAt 如實記錄，畫面上有人開 App 本來就會這樣補）；更早的不回補——整批收盤檔只有最新一天，也回不了。
function closeTasksDue({ today, reference, db, lastRunDay, holidayRows = [] }) {
  if (!today) return { due: false, reason: "no-date" };
  if (lastRunDay === today) return { due: false, reason: "already-ran" };
  const twse = toCompactDate(reference?.markets?.twse?.asOf || "") || "";
  const tpex = toCompactDate(reference?.markets?.tpex?.asOf || "") || "";
  if (!reference?.coverageComplete || !twse || twse !== tpex) return { due: false, reason: "reference-not-today" };
  const backfill = twse !== today;
  if (backfill && twse !== previousScheduledTradingDate(today, holidayRows)) return { due: false, reason: "reference-not-today" };
  const needOvernight = !hasFormalCapture(db, 'overnight', twse);
  const needSwing = !hasFormalCapture(db, 'swing', twse);
  // 前一日已經落盤、今天的檔還沒到：跟以前一樣當「今天的資料還沒齊」（會記今天的 reference attempt）。
  if (backfill && !needOvernight && !needSwing) return { due: false, reason: "reference-not-today" };
  return { due: true, reason: backfill ? "backfill" : "ok", tradeDate: twse, needOvernight, needSwing };
}

// 編排：deps 可注入（測試用）；正式路徑用模組內的 builder。
// deps.lastRunDay 沒給才使用／更新模組狀態（已跑日、失敗計數、退避）；給了就是純函式模式。
async function runScheduledCloseTasks(deps = {}) {
  // 先排獨立固定期間工作，不能被「今天採集完成」或原價格驗證無pending阻斷。
  if (deps.queueVerificationBenchmark) deps.queueVerificationBenchmark();
  else if (!deps.loadDb) queueVerificationBenchmark();
  const now = deps.now || new Date();
  const today = toTaipeiCompactDate(now);
  const useModuleState = deps.lastRunDay === undefined;
  if (useModuleState) {
    if (schedulerFailureDay && schedulerFailureDay !== today) {
      schedulerFailures = 0;
      schedulerRetryAt = 0;
      schedulerFailureDay = "";
    }
    if (schedulerFailures >= SCHEDULER_MAX_FAILURES_PER_DAY) return { ran: [], skipped: "daily-cap", persisted: false };
    if (now.getTime() < schedulerRetryAt) return { ran: [], skipped: "backoff", persisted: false };
  }
  const lastRunDay = useModuleState ? lastScheduledRunDay : deps.lastRunDay;
  // 補採前一個排定交易日要靠日曆判斷「前一個」是哪天；日曆沒快取就只用週末規則（連假隔天可能不補，收盤後照常跑今天）。
  const holidayRows = deps.holidayRows || cachedHolidayRows();
  // 這一輪實際在採的收盤日：今天，或補採時的前一個排定交易日。reference／DB 階段失敗記在今天。
  let tradeDate = today;
  const loadDbFn = deps.loadDb || loadDb;
  const saveAttempt = deps.recordCaptureAttempt || (deps.loadDb ? async () => {} : async (strategy, day, evidence) =>
    commitDbMutation(db => recordCaptureAttempt(db, strategy, day, evidence) ? true : skipDbMutation(false)));
  const captureStatusFor = (db, absent = 'incomplete', day = today) => Object.fromEntries(['overnight','swing'].map(strategy => {
    const key = verificationPublicationKey(strategy, day, currentVerificationIdentity(strategy).selectionVersion);
    const id = db.verificationPublications?.current?.[key];
    if (id) return [strategy, db.verificationCaptures?.[id]?.status || 'legacy-unknown'];
    const manifest = Object.values(db.verificationCaptures || {}).filter(item => item.strategy === strategy
      && toCompactDate(item.tradeDate) === day && item.canonical && item.status !== 'not-captured').sort(compareVerificationAttempts)[0];
    return [strategy, manifest?.status || absent];
  }));
  let activePhase = { stage: 'reference', strategy: null };
  try {
    const reference = await (deps.getReferenceData || getReferenceData)();
    activePhase = null;
    const db = await loadDbFn();
    const decision = closeTasksDue({ today, reference, db, lastRunDay, holidayRows });
    if (decision.tradeDate) tradeDate = decision.tradeDate;
    const ran = [];
    if (!decision.due) {
      if (decision.reason === 'reference-not-today') {
        await saveAttempt(null, today, { stage: 'reference', status: 'incomplete', reason: decision.reason,
          coverage: { complete: Boolean(reference.coverageComplete), markets: reference.markets || {} }, attemptedAt: now.toISOString() });
      }
      if (useModuleState) {
        schedulerFailures = 0;
        schedulerRetryAt = 0;
      }
      return { ran, skipped: decision.reason, persisted: false,
        ...(decision.reason === 'reference-not-today' ? { captureStatus: captureStatusFor(db, 'not-captured'),
          inputStatus: { stage: 'reference', status: 'incomplete', reason: decision.reason } } : {}) };
    }
    if (decision.needOvernight) {
      activePhase = { stage: 'capture', strategy: 'overnight' };
      await (deps.buildOvernightSignals || buildOvernightSignals)({ persistSnapshot: true });
      activePhase = null;
      ran.push("overnight");
    }
    if (decision.needSwing) {
      // buildSwingBoard 內部會先 advanceSwingVerification 再掃描落快照。
      activePhase = { stage: 'capture', strategy: 'swing' };
      await (deps.buildSwingBoard || buildSwingBoard)({});
      activePhase = null;
      ran.push("swing");
    } else {
      // closeTasksDue 已要求兩市場整批收盤對齊在 tradeDate，收盤日就是它（不需要再算眾數）。
      await (deps.advanceSwingVerification || advanceSwingVerification)(reference, tradeDate);
      ran.push("advance");
    }
    // 跑完再看一次 DB：builder 在歷史覆蓋不足時只回 provisional、絕不落盤，這種日子不可標記「已跑」，
    // 否則 README 說的「每日收盤後自動凍結」會靜默失敗、當天不再重試。
    const afterDb = await loadDbFn();
    const persisted = ['overnight', 'swing'].every(strategy => hasFormalCapture(afterDb, strategy, tradeDate));
    if (useModuleState) {
      // 補採記的是被補的那個收盤日（09/17 早上補 09/16 → 09/16），今天收盤後照常再跑今天。
      if (persisted) lastScheduledRunDay = tradeDate;
      schedulerFailures = 0;
      schedulerRetryAt = 0;
    }
    return { ran, skipped: "", persisted, tradeDate, captureStatus: captureStatusFor(afterDb, 'incomplete', tradeDate) };
  } catch (error) {
    // 只記真正失敗的階段；未開始／已完成的策略、DB讀取及獨立驗證推進都不是採集失敗。
    if (activePhase) await saveAttempt(activePhase.strategy, tradeDate,
      { stage: activePhase.stage, status: 'failed', reason: error?.code || 'capture-source-unavailable', attemptedAt: now.toISOString() }).catch(() => {});
    if (useModuleState) {
      schedulerFailures += 1;
      schedulerFailureDay = today;
      schedulerRetryAt = now.getTime() + SCHEDULER_INTERVAL_MS * 2 ** (schedulerFailures - 1);
    }
    throw error;
  }
}

function startCloseScheduler() {
  // 測試行程（import 模式、node --test 的子行程、spawn 真入口的整合測試）一律不啟動：
  // 排程會真的打官方 API，測試必須離線。NODE_TEST_CONTEXT 由 node --test 設定並被 spawn 繼承。
  if (schedulerDisabled || process.env.STOCK1_SKIP_LISTEN || process.env.NODE_ENV === "test" || process.env.NODE_TEST_CONTEXT || closeSchedulerTimer) return null;
  const tick = () => {
    // 關機中或尚未 ready 不跑：lease 釋放後再寫 DB 正是 writer lease 要擋的雙 writer。
    if (shutdownRequested || lifecycleStatus !== "ready") return;
    runScheduledCloseTasks().then((result) => {
      if (!result?.ran?.length) return;
      const label = { overnight: "隔日沖", swing: "波段", advance: "推進波段驗證" };
      console.log(`[Stock1] 收盤排程 ${compactToSlashDate(result.tradeDate)}${result.tradeDate !== toTaipeiCompactDate() ? "（補採前一交易日）" : ""}：${result.ran.map(item => label[item] || item).join("、")}${result.persisted ? "，正式快照已落盤" : "，尚未落盤（下一輪再試）"}`);
    }).catch((error) => {
      console.warn(`[Stock1] 收盤排程這一輪失敗（第 ${schedulerFailures} 次，${schedulerFailures >= SCHEDULER_MAX_FAILURES_PER_DAY ? "今天不再重試" : `${Math.round((schedulerRetryAt - Date.now()) / 60000)} 分鐘後重試`}）：`, error?.message || error);
    });
  };
  closeSchedulerTimer = setInterval(tick, SCHEDULER_INTERVAL_MS);
  closeSchedulerTimer.unref();
  // 啟動後 5 秒先跑一次：收盤後才開機的日子不用等 10 分鐘。handle 要留著，關機時一起清。
  closeSchedulerBootstrapTimer = setTimeout(tick, 5000);
  closeSchedulerBootstrapTimer.unref();
  return closeSchedulerTimer;
}

function stopCloseScheduler() {
  if (closeSchedulerTimer) clearInterval(closeSchedulerTimer);
  if (closeSchedulerBootstrapTimer) clearTimeout(closeSchedulerBootstrapTimer);
  closeSchedulerTimer = null;
  closeSchedulerBootstrapTimer = null;
}

function shutdownServer(_options = {}) {
  if (writerLease.backupActive) return Promise.reject(Object.assign(new Error("備份租約須由備份流程釋放"), { code: "BACKUP_LEASE_CONTEXT" }));
  shutdownRequested = true;
  stopCloseScheduler();
  if (!shutdownPromise) shutdownPromise = performShutdown();
  return shutdownPromise;
}

function startAbortedError() {
  return Object.assign(new Error("伺服器啟動已由安全關機取消"), { code: "START_ABORTED" });
}

function listenOnce(listenPort, listenHost) {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      server.off("error", onError);
      server.off("listening", onListening);
    };
    const onError = (error) => {
      cleanup();
      reject(error);
    };
    const onListening = () => {
      cleanup();
      if (!shutdownRequested) {
        resolve();
        return;
      }
      void closeHttpServer().then(
        () => reject(startAbortedError()),
        reject,
      );
    };
    server.once("error", onError);
    server.once("listening", onListening);
    try {
      server.listen(listenPort, listenHost);
    } catch (error) {
      cleanup();
      reject(error);
    }
  });
}

async function performStart(listenPort, listenHost) {
  // lease 必須早於任何 DB I/O；HTTP port 衝突不能當成資料庫單 writer 保證。
  const leasePaths = await acquireDataDirLease();
  // 日誌檔也算 DATA_DIR I/O：lease 到手才把暫存的啟動訊息落地。
  armServerLogFile();
  try {
    const canonicalDbPath = await validateDbPathWithinDataDir(
      leasePaths.canonicalDataDir,
      leasePaths.canonicalBackupDir,
    );
    // DATA_DIR 可互為父子；因此還要對實際 canonical DB 檔案再持有一把資源鎖。
    await acquireDbPathLeases(canonicalDbPath);
    // DB（含壞檔恢復）完成後才對外 ready，避免 listener 已開但第一個請求仍在初始化。
    await loadDb();
    if (shutdownRequested) throw startAbortedError();
    assertNoSeededPassword(listenHost);
    await listenOnce(listenPort, listenHost);
    if (shutdownRequested) {
      await closeHttpServer();
      throw startAbortedError();
    }
    serverStartedAt = new Date().toISOString();
    lifecycleStatus = "ready";
    const address = server.address();
    const actualPort = typeof address === "object" && address ? address.port : listenPort;
    console.log(`Stock1 server: http://${listenHost}:${actualPort}/`);
    // ready 之後才開排程：它會呼叫既有的 builder，必須等 DB 與 lease 都就緒。
    if (startCloseScheduler()) console.log("[Stock1] 收盤排程已啟動：每 10 分鐘檢查一次，兩市場整批收盤對齊後自動掃描並推進驗證（SCHEDULER=off 可關）。");
    // 原本只看環境變數：使用者在 UI 改完密碼之後，每次啟動還是照噴這一行；
    // 反過來在既有 DB 上設了 ADMIN_PASSWORD 就不噴了，但 hash 根本沒換。改看 DB 的實際狀態。
    // 全新安裝時這行必定出現，那正是它該做的事——把「密碼是公開的預設值」講出來，
    // 並告訴使用者去哪裡改（原訊息只說「不要這樣部署」，沒說怎麼辦）。
    const seededAccounts = (dbCache?.users || []).filter(usesSeededPassword);
    if (seededAccounts.length) {
      console.warn(
        `[Stock1] 帳號「${seededAccounts.map((item) => item.username).join("、")}」`
        + "仍在使用系統自動產生的預設密碼（README 公開寫著這組密碼，而這個 repo 是公開的）。"
        + "\n           請登入後到「更多 → 帳號管理」修改密碼。",
      );
    }
    if (usingDefaultAppSecret) {
      console.warn("[Stock1] APP_SECRET is not set. Broker credentials use a development encryption key.");
    }
    return server;
  } catch (error) {
    await releaseDataDirLease().catch((releaseError) => {
      console.error("[Stock1] 啟動失敗後釋放 DATA_DIR lease 失敗：", releaseError);
    });
    throw error;
  }
}

// 可由測試呼叫：綁任意埠（測試用 0＝臨時埠，絕不佔用預設 5174）。預設路徑行為與原本完全相同。
function startServer(listenPort = port, listenHost = host) {
  if (writerLease.backupActive) return Promise.reject(Object.assign(new Error("備份持鎖期間不可啟動服務"), { code: "BACKUP_LEASE_CONTEXT" }));
  try {
    validateStartupSecurity(listenHost);
  } catch (error) {
    return Promise.reject(error);
  }
  // 非 loopback listen（start:lan）時，手機打的 Host 是這台電腦的區域網路 IP，
  // 事先列舉本機介面位址放進白名單；純本機啟動維持只認 loopback。
  runtimeAllowedHosts.clear();
  if (!isLoopbackHost(listenHost)) {
    for (const entries of Object.values(networkInterfaces())) {
      for (const entry of entries || []) {
        if (entry?.address) runtimeAllowedHosts.add(String(entry.address).toLowerCase());
      }
    }
    if (listenHost && listenHost !== "0.0.0.0" && listenHost !== "::") {
      runtimeAllowedHosts.add(hostnameOfHeader(listenHost));
    }
  }
  if (server.listening) return Promise.resolve(server);
  if (startPromise) return startPromise;
  if (lifecycleStatus === "stopping") return Promise.reject(startAbortedError());
  lifecycleStatus = "starting";
  serverStartedAt = "";
  shutdownRequested = false;
  shutdownPromise = null;
  serverCloseCleanupPromise = null;
  const operation = performStart(listenPort, listenHost)
    .catch((error) => {
      if (error?.code !== "START_ABORTED" && lifecycleStatus !== "stopping") lifecycleStatus = "failed";
      throw error;
    })
    .finally(() => {
      if (startPromise === operation) startPromise = null;
    });
  startPromise = operation;
  return operation;
}

// ===== 伺服器日誌檔（2026-09-17）=====
// 常駐（工作排程＋守門腳本 scripts/stock1-watchdog.ps1）之後，視窗一關（含當機）主控台訊息就沒了：事後查不到「為什麼掛」、
// 「補採有沒有發生」。console.log／info／warn／error 照常印到主控台，另外同步 append 到 DATA_DIR/logs/server-YYYYMMDD.log
// （台北日期；守門腳本也寫同一個檔），保留 SERVER_LOG_KEEP_DAYS 天。只在真正當伺服器跑時裝（下面的 entry 區塊），測試 import
// 不裝；LOG_FILE=off 可關。寫檔失敗絕不能影響服務：吞掉、一分鐘後再試。量很小（啟動、排程、警告），同步 append 就好。
// **lease 之前不碰 DATA_DIR**：拿到 writer lease 前的行先暫存記憶體（最多 200 行），performStart 拿到 lease 後 armServerLogFile()
// 才一起落地；被 lease 拒絕的 contender 從頭到尾不在別人的 DATA_DIR 建任何東西（tests/backend/instance-lock 釘住：DATA_DIR 可能
// 被指到另一實例的 DB 暫存路徑，先 mkdir logs/ 會弄壞它的 atomic rename）。
const SERVER_LOG_KEEP_DAYS = 14;
const SERVER_LOG_PENDING_MAX = 200;
const serverLogDir = join(dataDir, "logs");
const serverLogState = { failedUntil: 0, prunedDay: "", armed: false, pending: [] };
const serverLogClock = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
function serverLogPath(day = toTaipeiCompactDate()) { return join(serverLogDir, `server-${day}.log`); }
function formatServerLogLine(level, args, now = new Date()) {
  return `${serverLogClock.format(now)} ${String(level).toUpperCase().padEnd(5)} ${formatLogArgs(...args)}\n`;
}
// 純函式：目錄裡哪些日誌檔已超過保留天數（只認 server-YYYYMMDD.log 這個命名，別的檔不碰）。
function staleServerLogFiles(fileNames, today, keepDays = SERVER_LOG_KEEP_DAYS) {
  const cutoff = addDaysCompact(today, -keepDays);
  return fileNames.filter(name => { const match = /^server-(\d{8})\.log$/.exec(name); return Boolean(match) && match[1] < cutoff; });
}
function pruneServerLogs(today) {
  if (serverLogState.prunedDay === today) return;
  serverLogState.prunedDay = today;
  try { for (const name of staleServerLogFiles(readdirSync(serverLogDir), today)) unlinkSync(join(serverLogDir, name)); } catch { /* 刪不掉就留著 */ }
}
function appendServerLog(level, args) {
  if (!serverLogState.armed) {
    if (serverLogState.pending.length < SERVER_LOG_PENDING_MAX) serverLogState.pending.push({ level, args, at: new Date() });
    return;
  }
  writeServerLogLine(level, args, new Date());
}
// 拿到 DATA_DIR writer lease 之後才呼叫：之後的行直接落地，之前暫存的一起補寫（保留原時間戳）。
function armServerLogFile() {
  serverLogState.armed = true;
  for (const item of serverLogState.pending.splice(0)) writeServerLogLine(item.level, item.args, item.at);
}
function writeServerLogLine(level, args, at) {
  const now = Date.now();
  if (now < serverLogState.failedUntil) return;
  const day = toTaipeiCompactDate(at);
  const line = formatServerLogLine(level, args, at);
  try {
    try { appendFileSync(serverLogPath(day), line); }
    catch (error) {
      if (error?.code !== "ENOENT") throw error;
      mkdirSync(serverLogDir, { recursive: true });
      appendFileSync(serverLogPath(day), line);
    }
    pruneServerLogs(day);
  } catch {
    serverLogState.failedUntil = now + 60 * 1000;
  }
}
const serverLogDisabled = ["off", "0", "false", "no"].includes(String(process.env.LOG_FILE || "").trim().toLowerCase());
function installServerLogFile() {
  if (serverLogDisabled) return false;
  for (const level of ["log", "info", "warn", "error"]) {
    const original = console[level].bind(console);
    console[level] = (...args) => { original(...args); appendServerLog(level, args); };
  }
  return true;
}

// 沒接住的例外／rejection：Node 預設直接死、原因只印在（即將消失的）主控台。先把原因寫進日誌，再盡量正常關機
// （釋放 writer lease、排空未寫的 DB），最多等 graceMs 就退出，讓守門腳本重新啟動。關機途中又炸就直接退出。
let fatalErrorHandled = false;
function resetFatalErrorStateForTest() { fatalErrorHandled = false; }
function handleFatalError(kind, error, { shutdown = () => shutdownServer({ reason: kind }), exit = code => process.exit(code), graceMs = 5000 } = {}) {
  if (fatalErrorHandled) { exit(1); return; }
  fatalErrorHandled = true;
  console.error(`[Stock1] ${kind}，服務將退出（守門腳本會在 10 分鐘內重新啟動）：`, error?.stack || error?.message || error);
  let exited = false;
  const leave = () => { if (exited) return; exited = true; exit(1); };
  // 寬限計時器刻意**不 unref**：關機卡住而事件迴圈已無其他工作時，unref 會讓程序在沒呼叫 exit(1) 的情況下自然結束
  // （退出碼 0、守門看不出是當機）——Node 22 的 CI 抓到的。頂多多活 graceMs。
  const timer = setTimeout(leave, graceMs);
  Promise.resolve().then(() => shutdown()).catch(() => {}).finally(() => { clearTimeout(timer); leave(); });
}
function installFatalErrorHandlers() {
  // 先標退出碼：即使後面任何路徑讓程序自然結束，也不會以 0 退出。
  const onFatal = kind => error => { process.exitCode = 1; handleFatalError(kind, error); };
  process.on("uncaughtException", onFatal("uncaughtException"));
  process.on("unhandledRejection", onFatal("unhandledRejection"));
}

// 測試（node --test）import 本檔時設 STOCK1_SKIP_LISTEN=1，改用 startServer(0) 綁臨時埠。
if (!process.env.STOCK1_SKIP_LISTEN) {
  if (installServerLogFile()) console.log(`[Stock1] 日誌同步寫到 ${serverLogPath()}（保留 ${SERVER_LOG_KEEP_DAYS} 天；LOG_FILE=off 可關）`);
  installFatalErrorHandlers();
  const closeFromLauncher = (reason) => {
    process.exitCode = process.exitCode || 0;
    void shutdownServer({ reason }).catch(() => {
      console.error("[Stock1] 安全關機失敗，請檢查本機持久化狀態。");
      process.exitCode = 1;
    }).finally(() => { if (process.connected) process.disconnect(); });
  };
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.once(signal, () => closeFromLauncher(signal));
  }
  // IPC 只由真正父程序建立；視窗關閉／父程序退出使管道斷線，也必須停止 writer。
  if (process.send) {
    process.on("message", message => { if (message?.type === "stock1-stop") closeFromLauncher("launcher"); });
    process.once("disconnect", () => closeFromLauncher("launcher-disconnect"));
  }
  const startFromEntry = process.send && !process.connected
    ? Promise.resolve().then(() => closeFromLauncher("launcher-already-disconnected"))
    : startServer();
  void startFromEntry.then(() => {
    if (process.connected && !shutdownRequested) {
      const address = server.address();
      process.send({ type: "stock1-ready", pid: process.pid, instanceId, port: address.port, host }, error => {
        if (error) closeFromLauncher("launcher-disconnect");
      });
    }
  }).catch((error) => {
    console.error("[Stock1] 伺服器啟動失敗：", error);
    process.exitCode = 1;
    if (process.connected) process.disconnect();
  });
}

// 給單元測試用的匯出：純函式＋資料層＋伺服器控制。不影響 `node server.mjs` 的執行行為。
export {
  acquireBackupSourceLease,
  calculatePortfolioPlanRisk, calculateNewPositionSize,
  buildTradePlanLinkEvidence,
  canonicalizeTradePlans, validatePortableTradePlans, emptyTradePlans,
  // 日期
  toTaipeiCompactDate, toCompactDate, compactToIsoDate, compactToSlashDate,
  compactToRocSlashDate, addMonthsCompact, addDaysCompact, compactDaysDiff, formatDate, rocYearToWestern, westernYearToRoc,
  // 解析／工具
  cleanCode, parseNumber, parsePercentNumber, unique, average, pct,
  // 行情正規化（quote-normalizers.test）
  normalizeDailyTwse, normalizeDailyTpex, normalizeMisQuote, normalizeFubonQuote,
  normalizeTaiexIndex, normalizeTxFuture, applyCorporateActionQuoteBaseline, normalizeTaifexMisTx, taifexContractMonthLabel,
  computeTurnoverPct, isOrdinaryStock, resolveIndustryName, normalizeWatchListsPayload,
  getReferenceData, getQuotes, fetchMisQuotes,
  // 市場摘要（market-summary.test）
  getMarketSummary, fetchTxQuote, buildStockMarketCalendarStatus, getMarketSessionStatus,
  // 隔日沖訊號引擎（overnight-engine.test）
  computeMetrics, evaluateGroups, scoreStrong, scoreDanger, scoreReversal, nextDayPerformance,
  buildOvernightSignals, buildBacktest, OVERNIGHT_CACHE_MAX_ENTRIES, BACKTEST_CACHE_MAX_ENTRIES,
  // 前向驗證（signal-verify.test）
  OVERNIGHT_FORMULA_VERSION, OVERNIGHT_SNAPSHOT_LIMIT, OVERNIGHT_MIN_DAYS, dayClusterCi, tQuantile975, overnightSnapshotFormulaVersion,
  storedObservationFor, invalidateVerifyHistoryCacheForTest, resetHistoryCacheForTest,
  // 大盤 regime 分層（taiex-regime.test）
  parseTaiexMonthlyPayload, getTaiexHistory, taiexRegime, regimeBucket, regimeStamp, getCurrentRegime, taiexPeriodBenchmark, REGIME_NEAR_MA60_BAND, openEntryReturnOf, dedupeRowsByCode, openEntryNetSummary, overnightMetricCoverage, aggregateOvernightRecords,
  parseTpexHoldingActions, getTpexHoldingActionMonth, calculateHoldingOutcome, verificationIdentity, verificationModelKey, currentVerificationIdentity, migrateVerificationMetadata, publishVerification, confirmVerificationPublication, canonicalVerificationScope, stripDuplicatedPublicationEvidence, packStoredCaptureEvidence, publicSignalsView, resolveTradePlanSource, authoritativeBenchmarkCaptures, attentionEntry, attentionInfoFromEntry, consecutiveListDays,
  buildCaptureManifest, summarizeCaptureCoverage, recordCaptureGaps, summarizeVerificationPopulation,
  getSwingHistoricalCalendar, fixedBenchmarkSpec, benchmarkModelKey, buildFixedHorizonObservation, buildMatchedBenchmark,
  runVerificationBenchmarkBatch, queueVerificationBenchmark, summarizeVerificationBenchmarks,
  summarizeFiniteMetric, classifyCohort, summarizeMatureVerification, getMaturityCalendar, officialCalendarCoversInterval,
  saveSignalSnapshot, nextScheduledTradingDate, previousScheduledTradingDate, isScheduledTradingDate, resolveNextTradingDate,
  holidayCalendarCoversYear,
  getTradingCalendarEvidence, getOfficialObservationEvidence, observeSignalSnapshot,
  buildSignalVerification, buildVerificationHistory,
  // 週/月K 聚合與波段日期 helper（history-aggregate.test）
  aggregateHistoryByPeriod, getWeekKey, addPreviousClose, resolveMarketCloseDate, appendTodayCloseBar, fetchStockHistoryMonth, getStockHistory,
  // 法人／融資券（institutional-margin.test）
  normalizeTwseInstitutionalRow, normalizeTpexInstitutionalRow,
  normalizeTwseMarginRow, normalizeTpexMarginRow, getInstitutionalData, getMarginData,
  // Host 白名單／來源位址（api-host-allowlist.test）
  isAllowedHost, hostnameOfHeader, clientAddressOf, forwardedClientAddress, forwardedListValue, trustProxyMode, trustProxyHops,
  // 券商憑證檔（broker-settings-guard.test）
  resolveBrokerCertPath, brokerCertFilePath,
  // 認證／加解密
  parseCookies, hashPassword, verifyPassword, hashToken, encryptJson, decryptJson,
  isValidUsername, LOGIN_FAIL_WINDOW_MS, LOGIN_FAILURE_MAX_ENTRIES, MAX_SESSIONS_PER_USER,
  pruneLoginFailures, isLoginBlocked, recordLoginFailure,
  isAddressBlocked, recordAddressFailure, ADDRESS_FAIL_LIMIT,
  resetLoginFailuresForTest, getLoginFailureSnapshotForTest,
  normalizeAlertsPayload, fetchJson,
  // 資料庫（測試掛鉤）
  loadDb, saveDb, writeFileAtomic, flushPersistence, commitDbMutation, skipDbMutation, getDbMutationEpochForTest,
  // sidecar 讀檔保護與每日備份（sidecar-corruption.test／db-backup.test）
  loadSidecarJson, saveFundamentalsHistory, loadSurveillanceHistory, loadRiskSourceMemory,
  resetDailyBackupThrottleForTest, SIDECAR_BACKUPS,
  // 持股損益
  TRADE_SCHEMA_VERSION, MAX_TRADE_RECORDS, isValidCompactCalendarDate, validateTradesMutationInput,
  computeTradeFee, computeTradeTax, computeTradeTaxRule,
  normalizeTradesPayload, migrateTradesPayloadToV2, buildPortfolio, sharesHeldBeforeExDate,
  // 官方商品主檔／交易商品 provenance
  PRODUCT_DIRECTORY_RULE_VERSION, classifyOfficialEtf,
  parseTwseEtfDirectorySnapshot, parseTpexEtfCategory, parseTpexEtfDirectorySnapshot,
  getProductDirectory, resolveOfficialInstruments, canonicalizeTradeInstrumentProvenance,
  tradeMoneyEstimateFingerprint, canonicalizeTradeMoneyProvenance,
  // 處置／監視
  SURVEILLANCE_RANK, classifySurveillance, parseDispositionPeriod, parseDispositionInterval, latestUpstreamDate,
  SURVEILLANCE_HISTORY_FIELDS, mergeSurveillanceDaySnapshot,
  VERIFY_ROUND_TRIP_COST_PCT, VERIFY_COST_NOTE, netReturnPct, applyCostScenario, calculateNetR,
  findMissingCorporateActions, corporateActionErrors, TRADE_CORPORATE_ACTION_SIDE,
  WIN_RATE_MIN_SAMPLES,
  lookupStockSurveillance, survFetchRecords, getSurveillanceBoard, getRiskSets, twseNoticeRowsOrNull,
  // 技術分析數學
  emaSeries, movingAverageSeries, computeMacd, findSwingPoints, buildTrendLine,
  buildFibonacci, buildTechnicalSignals, averageTrueRange, buildTechnicalAnalysis,
  buildAdjustedPeriodRows, resolveCorporateActionAdjustments,
  parseYahooSplitFactors, normalizeYahooHistoryRows,
  // 隔日沖／波段評分
  buildPick, buildRiskTags, buildReasons, buildPersonalScorecard, buildSettlementSchedule, DIVIDEND_TAX_RULES, estimateDividendTax,
  parseDayTradeStatsPayload, getDayTradeStats, buildChipTags, dividendAheadFor, loadChipSources, CHIP_THRESHOLDS, corporateActionGapRatio, officialCorporateActionRatio, plausibleShareFactor,
  backAdjustForCorporateActions, computeSwingFeatures, classifySwingScenario,
  SWING_FORMULA_VERSION, stockTickSize, roundToStockTick,
  buildSwingPlan, scoreSwing, buildSwingPick, preselectQuotes, preselectSwingQuotes,
  stockLimitUpPrice, isLimitUpLockedBar, stockLimitDownPrice, isLimitDownLockedBar,
  scanSwingBoard, buildSwingBoard, inspectSwingStock,
  // 波段前向驗證
  recordSwingVerification, swingVerificationFillModel, advanceSwingVerificationEntry, replaySwingVerificationHistory, advanceSwingVerification, applySwingCorporateAction, resetSwingAdvanceKeyForTest,
  swingAdvanceTargetDate,
  buildSwingVerificationSummary, invalidateSwingVerifySummaryCache, selectSwingVerificationWindow,
  selectSwingVerificationBatch,
  median, maxConsecutiveLossDays, worstResolvedDay,
  // 基本面
  rocYearMonthToIso, getMonthlyRevenue, getQuarterlyEps, getValuations, getDividendSchedule,
  normalizeDividendMarketRows, DIVIDEND_RATIO_MAX_PLAUSIBLE, appendDividendHistory,
  DIVIDEND_HISTORY_MAX_EVENTS_PER_CODE,
  // replaySwingVerificationHistory 是同步的，公司行動偵測要讀已載入的歸檔；
  // 生產路徑由 advanceSwingVerification 先 await，測試也必須照同一個順序來，
  // 否則偵測器會安靜地讀到空歸檔、把「沒載入」當成「沒有事件」。
  loadFundamentalsHistory, corporateActionHistoryForCode,
  normalizeCorporateActionResultRows, loadCorporateActionResultMonth, ensureCorporateActionResults,
  corporateActionResultMonthUsable, corporateActionResultPayloadRows, corporateActionResultMonthCovered, CORPORATE_ACTION_RESULT_MAX_MONTHS,
  corporateActionResultFor, corporateActionResultRatio, CORPORATE_ACTION_RESULT_URL,
  peekDividendSchedule, getCompanyDirectory, getIssuedShares, getCompanyMeta, buildFundamentals,
  fundamentalsSourceState, resetFundamentalsSourceCacheForTest,
  // 版本與更新檢查（app-version.test）
  readAppBuildInfo, getAppIdentity, readGitHubRepo, readPackedRef, normalizeUpdateComparison,
  // 靜態資產快取（api-data.test 的 ETag／gzip 契約）
  loadStaticAsset,
  // 收盤後排程（close-scheduler.test）
  closeTasksDue, hasFormalCapture, runScheduledCloseTasks, startCloseScheduler, stopCloseScheduler, SCHEDULER_INTERVAL_MS,
  formatServerLogLine, staleServerLogFiles, appendServerLog, armServerLogFile, handleFatalError, resetFatalErrorStateForTest, SERVER_LOG_KEEP_DAYS,
  computeShellVersion, applyShellVersion, shellVersionFromParts,
  apiRoutes,
  takeMisToken, configureMisBudgetForTest, fetchMisQuotesBudgeted,
  summarizeOperationalStatus, benchmarkMemoKey, recordCaptureAttempt,
  SCHEDULER_MAX_FAILURES_PER_DAY, closeSchedulerStateForTest, resetCloseSchedulerStateForTest,
  // 事件日曆／市場位階（market-events.test）
  thirdWednesday, upcomingMarketEvents, summarizeMarketBreadth, buildMarketBreadth,
  // 上櫃除權息候選池（tpex-exright-candidate.test）
  restoreTpexCorporateActionBaselines, TPEX_BASELINE_MAX_CODES, TPEX_BASELINE_BUDGET_MS,
  // 伺服器
  server, startServer, shutdownServer, buildMachineExport, MACHINE_EXPORT_FORMAT,
};
