// 發布前的判定與模型識別。資料庫讀寫、重送查找與時間確認留在 server.mjs。
import { compactToIsoDate, toCompactDate } from './date-utils.mjs';
import { stableJson } from './stable-json.mjs';

// v2：訊號判定改吃還原權息後的序列（D-02）。門檻一個都沒動，但除權息當天的漲跌幅與
// 均線基準變了，會改變哪些股票入選，所以舊快照不可與新快照混進同一個分母。
// v3：候選池加上絕對成交量下限 OVERNIGHT_MIN_VOLUME_LOTS（D-33）。
// v4（2026-09-05）：上櫃除權息日的股票以前結構性進不了候選池（整批收盤的 Change 是中文「除息」→
// previousClose null → 被 Number.isFinite 濾掉），現在由逐檔月歷史補官方參考價。候選池組成改變＝升版。
export const OVERNIGHT_FORMULA_VERSION = "overnight-v4-tpex-exright";
// 2026-07-13 前的快照尚未存 formulaVersion；當時只有這一版公式。
// 這個常數刻意與 current 分開，未來升版時不可把缺欄位舊資料誤認成新版。
const LEGACY_OVERNIGHT_FORMULA_VERSION = "overnight-v1-aggressive-controlled";

export function overnightSnapshotFormulaVersion(snapshot) {
  return String(snapshot?.formulaVersion || LEGACY_OVERNIGHT_FORMULA_VERSION);
}

// 選股邏輯版本：改動後快照版本不符就重算，避免沿用舊邏輯算出的清單（也讓「更完整才覆蓋」只在同版本內比較）。
// v18：拿掉目標價的「至少 +3%」下限（D-25）。那道下限會在上方壓力很近時把目標硬抬過壓力，
// reward 憑空變大、RR 虛胖，讓本該被 SWING_MIN_RR 剔除的設定通過——RR≥1 這道關等於失效。
// 實測 2026-07-24：13 檔通過 RR≥1 的標的裡，有 6 檔的目標是被這道下限抬上去的。
// 必須升版：驗證單記錄的是建立當下的 target，混在同一個分母裡等於把「目標被膨脹過的交易」
// 與「目標誠實的交易」當成同一組樣本統計，而兩者的觸價難度本質上不同。
// v17 只累積了不到一天的 pending 樣本、尚未產生任何已顯示的統計，代價極小。
// v19：回檔深度加上「低點必須在高點之後」的時序約束（D-11）。門檻數字沒動，但
// pullbackDepthPct 與量測幅度的算法變了，會改變哪些標的通過「曾回檔 ≥3%」與 RR≥1。
// v21：SWING_MIN_RR 改套在**淨** RR（已扣 0.471% 來回成本）上。門檻數字沒動，但毛 RR
// 1.0~1.2 那一段會被剔除——那些是「看起來剛好過關、扣掉成本其實賠錢」的設定。
// v20：走 Yahoo 備援時最後一根 K 的成交金額改由整批收盤補回（原本恆為 null）。
// scoreSwing 的流動性項最多 10 分，補回來之後排序會變 → 影響 recordSwingVerification
// 每個場景取前 40 檔的挑選順序，所以要與舊樣本分開統計。
// v22（2026-09-05）：scoreSwing 的 RR 項改用淨 RR（與門檻同口徑，影響前 40 名取樣），
// 且上櫃除權息日的股票不再結構性缺席候選池。舊快照失效重算；舊驗證單以版本分層保留。
export const SWING_FORMULA_VERSION = "swing-v22-net-rr-rank-tpex-exright";

// T03：選股、觀察、成本與母體各自升版；舊證據不能反推當時用的模型。
export function verificationIdentity(input = {}) {
  const value = input.identity || input;
  return Object.fromEntries([
    'snapshotSchemaVersion', 'selectionVersion', 'evaluationVersion', 'costModelVersion',
    'cohortPolicyVersion', 'entryModel', 'returnBasis',
  ].map(key => [key, value[key] ?? (key === 'selectionVersion' ? input.formulaVersion : undefined) ?? 'legacy-unknown']));
}

export function verificationModelKey(identity) {
  return stableJson(verificationIdentity(identity));
}

export function priceVerificationIdentity(strategy) {
  return verificationIdentity({
    snapshotSchemaVersion: 2,
    selectionVersion: strategy === 'swing' ? SWING_FORMULA_VERSION : OVERNIGHT_FORMULA_VERSION,
    evaluationVersion: strategy === 'swing' ? 'swing-price-observation-v1' : 'overnight-price-observation-v1',
    costModelVersion: 'flat-round-trip-0.471pct-v1',
    cohortPolicyVersion: 'first-canonical-publication-v1',
    entryModel: 'signal-close-observation', returnBasis: 'adjusted-reference-price',
  });
}

export function currentVerificationIdentity(strategy) {
  return { ...priceVerificationIdentity(strategy), evaluationVersion: `${strategy}-hypothetical-holding-v1`,
    costModelVersion: 'initial-notional-flat-0.471pct-v1', returnBasis: 'cash-holding-return' };
}

export function isHoldingIdentity(input) { return verificationIdentity(input).returnBasis === 'cash-holding-return'; }
export function knownPriceCost(input) { return verificationIdentity(input).costModelVersion === 'flat-round-trip-0.471pct-v1'; }

export function issuedVerificationIdentity(capture, nextOpen = false) {
  return { ...verificationIdentity(capture), cohortPolicyVersion: 'first-canonical-issued-manifest-v1',
    ...(nextOpen ? { entryModel: 'next-open-price-observation', evaluationVersion: 'swing-next-open-price-observation-v1',
      returnBasis: 'adjusted-reference-price', costModelVersion: 'flat-round-trip-0.471pct-v1' } : {}) };
}

export function canonicalVerificationScope(strategy) {
  return strategy === 'swing' ? { maxCandidates: 240, scenarioKey: '', limit: 40 } : { maxCandidates: 260, maxPerGroup: 20 };
}

export function verificationPublicationKey(strategy, asOf, selectionVersion) {
  return stableJson({ strategy, tradeDate: compactToIsoDate(toCompactDate(asOf)), selectionVersion });
}

export function isCanonicalVerificationScope(strategy, scope) {
  return stableJson(scope) === stableJson(canonicalVerificationScope(strategy));
}

// 排除採集時刻，保留資料日與內容，使相同輸入可以重用原發布。
export function verificationInputContent(value) {
  if (Array.isArray(value)) return value.map(verificationInputContent);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).filter(([key]) => !['observedAt','fetchedAt','generatedAt'].includes(key))
    .map(([key,item]) => [key, verificationInputContent(item)]));
}

export function verificationScanAccounting(body, tradeDate) {
  const candidates = body.candidatePool || null;
  const outcomes = body.inputEvidence || [];
  const keys = candidates?.map(item => `${item.exchange}:${item.code}`) || [];
  const terminal = candidates !== null && candidates.length === body.scanQuality?.candidateCount
    && new Set(keys).size === keys.length && candidates.every((item, index) => item.candidateRank === index + 1
      && Number.isFinite(item.price) && item.price > 0 && item.source && toCompactDate(item.sourceAsOf || '') === toCompactDate(tradeDate))
    && outcomes.length === candidates.length && outcomes.every(item => keys.includes(`${item.exchange}:${item.code}`)
      && item.outcome && item.outcome !== 'scan-incomplete')
    && new Set(outcomes.map(item => `${item.exchange}:${item.code}`)).size === keys.length;
  const markets = body.coverage?.markets || {};
  const marketsComplete = ['twse', 'tpex'].every(key => toCompactDate(markets[key]?.asOf || '') === toCompactDate(tradeDate));
  const allFailed = outcomes.length > 0 && outcomes.every(item => item.outcome === 'source-error'
    || (item.sourceEvidence?.official?.length > 0 && item.sourceEvidence.official.every(source => source.status === 'failed')
      && !['success', 'confirmed-empty'].includes(item.sourceEvidence.fallback?.status)));
  return { terminal, marketsComplete, allFailed };
}

// 完整採集可以選出零檔。提供候選池時，另驗每檔終態、兩市場資料日與整批來源失敗。
export function isVerificationComplete(body, tradeDate, selectionVersion) {
  const quality = body.scanQuality;
  if (body.provisional || body.coverage?.complete !== true || quality?.reliable !== true
    || !Number.isInteger(quality.candidateCount) || quality.candidateCount < 0
    || quality.completedCount !== quality.candidateCount || selectionVersion === 'legacy-unknown') return false;
  if (!body.candidatePool) return true;
  const { terminal, marketsComplete, allFailed } = verificationScanAccounting(body, tradeDate);
  return terminal && marketsComplete && !allFailed;
}

// 僅為新版本分類。相同輸入已在交易草稿中查找並重用，不在這裡新增版本。
export function publicationKind({ complete, canonical, hasFormal }) {
  if (!complete) return 'provisional';
  if (!canonical) return 'research';
  return hasFormal ? 'correction' : 'formal';
}
