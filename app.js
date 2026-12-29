// 外殼發行宣告：伺服器送出 app.js 時把下一行的佔位換成所有外殼資產的內容雜湊（server.mjs computeShellVersion），
// 不再手動同步 sw.js 遞增 vN；直接用磁碟上的檔（jsdom 測試）才看得到佔位值。這行要留在前 300 字元內（pwa-lifecycle 釘住）。
// eslint-disable-next-line no-unused-vars -- 瀏覽器測試與舊分頁比對透過 global 讀
const APP_SHELL_VERSION = "stock1-shell-dev";

const { finiteNumberOrNull, positivePriceOrNull, referencePrice, nonTradePrice, CLOCK_TOLERANCE_MS } = Stock1Quotes;

if (window.location.protocol === "file:") {
  window.location.replace("http://127.0.0.1:5174/");
}

const strategyCatalog = {
  strong: [
    {
      label: "量價轉強",
      aliases: ["權證偏多", "權證做多"],
      description: "價格走強且量能放大，先當作盤中轉強觀察，不等於買進訊號。",
      basis: "本機推估：漲幅、均量比、成交量與短線走勢。",
    },
    {
      label: "量能集中",
      aliases: ["資金買進", "主投買進股"],
      description: "量能和連量集中放大，代表市場注意度提高；目前不是正式法人或分點資料。",
      basis: "本機推估：成交量、連量、漲幅排序。",
    },
    {
      label: "沿線轉強",
      aliases: ["資金沿線", "主投買沿上"],
      description: "股價沿短線均線往上，偏趨勢延伸觀察。",
      basis: "本機推估：短線走勢、量能、均線方向。",
    },
    {
      label: "強勢突破",
      aliases: ["飆風向上股"],
      description: "強勢突破型股票，重點是漲幅與短線動能。",
      basis: "本機推估：漲幅、即時走勢與量能。",
    },
    {
      label: "上軌突破",
      aliases: ["布林突破", "布林多啵叭"],
      description: "布林通道是真實技術指標；這裡指股價接近或突破上軌的偏多觀察。",
      basis: "目前只用本機樣本推估，尚未全市場正式計算布林上軌。",
    },
    {
      label: "急漲高波動",
      aliases: ["空方回補", "嗄爆空單股"],
      description: "上漲快速、可能讓空方回補的股票，屬高波動觀察。",
      basis: "本機推估：急漲、量能與連量。",
    },
    {
      label: "多頭回檔",
      aliases: ["多頭回檔買"],
      description: "多頭趨勢中短線回檔後重新轉強。",
      basis: "本機推估：回檔幅度、短線反彈與均線位置。",
    },
    {
      label: "下緣反彈",
      aliases: ["下軌低接買"],
      description: "接近布林下緣或短線低檔後反彈，風險比突破型高。",
      basis: "本機推估：低檔反彈、均線與量能。",
    },
  ],
  weak: [
    {
      label: "轉弱觀察",
      aliases: ["權證偏空", "權證做空"],
      description: "價格或短線結構轉弱，適合先放進風險觀察。",
      basis: "本機推估：弱勢價格與題材標籤。",
    },
    {
      label: "量增轉弱",
      aliases: ["主投賣出股"],
      description: "量能放大但價格偏弱，適合觀察賣壓或反彈無力。",
      basis: "本機推估：跌幅、量能與連量。",
    },
    {
      label: "弱勢沿線",
      aliases: ["弱勢沿下軌"],
      description: "價格沿弱勢趨勢下滑，偏風險觀察。",
      basis: "本機推估：短線走勢與均線方向。",
    },
    {
      label: "月線轉弱",
      aliases: ["月線下彎空"],
      description: "中期均線轉弱，偏空方趨勢觀察。",
      basis: "本機推估：均線方向與跌幅。",
    },
    {
      label: "下軌跌破",
      aliases: ["布林空啵叭"],
      description: "布林通道是真實技術指標；這裡指股價接近或跌破下軌的偏空觀察。",
      basis: "目前只用本機樣本推估，尚未全市場正式計算布林下軌。",
    },
    {
      label: "高檔轉弱",
      aliases: ["高檔轉弱"],
      description: "高檔區轉弱，適合風險控管觀察。",
      basis: "本機推估：高檔跌幅、量能與走勢。",
    },
  ],
  intraday: [
    {
      label: "爆量急動",
      aliases: ["盤中爆量", "即時爆量"],
      description: "盤中量能明顯放大且價格有動，適合先看是否追價過熱或資金集中。",
      basis: "目前觀察池：已載入股票的即時漲跌、均量比、成交量與短線走勢；不是全市場掃描。",
    },
    {
      label: "急漲觀察",
      aliases: ["盤中急漲"],
      description: "盤中漲幅較大或短線走勢轉強，偏機會觀察，但仍需看成交量與風險。",
      basis: "目前觀察池：官方即時報價 + 本機短線走勢推估。",
    },
    {
      label: "急跌觀察",
      aliases: ["盤中急跌"],
      description: "盤中跌幅較大或短線走勢轉弱，偏風險觀察。",
      basis: "目前觀察池：官方即時報價 + 本機短線走勢推估。",
    },
  ],
  turnover: [
    {
      label: "量能熱區",
      aliases: ["資金關注焦點"],
      description: "量能和週轉率偏高的資金熱區。",
      basis: "本機推估：成交量、週轉率、均量比。",
    },
    {
      label: "換手高危",
      aliases: ["大量換手高危"],
      description: "大量換手代表熱度高，但也代表追高風險高。",
      basis: "本機推估：爆量、振幅、週轉率。",
    },
    {
      label: "短線熱區",
      aliases: ["隔日沖熱區"],
      description: "疑似短線資金聚集區，需搭配隔日沖公式和風險清單看。",
      basis: "本機推估：量能、漲幅、連量。",
    },
    {
      label: "爆量警戒",
      aliases: ["爆量警戒"],
      description: "成交量異常放大，先看風險再看機會。",
      basis: "本機推估：量比、成交量、振幅。",
    },
  ],
};

const strategies = Object.fromEntries(
  Object.entries(strategyCatalog).map(([key, items]) => [key, items.map((item) => item.label)])
);

// 股票池：啟動時由官方報價（自選股、預設清單、隔日沖訊號）動態建立，不再使用寫死的展示資料。
const stocks = [];

const state = {
  screen: "overnight",
  universe: "overnight",
  overnightView: "overview",
  surveillanceTab: "aboutToDispose",
  strategy: "量價轉強",
  sort: "flow",
  sortDir: "desc",
  selectedCode: "2330",
  watchList: "1",
  detailTab: "即時",
  indicator: "量價摘要",
  direction: "all",
  minTurnover: 0,
  // 是否在選股清單顯示注意/處置/全額交割股（帶風險標籤）。預設顯示，可切換。
  showSurveillance: true,
  // 處置看板「只看自選股」開關（預設關）。
  survMineOnly: false,
  // 處置看板排序/篩選/搜尋（Phase 2）。
  survSort: "default",
  survMarket: "all",   // all | TWSE | TPEx
  survInterval: "all", // all | 5 | 20（僅處置相關分頁）
  survQuery: "",
  watchOnly: false,
  addMode: false,
  watchEditMode: false,
  watchFilter: "all",
  watchSelection: new Set(),
  morePanel: "source",
  technicalCode: "2330",
  technicalPeriod: "day",
};

const SELECTED_CODE_STORAGE_KEY = "stock1-selected-code-v1";

// 「顯示注意/處置股」開關：跨 session 記住使用者的選擇（預設顯示）。
const SHOW_SURVEILLANCE_KEY = "stock1.showSurveillance.v1";
try {
  const saved = window.localStorage.getItem(SHOW_SURVEILLANCE_KEY);
  if (saved === "0") state.showSurveillance = false;
} catch {}
function setShowSurveillance(show) {
  state.showSurveillance = !!show;
  try { window.localStorage.setItem(SHOW_SURVEILLANCE_KEY, show ? "1" : "0"); } catch {}
  render();
}

// 處置看板「只看自選股」開關與排序偏好：跨 session 記住。
const SURV_MINE_ONLY_KEY = "stock1.survMineOnly.v1";
const SURV_SORT_KEY = "stock1.survSort.v1";
try {
  if (window.localStorage.getItem(SURV_MINE_ONLY_KEY) === "1") state.survMineOnly = true;
  const sort = window.localStorage.getItem(SURV_SORT_KEY);
  if (sort) state.survSort = sort;
} catch {}
function setSurvMineOnly(on) {
  state.survMineOnly = !!on;
  try { window.localStorage.setItem(SURV_MINE_ONLY_KEY, on ? "1" : "0"); } catch {}
  renderSurveillanceScreen();
}

function restoreSelectedCode() {
  try {
    const payload = JSON.parse(window.localStorage.getItem(SELECTED_CODE_STORAGE_KEY) || "");
    const code = String(payload?.code || "").trim();
    if (!isValidSecurityCode(code)) return "";
    // 「記住上次看的股票」只在同一天內有效：盤中重新整理不會跳掉，
    // 隔天打開回到台積電/0050 的固定起點，不會停在很久以前點過的股票。
    return String(payload?.date || "") === getTaiwanClockParts().isoDate ? code : "";
  } catch {
    return "";
  }
}

// 當天看過的股票優先；全新一天的起點在 restoreWatchLists() 之後決定。
const storedSelectedCode = restoreSelectedCode();
if (storedSelectedCode) {
  state.selectedCode = storedSelectedCode;
  state.technicalCode = storedSelectedCode;
}

const initialParams = new URLSearchParams(window.location.search);
const SCREEN_KEYS = ["overnight", "screener", "strategy", "watchlist", "technical", "surveillance", "more"];
const LAST_SCREEN_KEY = "stock1.lastScreen.v1";
const initialScreen = initialParams.get("screen");
if (SCREEN_KEYS.includes(initialScreen)) {
  state.screen = initialScreen;
} else if (!initialScreen) {
  // 沒指定 ?screen= 才套上次看的畫面（分享連結或書籤帶了畫面就照它）。
  try {
    const remembered = localStorage.getItem(LAST_SCREEN_KEY);
    if (SCREEN_KEYS.includes(remembered)) state.screen = remembered;
  } catch {
    // localStorage 不可用時照預設。
  }
}
const initialTechnicalCode = String(initialParams.get("code") || "").trim().toUpperCase().replace(/[^0-9A-Z]/g, "");
if (initialTechnicalCode) state.technicalCode = initialTechnicalCode;
const initialTechnicalPeriod = initialParams.get("period");
if (["day", "week", "month"].includes(initialTechnicalPeriod)) state.technicalPeriod = initialTechnicalPeriod;

// 全新使用者的起手清單：只放兩檔指標性標的當示範，其餘清單留白讓使用者自己建。
// （已使用過的人以自己存過的清單為準，不受這裡影響。）
const watchLists = {
  1: new Set(["2330", "0050"]),
  2: new Set(),
  3: new Set(),
};
const MAX_WATCHLIST_CODES_PER_LIST = 100;
const MAX_PRICE_ALERTS = 50;

const WATCH_LIST_STORAGE_KEY = "stock1-watch-lists-v1";
const DATA_SOURCE_STORAGE_KEY = "stock1-data-source-v1";

restoreWatchLists();

// 每天第一次打開的起點：台積電/0050 之間隨機（個股視角 vs 大盤視角）。
// 不用自選清單第一檔，避免每次打開都固定看到同一檔。
if (!storedSelectedCode) {
  const freshStart = Math.random() < 0.5 ? "2330" : "0050";
  state.selectedCode = freshStart;
  // 網址帶了 ?code= 時以網址為準，不要蓋掉。
  if (!initialTechnicalCode) state.technicalCode = freshStart;
}

const sourceState = {
  selected: restoreDataSource(),
  sources: {},
  loading: false,
  error: "",
};

const authState = {
  checked: false,
  user: null,
  error: "",
  warnings: {},
  // 登入閘從哪裡打開（"holdings"／"alerts"）：登入成功後回到原處續作，取消則回原 opener。
  loginIntent: null,
  // REQUIRE_LOGIN=on 的站台：未登入時整個站台鎖在登入閘、開機不抓資料（bootDeferred），登入後補跑。
  requireLogin: false,
  bootDeferred: false,
};
let authScopeGeneration = 0;

const PERSONAL_BACKUP_FORMAT = "stock1-personal-backup";
const PERSONAL_BACKUP_FORMAT_VERSION = 2;
const PERSONAL_BACKUP_MAX_FILE_BYTES = 16 * 1024 * 1024;
const PERSONAL_RESTORE_OPTIONS = Object.freeze({
  watchLists: "replace",
  alerts: "replace",
  trades: "replace",
  stockNotes: "merge",
  companyProfiles: "skip",
});
const personalBackupState = {
  requestSeq: 0,
  previewToken: "",
  expiresAt: "",
  preview: null,
  fileName: "",
  sourceName: "",
  sourceUsername: "",
  loading: false,
  restoring: false,
  status: "尚未選擇備份檔。",
  statusTone: "idle",
};

const brokerSettingsState = {
  loaded: false,
  loading: false,
  saving: false,
  testing: false,
  status: null,
  error: "",
  testMessage: "",
};

const adminUsersState = {
  loaded: false,
  loading: false,
  creating: false,
  users: [],
  error: "",
};

let watchListSyncTimer = 0;

const dataState = {
  mode: sourceState.selected,
  source: "",
  lastUpdated: "",
  quoteCount: 0,
  realtimeCount: 0,
  fallbackCount: 0,
  // 後端 /api/quotes 會回「上市與上櫃整批收盤資料日尚未對齊」「沿用 last-good」等 warnings，
  // 隔日沖與策略雷達都有渲染，唯獨主報價畫面以前連欄位都沒有 → 使用者不知道自己在看舊價。
  warnings: [],
  degraded: false,
  // `error` 被兩種嚴重度共用：整輪失敗（catch）與「資料到了、只是部分即時源失敗」（成功路徑）。
  // 兩者對使用者的意義完全不同，所以另外記「從什麼時候開始整輪失敗」。
  error: "",
  // 整輪更新失敗的起始時刻（成功一次就清空）。有值＝畫面上的價格已經停在 lastUpdated，
  // 而且到價提醒也停擺了——這兩件事以前完全沒有出口。
  failedSince: "",
  loadedOnce: false,
};

const institutionalState = {
  loaded: false,
  loading: false,
  records: {},
  source: "",
  asOf: "",
  lastUpdated: "",
  error: "",
  warnings: [],
};

const marketState = {
  selected: "tx",
  markets: {},
  source: "",
  lastUpdated: "",
  error: "",
  warnings: [],
};

const marketSessionState = {
  stock: null,
  loadingPromise: null,
  retryAt: 0,
  warnings: [],
};

const marginState = {
  loaded: false,
  loading: false,
  records: {},
  source: "",
  asOf: "",
  error: "",
  warnings: [],
};

const overnightState = {
  loaded: false,
  loading: false,
  error: "",
  errorCode: "",
  // 本次掃描請求的開始時間（只由最新請求設定／清除），純顯示用：等待畫面的經過秒數。
  startedAt: 0,
  asOf: "",
  source: "",
  groups: null,
  surveillanceCount: 0,
  warnings: [],
};

// 處置看板（即將處置／處置中／即將出關／鉅額交易／注意股）
const surveillanceBoardState = {
  loaded: false,
  loading: false,
  error: "",
  asOf: "",
  data: null,
  loadedDate: "",
};

const strategyState = {
  loaded: false,
  loading: false,
  error: "",
  errorCode: "",
  startedAt: 0,
  asOf: "",
  source: "",
  scenario: "midBandDefense",
  picks: [],
  scenarios: [],
  matchedCount: 0,
  candidateCount: 0,
  generatedAt: "",
  riskPolicy: "",
  warnings: [],
  // /api/swing 每條路徑都回 publication（kind：formal／correction／research／provisional／not-persisted）；
  // 切場景與載入失敗時清空，不借上一個場景的發布身份。
  publication: null,
};

const technicalState = {
  controller: null,
  loading: false,
  error: "",
  data: null,
  requestId: 0,
};

const verifyState = {
  loaded: false,
  loading: false,
  data: null,
  error: "",
};

const backtestState = {
  loaded: false,
  loading: false,
  data: null,
  error: "",
};

const verifyHistoryState = {
  loaded: false,
  loading: false,
  data: null,
  error: "",
  expanded: new Set(), // 手機逐日表（M4）展開的日期；行情重繪不會收回去
  visibleDays: 5, // 手機逐日表先給 5 天，「顯示更早」一次 +20（桌機 CSS 全顯示，不理這個數）
};

const notesState = {
  code: "",
  loading: false,
  notes: [],
  error: "",
};

const companyState = {
  code: "",
  loading: false,
  data: null,
  error: "",
  editing: false,
};

// 基本面（月營收/EPS/估值/除權息）：per-code 快取，detail panel「基本面」籤與技術頁區塊共用。
const fundamentalsState = {
  byCode: new Map(), // code → { loading, data, error, at }
};

const searchState = {
  controller: null,
  token: 0,
  query: "",
  loading: false,
  remote: [],
  // /api/symbols 信封的 generatedAt／dataQuality／warnings：遠端列的漲跌來自官方整批 reference（最近收盤），
  // 不是 MIS 即時；以前整個信封只留 results，使用者看到 +2.07% 卻不知道那是哪一天的。
  remoteMeta: null,
  error: "",
  timer: 0,
};

function getAllStrategyMeta() {
  return Object.values(strategyCatalog).flat();
}

function getStrategyMeta(label) {
  return getAllStrategyMeta().find((item) => item.label === label || item.aliases.includes(label));
}

function formatStrategyLabel(label) {
  return getStrategyMeta(label)?.label || label;
}

function formatExchangeLabel(exchange) {
  if (exchange === "TPEx") return "上櫃";
  if (exchange === "TWSE") return "上市";
  return exchange || "";
}

function stockIntradayScore(stock) {
  const change = Number(stock.change) || 0;
  const avgVol = Number(stock.avgVol) || 0;
  const total = Number(stock.total) || 0;
  const flow = Number(stock.flow) || 0;
  const trend = recentTrendPercent(stock.spark || []);
  const volumeHeat = Math.log10(Math.max(total + flow, 1)) * 9;
  return Math.abs(change) * 12 + avgVol * 18 + Math.abs(trend) * 4 + volumeHeat;
}

function stockMatchesIntradayStrategy(stock, label) {
  const change = Number(stock.change) || 0;
  const avgVol = Number(stock.avgVol) || 0;
  const total = Number(stock.total) || 0;
  const flow = Number(stock.flow) || 0;
  const trend = recentTrendPercent(stock.spark || []);
  const hasVolume = avgVol >= 1.8 || total >= 2500 || flow >= 1200;
  if (label === "急漲觀察") return change >= 2.5 || (change >= 1 && trend > 1.2);
  if (label === "急跌觀察") return change <= -2.5 || (change <= -1 && trend < -1.2);
  return hasVolume && (Math.abs(change) >= 0.8 || Math.abs(trend) >= 1.2);
}

function stockStrategySnapshot(stock) {
  const spark = Array.isArray(stock.spark) ? stock.spark.map(Number).filter(Number.isFinite) : [];
  const recent = spark.slice(-10);
  const last = spark.at(-1) || Number(stock.price) || 0;
  const mean = average(recent);
  const deviation = standardDeviation(recent) || Math.max(Math.abs(mean) * 0.01, 1);
  const ma3 = average(spark.slice(-3));
  const ma8 = average(spark.slice(-8));
  const maBias = ma8 ? ((ma3 - ma8) / ma8) * 100 : 0;
  return {
    change: Number(stock.change) || 0,
    avgVol: Number(stock.avgVol) || 0,
    total: Number(stock.total) || 0,
    flow: Number(stock.flow) || 0,
    turnover: Number(stock.turnover) || 0,
    trend: recentTrendPercent(spark),
    maBias,
    bandPosition: deviation ? (last - mean) / deviation : 0,
  };
}

function stockHasLegacyStrategyTag(stock, meta, label) {
  const stockStrategies = Array.isArray(stock.strategies) ? stock.strategies : [];
  if (!meta) return stockStrategies.includes(label);
  return stockStrategies.some((strategy) => strategy === meta.label || meta.aliases.includes(strategy));
}

function stockMatchesStrongStrategy(stock, label) {
  const meta = getStrategyMeta(label);
  if (!isQuoteBackedStock(stock)) return stock.groups?.includes("strong") && stockHasLegacyStrategyTag(stock, meta, label);
  const signal = stockStrategySnapshot(stock);
  const isUp = signal.change > 0;
  const hasVolume = signal.avgVol >= 1.2 || signal.total >= 2000 || signal.flow >= 1000;
  if (!isUp) return false;
  if (label === "量價轉強") return hasVolume && (signal.trend >= -0.5 || signal.avgVol >= 1.5);
  if (label === "量能集中") return signal.avgVol >= 1.5 || signal.total >= 3000 || signal.flow >= 1200;
  if (label === "沿線轉強") return signal.trend > 0 || signal.maBias > 0;
  if (label === "強勢突破") return signal.change >= 2 || signal.trend >= 2;
  if (label === "上軌突破") return signal.bandPosition >= 0.8 || (signal.trend > 1 && signal.maBias >= 0);
  if (label === "急漲高波動") return signal.change >= 3 && hasVolume;
  if (label === "多頭回檔") return hasVolume && signal.maBias >= -1 && signal.trend > -1;
  if (label === "下緣反彈") return hasVolume && (signal.bandPosition <= -0.4 || signal.trend > 1);
  return hasVolume;
}

function stockMatchesWeakStrategy(stock, label) {
  const meta = getStrategyMeta(label);
  if (!isQuoteBackedStock(stock)) return stock.groups?.includes("weak") && stockHasLegacyStrategyTag(stock, meta, label);
  const signal = stockStrategySnapshot(stock);
  const isDown = signal.change < 0;
  const hasVolume = signal.avgVol >= 1.2 || signal.total >= 2000 || signal.flow >= 1000;
  if (!isDown) return false;
  if (label === "轉弱觀察") return signal.trend < 0 || hasVolume;
  if (label === "量增轉弱") return hasVolume;
  if (label === "弱勢沿線") return signal.trend < 0 || signal.maBias < 0;
  if (label === "月線轉弱") return signal.maBias < 0 || signal.trend < -1;
  if (label === "下軌跌破") return signal.bandPosition <= -0.8 || signal.trend < -1;
  if (label === "高檔轉弱") return signal.change <= -2 || hasVolume;
  return true;
}

function stockMatchesTurnoverStrategy(stock, label) {
  const meta = getStrategyMeta(label);
  if (!isQuoteBackedStock(stock)) return stock.groups?.includes("turnover") && stockHasLegacyStrategyTag(stock, meta, label);
  const signal = stockStrategySnapshot(stock);
  const hasVolume = signal.avgVol >= 1.5 || signal.total >= 2500 || signal.flow >= 1200 || signal.turnover >= 3;
  if (label === "量能熱區") return hasVolume;
  if (label === "換手高危") return signal.avgVol >= 2 || signal.total >= 4000 || signal.turnover >= 5;
  if (label === "短線熱區") return hasVolume && Math.abs(signal.change) >= 1;
  if (label === "爆量警戒") return signal.avgVol >= 2.5 || signal.total >= 5000 || signal.turnover >= 5;
  return hasVolume;
}

function stockMatchesStrategy(stock, label) {
  if (stock.quoteMissing || referencePrice(stock)) return false;
  const meta = getStrategyMeta(label);
  const normalized = meta?.label || label;
  if (strategies.intraday.includes(normalized)) return stockMatchesIntradayStrategy(stock, normalized);
  if (strategies.strong.includes(normalized)) return stockMatchesStrongStrategy(stock, normalized);
  if (strategies.weak.includes(normalized)) return stockMatchesWeakStrategy(stock, normalized);
  if (strategies.turnover.includes(normalized)) return stockMatchesTurnoverStrategy(stock, normalized);
  return stockHasLegacyStrategyTag(stock, meta, label);
}

function countStrategyMatches(label, universe = state.universe) {
  const normalized = getStrategyMeta(label)?.label || label;
  const isKnownStrategy = Object.values(strategies).some((list) => list.includes(normalized));
  if (isKnownStrategy) {
    return stocks.filter((stock) => stockMatchesStrategy(stock, label)).length;
  }
  return stocks.filter((stock) => stock.groups.includes(universe) && stockMatchesStrategy(stock, label)).length;
}

const indicatorLabels = ["量價摘要", "法人籌碼", "技術均線", "風險提醒"];

const indicatorButtonMeta = {
  量價摘要: { badge: "估算", tone: "estimate" },
  法人籌碼: { badge: "待官方", tone: "pending" },
  技術均線: { badge: "估算", tone: "estimate" },
  風險提醒: { badge: "風險", tone: "estimate" },
};

function getIndicatorButtonMeta(label, stock) {
  if (label === "法人籌碼") {
    if (stock?.institutional) return { badge: "官方", tone: "local" };
    if (institutionalState.loading) return { badge: "載入", tone: "estimate" };
    if (institutionalState.error) return { badge: "失敗", tone: "pending" };
    if (institutionalState.loaded) return { badge: "無資料", tone: "pending" };
  }
  if (label === "風險提醒") {
    if (stock?.margin) return { badge: "官方", tone: "local" };
    if (marginState.loading) return { badge: "載入", tone: "estimate" };
    if (marginState.error) return { badge: "失敗", tone: "pending" };
    if (marginState.loaded) return { badge: "無資料", tone: "pending" };
  }
  return indicatorButtonMeta[label] || { badge: "", tone: "neutral" };
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function formatIndicatorPercent(value) {
  const number = finiteNumberOrNull(value);
  if (number === null) return "--";
  return `${number.toFixed(1).replace(/\.0$/, "")}%`;
}

function detailAverageTrade(stock, now = marketNow()) {
  if (!["mis-z", "broker-last"].includes(stock.priceOrigin) || stock.priceStale || nonTradePrice(stock)
      || detailFeedInterrupted() || !isTaiwanMarketSession(new Date(now))) return null;
  const stamp = Stock1Risk.quoteStamp(stock.asOf);
  if (!stamp?.timed || stamp.day !== getTaiwanIsoDate(new Date(now)) || quoteTimeWarning(stamp, now)) return null;
  const history = detailHistoryCache.get(stock.code);
  if (stock.corporateActionBaseline || history?.actionAlert) return null;
  const last = history?.candles?.at(-1);
  const previous = last && Stock1Risk.quoteStamp(last.date)?.day === stamp.day ? history.candles.at(-2) : last;
  const baseline = positivePriceOrNull(stock.previousClose);
  if (previous && baseline !== null && positivePriceOrNull(previous.close) !== baseline) return null;
  const price = positivePriceOrNull(stock.price);
  return price === null ? null : { price, day: stamp.day };
}

function getDailyClosesForStock(stock, trade = detailAverageTrade(stock)) {
  const candles = detailHistoryCache.get(stock.code)?.candles;
  if (!candles?.length) return null;
  const closes = candles.map(row => positivePriceOrNull(row.close));
  if (closes.includes(null)) return null;
  // 同日更新末根，跨交易日平價仍算新的一天。永遠不改寫快取的日 K。
  const day = Stock1Risk.quoteStamp(candles.at(-1).date)?.day;
  if (trade && day) {
    if (trade.day === day) closes[closes.length - 1] = trade.price;
    if (trade.day > day) closes.push(trade.price);
  }
  return closes;
}

function detailMovingAverages(stock) {
  const trade = detailAverageTrade(stock);
  const daily = getDailyClosesForStock(stock, trade);
  const day = Stock1Risk.quoteStamp(detailHistoryCache.get(stock.code)?.candles?.at(-1)?.date)?.day;
  const usingDaily = daily?.length >= 5;
  const provisional = usingDaily && trade && day && trade.day >= day;
  // 舊資料無價格來源欄位，仍可顯示樣本均值，不可併入官方日 K。
  const samplePrice = !stock.priceOrigin && !stock.priceStale && !nonTradePrice(stock)
    ? positivePriceOrNull(stock.price) : trade?.price;
  const series = usingDaily ? daily : samplePrice ? (stock.spark || []).filter(v => Number.isFinite(v) && v > 0) : [];
  const price = usingDaily ? (provisional ? trade.price : null) : samplePrice ?? null;
  const length = Math.min(20, series.length);
  const note = usingDaily
    ? (provisional ? "含今日盤中成交暫估" : day ? "日 K 截至 " + compactDateLabel(day) : "歷史日 K")
    : length ? "日 K 不足 5 根，暫用觀測樣本估算。" : "可用價格不足，暫無均線。";
  return { series, usingDaily, price, length, note,
    ma5: length ? average(series.slice(-5)) : null,
    maLong: length ? average(series.slice(-20)) : null };
}

function buildIndicatorDetail(stock, averages = detailMovingAverages(stock)) {
  // 原值與門檻用值分開：原值 null 代表「尚未取得」，顯示用 --；門檻／量能狀態沿用舊的 0 語意，
  // 所以評分與分類結果不變，只有量價摘要不再把缺值畫成「均量比 0・量能一般」。
  const avgVolValue = finiteNumberOrNull(stock.avgVol);
  const unitValue = finiteNumberOrNull(stock.unit);
  const totalValue = finiteNumberOrNull(stock.total);
  const avgVol = avgVolValue ?? 0;
  const turnover = finiteNumberOrNull(stock.turnover);
  const unitShare = totalValue !== null && totalValue > 0 && unitValue !== null ? (unitValue / totalValue) * 100 : null;
  const volumePartial = avgVolValue === null || unitValue === null || totalValue === null;
  const { series, usingDaily, price, length, note, ma5, maLong } = averages;
  const ma5Label = usingDaily ? "MA5（5日）" : length ? `${Math.min(5, length)}筆均` : "MA5";
  const ma20Label = usingDaily && length === 20 ? "MA20（20日）" : length ? `${length}筆均` : "MA20";
  const maTone = ma => price === null || ma === null ? "muted" : toneFromNet(price - ma);
  const lookback = series.slice(-20);
  const deviation = length >= 2 ? Math.sqrt(average(lookback.map(value => (value - maLong) ** 2))) : null;
  const upperBand = deviation === null ? null : maLong + deviation * 2;
  const bandPosition = price !== null && deviation > 0 ? 50 + (price - maLong) / (4 * deviation) * 100 : null;
  const volumeState = avgVol >= 3 ? "爆量" : avgVol >= 1.5 ? "放量" : "一般";
  const leverageRisk = turnover >= 15 || avgVol >= 3 ? "偏高"
    : turnover === null || avgVolValue === null ? "資料不足" : turnover >= 5 ? "中等" : "低";
  const lots = value => finiteNumberOrNull(value) === null ? "--" : `${formatNumber(value)} 張`;
  const institutional = stock.institutional;
  const institutionalUnavailableStatus = institutionalState.loading
    ? "載入中"
    : institutionalState.error
      ? "更新失敗"
      : institutionalState.loaded
        ? "官方無資料"
        : "尚未載入";
  const institutionalUnavailableNote = institutionalState.loading
    ? "法人資料正在更新，完成後會自動改成官方買賣超。"
    : institutionalState.error
      ? `法人資料更新失敗：${institutionalState.error}`
      : institutionalState.loaded
        ? "官方三大法人資料中查不到這檔，可能是該市場資料尚未揭露或代號不在該日明細。"
        : "法人資料尚未載入完成。";
  const institutionalSource = institutional
    ? `${institutional.source} / ${institutional.asOf}`
    : institutionalState.source || "TWSE/TPEx";
  const institutionalDetail = institutional
    ? {
        title: "法人籌碼",
        status: "官方資料",
        statusTone: "local",
        summary: "把外資、投信與自營商買賣超放在同一頁，方便直接看法人方向。",
        metrics: [
          { label: "外資", value: formatShareLots(institutional.foreignNet), tone: toneFromNet(institutional.foreignNet) },
          { label: "投信", value: formatShareLots(institutional.trustNet), tone: toneFromNet(institutional.trustNet) },
          { label: "自營商", value: formatShareLots(institutional.dealerNet), tone: toneFromNet(institutional.dealerNet) },
          { label: "法人合計", value: formatShareLots(institutional.totalNet), tone: toneFromNet(institutional.totalNet) },
        ],
        note: `來源：${institutionalSource}。自營商合計包含自行買賣與避險；外資採官方外陸資買賣超口徑（不含外資自營商）。${formatForeignDealerReconcile(institutional)}`,
      }
    : {
        title: "法人籌碼",
        status: institutionalUnavailableStatus,
        statusTone: "pending",
        summary: "這裡只放官方三大法人資料；官方尚無明細時，不用 N/A 數字誤導判斷。",
        metrics: [
          { label: "外資", value: "未揭露", tone: "muted" },
          { label: "投信", value: "未揭露", tone: "muted" },
          { label: "自營商", value: "未揭露", tone: "muted" },
          { label: "來源狀態", value: institutionalUnavailableStatus, tone: "warning" },
        ],
        note: `${institutionalUnavailableNote} 沒有官方明細時，本頁不顯示推估法人買賣超。`,
      };

  return {
    量價摘要: {
      title: "量價摘要（非分點）",
      status: volumePartial ? "部分資料" : "估算可用",
      statusTone: volumePartial ? "pending" : "estimate",
      summary: "用單量、總量、連量與均量比觀察量能是否集中放大；目前不是券商分點，也不是官方主力買賣超。",
      metrics: [
        { label: "單量", value: formatOptionalNumber(unitValue), tone: "neutral" },
        { label: "總量", value: formatOptionalNumber(totalValue), tone: "neutral" },
        { label: "單量占比", value: unitShare === null ? "無法計算" : formatIndicatorPercent(unitShare), tone: unitShare >= 1 ? "positive" : "muted" },
        { label: "均量比", value: formatOptionalNumber(avgVolValue), tone: avgVolValue === null ? "muted" : avgVol >= 3 ? "warning" : avgVol >= 1.5 ? "positive" : "muted" },
      ],
      note: avgVolValue === null
        ? "均量比需要近 5 日均量才算得出來，這檔尚未取得（目前只有隔日沖訊號會附帶）；量能狀態暫不判定，也不能解讀成特定主力買進。"
        : `目前量能狀態：${volumeState}。這一格只適合看量能有沒有放大，不能解讀成特定主力買進。`,
    },
    法人籌碼: institutionalDetail,
    風險提醒: stock.margin
      ? {
          title: "融資融券（官方餘額）",
          status: "官方資料",
          statusTone: "local",
          summary: "用官方融資券餘額看籌碼風險：融資大增代表散戶槓桿堆高，券資比高代表軋空與波動風險。",
          metrics: [
            {
              label: "融資餘額",
              value: lots(stock.margin.marginBalance),
              tone: Number(stock.margin.marginChange) > 0 ? "warning" : "neutral",
            },
            {
              label: "融資增減",
              value: (stock.margin.marginChange > 0 ? "+" : "") + lots(stock.margin.marginChange),
              tone: toneFromNet(stock.margin.marginChange),
            },
            {
              label: "融券餘額",
              value: lots(stock.margin.shortBalance),
              tone: "neutral",
            },
            {
              label: "券資比",
              value: formatIndicatorPercent(stock.margin.shortMarginRatio),
              tone: Number(stock.margin.shortMarginRatio) >= 30 ? "warning" : Number(stock.margin.shortMarginRatio) >= 10 ? "positive" : "muted",
            },
          ],
          note: `來源：${stock.margin.source} / ${stock.margin.asOf}。融資使用率 ${formatIndicatorPercent(stock.margin.marginUsagePct)}；週轉率 ${formatIndicatorPercent(turnover)}。`,
        }
      : {
          title: "風險提醒（融資券載入中）",
          status: marginState.loading ? "載入中" : marginState.error ? "更新失敗" : marginState.loaded ? "官方無資料" : "尚未載入",
          statusTone: "estimate",
          summary: "官方融資券餘額載入後會顯示在這裡；查不到時通常是該股無信用交易或當日尚未公布。",
          metrics: [
            { label: "融資餘額", value: marginState.loading ? "載入中" : "未揭露", tone: "muted" },
            { label: "融券餘額", value: marginState.loading ? "載入中" : "未揭露", tone: "muted" },
            { label: "週轉率", value: formatIndicatorPercent(turnover), tone: turnover >= 15 ? "warning" : turnover >= 5 ? "positive" : "muted" },
            { label: "槓桿風險", value: leverageRisk, tone: leverageRisk === "偏高" ? "warning" : leverageRisk === "中等" ? "positive" : "muted" },
          ],
          note: marginState.error ? `融資券更新失敗：${marginState.error}` : "沒有官方餘額時，只用週轉率與均量比粗略提醒，不代表實際信用變化。",
        },
    技術均線: {
      title: usingDaily ? "技術均線（官方日K）" : "技術均線估算",
      status: usingDaily ? (price === null ? "歷史日K" : "盤中暫估") : length ? "觀測樣本" : "資料不足",
      statusTone: !length ? "pending" : usingDaily && price === null ? "local" : "estimate",
      summary: note,
      metrics: [
        { label: ma5Label, value: formatOptionalNumber(ma5), tone: maTone(ma5) },
        { label: ma20Label, value: formatOptionalNumber(maLong), tone: maTone(maLong) },
        { label: usingDaily && length === 20 ? "布林上軌" : "上軌粗估", value: formatOptionalNumber(upperBand), tone: "neutral" },
        { label: "通道位置", value: formatIndicatorPercent(bandPosition === null ? null : Math.max(0, Math.min(100, bandPosition))), tone: bandPosition >= 90 ? "warning" : bandPosition >= 50 ? "positive" : "muted" },
      ],
      note: length === 20 ? "通道採最近 20 根日 K 均價加減 2 倍標準差。"
        : `目前有 ${length} 筆可用樣本，完整 MA20 與布林通道需要 20 根日 K。`,
    },
  };
}

const el = {
  title: document.getElementById("screenTitle"),
  strategyStrip: document.getElementById("strategyStrip"),
  strategyInfo: document.getElementById("strategyInfo"),
  overnightGroups: document.getElementById("overnightGroups"),
  strategyBoard: document.getElementById("strategyBoard"),
  strategyMeta: document.getElementById("strategyMeta"),
  survBoard: document.getElementById("survBoard"),
  survTabs: document.getElementById("survTabs"),
  survAsOf: document.getElementById("survAsOf"),
  survIntro: document.getElementById("survIntro"),
  survMineToggle: document.getElementById("survMineToggle"),
  survSearch: document.getElementById("survSearch"),
  survSort: document.getElementById("survSort"),
  survMarketChips: document.getElementById("survMarketChips"),
  survIntervalChips: document.getElementById("survIntervalChips"),
  survHelp: document.getElementById("survHelp"),
  survHelpOpen: document.getElementById("survHelpOpen"),
  survHelpClose: document.getElementById("survHelpClose"),
  survLegend: document.getElementById("survLegend"),
  technicalSurveillance: document.getElementById("technicalSurveillance"),
  screenerRows: document.getElementById("screenerRows"),
  overnightRows: document.getElementById("overnightRows"),
  watchRows: document.getElementById("watchRows"),
  watchEdit: document.getElementById("watchEdit"),
  watchTableHead: document.getElementById("watchTableHead"),
  watchBrief: document.getElementById("watchBrief"),
  watchManageBar: document.getElementById("watchManageBar"),
  watchManageSummary: document.getElementById("watchManageSummary"),
  watchRemoveSelected: document.getElementById("watchRemoveSelected"),
  watchSelectVisible: document.getElementById("watchSelectVisible"),
  watchClearSelection: document.getElementById("watchClearSelection"),
  detailPanel: document.getElementById("detailPanel"),
  searchModal: document.getElementById("searchModal"),
  searchInput: document.getElementById("searchInput"),
  searchResults: document.getElementById("searchResults"),
  filterDrawer: document.getElementById("filterDrawer"),
  directionFilter: document.getElementById("directionFilter"),
  turnoverFilter: document.getElementById("turnoverFilter"),
  turnoverValue: document.getElementById("turnoverValue"),
  watchOnlyFilter: document.getElementById("watchOnlyFilter"),
  loginGate: document.getElementById("loginGate"),
  loginForm: document.getElementById("loginForm"),
  loginUsername: document.getElementById("loginUsername"),
  loginPassword: document.getElementById("loginPassword"),
  loginMessage: document.getElementById("loginMessage"),
  loginSubmit: document.getElementById("loginSubmit"),
  technicalForm: document.getElementById("technicalForm"),
  technicalCode: document.getElementById("technicalCode"),
  technicalStatus: document.getElementById("technicalStatus"),
  companyProfile: document.getElementById("companyProfile"),
  fundamentalsPanel: document.getElementById("fundamentalsPanel"),
  priceAlertBox: document.getElementById("priceAlertBox"),
  detailSurveillance: document.getElementById("detailSurveillance"),
  holdingsPanel: document.getElementById("holdingsPanel"),
  swingVerify: document.getElementById("swingVerify"),
  technicalSummary: document.getElementById("technicalSummary"),
  technicalTitle: document.getElementById("technicalTitle"),
  technicalSubtitle: document.getElementById("technicalSubtitle"),
  technicalBadge: document.getElementById("technicalBadge"),
  technicalChartMarkers: document.getElementById("technicalChartMarkers"),
  technicalChart: document.getElementById("technicalChart"),
  technicalMacdChart: document.getElementById("technicalMacdChart"),
  technicalDetailGrid: document.getElementById("technicalDetailGrid"),
  technicalZoomOpen: document.getElementById("technicalZoomOpen"),
  technicalHelpOpen: document.getElementById("technicalHelpOpen"),
  priceChart: document.getElementById("priceChart"),
  detailZoomOpen: document.getElementById("detailZoomOpen"),
  technicalZoomModal: document.getElementById("technicalZoomModal"),
  zoomChartTitle: document.getElementById("zoomChartTitle"),
  zoomChartClose: document.getElementById("zoomChartClose"),
  zoomChartStage: document.getElementById("zoomChartStage"),
  zoomChartCanvas: document.getElementById("zoomChartCanvas"),
  zoomCrosshairCanvas: document.getElementById("zoomCrosshairCanvas"),
  zoomChartReadout: document.getElementById("zoomChartReadout"),
  zoomChartPeriods: document.getElementById("zoomChartPeriods"),
  zoomChartStatus: document.getElementById("zoomChartStatus"),
  zoomChartTools: document.getElementById("zoomChartTools"),
  zoomChartColors: document.getElementById("zoomChartColors"),
  zoomChartHelp: document.getElementById("zoomChartHelp"),
  zoomChartHelpOpen: document.getElementById("zoomChartHelpOpen"),
  zoomChartHelpClose: document.getElementById("zoomChartHelpClose"),
  zoomChartHelpGot: document.getElementById("zoomChartHelpGot"),
};

function formatNumber(value, maxFractionDigits = 2) {
  const number = Number(value);
  if (!Number.isFinite(number)) return "--";
  const digits = Math.max(0, Math.min(8, Math.round(Number(maxFractionDigits) || 0)));
  if (Number.isInteger(number)) return number.toString();
  // 只在有小數點時去尾零：digits=0 時 toFixed 會回整數字串（1049.6 → "1050"），
  // 直接套 /\.?0+$/ 會把它砍成 "105"。與 formatTechnicalValue 用同一道防線。
  const text = number.toFixed(digits);
  return text.includes(".") ? text.replace(/\.?0+$/, "") : text;
}

// Number(null) 會變成 0；行情合併與顯示不能因此捏造「0 元／0 張」。

function formatOptionalNumber(value, maxFractionDigits = 2) {
  const number = finiteNumberOrNull(value);
  return number === null ? "--" : formatNumber(number, maxFractionDigits);
}

function formatQuotePrice(value) {
  const price = positivePriceOrNull(value);
  return price === null ? "--" : formatNumber(price);
}

function formatShareLots(value) {
  const shares = Number(value);
  if (!Number.isFinite(shares)) return "N/A";
  const lots = shares / 1000;
  const absLots = Math.abs(lots);
  const digits = absLots >= 100 || Number.isInteger(lots) ? 0 : 1;
  const formatted = lots.toLocaleString("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: digits,
  });
  return `${shares > 0 ? "+" : ""}${formatted} 張`;
}

// 畫面統一的漲跌方向：百分比顯示到小數 2 位，|值| < 0.005 會四捨五入成 0.00，
// 必須視為平盤，不能一邊顯示 0.00% 一邊仍染成紅／綠。
function signedDirection(value) {
  const number = finiteNumberOrNull(value);
  if (number === null) return 0;
  if (!Number.isFinite(number) || Math.abs(number) < 0.005) return 0;
  return number > 0 ? 1 : -1;
}

function toneFromNet(value) {
  const direction = signedDirection(value);
  return direction > 0 ? "positive" : direction < 0 ? "negative" : "muted";
}

// 明細面板欄位的語意色。舊寫法的 tone 不是語意而是「調色盤第幾格」——四個分頁一律
// neutral→high→low→volume→total 固定輪轉，於是投信買賣超永遠紅、自營永遠綠、
// 營收 YoY 的 ▼ 是紅色的（符號說跌、顏色說漲，直接互相打臉）。
//
// 分辨規則：
//   有正負的「變化量／流量」（買賣超、YoY、價與均線的差）→ 走台股紅漲綠跌。
//   沒有正負的「水準值」（開高低、均價、量、本益比、殖利率）→ 不上色，語意由 label 承擔。
//   無值／未揭露 → is-na 灰，不進紅綠。
// 平盤門檻沿用既有的 signedDirection（|值| < 0.005），不新增任何門檻。
function metricToneFromNet(value) {
  if (finiteNumberOrNull(value) === null) return "na";
  const direction = signedDirection(value);
  return direction > 0 ? "up" : direction < 0 ? "down" : "flat";
}

function signalFromChange(value) {
  const direction = signedDirection(value);
  return direction > 0 ? "red" : direction < 0 ? "green" : "white";
}

function formatSignedPercent(value) {
  const percent = finiteNumberOrNull(value);
  if (percent === null) return "--";
  const direction = signedDirection(percent);
  if (!direction) return "0.00%";
  return `${direction > 0 ? "▲" : "▼"}${Math.abs(percent).toFixed(2)}%`;
}

function formatSignedPrice(value) {
  const price = finiteNumberOrNull(value);
  if (price === null) return "--";
  const direction = signedDirection(price);
  return `${direction > 0 ? "+" : ""}${direction ? formatNumber(price) : "0"}`;
}

function formatLocalTime(isoText) {
  if (!isoText) return "";
  const date = new Date(isoText);
  if (Number.isNaN(date.getTime())) return isoText;
  return date.toLocaleString("zh-TW", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

function extractIsoDate(value) {
  const text = String(value || "");
  const match = text.match(/(\d{4})[/-](\d{1,2})[/-](\d{1,2})/);
  if (!match) return "";
  return `${match[1]}-${match[2].padStart(2, "0")}-${match[3].padStart(2, "0")}`;
}

function getCurrentTradeDate() {
  const counts = new Map();
  stocks.forEach((stock) => {
    const date = extractIsoDate(stock.asOf);
    if (!date) return;
    counts.set(date, (counts.get(date) || 0) + 1);
  });
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || b[0].localeCompare(a[0]))[0]?.[0] || "";
}

function getTaiwanIsoDate(date = new Date()) {
  return getTaiwanClockParts(date).isoDate;
}

function compactDateLabel(dateText) {
  const iso = extractIsoDate(dateText) || String(dateText || "");
  const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return match ? `${match[2]}/${match[3]}` : iso || "--";
}

function getOvernightDateLabels() {
  const signalDate = extractIsoDate(overnightState.asOf) || overnightState.asOf || "--";
  const todayIso = getTaiwanIsoDate();
  // 絕不把「現在的日曆日」猜成觀察日。週末、連假或隔幾天才重開 App 時都會猜錯；
  // 只有後端 exact-next-trading-day 驗證和本清單同一訊號日，才採用其 observationDate。
  const verifiedSignalDate = extractIsoDate(verifyState.data?.signalDate);
  const verifiedObservationDate = extractIsoDate(verifyState.data?.observationDate);
  const observationDate = verifiedSignalDate === extractIsoDate(signalDate) ? verifiedObservationDate : "";
  const observationLabel = observationDate
    ? `${compactDateLabel(observationDate)} ${observationDate < todayIso ? "實際下一交易日" : "下一交易日"}`
    : "下一交易日（待官方確認）";
  return {
    signalDate,
    observationDate,
    signalLabel: `${compactDateLabel(signalDate)} 收盤後`,
    observationLabel,
  };
}

function formatOptionalPercent(value, fallback = "資料不足") {
  const percent = Number(value);
  if (!Number.isFinite(percent)) return fallback;
  return `${percent.toFixed(2)}%`;
}

function splitMetricText(value) {
  const text = String(value || "").trim();
  const match = text.match(/^(.+?)\s+([-+−]?\d+(?:\.\d+)?%?)$/);
  if (!match) return { label: text, value: "" };
  return {
    label: match[1].trim(),
    value: match[2].replace("−", "-"),
  };
}

function compactMetricLabel(label) {
  if (label === "收盤位置") return "位置";
  if (label === "隔日收") return "隔收";
  return label;
}

function getScoreMeta(score, groupKey) {
  const value = Number(score);
  const numeric = Number.isFinite(value) ? value : 0;
  const isDanger = groupKey === "volumeDanger";
  const caption = isDanger ? "熱度" : groupKey === "pullbackReversal" ? "轉強" : "強度";
  const label = isDanger
    ? numeric >= 100 ? "極熱" : numeric >= 90 ? "高危" : numeric >= 75 ? "偏熱" : numeric >= 60 ? "觀察" : "低"
    : numeric >= 100 ? "極強" : numeric >= 90 ? "很強" : numeric >= 75 ? "強" : numeric >= 60 ? "中" : "弱";
  const tierClass = numeric >= 100
    ? "is-extreme"
    : numeric >= 90
      ? "is-high"
      : numeric >= 75
        ? "is-solid"
        : numeric >= 60
          ? "is-watch"
          : "is-low";
  const title = isDanger
    ? `${caption} ${score}：越高代表爆量過熱程度越高，不是買進分數`
    : `${caption} ${score}：越高代表越符合本組公式，不代表勝率`;
  return {
    caption,
    label,
    className: `${tierClass}${isDanger ? " is-danger-score" : ""}`,
    progress: Math.max(0, Math.min(100, Math.round(numeric))),
    title,
  };
}

function renderScoreBadge(pick, groupKey) {
  const score = Number.isFinite(Number(pick.score)) ? Number(pick.score) : 0;
  const meta = getScoreMeta(score, groupKey);
  return `
    <span class="pick-rank score-badge ${meta.className}" style="--score:${meta.progress}%" title="${escapeHtml(meta.title)}">
      <small>${glossMaybe(meta.caption)}</small>
      <strong>${escapeHtml(score)}</strong>
      <em>${escapeHtml(meta.label)}</em>
      <i aria-hidden="true"><b></b></i>
    </span>
  `;
}

function renderReasonChips(reasons = []) {
  const chips = reasons.map((reason) => {
    const metric = splitMetricText(reason);
    if (metric.value) {
      const label = compactMetricLabel(metric.label);
      return `
        <span class="pick-chip is-metric">
          <small>${glossMaybe(label)}</small>
          <strong>${escapeHtml(metric.value)}</strong>
        </span>
      `;
    }
    return `<span class="pick-chip is-note">${glossMaybe(metric.label)}</span>`;
  });
  return `<span class="pick-chip-list">${chips.join("") || '<span class="pick-chip is-muted">目前未標記</span>'}</span>`;
}

// 籌碼標籤：伺服器掃描時算好（法人買賣超、融資使用率／券資比、當沖比、即將除權息），只標示、不進評分。
// 每顆都連到名詞解釋；tone：up／down（法人買賣超）、warn（要先想清楚）、info。
function renderFlowChips(pick, { inline = false } = {}) {
  const items = Array.isArray(pick?.chips?.items) ? pick.chips.items : [];
  const chips = items.map((item) => `<span class="pick-chip is-flow is-${escapeHtml(item.tone || "info")}" title="${escapeHtml(item.asOf ? `${item.asOf} 的官方數字` : "官方數字")}">${item.term ? glossLink(item.label, item.term) : escapeHtml(item.label)}</span>`);
  const dividend = pick?.dividendAhead;
  if (dividend?.exDate) {
    const date = `${String(dividend.exDate).slice(4, 6)}/${String(dividend.exDate).slice(6, 8)}`;
    const what = [
      Number.isFinite(dividend.cashDividend) && dividend.cashDividend > 0 ? `現金 ${formatNumber(dividend.cashDividend)} 元` : "",
      Number.isFinite(dividend.stockRatio) && dividend.stockRatio > 0 ? `配股 ${formatNumber(dividend.stockRatio)}` : "",
    ].filter(Boolean).join("、");
    const when = Number(dividend.daysUntil) <= 0 ? "今日" : `${dividend.daysUntil} 天後`;
    chips.push(`<span class="pick-chip is-flow is-warn" title="除權息日參考價會下調；進場前先想填息、二代健保補充保費（單筆 ≥ 2 萬）與股利所得稅。驗證引擎會用官方參考價還原，不會把除息缺口記成虧損">${glossLink(`${when}除${dividend.kind === "cash-dividend" ? "息" : "權息"} ${date}${what ? `・${what}` : ""}`, "即將除權息")}</span>`);
  }
  if (!chips.length) return "";
  return inline ? chips.join("") : `<span class="pick-flow"><em>籌碼</em><span class="pick-chip-list pick-flow-list">${chips.join("")}</span></span>`;
}

function renderRiskChips(tags = []) {
  const chips = tags.map((tag) => {
    const text = String(tag || "")
      .replace(/週轉率?\s*N\/A/g, "週轉未接")
      .replace(/N\/A/g, "資料不足");
    return `<span class="pick-chip is-risk">${glossMaybe(text)}</span>`;
  });
  return `<span class="pick-chip-list pick-risk-list">${chips.join("") || '<span class="pick-chip is-muted">目前未標記</span>'}</span>`;
}

function renderBacktestChips(backtest) {
  const sample = backtest?.sampleSize || 0;
  if (!sample) {
    return `
      <span class="pick-chip-list pick-backtest-list">
        <span class="pick-chip is-backtest is-incomplete"><small>${glossMaybe("回測")}</small><strong>樣本不足</strong></span>
      </span>
    `;
  }
  // 個股回測的樣本是「這檔在回測窗內觸發訊號的次數」，常常只有一兩次。
  // 1 次觸發算出的「+2 達成率 100%」沒有統計意義，卻跟累積多次的數字長得一樣。
  // 這裡的門檻用 10（比場景勝率的 20 寬鬆）——它是個股層級的參考提示，不是策略結論；
  // 而且這個回測是 look-ahead 取樣（只對「今天入選」的股票回看），本來就偏樂觀，
  // 門檻放寬只會讓小樣本的樂觀數字更常出現。次數本身照樣顯示，讓使用者自己看得到樣本有多小。
  const RATE_MIN_SAMPLES = 10;
  const hitRate = sample < RATE_MIN_SAMPLES
    ? "樣本不足"
    : backtest?.hitPlus2Rate === null || backtest?.hitPlus2Rate === undefined
      ? "資料不足"
      : formatOptionalPercent(backtest.hitPlus2Rate * 100);
  const avgClose = backtest?.avgCloseReturn === null || backtest?.avgCloseReturn === undefined
    ? "資料不足"
    : formatOptionalPercent(backtest.avgCloseReturn);
  return `
    <span class="pick-chip-list pick-backtest-list">
      <span class="pick-chip is-backtest is-summary"><small>${glossMaybe("回測")}</small><strong>${sample}次 / +2 ${hitRate} / 收 ${avgClose}</strong></span>
    </span>
  `;
}

function getOvernightGroupMeta(groupKey) {
  const meta = {
    strongContinuation: {
      title: "強勢續攻",
      shortTitle: "續攻",
      badge: "強度",
      hint: "收盤強、量能放大、站上均線",
      scoreMeaning: "分數代表續攻條件完整度，不是下一交易日一定上漲的機率。",
    },
    volumeDanger: {
      title: "爆量高危",
      shortTitle: "高危",
      badge: "熱度",
      hint: "量能過熱或收盤轉弱，偏風險觀察",
      scoreMeaning: "分數代表過熱與波動程度，越高越需要控管追高風險。",
    },
    pullbackReversal: {
      title: "回檔轉強",
      shortTitle: "轉強",
      badge: "轉強",
      hint: "回檔後重新站上短均，隔日觀察",
      scoreMeaning: "分數代表回到短線強勢的條件數，不是勝率保證。",
    },
  };
  return meta[groupKey] || meta.strongContinuation;
}

function renderReadableScoreExplainer(groupKey) {
  const meta = getOvernightGroupMeta(groupKey);
  const parts = {
    strongContinuation: ["漲幅 3%-9.5%", "量比5 >= 1.5", "收盤位置 >= 70%", "站上 MA5", "站上 MA20"],
    volumeDanger: ["漲幅或振幅偏大", "量比5 >= 3", "爆量過熱", "收盤轉弱", "高波動加權"],
    pullbackReversal: ["紅K", "收盤位置 >= 65%", "站回 MA5", "守住 MA20", "量能回溫"],
  }[groupKey] || [];
  const tone = groupKey === "volumeDanger" ? "danger" : groupKey === "pullbackReversal" ? "reversal" : "momentum";
  return `
    <section class="score-explainer is-${tone}" aria-label="${escapeHtml(meta.title)}分數說明">
      <div class="score-explainer-copy">
        <span>${escapeHtml(meta.badge)}</span>
        <strong>${escapeHtml(meta.title)}的分數怎麼看</strong>
        <p>${escapeHtml(meta.scoreMeaning)}</p>
      </div>
      <div class="score-explainer-parts">
        ${parts.map((part) => `<span>${escapeHtml(part)}</span>`).join("")}
      </div>
      <small>分數用來排序與提醒觀察重點；真正判斷仍要看成交量、收盤位置、風險標籤與隔日回測。</small>
    </section>
  `;
}

function getOvernightTopPick(groupKey) {
  const picks = overnightState.groups?.[groupKey] || [];
  return picks.find(p => state.showSurveillance || !p.surveillance) || null;
}

function getDataTrustTone() {
  if (dataState.error || marketState.error || sourceState.error) return "warn";
  if (getSelectedSource() === "broker") return isBrokerSourceReady() ? "good" : "warn";
  // 後端已明說資料降級（例如兩市場收盤日未對齊、沿用 last-good）時不能還顯示「資料正常」。
  if (dataState.degraded || dataState.warnings.length) return "mixed";
  if (dataState.fallbackCount > 0) return "mixed";
  return "good";
}

// D-20：驗證與回測的百分比預設是「未扣費稅的毛報酬」。台股一買一賣約 0.471%，
// 而隔日沖的平均報酬本來就在 ±0.5% 這個量級——毛值 +0.35% 扣完成本其實是 −0.12%，
// 正負號會翻轉。這裡不動使用者熟悉的毛值，改成在旁邊並陳伺服器算好的淨值。
function formatGrossWithNet(grossPct, netPct) {
  const gross = formatSignedPercent(grossPct);
  // 這裡不能用 Number.isFinite(Number(netPct))：Number(null)===0 是有限值，
  // 缺值會被渲染成「淨 +0.00%」——正是全站一直在防的造假零。走既有的 finiteNumberOrNull。
  const net = finiteNumberOrNull(netPct);
  if (net === null) return gross;
  return `${gross}<em class="verify-net" title="已扣一買一賣的手續費與證交稅估算（約 0.471%）">淨 ${formatSignedPercent(net)}</em>`;
}

// D-32：官方 T86 的「三大法人合計」含外資自營商，而畫面上的外資欄是「外陸資」（不含它），
// 所以外資＋投信＋自營商永遠比合計少一個外資自營商——實測 5000+1000+500=6500 vs 官方合計 6600。
// 數字一律維持官方定義不動（改成合併口徑需要對市場慣用定義下斷言，不做），改成把差額講明白。
function formatForeignDealerReconcile(institutional) {
  const dealerNet = finiteNumberOrNull(institutional?.foreignDealerNet);
  if (dealerNet === null) return "";
  return `法人合計另含外資自營商 ${formatShareLots(dealerNet)}，因此不等於上方三格相加。`;
}

function renderDataTrustCompact() {
  const tone = getDataTrustTone();
  // mixed 有兩種來源：真有收盤備援檔，或只是後端回了警告／降級。標題「部分備援」配「收盤備援 0 檔」自相矛盾，
  // 只有 fallbackCount > 0 才叫部分備援，其餘叫資料降級（tone 本身不變，CSS 與既有測試沿用）。
  const toneText = {
    good: "本批行情可用",
    mixed: (dataState.fallbackCount || 0) > 0 ? "部分備援" : "資料降級",
    warn: "需要確認",
  }[tone];
  const sourceLabel = getSelectedSourceLabel();
  const updated = dataState.lastUpdated || marketState.lastUpdated || "尚未更新";
  const detail = getSelectedSource() === "official"
    ? describeQuoteBatch().trustDetail
    : isBrokerSourceReady()
      ? "券商行情已設定"
      : "券商未設定，會回官方資料";
  // 後端明講的降級原因（兩市場收盤日未對齊、沿用 last-good…）以前只留在 payload 裡沒人顯示。
  // 這是使用者判斷「現在看到的數字能不能信」的關鍵，最多列兩條避免洗版，其餘用 title 補。
  const warnings = dataState.warnings || [];
  const warningText = warnings.slice(0, 2).join("；");
  const warningHtml = warnings.length
    ? `<small class="data-trust-warning" title="${escapeHtml(warnings.join("\n"))}">${escapeHtml(warningText)}${warnings.length > 2 ? `（另有 ${warnings.length - 2} 則）` : ""}</small>${warnings.length > 2 ? `<details data-quote-warnings><summary>查看全部行情警告</summary>${warnings.map(w => `<p>${escapeHtml(w)}</p>`).join('')}</details>` : ''}`
    : "";
  return `
    <aside class="data-trust-card is-${tone}">
      <span>行情來源狀態</span>
      <strong>${escapeHtml(toneText)}</strong>
      <p>${escapeHtml(sourceLabel)} / 更新 ${escapeHtml(updated)}</p>
      <small>${escapeHtml(detail)}</small>
      ${warningHtml}
    </aside>
  `;
}

function renderFocusPickCard(groupKey, pick) {
  const meta = getOvernightGroupMeta(groupKey);
  if (!pick) {
    return `
      <article class="today-focus-card is-empty">
        <span>${escapeHtml(meta.title)}</span>
        <strong>${overnightState.groups?.[groupKey]?.length ? "已依設定隱藏" : "目前沒有符合"}</strong>
        <p>${escapeHtml(meta.hint)}</p>
      </article>
    `;
  }
  const score = finiteNumberOrNull(pick.score);
  const risks = [pick.fillRisk === "limit-up-locked" && "漲停鎖死", pick.surveillance && "注意／處置",
    groupKey === "volumeDanger" && "過熱觀察", ...(pick.riskTags || [])].filter(Boolean);
  const reason = (pick.reasons || []).slice(0, 2).join("、") || meta.hint;
  return `
    <button class="today-focus-card" ${overnightPickAttributes(pick, groupKey)} type="button">
      <span>${escapeHtml(meta.title)}</span>
      <strong><span class="focus-pick-name">${escapeHtml(pick.name)}</span><em class="${toneFromNet(pick.changePct)}">${formatSignedPercent(pick.changePct)}</em></strong>
      <p>${escapeHtml(reason)}</p>
      <small>${escapeHtml(pick.code)} / 分數 ${escapeHtml(String(pick.score ?? "--"))}</small>
      <span class="focus-evidence">
        ${score === null ? "" : `<meter aria-label="條件分數" min="0" max="100" value="${Math.min(100,Math.max(0,score))}"></meter>`}
        <span class="${risks.length ? "has-risk" : ""}">${risks.length ? escapeHtml(risks.slice(0,2).join(" · ")) + (risks.length > 2 ? " +" + (risks.length-2) : "") : "未標記風險"}</span>
      </span>
    </button>
  `;
}

function renderTodayFocusPanel() {
  if (!overnightState.loaded || !overnightState.groups) return "";
  const watchStats = getWatchStats();
  const strongestWatch = watchStats.strongest;
  const watchTone = strongestWatch ? toneFromNet(strongestWatch.change) : "muted";
  const signalLabel = compactDateLabel(overnightState.asOf);
  return `
    <section class="today-focus-panel" aria-label="${escapeHtml(signalLabel)} 訊號重點">
      <header>
        <div>
          <span>${escapeHtml(signalLabel)} 訊號重點</span>
          <strong class="focus-original">先看清單，再看風險</strong><strong class="focus-modern">隔日訊號比較</strong>
        </div>
        <p class="focus-original">三組清單、自選股狀態與行情來源狀態，先集中看這裡。</p>
        <p class="focus-modern">各組第一檔 · 分數代表條件符合度，非勝率。爆量高危反映風險。</p>
      </header>
      <div class="today-focus-grid">
        ${renderFocusPickCard("strongContinuation", getOvernightTopPick("strongContinuation"))}
        ${renderFocusPickCard("volumeDanger", getOvernightTopPick("volumeDanger"))}
        ${renderFocusPickCard("pullbackReversal", getOvernightTopPick("pullbackReversal"))}
        <article class="today-focus-card is-watch">
          <span>自選股</span>
          <strong>${watchStats.upCount} 漲 / ${watchStats.downCount} 跌</strong>
          <p>平均 ${formatSignedPercent(watchStats.avgChange)}，強波動 ${watchStats.activeCount} 檔。</p>
          <small class="${watchTone}">${strongestWatch ? `最新交易日最強：${escapeHtml(strongestWatch.name)} ${escapeHtml(strongestWatch.changeText)}` : "尚無自選股"}</small>
        </article>
        ${renderDataTrustCompact()}
      </div>
    </section>
  `;
}

function apiCandidates(path) {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  const fallbackOrigin = "http://127.0.0.1:5174";
  const urls = [normalized];
  // http(s) 預覽必須只打同源 API；否則 5180 測試失敗時會偷偷碰使用者保留的 5174 正式資料。
  // 只有直接以 file:// 開啟（沒有同源後端）時才保留正式 localhost fallback。
  const canUseLocalFallback = window.location.protocol === "file:";
  if (canUseLocalFallback && window.location.origin !== fallbackOrigin) {
    urls.push(`${fallbackOrigin}${normalized}`);
  }
  return urls;
}

let pendingFetchCount = 0;
let loadingBarTimer = 0;

function refreshGlobalLoadingBar(active) {
  const bar = document.getElementById("globalLoadingBar");
  if (bar) bar.hidden = !active;
}

function beginFetch() {
  pendingFetchCount += 1;
  // 只有載入超過 ~400ms 才顯示進度條，避免每 10 秒的即時報價輪詢一直閃。
  if (pendingFetchCount === 1 && !loadingBarTimer) {
    loadingBarTimer = window.setTimeout(() => {
      loadingBarTimer = 0;
      if (pendingFetchCount > 0) refreshGlobalLoadingBar(true);
    }, 400);
  }
}

function endFetch() {
  pendingFetchCount = Math.max(0, pendingFetchCount - 1);
  if (pendingFetchCount === 0) {
    if (loadingBarTimer) {
      window.clearTimeout(loadingBarTimer);
      loadingBarTimer = 0;
    }
    refreshGlobalLoadingBar(false);
  }
}

// UI 等待上限；來源單次 20 秒、月 K 重試及全市場三路掃描的總耗時不同。
// 這不是 server 工作取消契約；deadline 同時涵蓋 headers 與 JSON body。
function apiDeadlineMs(path, options = {}) {
  const route = path.split('?')[0];
  if (route.startsWith('/api/personal-data/restore')) return 120000;
  if (!['GET', 'HEAD'].includes(String(options.method || 'GET').toUpperCase())) return 90000;
  if (/^\/api\/(overnight|swing|backtest)(\/|$)/.test(route) && route !== '/api/swing/inspect') return 600000;
  if (['/api/technical-analysis', '/api/swing/inspect', '/api/fundamentals'].includes(route)) return 180000;
  if (['/api/symbols', '/api/quotes', '/api/markets'].includes(route)) return 65000;
  if (/^\/api\/(auth|admin|trades|trade-plans|watchlists|alerts|personal-data|notes|company|sources|app-version)(\/|$)/.test(route)) return 30000;
  return 90000;
}

// 到價判斷比較的是交易所時間，不能直接相信裝置時鐘。回應的 Date 標頭只有整秒，
// 加上往返時間得到「伺服器減裝置」的可能範圍，多次回應取交集。範圍含 0 就視為準確，不做多餘校正。
let serverClock = null;

function observeServerClock(header, sentAt, receivedAt) {
  serverClock = Stock1Quotes.clockBounds(serverClock, header, sentAt, receivedAt);
}

function serverClockOffset() {
  return Stock1Quotes.clockOffset(serverClock);
}


function marketNow() {
  return Date.now() + serverClockOffset();
}

async function fetchApi(path, options = {}) {
  const { timeoutMs = apiDeadlineMs(path, options), signal: callerSignal, ...requestOptions } = options;
  const writing = !['GET', 'HEAD'].includes(String(options.method || 'GET').toUpperCase());
  const controller = new AbortController();
  let responseStatus = 0;
  let stopWaiting;
  const stopped = new Promise((_, reject) => { stopWaiting = reject; });
  const abort = (code) => {
    const error = new Error(code === 'REQUEST_TIMEOUT'
      ? '等待回應逾時，可再試一次；伺服器可能仍在處理'
      : '已停止等候此請求；伺服器可能仍在處理');
    error.code = code;
    // 身分已確定失效時，不能被未完成的錯誤 body 掩蓋。
    if (responseStatus === 401 || responseStatus === 403) error.status = responseStatus;
    controller.abort();
    stopWaiting(error);
  };
  const onCancel = () => abort('REQUEST_CANCELLED');
  callerSignal?.addEventListener('abort', onCancel, { once: true });
  const timer = window.setTimeout(() => abort('REQUEST_TIMEOUT'), timeoutMs);
  beginFetch();
  try {
    if (callerSignal?.aborted) onCancel();
    const urls = apiCandidates(path);
    // file:// 沒有可寫的同源 API；預先選定 localhost，不在寫入後再試候選 URL。
    const candidates = writing ? [urls[urls.length - 1]] : urls;
    const run = async () => {
      for (let index = 0; index < candidates.length; index += 1) {
        if (controller.signal.aborted) return stopped;
        try {
          const sentAt = Date.now();
          const response = await fetch(candidates[index], {
            cache: 'no-store', credentials: 'include', ...requestOptions,
            signal: controller.signal,
            headers: {
              ...(options.body ? { 'content-type': 'application/json' } : {}),
              ...(options.headers || {}),
            },
          });
          responseStatus = response.status;
          observeServerClock(response.headers?.get?.('date'), sentAt, Date.now());
          if (!response.ok) {
            let payload = {};
            try { payload = await response.json(); } catch { /* Preserve explicit HTTP rejection. */ }
            const error = new Error(payload?.error || payload?.message || `HTTP ${response.status}`);
            Object.assign(error, { fromServer: true, status: response.status, code: payload?.code || '', requireLogin: Boolean(payload?.requireLogin) });
            throw error;
          }
          return await response.json();
        } catch (error) {
          if (error.fromServer || writing || controller.signal.aborted || index === candidates.length - 1) throw error;
        }
      }
    };
    return await Promise.race([run(), stopped]);
  } catch (error) {
    if (writing && !error.fromServer && ![401,403].includes(error.status)) {
      error.outcomeUnknown = true;
      error.message = `儲存結果尚未確認，請先核對伺服器資料；${error.code === 'REQUEST_TIMEOUT' ? '等待逾時' : '未取得完整回應'}`;
    } else if (!error.fromServer && !error.code) {
      error.message = `後端連線或回應讀取失敗，請稍後重試：${error.message}`;
    }
    throw error;
  } finally {
    window.clearTimeout(timer);
    callerSignal?.removeEventListener('abort', onCancel);
    endFetch();
  }
}

// 僅供四個具有原 rev CAS 契約的個人資源使用；不追蹤密碼、憑證或復原 body。
// 每個功能持有自己的 pending；未知後只 GET，下一次明確操作才重送原 body+rev。
async function putConfirmedResource(path, body, cell, matches, intentKey = JSON.stringify({ ...body, rev: undefined })) {
  body = JSON.parse(JSON.stringify(body));
  const scope = captureAuthScope();
  const previous = cell.pending;
  const operation = previous || { body, matches, scope, intentKey };
  if (!isCurrentAuthScope(operation.scope)) throw authScopeChangedError();
  const unknown = () => Object.assign(new Error('儲存結果尚未確認；草稿保留，再次保存會先核對並只重試原送出版本'), { outcomeUnknown: true });
  const conflict = (payload) => Object.assign(new Error('原送出版本已無法再次提交，但最新資料與原意圖不同；請核對後再操作'), { noReplay: true, canonical: payload });
  const inspect = async () => {
    let latest;
    try { latest = await fetchApi(path); } catch (error) {
      if ([401,403].includes(error.status)) throw error;
      throw unknown();
    }
    if (!isCurrentAuthScope(scope)) throw authScopeChangedError();
    // rev 未前進時，GET 尚未看見資料不能證明原請求沒有在排隊。
    if (!(Number(latest.rev) > Number(operation.body.rev))) return null;
    cell.pending = null;
    if (!operation.matches(latest)) throw conflict(latest);
    return latest;
  };
  let payload;
  if (previous) payload = await inspect();
  if (!payload) {
    try {
      payload = await fetchApi(path, { method: 'PUT', body: JSON.stringify(operation.body) });
      if (!isCurrentAuthScope(scope)) throw authScopeChangedError();
      cell.pending = null;
    } catch (error) {
      if (!isCurrentAuthScope(scope)) throw authScopeChangedError();
      if (error.outcomeUnknown || (previous && error.status === 409)) {
        cell.pending = operation;
        payload = await inspect();
        if (!payload) throw unknown();
      } else {
        // 有明確拒絕也不能抹掉更早那份仍可能在處理的請求。
        if (previous) throw unknown();
        throw error;
      }
    }
  }
  if (previous && intentKey !== operation.intentKey) {
    throw Object.assign(new Error('原送出版本已確認保存；本次修改尚未保存，請核對後再保存'), { noReplay: true, canonical: payload, previousBody: operation.body, previousConfirmed: true });
  }
  return payload;
}

// ===== 對話層焦點管理 =====
// 所有 modal / drawer 共用一個 stack：背景 inert、Tab 圈限、Esc 只處理最上層、關閉回到 opener。
// 不使用原生 <dialog>，是為了保留既有全螢幕 K 線與巢狀操作說明的版面；行為仍對齊 modal 規範。
const dialogStack = [];
const dialogIsolationState = new Map();

function getDialogSurface(root) {
  if (!root) return null;
  return root.matches?.('[role="dialog"]') ? root : root.querySelector?.('[role="dialog"]');
}

function getDialogFocusables(root) {
  if (!root) return [];
  const selector = [
    'a[href]', 'button', 'input', 'select', 'textarea',
    '[contenteditable="true"]', '[tabindex]:not([tabindex="-1"])',
  ].join(",");
  return [...root.querySelectorAll(selector)].filter((node) => {
    if (node.disabled || node.getAttribute("aria-disabled") === "true") return false;
    if (node.closest("[hidden], [inert], [aria-hidden=\"true\"]")) return false;
    return node.tabIndex >= 0;
  });
}

function rememberAndInert(node) {
  if (!(node instanceof HTMLElement) || dialogIsolationState.has(node)) return;
  dialogIsolationState.set(node, {
    hadInert: node.hasAttribute("inert"),
    ariaHidden: node.getAttribute("aria-hidden"),
  });
  node.setAttribute("inert", "");
  node.setAttribute("aria-hidden", "true");
}

function clearDialogIsolation() {
  for (const [node, original] of dialogIsolationState) {
    if (!node.isConnected) continue;
    if (original.hadInert) node.setAttribute("inert", "");
    else node.removeAttribute("inert");
    if (original.ariaHidden == null) node.removeAttribute("aria-hidden");
    else node.setAttribute("aria-hidden", original.ariaHidden);
  }
  dialogIsolationState.clear();
}

function syncDialogEnvironment() {
  clearDialogIsolation();
  const top = dialogStack.at(-1)?.root || null;
  document.body.classList.toggle("has-modal", Boolean(top));
  dialogStack.forEach((entry) => {
    const surface = getDialogSurface(entry.root);
    if (surface) surface.setAttribute("aria-modal", entry.root === top ? "true" : "false");
  });
  if (!top) return;

  // 沿 top dialog 到 body 的祖先路徑逐層 inert 其餘兄弟。
  // 這也能處理 #survHelp 位在 .app-shell 內，而不會把 modal 自己一起 inert。
  let branch = top;
  while (branch?.parentElement) {
    const parent = branch.parentElement;
    for (const sibling of parent.children) {
      if (sibling === branch) continue;
      if (sibling.matches?.("#globalLoadingBar, #toastStack")) continue;
      rememberAndInert(sibling);
    }
    if (parent === document.body) break;
    branch = parent;
  }
}

function focusDialogEntry(entry) {
  if (!entry?.root || entry.root.hidden) return;
  const surface = getDialogSurface(entry.root) || entry.root;
  if (!surface.hasAttribute("tabindex")) surface.setAttribute("tabindex", "-1");
  let target = null;
  if (typeof entry.initialFocus === "string") target = entry.root.querySelector(entry.initialFocus);
  else if (entry.initialFocus instanceof HTMLElement) target = entry.initialFocus;
  target ||= getDialogFocusables(entry.root)[0] || surface;
  target.focus?.({ preventScroll: true });
}

function openDialogLayer(root, {
  trigger = document.activeElement,
  initialFocus = null,
  focus = true,
  openerResolver = null,
} = {}) {
  if (!root) return false;
  const existingIndex = dialogStack.findIndex((entry) => entry.root === root);
  const existingEntry = existingIndex >= 0 ? dialogStack.splice(existingIndex, 1)[0] : null;
  // 同一個 401 / action 重複要求已開啟的 dialog 時，保留第一次的外部 opener；
  // 否則 opener 會被改成 dialog 內的欄位，關閉後無法回到原本工作位置。
  const opener = existingEntry?.opener
    || (trigger instanceof HTMLElement && trigger !== document.body ? trigger : null);
  const entry = {
    root,
    opener,
    initialFocus,
    openerResolver: existingEntry?.openerResolver
      || (typeof openerResolver === "function" ? openerResolver : null),
  };
  root.hidden = false;
  dialogStack.push(entry);
  syncDialogEnvironment();
  if (focus) requestAnimationFrame(() => focusDialogEntry(entry));
  return true;
}

function closeDialogLayer(root, { restoreFocus = true, hide = true } = {}) {
  if (!root) return false;
  const index = dialogStack.findIndex((entry) => entry.root === root);
  const entry = index >= 0 ? dialogStack[index] : null;
  const closing = index >= 0 ? dialogStack.splice(index) : [];
  (closing.length ? closing : [{ root }]).forEach((item) => {
    // 行動版個股明細保留在 DOM 內做抽屜位移，但關閉後會由自己的生命週期設成 inert；
    // 其餘真正的 modal 仍使用 hidden。若一併關掉巢狀層，只有指定 root 可保留顯示狀態。
    item.root.hidden = item.root === root ? hide : true;
    const surface = getDialogSurface(item.root);
    if (surface) surface.setAttribute("aria-modal", "true");
  });
  syncDialogEnvironment();
  if (restoreFocus) {
    const remainingEntry = dialogStack.at(-1);
    requestAnimationFrame(() => {
      let focusTarget = entry?.opener || null;
      const targetUnavailable = !focusTarget?.isConnected || focusTarget.closest("[inert], [hidden]");
      if (targetUnavailable && entry?.openerResolver) {
        try {
          focusTarget = entry.openerResolver();
        } catch {
          focusTarget = null;
        }
      }
      if (focusTarget?.isConnected && !focusTarget.closest("[inert], [hidden]")) {
        focusTarget.focus?.({ preventScroll: true });
      } else if (remainingEntry) {
        // opener 已被重繪移除或位在剛關閉的 dialog 時，至少把焦點留在下一層 dialog。
        focusDialogEntry(remainingEntry);
      }
    });
  }
  return true;
}

function topDialogLayer() {
  return dialogStack.at(-1)?.root || null;
}

function trapDialogTab(event) {
  const top = topDialogLayer();
  if (!top || event.key !== "Tab") return false;
  const focusables = getDialogFocusables(top);
  const surface = getDialogSurface(top) || top;
  if (!focusables.length) {
    event.preventDefault();
    surface.focus?.({ preventScroll: true });
    return true;
  }
  const first = focusables[0];
  const last = focusables.at(-1);
  const active = document.activeElement;
  if (!top.contains(active) || (event.shiftKey && active === first) || (!event.shiftKey && active === last)) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus?.({ preventScroll: true });
    return true;
  }
  return false;
}

document.addEventListener("focusin", (event) => {
  const entry = dialogStack.at(-1);
  if (entry && !entry.root.contains(event.target)) focusDialogEntry(entry);
});

function loginGateLocked() {
  return Boolean(authState.requireLogin) && !authState.user;
}

function setLoginGateVisible(visible, message = "", { intent = null, trigger = undefined, openerResolver = null } = {}) {
  if (el.loginMessage) el.loginMessage.textContent = message;
  if (!el.loginGate) return;
  if (!visible && loginGateLocked()) return;
  const closeButton = document.getElementById("loginClose");
  if (closeButton) closeButton.hidden = visible && loginGateLocked();
  if (visible) {
    if (intent) authState.loginIntent = intent;
    openDialogLayer(el.loginGate, {
      initialFocus: "#loginUsername",
      ...(trigger !== undefined ? { trigger } : {}),
      openerResolver,
    });
  } else {
    authState.loginIntent = null;
    closeDialogLayer(el.loginGate);
  }
}

// 2026-09-09（CUA-06，computer use 心得 F06）：庫存空態與到價提醒框的原地登入入口。
// 取消時 opener 是會被行情輪詢重繪的 panel 內按鈕，關閉時用 resolver 找回同身分的新節點。
// 登入成功時 activateAuthenticatedUser → clearUserScopedState 會先清空 panel，舊按鈕已不在、不會被回焦；
// 若不另行處理，焦點會留在已隱藏的登入閘裡等於落空，所以 loginWithCredentials 在載入完成後依 intent 聚焦原處的穩定目標。
function openLoginGateFor(intent, trigger, message) {
  const openerResolver = intent === "holdings"
    ? () => el.holdingsPanel?.querySelector("[data-login-holdings]") || null
    : () => el.priceAlertBox?.querySelector("[data-login-alerts]") || null;
  setLoginGateVisible(true, message, { intent, trigger, openerResolver });
}

function focusLoginIntentTarget(intent) {
  // 使用者在等待期間已經到別的欄位打字（登入閘以外的可編輯控制項）就不搶焦點。
  const active = document.activeElement;
  const typingElsewhere = Boolean(active) && active !== document.body && !el.loginGate?.contains(active)
    && (["INPUT", "TEXTAREA", "SELECT"].includes(active.tagName) || active.isContentEditable === true);
  if (typingElsewhere) return;
  const target = intent === "holdings"
    ? el.holdingsPanel?.querySelector('[data-trade-form] input[name="code"]') || el.holdingsPanel?.querySelector("button, input, select")
    : intent === "alerts"
      ? el.priceAlertBox?.querySelector('[data-alert-form] input[name="price"]') || el.priceAlertBox?.querySelector("button, input, select")
      : null;
  if (target?.isConnected && !target.closest("[inert], [hidden]")) target.focus({ preventScroll: true });
}

function captureAuthScope() {
  return {
    generation: authScopeGeneration,
    userId: String(authState.user?.id || ""),
  };
}

function isCurrentAuthScope(scope) {
  return Boolean(scope?.userId)
    && scope.generation === authScopeGeneration
    && scope.userId === String(authState.user?.id || "");
}

function authScopeChangedError() {
  const error = new Error("帳號已切換，舊帳號的操作已取消");
  error.code = "AUTH_SCOPE_CHANGED";
  return error;
}

function getPersonalBackupElements() {
  return {
    modal: document.getElementById("personalBackupModal"),
    file: document.getElementById("personalBackupFile"),
    status: document.getElementById("personalBackupStatus"),
    preview: document.getElementById("personalBackupPreview"),
    confirm: document.getElementById("personalBackupConfirm"),
    password: document.getElementById("personalBackupPassword"),
    apply: document.querySelector('[data-action="restore-personal-backup"]'),
  };
}

function personalBackupCount(value) {
  const count = Number(value);
  return Number.isFinite(count) && count >= 0 ? String(Math.trunc(count)) : "--";
}

function personalBackupDisplayText(value, maxLength = 160) {
  const text = String(value || "");
  return text.length > maxLength ? `${text.slice(0, maxLength)}…` : text;
}

function personalBackupSourceLabel() {
  return personalBackupState.sourceName
    || personalBackupState.sourceUsername
    || "備份檔未標示來源帳號";
}

function renderPersonalBackupPreview() {
  const { preview } = getPersonalBackupElements();
  if (!preview) return;
  const fileName = personalBackupState.fileName;
  const sourceLabel = personalBackupSourceLabel();
  const targetLabel = authState.user?.displayName || authState.user?.username || "未登入";

  if (personalBackupState.loading) {
    preview.innerHTML = `
      <div class="personal-backup-source">
        <span>檔案</span><strong>${escapeHtml(fileName || "讀取中")}</strong>
        <span>來源帳號</span><strong>${escapeHtml(sourceLabel)}</strong>
        <span>復原至</span><strong>${escapeHtml(targetLabel)}</strong>
      </div>
      <p class="personal-backup-working"><span class="mini-spinner" aria-hidden="true"></span>伺服器正在驗證與正規化資料，尚未寫入。</p>
    `;
    return;
  }

  const response = personalBackupState.preview;
  if (!response || !personalBackupState.previewToken) {
    preview.innerHTML = `<p>選檔後會先顯示自選股、到價提醒、交易與共享備註的變更摘要。</p>`;
    return;
  }

  const sections = response.plan?.sections || response.sections || {};
  const watch = sections.watchLists || {};
  const alerts = sections.alerts || {};
  const trades = sections.trades || {};
  const plans = sections.tradePlans || {};
  const notes = sections.stockNotes || {};
  const warnings = Array.isArray(response.plan?.warnings)
    ? response.plan.warnings
    : Array.isArray(response.warnings) ? response.warnings : [];
  const warningRows = warnings
    .map((item) => escapeHtml(typeof item === "string" ? item : item?.message || item?.code || "資料需要留意"))
    .filter(Boolean);

  preview.innerHTML = `
    <header>
      <span>伺服器安全預覽</span>
      <strong>尚未寫入、尚未變更任何資料</strong>
    </header>
    <div class="personal-backup-source">
      <span>檔案</span><strong>${escapeHtml(fileName || "--")}</strong>
      <span>來源帳號</span><strong>${escapeHtml(sourceLabel)}</strong>
      <span>復原至</span><strong>${escapeHtml(targetLabel)}</strong>
    </div>
    <div class="personal-backup-summary">
      <article>
        <span>自選股</span>
        <strong>${personalBackupCount(watch.beforeCount)} → ${personalBackupCount(watch.afterCount)}</strong>
        <small>取代目前三份清單</small>
      </article>
      <article>
        <span>到價提醒</span>
        <strong>${personalBackupCount(alerts.beforeCount)} → ${personalBackupCount(alerts.afterCount)}</strong>
        <small>取代目前提醒</small>
      </article>
      <article>
        <span>交易帳本</span>
        <strong>${personalBackupCount(trades.beforeCount)} → ${personalBackupCount(trades.afterCount)}</strong>
        <small>隔離 ${personalBackupCount(trades.quarantinedCount || 0)} 筆</small>
      </article>
      <article>
        <span>共享備註</span>
        <strong>新增 ${personalBackupCount(notes.addCount || 0)}</strong>
        <small>略過重複 ${personalBackupCount(notes.duplicateCount || 0)} 則</small>
      </article>
      <article><span>交易計畫</span><strong>${personalBackupCount(plans.beforeCount)} → ${personalBackupCount(plans.afterCount)}</strong><small>${escapeHtml(plans.policy || '舊版備份未含計畫，保留目前計畫')}</small></article>
    </div>
    ${warningRows.length ? `<ul class="personal-backup-warnings">${warningRows.map((warning) => `<li>${warning}</li>`).join("")}</ul>` : ""}
  `;
}

function syncPersonalBackupControls() {
  const { file, status, confirm, password, apply } = getPersonalBackupElements();
  const hasPreview = Boolean(personalBackupState.previewToken);
  const busy = personalBackupState.loading || personalBackupState.restoring;
  if (status) {
    status.textContent = personalBackupState.status;
    status.dataset.tone = personalBackupState.statusTone;
    status.setAttribute("role", personalBackupState.statusTone === "error" ? "alert" : "status");
  }
  if (file) file.disabled = busy;
  if (confirm) confirm.disabled = busy || !hasPreview;
  if (password) password.disabled = busy || !hasPreview;
  if (apply) {
    apply.disabled = busy || !hasPreview || !confirm?.checked || !String(password?.value || "").trim();
    apply.setAttribute("aria-busy", personalBackupState.restoring ? "true" : "false");
    apply.textContent = personalBackupState.restoring ? "復原中…" : "確認復原";
  }
  renderPersonalBackupPreview();
}

function resetPersonalBackupRestoreState({ closeModal = false } = {}) {
  personalBackupState.requestSeq += 1;
  personalBackupState.previewToken = "";
  personalBackupState.expiresAt = "";
  personalBackupState.preview = null;
  personalBackupState.fileName = "";
  personalBackupState.sourceName = "";
  personalBackupState.sourceUsername = "";
  personalBackupState.loading = false;
  personalBackupState.restoring = false;
  personalBackupState.status = "尚未選擇備份檔。";
  personalBackupState.statusTone = "idle";

  const { modal, file, confirm, password } = getPersonalBackupElements();
  if (file) {
    try { file.value = ""; } catch {}
  }
  if (confirm) confirm.checked = false;
  if (password) password.value = "";
  syncPersonalBackupControls();
  if (closeModal && modal && (!modal.hidden || topDialogLayer() === modal)) {
    closeDialogLayer(modal, { restoreFocus: false });
  }
}

function openPersonalBackupRestore(trigger = document.activeElement) {
  if (!authState.user) {
    setLoginGateVisible(true, "登入後才能復原個人資料");
    return false;
  }
  resetPersonalBackupRestoreState();
  const { modal } = getPersonalBackupElements();
  if (!modal) return false;
  openDialogLayer(modal, { trigger, initialFocus: "#personalBackupFile" });
  refreshLucideIcons();
  return true;
}

function closePersonalBackupRestore() {
  if (personalBackupState.restoring) {
    showToast("復原資料正在寫入，完成前請不要關閉視窗");
    return false;
  }
  const { modal } = getPersonalBackupElements();
  resetPersonalBackupRestoreState();
  if (modal) closeDialogLayer(modal);
  return true;
}

function readPersonalBackupFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(String(reader.result || "")), { once: true });
    reader.addEventListener("error", () => reject(reader.error || new Error("備份檔讀取失敗")), { once: true });
    reader.readAsText(file, "utf-8");
  });
}

function setPersonalBackupError(message) {
  personalBackupState.loading = false;
  personalBackupState.restoring = false;
  personalBackupState.previewToken = "";
  personalBackupState.expiresAt = "";
  personalBackupState.preview = null;
  personalBackupState.status = String(message || "備份檔無法使用");
  personalBackupState.statusTone = "error";
  const { confirm, password } = getPersonalBackupElements();
  if (confirm) confirm.checked = false;
  if (password) password.value = "";
  syncPersonalBackupControls();
}

async function previewPersonalBackupFile(input) {
  if (!authState.user) {
    setLoginGateVisible(true, "登入後才能復原個人資料");
    return;
  }
  const requestId = ++personalBackupState.requestSeq;
  const scope = captureAuthScope();
  const file = input?.files?.[0] || null;
  personalBackupState.previewToken = "";
  personalBackupState.expiresAt = "";
  personalBackupState.preview = null;
  personalBackupState.fileName = personalBackupDisplayText(file?.name);
  personalBackupState.sourceName = "";
  personalBackupState.sourceUsername = "";
  personalBackupState.loading = false;
  personalBackupState.restoring = false;
  const controls = getPersonalBackupElements();
  if (controls.confirm) controls.confirm.checked = false;
  if (controls.password) controls.password.value = "";

  if (!file || file.size === 0) {
    setPersonalBackupError("備份檔是空白的，請重新選擇有內容的 JSON 檔。");
    return;
  }
  if (file.size > PERSONAL_BACKUP_MAX_FILE_BYTES) {
    setPersonalBackupError("備份檔過大；個人備份檔上限為 16 MB。");
    return;
  }

  let bundle;
  try {
    const text = await readPersonalBackupFile(file);
    if (requestId !== personalBackupState.requestSeq || !isCurrentAuthScope(scope)) return;
    if (!text.trim()) {
      setPersonalBackupError("備份檔沒有內容，請重新選擇。");
      return;
    }
    bundle = JSON.parse(text);
  } catch (error) {
    if (requestId !== personalBackupState.requestSeq || !isCurrentAuthScope(scope)) return;
    setPersonalBackupError(`JSON 格式無法讀取：${error.message || "檔案格式錯誤"}`);
    return;
  }

  if (!bundle || typeof bundle !== "object" || Array.isArray(bundle) || bundle.format !== PERSONAL_BACKUP_FORMAT) {
    setPersonalBackupError("這不是 Stock1 個人備份格式，請選擇由本 App 下載的 JSON 檔。");
    return;
  }
  if (!Number.isInteger(bundle.formatVersion) || ![1, PERSONAL_BACKUP_FORMAT_VERSION].includes(bundle.formatVersion)) {
    const message = Number(bundle.formatVersion) > PERSONAL_BACKUP_FORMAT_VERSION
      ? `這份備份是較新版格式（版本 ${bundle.formatVersion}），請先更新 Stock1 再復原。`
      : "這份備份版本不受支援，請重新下載最新版備份。";
    setPersonalBackupError(message);
    return;
  }

  personalBackupState.sourceName = personalBackupDisplayText(bundle.sourceAccount?.displayName);
  personalBackupState.sourceUsername = personalBackupDisplayText(bundle.sourceAccount?.username);
  personalBackupState.loading = true;
  personalBackupState.status = "正在做伺服器安全預覽，尚未寫入任何資料…";
  personalBackupState.statusTone = "working";
  syncPersonalBackupControls();

  try {
    const response = await fetchApi("/api/personal-data/restore/preview", {
      method: "POST",
      body: JSON.stringify({ bundle, options: PERSONAL_RESTORE_OPTIONS }),
    });
    if (requestId !== personalBackupState.requestSeq || !isCurrentAuthScope(scope)) return;
    if (!response?.previewToken) throw new Error("伺服器未建立復原預覽，請稍後再試");
    personalBackupState.previewToken = String(response.previewToken);
    personalBackupState.expiresAt = String(response.expiresAt || "");
    personalBackupState.preview = response;
    personalBackupState.loading = false;
    personalBackupState.status = "預覽完成；目前尚未變更任何資料。";
    personalBackupState.statusTone = "ready";
    syncPersonalBackupControls();
  } catch (error) {
    if (requestId !== personalBackupState.requestSeq || !isCurrentAuthScope(scope)) return;
    personalBackupState.loading = false;
    if (handleAuthRequired(error)) return;
    setPersonalBackupError(`無法預覽備份：${error.message}`);
  }
}

function safePersonalBackupFilePart(value) {
  const clean = String(value || "")
    .normalize("NFKC")
    .replace(/[^0-9A-Za-z_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return clean || "user";
}

function personalBackupDownloadName() {
  const now = new Date();
  const pad = (value) => String(value).padStart(2, "0");
  const day = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
  const clock = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const username = safePersonalBackupFilePart(authState.user?.username || authState.user?.displayName);
  return `stock1-${username}-${day}-${clock}.json`;
}

// 管理者整機匯出：GET /api/admin/machine-export → 存成 stock1-machine-export-<時間>.json。
// 沿用個人備份的下載方式（Blob + <a download>）；非 admin 伺服器會回 403，這裡只把訊息 toast 出來。
function machineExportNotice(bundle) {
  if (typeof bundle.mainWriteOverlap !== "boolean") {
    return bundle.pendingWrites > 0 ? "；舊版匯出時尚有工作，無法區分查詢與保存" : "";
  }
  if (bundle.writable === false) return "；主檔曾保存失敗，請核對內容並檢查磁碟";
  if (bundle.mainWriteOverlap || bundle.pendingWrites > 0) return "；匯出期間有主檔變更作業，如需最新資料，請在作業完成後重新下載";
  if (bundle.auxiliaryFiles || bundle.dividendTasks) return "；附屬資料更新中，請核對備份內容";
  return "";
}

async function downloadMachineExport(button = null) {
  if (authState.user?.role !== "admin") {
    showToast("整機匯出只有管理者能下載");
    return;
  }
  const scope = captureAuthScope();
  if (button) {
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
  }
  let objectUrl = "";
  let anchor = null;
  try {
    const response = await fetchApi("/api/admin/machine-export");
    if (!isCurrentAuthScope(scope)) return;
    const bundle = response?.bundle;
    if (!bundle || typeof bundle !== "object" || !Array.isArray(bundle.files)) throw new Error("伺服器沒有回傳可下載的匯出內容");
    const blob = new Blob([JSON.stringify(bundle)], { type: "application/json;charset=utf-8" });
    objectUrl = URL.createObjectURL(blob);
    anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = `stock1-machine-export-${String(bundle.createdAt || new Date().toISOString()).replace(/[:.]/g, "-")}.json`;
    anchor.hidden = true;
    document.body.appendChild(anchor);
    anchor.click();
    const pending = machineExportNotice(bundle);
    showToast(`整機匯出已下載（${bundle.files.length} 個檔${bundle.brokerCredentialsStripped ? "，券商憑證已剝除" : ""}）；這是全站資料，請放在只有自己能存取的位置${pending}`, 8000);
  } catch (error) {
    if (!isCurrentAuthScope(scope)) return;
    if (!handleAuthRequired(error)) showToast(`整機匯出失敗：${error.message}`);
  } finally {
    anchor?.remove();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    if (button?.isConnected) {
      button.disabled = false;
      button.removeAttribute("aria-busy");
    }
  }
}

async function downloadPersonalBackup(button = null) {
  if (!authState.user) {
    setLoginGateVisible(true, "登入後才能下載個人資料備份");
    return;
  }
  const scope = captureAuthScope();
  if (button) {
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
  }
  let objectUrl = "";
  let anchor = null;
  try {
    const response = await fetchApi("/api/personal-data/export");
    if (!isCurrentAuthScope(scope)) return;
    const bundle = response?.bundle;
    if (!bundle || typeof bundle !== "object") throw new Error("伺服器沒有回傳可下載的備份內容");
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json;charset=utf-8" });
    objectUrl = URL.createObjectURL(blob);
    anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = personalBackupDownloadName();
    anchor.hidden = true;
    document.body.appendChild(anchor);
    anchor.click();
    showToast("個人資料備份已下載；請把檔案放在只有自己能存取的位置");
  } catch (error) {
    if (!isCurrentAuthScope(scope)) return;
    if (!handleAuthRequired(error)) showToast(`備份下載失敗：${error.message}`);
  } finally {
    anchor?.remove();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    if (button?.isConnected) {
      button.disabled = false;
      button.removeAttribute("aria-busy");
    }
  }
}

async function restorePersonalBackup() {
  const { confirm, password } = getPersonalBackupElements();
  const currentPassword = String(password?.value || "");
  if (!authState.user || !personalBackupState.previewToken || !confirm?.checked || !currentPassword.trim()) {
    syncPersonalBackupControls();
    return;
  }
  const scope = captureAuthScope();
  const requestId = personalBackupState.requestSeq;
  const previewToken = personalBackupState.previewToken;
  personalBackupState.restoring = true;
  personalBackupState.status = "正在建立復原點並套用資料，請不要關閉頁面…";
  personalBackupState.statusTone = "working";
  syncPersonalBackupControls();

  try {
    const response = await fetchApi("/api/personal-data/restore", {
      method: "POST",
      body: JSON.stringify({ previewToken, currentPassword, confirmation: "RESTORE" }),
    });
    if (password) password.value = "";
    if (requestId !== personalBackupState.requestSeq || !isCurrentAuthScope(scope)) return;
    if (response?.ok === false) throw new Error(response.error || "個人資料復原失敗");

    personalBackupState.status = "復原已寫入，正在重新載入伺服器正規資料…";
    syncPersonalBackupControls();
    notesFeedState.loaded = false;
    await Promise.allSettled([
      loadWatchListsFromServer(),
      loadAlertsFromServer(),
      loadTradesFromServer(),
      loadTradePlansFromServer(),
      loadNotesFeed(),
    ]);
    if (requestId !== personalBackupState.requestSeq || !isCurrentAuthScope(scope)) return;
    const warningCount = Array.isArray(response?.warnings) ? response.warnings.length : 0;
    resetPersonalBackupRestoreState();
    const { modal } = getPersonalBackupElements();
    if (modal) closeDialogLayer(modal);
    showToast(warningCount ? `個人資料已復原完成；另有 ${warningCount} 則提醒` : "個人資料已復原完成");
  } catch (error) {
    if (password) password.value = "";
    if (requestId !== personalBackupState.requestSeq || !isCurrentAuthScope(scope)) return;
    personalBackupState.restoring = false;
    if (handleAuthRequired(error)) return;
    if (error?.status === 409) {
      personalBackupState.previewToken = "";
      personalBackupState.preview = null;
      if (confirm) confirm.checked = false;
      setPersonalBackupError("復原預覽已過期或資料已變更，請重新選檔再預覽一次。");
      return;
    }
    if (error.outcomeUnknown) {
      personalBackupState.previewToken = '';
      personalBackupState.preview = null;
      if (confirm) confirm.checked = false;
      personalBackupState.status = '復原結果尚未確認，伺服器可能已寫入。請先重新載入個人資料核對；如仍需復原，請重新選檔預覽。';
      void Promise.allSettled([loadWatchListsFromServer(), loadAlertsFromServer(), loadTradesFromServer(), loadTradePlansFromServer()]);
    } else personalBackupState.status = `復原失敗：${error.message}`;
    personalBackupState.statusTone = "error";
    syncPersonalBackupControls();
  } finally {
    if (password) password.value = "";
    if (requestId === personalBackupState.requestSeq && isCurrentAuthScope(scope)) {
      personalBackupState.restoring = false;
      syncPersonalBackupControls();
    }
  }
}

function clearUserScopedState({ renderNow = true } = {}) {
  stopBrokerTape();
  // 備註的「能不能刪」（canManage）是伺服器依當時登入者算的；換人或登出就重抓，不沿用上一個人的答案。
  notesState.code = "";
  notesState.notes = [];
  authScopeGeneration += 1;
  quoteMonitor = newQuoteMonitor(null);
  watchRound.clear();
  pulseRound = null;
  watchSignalKey = "";
  el.watchBrief.replaceChildren();
  if (!healthModal.hidden) closeDialogLayer(healthModal);
  watchListWrite.pending = null;
  alertWrite.pending = null;
  tradesWrite.pending = null;
  pendingTradeAddition = null;
  tradeFormDrafts.clear();
  tradePlanWrite.pending = null;
  resetPersonalBackupRestoreState({ closeModal: true });
  resetTradePlansForAccount();
  Object.assign(holdingsPlanRiskState, { loadAttempted: false, loading: false, error: '', alertPct: null });
  positionSizingState.availableCash = null;
  const cashInput = document.getElementById('swingAvailableCash');
  if (cashInput) cashInput.value = ''; // Account isolation takes precedence over focused-input preservation.
  syncPositionSizingInputs();
  authState.user = null;

  window.clearTimeout(watchListSyncTimer);
  watchListSyncTimer = 0;
  watchLists[1] = new Set();
  watchLists[2] = new Set();
  watchLists[3] = new Set();
  document.getElementById("technicalWatch")?.replaceChildren();
  watchListsRev = 0;
  watchListMutationVersion = 0;
  watchListSyncInFlight = false;
  watchListSyncPending = false;
  watchListSyncRunId += 1;
  watchListLoadSeq += 1;
  state.watchSelection.clear();

  window.clearTimeout(alertSyncTimer);
  alertSyncTimer = 0;
  alertMonitoring.clear();
  priceAlertsState.alerts = [];
  alertFilter = "all";
  crossSamples.clear();
  expandedAlertHistory.clear();
  priceAlertsState.loaded = false;
  priceAlertsState.rev = 0;
  alertMutationVersion = 0;
  alertSyncInFlight = false;
  alertSyncPending = false;
  alertSyncRunId += 1;
  alertLoadSeq += 1;

  tradesState.settings = { feeDiscount: 0.6, minFee: 20 };
  tradesState.schemaVersion = 2;
  tradesState.records = [];
  tradesState.quarantinedRecords = [];
  tradesState.portfolio = null;
  tradesState.missingCorporateActions = [];
  tradesState.loaded = false;
  tradesState.rev = 0;
  tradesState.mutating = false;
  tradesHistoryLimit = 40;
  tradesEditingId = "";
  tradesMutationVersion = 0;
  tradesLoadSeq += 1;

  Object.assign(brokerSettingsState, {
    loaded: false, loading: false, saving: false, testing: false,
    status: null, error: "", testMessage: "",
  });
  Object.assign(adminUsersState, {
    loaded: false, loading: false, creating: false, users: [], error: "",
  });
  sourceState.sources = {};
  sourceState.loading = false;
  sourceState.error = "";
  sourceStatusRequestSeq += 1;
  try {
    window.localStorage.removeItem(WATCH_LIST_STORAGE_KEY);
  } catch {
    // 儲存空間不可用不影響記憶體與畫面清除。
  }
  // render() 只更新目前分頁；私人資料也可能留在已渲染但隱藏的頁面，必須同步清空。
  [el.screenerRows, el.watchRows, el.priceAlertBox, el.holdingsPanel, document.getElementById("moreDetail")].forEach((node) => {
    if (node) node.replaceChildren();
  });
  document.querySelectorAll('.swing-stat-size').forEach(node => node.remove());
  if (renderNow) render();
}

// 「這台裝置曾經登入過」：PWA 冷啟動時 /me 401，有旗標才講「登入已到期」並開登入閘；
// 從沒登入過的人（朋友第一次開頁）維持安靜的未登入看盤模式。講過一次就清掉，重整不重複吵。
const HAD_SESSION_KEY = "stock1.hadSession.v1";
function rememberHadSession(had) {
  try {
    if (had) localStorage.setItem(HAD_SESSION_KEY, "1");
    else localStorage.removeItem(HAD_SESSION_KEY);
  } catch {
    // localStorage 不可用時沒有到期提示，不影響看盤。
  }
}
function hadSessionBefore() {
  try {
    return localStorage.getItem(HAD_SESSION_KEY) === "1";
  } catch {
    return false;
  }
}

function activateAuthenticatedUser(user) {
  const nextUser = user || null;
  if (String(authState.user?.id || "") !== String(nextUser?.id || "")) {
    clearUserScopedState({ renderNow: false });
  }
  authState.user = nextUser;
  if (nextUser) rememberHadSession(true);
}

function handleAuthRequired(error) {
  if (error?.status === 401 || error?.code === "AUTH_REQUIRED") {
    clearUserScopedState();
    authState.error = error.message || "需要先登入";
    setLoginGateVisible(true, authState.error);
    return true;
  }
  return false;
}

async function loadCurrentUser({ showLogin = false } = {}) {
  try {
    const payload = await fetchApi("/api/auth/me");
    authState.checked = true;
    activateAuthenticatedUser(payload.user);
    authState.error = "";
    authState.warnings = payload.warnings || {};
    setLoginGateVisible(false);
    return Boolean(authState.user);
  } catch (error) {
    authState.checked = true;
    // REQUIRE_LOGIN=on（對外部署）：伺服器在 401 帶 requireLogin，這不是「訪客可看行情」的 401，
    // 而是整個站台非登入不可——直接開閘鎖住，initializeApp 不再發任何資料請求（全部會 401）。
    if (error.status === 401 && error.requireLogin) {
      authState.requireLogin = true;
      if (authState.user || hadSessionBefore()) clearUserScopedState({ renderNow: false });
      authState.error = "";
      setLoginGateVisible(true, hadSessionBefore() ? "登入已到期，這個站台需要登入才能使用" : "這個站台需要登入才能使用");
      rememberHadSession(false);
      return false;
    }
    // 從沒登入過的訪客拿到 401 是常態（朋友第一次開頁）：沒有任何帳號資料可清，本機自選必須留著
    // （2026-09-09 CUA-06 N1：以前每次重載都在這裡把訪客的 localStorage 清單清掉）。
    // 曾登入過（旗標在）或目前仍有帳號的 401 才是到期／失效，照舊清空並開閘。
    // 不論 401、5xx、斷線或逾時：沒有帳號、也沒登入過，就沒有東西可清。
    const nothingToClear = !authState.user && !hadSessionBefore();
    if (!nothingToClear) clearUserScopedState({ renderNow: false });
    authState.error = error.message;
    if (error.status === 401 && hadSessionBefore()) {
      // 兩週後再開 PWA：以前畫面靜靜變成未登入模式，庫存變「需要登入」、提醒不再同步，沒有任何地方說「到期」。
      rememberHadSession(false);
      authState.sessionExpired = true;
      showToast("登入已到期：自選股與到價提醒暫停同步，重新登入後恢復。", 8000);
      setLoginGateVisible(true, "登入已到期，請重新登入（自選股與到價提醒暫停同步中）");
      return false;
    }
    setLoginGateVisible(showLogin, showLogin ? (error.status === 401 ? "請先登入" : error.message) : "");
    return false;
  }
}

async function loginWithCredentials(username, password) {
  if (el.loginSubmit) el.loginSubmit.disabled = true;
  if (el.loginMessage) el.loginMessage.textContent = "登入中...";
  try {
    const payload = await fetchApi("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    });
    // 從庫存／提醒框開的登入：先記下來源，載入完成後把焦點放到原處的穩定目標（見 openLoginGateFor 說明）。
    const intent = authState.loginIntent;
    activateAuthenticatedUser(payload.user);
    authState.error = "";
    authState.warnings = payload.warnings || {};
    setLoginGateVisible(false);
    if (authState.bootDeferred) {
      // REQUIRE_LOGIN=on：開機時只開了登入閘，資料一筆都沒抓；現在照正常開機順序補齊。
      authState.bootDeferred = false;
      await startDataLoads(true);
      showToast(`已登入：${authState.user?.displayName || authState.user?.username || ""}`);
      return;
    }
    await loadWatchListsFromServer();
    await loadAlertsFromServer();
    await loadTradesFromServer();
    // 帳本載入（該 loader 已 render）後立刻把焦點放到原處；不等後面可能長達一兩分鐘的隔日沖掃描，
    // 也不在 await 之後另做整頁 render()（會清掉使用者在別頁打到一半的草稿）。
    if (intent) focusLoginIntentTarget(intent);
    await loadBrokerSettings();
    await loadSourceStatus();
    if (state.morePanel === "system" && authState.user?.role === "admin") {
      await loadAdminUsers();
    }
    if (getSelectedSource() === "broker" && !isBrokerSourceReady()) {
      switchToOfficialFallback(sourceState.sources?.broker?.message || "券商 API 未設定");
    }
    await Promise.all([loadMarketSummary(), loadMarketData(), loadOvernightSignals()]);
    if (state.screen === "technical" && !technicalState.loading) loadTechnicalAnalysis();
    showToast(`已登入：${authState.user?.displayName || authState.user?.username || ""}`);
  } catch (error) {
    authState.error = error.message;
    setLoginGateVisible(true, error.message);
  } finally {
    if (el.loginSubmit) el.loginSubmit.disabled = false;
  }
}

async function logout() {
  clearUserScopedState({ renderNow: false });
  rememberHadSession(false);
  await fetchApi("/api/auth/logout", { method: "POST" }).catch(() => null);
  authState.error = "";
  authState.warnings = {};
  sourceState.selected = "official";
  saveDataSource();
  if (authState.requireLogin) {
    authState.bootDeferred = true;
    setLoginGateVisible(true, "已登出；這個站台需要登入才能使用");
  } else {
    setLoginGateVisible(false, "");
  }
  render();
  showToast("已登出，回到未登入看盤模式");
  loadSourceStatus();
  loadMarketSummary();
  loadMarketData();
}

function watchListsPayload() {
  return Object.fromEntries(
    Object.entries(watchLists).map(([key, list]) => [key, [...list]])
  );
}

function applyWatchListsPayload(lists) {
  if (!lists || typeof lists !== "object") return;
  Object.entries(lists).forEach(([key, codes]) => {
    if (watchLists[key] && Array.isArray(codes)) {
      watchLists[key] = new Set(codes.map(normalizeStockCodeInput).filter(Boolean));
    }
  });
}

const watchListWrite = { pending: null };
let watchListsRev = 0; // 蓋寫防護：伺服器端的資料版本號，PUT 帶舊版會被 409 擋下
let watchListMutationVersion = 0;
let watchListSyncInFlight = false;
let watchListSyncPending = false;
let watchListSyncRunId = 0;
let watchListLoadSeq = 0;

async function loadWatchListsFromServer() {
  if (!authState.user) return;
  const scope = captureAuthScope();
  const requestSeq = ++watchListLoadSeq;
  const mutationVersion = watchListMutationVersion;
  try {
    const payload = await fetchApi("/api/watchlists");
    if (
      !isCurrentAuthScope(scope)
      || requestSeq !== watchListLoadSeq
      || mutationVersion !== watchListMutationVersion
      || Number(payload.rev || 0) < watchListsRev
    ) return;
    watchListsRev = Number(payload.rev) || 0;
    applyWatchListsPayload(payload.lists);
    saveWatchLists({ sync: false });
    render();
  } catch (error) {
    if (!isCurrentAuthScope(scope) || requestSeq !== watchListLoadSeq) return;
    if (!handleAuthRequired(error)) showToast(`自選股同步失敗：${error.message}`);
  }
}

function scheduleWatchListSync() {
  if (!authState.user) return;
  window.clearTimeout(watchListSyncTimer);
  watchListSyncTimer = window.setTimeout(syncWatchListsToServer, 350);
}

async function syncWatchListsToServer() {
  if (!authState.user) return;
  if (watchListSyncInFlight) {
    watchListSyncPending = true;
    return;
  }
  watchListSyncInFlight = true;
  watchListSyncPending = false;
  const scope = captureAuthScope();
  const runId = ++watchListSyncRunId;
  const mutationVersion = watchListMutationVersion;
  const lists = watchListsPayload();
  try {
    const payload = await putConfirmedResource('/api/watchlists', { lists, rev: watchListsRev }, watchListWrite,
      latest => Object.keys(lists).every(key => JSON.stringify([...(latest.lists?.[key] || [])].sort()) === JSON.stringify([...lists[key]].sort())));
    if (!isCurrentAuthScope(scope)) return;
    if (Number.isFinite(Number(payload?.rev))) watchListsRev = Number(payload.rev);
    if (mutationVersion === watchListMutationVersion) {
      applyWatchListsPayload(payload?.lists);
      saveWatchLists({ sync: false });
      // 與 syncAlertsToServer 同理：防抖後的背景回呼不得整頁裸 render()，否則使用者已切到別頁時焦點掉到 body、草稿被清。
      renderLiveDataUpdate();
    } else {
      watchListSyncPending = true;
    }
  } catch (error) {
    if (!isCurrentAuthScope(scope)) return;
    if (error.outcomeUnknown || error.noReplay) {
      watchListSyncPending = false;
      window.clearTimeout(watchListSyncTimer);
      if (error.canonical) watchListsRev = Number(error.canonical.rev);
      showToast(error.message);
      return;
    }
    if (error?.status === 409) {
      // 別的分頁改過 → 以伺服器版為準（避免把別人剛存的清單蓋掉）
      await loadWatchListsFromServer();
      showToast("自選股已在其他視窗更新，已同步最新版——剛剛的變更請再操作一次");
      return;
    }
    if (error?.status === 422) {
      await loadWatchListsFromServer();
      showToast(error.message || "自選股內容超過上限，已還原伺服器版本");
      return;
    }
    if (!handleAuthRequired(error)) showToast(`自選股儲存失敗：${error.message}`);
  } finally {
    // 只有仍是最新一輪才收尾；不用 return（finally 裡 return 會吞掉 try/catch 丟出的例外）
    if (runId === watchListSyncRunId) {
      watchListSyncInFlight = false;
      if (watchListSyncPending && authState.user && !watchListWrite.pending) {
        watchListSyncPending = false;
        window.clearTimeout(watchListSyncTimer);
        watchListSyncTimer = window.setTimeout(syncWatchListsToServer, 0);
      }
    }
  }
}

// ===== 到價提醒（頁面開著時）=====
// 設定存伺服器（每人一份、整包同步，比照自選股）；觸價判斷在前端 10 秒報價輪詢做。
// 沒有背景推播：頁面關了就收不到，這是刻意的第一版範圍。
const priceAlertsState = {
  alerts: [],
  loaded: false,
  rev: 0, // 蓋寫防護版本號
};
const alertWrite = { pending: null };
const crossSamples = new Map();
// 分頁內的診斷資料，不進入同步、備份或通知內容。
const alertMonitoring = new Map();
function monitorKey(alert) {
  return JSON.stringify([alert.createdAt, alert.code, alert.op, alert.price, Boolean(alert.cross)]);
}
function monitorFor(alert) {
  const entry = alertMonitoring.get(alert.id);
  return entry?.key === monitorKey(alert) ? entry : null;
}
function observeAlert(alert, event) {
  alertMonitoring.set(alert.id, {
    ...Stock1Quotes.observeMonitor(monitorFor(alert), event), key: monitorKey(alert),
  });
}
function pauseMonitoring(reason, code = null) {
  const now = marketNow();
  const open = isTaiwanMarketSession(new Date(now));
  for (const alert of priceAlertsState.alerts) {
    if (alert.active && !alert.triggeredAt && (!code || alert.code === code)) observeAlert(alert, { now, open, reason });
  }
}

const expandedAlertHistory = new Set();
let alertSyncTimer = 0;
let alertMutationVersion = 0;
let alertSyncInFlight = false;
let alertSyncPending = false;
let alertSyncRunId = 0;
let alertLoadSeq = 0;

async function loadAlertsFromServer() {
  if (!authState.user) return;
  const scope = captureAuthScope();
  const requestSeq = ++alertLoadSeq;
  const mutationVersion = alertMutationVersion;
  try {
    const payload = await fetchApi("/api/alerts");
    if (
      !isCurrentAuthScope(scope)
      || requestSeq !== alertLoadSeq
      || mutationVersion !== alertMutationVersion
      || Number(payload.rev || 0) < priceAlertsState.rev
    ) return;
    crossSamples.clear();
    expandedAlertHistory.clear();
    alertMonitoring.clear();
    priceAlertsState.alerts = Array.isArray(payload.alerts) ? payload.alerts : [];
    priceAlertsState.rev = Number(payload.rev) || 0;
    priceAlertsState.loaded = true;
    renderLiveDataUpdate();
  } catch (error) {
    if (!isCurrentAuthScope(scope) || requestSeq !== alertLoadSeq) return;
    if (!handleAuthRequired(error)) showToast(`到價提醒同步失敗：${error.message}`);
  }
}

function scheduleAlertSync({ userInitiated = true } = {}) {
  if (!authState.user) return;
  alertMutationVersion += 1;
  if (alertWrite.pending && !userInitiated) return;
  window.clearTimeout(alertSyncTimer);
  alertSyncTimer = window.setTimeout(syncAlertsToServer, 350);
}

async function syncAlertsToServer() {
  if (!authState.user) return;
  if (alertSyncInFlight) {
    alertSyncPending = true;
    return;
  }
  alertSyncInFlight = true;
  alertSyncPending = false;
  const scope = captureAuthScope();
  const runId = ++alertSyncRunId;
  const mutationVersion = alertMutationVersion;
  const alerts = priceAlertsState.alerts.map((alert) => ({ ...alert }));
  try {
    const payload = await putConfirmedResource('/api/alerts', { alerts, rev: priceAlertsState.rev }, alertWrite,
      latest => JSON.stringify(latest.alerts) === JSON.stringify(alerts));
    if (!isCurrentAuthScope(scope)) return;
    if (Number.isFinite(Number(payload?.rev))) priceAlertsState.rev = Number(payload.rev);
    if (mutationVersion === alertMutationVersion) {
      if (Array.isArray(payload?.alerts)) {
        const activeIds = new Set(payload.alerts.filter(a => a.active && !a.triggeredAt).map(a => a.id));
        for (const id of crossSamples.keys()) if (!activeIds.has(id)) crossSamples.delete(id);
        priceAlertsState.alerts = payload.alerts;
      }
      // 這是 350ms 防抖後的背景回呼：使用者可能已切到別頁（例如處置看板 Escape 關明細後焦點剛回到卡片），
      // 或正在別的表單打字。裸 render() 會把 active screen 整個重建、焦點掉到 body；背景重繪一律走受保護版本。
      renderLiveDataUpdate();
    } else {
      alertSyncPending = true;
    }
  } catch (error) {
    if (!isCurrentAuthScope(scope)) return;
    if (error.outcomeUnknown || error.noReplay) {
      alertSyncPending = false;
      window.clearTimeout(alertSyncTimer);
      if (error.canonical) priceAlertsState.rev = Number(error.canonical.rev);
      showToast(error.message);
      return;
    }
    if (error?.status === 409) {
      await loadAlertsFromServer();
      showToast("到價提醒已在其他視窗更新，已同步最新版——剛剛的變更請再操作一次");
      return;
    }
    if (error?.status === 422) {
      await loadAlertsFromServer();
      showToast(error.message || "到價提醒超過上限，已還原伺服器版本");
      return;
    }
    if (!handleAuthRequired(error)) showToast(`到價提醒儲存失敗：${error.message}`);
  } finally {
    if (runId === alertSyncRunId) {
      alertSyncInFlight = false;
      if (alertSyncPending && authState.user && !alertWrite.pending) {
        alertSyncPending = false;
        window.clearTimeout(alertSyncTimer);
        alertSyncTimer = window.setTimeout(syncAlertsToServer, 0);
      }
    }
  }
}

function alertsForCode(code) {
  const clean = String(code || "").trim();
  if (!clean) return [];
  return priceAlertsState.alerts.filter((alert) => alert.code === clean);
}

function addPriceAlert(code, op, price, { silent = false, note = "", cross = false } = {}) {
  const clean = String(code || "").trim();
  const value = Math.round(Number(price) * 100) / 100;
  if (!clean || !Number.isFinite(value) || value <= 0) {
    showToast("請輸入有效的目標價");
    return false;
  }
  if (!authState.user) {
    showToast("到價提醒需要登入（更多 → 帳號管理）");
    return false;
  }
  if (priceAlertsState.alerts.length >= MAX_PRICE_ALERTS) {
    showToast(`到價提醒最多 ${MAX_PRICE_ALERTS} 筆，請先刪除舊提醒`);
    return false;
  }
  priceAlertsState.alerts.push({
    id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`,
    code: clean,
    op: op === "<=" ? "<=" : ">=",
    price: value,
    note: String(note || "").slice(0, 60),
    active: true,
    createdAt: new Date(marketNow()).toISOString(),
    triggeredAt: "",
    ...(cross ? { cross: true } : {}),
  });
  scheduleAlertSync();
  if (!silent) showToast(`已設定 ${clean} 到價提醒`);
  // 設定提醒是要求通知權限最自然的時機：使用者剛剛才表達「這件事發生時要通知我」。
  // 不在開啟頁面時就問——那種時機瀏覽器會懲罰，使用者也搞不懂為什麼要問。
  void requestPriceAlertNotifications({ silent: true });
  return true;
}

function removePriceAlert(id) {
  alertMonitoring.delete(id);
  crossSamples.delete(id);
  expandedAlertHistory.delete(id);
  const before = priceAlertsState.alerts.length;
  crossSamples.delete(id);
  priceAlertsState.alerts = priceAlertsState.alerts.filter((alert) => alert.id !== id);
  if (priceAlertsState.alerts.length !== before) scheduleAlertSync();
}

// 觸價音效：短促兩聲上行（AudioContext 在使用者互動前可能被瀏覽器擋，失敗就只出 toast）。
function playAlertBeep() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return false;
    const ctx = new Ctx();
    const beep = (at, freq) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, ctx.currentTime + at);
      gain.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + at + 0.22);
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + at);
      osc.stop(ctx.currentTime + at + 0.25);
    };
    beep(0, 880);
    beep(0.28, 1174);
    window.setTimeout(() => ctx.close().catch(() => {}), 900);
    return true;
  } catch {
    return false;
  }
}

function alertDirection(alert) {
  if (alert.cross) return alert.op === "<=" ? "向下穿越" : "向上穿越";
  return alert.op === "<=" ? "跌到" : "漲到";
}


function alertHistory(alert) {
  const history = alert.history || [];
  if (!alert.triggeredAt || history[0]?.triggeredAt === alert.triggeredAt) return history;
  return [{ triggeredAt: alert.triggeredAt }, ...history].slice(0, 10);
}

function rearmAlert(id) {
  const alert = priceAlertsState.alerts.find(a => a.id === id);
  if (!authState.user || !alert || alert.active) return;
  const history = alertHistory(alert);
  if (history.length) alert.history = history;
  alert.active = true;
  alert.createdAt = new Date(marketNow()).toISOString();
  alert.triggeredAt = "";
  alertMonitoring.delete(id);
  crossSamples.delete(id);
  scheduleAlertSync();
  alertFilter = "waiting";
  render();
  document.querySelector('[data-alert-filter="waiting"]')?.focus({ preventScroll: true });
  showToast(alert.cross ? "已重新啟用，等待兩筆連續報價" : "已重新啟用，下一筆有效報價起判斷");
}

// 每次報價更新後跑：現價越過目標 → toast＋音效，標記已觸發（一次性，不重複吵）。
// priceStale（無即時成交、顯示昨收）的檔位跳過，避免用昨收誤觸發。
function checkPriceAlerts(eligibleCodes = null, { renderNow = true, trade = null, scope = null, failure = "" } = {}) {
  if (!priceAlertsState.alerts.length || networkOffline) { crossSamples.clear(); return 0; }
  const now = marketNow();
  const eligible = eligibleCodes
    ? new Set([...eligibleCodes].map((code) => normalizeStockCodeInput(code)).filter(Boolean))
    : null;
  const open = isTaiwanMarketSession(new Date(now));
  const source = trade ? "stream" : getSelectedSource();
  const byCode = trade ? null : new Map(stocks.map((stock) => [stock.code, stock]));
  let fired = 0;
  for (const alert of priceAlertsState.alerts) {
    if (!alert.active || alert.triggeredAt) continue;
    if (scope && !scope.has(alert.code)) continue;
    if (trade ? alert.code !== trade.code : brokerTape?.entries.has(alert.code)) continue;
    // 行情 loader 會傳入「本輪確實取得即時價」的代號；API 漏回某檔時不可沿用全域舊價誤觸。
    const stock = trade || byCode.get(alert.code);
    if (eligible && !eligible.has(normalizeStockCodeInput(alert.code))) {
      const reason = failure || (stock?.sourceKind === "daily-close" && !stock.quoteMissing
        ? "收盤價格" : Stock1Quotes.alertInputIssue(alert, stock, now) || "本輪無有效成交");
      observeAlert(alert, { now, open, reason });
      crossSamples.delete(alert.id);
      continue;
    }
    const prior = crossSamples.get(alert.id);
    const { sample, record } = Stock1Quotes.evaluateAlert({
      alert, stock, prior, now,
      selectedSource: getSelectedSource(), trade: Boolean(trade)
    });
    // 同一筆或倒序的穿越樣本不刷新最後有效判定。
    if (!sample || sample !== prior) {
      const reason = Stock1Quotes.alertInputIssue(alert, stock, now, Boolean(trade));
      observeAlert(alert, { now, open, source, reason, background: document.hidden,
        quoted: reason ? null : Stock1Risk.quoteStamp(stock.asOf).ms });
    }
    if (sample) crossSamples.set(alert.id, sample);
    else crossSamples.delete(alert.id);
    if (!record) continue;
    const { price } = record;
    alert.history = [record, ...alertHistory(alert)].slice(0, 10);
    alert.triggeredAt = record.triggeredAt;
    alert.active = false;
    fired += 1;
    // 除息日的下跌含除息缺口，加註提醒使用者別把息盤當崩盤（只加註、不抑制提醒）。
    const exDivNote = stock.dividend?.isToday ? `（今日除息 ${formatNumber(stock.dividend.cash)} 元，跌幅含除息缺口）` : "";
    const headline = `${stock.name || alert.code} ${alert.code} ${alert.cross ? alertDirection(alert) : "到價"}`;
    const detail = `觸發時現價 ${formatNumber(price)}（${alertDirection(alert)} ${formatNumber(alert.price)}）${exDivNote}`;
    showToast(`🔔 ${headline}：${detail}`, 8000);
    notifyPriceAlert(alert, `🔔 ${headline}`, detail);
  }
  if (fired) {
    playAlertBeep();
    scheduleAlertSync({ userInitiated: false });
    if (renderNow) render();
  }
  return fired;
}

// ===== 背景到價監看 =====
// 前景的到價判斷搭在 10 秒行情輪詢（refreshLiveData）上，而那條路第一行就是
// `if (document.hidden) return`——分頁切走、視窗最小化就完全不判斷了。
// 但「整天盯著這個分頁」正是使用者最不想做的事，所以補一條背景路徑：
//   • 只抓「有等待中提醒」的那幾檔報價，不是整個市場（沒有提醒就完全不連網）。
//   • 只在台股盤中跑，且最快 30 秒一輪——瀏覽器對隱藏分頁的計時器本來就會節流到
//     大約每分鐘一次，這裡明講「背景就是低頻」，不假裝即時。
//   • 到價判斷完全重用 checkPriceAlerts＋eligibleAlertQuoteCodes，
//     新鮮度門檻與前景一模一樣，不會因為走背景就放寬成用昨收誤觸發。
// 桌面通知仍需要使用者授權；沒授權時背景判斷照跑（回到前景會看到已觸發狀態），只是不會跳通知。
const BACKGROUND_ALERT_MIN_INTERVAL_MS = 30 * 1000;
let backgroundAlertInFlight = false;
let backgroundAlertLastRunAt = 0;

function notificationsSupported() {
  // 動態判斷而非模組載入時取值：jsdom 沒有 Notification，測試要能事後注入假物件。
  return typeof window.Notification === "function";
}

function priceAlertNotificationPermission() {
  if (!notificationsSupported()) return "unsupported";
  return String(window.Notification.permission || "default");
}

async function requestPriceAlertNotifications({ silent = false } = {}) {
  if (!notificationsSupported()) {
    if (!silent) showToast("這個瀏覽器不支援桌面通知，到價提醒只會在頁面內顯示");
    return "unsupported";
  }
  const current = priceAlertNotificationPermission();
  // 已拒絕就不要再問——瀏覽器會直接忽略，重複呼叫只是讓使用者以為按了沒反應。
  if (current !== "default") return current;
  try {
    const result = String(await window.Notification.requestPermission());
    if (!silent) {
      showToast(result === "granted"
        ? "已開啟桌面通知：分頁切走時到價也會通知你"
        : "沒有取得通知權限，到價提醒只會在頁面內顯示");
    }
    return result;
  } catch {
    return priceAlertNotificationPermission();
  }
}

function notifyPriceAlert(alert, title, body, { test = false } = {}) {
  if (priceAlertNotificationPermission() !== "granted") return false;
  // 使用者正在看這個畫面時，toast＋音效就夠了；再跳一個系統通知只是重複吵人。
  // hasFocus() 一起看，是為了涵蓋「分頁沒隱藏、但視窗被別的視窗蓋住」的情況。
  if (!test && !document.hidden && document.hasFocus?.() !== false) return false;
  try {
    // tag 用 alert id：同一筆提醒重複觸發會取代舊通知，不同筆則各自顯示，不會被併成一則。
    const notification = new window.Notification(title, {
      body,
      tag: `stock1-alert-${alert?.id || "unknown"}`,
      icon: "/icon.svg",
    });
    notification.onclick = () => {
      window.focus();
      notification.close();
    };
    return true;
  } catch {
    return false;
  }
}

function pendingAlertCodes() {
  return [...new Set(priceAlertsState.alerts
    .filter((alert) => alert.active && !alert.triggeredAt)
    .map((alert) => normalizeStockCodeInput(alert.code))
    .filter(Boolean))];
}

async function refreshBackgroundPriceAlerts() {
  if (!document.hidden) return; // 前景由 refreshLiveData 那條負責，不要兩邊各打一次
  if (backgroundAlertInFlight) return;
  if (getSelectedSource() !== "official") return;
  const codes = pendingAlertCodes();
  if (!codes.length) return; // 沒有等待中的提醒 → 一個 request 都不發
  const scope = captureAuthScope();
  const startedAt = Date.now();
  if (startedAt - backgroundAlertLastRunAt < BACKGROUND_ALERT_MIN_INTERVAL_MS) return;
  backgroundAlertInFlight = true;
  backgroundAlertLastRunAt = startedAt;
  try {
    await ensureMarketSessionStatus();
    // 等日曆的期間頁面可能已被切回前景；重驗後再決定要不要繼續。
    if (!isCurrentAuthScope(scope) || !document.hidden || getSelectedSource() !== "official") return;
    if (!isTaiwanMarketSession()) return; // 夜盤個股不動，沒有判斷的意義
    const batch = codes.slice(0, 100); // 後端單次上限 100 檔
    const payload = await fetchApi(`/api/quotes?codes=${encodeURIComponent(batch.join(","))}&${getSourceQuery()}`);
    if (!isCurrentAuthScope(scope) || !document.hidden || getSelectedSource() !== "official") return;
    if (!payload?.ok || !Array.isArray(payload.quotes)) { crossSamples.clear(); pauseMonitoring("背景查詢失敗"); return; }
    const byCode = new Map(stocks.map((stock) => [stock.code, stock]));
    payload.quotes.forEach((quote) => {
      const existing = byCode.get(quote.code);
      if (existing) mergeOfficialQuote(existing, quote);
      else upsertStockFromQuote(quote);
    });
    markMissingQuotes(batch, payload.quotes, byCode);
    // 刻意不動 dataState：這是「只抓幾檔」的部分更新，寫進去會讓資料可信度面板
    // 把幾檔講成整個市場的即時檔數，也會讓「最後更新時間」蓋掉真正的全市場時間。
    checkPriceAlerts(eligibleAlertQuoteCodes(payload.quotes), { renderNow: false });
  } catch {
    if (isCurrentAuthScope(scope) && document.hidden && getSelectedSource() === "official") { crossSamples.clear(); pauseMonitoring("背景查詢失敗"); }
    // 背景失敗保持安靜：使用者看不到這個分頁，跳 toast 沒有意義；
    // 回到前景時 refreshLiveData 會用同一套門檻重新判斷一次。
  } finally {
    backgroundAlertInFlight = false;
  }
}

// ===== 持股損益（完整交易紀錄）=====
// 紀錄與設定存伺服器（每人一份）；損益引擎在後端（加權平均法），前端只把
// 持股跟即時報價配對算未實現損益。任何寫入都走 PUT 整包同步，伺服器擋「賣超」。
const tradePlanWrite = { pending: null };
const tradesWrite = { pending: null };
let pendingTradeAddition = null;
const tradePlansState = { plans: [], rev: 0, loaded: false, saving: false, requestSeq: 0, editorSeq: 0, editor: null, base: null, linkEvidence: {} };
const tradePlanDrafts = new Map(); // 僅頁面記憶體，按帳號隔離；重新登入同帳號可取回未送出的草稿。
let detailTradePlanContext = null;
const TRADE_PLAN_FORM_FIELDS = ['code','exchange','strategy','status','entryPrice','stopPrice','targetPrice','quantity','expiresOn','entryLow','entryHigh','riskBudgetCash','invalidationReason','reason'];
const TRADE_PLAN_NUMBER_FIELDS = ['entryPrice','stopPrice','targetPrice','quantity','entryLow','entryHigh','riskBudgetCash'];
function tradePlanDelta(before, after) {
  const delta=Object.fromEntries(TRADE_PLAN_FORM_FIELDS.filter(key=>JSON.stringify(before[key])!==JSON.stringify(after[key])).map(key=>[key,after[key]]));
  if(JSON.stringify(before.review)!==JSON.stringify(after.review)) delta.review=after.review===null?null:Object.fromEntries(['decision','reason'].filter(key=>before.review?.[key]!==after.review?.[key]).map(key=>[key,after.review[key]]));
  if(JSON.stringify(before.tradeLinks || [])!==JSON.stringify(after.tradeLinks || [])) delta.linkChanges={
    remove:(before.tradeLinks || []).filter(link=>!(after.tradeLinks || []).some(item=>item.tradeId===link.tradeId)).map(link=>link.tradeId),
    upsert:(after.tradeLinks || []).filter(link=>JSON.stringify(link)!==JSON.stringify((before.tradeLinks || []).find(item=>item.tradeId===link.tradeId))) };
  return delta;
}
function applyTradePlanDelta(plan, changes) {
  const {linkChanges,review,...flat}=changes, next={...plan,...flat};
  if(Object.hasOwn(changes,'review')) next.review=review===null?null:{...(plan.review || {}),...review};
  if(linkChanges) next.tradeLinks=[...(plan.tradeLinks || []).filter(link=>!linkChanges.remove.includes(link.tradeId)&&!linkChanges.upsert.some(item=>item.tradeId===link.tradeId)),...linkChanges.upsert];
  return next;
}
// 確認的是原送出 delta 的結果；metadata 的 canonical 形狀含 server 衍生證據。
function tradePlanIntentMatches(plan, changes) {
  if (!plan) return false;
  const links = plan.tradeLinks || [];
  const hasLink = expected => links.some(link => link.tradeId === expected.tradeId && link.allocatedShares === expected.allocatedShares);
  return Object.entries(changes).every(([key, value]) => {
    if (key === 'linkChanges') {
      return value.remove.every(id => !links.some(link => link.tradeId === id)) && value.upsert.every(hasLink);
    }
    if (key === 'tradeLinks') return value.length === links.length && value.every(hasLink);
    if (key === 'review') {
      if (value === null) return plan.review == null;
      return plan.review && ['decision', 'reason'].every(field => !Object.hasOwn(value, field) || plan.review[field] === value[field]);
    }
    return JSON.stringify(plan[key]) === JSON.stringify(value);
  });
}
function formatTradePlanTime(value) {
  return formatPortfolioRiskTime(String(value || '').replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3'));
}
function tradePlanSourceLabel(value) { return ({manual:'手填',estimated:'估算',broker:'券商',legacy:'舊資料'})[value] || '未知'; }
function tradePlanBrokerLabel(value) { return !value || ['default','unknown','legacy-unknown'].includes(value)?'尚未確認券商帳號':value; }
function tradePlanTradeLabel(record) { return record?`${formatTradePlanTime(record.date)} ${record.side==='buy'?'買入':'賣出'} × ${record.price}`:'尚未核對來源'; }
function renderTradePlanLinkChoices() {
  const form=document.getElementById('tradePlanForm'),plan=tradePlansState.editor;if(!form || !plan)return;
  const select=form.elements.linkTradeId,selected=select.value;
  select.innerHTML='<option value="">選擇已登錄成交</option>'+tradesState.records.filter(record=>record.code===plan.code&&record.market===plan.exchange&&['buy','sell'].includes(record.side)).map(record=>`<option value="${escapeHtml(record.id)}">${escapeHtml(formatTradePlanTime(record.date))} ${record.side==='buy'?'買入':'賣出'} ${escapeHtml(String(record.shares))} 股 × ${escapeHtml(String(record.price))} · ${escapeHtml(tradePlanBrokerLabel(record.brokerAccountId))}</option>`).join('');
  select.value=selected;
  document.getElementById('tradePlanLinkDraft').innerHTML=(plan.tradeLinks || []).map(link=>`<p>${escapeHtml(tradePlanTradeLabel(link.snapshot || tradesState.records.find(record=>record.id===link.tradeId)))} · ${escapeHtml(String(link.allocatedShares))} 股 <button type="button" class="watch-secondary-action" data-trade-link-remove="${escapeHtml(link.tradeId)}">解除關聯</button></p>`).join('');
}
function renderTradePlanReviewEvidence(plan) {
  const e=tradePlansState.linkEvidence?.[plan.planId];
  const money=value=>value==null?'未知':`${value<0?'−':''}${formatNumber(Math.abs(value),2)} 元`;
  const intent=item=>`進場 ${escapeHtml(String(item?.entryPrice ?? '未設定'))} · 停損 ${escapeHtml(String(item?.stopPrice ?? '未設定'))} · ${escapeHtml(String(item?.quantity ?? '未設定'))} 股<p>目標 ${escapeHtml(String(item?.targetPrice ?? '未設定'))} · 有效期 ${escapeHtml(item?.expiresOn?.replaceAll('-','/') || '未設定')}</p><p>${escapeHtml(item?.invalidationReason || '')}</p><p>${escapeHtml(item?.reason || '')}</p>`;
  const statuses={valid:'有效關聯','source-changed':'来源成交已修正，關聯失效','source-deleted':'來源成交已刪除，關聯失效'};
  return `<details class="trade-plan-comparison"><summary>原始計畫、目前計畫與實際成交對照</summary>
    <div class="trade-plan-compare-grid"><section><h3>原始計畫</h3>${intent(plan.initial?.intent)}</section><section><h3>目前計畫</h3>${intent(plan)}${plan.revisions?.length?`<details><summary>歷次經濟意圖修改</summary>${plan.revisions.map(rev=>`<p>#${rev.revision} · ${escapeHtml(formatTradePlanTime(rev.recordedAt))}</p>${intent(rev.intent)}`).join('')}</details>`:''}</section><section><h3>實際成交／費稅</h3><p>已關聯買入 ${e?.buyShares ?? '未知'} 股／賣出 ${e?.sellShares ?? '未知'} 股</p><p>買入支出 ${money(e?.buyCash)} · 賣出收入 ${money(e?.sellCash)}</p><p>已關聯現金差額 ${money(e?.cashDifference)}</p></section></div>
    <p>名詞：${glossLink('達標率','達標與淨獲利')} · ${glossLink('淨獲利','達標與淨獲利')} · ${glossLink('R','事後 netR')} · ${glossLink('成本','成本敏感度')} · ${glossLink('基準','比較基準')} · ${glossLink('coverage','資料覆蓋')}</p><p>完整計畫報酬與 netR：未知。現金差額不等於完整損益；部分／未平倉、失效關聯、公司行動及股利應收／實收覆蓋不足，不能當成帳戶報酬。</p>
    <p>按實際買入分配與首次啟用停損的原始價差風險：${money(e?.originalRiskCash)}。僅按帳本輸入的成交時間比較本機首次啟用時間，未經交易所獨立驗證；未含退出費稅／跳空，非完整最大損失。日期只有日的歷史成交，不猜秒數先後。</p>
    <p>${e?.reasons?.includes('broker-account-unconfirmed')?'尚未確認券商帳號，不能據此確認成交都來自同一券商帳戶。':''}</p>
    ${(e?.links || []).map(link=>`<p>${escapeHtml(statuses[link.status] || '尚未核對')} · ${escapeHtml(formatTradePlanTime(link.snapshot.date))} ${link.snapshot.timePrecision==='date-only'?'（僅日期）':'（帳本輸入時間）'} · ${link.snapshot.side==='buy'?'買入':'賣出'} ${escapeHtml(String(link.allocatedShares))} 股 × ${escapeHtml(String(link.snapshot.price))}<br>原成交費用 ${money(link.snapshot.fee)}（${tradePlanSourceLabel(link.snapshot.feeSource)}）／稅 ${money(link.snapshot.tax)}（${tradePlanSourceLabel(link.snapshot.taxSource)}）；按分配股數比例分攤，不另估稅或費率。</p>`).join('')}
    <details><summary>關聯與檢討修改紀錄（${plan.metadataRevisions?.length || 0} 次）</summary>${(plan.metadataRevisions || []).map(rev=>`<p>#${rev.revision} · ${escapeHtml(formatTradePlanTime(rev.recordedAt))} · ${escapeHtml(rev.review?.reason || '調整成交關聯')} · ${(rev.tradeLinks || []).map(link=>`${escapeHtml(link.tradeId)} ${escapeHtml(String(link.allocatedShares))} 股`).join('、') || '無關聯'}</p>`).join('')}</details>
  </details>`;
}
document.addEventListener('click',event=>{
  const button=event.target.closest('[data-trade-link-add],[data-trade-link-remove]');if(!button||!tradePlansState.editor||tradePlansState.saving)return;
  rememberTradePlanDraft();const plan=tradePlansState.editor,form=document.getElementById('tradePlanForm');
  if(button.hasAttribute('data-trade-link-remove'))plan.tradeLinks=(plan.tradeLinks || []).filter(link=>link.tradeId!==button.dataset.tradeLinkRemove);
  else {
    const tradeId=form.elements.linkTradeId.value,allocatedShares=Number(form.elements.linkShares.value);
    if(!tradeId||!Number.isSafeInteger(allocatedShares)||allocatedShares<=0){document.getElementById('tradePlanError').textContent='請選成交並填正整數股數';return;}
    plan.tradeLinks=[...(plan.tradeLinks || []).filter(link=>link.tradeId!==tradeId),{tradeId,allocatedShares}];
  }
  tradePlansState.editorSeq+=1;rememberTradePlanDraft();renderTradePlanLinkChoices();
});
function tradePlanFromDisplayedPick(pick, strategy, publication) {
  const exchange = ({tse:'TWSE',otc:'TPEx'})[pick?.exchange] || pick?.exchange || 'TWSE';
  const scenario = pick?.scenario?.key || pick?.group || null;
  const matches = (publication?.signals || []).filter(signal => signal.code === pick?.code && signal.exchange === exchange
    && (signal.scenario?.key || signal.group || null) === scenario);
  const saved = publication?.captureId && matches.length === 1 && matches[0].signalId ? matches[0] : null;
  return { planId: crypto.randomUUID(), code: pick?.code || '', exchange, strategy, scenario,
    signalId: saved?.signalId || null, sourceCaptureId: saved ? publication.captureId : null, status:'draft',
    entryPrice: positivePriceOrNull(pick?.plan?.entry ?? pick?.price), stopPrice: positivePriceOrNull(pick?.plan?.structuralStop),
    targetPrice: positivePriceOrNull(pick?.plan?.target), quantity:null, expiresOn:null, entryLow:null, entryHigh:null,
    riskBudgetCash:null, invalidationReason:'', reason:'' };
}
// 卡片保留當時顯示身份；重新發布或無法精確配對時，只建立手動隔日計畫。
function overnightPickAttributes(pick, group) {
  return `data-overnight-code="${escapeHtml(pick.code)}" data-overnight-group="${escapeHtml(group)}" data-overnight-exchange="${escapeHtml(pick.exchange || '')}" data-overnight-capture="${escapeHtml(overnightState.publication?.captureId || '')}"`;
}
function rememberTradePlanDraft() {
  const form = document.getElementById('tradePlanForm');
  if (!authState.user || !tradePlansState.editor || !form || form.hidden) return;
  const draft = { ...tradePlansState.editor };
  for (const key of TRADE_PLAN_FORM_FIELDS) {
    const input = form.elements.namedItem(key);
    if (!input) continue;
    draft[key] = TRADE_PLAN_NUMBER_FIELDS.includes(key) ? input.value === '' ? null : Number(input.value) : key === 'expiresOn' ? input.value || null : input.value;
  }
  const decision=form.elements.reviewDecision?.value || '';
  const reviewReason=form.elements.reviewReason.value;
  draft.review=decision||reviewReason?{...(draft.review || {}),decision,reason:reviewReason}:null;
  tradePlansState.editor = draft;
  if (tradePlansState.base && JSON.stringify(draft) === JSON.stringify(tradePlansState.base)) { tradePlanDrafts.delete(authState.user.id); return; }
  tradePlanDrafts.set(authState.user.id, { editor: draft, base: tradePlansState.base });
}
function closeTradePlans() {
  rememberTradePlanDraft();
  tradePlansState.editorSeq += 1;
  closeDialogLayer(document.getElementById('tradePlanModal'));
}
function resetTradePlansForAccount() {
  rememberTradePlanDraft();
  const modal = document.getElementById('tradePlanModal');
  if (modal && !modal.hidden) closeDialogLayer(modal, {restoreFocus:false});
  tradePlansState.requestSeq += 1;
  tradePlansState.editorSeq += 1;
  Object.assign(tradePlansState,{plans:[],rev:0,loaded:false,saving:false,editor:null,base:null,linkEvidence:{}});
  document.getElementById('tradePlanList')?.replaceChildren();
  const form = document.getElementById('tradePlanForm');
  form?.reset(); if (form) form.hidden = true;
  form?.elements.linkTradeId?.replaceChildren();
  document.getElementById('tradePlanLinkDraft')?.replaceChildren();
  const evidence = document.getElementById('tradePlanEvidence'); if(evidence) evidence.replaceChildren();
}
function applyTradePlansPayload(payload) {
  tradePlansState.plans = Array.isArray(payload.plans) ? payload.plans : [];
  tradePlansState.linkEvidence = payload.linkEvidence || {};
  tradePlansState.rev = Number(payload.rev) || 0;
  tradePlansState.loaded = true;
  holdingsPlanRiskState.error = '';
  if (!document.getElementById('tradePlanModal')?.hidden) renderHoldingsPanel();
}
async function loadTradePlansFromServer() {
  if (!authState.user) return;
  const scope = captureAuthScope(), seq = ++tradePlansState.requestSeq;
  const payload = await fetchApi('/api/trade-plans');
  if (!isCurrentAuthScope(scope) || seq !== tradePlansState.requestSeq || Number(payload.rev) < tradePlansState.rev) return;
  applyTradePlansPayload(payload);
  return true;
}
function renderTradePlanList() {
  const list = document.getElementById('tradePlanList');
  const names = {draft:'草稿',active:'啟用',closed:'結案',cancelled:'取消'};
  list.innerHTML = tradePlansState.plans.length ? tradePlansState.plans.map(plan => `<button type="button" class="watch-secondary-action" data-trade-plan-edit="${escapeHtml(plan.planId)}"><strong>${escapeHtml(plan.code)} · ${plan.strategy === 'overnight' ? '隔日沖' : '波段'} · ${escapeHtml(names[plan.status] || plan.status)}</strong><span>有效停損 ${plan.stopPrice == null ? '未設定' : escapeHtml(String(plan.stopPrice))} · ${plan.revisions?.length || 0} 次修改</span></button>`).join('') : '<p>尚未保存計畫。草稿可留白，啟用時再確認價位、股數與有效期。</p>';
}
function renderTradePlanEditor() {
  const form = document.getElementById('tradePlanForm'), plan = tradePlansState.editor;
  form.hidden = !plan;
  if (!plan) return;
  const final = ['closed','cancelled'].includes(plan.status);
  for (const key of TRADE_PLAN_FORM_FIELDS) {
    const input = form.elements.namedItem(key);
    if (input.value !== String(plan[key] ?? '')) input.value = plan[key] ?? '';
    input.disabled = final || Boolean(tradePlansState.base && ['code','exchange','strategy'].includes(key)) || Boolean(plan.signalId && ['code','exchange','strategy'].includes(key));
  }
  for(const option of form.elements.status.options) option.disabled = tradePlansState.base?.status === 'active' && option.value === 'draft';
  form.elements.reviewDecision.value=plan.review?.decision || '';
  form.elements.reviewReason.value=plan.review?.reason || '';
  form.querySelector('[type=submit]').disabled = tradePlansState.saving;
  renderTradePlanLinkChoices();
  document.getElementById('tradePlanError').textContent = '';
  const evidence = document.getElementById('tradePlanEvidence');
  const activation = plan.activation;
  evidence.innerHTML = `<p>${plan.signalId ? '已連結當時顯示的保存訊號；以下價位仍須由你確認保存。' : '手動計畫：未連結已保存訊號。到價提醒不代表停損意圖。'}</p>
    ${plan.provenance?.kind === 'imported' ? '<p>匯入計畫：歷史時間與訊號來源未驗證，無法確認事前真實性。</p>' : ''}
    ${plan.initial ? `<details><summary>原始草稿與修改紀錄</summary><p>首次保存 ${escapeHtml(formatTradePlanTime(plan.createdAt))} · 原始停損 ${escapeHtml(String(plan.initial.intent.stopPrice ?? '未設定'))}</p>
    <p>${activation ? `首次啟用停損 ${escapeHtml(String(activation.intent.stopPrice))} · 計畫價差風險 ${escapeHtml(String(activation.riskAmount))} 元（非實際成交 R 分母）` : '尚未建立首次啟用風險基準'}</p>
    ${(plan.revisions || []).map(rev=>`<p>#${rev.revision} · ${escapeHtml(formatTradePlanTime(rev.recordedAt))} · 停損 ${escapeHtml(String(rev.intent.stopPrice ?? '未設定'))} · ${escapeHtml(rev.intent.reason)}</p>`).join('')}</details>` : ''}${renderTradePlanReviewEvidence(plan)}`;
}
// 只刷新衍生比較區，不重建未送出的表單與原始證據；保留原生 details 與鍵盤位置。
function refreshTradePlanReviewEvidence() {
  const plan = tradePlansState.editor;
  const previous = document.querySelector('#tradePlanEvidence .trade-plan-comparison');
  if (!plan || !previous) return;
  const folds = [previous, ...previous.querySelectorAll('details')].map(node => node.open);
  const controls = 'summary,button,a,[tabindex]';
  const focusIndex = [...previous.querySelectorAll(controls)].indexOf(document.activeElement);
  const template = document.createElement('template');
  template.innerHTML = renderTradePlanReviewEvidence(plan);
  const replacement = template.content.firstElementChild;
  [replacement, ...replacement.querySelectorAll('details')].forEach((node, index) => { node.open = folds[index] || false; });
  previous.replaceWith(replacement);
  if (focusIndex >= 0) replacement.querySelectorAll(controls)[focusIndex]?.focus({preventScroll:true});
}
async function openTradePlans(trigger = document.activeElement, create = false) {
  if (!authState.user) { setLoginGateVisible(true, '登入後保存你的交易計畫'); return; }
  const scope = captureAuthScope();
  const editorSeq = ++tradePlansState.editorSeq;
  const modal = document.getElementById('tradePlanModal');
  const holdingPlanId = trigger?.dataset?.holdingPlanId;
  const fromHoldings = trigger?.matches?.('[data-holding-plans],[data-holding-plan-id]');
  openDialogLayer(modal, {trigger, initialFocus:'[data-trade-plan-close]', openerResolver: fromHoldings ? () =>
    holdingPlanId ? [...document.querySelectorAll('[data-holding-plan-id]')].find(button => button.dataset.holdingPlanId === holdingPlanId)
      : document.querySelector('[data-holding-plans]') : null});
  const savedDraft = tradePlanDrafts.get(authState.user.id);
  if (savedDraft) Object.assign(tradePlansState,savedDraft);
  else if(create) {
    const stock = getSelectedStock();
    tradePlansState.editor = detailTradePlanContext?.code === state.selectedCode ? {...detailTradePlanContext,planId:crypto.randomUUID()} : tradePlanFromDisplayedPick(stock,'swing',null);
    tradePlansState.base = null;
  } else { tradePlansState.editor=null; tradePlansState.base=null; }
  renderTradePlanEditor(); renderTradePlanList();
  const openedEditorId = tradePlansState.editor?.planId;
  try {
    const applied = await loadTradePlansFromServer();
    if (applied && isCurrentAuthScope(scope) && !modal.hidden && openedEditorId === tradePlansState.editor?.planId) {
      const focus = captureLiveFocus();
      renderTradePlanList(); renderTradePlanLinkChoices(); refreshTradePlanReviewEvidence();
      restoreLiveFocus(focus);
    }
  }
  catch(error) { if(isCurrentAuthScope(scope) && editorSeq === tradePlansState.editorSeq && !handleAuthRequired(error)) document.getElementById('tradePlanError').textContent=error.message; }
}
async function putTradePlanIntent(operation) {
  operation = JSON.parse(JSON.stringify(operation));
  const scope = captureAuthScope();
  const build = () => {
    const found = tradePlansState.plans.find(plan=>plan.planId===operation.planId);
    if (!operation.isNew && !found) throw new Error('計畫已不存在，請保留草稿並重新確認');
    if (operation.isNew && found) {
      const equal=tradePlanIntentMatches(found, operation.changes);
      if(!equal) throw new Error('此計畫 ID 已存在不同內容，請重新確認');
      return tradePlansState.plans;
    }
    return operation.isNew ? [...tradePlansState.plans,operation.changes] : tradePlansState.plans.map(plan=>plan.planId===operation.planId?applyTradePlanDelta(plan,operation.changes):plan);
  };
  for(let attempt=0;attempt<2;attempt+=1) {
    try {
      // 背景 GET 可能已載入原提交；先解決 pending，不能先用新草稿觸發同 ID 衝突。
      const body = tradePlanWrite.pending?.body || {schemaVersion:1,rev:tradePlansState.rev,plans:build()};
      const payload=await putConfirmedResource('/api/trade-plans',body,tradePlanWrite,
        latest => tradePlanIntentMatches(latest.plans?.find(plan=>plan.planId===operation.planId), operation.changes),
        JSON.stringify(operation));
      if(!isCurrentAuthScope(scope))throw authScopeChangedError();
      tradePlansState.requestSeq+=1; applyTradePlansPayload(payload); return;
    } catch(error) {
      if(isCurrentAuthScope(scope) && error.canonical) applyTradePlansPayload(error.canonical);
      if(error.status!==409 || error.noReplay || attempt || !isCurrentAuthScope(scope))throw error;
      const latest=await fetchApi('/api/trade-plans');
      if(!isCurrentAuthScope(scope))throw authScopeChangedError();
      applyTradePlansPayload(latest);
    }
  }
}
async function submitTradePlan(event) {
  event.preventDefault(); if(tradePlansState.saving || !authState.user) return;
  rememberTradePlanDraft();
  const scope=captureAuthScope(), draft={...tradePlansState.editor}, base=tradePlansState.base;
  const editorSeq=tradePlansState.editorSeq;
  const changes=base ? tradePlanDelta(base,draft) : draft;
  tradePlansState.saving=true;
  const button=document.querySelector('#tradePlanForm [type=submit]');button.disabled=true;
  try {
    // 最初載入失敗時不能以空清單覆蓋既有計畫。
    if(!tradePlansState.loaded) await loadTradePlansFromServer();
    if(!isCurrentAuthScope(scope))throw authScopeChangedError();
    await putTradePlanIntent({planId:draft.planId,isNew:!base,changes});
    if(!isCurrentAuthScope(scope))return;
    const canonical=tradePlansState.plans.find(plan=>plan.planId===draft.planId);
    let hasUnsentChanges=editorSeq!==tradePlansState.editorSeq;
    if(editorSeq===tradePlansState.editorSeq){
      tradePlanDrafts.delete(authState.user.id);
      tradePlansState.editor=canonical;tradePlansState.base=canonical;
    }else if(tradePlansState.editor?.planId===draft.planId){
      // 409 可能合併其他分頁的新欄位。只重放送出後新增的編輯，不能把舊表單
      // 整包掛到新 base，否則下次保存會將未碰過的舊值當成使用者修改。
      rememberTradePlanDraft();
      const laterChanges=tradePlanDelta(draft,tradePlansState.editor);
      hasUnsentChanges=Object.keys(laterChanges).length>0;
      tradePlansState.base=canonical;
      tradePlansState.editor=hasUnsentChanges?applyTradePlanDelta(canonical,laterChanges):canonical;
      renderTradePlanEditor();
      rememberTradePlanDraft();
    }
    showToast(hasUnsentChanges ? '送出的版本已保存，後續修改尚未保存' : '交易計畫已保存，原始意圖與首次啟用基準均保留',undefined,'trade-plan-saved');
    renderTradePlanList();
  }catch(error){
    if(!isCurrentAuthScope(scope))return;
    if (error.previousConfirmed && tradePlansState.editor?.planId === draft.planId) {
      const canonical = error.canonical.plans.find(plan => plan.planId === draft.planId);
      const sent = error.previousBody.plans.find(plan => plan.planId === draft.planId);
      if (canonical && sent) {
        rememberTradePlanDraft();
        const laterChanges = tradePlanDelta(sent, tradePlansState.editor);
        tradePlansState.base = canonical;
        tradePlansState.editor = applyTradePlanDelta(canonical, laterChanges);
        renderTradePlanEditor();
        rememberTradePlanDraft();
      }
    }
    if(!handleAuthRequired(error) && (editorSeq===tradePlansState.editorSeq || ((error.outcomeUnknown || error.previousConfirmed) && tradePlansState.editor?.planId===draft.planId))){
      const message=document.getElementById('tradePlanError');message.textContent=error.message;message.focus();
    }
  }finally{if(isCurrentAuthScope(scope)){tradePlansState.saving=false;button.disabled=false;}}
  if(isCurrentAuthScope(scope) && editorSeq===tradePlansState.editorSeq && tradePlansState.base===tradePlansState.editor)renderTradePlanEditor();
}
document.getElementById('tradePlanForm')?.addEventListener('submit',submitTradePlan);
document.getElementById('tradePlanForm')?.addEventListener('input',()=>{tradePlansState.editorSeq+=1;rememberTradePlanDraft();});
document.addEventListener('click',event=>{
  if(event.target.id==='tradePlanModal'){closeTradePlans();return;}
  const button=event.target.closest('[data-trade-plan-open],[data-trade-plan-new],[data-trade-plan-close],[data-trade-plan-edit]');
  if(!button)return;
  if(button.hasAttribute('data-trade-plan-open')){void openTradePlans(button,button.dataset.tradePlanOpen==='create');return;}
  if(button.hasAttribute('data-trade-plan-close')){closeTradePlans();return;}
  if(tradePlansState.saving)return;
  tradePlansState.editorSeq+=1;
  if(button.hasAttribute('data-trade-plan-new')){
    tradePlansState.editor=tradePlanFromDisplayedPick({code:'',exchange:'TWSE'},'swing',null);tradePlansState.base=null;
  }else{
    const plan=tradePlansState.plans.find(item=>item.planId===button.dataset.tradePlanEdit);
    tradePlansState.editor=plan?JSON.parse(JSON.stringify(plan)):null;tradePlansState.base=plan || null;
  }
  renderTradePlanEditor();rememberTradePlanDraft();
});

const tradesState = {
  schemaVersion: 2,
  settings: { feeDiscount: 0.6, minFee: 20 },
  records: [],
  quarantinedRecords: [],
  portfolio: null,
  scorecard: null, // 我的成績單（伺服器從帳本算好）
  settlement: null, // T+2 交割款
  loaded: false,
  rev: 0, // 蓋寫防護版本號
  mutating: false, // 同一時間只允許一個帳本寫入，避免連點被 rev 重放成兩筆
};
let tradesMutationVersion = 0;
let tradesLoadSeq = 0;
let tradesHistoryLimit = 40;
let tradesEditingId = "";
const tradeFormDrafts = new Map();

function tradeFormDraftKey(editingId = tradesEditingId) {
  return JSON.stringify([String(authState.user?.id || ''), editingId]);
}

function captureTradeFormDraft(form) {
  const draft = {
    key: tradeFormDraftKey(form.dataset.editingId || ''), scope: captureAuthScope(),
    values: [...form.elements].filter(n => n.name).map(n => ({name:n.name, value:n.value,
      checked: ['checkbox','radio'].includes(n.type) ? n.checked : null})),
    expanded: [...form.querySelectorAll('details')].map(n => n.open), error: null,
  };
  tradeFormDrafts.set(draft.key, draft);
  return draft;
}

function settleTradeFormDraft(draft, error = null) {
  if (!draft || !isCurrentAuthScope(draft.scope) || tradeFormDrafts.get(draft.key) !== draft) return;
  if (!error) { tradeFormDrafts.delete(draft.key); return; }
  const message = String(error.message || '儲存失敗');
  const oversell = message.match(/賣出\s*(?:[A-Z0-9]{4,6}(?:\s*[,，]\s*|\s+))?([\d,]+)\s*股.*庫存只有\s*([\d,]+)\s*股/);
  draft.error = { field: oversell ? 'shares' : '',
    summary: error.outcomeUnknown ? message : oversell ? `未儲存：可賣 ${oversell[2]} 股，輸入 ${oversell[1]} 股` : `未儲存：${message}`,
    detail: oversell ? message : '' };
}

function restoreTradeFormDraft(form, { focus = false } = {}) {
  const draft = tradeFormDrafts.get(tradeFormDraftKey(form?.dataset.editingId || ''));
  if (!form || !draft || !isCurrentAuthScope(draft.scope)) return;
  for (const saved of draft.values) {
    const field = form.elements[saved.name];
    if (!field) continue;
    field.value = saved.value;
    if (saved.checked !== null) field.checked = saved.checked;
  }
  form.querySelectorAll('details').forEach((n, i) => { n.open = draft.expanded[i] || false; });
  syncTradeFormControls(form);
  if (draft.error) {
    showTradeFormError(form, draft.error.field, draft.error.summary, { focus });
    const details = form.querySelector('[data-trade-error-detail]');
    details.hidden = !draft.error.detail;
    details.querySelector('p').textContent = draft.error.detail;
  }
}

// 每次輸入屬於當前表單的新草稿；舊回應只能清除自己送出的那一份。
for (const eventName of ['input', 'change']) document.addEventListener(eventName, event => {
  const form = event.target.closest('[data-trade-form]');
  if (form && authState.user) captureTradeFormDraft(form);
});
let tradeInstrumentProfileSeq = 0;
const tradeInstrumentProfileRequests = new WeakMap();

function compactTradeDate(value) {
  const compact = String(value || "").replace(/\D/g, "").slice(0, 8);
  return /^\d{8}$/.test(compact) ? compact : "";
}

function tradeDateInputValue(value) {
  const compact = compactTradeDate(value);
  return compact ? `${compact.slice(0, 4)}-${compact.slice(4, 6)}-${compact.slice(6, 8)}` : "";
}

function tradeDateOf(record) {
  return compactTradeDate(record?.tradeDate || record?.date);
}

function tradeFeeAmountOf(record) {
  const value = record?.feeAmountTwd ?? record?.fee;
  return value === null ? null : Number.isFinite(Number(value)) ? Number(value) : null;
}

function tradeTaxAmountOf(record) {
  const value = record?.taxAmountTwd ?? record?.tax;
  return value === null ? null : Number.isFinite(Number(value)) ? Number(value) : null;
}

function tradeInstrumentOf(record) {
  if (record?.instrumentType) return record.instrumentType;
  return record?.kind === "etf" ? "unknownEtf" : "stock";
}

function tradeInstrumentLabel(record) {
  const labels = {
    stock: "股票",
    equityEtf: "股票 ETF",
    unknownEtf: "舊 ETF",
    bondIndexEtf: "債券指數 ETF",
    leveragedInverseEtf: "槓桿／反向 ETF",
    activeEtf: "主動式 ETF",
    otherEtf: "期貨／多資產 ETF",
    etn: "ETN",
    other: "其他",
  };
  return labels[tradeInstrumentOf(record)] || "待確認";
}

function setTradeInstrumentProfileStatus(form, message, tone = "idle") {
  const status = form?.querySelector("[data-trade-product-status]");
  if (!status) return;
  status.textContent = message;
  status.dataset.tone = tone;
}

async function refreshTradeInstrumentProfile(form, { autoSelect = true } = {}) {
  if (!form) return;
  const code = normalizeStockCodeInput(form.elements.code?.value);
  if (!isValidSecurityCode(code)) {
    setTradeInstrumentProfileStatus(form, "輸入 4～6 碼證券代號後，會向官方商品主檔核對類型。", "idle");
    return;
  }
  const editingId = String(form.dataset.editingId || "");
  const editingRecord = editingId ? tradesState.records.find((record) => record.id === editingId) : null;
  if (editingRecord && normalizeStockCodeInput(editingRecord.code) === code) {
    const verified = editingRecord.instrumentSource === "official";
    setTradeInstrumentProfileStatus(
      form,
      verified
        ? `已保存的官方分類：${tradeInstrumentLabel(editingRecord)}；未更換代號時不重新改寫歷史分類。`
        : `這筆歷史分類仍待覆核；未更換代號時不會在背景重新分類。`,
      verified ? "official" : "review",
    );
    return;
  }

  const requestId = ++tradeInstrumentProfileSeq;
  const selectedAtStart = form.elements.instrumentType?.value || "stock";
  const userEditVersion = String(form.dataset.productUserEditVersion || "0");
  tradeInstrumentProfileRequests.set(form, requestId);
  setTradeInstrumentProfileStatus(form, `正在核對 ${code} 的官方商品分類…`, "loading");
  try {
    const payload = await fetchApi(`/api/instrument-profile?code=${encodeURIComponent(code)}`);
    if (tradeInstrumentProfileRequests.get(form) !== requestId) return;
    if (normalizeStockCodeInput(form.elements.code?.value) !== code) return;
    const profile = payload?.status === "official" ? payload.profile : null;
    if (!profile) {
      const select = form.elements.instrumentType;
      const userHasChanged = String(form.dataset.productUserEditVersion || "0") !== userEditVersion
        || (select?.value || "stock") !== selectedAtStart;
      if (autoSelect && select && !userHasChanged && [...select.options].some((option) => option.value === "other")) {
        select.value = "other";
        syncTradeFormControls(form);
      }
      setTradeInstrumentProfileStatus(
        form,
        payload?.dataQuality?.degraded
          ? "官方主檔目前不完整，暫不自動判定；儲存後會標記待覆核。"
          : "官方主檔尚未確認這個代號；仍可儲存，但會標記待覆核。",
        "review",
      );
      return;
    }
    const select = form.elements.instrumentType;
    const userHasChanged = String(form.dataset.productUserEditVersion || "0") !== userEditVersion
      || (select?.value || "stock") !== selectedAtStart;
    if (autoSelect && select && !userHasChanged && [...select.options].some((option) => option.value === profile.instrumentType)) {
      select.value = profile.instrumentType;
      syncTradeFormControls(form);
    }
    const marketBase = profile.market === "TPEx" ? "上櫃" : profile.market === "TWSE" ? "上市" : "市場待確認";
    const market = profile.membershipStatus === "notCurrent"
      ? `${marketBase}歷史主檔`
      : profile.membershipStatus === "unknown" ? `${marketBase}分類（現行狀態未確認）` : marketBase;
    const asOf = tradeDateInputValue(profile.instrumentAsOf).replaceAll("-", "/");
    setTradeInstrumentProfileStatus(
      form,
      `官方主檔：${tradeInstrumentLabel(profile)} · ${market}${asOf ? ` · 資料日 ${asOf}` : ""}；儲存時由後端再次核定。`,
      "official",
    );
  } catch {
    if (tradeInstrumentProfileRequests.get(form) !== requestId) return;
    setTradeInstrumentProfileStatus(form, "官方分類服務暫時無法連線；仍可儲存，後端會保守估算並標記待覆核。", "review");
  }
}

function tradeCostSourceLabel(source) {
  if (source === "broker") return "實";
  if (source === "manual") return "手填";
  if (source === "estimated") return "估";
  return "舊";
}

function tradeDayTradeOf(record) {
  if (record?.dayTrade && typeof record.dayTrade === "object") return record.dayTrade;
  return record?.kind === "dayTrade"
    ? { status: "legacyDeclared", matchedShares: 0, pairId: "" }
    : { status: "none", matchedShares: 0, pairId: "" };
}

function tradeExecutedTimeOf(record) {
  const match = /T(\d{2}:\d{2}(?::\d{2})?)/.exec(String(record?.executedAt || ""));
  return match ? match[1] : "";
}

function tradeActualAmountForEdit(record, amountKey, sourceKey) {
  if (!["broker", "manual"].includes(record?.[sourceKey])) return "";
  const amount = amountKey === "feeAmountTwd" ? tradeFeeAmountOf(record) : tradeTaxAmountOf(record);
  const value = Number(amount);
  return Number.isFinite(value) && value >= 0 ? String(value) : "";
}

function selectedTradeOption(actual, expected) {
  return actual === expected ? " selected" : "";
}

// 表單驗證錯誤以前只走 toast：手機上 toast 在表單下方、幾秒就消失，使用者不知道哪一格錯；
// 讀屏只聽到 polite 通知，焦點還停在送出鈕。改成表單內 role=alert 的錯誤列＋焦點移到出錯欄位
//（aria-invalid），toast 保留當補充。
function clearTradeFormError(form) {
  const box = form?.querySelector("[data-trade-form-error]");
  if (box) {
    box.textContent = "";
    box.hidden = true;
  }
  form?.querySelectorAll('[aria-invalid="true"]').forEach((field) => {
    field.removeAttribute("aria-invalid");
    field.removeAttribute("aria-describedby");
  });
}

function showTradeFormError(form, fieldName, message, { focus = true } = {}) {
  const box = form?.querySelector("[data-trade-form-error]");
  if (box) {
    box.id ||= "tradeFormError";
    box.textContent = message;
    box.hidden = false;
  }
  const field = fieldName && form?.elements ? form.elements[fieldName] : null;
  if (field && typeof field.focus === "function") {
    field.setAttribute("aria-invalid", "true");
    // 讀屏回到欄位時不只聽到「invalid」，還聽得到錯在哪。
    if (box) field.setAttribute("aria-describedby", box.id);
    if (focus) field.focus();
  }
  // 錯誤列本身是 role=alert：再 toast 一次讀屏會把同一句唸兩遍。只有沒有錯誤列的表單才退回 toast。
  if (!box) showToast(message);
}

function syncTradeFormControls(form, { focusDividend = false } = {}) {
  if (!form) return;
  const side = form.elements.side?.value || "buy";
  const instrumentType = form.elements.instrumentType?.value || "stock";
  const isDividend = side === "dividend";
  const isSell = side === "sell";
  const dividendField = form.querySelector("[data-trade-dividend-only]");
  const dividendInput = form.elements.receivedAmount;
  const productSelect = form.elements.instrumentType;
  const actuals = form.querySelector("[data-trade-actuals]");
  const dayTradeSelect = form.elements.dayTradeStatus;
  const matchedInput = form.elements.matchedShares;
  const feeInput = form.elements.feeAmountTwd;
  const taxInput = form.elements.taxAmountTwd;
  const sessionSelect = form.elements.session;
  const executedInput = form.elements.executedTime;

  if (dividendField) dividendField.hidden = !isDividend;
  if (dividendInput) {
    dividendInput.required = isDividend;
    dividendInput.disabled = !isDividend;
    if (!isDividend) dividendInput.value = "";
  }
  if (productSelect) productSelect.disabled = isDividend;
  if (actuals) {
    actuals.hidden = isDividend;
    if (isDividend) actuals.open = false;
  }
  if (feeInput) {
    feeInput.disabled = isDividend;
    if (isDividend) feeInput.value = "";
  }
  if (taxInput) {
    taxInput.disabled = !isSell;
    if (!isSell) taxInput.value = "";
  }
  if (sessionSelect) sessionSelect.disabled = isDividend;
  if (executedInput) executedInput.disabled = isDividend;

  const canConfirmDayTrade = isSell && instrumentType === "stock";
  if (dayTradeSelect) {
    dayTradeSelect.disabled = !canConfirmDayTrade;
    if (!canConfirmDayTrade) dayTradeSelect.value = "none";
  }
  const hasConfirmedDayTrade = canConfirmDayTrade && ["brokerConfirmed", "userConfirmed"].includes(dayTradeSelect?.value);
  if (matchedInput) {
    matchedInput.disabled = !hasConfirmedDayTrade;
    matchedInput.required = hasConfirmedDayTrade;
    if (!hasConfirmedDayTrade) matchedInput.value = "";
  }
  if (isDividend && focusDividend) dividendInput?.focus();
}

function isValidTradeDateInput(value, todayIso = getTaiwanClockParts().isoDate) {
  const text = String(value || "");
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1900 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year
    || parsed.getUTCMonth() !== month - 1
    || parsed.getUTCDate() !== day
  ) return false;
  return /^\d{4}-\d{2}-\d{2}$/.test(todayIso) && text <= todayIso;
}

// 現金股利權利以「除息日前一交易日收盤持有」為準：除息日賣出仍有權利，
// 除息日才買進則沒有。因此只重放 date < exDate 的紀錄，不能使用現在庫存。
//
// **配股／現增取得的股數同樣有領息權利**，所以 corporateAction 紀錄必須一起重放。
// 少了這一條，配過股的持股每年除息都少記：買 10,000 股、之後連兩年各配股 10%，
// 正確權利股數是 12,100（10000 → 11000 → 12100），漏算會停在 10,000——少 17.4%。
// 而除息日那顆快速鈕**只有當天出現**，按下去就把少掉的金額寫進帳本。
//
// 判準必須與後端 `sharesHeldBeforeExDate` 逐字一致（含兩次各自 Math.floor 而不是先加總再取整：
// 零股不足一股捨去是分開計算的）。這是同一條規則的第二份實作，走岔過一次了。
function dividendEntitlementShares(records, code, exDate) {
  const cleanCode = String(code || "").trim().toUpperCase();
  const cutoff = compactTradeDate(exDate);
  if (!cleanCode || !cutoff) return 0;
  let shares = 0;
  for (const record of Array.isArray(records) ? records : []) {
    if (String(record?.code || "").toUpperCase() !== cleanCode) continue;
    const recordDate = tradeDateOf(record);
    if (!recordDate || recordDate >= cutoff) continue;
    if (record.side === "buy") shares += Number(record.shares) || 0;
    else if (record.side === "sell") shares -= Number(record.shares) || 0;
    else if (record.side === "corporateAction") {
      shares += Math.floor(shares * (Number(record.stockRatio) || 0))
        + Math.floor(shares * (Number(record.subscriptionRatio) || 0));
    }
  }
  return Math.max(0, Math.round(shares));
}

function dividendEventMeta(stock) {
  const div = stock?.dividend;
  const exDate = compactTradeDate(div?.exDate);
  const exchange = stock?.exchange === "TPEx" ? "TPEx" : "TWSE";
  if (!stock?.code || !exDate) return null;
  return {
    eventId: `cash-dividend:${exchange}:${stock.code}:${exDate}`,
    recordId: `div:${exchange}:${stock.code}:${exDate}`,
    exDate,
    exchange,
  };
}

function hasDividendEventRecord(records, stock) {
  const event = dividendEventMeta(stock);
  if (!event) return false;
  return (Array.isArray(records) ? records : []).some((record) => (
    record?.side === "dividend"
    && String(record.code) === String(stock.code)
    && (
      record.eventId === event.eventId
      || record.id === event.recordId
      || compactTradeDate(record.exDate || tradeDateOf(record)) === event.exDate
    )
  ));
}

function beginTradeMutation() {
  if (tradesState.mutating) {
    showToast("上一筆帳本操作仍在儲存，請稍候");
    return false;
  }
  tradesState.mutating = true;
  tradesMutationVersion += 1;
  return captureAuthScope();
}

function finishTradeMutation(scope) {
  if (!isCurrentAuthScope(scope)) return;
  tradesState.mutating = false;
  const active = document.activeElement;
  const panelFocus = el.holdingsPanel?.contains(active) ? captureLiveFocus() : null;
  const summaryIdentity = panelFocus && active.matches('summary')
    ? [...active.parentElement.attributes].filter(a => a.name.startsWith('data-')).map(a => [a.name, a.value]) : [];
  const form = active?.closest?.('[data-trade-form]');
  const focusedName = form ? active.name : '';
  const formKey = form ? tradeFormDraftKey(form.dataset.editingId || '') : '';
  const mayFocusError = active === document.body || Boolean(form);
  if (panelFocus) active.blur();
  render();
  if (state.screen === 'watchlist' && state.watchList === 'hold') {
    const current = el.holdingsPanel?.querySelector('[data-trade-form]');
    restoreTradeFormDraft(current, { focus: mayFocusError });
    if (focusedName && current && tradeFormDraftKey(current.dataset.editingId || '') === formKey) current.elements[focusedName]?.focus();
    if (!form && panelFocus) {
      restoreLiveFocus(panelFocus);
      if (summaryIdentity.length) [...el.holdingsPanel.querySelectorAll('details')]
        .find(n => summaryIdentity.every(([key, value]) => n.getAttribute(key) === value))?.querySelector('summary')?.focus({preventScroll:true});
    }
  }
}

function applyTradesPayload(payload) {
  if (Number.isInteger(Number(payload.schemaVersion))) tradesState.schemaVersion = Number(payload.schemaVersion);
  if (payload.settings) tradesState.settings = payload.settings;
  tradesState.records = Array.isArray(payload.records) ? payload.records : [];
  tradesState.quarantinedRecords = Array.isArray(payload.quarantinedRecords) ? payload.quarantinedRecords : [];
  tradesState.portfolio = payload.portfolio || null;
  tradesState.scorecard = payload.scorecard || null;
  tradesState.settlement = payload.settlement || null;
  // 官方歸檔有、帳本沒登錄的除權／現增（伺服器比對後回傳）。漏記不只是顯示假虧損，
  // 之後想賣掉含配股的股數還會被賣超檢查擋下，所以要主動提示補登。
  tradesState.missingCorporateActions = Array.isArray(payload.missingCorporateActions)
    ? payload.missingCorporateActions
    : [];
  if (Number.isFinite(Number(payload.rev))) tradesState.rev = Number(payload.rev);
  tradesState.loaded = true;
}

async function loadTradesFromServer() {
  if (!authState.user) return;
  const scope = captureAuthScope();
  const requestSeq = ++tradesLoadSeq;
  const mutationVersion = tradesMutationVersion;
  try {
    const payload = await fetchApi("/api/trades");
    if (
      !isCurrentAuthScope(scope)
      || requestSeq !== tradesLoadSeq
      || mutationVersion !== tradesMutationVersion
      || Number(payload.rev || 0) < tradesState.rev
    ) return;
    applyTradesPayload(payload);
    render();
  } catch (error) {
    if (!isCurrentAuthScope(scope) || requestSeq !== tradesLoadSeq) return;
    if (!handleAuthRequired(error)) showToast(`持股資料同步失敗：${error.message}`);
  }
}

function tradeIntentValue(record, key) {
  const value = record?.[key];
  if (key === 'date' || key === 'tradeDate' || key === 'exDate') return compactTradeDate(value);
  return value;
}

function tradesIntentMatches(latest, next, baseline) {
  if (JSON.stringify(next.settings) !== JSON.stringify(baseline.settings)
    && !Object.entries(next.settings || {}).every(([key,value]) => latest.settings?.[key] === value)) return false;
  const derived = new Set(['instrumentSource', 'instrumentReviewReason', 'fee', 'tax', 'feeRuleId', 'taxRuleId', 'feeEstimated', 'taxEstimated']);
  for (const old of baseline.records) {
    if (!next.records.some(record => record.id === old.id) && latest.records?.some(record => record.id === old.id)) return false;
  }
  return next.records.every(record => {
    const before = baseline.records.find(old => old.id === record.id);
    const actual = latest.records?.find(item => item.id === record.id);
    if (JSON.stringify(record) === JSON.stringify(before)) return true;
    if (!actual) return false;
    // 清空實際費稅時，JSON 會省略來源欄位。另一分頁也可能推進 rev，
    // 因此還要確認這一筆已改回估算，不能只比對剩下的欄位。
    if (record.side === 'buy' || record.side === 'sell') {
      for (const key of ['feeSource', 'taxSource']) {
        if (['broker', 'manual'].includes(before?.[key]) && !Object.hasOwn(record, key) && actual[key] !== 'estimated') return false;
      }
    }
    return Object.keys(record).every(key => {
      if (derived.has(key) || (key.startsWith('fee') && record.feeSource === 'estimated') || (key.startsWith('tax') && record.taxSource === 'estimated')) return true;
      if (before && JSON.stringify(record[key]) === JSON.stringify(before[key])) return true;
      return JSON.stringify(tradeIntentValue(actual,key)) === JSON.stringify(tradeIntentValue(record,key));
    });
  });
}

async function putTrades(next, intentKey) {
  next = JSON.parse(JSON.stringify(next));
  const scope = captureAuthScope();
  const baseline = JSON.parse(JSON.stringify({ settings: tradesState.settings, records: tradesState.records }));
  let payload;
  try {
    payload = await putConfirmedResource('/api/trades', { schemaVersion: tradesState.schemaVersion || 2, ...next, rev: tradesState.rev }, tradesWrite,
      latest => tradesIntentMatches(latest, next, baseline), intentKey);
  } catch (error) {
    if (isCurrentAuthScope(scope) && error.canonical) applyTradesPayload(error.canonical);
    throw error;
  }
  if (!isCurrentAuthScope(scope)) throw authScopeChangedError();
  if (payload?.ok === false) throw new Error(payload.error || "儲存失敗");
  applyTradesPayload(payload);
  tradePlansState.linkEvidence={};
  if(tradePlansState.loaded) {
    try { await loadTradePlansFromServer(); if(isCurrentAuthScope(scope) && tradePlansState.editor) {
      const evidence=document.getElementById('tradePlanEvidence');if(evidence) evidence.innerHTML=renderTradePlanReviewEvidence(tradePlansState.editor);
      renderTradePlanLinkChoices();
    } } catch(error) { if(isCurrentAuthScope(scope) && !handleAuthRequired(error)) {
      document.getElementById('tradePlanEvidence')?.replaceChildren();showToast('帳本已保存，成交關聯尚未重新核對，請重新開啟計畫');
    } }
  }
}

// 蓋寫防護的重放：409（別的分頁改過）→ 先同步最新版，再把「這一次的操作」重放一次。
// 交易紀錄的操作都是「新增一筆／刪一筆／改設定」，天然可以在新狀態上重放。
async function putTradesWithRetry(buildNext, intentKey) {
  const scope = captureAuthScope();
  try {
    await putTrades(buildNext(), intentKey);
  } catch (error) {
    if (error?.status !== 409 || error.noReplay) throw error;
    if (!isCurrentAuthScope(scope)) throw authScopeChangedError();
    const latest = await fetchApi("/api/trades");
    if (!isCurrentAuthScope(scope)) throw authScopeChangedError();
    applyTradesPayload(latest);
    if (!isCurrentAuthScope(scope)) throw authScopeChangedError();
    await putTrades(buildNext(), intentKey); // 仍失敗就往外拋，交給呼叫端 toast
    if (!isCurrentAuthScope(scope)) throw authScopeChangedError();
    showToast("其他視窗剛更新過帳本，已自動同步並套用你這筆操作");
  }
}

async function addTradeRecord(fields, formDraft = null) {
  if (!authState.user) {
    showToast("記帳需要登入（更多 → 帳號管理）");
    return false;
  }
  const mutationScope = beginTradeMutation();
  if (!mutationScope) return false;
  const fingerprint = JSON.stringify(fields);
  const retained = pendingTradeAddition;
  const record = retained?.fingerprint === fingerprint ? retained.record : {
    id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`,
    createdAt: new Date().toISOString(),
    ...fields,
  };
  try {
    await putTradesWithRetry(() => ({ settings: tradesState.settings, records: tradesState.records.some(item => item.id === record.id) ? tradesState.records : [...tradesState.records, record] }), `add:${fingerprint}`);
    pendingTradeAddition = null;
    settleTradeFormDraft(formDraft);
    showToast(`已記一筆：${fields.side === "sell" ? "賣出" : fields.side === "dividend" ? "股利" : "買進"} ${fields.code}`);
    if (fields.side === "sell") {
      const { breaches } = evaluateDiscipline();
      if (breaches.length) showToast(`紀律提醒：${breaches[0].text}`, 9000);
    }
    return true;
  } catch (error) {
    if (!isCurrentAuthScope(mutationScope)) return false;
    if (error.outcomeUnknown) pendingTradeAddition = retained || { fingerprint, record };
    else pendingTradeAddition = null;
    settleTradeFormDraft(formDraft, error);
    if (!handleAuthRequired(error)) showToast(formDraft?.error?.field === 'shares' ? formDraft.error.summary : error.message);
    return false;
  } finally {
    finishTradeMutation(mutationScope);
  }
}

async function removeTradeRecord(id) {
  const recordId = String(id || "");
  if (!recordId || !tradesState.records.some((record) => record.id === recordId)) {
    showToast("找不到要刪除的交易紀錄，請重新整理後再試");
    return false;
  }
  const mutationScope = beginTradeMutation();
  if (!mutationScope) return false;
  try {
    await putTradesWithRetry(() => {
      if (!tradesState.records.some((record) => record.id === recordId)) {
        throw new Error("這筆交易已在其他視窗刪除，未重複送出刪除");
      }
      return { settings: tradesState.settings, records: tradesState.records.filter((record) => record.id !== recordId) };
    });
    if (tradesEditingId === recordId) tradesEditingId = "";
    showToast("已刪除該筆交易");
    return true;
  } catch (error) {
    // 刪掉舊買單會讓後面的賣單變賣超 → 伺服器擋下，這裡把原因講清楚。
    if (!handleAuthRequired(error)) showToast(`刪不掉：${error.message}`);
    return false;
  } finally {
    finishTradeMutation(mutationScope);
  }
}

async function updateTradeRecord(id, patch, {
  missingMessage = "找不到要更新的股利紀錄，請重新整理後再試",
  vanishedMessage = "這筆股利已在其他視窗刪除，未進行入帳更新",
  successMessage = "股利已確認入帳",
  errorPrefix = "股利入帳失敗",
  formDraft = null,
  editingId = '',
} = {}) {
  const recordId = String(id || "");
  if (!recordId || !tradesState.records.some((record) => record.id === recordId)) {
    showToast(missingMessage);
    return false;
  }
  const mutationScope = beginTradeMutation();
  if (!mutationScope) return false;
  try {
    await putTradesWithRetry(() => {
      const current = tradesState.records.find((record) => record.id === recordId);
      if (!current) throw new Error(vanishedMessage);
      const nextPatch = typeof patch === "function" ? patch(current) : patch;
      return {
        settings: tradesState.settings,
        records: tradesState.records.map((record) => (
          record.id === recordId ? { ...record, ...nextPatch, id: record.id, eventId: record.eventId } : record
        )),
      };
    });
    settleTradeFormDraft(formDraft);
    if (editingId && tradesEditingId === editingId && (!formDraft || !tradeFormDrafts.has(formDraft.key))) tradesEditingId = '';
    showToast(successMessage);
    return true;
  } catch (error) {
    if (!isCurrentAuthScope(mutationScope)) return false;
    settleTradeFormDraft(formDraft, error);
    if (!handleAuthRequired(error)) showToast(formDraft?.error?.field === 'shares' ? formDraft.error.summary : `${errorPrefix}：${error.message}`);
    return false;
  } finally {
    finishTradeMutation(mutationScope);
  }
}

function buildTradeEditPatch(current, fields, { feeProvided, taxProvided }) {
  const currentFeeSource = String(current?.feeSource || "");
  const currentTaxSource = String(current?.taxSource || "");
  const sameSecurity = String(current?.code || "") === fields.code;
  const sameInstrument = tradeInstrumentOf(current) === fields.instrumentType;
  const currentDayTrade = tradeDayTradeOf(current);
  const sameTradeDate = tradeDateOf(current) === compactTradeDate(fields.tradeDate || fields.date);
  const economicChanged = !sameSecurity
    || !sameInstrument
    || current?.side !== fields.side
    || Number(current?.price) !== Number(fields.price)
    || Number(current?.shares) !== Number(fields.shares)
    || !sameTradeDate;
  const keepPairId = sameSecurity
    && sameTradeDate
    && fields.side === "sell"
    && current?.session === fields.session
    && currentDayTrade.status === fields.dayTrade.status
    && Number(currentDayTrade.matchedShares || 0) === Number(fields.dayTrade.matchedShares || 0);
  const patch = {
    ...fields,
    market: sameSecurity && fields.market === "unknown" ? (current?.market || "unknown") : fields.market,
    instrumentSource: sameSecurity && sameInstrument ? (current?.instrumentSource || "user") : "user",
    brokerAccountId: current?.brokerAccountId || fields.brokerAccountId || "default",
    dayTrade: {
      ...fields.dayTrade,
      pairId: keepPairId ? String(currentDayTrade.pairId || "") : "",
    },
    reviewStatus: undefined,
    reviewReasons: undefined,
  };

  if (feeProvided) {
    patch.fee = fields.feeAmountTwd;
    patch.feeAmountTwd = fields.feeAmountTwd;
    patch.feeSource = ["broker", "manual"].includes(currentFeeSource) ? currentFeeSource : "broker";
    patch.feeRuleId = undefined;
  } else if (currentFeeSource && (currentFeeSource !== "legacy" || economicChanged)) {
    patch.fee = undefined;
    patch.feeAmountTwd = undefined;
    patch.feeSource = undefined;
    patch.feeRuleId = undefined;
  }

  if (fields.side !== "sell") {
    patch.tax = undefined;
    patch.taxAmountTwd = undefined;
    patch.taxSource = undefined;
    patch.taxRuleId = undefined;
  } else if (taxProvided) {
    patch.tax = fields.taxAmountTwd;
    patch.taxAmountTwd = fields.taxAmountTwd;
    patch.taxSource = ["broker", "manual"].includes(currentTaxSource) ? currentTaxSource : "broker";
    patch.taxRuleId = undefined;
  } else if (currentTaxSource && (currentTaxSource !== "legacy" || economicChanged)) {
    patch.tax = undefined;
    patch.taxAmountTwd = undefined;
    patch.taxSource = undefined;
    patch.taxRuleId = undefined;
  }

  return patch;
}

async function saveEditedTradeRecord(id, fields, actuals, formDraft = null) {
  const recordId = String(id || "");
  return updateTradeRecord(
    recordId,
    (current) => buildTradeEditPatch(current, fields, actuals),
    {
      missingMessage: "找不到要修正的交易紀錄，請重新整理後再試",
      vanishedMessage: "這筆交易已在其他視窗刪除，未進行修正",
      successMessage: "交易紀錄已修正",
      errorPrefix: "交易紀錄修正失敗",
      formDraft,
      editingId: recordId,
    },
  );
}

function beginTradeEdit(id) {
  const recordId = String(id || "");
  const record = tradesState.records.find((item) => item.id === recordId);
  if (!record || record.side === "dividend") {
    showToast("找不到可修正的交易紀錄");
    return;
  }
  document.activeElement?.blur?.();
  tradesEditingId = recordId;
  renderHoldingsPanel();
  const form = el.holdingsPanel?.querySelector("[data-trade-form]");
  form?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  form?.elements.code?.focus?.();
}

function cancelTradeEdit() {
  if (!tradesEditingId) return;
  document.activeElement?.blur?.();
  tradeFormDrafts.delete(tradeFormDraftKey());
  tradesEditingId = "";
  renderHoldingsPanel();
}

async function saveTradeSettings(feeDiscount) {
  const value = Number(feeDiscount);
  if (!Number.isFinite(value) || value <= 0 || value > 1) {
    showToast("折數要在 0.1～1 之間（例：0.6 = 6 折）");
    return;
  }
  const mutationScope = beginTradeMutation();
  if (!mutationScope) return false;
  try {
    await putTradesWithRetry(() => ({ settings: { ...tradesState.settings, feeDiscount: value }, records: tradesState.records }));
    showToast(`手續費折數已改為 ${value}（只影響之後新增的紀錄）`);
    return true;
  } catch (error) {
    if (!handleAuthRequired(error)) showToast(error.message);
    return false;
  } finally {
    finishTradeMutation(mutationScope);
  }
}

// 錢的顯示：整數＋千分位＋正負號；漲跌配色交給 class。
function formatMoney(value, { signed = false } = {}) {
  if (!Number.isFinite(value)) return "--";
  const rounded = Math.round(value);
  const text = Math.abs(rounded).toLocaleString("zh-TW");
  if (!signed) return rounded < 0 ? `-${text}` : text;
  return rounded >= 0 ? `+${text}` : `-${text}`;
}

// 自選股頁第 4 籤「庫存損益」：總覽＋持股（配即時價算未實現）＋記一筆＋交易紀錄。
// D-22 補登：官方歸檔有、帳本沒登錄的除權／現增。快速鈕只在除權當天出現，
// 錯過就沒有入口了——而漏記會讓之後賣出含配股的股數被賣超檢查擋下，所以要能事後補。
// 比率一律用官方值，使用者不必自己查（手填最容易把「每仟股配股數」當成比率）。
// ===== 我的成績單（帳本側）=====
// 策略成績單量的是系統訊號；這裡量的是你自己的成交。數字全部來自 /api/trades 的 scorecard／settlement，前端不重算。
function taipeiTodayCompact() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()).replace(/-/g, "");
}

function renderSettlementLine() {
  const settlement = tradesState.settlement;
  const days = settlement?.days || [];
  if (!days.length) return "";
  const label = (date) => `${String(date).slice(4, 6)}/${String(date).slice(6, 8)}`;
  const parts = days.map((day) => `${label(day.date)} ${day.net < 0 ? `應付 ${formatMoney(-day.net)}` : `應收 ${formatMoney(day.net)}`}（${day.items.map((item) => `${item.side === "buy" ? "買" : "賣"} ${escapeHtml(item.code)}×${Number(item.shares || 0).toLocaleString("zh-TW")}`).join("、")}）`);
  const source = settlement.calendarSource === "weekends-only" ? "目前只跳週末（開休市表尚未載入），遇假日以券商通知為準" : "依官方開休市表";
  return `<p class="hold-settlement" title="T+2 交割：成交日後第 2 個交易日，買進要付價金＋手續費、賣出收價金−費稅；${source}"><strong>交割款</strong> ${parts.join("・")}</p>`;
}

function personalWinRateLabel(trades, rate, minTrades) {
  const value = finiteNumberOrNull(rate);
  if (!Number.isInteger(trades) || trades <= 0 || value === null) return '--';
  return trades < minTrades ? `${value}%（${trades}/${minTrades} 筆・樣本不足）` : `${value}%（${trades} 筆）`;
}

function renderPersonalScorecard(open = false) {
  const settlement = renderDisciplineBanner() + renderSettlementLine();
  const card = tradesState.scorecard;
  if (!card?.overall || !tradesState.records.length) return settlement;
  const { streak } = evaluateDiscipline(card);
  const o = card.overall;
  const today = taipeiTodayCompact();
  const month = (card.months || []).find((item) => item.key === today.slice(0, 6));
  const year = (card.years || []).find((item) => item.key === today.slice(0, 4));
  const minTrades = Number(card.minTrades) || 20;
  const enough = o.trades >= minTrades;
  const rateText = !o.trades ? "--" : enough ? personalWinRateLabel(o.trades, o.winRate, minTrades) : `累積中 ${o.trades}/${minTrades} 筆`;
  const pf = o.profitFactor != null ? String(o.profitFactor) : o.profitFactorReason === "no-losing-trade" ? "尚無虧損筆" : "--";
  const money = (value) => formatMoney(value, { signed: true });
  const tone = (value) => (value > 0 ? "is-up" : value < 0 ? "is-down" : "");
  const monthRows = (card.months || []).slice(0, 12).map((item) => `<tr><td>${escapeHtml(item.key.slice(0, 4))}/${escapeHtml(item.key.slice(4, 6))}</td><td class="${tone(item.realizedPnl)}">${money(item.realizedPnl)}</td><td>${escapeHtml(String(item.trades))}</td><td>${escapeHtml(personalWinRateLabel(item.trades, item.winRate, minTrades))}</td><td>${formatMoney(item.fees + item.taxes)}</td><td>${item.dividendsNet ? formatMoney(item.dividendsNet) : "--"}</td></tr>`).join("");
  return `${settlement}
    <details class="hold-scorecard" data-holdings-scorecard-fold${open ? " open" : ""}>
      <summary><strong>${glossLink("我的成績單")}</strong><span>本月 ${money(month?.realizedPnl || 0)}・今年 ${money(year?.realizedPnl || 0)}・勝率 ${rateText}</span></summary>
      <div class="hold-dividend-summary hold-scorecard-grid" aria-label="我的成績單">
        <div title="每筆賣出（已實現）損益 > 0 的比例；未滿 ${minTrades} 筆不當結論"><span>勝率</span><strong>${rateText}</strong></div>
        <div title="獲利總和 ÷ 虧損總和（皆已扣費稅）"><span>${glossLink("獲利因子")}</span><strong>${pf}</strong></div>
        <div title="已實現損益總和 ÷ 賣出筆數：每做一筆平均賺賠多少"><span>${glossLink("每筆平均", "淨期望值")}</span><strong class="${tone(o.expectancy)}">${o.expectancy != null ? money(o.expectancy) : "--"}</strong></div>
        <div title="連續虧損最長的一串（以賣出筆為單位）"><span>${glossLink("最長連虧", "中位數與最長連虧")}</span><strong>${o.maxConsecutiveLosses} 筆</strong></div>
        <div title="今年到目前為止的買賣手續費與證交稅合計"><span>今年費稅</span><strong>${formatMoney((year?.fees || 0) + (year?.taxes || 0))}</strong></div>
        <div title="今年已入帳的股利淨額（不含待入帳）"><span>今年股利入帳</span><strong>${formatMoney(year?.dividendsNet || 0)}</strong></div>
      </div>
      <form class="hold-risk-settings hold-discipline-settings" data-discipline-settings>
        <label>本月虧損上限（元）<input name="monthLossLimit" type="number" min="1" step="100" inputmode="numeric" value="${disciplineState.monthLossLimit ?? ""}" placeholder="例如 20000" /></label>
        <label>連虧停手（筆）<input name="maxConsecutiveLosses" type="number" min="1" step="1" inputmode="numeric" value="${disciplineState.maxConsecutiveLosses ?? ""}" placeholder="例如 3" /></label>
        <button type="submit" class="watch-secondary-action">儲存提醒</button>
        <small>存在這台裝置；達到就在這裡與隔日沖總覽提醒，記完賣出也會提醒。目前連虧 ${streak} 筆。</small>
      </form>
      ${monthRows ? `<div class="hold-scorecard-table" tabindex="0" role="region" aria-label="逐月已實現，可左右捲動"><table class="hold-scorecard-months"><thead><tr><th>月份</th><th>已實現</th><th>筆數</th><th>勝率</th><th>費稅</th><th>股利入帳</th></tr></thead><tbody>${monthRows}</tbody></table></div>` : ""}
      ${year?.dividendTax ? `<p class="hold-hint hold-tax-estimate" title="皆為估算、非申報依據：二代健保補充保費對單筆 ≥ ${formatMoney(year.dividendTax.rates.nhiThreshold)} 的股利給付按 ${(year.dividendTax.rates.nhiRate * 100).toFixed(2)}% 扣；股利所得可選合併計稅（${(year.dividendTax.rates.creditRate * 100).toFixed(1)}% 可抵減、每戶上限 ${formatMoney(year.dividendTax.rates.creditCap)}）或 ${Math.round(year.dividendTax.rates.separateRate * 100)}% 分離課稅，哪種划算看你的綜所稅率"><strong>${glossLink("今年稅務估算", "我的成績單")}</strong> 股利總額 ${formatMoney(year.dividendTax.dividendGross)}（${year.dividendTax.payments} 筆，其中 ${year.dividendTax.nhiQualifyingCount} 筆 ≥ 2 萬需扣二代健保約 ${formatMoney(year.dividendTax.nhiPremiumEstimate)}）；合併計稅可抵減約 ${formatMoney(year.dividendTax.creditableEstimate)}、分離課稅約 ${formatMoney(year.dividendTax.separateTaxEstimate)}；證交稅 ${formatMoney(year.taxes)}、手續費 ${formatMoney(year.fees)}。皆為估算，非申報依據。</p>` : ""}
      <p class="hold-hint">口徑：已實現＝賣出價金−賣出費稅−加權平均成本（成本含買進手續費），和上方「已實現累計」同一個數；不含未實現、不含股利（股利另列）；勝率與連虧以每筆賣出為單位，同一檔分批賣算多筆。${o.best ? `最佳一筆 ${escapeHtml(o.best.code)} ${money(o.best.pnl)}，最差一筆 ${escapeHtml(o.worst.code)} ${money(o.worst.pnl)}。` : ""}</p>
    </details>`;
}

// CSV：UTF-8 含 BOM（Excel 直接開不會亂碼）、CRLF、逗號與引號照 RFC 4180 跳脫。
function tradesCsvText(kind) {
  const quote = (value) => { const text = String(value ?? ""); return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text; };
  const isoDate = (value) => { const text = String(value || ""); return text.length === 8 ? `${text.slice(0, 4)}-${text.slice(4, 6)}-${text.slice(6, 8)}` : text; };
  let header;
  let rows;
  if (kind === "realized") {
    header = ["賣出日", "代號", "股數", "賣出價", "均價成本", "價金", "手續費", "證交稅", "淨收", "成本", "損益", "損益%"];
    rows = (tradesState.portfolio?.realized || []).map((r) => [isoDate(r.date), r.code, r.shares, r.sellPrice, r.avgCost, r.grossProceeds, r.fee, r.tax, r.netProceeds, r.costOfSold, r.pnl, r.pnlPct ?? ""]);
  } else {
    header = ["成交日", "代號", "買賣", "價格", "股數", "手續費", "證交稅", "價金", "時段", "商品類型", "紀錄ID"];
    const sideLabel = { buy: "買進", sell: "賣出", dividend: "股利", corporateAction: "公司行動" };
    rows = tradesState.records.map((t) => {
      const gross = Number(t.price) * Number(t.shares);
      return [isoDate(t.date), t.code, sideLabel[t.side] || t.side, t.price ?? "", t.shares ?? "", t.fee ?? "", t.tax ?? "", Number.isFinite(gross) ? Math.round(gross) : "", t.session || "", t.instrumentType || "", t.id || ""];
    });
  }
  return `\ufeff${[header, ...rows].map((row) => row.map(quote).join(",")).join("\r\n")}\r\n`;
}

async function downloadTradesCsv(kind = "ledger") {
  if (!authState.user) {
    setLoginGateVisible(true, "登入後才能匯出帳本");
    return;
  }
  let objectUrl = "";
  let anchor = null;
  try {
    const blob = new Blob([tradesCsvText(kind)], { type: "text/csv;charset=utf-8" });
    objectUrl = URL.createObjectURL(blob);
    anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = `stock1-${kind === "realized" ? "realized" : "ledger"}-${taipeiTodayCompact()}.csv`;
    anchor.hidden = true;
    document.body.appendChild(anchor);
    anchor.click();
    showToast(`${kind === "realized" ? "已實現" : "帳本"} CSV 已下載（UTF-8 含 BOM，Excel 可直接開）`);
  } finally {
    anchor?.remove();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

function renderMissingCorporateActions() {
  const missing = tradesState.missingCorporateActions || [];
  if (!missing.length) return "";
  const rows = missing.map((item) => {
    const parts = [];
    if (item.bonusShares > 0) parts.push(`配股 +${Number(item.bonusShares).toLocaleString("zh-TW")} 股`);
    if (item.subscribedShares > 0) {
      parts.push(`現增 +${Number(item.subscribedShares).toLocaleString("zh-TW")} 股＠${formatNumber(item.subscriptionPrice)} 元`);
    }
    const exDate = String(item.exDate || "");
    return `
      <li>
        <span><strong>${escapeHtml(item.code)}</strong> ${escapeHtml(`${exDate.slice(4, 6)}/${exDate.slice(6, 8)}`)} · ${escapeHtml(parts.join("、"))}</span>
        <button class="hold-div-quick is-corporate" type="button" data-corporate-action-quick
          data-code="${escapeHtml(item.code)}" data-ex-date="${escapeHtml(exDate)}"
          data-stock-ratio="${Number(item.stockRatio) || 0}"
          data-subscription-ratio="${Number(item.subscriptionRatio) || 0}"
          data-subscription-price="${Number(item.subscriptionPrice) || 0}"
          ${tradesState.mutating ? "disabled aria-busy=\"true\"" : ""}>補登</button>
      </li>`;
  }).join("");
  return `
    <div class="hold-missing-ca">
      <strong>有 ${missing.length} 筆官方除權／現增尚未登錄</strong>
      <small>漏記會讓持股股數停在配股前——除了未實現損益失真，之後賣出含配股的股數還會被當成賣超擋下。比率取自官方公告。</small>
      <ul>${rows}</ul>
    </div>`;
}

const holdingsPlanRiskState = { loadAttempted: false, loading: false, error: '', alertPct: null };
function buildHoldingsPlanRisk(asOf = new Date().toISOString()) {
  const positions = Stock1Risk.positionsFromLedger(tradesState.portfolio?.holdings || [], tradesState.records);
  const quotes = stocks.map(stock => ({ ...(stock.riskQuote || { code: stock.code, price: null }), industry: stock.industry || null }));
  return Stock1Risk.calculatePortfolioPlanRisk({ positions, plans: tradePlansState.loaded ? tradePlansState.plans : [], quotes,
    capitalBasis: positionSizingState.capital, costPolicy: { basis: 'gross-mark-to-stop' }, asOf, session: marketSessionState.stock });
}
function formatPortfolioRiskTime(value) {
  if (typeof value !== 'string') return '--';
  const normalized = value.replaceAll('/', '-').replace(' ', 'T');
  if (/^\d{4}-\d{2}-\d{2}$/.test(normalized)) return `${normalized.replaceAll('-', '/')}（台北日期）`;
  const stamp = /(?:Z|[+-]\d{2}:\d{2})$/.test(normalized) ? normalized : `${normalized}+08:00`;
  const date = new Date(stamp);
  if (!Number.isFinite(date.getTime())) return '--';
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(date).replaceAll('-', '/') + '（台北）';
}
function renderPortfolioPlanRisk(risk) {
  const reasons = { 'market-conflict': '市場識別衝突', 'market-unknown': '市場未確認', 'quote-missing': '缺行情', 'quote-date-unknown': '行情日期不明', 'quote-future': '行情時間晚於估值時刻', 'quote-stale': '盤中行情過期或非即時', 'quote-source-unknown': '行情來源未確認', 'stop-missing': '缺有效停損計畫', 'plan-expired': '計畫已過期或有效期不明', 'plan-conflict': '多計畫未分配股數', 'quantity-unknown': '計畫股數不明', 'quantity-uncovered': '其餘股數未覆蓋', 'stop-breached': '已到達或跌破停損，需處理', 'risk-basis-unknown': '估值口徑未確認' };
  const c = risk.coverage, threshold = holdingsPlanRiskState.alertPct;
  const warning = threshold !== null && risk.riskPct !== null && risk.riskPct >= threshold;
  const money = value => value == null ? '--' : formatMoney(value);
  return `<section class="hold-plan-risk" aria-label="持股計畫風險">
    <div class="hold-plan-risk-heading"><strong>持股計畫風險</strong><button type="button" class="watch-secondary-action" data-holding-plans>管理計畫</button></div>
    ${Number.isFinite(c.marketValuePct) && tradePlansState.loaded ? `<progress class="plan-coverage" aria-label="有計畫可估算的持股市值占比" max="100" value="${c.marketValuePct}"></progress>` : ""}
    <div class="hold-plan-risk-metrics"><span>已知減值 <strong>${money(risk.knownRiskCash)}</strong></span><span>占風險計算本金 <strong>${risk.riskPct == null ? '--' : `${formatNumber(risk.riskPct)}%`}</strong></span><span>計畫股數情境 ${formatNumber(c.coveredShares, 0)} / ${formatNumber(c.shares, 0)} 股</span><span>未能估算 ${formatNumber(c.unknownShares, 0)} 股</span><span>市值覆蓋 ${c.marketValuePct == null ? '未知' : `${formatNumber(c.marketValuePct)}%`}</span></div>
    <p>估值檢查：${escapeHtml(formatPortfolioRiskTime(risk.asOf))}。現價回落至有效停損的情境減值；未知與已跌破部位另列。</p>
    <details class="hold-risk-method"><summary>估算方式與限制</summary><p>毛減值未含退出費稅、跳空與流動性影響。計畫股數情境尚未驗證實際成交分配；各檔行情日期見明細。盤中僅使用兩分鐘內、同日且有原始時間的行情；這是顯示新鮮度條件，不保證成交。</p></details>
    ${!tradePlansState.loaded ? `<p class="is-warn">${holdingsPlanRiskState.loading ? '正在載入計畫，覆蓋尚未確認' : '計畫尚未載入，覆蓋未知'}${holdingsPlanRiskState.error ? `：${escapeHtml(holdingsPlanRiskState.error)}` : ''}</p>` : ''}
    <p>風險計算本金：${positionSizingState.capital > 0 ? formatMoney(positionSizingState.capital) : '尚未設定'}（策略雷達的本機偏好）。${threshold === null ? '未設定警示值。' : `你設定的 ${threshold}% 警示值（本頁）。${warning ? '已知減值已達警示值。' : '仍須檢查未知及跌破項目。'}`}</p>
    <form class="hold-risk-settings" data-holding-risk-settings><label>你設定的警示值（%）<input name="alertPct" type="number" min="0.01" max="100" step="0.01" value="${threshold ?? ''}" placeholder="選填，無預設" aria-label="你設定的持股風險警示百分比" /></label><button type="submit" class="watch-secondary-action">套用警示值</button></form>
    ${risk.breached.length ? `<p class="is-warn">${risk.breached.length} 檔已到達或跌破停損，不能視為風險歸零。</p>` : ''}
    ${risk.positions.map(row => `<div class="hold-risk-item"><strong>${escapeHtml(row.code)}</strong><span>${row.riskCash == null ? '減值未知' : `情境減值 ${money(row.riskCash)}`} · 覆蓋 ${formatNumber(row.coveredShares, 0)} 股${row.unknownShares ? ` · 未知 ${formatNumber(row.unknownShares, 0)} 股` : ''}</span>
      <span>${(row.reasons || []).map(reason => escapeHtml(reasons[reason] || reason)).join('；') || '依目前有效停損估算'}</span>
      <small>${row.quoteMode === 'realtime' ? '兩分鐘內盤中行情' : row.quoteMode === 'close' ? '官方收盤參考' : row.quoteMode === 'last-trade' ? '最後成交參考' : '行情未可用'} ${escapeHtml(formatPortfolioRiskTime(row.quoteAsOf))}${row.recency === 'unknown' ? ' · 無法確認最新交易日' : ''}${row.importedHistoryUnverified ? ' · 匯入歷史未驗證，仍使用目前明確停損' : ''}</small>
      ${(row.planIds || []).map(id => `<button type="button" class="watch-secondary-action" data-holding-plan-id="${escapeHtml(id)}">查看 ${escapeHtml(row.code)} 計畫</button>`).join('')}</div>`).join('')}
    <details><summary>同股與產業集中度</summary><p>同代號合併；缺行情時總市值與占比未知，產業未提供者獨立列為未知。檔數不能證明分散。</p>
      ${risk.concentration.byCode.map(row => `<p>${escapeHtml(row.code)}：${money(row.value)} · ${row.pct == null ? '占比未知' : `${formatNumber(row.pct)}%`}</p>`).join('')}
      ${risk.concentration.byIndustry.map(row => `<p>${escapeHtml(row.industry || '產業未知')}：${money(row.value)} · ${row.pct == null ? '占比未知' : `${formatNumber(row.pct)}%`}</p>`).join('')}
    </details></section>`;
}
async function loadHoldingsRiskPlans() {
  if (!authState.user || holdingsPlanRiskState.loading) return;
  const scope = captureAuthScope();
  Object.assign(holdingsPlanRiskState, { loading: true, loadAttempted: true, error: '' });
  try { await loadTradePlansFromServer(); }
  catch (error) { if (isCurrentAuthScope(scope) && !handleAuthRequired(error)) holdingsPlanRiskState.error = error.message; }
  finally { if (isCurrentAuthScope(scope)) { holdingsPlanRiskState.loading = false; renderLiveDataUpdate(); } }
}
document.addEventListener("change", (event) => {
  const select = event.target instanceof Element ? event.target.closest("[data-mobile-sort]") : null;
  if (!select) return;
  if (state.sort !== select.value) {
    state.sort = select.value;
    state.sortDir = "desc";
  }
  render();
});
document.addEventListener('submit', event => {
  const form = event.target instanceof Element ? event.target.closest('[data-discipline-settings]') : null;
  if (!form) return;
  event.preventDefault();
  saveDiscipline({ monthLossLimit: form.elements.monthLossLimit.value, maxConsecutiveLosses: form.elements.maxConsecutiveLosses.value });
  document.activeElement?.blur?.();
  renderHoldingsPanel();
  showToast(disciplineState.monthLossLimit || disciplineState.maxConsecutiveLosses ? "紀律提醒已儲存在這台裝置" : "紀律提醒已關閉");
  el.holdingsPanel.querySelector('[data-discipline-settings] button')?.focus();
});
document.addEventListener('submit', event => {
  const form = event.target instanceof Element ? event.target.closest('[data-holding-risk-settings]') : null;
  if (!form) return;
  event.preventDefault();
  const value = form.elements.alertPct.value;
  if (value !== '' && (!Number.isFinite(Number(value)) || Number(value) <= 0 || Number(value) > 100)) return;
  holdingsPlanRiskState.alertPct = value === '' ? null : Number(value);
  document.activeElement?.blur?.(); renderHoldingsPanel();
  el.holdingsPanel.querySelector('[data-holding-risk-settings] button')?.focus();
});
document.addEventListener('click', async event => {
  const button = event.target instanceof Element ? event.target.closest('[data-holding-plans],[data-holding-plan-id]') : null;
  if (!button) return;
  const scope = captureAuthScope(), id = button.dataset.holdingPlanId;
  await openTradePlans(button);
  if (!id || !isCurrentAuthScope(scope)) return;
  const target = [...document.querySelectorAll('#tradePlanList [data-trade-plan-edit]')].find(item => item.dataset.tradePlanEdit === id);
  target?.click(); document.querySelector('#tradePlanForm [name=stopPrice]')?.focus();
});
// 手機庫存摘要條（M4）：今日損益／未實現／市值／本月已實現四格一條（桌機 CSS 不顯示，仍用原本的總覽格）。
// 今日損益＝Σ(現價 − 昨收) × 股數，只算有昨收的檔；缺昨收另計檔數，不用 0 冒充。本月已實現讀伺服器成績單的當月桶。
function summarizeHoldingQuoteBasis(rows) {
  let value = 0, validCount = 0, missingPrice = 0, missingPreviousClose = 0;
  const dates = new Set();
  for (const row of rows) {
    const price = positivePriceOrNull(row.price);
    const previousClose = positivePriceOrNull(row.previousClose);
    if (price === null) missingPrice++;
    if (previousClose === null) missingPreviousClose++;
    dates.add(extractIsoDate(row.quoteDate));
    if (price !== null && previousClose !== null && Number.isFinite(row.shares) && row.shares > 0) {
      value += (price - previousClose) * row.shares;
      validCount++;
    }
  }
  const mixedDates = [...dates].filter(Boolean).length > 1;
  const dateLabel = mixedDates ? '日期不一致' : !dates.size || dates.has('') ? '行情日期未知' : `行情 ${compactDateLabel([...dates][0])}`;
  return {value: validCount ? value : null, validCount, totalCount: rows.length, missingPrice, missingPreviousClose, dateLabel, mixedDates};
}

function renderHoldingsStrip({ quoteBasis, totalUnrealized, totalValue, unpriced }) {
  const monthKey = taipeiTodayCompact().slice(0, 6);
  const card = tradesState.scorecard;
  const monthRealized = card ? ((card.months || []).find((item) => item.key === monthKey)?.realizedPnl ?? 0) : null;
  const tone = (value) => (value > 0 ? "is-up" : value < 0 ? "is-down" : "");
  return `
    <div class="hold-strip" aria-label="持股與帳本摘要">
      <div><span>持股估值變動</span><strong class="${tone(quoteBasis.value)}">${formatMoney(quoteBasis.value, { signed: true })}</strong><small>${escapeHtml(quoteBasis.dateLabel)} · ${quoteBasis.validCount < quoteBasis.totalCount ? '部分估算' : '已知'} ${quoteBasis.validCount}/${quoteBasis.totalCount} 檔</small></div>
      <div><span>未實現</span><strong class="${tone(totalUnrealized)}">${formatMoney(totalUnrealized, { signed: true })}</strong>${unpriced ? "<small>僅已報價部位</small>" : ""}</div>
      <div><span>市值</span><strong>${unpriced ? "--" : formatMoney(totalValue)}</strong></div>
      <div><span>本月已實現</span><strong class="${monthRealized === null ? "" : tone(monthRealized)}">${monthRealized === null ? "--" : formatMoney(monthRealized, { signed: true })}</strong></div>
    </div><details class="hold-quote-help" data-holding-quote-help><summary>計算說明</summary><p>目前持股 × 最近報價相對昨收的價差；不含當日已賣部位、費稅及股利，非帳戶當日總損益。${quoteBasis.missingPrice ? `缺 ${quoteBasis.missingPrice} 檔現價。` : ''}${quoteBasis.missingPreviousClose ? `缺 ${quoteBasis.missingPreviousClose} 檔昨收。` : ''}</p></details>`;
}

// 配置沿用庫存列的估值，不重新查價，也不把缺價持股歸為零。
function portfolioSlices(rows, basis) {
  const ranked = rows.map(row => ({ ...row, amount: basis === "cost" ? row.holding.cost : row.value }))
    .filter(row => Number.isFinite(row.amount) && row.amount >= 0)
    .sort((a,b) => b.amount - a.amount || a.holding.code.localeCompare(b.holding.code));
  const total = ranked.reduce((sum,row) => sum + row.amount,0);
  const top = ranked.slice(0,5);
  if (ranked.length > top.length) {
    const tail = ranked.slice(top.length);
    top.push({ amount: tail.reduce((sum,row) => sum + row.amount,0), others: tail.length });
  }
  return { total, count: ranked.length, slices: top.map(row => ({
    ...row, weight: total > 0 ? row.amount * 100 / total : null
  })) };
}

function renderPortfolioMix(rows, byCode, basis) {
  const { total, count, slices } = portfolioSlices(rows,basis);
  const missing = rows.length - count;
  const label = basis === "cost" ? "持股成本" : "持股市值";
  const basisText = missing ? `僅計 ${count}/${rows.length} 檔 · ${missing} 檔${basis === "cost" ? "缺成本" : "缺價"}` : `全部 ${count} 檔`;
  return `<div data-mix-panel="${basis}" ${basis === "cost" ? "hidden" : ""}>
    <p>${label} · ${basisText} · ${count ? formatMoney(total) + " 元" : "無法估值"}</p>
    ${total > 0 ? `<div class="mix-track" aria-hidden="true">${slices.map(s => `<i style="flex:${s.weight}"></i>`).join("")}</div>` : ""}
    <div class="mix-key">${slices.map(s => {
      const code = s.holding?.code;
      const name = code ? code + " " + (byCode.get(code)?.name || "") : "其他 " + s.others + " 檔";
      return `<span><i></i><span>${escapeHtml(name)}</span><b>${s.weight === null ? "—" : s.weight.toFixed(1) + "%"}</b></span>`;
    }).join("")}</div>
  </div>`;
}

function renderPortfolioNav(rows, byCode) {
  if (!rows.length) return "";
  return `<section class="portfolio-mix" aria-label="持股配置">
    <header><strong>持股配置</strong><div role="group" aria-label="配置依據">
      <button type="button" data-mix="value" aria-pressed="true">市值</button>
      <button type="button" data-mix="cost" aria-pressed="false">成本</button>
    </div></header>
    ${renderPortfolioMix(rows,byCode,"value")}${renderPortfolioMix(rows,byCode,"cost")}
    <nav aria-label="庫存快速導覽">
      <button type="button" data-book-jump="risk">計畫風險</button>
      <button type="button" data-book-jump="list">看持股</button>
      <button type="button" data-book-jump="form">記交易</button>
      <button type="button" data-book-jump="ledger">交易紀錄</button>
    </nav>
  </section>`;
}

function setMixBasis(panel, basis) {
  panel.querySelectorAll("[data-mix]").forEach(n => n.setAttribute("aria-pressed", String(n.dataset.mix === basis)));
  panel.querySelectorAll("[data-mix-panel]").forEach(n => { n.hidden = n.dataset.mixPanel !== basis; });
}

function ledgerExpenses(records) {
  const result = { buys:0, sells:0, fees:0, taxes:0, missingFee:0, missingTax:0, estimated:0, legacy:0 };
  for (const t of records) {
    if (t.side !== "buy" && t.side !== "sell") continue;
    const sell = t.side === "sell";
    if (sell) result.sells++;
    else result.buys++;
    const fee = tradeFeeAmountOf(t);
    if (fee === null) result.missingFee++;
    else result.fees += fee;
    if (sell) {
      const tax = tradeTaxAmountOf(t);
      if (tax === null) result.missingTax++;
      else result.taxes += tax;
    }
    const sources = sell ? [t.feeSource,t.taxSource] : [t.feeSource];
    if (sources.includes("estimated")) result.estimated++;
    if (sources.some(source => tradeCostSourceLabel(source) === "舊")) result.legacy++;
  }
  return result;
}

function renderLedgerExpenses(records) {
  const e = ledgerExpenses(records);
  const count = e.buys + e.sells;
  if (!count) return "";
  const amount = (sum,missing) => missing ? "—" : formatMoney(sum);
  return `<section class="book-expenses" aria-label="帳本買賣費稅">
    <header><strong>買賣費稅</strong><span>全帳本 · 買 ${e.buys} 筆 / 賣 ${e.sells} 筆</span></header>
    <div><span>手續費<b>${amount(e.fees,e.missingFee)}</b></span>
      <span>賣出證交稅<b>${amount(e.taxes,e.missingTax)}</b></span>
      <span>合計（元）<b>${amount(e.fees+e.taxes,e.missingFee+e.missingTax)}</b></span></div>
    <p>含估算 ${e.estimated} 筆 · 舊資料來源 ${e.legacy} 筆。費稅已反映於成本或損益，不重複扣除。${e.missingFee || e.missingTax ? `手續費缺 ${e.missingFee} 筆、稅額缺 ${e.missingTax} 筆，缺漏項目不加總。` : ""}</p>
  </section>`;
}

el.holdingsPanel.addEventListener("click", event => {
  const mix = event.target.closest("[data-mix]");
  if (mix) {
    setMixBasis(el.holdingsPanel,mix.dataset.mix);
    return;
  }
  const jump = event.target.closest("[data-book-jump]");
  if (!jump) return;
  const selector = { risk:".hold-plan-risk", list:".hold-list", form:"[data-trade-form] input[name=code]", ledger:".trade-list" }[jump.dataset.bookJump];
  const target = el.holdingsPanel.querySelector(selector);
  if (!target) return;
  if (!target.matches("input")) target.tabIndex = -1;
  target.focus({preventScroll:true});
  target.scrollIntoView({block:"start"});
});

function renderHoldingsPanel() {
  const panel = el.holdingsPanel;
  if (!panel) return;
  const screenEl = document.querySelector('[data-screen-panel="watchlist"]');
  const active = state.watchList === "hold";
  if (screenEl) screenEl.classList.toggle("is-holdings", active);
  panel.hidden = !active;
  if (!active) return;
  const mixFocus = panel.querySelector("[data-mix]:focus")?.dataset.mix;
  if (panel.contains(document.activeElement) && !mixFocus) return; // 表單輸入中不重繪
  if (!authState.user) {
    panel.innerHTML = `<div class="hold-empty"><strong>庫存損益需要登入</strong><small>每個帳號的交易紀錄各自獨立，只有自己看得到；登入後直接在這裡記第一筆。</small><button class="more-primary" data-login-holdings type="button">登入以使用交易帳本</button></div>`;
    return;
  }
  const settings = tradesState.settings;
  if (!tradePlansState.loaded && !holdingsPlanRiskState.loadAttempted) void loadHoldingsRiskPlans();
  const pf = tradesState.portfolio;
  const holdings = pf?.holdings || [];
  const byCode = new Map(stocks.map((stock) => [stock.code, stock]));
  const holdingCodes = new Set(holdings.map((holding) => holding.code));
  const quickDividendCandidates = stocks
    .map((stock) => {
      const div = stock?.dividend;
      const event = dividendEventMeta(stock);
      if (!div?.isToday || !event || !Number.isFinite(div.cash) || div.cash <= 0) return null;
      const entitledShares = dividendEntitlementShares(tradesState.records, stock.code, event.exDate);
      if (entitledShares <= 0 || hasDividendEventRecord(tradesState.records, stock)) return null;
      return { stock, div, event, entitledShares };
    })
    .filter(Boolean);
  const quickDividendByCode = new Map(quickDividendCandidates.map((item) => [item.stock.code, item]));

  // D-22：除權（無償配股）當日的快速登錄。帳本原本只認買賣與現金股利，配股後股數永遠停在
  // 配股前——除了顯示假虧損，更嚴重的是之後想賣掉「含配股」的全部股數會被賣超檢查擋下。
  // 沿用現金股利快速鈕的同一套模式：只在官方除權基準日當天、且尚未登錄過時出現。
  const hasCorporateActionRecord = (code, exDate) => tradesState.records.some((record) => record.side === "corporateAction"
    && record.code === code
    && String(record.tradeDate || record.date || "") === String(exDate || "").replaceAll("-", ""));
  const quickCorporateActionByCode = new Map(stocks
    .map((stock) => {
      const div = stock?.dividend;
      const stockRatio = finiteNumberOrNull(div?.stockRatio);
      if (!div?.isToday || stockRatio === null || stockRatio <= 0) return null;
      const exDate = String(div.exDate || "").replaceAll("-", "");
      if (!exDate || !holdingCodes.has(stock.code)) return null;
      if (hasCorporateActionRecord(stock.code, exDate)) return null;
      const holding = holdings.find((item) => item.code === stock.code);
      const bonusShares = Math.floor(Number(holding?.shares || 0) * stockRatio);
      if (bonusShares <= 0) return null;
      return { stock, exDate, stockRatio, bonusShares };
    })
    .filter(Boolean)
    .map((item) => [item.stock.code, item]));

  const quickCorporateActionButton = (item) => `
    <button class="hold-div-quick is-corporate" type="button" data-corporate-action-quick
      data-code="${item.stock.code}" data-ex-date="${item.exDate}" data-stock-ratio="${item.stockRatio}"
      title="依除權基準日當下持股計算；無償配股不增加成本，均價會自動稀釋"
      ${tradesState.mutating ? "disabled aria-busy=\"true\"" : ""}>記除權配股 · +${item.bonusShares.toLocaleString("zh-TW")} 股</button>`;

  const quickDividendButton = (item) => `
    <button class="hold-div-quick" type="button" data-dividend-quick
      data-code="${item.stock.code}" data-cash="${item.div.cash}"
      data-shares="${item.entitledShares}" data-event-id="${item.event.eventId}"
      data-record-id="${item.event.recordId}" data-ex-date="${item.event.exDate}"
      data-exchange="${item.event.exchange}" title="依除息日前交易紀錄計算：${item.entitledShares.toLocaleString("zh-TW")} 股"
      ${tradesState.mutating ? "disabled aria-busy=\"true\"" : ""}>記應收股利 · ${item.entitledShares.toLocaleString("zh-TW")} 股</button>`;

  const { rows: valuedHoldings, totalValue, totalUnrealized, unpriced, totalPct, top3Share } =
    Stock1Risk.valueHoldings(holdings, code => positivePriceOrNull(byCode.get(code)?.price));
  const quoteBasis = summarizeHoldingQuoteBasis(holdings.map(h => ({...h, price:byCode.get(h.code)?.price,
    previousClose:byCode.get(h.code)?.previousClose, quoteDate:byCode.get(h.code)?.asOf})));
  const quoteHelpOpen = panel.querySelector('[data-holding-quote-help]')?.open || false;
  const holdRows = valuedHoldings
    .map(({ holding: h, price, hasPrice, value, unrealized, pct }) => {
      const stock = byCode.get(h.code);
      const tone = unrealized == null ? "" : unrealized >= 0 ? "is-up" : "is-down";
      // 除息提示：5 天內即將除息顯示 chip；除息日當天先認列應收，實際匯入後再確認入帳。
      const div = stock?.dividend;
      const divChip = div && Number.isFinite(div.daysUntil) && div.daysUntil >= 0 && div.daysUntil <= 5
        ? `<span class="hold-exdiv ${div.isToday ? "is-today" : ""}">${div.isToday ? "今日" : `${div.exDate.slice(5).replace("-", "/")} `}${escapeHtml(div.kind || "除息")}${Number.isFinite(div.cash) && div.cash > 0 ? ` 每股 ${formatNumber(div.cash, 6)} 元` : ""}${hasDividendEventRecord(tradesState.records, stock) ? " · 已記" : ""}</span>`
        : "";
      const divQuick = quickDividendByCode.has(h.code) ? quickDividendButton(quickDividendByCode.get(h.code)) : "";
      const caQuick = quickCorporateActionByCode.has(h.code)
        ? quickCorporateActionButton(quickCorporateActionByCode.get(h.code))
        : "";
      return `
        <div class="hold-row">
          <span class="hold-name"><strong>${escapeHtml(stock?.name || h.code)}</strong><span>${h.code}</span>${divChip}</span>
          <span class="hold-cell"><em>股數</em><b>${h.shares.toLocaleString("zh-TW")}</b></span>
          <span class="hold-cell"><em>均價</em><b>${formatNumber(h.avgCost)}</b></span>
          <span class="hold-cell"><em>現價</em><b>${hasPrice ? formatNumber(price) : "--"}</b></span>
          <span class="hold-cell"><em>市值</em><b>${value != null ? formatMoney(value) : "--"}</b></span>
          ${h.dividendsReceivableGross > 0 ? `<span class="hold-cell"><em>待入帳股利</em><b>${formatMoney(h.dividendsReceivableGross)}</b></span>` : ""}
          ${h.dividends > 0 ? `<span class="hold-cell"><em>已入帳股利</em><b>${formatMoney(h.dividends)}</b></span>` : ""}
          <span class="hold-cell hold-pnl ${tone}"><em>未實現</em><b>${unrealized != null ? `${formatMoney(unrealized, { signed: true })}${pct != null ? `（${pct >= 0 ? "+" : ""}${pct.toFixed(1)}%）` : ""}` : "--"}</b></span>
          ${divQuick}
          ${caQuick}
        </div>`;
    })
    .join("");

  const totalCost = pf?.totals?.cost || 0;
  const visibleUnrealized = unpriced && unpriced === holdings.length ? null : totalUnrealized;
  const upTone = visibleUnrealized === null ? "" : visibleUnrealized >= 0 ? "is-up" : "is-down";
  const realizedPnl = pf?.totals?.realizedPnl || 0;
  const dividendRecognizedGross = Number(pf?.totals?.dividendRecognizedGross ?? pf?.totals?.dividendIncome) || 0;
  const dividendReceivableGross = Number(pf?.totals?.dividendReceivableGross) || 0;
  const dividendReceivedNet = Number(pf?.totals?.dividendReceivedNet ?? pf?.totals?.dividendIncome) || 0;
  const hasDividendRecords = tradesState.records.some((record) => record.side === "dividend");
  const todayIso = getTaiwanClockParts().isoDate;
  let editingRecord = tradesEditingId
    ? tradesState.records.find((record) => record.id === tradesEditingId && record.side !== "dividend")
    : null;
  if (tradesEditingId && !editingRecord) {
    tradesEditingId = "";
    editingRecord = null;
  }
  const editingDayTrade = tradeDayTradeOf(editingRecord);
  const formSide = editingRecord?.side || "buy";
  const formInstrument = editingRecord ? tradeInstrumentOf(editingRecord) : "stock";
  const formSession = editingRecord?.session || "regular";
  const formFeeActual = editingRecord
    ? tradeActualAmountForEdit(editingRecord, "feeAmountTwd", "feeSource")
    : "";
  const formTaxActual = editingRecord
    ? tradeActualAmountForEdit(editingRecord, "taxAmountTwd", "taxSource")
    : "";
  const formHasAdvancedValues = Boolean(
    editingRecord
    && (editingDayTrade.status !== "none" || editingRecord.executedAt || formSession !== "regular" || formFeeActual !== "" || formTaxActual !== ""),
  );

  const realizedById = new Map((pf?.realized || []).map((r) => [r.id, r]));
  const recordRows = [...tradesState.records]
    .reverse()
    .slice(0, tradesHistoryLimit)
    .map((t) => {
      // 公司行動（除權／現增）是「事件」不是「成交」：沒有價金、股數與費稅，
      // 底下整套買賣／股利的欄位讀取全都不適用（實測會在 shares.toLocaleString 直接丟例外）。
      // 用獨立的精簡列呈現，說明它對持股做了什麼，讓帳本的變化可稽核。
      if (t.side === "corporateAction") {
        const caDate = tradeDateOf(t) || "";
        const stockRatio = finiteNumberOrNull(t.stockRatio) || 0;
        const subscriptionRatio = finiteNumberOrNull(t.subscriptionRatio) || 0;
        const subscriptionPrice = finiteNumberOrNull(t.subscriptionPrice) || 0;
        const parts = [];
        if (stockRatio > 0) parts.push(`無償配股 ${(stockRatio * 100).toFixed(2).replace(/\.?0+$/, "")}%`);
        if (subscriptionRatio > 0) {
          parts.push(`現增 ${(subscriptionRatio * 100).toFixed(2).replace(/\.?0+$/, "")}%＠${formatNumber(subscriptionPrice)} 元`);
        }
        return `
          <div class="trade-row is-corporate-action">
            <span class="trade-side is-corporate">權</span>
            <span class="trade-main">
              <strong>${escapeHtml(t.code)}</strong>
              <small>${escapeHtml(`${caDate.slice(4, 6)}/${caDate.slice(6, 8)}`)} · ${escapeHtml(parts.join("、") || "公司行動")}</small>
            </span>
            <span class="trade-note">依基準日持股調整股數；無償配股不增加成本</span>
          </div>`;
      }
      const r = realizedById.get(t.id);
      const isDiv = t.side === "dividend";
      const dividendStatus = isDiv && (t.status === "receivable" || t.status === "received")
        ? t.status
        : isDiv ? (t.source === "official-event" || t.eventId ? "receivable" : "received") : "";
      const sideLabel = isDiv ? "息" : t.side === "sell" ? "賣" : "買";
      const sideClass = isDiv ? "is-div" : t.side === "sell" ? "is-sell" : "is-buy";
      const dividendGross = isDiv ? Number(t.price) * Number(t.shares) : null;
      const dividendReceived = isDiv && dividendStatus === "received"
        ? (Number.isFinite(Number(t.receivedAmount)) ? Number(t.receivedAmount) : dividendGross - (Number(t.fee) || 0))
        : null;
      const dayTrade = tradeDayTradeOf(t);
      const instrumentTag = isDiv ? "" : `<i class="trade-kind is-product">${escapeHtml(tradeInstrumentLabel(t))}</i>`;
      const dayTradeTag = !isDiv && dayTrade.status !== "none"
        ? `<i class="trade-kind is-daytrade">${dayTrade.status === "legacyDeclared" ? "舊當沖・待核" : `當沖 ${Number(dayTrade.matchedShares || 0).toLocaleString("zh-TW")} 股`}</i>`
        : "";
      const reviewTitle = Array.isArray(t.reviewReasons) ? t.reviewReasons.join("；") : "舊資料尚未覆核";
      const reviewTag = !isDiv && (t.reviewStatus === "needsReview" || (!t.reviewStatus && !t.feeSource))
        ? `<i class="trade-kind is-review" data-trade-review-status title="${escapeHtml(reviewTitle)}">待覆核</i>`
        : "";
      const receiptDate = tradeDateInputValue(t.receivedDate || todayIso);
      const recordTradeDate = tradeDateOf(t);
      const recognitionDate = tradeDateInputValue(recordTradeDate);
      const dividendStatusHtml = isDiv
        ? `<i class="trade-dividend-status is-${dividendStatus}" data-dividend-status="${dividendStatus}">${dividendStatus === "receivable" ? "待入帳" : "已入帳"}</i>`
        : "";
      const receiveFormMarkup = (mode) => `<form class="dividend-receive-form" data-dividend-receive-form data-record-id="${escapeHtml(String(t.id))}" data-receive-mode="${mode}">
            <label><span>入帳日</span><input name="receivedDate" type="date" value="${receiptDate}" min="${recognitionDate}" max="${todayIso}" aria-label="股利實際入帳日" required /></label>
            <label class="dividend-receive-amount"><span>實收金額</span><input name="receivedAmount" type="number" step="0.01" min="0" value="${mode === "correct" && Number.isFinite(dividendReceived) ? dividendReceived : ""}" inputmode="decimal" placeholder="實收金額${Number.isFinite(dividendGross) ? `（公告毛額 ${formatMoney(dividendGross)}）` : ""}" aria-label="股利實收金額" required /></label>
            <button type="submit" data-dividend-receive ${tradesState.mutating ? "disabled aria-busy=\"true\"" : ""}>${mode === "correct" ? "儲存修正" : "確認入帳"}</button>
          </form>`;
      const receiveForm = isDiv && dividendStatus === "receivable" ? receiveFormMarkup("receive") : "";
      const correctionForm = isDiv && dividendStatus === "received"
        ? `<details class="dividend-correction"><summary data-dividend-edit-receipt aria-label="修正股利入帳資料">修正入帳資料</summary>${receiveFormMarkup("correct")}</details>`
        : "";
      const feeAmount = tradeFeeAmountOf(t);
      const taxAmount = tradeTaxAmountOf(t);
      const feeSource = tradeCostSourceLabel(t.feeSource);
      const taxSource = tradeCostSourceLabel(t.taxSource);
      const dividendMeta = isDiv && dividendStatus === "received"
        ? `入帳 ${receiptDate.slice(5).replace("-", "/")}`
        : isDiv ? "認列毛額" : `手續費 ${feeAmount ?? "—"}<i class="trade-cost-source" data-trade-cost-source>${feeSource}</i>・證交稅 ${taxAmount ?? "—"}<i class="trade-cost-source" data-trade-cost-source title="${escapeHtml(String(t.taxRuleId || ""))}">${taxSource}</i>`;
      const dividendAmountText = dividendStatus === "received" && Number.isFinite(dividendReceived)
        ? `實收金額 ${dividendReceived.toLocaleString("zh-TW", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
        : formatMoney(dividendGross);
      return `
        <div class="trade-row">
          <span class="trade-date">${isDiv ? "認列 " : ""}${recordTradeDate.slice(4, 6)}/${recordTradeDate.slice(6, 8)}</span>
          <span class="trade-main"><b class="${sideClass}">${sideLabel}</b> ${escapeHtml(byCode.get(t.code)?.name || t.code)} ${t.code}${instrumentTag}${dayTradeTag}${reviewTag}${dividendStatusHtml}</span>
          <span class="trade-qty">${isDiv ? `每股 ${formatNumber(t.price, 6)}` : formatNumber(t.price)} × ${t.shares.toLocaleString("zh-TW")} 股</span>
          <span class="trade-fee">${dividendMeta}</span>
          <span class="trade-pnl ${isDiv ? "is-up" : r ? (r.pnl >= 0 ? "is-up" : "is-down") : ""}">${isDiv ? dividendAmountText : r ? formatMoney(r.pnl, { signed: true }) : ""}</span>
          ${isDiv ? "" : `<button class="trade-edit" data-trade-edit="${escapeHtml(t.id)}" type="button" aria-label="修正這筆交易"${tradesEditingId === t.id ? " aria-current=\"true\"" : ""}>${tradesEditingId === t.id ? "修正中" : "修正"}</button>`}
          <button class="alert-del" data-trade-remove="${escapeHtml(t.id)}" type="button" aria-label="刪除這筆交易">刪除</button>
          ${receiveForm}
          ${correctionForm}
        </div>`;
    })
    .join("");

  const closedPositionDividendActions = quickDividendCandidates.filter((item) => !holdingCodes.has(item.stock.code));
  const closedPositionDividendHtml = closedPositionDividendActions.length
    ? `<div class="hold-dividend-actions" role="status">
        <span><strong>今日除息權利</strong><small>即使今天已賣出，仍按除息日前持股計算</small></span>
        ${closedPositionDividendActions.map(quickDividendButton).join("")}
      </div>`
    : "";
  // 零持股時風險區收成一句＋原生 details 放在表單之後（2026-09-09 CUA-07）：以前空庫存也先渲染整個風險區
  // （自身表單、兩個 details）才到「記第一筆」。展開狀態跨行情重繪保留，做法同 verificationFoldAttributes。
  const mixBasis = panel.querySelector('[data-mix][aria-pressed=true]')?.dataset.mix;
  const previousRiskFoldOpen = Boolean(panel.querySelector("[data-holdings-risk-fold]")?.open);
  const previousScorecardOpen = Boolean(panel.querySelector("[data-holdings-scorecard-fold]")?.open);
  panel.innerHTML = `
    ${renderHoldingsStrip({ quoteBasis, totalUnrealized:visibleUnrealized, totalValue, unpriced })}
    <div class="hold-summary">
      <div data-hold-kpi="value"><span>總市值</span><strong>${unpriced ? '--' : formatMoney(totalValue)}</strong>${unpriced ? `<small>已報價市值 ${formatMoney(totalValue)}</small>` : ''}</div>
      ${top3Share != null ? `<div title="前三大持股市值 ÷ 已報價總市值；僅顯示觀察占比，不代表分散安全"><span>前三大占比${unpriced ? '（總市值未知）' : ''}</span><strong>${unpriced ? '--' : `${top3Share}%`}</strong></div>` : ""}
      <div><span>總成本</span><strong>${formatMoney(totalCost)}</strong></div>
      <div data-hold-kpi="unrealized"><span>${unpriced ? "已報價部位" : ""}未實現損益</span><strong class="${upTone}">${formatMoney(visibleUnrealized, { signed: true })}${totalPct != null ? `（${totalPct >= 0 ? "+" : ""}${totalPct.toFixed(1)}%）` : ""}</strong></div>
      <div><span>已實現累計</span><strong class="${realizedPnl >= 0 ? "is-up" : "is-down"}">${formatMoney(realizedPnl, { signed: true })}</strong></div>
    </div>
    ${renderPortfolioNav(valuedHoldings,byCode)}
    ${(hasDividendRecords || dividendRecognizedGross || dividendReceivableGross || dividendReceivedNet) ? `
      <div class="hold-dividend-summary" aria-label="股利入帳摘要">
        <div data-dividend-summary="recognized"><span>已認列毛額</span><strong>${formatMoney(dividendRecognizedGross)}</strong></div>
        <div data-dividend-summary="receivable"><span>待入帳</span><strong>${formatMoney(dividendReceivableGross)}</strong></div>
        <div data-dividend-summary="received"><span>已入帳淨額</span><strong>${formatMoney(dividendReceivedNet)}</strong></div>
      </div>` : ""}
    ${holdings.length ? renderPortfolioPlanRisk(buildHoldingsPlanRisk()) : ""}
    ${renderMissingCorporateActions()}
    ${renderPersonalScorecard(previousScorecardOpen)}
    ${unpriced ? `<p class="hold-hint">${unpriced} 檔暫無報價，未計入市值與未實現損益，報酬率分母也只算已報價部位（開盤後會自動補上）；「總成本」仍為全部持股。</p>` : ""}
    ${closedPositionDividendHtml}
    ${tradesState.quarantinedRecords.length ? `<div class="trade-review-banner" role="status"><strong>${tradesState.quarantinedRecords.length} 筆舊資料待整理</strong><span>原始內容已安全保留，未納入持股與損益；不會在升級時被靜默刪除。</span></div>` : ""}
    <div class="hold-list">
      ${holdRows || `<div class="hold-empty"><strong>目前沒有庫存</strong><small>用下面的表單記下第一筆買進，之後這裡會自動算持股與損益。</small></div>`}
    </div>
    <form class="trade-form${editingRecord ? " is-editing" : ""}" data-trade-form${editingRecord ? ` data-editing-id="${escapeHtml(editingRecord.id)}"` : ""}>
      ${editingRecord ? `<div class="trade-edit-banner" role="status"><strong>正在修正 ${escapeHtml(byCode.get(editingRecord.code)?.name || editingRecord.code)} ${escapeHtml(editingRecord.code)}</strong><span>儲存後保留原紀錄編號與建立時間；清空實際費稅會改回估算。</span></div>` : ""}
      <p class="trade-form-error" data-trade-form-error role="alert" hidden></p>
      <details data-trade-error-detail hidden><summary>錯誤詳情</summary><p></p></details>
      <div class="trade-form-main">
        <label><span>代號</span><input name="code" placeholder="2330／00725B" value="${escapeHtml(String(editingRecord?.code || state.selectedCode || ""))}" maxlength="6" autocapitalize="characters" aria-label="證券代號" required /></label>
        <label><span>類別</span><select name="side" aria-label="買賣別">
          <option value="buy"${selectedTradeOption(formSide, "buy")}>買進</option>
          <option value="sell"${selectedTradeOption(formSide, "sell")}>賣出</option>
          <option value="dividend"${editingRecord ? " disabled" : ""}>股利（已入帳）</option>
        </select></label>
        <label data-trade-product-field><span>商品</span><select name="instrumentType" aria-label="商品類型">
          <option value="stock"${selectedTradeOption(formInstrument, "stock")}>股票</option>
          <option value="equityEtf"${selectedTradeOption(formInstrument, "equityEtf")}>股票型 ETF</option>
          <option value="unknownEtf"${selectedTradeOption(formInstrument, "unknownEtf")}>舊 ETF（待確認）</option>
          <option value="bondIndexEtf"${selectedTradeOption(formInstrument, "bondIndexEtf")}>債券指數 ETF</option>
          <option value="leveragedInverseEtf"${selectedTradeOption(formInstrument, "leveragedInverseEtf")}>槓桿／反向 ETF</option>
          <option value="activeEtf"${selectedTradeOption(formInstrument, "activeEtf")}>主動式 ETF</option>
          <option value="otherEtf"${selectedTradeOption(formInstrument, "otherEtf")}>期貨／多資產 ETF</option>
          <option value="etn"${selectedTradeOption(formInstrument, "etn")}>ETN</option>
          <option value="other"${selectedTradeOption(formInstrument, "other")}>其他／待確認</option>
        </select></label>
        <label><span>成交價</span><input name="price" type="number" step="0.000001" min="0.000001" inputmode="decimal" value="${editingRecord ? escapeHtml(String(editingRecord.price)) : ""}" placeholder="每股價格" aria-label="成交價；選股利時填每股現金股利，最多六位小數" required /></label>
        <label><span>股數</span><input name="shares" type="number" step="1" min="1" inputmode="numeric" value="${editingRecord ? escapeHtml(String(editingRecord.shares)) : ""}" placeholder="1 張＝1000 股" aria-label="股數" required /></label>
        <label data-trade-dividend-only hidden><span>股利實收</span><input name="receivedAmount" type="number" step="0.01" min="0" inputmode="decimal" placeholder="實收總額" aria-label="股利實收總額" /></label>
        <label><span>成交日</span><input name="date" type="date" value="${editingRecord ? tradeDateInputValue(tradeDateOf(editingRecord)) : todayIso}" max="${todayIso}" aria-label="成交日（不可晚於台北今天）" required /></label>
        <button type="submit" ${tradesState.mutating ? "disabled aria-busy=\"true\"" : ""}>${tradesState.mutating ? "儲存中…" : editingRecord ? "儲存修正" : "記一筆"}</button>
        ${editingRecord ? `<button class="trade-edit-cancel" type="button" data-trade-edit-cancel>取消修正</button>` : ""}
      </div>
      <p class="trade-product-status" data-trade-product-status data-tone="${editingRecord?.instrumentSource === "official" ? "official" : editingRecord ? "review" : "idle"}" role="status" aria-live="polite">${editingRecord
        ? editingRecord.instrumentSource === "official"
          ? `已保存的官方分類：${escapeHtml(tradeInstrumentLabel(editingRecord))}；未更換代號時不重新改寫歷史分類。`
          : "這筆歷史分類仍待覆核；未更換代號時不會在背景重新分類。"
        : "修改證券代號後會先顯示官方分類；儲存時後端仍會再次核定。"}</p>
      <details class="trade-actuals" data-trade-actuals${formHasAdvancedValues ? " open" : ""}>
        <summary>當沖與券商實際費稅（選填）</summary>
        <div class="trade-form-advanced">
          <label><span>當沖確認</span><select name="dayTradeStatus" data-trade-daytrade-status aria-label="當沖確認狀態" disabled>
            <option value="none"${selectedTradeOption(editingDayTrade.status || "none", "none")}>非當沖／不確定</option>
            <option value="brokerConfirmed"${selectedTradeOption(editingDayTrade.status, "brokerConfirmed")}>券商已確認</option>
            <option value="userConfirmed"${selectedTradeOption(editingDayTrade.status, "userConfirmed")}>自行確認（待券商核對）</option>
            ${editingDayTrade.status === "legacyDeclared" ? `<option value="legacyDeclared" selected>舊資料聲明（待核）</option>` : ""}
          </select></label>
          <label><span>當沖股數</span><input name="matchedShares" data-trade-matched-shares type="number" step="1" min="1" inputmode="numeric" value="${Number(editingDayTrade.matchedShares) > 0 ? Number(editingDayTrade.matchedShares) : ""}" placeholder="實際配對股數" aria-label="已確認的當沖配對股數" disabled /></label>
          <label><span>交易時段</span><select name="session" data-trade-session aria-label="交易時段">
            <option value="regular"${selectedTradeOption(formSession, "regular")}>一般交易</option>
            <option value="afterHoursFixed"${selectedTradeOption(formSession, "afterHoursFixed")}>盤後定價</option>
            <option value="oddLot"${selectedTradeOption(formSession, "oddLot")}>零股</option>
            <option value="block"${selectedTradeOption(formSession, "block")}>鉅額</option>
            <option value="unknown"${selectedTradeOption(formSession, "unknown")}>不確定</option>
          </select></label>
          <label><span>成交時間</span><input name="executedTime" data-trade-executed-time type="time" step="1" value="${escapeHtml(tradeExecutedTimeOf(editingRecord))}" aria-label="成交時間（選填）" /></label>
          <label><span>實際手續費</span><input name="feeAmountTwd" data-trade-fee-input type="number" step="1" min="0" inputmode="numeric" value="${escapeHtml(formFeeActual)}" placeholder="留白＝估算" aria-label="券商實際手續費（選填）" /></label>
          <label><span>實際證交稅</span><input name="taxAmountTwd" data-trade-tax-input type="number" step="1" min="0" inputmode="numeric" value="${escapeHtml(formTaxActual)}" placeholder="留白＝估算" aria-label="券商實際證交稅（只適用賣出）" disabled /></label>
        </div>
        <p>只有券商對帳單可確認當沖資格與實際費稅；部分當沖請填真正配對的股數。</p>
      </details>
    </form>
    ${holdings.length ? "" : `<p class="hold-hint" data-holdings-risk-empty>目前沒有庫存，沒有需要估算的持股計畫風險；記第一筆後這裡會顯示情境減值、計畫覆蓋與集中度。</p>
    <details class="hold-plan-risk-fold" data-holdings-risk-fold${previousRiskFoldOpen ? " open" : ""}><summary>持股計畫風險設定（警示值、管理計畫）</summary>${renderPortfolioPlanRisk(buildHoldingsPlanRisk())}</details>`}
    <p class="hold-hint">費稅留白時，依成交日、商品與目前的預設券商方案估算：0.1425% × <label class="hold-discount">折數 <input data-trade-discount type="number" step="0.05" min="0.1" max="1" value="${settings.feeDiscount}" aria-label="預設手續費折數" ${tradesState.mutating ? "disabled" : ""} /></label>、每筆最低 ${settings.minFee} 元。這只是估算方案，不是所有券商的法定費率；填入對帳單金額後以實際值為準。成本採加權平均法，未實現損益尚未預扣未來賣出成本。</p>
    <div class="trade-list">
      ${renderLedgerExpenses(tradesState.records)}
      <div class="trade-list-head"><strong>交易紀錄</strong><small>${tradesState.records.length} 筆${tradesState.records.length > tradesHistoryLimit ? `（目前顯示最近 ${tradesHistoryLimit} 筆）` : ""}・賣出列的損益為該筆已實現</small><span class="trade-list-export"><button type="button" class="watch-secondary-action" data-action="export-trades-csv" data-csv="ledger" title="全部交易紀錄，UTF-8 含 BOM，Excel 可直接開">匯出帳本 CSV</button><button type="button" class="watch-secondary-action" data-action="export-trades-csv" data-csv="realized" title="每筆賣出的已實現損益（含費稅與成本），報稅或對帳用">匯出已實現 CSV</button></span>${tradesState.records.length > tradesHistoryLimit ? `<button type="button" data-trade-load-more>再顯示 ${Math.min(40, tradesState.records.length - tradesHistoryLimit)} 筆</button>` : ""}</div>
      ${recordRows || `<p class="hold-hint">還沒有任何紀錄。</p>`}
    </div>
  `;
  if (mixBasis === "cost") setMixBasis(panel,mixBasis);
  if (mixFocus) panel.querySelector('[data-mix="' + mixFocus + '"]')?.focus({preventScroll:true});
  syncTradeFormControls(panel.querySelector("[data-trade-form]"));
  restoreTradeFormDraft(panel.querySelector('[data-trade-form]'));
  const quoteHelp = panel.querySelector('[data-holding-quote-help]');
  if (quoteHelp) quoteHelp.open = quoteHelpOpen;
}

function getSelectedStock() {
  return stocks.find((stock) => stock.code === state.selectedCode) || stocks[0];
}

// 個股詳情在桌機是常駐 aside；1040px 以下則是 modal sheet（須與 styles.css 桌機三欄斷點一致）。
// 行動版關閉時不能只用 transform 移出畫面，否則裡面的按鈕仍會出現在 Tab 順序。
const detailDesktopMedia = window.matchMedia("(min-width: 1040px)");
// 手機明細 sheet 的狀態（M3）：full＝把手拉滿 92%（預設半屏 58%）；alertHelpOpen＝到價提醒的 ⓘ 說明是否展開。
const detailSheetState = { full: false, alertHelpOpen: false };

// 手機導覽（M5，2026-09-13）：底部預設 5 籤（盤中選股／處置看板收進「更多 → 外觀與手機」，7 籤保留為設定）、
// 左右滑動切頁、加到主畫面。桌機側欄（.rail-nav）永遠 7 顆，不受這個設定影響。
const NAV_TABS_KEY = "stock1.navTabs.v1";
const NAV_HIDDEN_IN_5 = ["screener", "surveillance"];
const pwaState = { deferredPrompt: null, installed: false };
function navTabsMode() {
  try {
    return localStorage.getItem(NAV_TABS_KEY) === "7" ? "7" : "5";
  } catch {
    return "5";
  }
}
function applyNavTabsMode() {
  document.body.classList.toggle("is-nav-5", navTabsMode() === "5");
}
function isPhoneLayout() {
  return typeof window.matchMedia === "function" && window.matchMedia("(max-width: 760px)").matches;
}
// 底部導覽目前看得到的分頁順序（滑動切頁用）
function visibleNavScreens() {
  const hidden = navTabsMode() === "5" ? NAV_HIDDEN_IN_5 : [];
  return [...document.querySelectorAll(".bottom-nav .nav-action")].map((button) => button.dataset.screen).filter((screen) => !hidden.includes(screen));
}
// 滑動切頁判定：位移 ≥ 70px、水平明顯大於垂直（1.5 倍）、600ms 內；被擋（橫向捲動區／輸入框／畫布／modal／明細開著）一律不算
function resolveScreenSwipe({ dx, dy, elapsed, blocked }) {
  if (blocked) return null;
  if (elapsed > 600) return null;
  if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 1.5) return null;
  return dx < 0 ? "next" : "prev";
}
applyNavTabsMode();

function isDesktopDetailLayout() {
  return detailDesktopMedia.matches;
}

function detailIsDialogLayer() {
  return dialogStack.some((entry) => entry.root === el.detailPanel);
}

function resolveDetailPanelOpener(trigger) {
  if (!(trigger instanceof HTMLElement)) return el.searchOpen;
  if (trigger.matches(".stock-row")) trigger = trigger.querySelector(".quote-stock-open") || trigger;
  if (trigger.isConnected) return trigger;
  // 開明細前會重繪目前清單，原本被點的卡片因此可能已離開 DOM。
  // 依它的穩定 data 契約找回新節點，Escape 才能回到使用者剛才的位置。
  if (trigger.matches(".search-result")) return el.searchOpen;
  if (trigger.matches("[data-alert-stock]")) {
    return [...document.querySelectorAll("[data-alert-id]")].find(button => button.dataset.alertId === trigger.dataset.alertId)
      || document.querySelector("[data-alert-filter]") || el.searchOpen;
  }
  const code = normalizeStockCodeInput(
    trigger.dataset.noteOpen
      || trigger.dataset.overnightCode
      || trigger.dataset.swingCode
      || trigger.dataset.code
  );
  if (!code) return el.searchOpen;
  let selector = "";
  if (trigger.matches("[data-note-open]")) selector = `[data-note-open="${code}"]`;
  else if (trigger.matches(".today-focus-card")) selector = `.today-focus-card[data-overnight-code="${code}"]`;
  else if (trigger.matches(".verify-chip")) selector = `.verify-chip[data-overnight-code="${code}"]`;
  else if (trigger.matches("[data-overnight-code]")) selector = `[data-overnight-code="${code}"]`;
  else if (trigger.matches(".inspect-open")) selector = `.inspect-open[data-swing-code="${code}"]`;
  else if (trigger.matches(".swing-open")) selector = `.swing-open[data-swing-code="${code}"]`;
  else if (trigger.matches("[data-swing-code]")) selector = `[data-swing-code="${code}"]`;
  else if (trigger.matches(".surv-card")) selector = `.surv-card[data-code="${code}"]`;
  else if (trigger.matches(".quote-stock-open")) selector = `.quote-stock-open[data-code="${code}"]`;
  else if (trigger.matches(".stock-row")) selector = `.stock-row[data-code="${code}"] .quote-stock-open`;
  const activeScreen = document.querySelector(`[data-screen-panel="${state.screen}"]`);
  const replacement = selector
    ? (activeScreen?.querySelector(selector) || document.querySelector(selector))
    : null;
  return replacement instanceof HTMLElement ? replacement : el.searchOpen;
}

function setClosedMobileDetailAccessibility() {
  el.detailPanel.setAttribute("role", "dialog");
  el.detailPanel.setAttribute("aria-modal", "true");
  el.detailPanel.setAttribute("aria-hidden", "true");
  el.detailPanel.setAttribute("inert", "");
}

function syncDetailPanelLayout() {
  if (isDesktopDetailLayout()) {
    if (detailIsDialogLayer()) {
      closeDialogLayer(el.detailPanel, { restoreFocus: false, hide: false });
    }
    el.detailPanel.removeAttribute("role");
    el.detailPanel.removeAttribute("aria-modal");
    el.detailPanel.removeAttribute("aria-hidden");
    el.detailPanel.removeAttribute("inert");
    setDetailSheetFull(false);
    el.detailPanel.style.transform = "";
    return;
  }

  el.detailPanel.setAttribute("role", "dialog");
  el.detailPanel.setAttribute("aria-modal", "true");
  if (!el.detailPanel.classList.contains("is-open")) {
    setClosedMobileDetailAccessibility();
    return;
  }

  el.detailPanel.removeAttribute("aria-hidden");
  el.detailPanel.removeAttribute("inert");
  if (!detailIsDialogLayer()) {
    openDialogLayer(el.detailPanel, { initialFocus: "#detailClose" });
  }
}

// 個股詳情面板開關走瀏覽器歷史：手機返回鍵會先關面板，而不是直接離開網站。
function openDetailPanel(trigger = document.activeElement) {
  if (!trigger?.closest?.('[data-overnight-code],[data-swing-code]')) detailTradePlanContext = null;
  if (el.detailPanel.classList.contains("is-open")) return;
  el.detailPanel.classList.add("is-open");
  if (!isDesktopDetailLayout()) {
    // 每次開都從半屏＋頂端開始：上一檔拉滿或捲到底的狀態不帶到下一檔
    setDetailSheetFull(false);
    el.detailPanel.scrollTop = 0;
    el.detailPanel.removeAttribute("aria-hidden");
    el.detailPanel.removeAttribute("inert");
    openDialogLayer(el.detailPanel, {
      trigger: resolveDetailPanelOpener(trigger),
      initialFocus: "#detailClose",
      openerResolver: () => resolveDetailPanelOpener(trigger),
    });
  }
  try {
    history.pushState({ view: "detail" }, "");
  } catch {
    // 歷史 API 不可用時面板仍正常開關。
  }
}

function closeDetailPanel({ viaHistory = false } = {}) {
  if (!brokerTape?.multi) stopBrokerTape();
  if (!el.detailPanel.classList.contains("is-open")) return;
  if (!viaHistory && history.state?.view === "detail") {
    history.back();
    return;
  }
  el.detailPanel.classList.remove("is-open");
  if (!isDesktopDetailLayout()) {
    if (detailIsDialogLayer()) {
      closeDialogLayer(el.detailPanel, { hide: false });
    }
    setClosedMobileDetailAccessibility();
  }
}

if (detailDesktopMedia.addEventListener) detailDesktopMedia.addEventListener("change", syncDetailPanelLayout);
else detailDesktopMedia.addListener?.(syncDetailPanelLayout);
syncDetailPanelLayout();

function isInAnyWatchList(code) {
  return Object.values(watchLists).some((list) => list.has(code));
}

function restoreDataSource() {
  try {
    const stored = window.localStorage.getItem(DATA_SOURCE_STORAGE_KEY);
    return stored === "broker" ? "broker" : "official";
  } catch (error) {
    console.warn("Failed to restore data source", error);
    return "official";
  }
}

function saveDataSource() {
  try {
    window.localStorage.setItem(DATA_SOURCE_STORAGE_KEY, sourceState.selected);
  } catch (error) {
    console.warn("Failed to save data source", error);
  }
}

function restoreWatchLists() {
  try {
    const raw = window.localStorage.getItem(WATCH_LIST_STORAGE_KEY);
    if (!raw) return;
    const payload = JSON.parse(raw);
    Object.entries(payload).forEach(([key, codes]) => {
      if (watchLists[key] && Array.isArray(codes)) {
        watchLists[key] = new Set(codes.map(normalizeStockCodeInput).filter(Boolean));
      }
    });
  } catch (error) {
    console.warn("Failed to restore watch lists", error);
  }
}

function saveWatchLists({ sync = true } = {}) {
  try {
    window.localStorage.setItem(WATCH_LIST_STORAGE_KEY, JSON.stringify(watchListsPayload()));
  } catch (error) {
    console.warn("Failed to save watch lists", error);
  }
  if (sync) {
    watchListMutationVersion += 1;
    scheduleWatchListSync();
  }
}

function addCodeToWatchList(code, listKey = state.watchList) {
  const clean = normalizeStockCodeInput(code);
  const key = String(listKey || "1");
  const list = watchLists[key] || watchLists[1];
  if (!clean || !list) return false;
  if (list.has(clean)) {
    showToast(`${clean} 已在自選股清單 ${key}`);
    return false;
  }
  if (list.size >= MAX_WATCHLIST_CODES_PER_LIST) {
    showToast(`每份自選股最多 ${MAX_WATCHLIST_CODES_PER_LIST} 檔，請先移除一檔`);
    return false;
  }
  list.add(clean);
  saveWatchLists();
  return true;
}

function getActiveWatchStocks(listKey = state.watchList) {
  const activeList = watchLists[listKey] || watchLists[1];
  return stocks.filter((stock) => activeList.has(stock.code));
}

function getTrackedQuoteCodes() {
  const codes = new Set(stocks.map((stock) => normalizeStockCodeInput(stock.code)).filter(Boolean));
  Object.values(watchLists).forEach((list) => {
    list.forEach((code) => {
      const clean = normalizeStockCodeInput(code);
      if (clean) codes.add(clean);
    });
  });
  [state.selectedCode, state.technicalCode].forEach((code) => {
    const clean = normalizeStockCodeInput(code);
    if (clean) codes.add(clean);
  });
  // 有效的到價提醒也要抓報價：即使該檔已不在任何清單，仍要能觸發。
  priceAlertsState.alerts.forEach((alert) => {
    if (!alert.active) return;
    const clean = normalizeStockCodeInput(alert.code);
    if (clean) codes.add(clean);
  });
  // 庫存的持股也要抓報價：未實現損益要跟即時價配對。
  (tradesState.portfolio?.holdings || []).forEach((holding) => {
    const clean = normalizeStockCodeInput(holding.code);
    if (clean) codes.add(clean);
  });
  // 除息日賣光仍保有股利權利；當日有交易的代號也保留報價，才能顯示官方除息事件。
  const todayCompact = compactTradeDate(getTaiwanClockParts().isoDate);
  tradesState.records.forEach((record) => {
    if (tradeDateOf(record) !== todayCompact || !["buy", "sell"].includes(record.side)) return;
    const clean = normalizeStockCodeInput(record.code);
    if (clean) codes.add(clean);
  });
  return [...codes];
}

// 僅比較同一帳號、同一來源的相鄰前景查詢。走勢圖會省略重複價，不能拿來推算本輪變化。
let watchRound = new Map();
let watchSignalKey = "";
function recordWatchRound(quotes, now = marketNow(), scope = null) {
  const next = scope ? new Map(watchRound) : new Map();
  if (scope) for (const code of scope) next.delete(code);
  pulseScope = scope;
  if (isTaiwanMarketSession(new Date(now))) {
    for (const q of quotes) {
      const price = positivePriceOrNull(q.price);
      const stamp = Stock1Risk.quoteStamp(q.asOf);
      if (price === null || q.priceStale || nonTradePrice(q) || !["realtime", "broker-realtime"].includes(q.sourceKind)
          || quoteTimeWarning(stamp, now)) continue;
      const prior = watchRound.get(q.code);
      const comparable = prior && prior.source === q.source && prior.kind === q.sourceKind
        && prior.stamp.day === stamp.day && prior.stamp.ms <= stamp.ms && !quoteTimeWarning(prior.stamp, now);
      next.set(q.code, { stamp, price, source: q.source, kind: q.sourceKind,
        delta: comparable ? price - prior.price : 0 });
    }
  }
  watchRound = next;
  roundReceivedAt = now;
}

function quoteRoundStatus(stock, now, open) {
  const price = positivePriceOrNull(stock.price);
  const stamp = Stock1Risk.quoteStamp(stock.asOf);
  const unavailable = price === null || stock.riskQuote?.price === null;
  if (referencePrice(stock) && !stock.quoteMissing) return { warning: "參考價" };
  if (stock.priceOrigin === "yahoo" && !stock.quoteMissing) return { warning: "備援" };
  if (stock.priceOrigin === "broker-close" && !stock.quoteMissing) return { warning: "收盤" };
  if (!open) return { warning: unavailable ? "缺價" : "" };
  if (networkOffline || awaitingReconnect || quoteMonitor.failures) return { warning: "待更新" };
  if (unavailable) return { warning: "缺價" };
  if (stock.priceStale || stock.sourceKind === "daily-close") return { warning: "收盤" };
  const warning = quoteTimeWarning(stamp, now);
  if (warning) return { warning };
  const round = watchRound.get(stock.code);
  if (!round || round.price !== price || round.stamp.ms !== stamp.ms || round.source !== stock.source || round.kind !== stock.sourceKind) return { warning: "本輪未確認" };
  return { delta: round.delta };
}

function watchInsight(stock, now, open) {
  const status = quoteRoundStatus(stock, now, open);
  if (!open || status.warning) return status;
  let nearest = null;
  for (const alert of alertsForCode(stock.code)) {
    const distance = pendingDistance(alert, stock.price);
    if (distance?.near && (!nearest || distance.gap < nearest.gap)) nearest = distance;
  }
  return { delta: status.delta, nearest };
}

function watchSignals(stocksInList) {
  const now = new Date(marketNow());
  const open = isTaiwanMarketSession(now);
  return new Map(stocksInList.map(stock => [stock.code, watchInsight(stock, now.getTime(), open)]));
}

function stockMatchesWatchFilter(stock, filter = state.watchFilter, signals) {
  if (filter === "moved" || filter === "near" || filter === "review") {
    const info = signals?.get(stock.code) || watchInsight(stock, Date.now(), isTaiwanMarketSession());
    return Boolean(filter === "moved" ? info.delta : filter === "near" ? info.nearest : info.warning);
  }
  if (filter === "up") return stock.change > 0;
  if (filter === "down") return stock.change < 0;
  if (filter === "active") {
    return Math.abs(stock.change) >= 5 || stock.avgVol >= 3 || stock.turnover >= 5;
  }
  return true;
}

function getWatchFilterLabel(filter = state.watchFilter) {
  const labels = {
    all: "全部",
    up: "上漲",
    down: "下跌",
    active: "強波動",
    moved: "本輪變價",
    near: "接近提醒",
    review: "報價待查",
  };
  return labels[filter] || labels.all;
}

function getWatchStats(signals) {
  const activeStocks = getActiveWatchStocks();
  const visibleStocks = activeStocks.filter((stock) => stockMatchesWatchFilter(stock, state.watchFilter, signals));
  const upCount = activeStocks.filter((stock) => stock.change > 0).length;
  const downCount = activeStocks.filter((stock) => stock.change < 0).length;
  const activeCount = activeStocks.filter((stock) => stockMatchesWatchFilter(stock, "active")).length;
  const quoted = activeStocks.filter(stock => Number.isFinite(stock.change));
  const avgChange = quoted.length
    ? quoted.reduce((sum, stock) => sum + stock.change, 0) / quoted.length
    : null;
  const strongest = quoted.reduce((best, stock) => {
    if (!best || stock.change > best.change) return stock;
    return best;
  }, null);
  return { activeStocks, visibleStocks, upCount, downCount, activeCount, avgChange, strongest };
}

function getSelectedSource() {
  return sourceState.selected === "broker" ? "broker" : "official";
}

function getSelectedSourceLabel() {
  return getSelectedSource() === "broker" ? "券商資料" : "官方資料";
}

function getSourceQuery() {
  return `source=${encodeURIComponent(getSelectedSource())}`;
}

function isBrokerSourceReady() {
  const broker = sourceState.sources?.broker;
  return Boolean(broker?.configured && broker.available !== false);
}

function switchToOfficialFallback(message = "券商 API 未設定", { notify = false, refresh = false } = {}) {
  if (getSelectedSource() !== "official") crossSamples.clear();
  sourceState.selected = "official";
  saveDataSource();
  dataState.mode = "official";
  dataState.error = "";
  marketState.error = "";
  render();
  if (notify) showToast(`${message}，已改用官方資料`);
  if (refresh) {
    loadMarketSummary();
    loadMarketData();
  }
}

function isTaiwanMarketSession(date = new Date()) {
  const clock = getTaiwanClockParts(date);
  const stockSession = marketSessionState.stock;
  const calendarApplies = stockSession?.date === clock.isoDate && typeof stockSession.tradingDay === "boolean";
  if (calendarApplies && !stockSession.tradingDay) return false;
  if (!calendarApplies && (clock.weekday === 0 || clock.weekday === 6)) return false;
  return clock.minutes >= 9 * 60 && clock.minutes <= 13 * 60 + 35;
}

// 報價批次目前處在哪個時段。純函式：只讀時鐘與 marketSessionState，測試可傳固定 now 或整個覆寫。
// 日曆優先（今天且 tradingDay 為布林）、無日曆時週末啟發、「開盤」直接委派 isTaiwanMarketSession（不重寫第二套邊界），
// 其餘依 09:00 分成開盤前與收盤後。這是顯示口徑，不改任何價格合併、提醒觸發或輪詢規則。
function getQuoteSessionPhase(now = new Date()) {
  const clock = getTaiwanClockParts(now);
  const session = marketSessionState.stock;
  const calendarApplies = session?.date === clock.isoDate && typeof session.tradingDay === "boolean";
  if (calendarApplies && !session.tradingDay) return "holiday";
  if (!calendarApplies && (clock.weekday === 0 || clock.weekday === 6)) return "weekend";
  if (isTaiwanMarketSession(now)) return "open";
  return clock.minutes < 9 * 60 ? "pre-open" : "after-close";
}

// 一份口徑、四個出口（狀態列、來源 pill、資料可信度卡、更多→資料源明細）。
// 盤中字串與舊版一字不差；收盤後改稱「今日收盤」；開盤前／週末／休市改稱「最近行情 MM/DD」並用「取得」而非「更新」。
// realtimeCount 是 MIS 回了非 stale 價的檔數——收盤後它仍是「今天的最後成交」，不是「現在的即時」。
function describeQuoteBatch(phase = getQuoteSessionPhase()) {
  const realtime = dataState.realtimeCount || 0;
  const fallback = dataState.fallbackCount || 0;
  const latestIso = getCurrentTradeDate();
  const todayIso = getTaiwanClockParts().isoDate;
  // 收盤後但畫面上多數行情日不是今天（整批尚未更新），或根本沒有可核對的行情日：按最近行情標示，不冒稱今日收盤。
  const effective = phase === "after-close" && latestIso !== todayIso ? "stale-close" : phase;
  if (dataState.hasOtherFallback && fallback && (effective === "open" || effective === "after-close")) {
    const noun = effective === "open" ? "即時" : "今日收盤";
    const summary = noun + " " + realtime + " 檔 / 備援或缺價 " + fallback + " 檔";
    return { phase, noun, count: realtime, fallback, fallbackNoun: "備援或缺價", verb: effective === "open" ? "更新" : "取得",
      dateLabel: "", statusCount: summary, sourceMeta: summary, trustDetail: summary, moreDetail: summary };
  }
  if (effective === "open") {
    return {
      phase, noun: "即時", count: realtime, fallback, fallbackNoun: "收盤價", verb: "更新", dateLabel: "",
      statusCount: `即時 ${realtime} 檔${fallback ? `（${fallback} 檔為收盤價）` : ""}`,
      sourceMeta: `即時 ${realtime} 檔${fallback ? ` / 備援 ${fallback} 檔` : ""}`,
      trustDetail: `即時 ${realtime} 檔 / 收盤備援 ${fallback} 檔`,
      moreDetail: `${realtime} 檔即時 / ${fallback} 檔收盤備援`,
    };
  }
  if (effective === "after-close") {
    return {
      phase, noun: "今日收盤", count: realtime, fallback, fallbackNoun: "收盤備援", verb: "取得", dateLabel: compactDateLabel(todayIso),
      statusCount: `今日收盤 ${realtime} 檔${fallback ? `（${fallback} 檔為收盤備援）` : ""}`,
      sourceMeta: `今日收盤 ${realtime} 檔${fallback ? ` / 備援 ${fallback} 檔` : ""}`,
      trustDetail: `今日收盤 ${realtime} 檔 / 收盤備援 ${fallback} 檔`,
      moreDetail: `${realtime} 檔今日收盤 / ${fallback} 檔收盤備援`,
    };
  }
  const dateLabel = latestIso ? compactDateLabel(latestIso) : "";
  const noun = dateLabel ? `最近行情 ${dateLabel}` : "最近行情";
  const count = dataState.quoteCount || realtime + fallback;
  return {
    phase, noun, count, fallback: 0, fallbackNoun: "", verb: "取得", dateLabel,
    statusCount: `${noun} ・ ${count} 檔`,
    sourceMeta: `${noun} ${count} 檔`,
    trustDetail: `${noun} ・ ${count} 檔`,
    moreDetail: `${count} 檔最近行情${dateLabel ? `（${dateLabel}）` : ""}`,
  };
}

// 到價提醒等說明裡「用哪種價判斷」的名詞：盤中才是即時價。
function quotePriceNoun(phase = getQuoteSessionPhase()) {
  if (phase === "open") return "最新即時價";
  // 收盤後只有多數行情日確實是今天才叫今日收盤價；整批未更新或沒有可核對日期時與狀態列一致用「最近收盤價」。
  if (phase === "after-close" && getCurrentTradeDate() === getTaiwanClockParts().isoDate) return "今日收盤價";
  return "最近收盤價";
}

// 時段切換（例如 13:35 收盤）時 refreshLiveData 不再重繪，狀態列會停在「即時…更新」直到下次操作；
// 10 秒 tick 順便比對時段，只在變化時重畫狀態列（含來源 pill、scope note），不動其他畫面。
let lastQuotePhase = null;
function syncQuotePhaseCopy() {
  const phase = getQuoteSessionPhase();
  if (phase === lastQuotePhase) return false;
  lastQuotePhase = phase;
  renderDataStatus();
  return true;
}

// 更多→資料源：/api/market-session 回的開休市警告以前只存在 marketSessionState.warnings，沒人渲染。
function renderMarketSessionWarnings() {
  const warnings = (marketSessionState.warnings || []).filter(Boolean);
  if (!warnings.length) return "";
  return `<p class="more-session-warning" title="${escapeHtml(warnings.join("\n"))}">開休市狀態：${escapeHtml(warnings.slice(0, 2).join("；"))}${warnings.length > 2 ? `（另有 ${warnings.length - 2} 則）` : ""}</p>`;
}

// 盤中選股頁首的 scope note：非盤中不能再寫「即時・秒級更新」。
function renderScreenerScopeNote() {
  const lead = document.querySelector("[data-screener-scope-lead]");
  const cadence = document.querySelector("[data-screener-scope-cadence]");
  if (!lead || !cadence) return;
  const open = getQuoteSessionPhase() === "open";
  lead.textContent = open ? "即時" : "最近行情";
  cadence.textContent = !open ? "動能 · 非盤中不更新" :
    getSelectedSource() === "broker" ? "動能 · 券商手動更新" : "動能 · 約每 10 秒查詢";
}

async function ensureMarketSessionStatus({ force = false } = {}) {
  const today = getTaiwanClockParts().isoDate;
  const current = marketSessionState.stock;
  const sameDate = current?.date === today;
  const knownToday = sameDate && typeof current.tradingDay === "boolean";
  if (!force && knownToday) return current;
  if (!force && sameDate && marketSessionState.retryAt > Date.now()) return current;
  if (marketSessionState.loadingPromise) return marketSessionState.loadingPromise;
  marketSessionState.loadingPromise = fetchApi("/api/market-session")
    .then((payload) => {
      marketSessionState.stock = payload?.stock || null;
      marketSessionState.warnings = payload?.warnings || [];
      const known = typeof payload?.stock?.tradingDay === "boolean";
      marketSessionState.retryAt = Date.now() + (known ? 6 * 60 * 60e3 : 60e3);
      renderDataStatus();
      renderMarketPill();
      return marketSessionState.stock;
    })
    .catch(() => {
      marketSessionState.retryAt = Date.now() + 60e3;
      return marketSessionState.stock;
    })
    .finally(() => {
      marketSessionState.loadingPromise = null;
    });
  return marketSessionState.loadingPromise;
}

function isTaiwanFuturesNightSession(date = new Date()) {
  const clock = getTaiwanClockParts(date);
  // 期貨夜盤 15:00 到次日 05:00；凌晨時段屬於前一個交易日的夜盤。
  if (clock.minutes >= 15 * 60) return clock.weekday >= 1 && clock.weekday <= 5;
  if (clock.minutes <= 5 * 60) return clock.weekday >= 2 && clock.weekday <= 6;
  return false;
}

function clearWatchSelection() {
  state.watchSelection.clear();
}

function selectVisibleWatchStocks() {
  filterStocks("watchlist").forEach((stock) => state.watchSelection.add(stock.code));
}

function toggleWatchSelection(code) {
  if (state.watchSelection.has(code)) {
    state.watchSelection.delete(code);
  } else {
    state.watchSelection.add(code);
  }
}

function removeSelectedWatchStocks() {
  const list = watchLists[state.watchList] || watchLists[1];
  const visible = new Set(filterStocks("watchlist", watchSignals(getActiveWatchStocks())).map(s => s.code));
  const selectedCodes = [...state.watchSelection].filter((code) => list.has(code) && visible.has(code));
  if (!selectedCodes.length) return 0;
  selectedCodes.forEach((code) => list.delete(code));
  saveWatchLists();
  clearWatchSelection();
  if (selectedCodes.includes(state.selectedCode)) {
    const nextStock = stocks.find((item) => list.has(item.code));
    if (nextStock) {
      state.selectedCode = nextStock.code;
    }
  }
  return selectedCodes.length;
}

// priceOrigin 保留實際取價欄位。舊版回應沒有此欄時沿用原有來源及時效檢查。
function olderQuote(stock, quote) {
  return Stock1Quotes.olderQuote(stock, quote, marketNow());
}


function mergeOfficialQuote(stock, quote) {
  if (!stock || !quote || olderQuote(stock, quote)) return;
  const price = positivePriceOrNull(quote.price);
  const reference = referencePrice(quote);
  const riskPrice = nonTradePrice(quote) && quote.priceOrigin !== "daily-close" ? null : price;
  stock.riskQuote = Object.freeze({ code: stock.code, price: riskPrice, exchange: quote.exchange,
    source: quote.source, sourceKind: quote.sourceKind, asOf: quote.asOf, priceStale: quote.priceStale === true, official: true });
  stock.quoteMissing = price === null;
  if (price === null && positivePriceOrNull(stock.price) !== null) {
    // 整筆保留前次快照，絕不能將本輪的時間或來源套在舊價上。
    return;
  }
  stock.price = price;
  if (price !== null && !reference && stock.spark.at(-1) !== price) {
    stock.spark = [...stock.spark.slice(-13), price];
  }
  if (quote.name) stock.name = quote.name;
  const previous = positivePriceOrNull(quote.previousClose);
  const delta = price !== null && previous !== null ? price - previous : null;
  stock.priceChange = price === null ? null : (finiteNumberOrNull(quote.change) ?? delta);
  stock.change = price === null ? null : finiteNumberOrNull(quote.changePct)
    ?? (delta !== null ? delta / previous * 100 : null);
  stock.changeText = formatSignedPercent(stock.change);
  stock.signal = signalFromChange(stock.change);
  stock.unit = finiteNumberOrNull(quote.unitLots);
  stock.total = finiteNumberOrNull(quote.volumeLots);
  stock.turnover = finiteNumberOrNull(quote.turnoverPct);
  stock.official = true;
  stock.source = quote.source;
  stock.sourceKind = quote.sourceKind;
  stock.quoteIndustry = typeof quote.industry === "string" ? quote.industry.trim() : "";
  stock.technicalPeriod = quote.sourceKind === "technical-history" ? quote.technicalPeriod : null;
  stock.priceOrigin = quote.priceOrigin || null;
  stock.exchange = quote.exchange;
  stock.asOf = price !== null ? quote.asOf : "";
  stock.open = positivePriceOrNull(quote.open);
  stock.high = positivePriceOrNull(quote.high);
  stock.low = positivePriceOrNull(quote.low);
  stock.previousClose = previous;
  stock.corporateActionBaseline = quote.corporateActionBaseline === true;
  stock.priceStale = quote.priceStale === true;
  stock.dividend = quote.dividend || null;
}

// 成功回傳但缺列的個股也須失效。未請求的股票與策略訊號維持原樣。
function markMissingQuotes(codes, quotes, byCode) {
  const returned = new Set(quotes.map(q => q.code));
  for (const code of codes) {
    const stock = byCode.get(code);
    if (!returned.has(code) && stock && isQuoteBackedStock(stock)) mergeOfficialQuote(stock, { code });
  }
}

function isQuoteBackedStock(stock) {
  return ["realtime", "daily-close", "broker-realtime"].includes(stock?.sourceKind);
}

async function syncOfficialQuotesForCodes(codes) {
  const cleanCodes = [...new Set((codes || []).map((code) => normalizeStockCodeInput(code)).filter(Boolean))];
  if (!cleanCodes.length) return [];
  const payload = await fetchApi(`/api/quotes?codes=${encodeURIComponent(cleanCodes.join(","))}&source=official`);
  const quotes = Array.isArray(payload.quotes) ? payload.quotes : [];
  quotes.forEach(upsertStockFromQuote);
  if (payload.ok && Array.isArray(payload.quotes)) markMissingQuotes(cleanCodes, quotes, new Map(stocks.map(s => [s.code,s])));
  return quotes;
}

function findOvernightPick(code) {
  const clean = normalizeStockCodeInput(code);
  return Object.values(overnightState.groups || {})
    .flat()
    .find((pick) => pick.code === clean);
}

async function ensureStockForDetailCode(code) {
  const clean = normalizeStockCodeInput(code);
  if (!clean) return null;
  let stock = stocks.find((item) => item.code === clean);
  if (!isQuoteBackedStock(stock)) {
    try {
      await syncOfficialQuotesForCodes([clean]);
      stock = stocks.find((item) => item.code === clean);
    } catch {
      // Fall back to any already loaded local signal data below.
    }
  }
  if (!stock) {
    const pick = findOvernightPick(clean);
    if (pick) stock = upsertStockFromPick(pick);
  }
  // 盤後沒有自動刷新：新加入的股票補抓一次法人與融資券（伺服器端有快取，成本很低）。
  // 這兩個是不等待的背景載入：法人資料到了之後不做裸 render()（使用者可能已切到別頁、焦點停在某張卡上），
  // 改走受保護重繪，與 refreshSupplementalMarketData({ liveUpdate: true }) 同一做法。
  if (stock && !stock.institutional) {
    void loadInstitutionalData({ renderNow: false }).then((applied) => {
      if (applied && !document.hidden) renderLiveDataUpdate();
    });
  }
  if (stock && !stock.margin) loadMarginData();
  return stock || null;
}

function mergeInstitutionalRecord(record) {
  if (!record?.code) return;
  const stock = stocks.find((item) => item.code === record.code);
  if (stock) {
    stock.institutional = record;
  }
}

function upsertStockFromQuote(quote) {
  if (!quote?.code) return null;
  let stock = stocks.find((item) => item.code === quote.code);
  if (!stock) {
    const price = positivePriceOrNull(quote.price);
    const previousClose = positivePriceOrNull(quote.previousClose);
    const open = positivePriceOrNull(quote.open);
    const changePct = finiteNumberOrNull(quote.changePct);
    const unitLots = finiteNumberOrNull(quote.unitLots);
    const volumeLots = finiteNumberOrNull(quote.volumeLots);
    const turnoverPct = finiteNumberOrNull(quote.turnoverPct);
    // 只用時間順序確定的三個點（昨收→開盤→現價）當走勢圖起點；
    // 把最高/最低塞進序列會畫出沒發生過的價格路徑。
    const seedSpark = [previousClose, open, referencePrice(quote) ? null : price].filter((value) => value !== null);
    stock = {
      code: quote.code,
      name: quote.name || quote.code,
      price,
      change: changePct,
      changeText: formatSignedPercent(changePct),
      unit: unitLots,
      total: volumeLots,
      signal: signalFromChange(changePct),
      stage: 0,
      slope: 0,
      streak: finiteNumberOrNull(quote.transactions) ?? unitLots ?? 0,
      flow: volumeLots ?? 0,
      turnover: turnoverPct,
      // 報價 API 沒有 5 日均量比；寫 0 會讓量價摘要把「沒資料」畫成「均量比 0・量能一般」。
      avgVol: null,
      groups: ["watch"],
      strategies: ["官方查詢"],
      spark: seedSpark.length >= 2 ? seedSpark : price !== null && !referencePrice(quote) ? [price, price] : [],
    };
    stocks.push(stock);
  }
  if (!stock.strategies.includes("官方查詢")) {
    stock.strategies = [...stock.strategies, "官方查詢"];
  }
  mergeOfficialQuote(stock, quote);
  return stock;
}

function renderSourceSwitch() {
  const wrapper = document.querySelector(".source-switch");
  const meta = document.getElementById("sourceMeta");
  const selected = getSelectedSource();
  document.querySelectorAll("[data-source-option]").forEach((button) => {
    const isActive = button.dataset.sourceOption === selected;
    const sourceInfo = sourceState.sources?.[button.dataset.sourceOption];
    const isUnavailableBroker = button.dataset.sourceOption === "broker" && sourceInfo?.configured === false;
    button.classList.toggle("is-active", isActive);
    button.classList.toggle("is-disabled", isUnavailableBroker);
    button.setAttribute("aria-pressed", String(isActive));
    button.title = sourceInfo?.message || sourceInfo?.description || button.textContent.trim();
  });
  if (!meta || !wrapper) return;
  wrapper.classList.toggle("is-error", Boolean(dataState.error || sourceState.error) && selected === "broker");
  // 手機上兩顆大鈕收成一顆 pill（桌機 CSS 不顯示 pill）；標籤跟著目前來源。
  const pill = document.getElementById("sourcePill");
  if (pill) pill.textContent = selected === "broker" ? "券商 ▾" : "官方 ▾";
  if (selected === "broker") {
    const broker = sourceState.sources?.broker;
    meta.textContent = broker?.configured ? `券商 / 更新 ${dataState.lastUpdated || "尚未更新"}` : "券商 API 未設定";
    renderQuoteHealth();
    return;
  }
  if (dataState.lastUpdated) {
    meta.textContent = `官方 / ${describeQuoteBatch().sourceMeta} / ${dataState.lastUpdated}`;
  } else {
    meta.textContent = "官方 / 等待更新";
  }
  renderQuoteHealth();
}

function renderDataStatus() {
  const refreshStatus = document.getElementById("refreshStatus");
  const sourceStateEl = document.getElementById("sourceState");
  if (refreshStatus) {
    // 整輪更新失敗要**排在所有來源分支之前**。原本的順序是
    //   if (official && mode === "official") { …從不提失敗… } else if (broker) … else if (error) …
    // 而 dataState.mode 就是跟著選定來源走的（loadMarketData 成功與失敗都會設成 source），
    // 所以第一個分支永遠命中，後面那兩條 `else if (dataState.error)` / `else` 是**死碼**
    // ——「官方行情更新失敗」這句話寫在程式裡，但一次都沒有機會顯示出來。
    //
    // 使用者實際看到的是「官方行情 ・ 即時 0 檔 ・ 10:12:33 更新」：時間戳停在最後一次成功，
    // 「即時 0 檔」讀起來像今天比較冷清，tooltip 還寫著「盤中每 10 秒自動更新」。
    // 筆電睡一下醒來、不小心關掉跑 npm start 的視窗都會踩到，而且每 10 秒重算一次同一句謊。
    if (quoteMonitor.progress) {
      const { finished, total, failed } = quoteMonitor.progress;
      refreshStatus.textContent = `已回應 ${finished}/${total} 批` + (failed ? ` ・ 失敗 ${failed} 檔` : "");
      refreshStatus.title = "各批分開更新，請核對個股報價時間。";
    } else if (dataState.failedSince) {
      const frozen = dataState.lastUpdated
        ? `畫面停在 ${dataState.lastUpdated} 的價格`
        : "尚未取得任何行情";
      refreshStatus.textContent = `${getSelectedSourceLabel()}更新失敗 ・ ${frozen}`;
      // title 是純文字屬性，不吃 markdown——寫 ** 只會變成字面上的星號。
      refreshStatus.title = `從 ${dataState.failedSince} 起連續更新失敗：${dataState.error || "原因不明"}。`
        + (dataState.lastUpdated
          // 有舊價可看：重點是「這些數字不是現在的」。
          ? `\n畫面上的價格與漲跌都停在 ${dataState.lastUpdated}，不是現在的行情。`
          // 從頭到尾沒成功過：畫面上根本沒有價格，不能說「停在某個時間」。
          : "\n這次連線之後一直沒有取得行情，畫面上沒有可用的價格。")
        + "\n這段期間到價提醒也不會觸發。"
        + "\n請確認跑 npm start 的視窗還開著、網路正常，然後按「重新整理」。";
    } else if (getSelectedSource() === "official" && dataState.mode === "official") {
      const today = getTaiwanClockParts().isoDate;
      const closedToday = marketSessionState.stock?.date === today && marketSessionState.stock?.tradingDay === false;
      const closedLabel = closedToday
        ? `今日休市${marketSessionState.stock.holidayName ? `（${marketSessionState.stock.holidayName}）` : ""}`
        : "";
      // 2026-09-09（CUA-04）：時段口徑。舊版不分盤中／盤後一律「即時 N 檔 ・ HH:MM:SS 更新」，
      // 凌晨看到「即時 44」得自己去對明細的「最後成交 09/08」。盤中字串維持不變（既有測試釘住）。
      const phase = closedToday ? "holiday" : getQuoteSessionPhase();
      const batch = describeQuoteBatch(phase);
      const calendarKnown = marketSessionState.stock?.date === today && typeof marketSessionState.stock?.tradingDay === "boolean";
      const calendarNote = calendarKnown ? "" : "（開休市日曆尚未確認）";
      const sourceName = dataState.source || "官方資料";
      // 資料到了、但部分即時源失敗（realtimeError）也要有出口：以前這句話只存在於 payload 裡，
      // 狀態列從頭到尾不提，使用者只會看到「即時 N 檔」比平常少。
      const partialText = dataState.error ? " ・ 部分即時源失敗" : "";
      refreshStatus.textContent = closedToday
        ? `${closedLabel} ・ ${batch.dateLabel ? `行情 ${batch.dateLabel}` : '行情日期未知'} ・ 取得 ${dataState.lastUpdated || "載入中"}${partialText}`
        : dataState.lastUpdated
          ? `官方行情 ・ ${batch.statusCount}${partialText} ・ ${dataState.lastUpdated} ${batch.verb}`
          : "官方行情 ・ 載入中…";
      const dateText = batch.dateLabel ? `（${batch.dateLabel}）` : "";
      const phaseTitle = batch.phase === "open"
        ? `來源：${sourceName}。盤中每 10 秒自動更新；策略與選股欄位為本機推估，價格以官方行情為準。`
        : batch.phase === "after-close" && batch.noun === "今日收盤"
          ? `來源：${sourceName}。今日已收盤${calendarNote}；這些是今天的最後成交／收盤價，不再每 10 秒變動。下一交易日 09:00 起恢復盤中更新。`
          : batch.phase === "after-close"
            ? `來源：${sourceName}。今日已收盤${calendarNote}；${batch.dateLabel ? `畫面上多數行情日期是 ${batch.dateLabel}，不是今天` : "畫面上的行情日期無法確認為今天"}，請依個股日期判讀。`
            : batch.phase === "pre-open"
              ? `來源：${sourceName}。尚未開盤${calendarNote}；畫面是前一交易日${dateText}的最後成交／收盤價。09:00 開盤後每 10 秒更新。`
              : `來源：${sourceName}。非交易日${calendarNote}；畫面是最近交易日${dateText}的收盤價。`;
      refreshStatus.title = closedToday
        ? `${closedLabel}；個股不做 10 秒輪詢，畫面顯示最近交易日行情。期貨夜盤另依期交所行情判定。`
        : phaseTitle + (dataState.error ? `\n${dataState.error}（其餘檔位仍是這一輪取得的）` : "");
    } else if (getSelectedSource() === "broker") {
      refreshStatus.textContent = `券商行情 ・ ${dataState.error || (dataState.lastUpdated ? `${dataState.lastUpdated} 更新` : "等待更新")}`;
      refreshStatus.title = "個股報價來自富邦行情；指數與歷史資料仍使用官方來源。";
    } else {
      // 剩下的只有「剛切換來源、這個來源還沒有資料」這個過渡狀態
      // ——真正的失敗已經被最上面那條接走了。原本這裡有一條 `else if (dataState.error)`
      // 會印「官方行情更新失敗」，但它永遠輪不到（第一個分支必定命中），是死碼；
      // 而在切換來源的過渡窗口裡，dataState.error 可能還是**前一個來源**留下的，印出來反而誤導。
      refreshStatus.textContent = `${getSelectedSourceLabel()} ・ 等待更新`;
      refreshStatus.title = "正在切換資料來源。";
    }
  }
  if (sourceStateEl) {
    sourceStateEl.textContent = getSelectedSourceLabel();
  }
  renderSourceSwitch();
  renderScreenerScopeNote();
}

function formatMarketMove(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return "N/A";
  if (!signedDirection(number)) return "0";
  const rounded = Math.abs(number) >= 100 ? number.toFixed(0) : number.toFixed(2).replace(/\.?0+$/, "");
  return `${number > 0 ? "+" : ""}${rounded}`;
}

function renderMarketPill() {
  const button = document.getElementById("marketPill");
  const label = document.getElementById("marketLabel");
  const value = button?.querySelector("strong");
  if (!button || !label || !value) return;

  const market = marketState.markets[marketState.selected];
  button.classList.remove("is-up", "is-down", "is-flat", "is-stale");
  if (!market) {
    label.textContent = marketState.selected === "tx" ? "台指" : "加權";
    value.textContent = "N/A";
    button.classList.add("is-stale");
    button.title = marketState.error || "官方市場資料尚未載入";
    return;
  }

  const isNonRealtimeMarket = market.realtime === false || market.sourceKind === "daily-futures";
  if (market.stale || isNonRealtimeMarket) {
    const staleLabel = market.key === "tx" ? "台指期" : market.label || "市場";
    const staleReason =
      market.staleReason ||
      `${market.freshnessLabel || market.source || "目前資料"}不是盤中即時行情`;
    const staleDateLabel = compactDateLabel(market.asOf);
    label.textContent = staleLabel;
    value.textContent = staleDateLabel && staleDateLabel !== "--" ? `${staleDateLabel}資料` : "非即時";
    button.classList.add("is-stale");
    button.title = `${staleLabel}目前不是即時行情：${staleReason}。點一下可切換加權/台指。`;
    button.setAttribute("aria-label", `${staleLabel}目前不是即時行情，畫面顯示的是${value.textContent}`);
    return;
  }

  const change = Number(market.change);
  const direction = signedDirection(change);
  const arrow = direction > 0 ? "▲" : direction < 0 ? "▼" : "▬";
  label.textContent = market.label || (market.key === "taiex" ? "加權" : "台指");
  value.textContent = `${arrow} ${formatMarketMove(change)}`;
  button.classList.add(direction > 0 ? "is-up" : direction < 0 ? "is-down" : "is-flat");
  const pct = Number.isFinite(Number(market.changePct)) ? `${Number(market.changePct).toFixed(2)}%` : "N/A";
  const baselineNote = market.session === "夜盤" ? "／夜盤漲跌以最近日盤結算價為基準（與加權的昨收基準不同）" : "";
  button.title = `${market.name || label.textContent} ${formatNumber(market.price || 0)} / ${formatMarketMove(change)} (${pct}) / ${market.source || ""} / ${market.asOf || ""}${baselineNote}`;
  button.setAttribute("aria-label", `${label.textContent} ${formatMarketMove(change)} ${pct}`);
}

let marketSummaryRequestSeq = 0;

async function loadMarketSummary({ notify = false, renderNow = true } = {}) {
  void ensureMarketSessionStatus();
  const requestId = ++marketSummaryRequestSeq;
  const source = getSelectedSource();
  try {
    const payload = await fetchApi(`/api/markets?${getSourceQuery()}`);
    if (requestId !== marketSummaryRequestSeq || source !== getSelectedSource()) return;
    if (!payload.ok || !payload.markets) throw new Error(payload.error || "市場資料更新失敗");
    marketState.markets = payload.markets || {};
    marketState.source = payload.source || "";
    marketState.lastUpdated = formatLocalTime(payload.generatedAt);
    marketState.error = "";
    marketState.warnings = payload.warnings || [];
    if (renderNow) render();
    if (notify) showToast("市場指數已更新");
    return true;
  } catch (error) {
    if (requestId !== marketSummaryRequestSeq || source !== getSelectedSource()) return false;
    if (handleAuthRequired(error)) return false;
    if (source === "broker") {
      switchToOfficialFallback(error.message || "券商行情失敗", { notify: true, refresh: true });
      return false;
    }
    marketState.markets = source === "broker" ? {} : marketState.markets;
    marketState.source = getSelectedSourceLabel();
    marketState.error = error.message;
    if (renderNow) render();
    if (notify) showToast("市場指數更新失敗");
    return true;
  }
}

let sourceStatusRequestSeq = 0;
async function loadSourceStatus() {
  const requestId = ++sourceStatusRequestSeq;
  const scope = authState.user ? captureAuthScope() : null;
  sourceState.loading = true;
  try {
    const payload = await fetchApi("/api/sources");
    if (requestId !== sourceStatusRequestSeq || (scope && !isCurrentAuthScope(scope))) return;
    sourceState.sources = payload.sources || {};
    sourceState.error = "";
  } catch (error) {
    if (requestId !== sourceStatusRequestSeq || (scope && !isCurrentAuthScope(scope))) return;
    if (handleAuthRequired(error)) return;
    sourceState.error = error.message;
  } finally {
    if (requestId === sourceStatusRequestSeq && !(scope && !isCurrentAuthScope(scope))) {
      sourceState.loading = false;
      if (getSelectedSource() === "broker" && !isBrokerSourceReady()) {
        switchToOfficialFallback(sourceState.sources?.broker?.message || "券商 API 未設定");
      } else {
        renderSourceSwitch();
      }
    }
  }
}

async function loadBrokerSettings() {
  if (!authState.user) return;
  const scope = captureAuthScope();
  brokerSettingsState.loading = true;
  try {
    const payload = await fetchApi("/api/broker/settings");
    if (!isCurrentAuthScope(scope)) return;
    brokerSettingsState.status = payload;
    brokerSettingsState.loaded = true;
    brokerSettingsState.error = "";
  } catch (error) {
    if (!isCurrentAuthScope(scope)) return;
    if (!handleAuthRequired(error)) brokerSettingsState.error = error.message;
  } finally {
    if (isCurrentAuthScope(scope)) {
      brokerSettingsState.loading = false;
      renderMorePanel();
    }
  }
}

async function saveBrokerSettingsFromForm(form) {
  if (!authState.user) return;
  const scope = captureAuthScope();
  brokerSettingsState.saving = true;
  brokerSettingsState.error = "";
  brokerSettingsState.testMessage = "";
  renderMorePanel();
  const formData = new FormData(form);
  try {
    const payload = await fetchApi("/api/broker/settings", {
      method: "POST",
      body: JSON.stringify({
        provider: "fubon",
        personalId: formData.get("personalId"),
        password: formData.get("password"),
        certPath: formData.get("certPath"),
        certPassword: formData.get("certPassword"),
      }),
    });
    if (!isCurrentAuthScope(scope)) return;
    brokerSettingsState.status = payload;
    brokerSettingsState.loaded = true;
    await loadSourceStatus();
    if (!isCurrentAuthScope(scope)) return;
    showToast("富邦 API 設定已儲存");
  } catch (error) {
    if (!isCurrentAuthScope(scope)) return;
    if (!handleAuthRequired(error)) brokerSettingsState.error = error.message;
  } finally {
    if (isCurrentAuthScope(scope)) {
      brokerSettingsState.saving = false;
      renderMorePanel();
    }
  }
}

async function deleteBrokerSettings() {
  if (!authState.user) return;
  const scope = captureAuthScope();
  brokerSettingsState.saving = true;
  brokerSettingsState.error = "";
  brokerSettingsState.testMessage = "";
  renderMorePanel();
  try {
    const payload = await fetchApi("/api/broker/settings", { method: "DELETE" });
    if (!isCurrentAuthScope(scope)) return;
    brokerSettingsState.status = payload;
    sourceState.selected = "official";
    saveDataSource();
    await loadSourceStatus();
    if (!isCurrentAuthScope(scope)) return;
    showToast("已清除券商 API 設定，切回官方資料");
  } catch (error) {
    if (!isCurrentAuthScope(scope)) return;
    if (!handleAuthRequired(error)) brokerSettingsState.error = error.message;
  } finally {
    if (isCurrentAuthScope(scope)) {
      brokerSettingsState.saving = false;
      renderMorePanel();
    }
  }
}

async function testBrokerSettings() {
  if (!authState.user) return;
  const scope = captureAuthScope();
  brokerSettingsState.testing = true;
  brokerSettingsState.error = "";
  brokerSettingsState.testMessage = "測試中...";
  renderMorePanel();
  try {
    const payload = await fetchApi("/api/broker/test", {
      method: "POST",
      body: JSON.stringify({ code: state.selectedCode || "2330" }),
    });
    if (!isCurrentAuthScope(scope)) return;
    brokerSettingsState.testMessage = payload.ok
      ? `測試成功：${payload.quotes?.[0]?.name || state.selectedCode} ${formatNumber(Number(payload.quotes?.[0]?.price || 0))}`
      : payload.message || payload.error || "測試失敗";
  } catch (error) {
    if (!isCurrentAuthScope(scope)) return;
    if (!handleAuthRequired(error)) {
      brokerSettingsState.testMessage = "";
      brokerSettingsState.error = error.message;
    }
  } finally {
    if (isCurrentAuthScope(scope)) {
      brokerSettingsState.testing = false;
      renderMorePanel();
    }
  }
}

function renderBrokerSettingsPanel() {
  const status = brokerSettingsState.status || {};
  const isConfigured = Boolean(status.configured);
  const currentUser = authState.user;
  const statusText = brokerSettingsState.loading
    ? "讀取中"
    : isConfigured
      ? "已設定"
      : "未設定";
  const maskedUser = status.username || "尚未設定";
  const updatedAt = status.updatedAt ? formatLocalTime(status.updatedAt) : "尚未儲存";
  const certStatus = !status.certPathSet
    ? "未設定"
    : status.certPathExists
      ? "已放在 .data/certs/ ✓"
      : status.certPathHint
        ? `需重新儲存 ✗（${status.certPathHint}）`
        : "在 .data/certs/ 找不到檔案 ✗";
  const weakEncryptionNote = status.weakEncryption
    ? `<p class="api-warning">這台伺服器還沒設定 APP_SECRET，券商憑證會以公開的預設金鑰加密（等同明文），所以儲存會被拒絕。先在終端機執行 <code>npm run secret</code>，把結果寫進專案根目錄 <code>.env</code> 的 <code>APP_SECRET=</code>，重啟伺服器後再回來儲存。</p>`
    : "";
  return `
    <header>
      <span class="more-kicker">選用的進階資料來源</span>
      <h2>富邦 API 設定與申請教學</h2>
    </header>
    <p>不申請也完全能用：App 預設的官方資料已涵蓋所有功能。申請富邦行情 API 後，「個股報價」會改走富邦、延遲更低；只讀行情，<strong>不會下單、不碰庫存帳務</strong>。每個帳號各自設定自己的富邦資料。</p>
    <dl>
      <div><dt>目前帳號</dt><dd>${escapeHtml(currentUser?.displayName || currentUser?.username || "未登入")}</dd></div>
      <div><dt>券商狀態</dt><dd>${escapeHtml(statusText)}</dd></div>
      <div><dt>更新時間</dt><dd>${escapeHtml(updatedAt)}</dd></div>
      <div><dt>遮罩帳號</dt><dd>${escapeHtml(maskedUser)}</dd></div>
      <div><dt>資料來源</dt><dd>${escapeHtml(getSelectedSourceLabel())}</dd></div>
      <div><dt>憑證檔</dt><dd>${escapeHtml(certStatus)}</dd></div>
    </dl>

    <h3 class="broker-guide-title">一、去哪裡申請、怎麼申請</h3>
    <ol class="api-step-list">
      <li><strong>1. 要先有富邦證券帳戶</strong><span>還沒有的話先到富邦證券完成開戶（可線上開戶）。API 綁的是你的證券帳戶本人。</span></li>
      <li><strong>2. 到官網申請「新一代 API」服務</strong><span>登入富邦證券官網 → 交易 API 專區，線上簽署 API 服務申請。我們只看行情，<strong>不需要開通下單權限</strong>。</span></li>
      <li><strong>3. 申請電子憑證</strong><span>依官網指示用憑證工具申請「電子憑證」，過程會請你自訂一組<strong>憑證密碼</strong>，完成後會在電腦上產生一個<strong>憑證檔（.pfx）</strong>——記住存放位置和密碼，等下都要用。</span></li>
      <li><strong>4. 確認行情權限已生效</strong><span>申請完成後通常當天～隔個工作天生效。有問題直接看官方文件或打富邦客服。</span></li>
    </ol>
    <div class="api-provider-grid">
      <article>
        <strong>官方申請與文件入口</strong>
        <span>申請步驟、憑證工具下載、常見問題都在富邦官方的交易 API 專區。</span>
        <a href="https://www.fbs.com.tw/TradeAPI/docs/key/" target="_blank" rel="noreferrer">富邦 API 申請說明</a>
        <a href="https://www.fbs.com.tw/TradeAPI/docs/market-data/intro/" target="_blank" rel="noreferrer">富邦行情 API 文件</a>
      </article>
      <article>
        <strong>二、申請完成後你會有這四樣</strong>
        <span>1️⃣ 身分證字號（＝API 登入 ID）　2️⃣ 富邦的網路交易密碼　3️⃣ 憑證檔 .pfx（一個檔案）　4️⃣ 你自訂的憑證密碼。富邦不是發 API Key，就是用這四樣登入。</span>
      </article>
    </div>

    <h3 class="broker-guide-title">三、回到這個 App 怎麼串</h3>
    <ol class="api-step-list">
      <li><strong>1. 把憑證檔放到「跑網站的那台電腦」的 <code>.data/certs/</code> 資料夾</strong><span>API 連線是後端伺服器發出的，所以 .pfx 檔要放在跑這個網站的電腦裡：專案資料夾底下的 <code>.data\\certs\\</code>（沒有就自己建一個）。下面「憑證檔名」只填檔名（例如 <code>我的憑證.pfx</code>），<strong>不接受其他位置的完整路徑</strong>。</span></li>
      <li><strong>2. 登入自己的帳號，填好下面四欄 → 儲存</strong><span>密碼與憑證密碼會在後端加密保存，不會回傳到任何人的瀏覽器。</span></li>
      <li><strong>3. 按「測試行情」</strong><span>成功會顯示一檔股票的即時報價；失敗會顯示原因（最常見：路徑打錯、憑證密碼錯、API 還沒生效）。</span></li>
      <li><strong>4. 把頂部的資料來源切到「券商資料」</strong><span>之後個股報價就走富邦。任何時候都能切回官方資料。</span></li>
    </ol>
    ${weakEncryptionNote}
    <form class="broker-settings-form" data-broker-settings-form autocomplete="off">
      <label>
        <span>身分證字號 / 富邦登入 ID</span>
        <input name="personalId" type="text" autocomplete="off" placeholder="${isConfigured ? "已儲存，重新輸入才會覆蓋" : "例如 A123456789"}" />
      </label>
      <label>
        <span>富邦登入密碼</span>
        <input name="password" type="password" autocomplete="new-password" placeholder="${isConfigured ? "已儲存，重新輸入才會覆蓋" : "輸入富邦登入密碼"}" />
      </label>
      <label>
        <span>憑證檔名（放在 .data/certs/ 裡）</span>
        <input name="certPath" type="text" autocomplete="off" placeholder="例如 我的憑證.pfx" />
      </label>
      <label>
        <span>憑證密碼</span>
        <input name="certPassword" type="password" autocomplete="new-password" placeholder="${isConfigured ? "已儲存，重新輸入才會覆蓋" : "輸入憑證密碼"}" />
      </label>
      <div class="broker-form-actions">
        <button class="more-primary" type="submit" ${brokerSettingsState.saving ? "disabled" : ""}>${brokerSettingsState.saving ? "儲存中..." : "儲存富邦設定"}</button>
        <button class="watch-secondary-action" data-action="test-broker" type="button" ${brokerSettingsState.testing || !isConfigured ? "disabled" : ""}>${brokerSettingsState.testing ? "測試中..." : "測試行情"}</button>
        <button class="watch-secondary-action" data-action="delete-broker" type="button" ${brokerSettingsState.saving || !isConfigured ? "disabled" : ""}>清除設定</button>
        <button class="watch-secondary-action" data-action="logout" type="button">登出</button>
      </div>
    </form>
    ${brokerSettingsState.error ? `<p class="api-warning">${escapeHtml(brokerSettingsState.error)}</p>` : ""}
    ${brokerSettingsState.testMessage ? `<p class="api-success">${escapeHtml(brokerSettingsState.testMessage)}</p>` : ""}

    <h3 class="broker-guide-title">四、串接成功後，會有什麼不一樣</h3>
    <dl>
      <div><dt>個股報價</dt><dd>改走富邦行情（更即時）</dd></div>
      <div><dt>市場指數</dt><dd>仍用官方（加權/台指期）</dd></div>
      <div><dt>K線/法人/融資券</dt><dd>仍用官方資料</dd></div>
      <div><dt>來源標示</dt><dd>頂部顯示「券商資料」</dd></div>
      <div><dt>富邦連線失敗時</dt><dd>自動切回官方並提示</dd></div>
      <div><dt>下單功能</dt><dd>沒有，永遠只讀行情</dd></div>
    </dl>
    <p class="api-warning">安全提醒：憑證檔代表你的證券身分，只放在自己人管理的電腦上，不要傳到聊天群或雲端硬碟；建議在富邦只開通「行情」權限。密碼與憑證密碼經 APP_SECRET 加密後存在後端，網頁不會回填顯示。</p>
  `;
}

async function loadAdminUsers() {
  if (authState.user?.role !== "admin") return;
  const scope = captureAuthScope();
  adminUsersState.loading = true;
  try {
    const payload = await fetchApi("/api/admin/users");
    if (!isCurrentAuthScope(scope)) return;
    adminUsersState.users = payload.users || [];
    adminUsersState.loaded = true;
    adminUsersState.error = "";
  } catch (error) {
    if (!isCurrentAuthScope(scope)) return;
    if (!handleAuthRequired(error)) adminUsersState.error = error.message;
  } finally {
    if (isCurrentAuthScope(scope)) {
      adminUsersState.loading = false;
      renderMorePanel();
    }
  }
}

async function createAdminUserFromForm(form) {
  if (authState.user?.role !== "admin") return;
  const scope = captureAuthScope();
  adminUsersState.creating = true;
  adminUsersState.error = "";
  renderMorePanel();
  const formData = new FormData(form);
  try {
    await fetchApi("/api/admin/users", {
      method: "POST",
      body: JSON.stringify({
        username: formData.get("username"),
        displayName: formData.get("displayName"),
        password: formData.get("password"),
        role: formData.get("role"),
      }),
    });
    if (!isCurrentAuthScope(scope)) return;
    showToast("帳號已建立");
    await loadAdminUsers();
  } catch (error) {
    if (!isCurrentAuthScope(scope)) return;
    if (!handleAuthRequired(error)) adminUsersState.error = error.message;
  } finally {
    if (isCurrentAuthScope(scope)) {
      adminUsersState.creating = false;
      renderMorePanel();
    }
  }
}

async function changeOwnPasswordFromForm(form) {
  if (!authState.user) return;
  const scope = captureAuthScope();
  const formData = new FormData(form);
  try {
    await fetchApi("/api/auth/password", {
      method: "POST",
      body: JSON.stringify({
        currentPassword: formData.get("currentPassword"),
        newPassword: formData.get("newPassword"),
      }),
    });
    if (!isCurrentAuthScope(scope)) return;
    form.reset();
    showToast("密碼已更新；你在其他裝置的登入已登出，需用新密碼重新登入");
  } catch (error) {
    if (!isCurrentAuthScope(scope)) return;
    if (!handleAuthRequired(error)) showToast(`密碼更新失敗：${error.message}`);
  }
}

async function resetAdminUserPassword(userId, username) {
  if (authState.user?.role !== "admin") return;
  const next = window.prompt(`重設「${username}」的密碼（至少 8 個字）：`);
  if (next === null) return;
  const scope = captureAuthScope();
  try {
    await fetchApi("/api/admin/users", {
      method: "PATCH",
      body: JSON.stringify({ id: userId, password: next }),
    });
    if (!isCurrentAuthScope(scope)) return;
    showToast(`已重設 ${username} 的密碼，該帳號所有裝置需重新登入`);
  } catch (error) {
    if (!isCurrentAuthScope(scope)) return;
    if (!handleAuthRequired(error)) showToast(`重設失敗：${error.message}`);
  }
}

async function deleteAdminUser(userId, username) {
  if (authState.user?.role !== "admin") return;
  const sure = window.confirm(`確定刪除帳號「${username}」？\n他的自選股、到價提醒、交易紀錄會一併刪除，無法復原。`);
  if (!sure) return;
  const scope = captureAuthScope();
  try {
    const payload = await fetchApi(`/api/admin/users?id=${encodeURIComponent(userId)}`, { method: "DELETE" });
    if (!isCurrentAuthScope(scope)) return;
    adminUsersState.users = payload.users || [];
    showToast(`已刪除帳號 ${username}`);
    renderMorePanel();
  } catch (error) {
    if (!isCurrentAuthScope(scope)) return;
    if (!handleAuthRequired(error)) showToast(`刪除失敗：${error.message}`);
  }
}

const notesFeedState = {
  loaded: false,
  loading: false,
  notes: [],
  error: "",
};

async function loadNotesFeed() {
  if (notesFeedState.loading) return;
  notesFeedState.loading = true;
  try {
    const payload = await fetchApi("/api/notes/recent?limit=20");
    notesFeedState.notes = payload.notes || [];
    notesFeedState.error = "";
    notesFeedState.loaded = true;
  } catch (error) {
    if (!handleAuthRequired(error)) notesFeedState.error = error.message;
  } finally {
    notesFeedState.loading = false;
    renderMorePanel();
  }
}

function renderNotesFeedPanel() {
  const notes = notesFeedState.notes || [];
  const list = notes.length
    ? notes
        .map((note) => `
          <button class="note-feed-item" data-note-open="${escapeHtml(note.code)}" type="button">
            <div class="note-meta">
              <strong>${escapeHtml(note.userName || "")}</strong>
              <em>${escapeHtml(note.name || "")} ${escapeHtml(note.code)}</em>
              <span>${escapeHtml(formatLocalTime(note.createdAt))}</span>
            </div>
            <p>${escapeHtml(note.text)}</p>
          </button>
        `)
        .join("")
    : `<p class="notes-hint">${notesFeedState.loading ? "載入中..." : "目前還沒有任何備註。點開個股，在右側面板留下第一則吧。"}</p>`;
  return `
    <header>
      <span class="more-kicker">大家的看法</span>
      <h2>共享備註動態</h2>
    </header>
    <p>所有帳號在個股上留的備註都會列在這裡，點一則可直接打開那檔股票。${authState.user ? "" : "瀏覽不用登入；要留言才需要登入。"}</p>
    ${notesFeedState.error ? `<p class="api-warning">${escapeHtml(notesFeedState.error)}</p>` : ""}
    <div class="note-feed-list">${list}</div>
    <button class="watch-secondary-action" data-action="reload-notes-feed" type="button">重新整理</button>
  `;
}

function getOvernightSignalCount() {
  if (!overnightState.groups) return 0;
  return Object.values(overnightState.groups).reduce((total, group) => {
    return total + (Array.isArray(group) ? group.length : 0);
  }, 0);
}

function renderAccountManagementPanel() {
  const isAdmin = authState.user?.role === "admin";
  const users = adminUsersState.users || [];
  const currentName = authState.user?.displayName || authState.user?.username || "未登入";
  const secretStatus = authState.warnings?.defaultAppSecret ? "未設定" : "已設定";
  const passwordStatus = authState.warnings?.defaultAdminPassword ? "仍是預設密碼" : "已變更";

  return `
    <header>
      <span class="more-kicker">帳號管理</span>
      <h2>建立朋友帳號</h2>
    </header>
    <p>你和朋友不要共用 admin。每個帳號會分開保存自選股、資料來源、券商 API 設定；admin 只拿來管理帳號。</p>
    <dl>
      <div><dt>目前登入</dt><dd>${escapeHtml(currentName)}</dd></div>
      <div><dt>權限</dt><dd>${escapeHtml(authState.user?.role || "user")}</dd></div>
      <div><dt>APP_SECRET</dt><dd>${secretStatus}</dd></div>
      <div><dt>admin 密碼</dt><dd>${passwordStatus}</dd></div>
      <div><dt>資料保存</dt><dd>後端資料庫</dd></div>
      <div><dt>公開註冊</dt><dd>關閉</dd></div>
    </dl>
    ${authState.user ? `
      <form class="broker-settings-form self-password-form" data-password-form autocomplete="off">
        <label>
          <span>目前密碼</span>
          <input name="currentPassword" type="password" autocomplete="current-password" required />
        </label>
        <label>
          <span>新密碼</span>
          <input name="newPassword" type="password" autocomplete="new-password" minlength="8" required />
        </label>
        <div class="broker-form-actions">
          <button class="more-primary" type="submit">修改我的密碼</button>
        </div>
      </form>
    ` : ""}
    ${isAdmin ? `
      <form class="broker-settings-form" data-admin-user-form autocomplete="off">
        <label>
          <span>朋友帳號</span>
          <input name="username" type="text" placeholder="friend01" required />
        </label>
        <label>
          <span>顯示名稱</span>
          <input name="displayName" type="text" placeholder="朋友名稱" />
        </label>
        <label>
          <span>初始密碼</span>
          <input name="password" type="password" autocomplete="new-password" minlength="8" required />
        </label>
        <label>
          <span>權限</span>
          <select name="role">
            <option value="user">一般使用者</option>
            <option value="admin">管理者</option>
          </select>
        </label>
        <div class="broker-form-actions">
          <button class="more-primary" type="submit" ${adminUsersState.creating ? "disabled" : ""}>${adminUsersState.creating ? "建立中..." : "建立帳號"}</button>
          <button class="watch-secondary-action" data-action="reload-users" type="button">重新整理</button>
          <button class="watch-secondary-action" data-action="logout" type="button">登出</button>
        </div>
      </form>
      <section class="user-list-panel">
        ${users.map((user) => {
          const isSelf = user.id === authState.user?.id;
          return `
          <div class="user-row">
            <div class="user-row-main">
              <strong>${escapeHtml(user.displayName || user.username)}${isSelf ? "（自己）" : ""}</strong>
              <span>${escapeHtml(user.username)} / ${escapeHtml(user.role)}</span>
            </div>
            <div class="user-row-actions">
              <button class="watch-secondary-action" data-admin-reset="${escapeHtml(user.id)}" data-admin-username="${escapeHtml(user.username)}" type="button">重設密碼</button>
              ${isSelf ? "" : `<button class="watch-secondary-action is-danger" data-admin-delete="${escapeHtml(user.id)}" data-admin-username="${escapeHtml(user.username)}" type="button">刪除</button>`}
            </div>
          </div>`;
        }).join("") || "<p>尚未載入帳號清單，請按重新整理。</p>"}
      </section>
      <section class="machine-export-panel">
        <h3>整機匯出</h3>
        <p>把伺服器上的全部資料（所有帳號、帳本、計畫、正式發布與驗證證據、基本面與處置歷史）打包成一個 JSON 下載。放在雲端（Zeabur）時拿不到磁碟，這是把資料拉回本機的常規方式；它是「最後一次落盤」的內容，不是停機一致備份。還原：<code>node scripts/unpack-machine-export.mjs 匯出檔.json 目的資料夾</code>，再照 README 第 4 節的還原流程。</p>
        <button class="watch-secondary-action" data-action="download-machine-export" type="button">下載整機匯出</button>
      </section>
    ` : `
      <p class="api-warning">你目前不是管理者。要建立朋友帳號，請用 admin 登入。</p>
      <button class="watch-secondary-action" data-action="logout" type="button">登出</button>
    `}
    ${adminUsersState.error ? `<p class="api-warning">${escapeHtml(adminUsersState.error)}</p>` : ""}
  `;
}

function renderPersonalBackupPanel() {
  const currentName = authState.user?.displayName || authState.user?.username || "未登入";
  if (!authState.user) {
    return `
      <header>
        <span class="more-kicker">個人資料可攜</span>
        <h2>個人資料備份</h2>
      </header>
      <p>登入後可下載只屬於目前帳號的自選股、到價提醒、交易帳本、個人交易計畫與自己留下的共享備註。</p>
      <p class="api-warning">尚未登入。請先到「帳號管理」登入，再進行備份或復原。</p>
    `;
  }
  return `
    <header>
      <span class="more-kicker">個人資料可攜</span>
      <h2>個人資料備份</h2>
    </header>
    <p>目前帳號：<strong>${escapeHtml(currentName)}</strong>。下載檔只包含這個帳號的自選股、到價提醒、交易帳本、個人交易計畫等個人資料；券商憑證、密碼、登入工作階段與其他使用者資料不會匯出。</p>
    <div class="personal-backup-panel-grid">
      <article>
        <i data-lucide="download"></i>
        <div>
          <strong>下載個人備份</strong>
          <span>目前格式為 v2，包含個人交易計畫與修改歷史；存成 UTF-8 JSON 後可離線保管。</span>
        </div>
        <button class="more-primary" data-action="download-personal-backup" type="button">下載備份</button>
      </article>
      <article>
        <i data-lucide="rotate-ccw"></i>
        <div>
          <strong>從備份復原</strong>
          <span>先做伺服器安全預覽，確認版本、取代範圍與目前密碼後才會寫入。</span>
        </div>
        <button class="watch-secondary-action" data-action="open-personal-restore" type="button" aria-haspopup="dialog" aria-controls="personalBackupModal">選檔並預覽</button>
      </article>
    </div>
    <p class="personal-backup-panel-note"><strong>復原規則：</strong>v2 的自選股、到價提醒、交易帳本與交易計畫會取代目前內容；舊 v1 缺少交易計畫時會保留目前計畫。你自己的共享備註只合併，不會刪除或擠掉別人的備註；公司簡介不會匯入。所有版本都先預覽，確認後才寫入。</p>
  `;
}

const operationalStatusState = { loaded: false, loading: false, payload: null, error: '' };
async function loadOperationalStatus() {
  if (operationalStatusState.loading) return;
  operationalStatusState.loading = true;
  try {
    const payload = await fetchApi('/api/operational-status');
    if (!payload?.ok || !payload.persistence) throw new Error('目前後端未提供保存狀態');
    operationalStatusState.payload = payload;
    operationalStatusState.error = '';
  } catch (error) {
    operationalStatusState.error = error?.message || '狀態查詢失敗';
  } finally {
    operationalStatusState.loaded = true;
    operationalStatusState.loading = false;
    renderLiveDataUpdate();
  }
}

function renderOperationalStatus() {
  const old = document.querySelector('.operational-status');
  const { payload: previous, error, loading } = operationalStatusState;
  // 失敗時保留上次時間供核對，但不可把上次成功當成本次查到的狀態。
  const data = error || loading ? null : previous;
  const persistence = data?.persistence;
  const readOnly = Object.entries(data?.sidecars || {}).filter(([, value]) => value?.readOnly);
  const saveBlocked = persistence?.writable === false;
  const saveLabel = saveBlocked ? '保存受阻' : readOnly.length ? '部分資料唯讀'
    : persistence?.writable === true ? '尚無已知保存失敗' : '狀態未知';
  const detailed = Number.isInteger(persistence?.queuedWrites);
  const activity = detailed ? [
    persistence.saving && '正在保存主檔',
    persistence.preparing && '正在處理變更',
    persistence.queuedWrites > 0 && `${persistence.queuedWrites} 筆排隊中`,
  ].filter(Boolean).join('・') || '主檔目前無待處理變更' : '等待保存筆數未知';
  const lastSaved = persistence?.lastSuccessAt
    ? `最近成功保存主檔 ${formatTradePlanTime(persistence.lastSuccessAt)}`
    : persistence?.lastSuccessAt === null ? '本次啟動後尚無主檔保存紀錄' : '最近保存時間未知';
  const jobs = Number.isInteger(persistence?.backgroundTasks)
    ? `${persistence.backgroundTasks} 項執行中` : '工作數量未知';
  const saveNext = saveBlocked ? '請檢查磁碟空間與寫入權限；查詢只讀本程序已知狀態，修復後須有後續實際成功保存才會清除故障。'
    : readOnly.length ? '請管理者檢查唯讀資料檔的讀取問題，保留原檔再處理。'
      : persistence ? escapeHtml(lastSaved) : '請重新查詢；查不到不代表保存失敗。';
  const quote = dataState.failedSince ? '行情更新失敗' : dataState.error ? '部分行情來源受阻'
    : dataState.lastUpdated ? '最近一次讀取成功' : '行情狀態未知';
  const quoteNext = dataState.failedSince ? '請確認網路與伺服器連線，再重新抓目前來源。'
    : dataState.error ? '可用行情與收盤備援仍需依個股日期核對。' : '以目前分頁行情為準，個股日期與備援標示仍需分別核對。';
  const captureLabel = item => item?.status === 'published' ? `正式發布・${Number.isInteger(item.signalCount) ? item.signalCount : '未知'} 筆訊號`
    : item?.status === 'incomplete' ? '輸入尚未完整' : item?.status === 'failed' ? '採集嘗試受阻'
      : item?.status === 'not-captured' ? '已記錄未採集；原因未知' : '尚無今日正式採集證據・未知';
  const scheduler = data?.scheduler;
  const previousFailure = scheduler?.failures && /^\d{8}$/.test(scheduler.failureDay || '')
    && scheduler.failureDay < (data?.asOf || '').replaceAll('-', '');
  const scheduleNext = scheduler?.enabled === false ? '排程已關閉；如需自動採集，請管理者啟用收盤排程。'
    : scheduler?.dailyLimitReached ? '本程序今日重試已達上限；請檢查來源或保存問題。'
      : previousFailure ? '前日失敗紀錄保留供核對；今日排程結果尚未由此確認。'
      : scheduler?.failures ? '最近一輪排程受阻，等待後續重試；已正式發布的清單仍保留。'
        : scheduler?.running ? '排程開啟，會在來源完整後採集；無紀錄的原因不能由此判定。'
          : scheduler?.running === false ? '排程目前未運行；請管理者確認啟動狀態。' : '排程狀態未知；請重新查詢。';
  // 2026-09-17：排程本程序最近一次落盤的收盤日（補採前一交易日時會早於今天）；null＝本程序啟動後排程還沒落盤過（先前程序或畫面請求存的不算）。
  const lastRunDay = String(scheduler?.lastRunDay || '');
  const lastRunLabel = /^\d{8}$/.test(lastRunDay) ? ` 排程本程序最近落盤：${lastRunDay.slice(0, 4)}-${lastRunDay.slice(4, 6)}-${lastRunDay.slice(6, 8)}。`
    : scheduler?.running ? ' 排程本程序啟動後尚未落盤（先前程序或畫面請求存的清單不算在內）。' : '';
  const history = data?.history?.overnight && data?.history?.swing && data?.history?.benchmarks ? data.history : null;
  const historyLabel = history ? `隔日 ${history.overnight.withoutFinal} 份未存完整結果・波段 ${history.swing.pending} 筆待觀察`
    : '待補數量未知';
  const benchmarkLabel = history ? `候選池待觀察 ${history.benchmarks.pending} 批・補驗來源受阻 ${history.benchmarks.unavailable} 批` : '';
  const names = { fundamentals: '基本面與公司行動', risk: '風險名單', surveillance: '處置歷史' };
  const stamp = previous?.generatedAt ? formatTradePlanTime(previous.generatedAt) : '尚未取得';
  return `<details class="operational-status"${old?.open ? ' open' : ''}>
    <summary id="operationalStatusToggle">保存與正式採集狀態${saveBlocked || readOnly.length ? '・需處理' : error ? '・查詢失敗' : ''}</summary>
    <p>${loading ? '查詢中；等待結束後可再試。' : error ? '本次查詢失敗，狀態未知。' : '保存與採集分開核對；可在此重新查詢。'}${previous ? ` ${error || loading ? '上次成功查詢' : '查詢時間'}：${escapeHtml(stamp)}` : ''}</p>
    <dl class="operational-rows">
      <div><dt>行情讀取</dt><dd><strong>${quote}</strong><p>${quoteNext}</p></dd></div>
      <div><dt>資料保存</dt><dd class="${saveBlocked || readOnly.length ? 'is-warn' : ''}"><strong>${saveLabel}</strong><p>${saveNext}</p>${saveBlocked || readOnly.length ? `<p>${escapeHtml(lastSaved)}</p>` : ''}</dd></div>
      <div><dt>主檔進度</dt><dd>${activity}<p>變更通過檢查後才會寫入主檔。</p></dd></div>
      <div><dt>背景工作</dt><dd>${jobs}<p>查詢也算背景工作。另列股利作業 ${escapeHtml(String(persistence?.dividendTasks ?? '未知'))} 項、寫入中的附屬檔案 ${escapeHtml(String(persistence?.auxiliaryFiles ?? '未知'))} 個，各項可能重疊。</p></dd></div>
      <div><dt>兩策略正式採集</dt><dd>隔日沖：${escapeHtml(captureLabel(data?.captures?.overnight?.today))}<br>波段：${escapeHtml(captureLabel(data?.captures?.swing?.today))}<p>${scheduleNext}${lastRunLabel}</p></dd></div>
      <div><dt>歷史驗證待補</dt><dd>${escapeHtml(historyLabel)}${benchmarkLabel ? `<br>${escapeHtml(benchmarkLabel)}` : ''}<p>待觀察可能尚未到期；來源受阻可待來源恢復後續補，不會撤銷正式發布。</p></dd></div>
    </dl>
    <button class="more-primary" data-action="refresh-operational-status" type="button"${loading ? ' disabled' : ''}>${loading ? '查詢中…' : '重新查詢狀態'}</button>
    <details class="operational-reasons"${old?.querySelector('.operational-reasons')?.open ? ' open' : ''}>
      <summary id="operationalReasonsToggle">原因、時間與統計範圍</summary>
      ${error ? `<p>${escapeHtml(error)}</p>` : ''}
      <p>採集日期：${escapeHtml(data?.asOf || '未知')}（台北今日、目前選股版本）。完整零訊號也是正式發布；未知不代表沒有訊號或服務未啟動。</p>
      ${['overnight', 'swing'].map(strategy => { const item = data?.captures?.[strategy]; return `<p>${strategy === 'overnight' ? '隔日沖' : '波段'}最近正式清單：${escapeHtml(item?.latest?.tradeDate || '未知')}；確認可讀時間：${escapeHtml(item?.latest?.availableConfirmedAt ? formatTradePlanTime(item.latest.availableConfirmedAt) : '未知')}。${item?.today?.attemptedAt ? ` 最近嘗試：${escapeHtml(formatTradePlanTime(item.today.attemptedAt))}` : ''}</p>`; }).join('')}
      <p>保存只反映本程序已知失敗，未進行新的磁碟寫入測試。${persistence?.lastFailureCode ? `原因：${escapeHtml(persistence.lastFailureCode)}；時間：${escapeHtml(formatTradePlanTime(persistence.lastFailureAt))}。` : ''}${readOnly.map(([name, value]) => ` ${escapeHtml(names[name] || '旁路資料')}唯讀：${escapeHtml(value.reason || '原因未知')}`).join('')}</p>
      ${data?.input ? `<p>最近保存的來源不足／失敗紀錄：${data.input.status === 'incomplete' ? '兩市場收盤輸入尚未完整或未對齊今日' : '取得來源受阻'}；${escapeHtml(data.input.attemptedAt ? formatTradePlanTime(data.input.attemptedAt) : '時間未知')}。這是已保存的嘗試，不代表現在來源仍不足，也不降級已發布清單。</p>` : ''}
      ${scheduler?.failures ? `<p>本程序失敗 ${escapeHtml(String(scheduler.failures))} 次；記錄日 ${escapeHtml(scheduler.failureDay || '未知')}；${previousFailure ? '前日紀錄，不代表今日仍受阻或已恢復' : scheduler.dailyLimitReached ? '當日重試已達上限' : `最早重試 ${escapeHtml(scheduler.retryAt ? formatTradePlanTime(scheduler.retryAt) : '未知')}`}。排程關閉或未運行時不會自動重試。</p>` : ''}
      <p>全部已保存版本的 metadata 統計，沒有套用成績單最近窗口：隔日快照依完整 final 保存標記計份（不表示模型可重用），波段 pending 計筆；候選池僅首次正式且有完整採集紀錄計批。三者不相加，不估缺失交易日，不代表現金結果皆完整或正在執行補驗。查詢本身不重新選股、不補造歷史。</p>
    </details>
  </details>`;
}

// 加到主畫面的狀態：已是獨立視窗＝已安裝；瀏覽器給了 beforeinstallprompt＝可安裝；iOS 只能走 Safari 分享；其餘瀏覽器沒提供入口。
function pwaInstallSummary() {
  const standalone = (typeof window.matchMedia === "function" && window.matchMedia("(display-mode: standalone)").matches) || navigator.standalone === true;
  if (standalone || pwaState.installed) {
    return { status: "已加到主畫面", tone: "is-good", body: "目前就是從主畫面開的獨立視窗；更新會在下次開啟時自動套用（更多 → 版本與更新）。" };
  }
  if (pwaState.deferredPrompt) {
    return { status: "可安裝", tone: "is-good", body: `按下去會跳瀏覽器的安裝確認，之後桌面／主畫面會有「盤勢雷達」圖示，開起來沒有網址列。<br><button class="more-primary" type="button" data-pwa-install>加到主畫面</button>` };
  }
  if (/iP(hone|ad|od)/.test(navigator.userAgent || "")) {
    return { status: "用 Safari 分享", tone: "", body: "iPhone／iPad：用 Safari 開這個網址 → 底下「分享」→「加入主畫面」。加進去之後會全螢幕、沒有網址列。" };
  }
  return { status: "瀏覽器未提供", tone: "", body: "Android／桌機的 Chrome、Edge 會在網址列或選單提供「安裝」；目前這個瀏覽器沒有給安裝入口。" };
}

function renderMobileSettingsPanel() {
  const mode = navTabsMode();
  const install = pwaInstallSummary();
  return `
    <div class="mobile-settings">
      <h3>看盤外觀</h3>
      <div class="theme-options" role="group" aria-label="看盤外觀">
        <button type="button" data-theme-choice="graphite" aria-pressed="${document.documentElement.dataset.theme === "graphite"}">石墨</button>
        <button type="button" data-theme-choice="classic" aria-pressed="${document.documentElement.dataset.theme === "classic"}">原版</button>
      </div>
      <p>也可點頂欄的調色盤。瀏覽器會記住外觀，重播或無法儲存時只套用於本頁。</p>
      <h3>底部導覽</h3>
      <p>手機（760px 以下）預設 5 籤：隔日沖、策略雷達、自選股、技術分析、更多；盤中選股與處置看板可從更多頁上方的「看盤工具」進入。桌機側欄不受影響。</p>
      <div class="mobile-nav-mode" role="group" aria-label="底部導覽籤數">
        <button type="button" class="watch-secondary-action${mode === "5" ? " is-active" : ""}" data-nav-tabs="5" aria-pressed="${mode === "5" ? "true" : "false"}">5 籤</button>
        <button type="button" class="watch-secondary-action${mode === "7" ? " is-active" : ""}" data-nav-tabs="7" aria-pressed="${mode === "7" ? "true" : "false"}">7 籤（全部放底部）</button>
      </div>
      <p class="more-note">在內容區左右滑動可以切換底部分頁；表格、chips 這類橫向捲動的地方不會誤觸。</p>
      <h3>加到主畫面 <em class="${install.tone}">${install.status}</em></h3>
      <p>${install.body}</p>
    </div>`;
}

// 只在畫面收到新一輪資料時提示一次。漲跌幅仍代表全日，底色方向只比較前一輪。
let pulseRound = null;
let pulseScope = null;
let roundReceivedAt = 0;
function pulseChangedQuotes() {
  if (pulseRound === watchRound) return;
  pulseRound = watchRound;
  if (!watchRound.size || document.hidden || networkOffline || awaitingReconnect || Date.now() - roundReceivedAt > 2000 ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const rows = state.screen === "screener" ? el.screenerRows : state.screen === "watchlist" && state.watchList !== "hold" ? el.watchRows : null;
  if (!rows) return;
  for (const row of rows.children) {
    if (pulseScope && !pulseScope.has(row.dataset.code)) continue;
    const delta = watchRound.get(row.dataset.code)?.delta;
    if (!delta) continue;
    const chip = row.querySelector(".price-chip");
    chip?.animate?.([
      { boxShadow: "0 0 0 2px " + (delta > 0 ? "var(--red)" : "var(--green)") },
      { boxShadow: "0 0 0 5px transparent" },
    ], { duration: 1100, easing: "ease-out" });
  }
}

function pendingDistance(alert, price) {
  const target = positivePriceOrNull(alert.price);
  if (!alert.active || alert.triggeredAt || target === null || !["<=", ">="].includes(alert.op)) return null;
  const gap = alert.op === "<=" ? price - target : target - price;
  if (gap <= 0) return null;
  return { gap, target, near: gap <= target * 0.01 + 1e-9, direction: alertDirection(alert) };
}

let alertFilter = "all";
function alertCenterEntry(alert, stock, now, open) {
  if (alert.triggeredAt) {
    const price = alertHistory(alert)[0]?.price;
    const text = (price ? "觸發價 " + formatQuotePrice(price) : "已觸發") + " · " + formatLocalTime(alert.triggeredAt);
    return { alert, stock, group: "done", text };
  }
  if (!alert.active) return { alert, stock, group: "paused", text: "已停止" };
  const warning = !stock ? "等待報價" : !open ? "非盤中" : quoteRoundStatus(stock, now, open).warning;
  const distance = !warning && pendingDistance(alert, stock.price);
  const text = warning || (distance
    ? "現價 " + formatQuotePrice(stock.price) + " · 距目標 " + formatQuotePrice(distance.gap) + " 元"
    : alert.cross ? "等待回到目標另一側再穿越" : "等待下一筆有效報價");
  return { alert, stock, group: distance?.near ? "near" : "waiting", text, gap: distance?.gap ?? Infinity };
}

function renderAlertHistory(alert) {
  const events = alertHistory(alert);
  if (!events.length) return "";
  const open = expandedAlertHistory.has(alert.id);
  const rows = events.map(e => {
    const time = escapeHtml(formatLocalTime(e.triggeredAt));
    if (!e.quotedAt || !Number.isFinite(e.price)) return `<li>${time} 觸發 · 舊紀錄無報價明細</li>`;
    const source = { "mis-z": "TWSE MIS", "broker-last": "富邦", "broker-stream": "富邦逐筆", "broker-realtime": "券商", realtime: "即時行情" }[e.source] || "來源未記錄";
    const delay = (Date.parse(e.triggeredAt) - Date.parse(e.quotedAt)) / 1000;
    const prior = e.fromQuotedAt ? `<span>前筆 ${formatQuotePrice(e.fromPrice)} · ${escapeHtml(formatLocalTime(e.fromQuotedAt))}</span>` : "";
    return `<li><strong>觸發價 ${formatQuotePrice(e.price)} · ${escapeHtml(source)}</strong>
      ${prior}<span>報價 ${escapeHtml(formatLocalTime(e.quotedAt))}</span>
      <span>觸發 ${time} · 相隔 ${formatNumber(delay, 3)} 秒</span></li>`;
  }).join("");
  return `<div class="alert-history">
    <button type="button" data-alert-history="${escapeHtml(alert.id)}" aria-expanded="${open}">觸發紀錄 ${events.length} 筆 ${open ? "▴" : "▾"}</button>
    <ol ${open ? "" : "hidden"}>${rows}</ol></div>`;
}

function alertMonitoringView(alert, now, open) {
  if (!alert.active || alert.triggeredAt) return null;
  const entry = monitorFor(alert);
  const source = brokerTape?.entries.has(alert.code) ? "stream" : getSelectedSource();
  const status = Stock1Quotes.monitorStatus(entry, {
    now, open, source, offline: networkOffline, cross: alert.cross, sampled: crossSamples.has(alert.id),
  });
  const last = entry?.last;
  const gap = Stock1Quotes.monitorGap(entry, now, open);
  const clock = ms => new Date(ms + 28800000).toISOString().slice(5, 19).replace("T", " ");
  const lines = [];
  if (last) {
    const label = last.source === "stream" ? "券商逐筆" : last.source === "broker" ? "券商快照" : last.background ? "背景查價" : "官方輪詢";
    const lag = last.at - last.quoted;
    const difference = lag < 0 ? "成交時間超前" : "判定時價齡";
    lines.push(`上次有效判定 ${clock(last.at)} · ${label}`, `${difference} ${(Math.abs(lag) / 1000).toFixed(1)} 秒 · 成交 ${clock(last.quoted).slice(6)}`);
  } else lines.push("本頁尚無有效判定");
  if (gap) {
    const end = gap.pending ? "現在" : clock(gap.end).slice(6);
    lines.push(`可能漏報 ${clock(gap.start).slice(6)} 至 ${end}${status.label === gap.reason ? "" : " · " + gap.reason}`);
  } else if (status.tone === "risk") {
    lines.push("監看有缺口，可能錯過短暫到價");
  }
  return { ...status, lines };
}

function renderAlertMonitoring(view) {
  if (!view) return "";
  return `<div class="alert-monitor is-${view.tone}">
    <strong>${escapeHtml(view.label)}</strong>
    ${view.lines.map(line => `<span>${escapeHtml(line)}</span>`).join("")}
  </div>`;
}

function renderAlertCenter() {
  const now = new Date(marketNow());
  const open = isTaiwanMarketSession(now);
  const byCode = new Map(stocks.map(s => [s.code, s]));
  const entries = priceAlertsState.alerts.map(a => ({
    ...alertCenterEntry(a, byCode.get(a.code), now.getTime(), open),
    monitoring: alertMonitoringView(a, now.getTime(), open),
  }));
  const active = entries.filter(row => row.monitoring);
  const healthy = active.filter(row => row.monitoring.tone === "ok").length;
  const risks = active.filter(row => row.monitoring.tone === "risk").length;
  const rank = { near: 0, waiting: 1, done: 2, paused: 3 };
  entries.sort((a,b) => rank[a.group] - rank[b.group] || (a.group === "done"
    ? Date.parse(b.alert.triggeredAt) - Date.parse(a.alert.triggeredAt) : a.gap - b.gap));
  const match = (row, key) => key === "risk" ? row.monitoring?.tone === "risk" : key === "all" || row.group === key || (key === "waiting" && row.group === "near");
  const filters = [["all","全部"], ["waiting","等待中"], ["near","接近目標"], ["done","已觸發"], ["risk","需留意"]];
  const visible = entries.filter(row => match(row, alertFilter));
  const empty = !authState.user ? "登入後可建立和同步提醒。" : entries.length ? "這個分類目前沒有提醒。" :
    priceAlertsState.loaded ? "還沒有提醒。在個股明細輸入目標價即可新增。" : "尚未取得提醒清單。";
  return `
    ${active.length ? `<section class="alert-overview" aria-label="提醒監看概況">
      <strong>${open ? "盤中監看" : "非盤中"} · 本分頁 · 台北時間</strong>
      <span>監看中 <b>${healthy}</b></span><span>${open ? "等待資料" : "休市"} <b>${active.length - healthy - risks}</b></span><span>需留意 <b>${risks}</b></span>
    </section>` : ""}
    <div class="alert-filters" role="group" aria-label="提醒分類">
      ${filters.map(([key, label]) => `<button type="button" data-alert-filter="${key}" aria-pressed="${alertFilter === key}">${label} <b>${entries.filter(row => match(row, key)).length}</b></button>`).join("")}
    </div>
    <p class="alert-explain">接近目標指盤中兩分鐘內的報價距目標 1% 以內。</p>
    <div class="alert-manage">
      ${visible.map(({alert,stock,group,text,monitoring}) => {
        const code = escapeHtml(alert.code);
        const condition = alertDirection(alert) + " " + formatQuotePrice(alert.price);
        return `<div class="center-alert is-${group}">
          <button class="center-stock" type="button" data-alert-stock="${code}" data-alert-id="${escapeHtml(alert.id)}">
            <strong>${code} ${escapeHtml(stock?.name || "")} ›</strong>
            <span>${condition}${group === "near" ? " · 接近目標" : group === "waiting" ? " · 等待中" : ""}</span>
            <small>${escapeHtml(text)}</small>
            ${alert.note ? `<small>${escapeHtml(alert.note)}</small>` : ""}
          </button>
          <div class="center-actions">
            ${!alert.active ? `<button type="button" data-alert-rearm="${escapeHtml(alert.id)}" aria-label="重新啟用 ${code} ${condition} 提醒">重新啟用</button>` : ""}
            <button class="alert-del" data-alert-remove="${escapeHtml(alert.id)}" type="button" aria-label="刪除 ${code} ${condition} 提醒及紀錄">刪除</button>
          </div>
          ${renderAlertMonitoring(monitoring)}
          ${renderAlertHistory(alert)}
        </div>`;
      }).join("") || `<p class="alert-manage-empty">${empty}</p>`}
    </div>`;
}

function renderMorePanel() {
  const screen = document.querySelector('[data-screen-panel="more"]');
  const panel = screen?.querySelector(".settings-panel");
  if (!screen || !panel) return;

  if (!screen.querySelector('.more-screen-shortcuts')) {
    const shortcuts = document.createElement('section');
    shortcuts.className = 'more-screen-shortcuts';
    shortcuts.setAttribute('aria-label', '看盤工具');
    shortcuts.innerHTML = `<h2>看盤工具</h2><div class="mobile-go-screens">
      <button type="button" class="watch-secondary-action" data-go-screen="screener"><i data-lucide="list-filter"></i>盤中選股</button>
      <button type="button" class="watch-secondary-action" data-go-screen="surveillance"><i data-lucide="shield-alert"></i>處置看板</button>
    </div>`;
    screen.insertBefore(shortcuts, panel);
  }

  let summary = screen.querySelector(".more-status");
  if (!summary) {
    summary = document.createElement("section");
    summary.className = "more-status";
    screen.insertBefore(summary, panel);
  }

  let detail = screen.querySelector("#moreDetail");
  if (!detail) {
    detail = document.createElement("section");
    detail.id = "moreDetail";
    detail.className = "more-detail";
    // 不掛 aria-live：這區每 10 秒隨行情重繪，讀屏會每 10 秒重播整篇說明；內容是使用者點 tile 才換的。
    screen.appendChild(detail);
  }

  const signalCount = getOvernightSignalCount();
  const currentSource = getSelectedSource();
  const brokerInfo = sourceState.sources?.broker;
  const officialInfo = sourceState.sources?.official;
  const sourceLabel = getSelectedSourceLabel();
  const sourceTone = currentSource === "official" && !dataState.error ? "is-good" : "is-warn";
  const sourceMeta = currentSource === "official"
    ? describeQuoteBatch().moreDetail
    : brokerInfo?.message || dataState.error || "券商 API 未設定";
  const sourceDetail = currentSource === "official"
    ? dataState.source || officialInfo?.description || "TWSE MIS + official daily close fallback"
    : brokerInfo?.description || "券商 API 抽象介面已預留";
  const alertStatus = `${priceAlertsState.alerts.filter(a => a.active && !a.triggeredAt).length} 筆等待中`;
  const notificationPermission = priceAlertNotificationPermission();
  const notificationLabel = {
    granted: "已開啟",
    denied: "已被瀏覽器封鎖",
    unsupported: "此瀏覽器不支援",
    default: "尚未開啟",
  }[notificationPermission] || "尚未開啟";
  const notificationTone = notificationPermission === "granted" ? "is-good" : notificationPermission === "denied" ? "is-warn" : "";
  const activePanel = state.morePanel || "source";
  const items = [
    {
      key: "glossary",
      icon: "book-open",
      title: "名詞 / 觀念解釋",
      desc: "看不懂的詞都在這裡查",
      status: "說明",
    },
    {
      key: "source",
      icon: "database",
      title: "資料源狀態",
      desc: "官方與券商行情來源",
      status: sourceLabel,
    },
    {
      key: "brokerGuide",
      icon: "key-round",
      title: "富邦 API 教學與設定",
      desc: "怎麼申請、怎麼串接",
      status: brokerInfo?.configured ? "已設定" : "選用",
    },
    {
      key: "notesFeed",
      icon: "message-square",
      title: "共享備註動態",
      desc: "大家最新的個股留言",
      status: notesFeedState.loaded ? `${notesFeedState.notes.length} 則` : "可瀏覽",
    },
    {
      key: "backup",
      icon: "archive-restore",
      title: "個人資料備份",
      desc: "下載與安全復原個人資料",
      status: authState.user ? "可備份" : "需登入",
    },
    {
      key: "system",
      icon: "users",
      title: authState.user ? "帳號管理" : "登入帳號",
      desc: authState.user ? "建立朋友帳號與登出" : "登入後使用同步自選、到價提醒與交易帳本",
      status: authState.user ? (authState.user.role === "admin" ? "管理者" : "個人") : "未登入",
    },
    {
      key: "risk",
      icon: "shield-check",
      title: "風險規則",
      desc: "注意股、處置股顯示與標示",
      status: state.showSurveillance ? "顯示中" : "已隱藏",
    },
    {
      key: "alerts",
      icon: "bell",
      title: "提醒中心",
      desc: "到價進度、音效與桌面通知",
      status: alertStatus,
    },
    {
      key: "mobile",
      icon: "smartphone",
      title: "外觀與手機",
      desc: "看盤外觀、底部籤數、加到主畫面",
      status: `${navTabsMode()} 籤・${pwaInstallSummary().status}`,
    },
  ];

  summary.innerHTML = `
    <div>
      <span>資料來源</span>
      <strong class="${sourceTone}">${sourceLabel}</strong>
      <small>${escapeHtml(dataState.lastUpdated || "尚未更新")}</small>
    </div>
    <div>
      <span>隔日沖訊號</span>
      <strong>${signalCount || "N/A"}</strong>
      <small>${overnightState.asOf ? `${escapeHtml(overnightState.asOf)} 收盤後` : "等待官方資料"}</small>
    </div>
    <div>
      <span>注意/處置股</span>
      <strong>${overnightState.surveillanceCount || 0}</strong>
      <small>${state.showSurveillance ? "標示中（可隱藏）" : "目前隱藏"}</small>
    </div>
  `;

  // 九顆 tile 分兩組：觀察者天天會碰的「看盤設定」在前，維護者才需要的「帳號與維護」在後。
  // 「版本與更新」tile 2026-09-16 依使用者要求移除（三個人各自 git pull 的情境已由伺服器啟動提示與 CI 取代）；/api/app-version 端點保留。
  const MORE_GROUPS = [
    { title: "看盤設定", keys: ["glossary", "source", "risk", "alerts", "mobile"] },
    { title: "帳號與維護", keys: ["system", "backup", "brokerGuide", "notesFeed"] },
  ];
  const renderTile = (item) => `
        <button class="${activePanel === item.key ? "is-active" : ""}" data-setting="${item.key}" type="button">
          <i data-lucide="${item.icon}"></i>
          <span>
            <strong>${item.title}</strong>
            <small>${item.desc}</small>
          </span>
          <em>${item.status}</em>
        </button>
      `;
  panel.innerHTML = MORE_GROUPS
    .map((group) => `<h3 class="more-group">${group.title}</h3>${group.keys.map((key) => items.find((item) => item.key === key)).filter(Boolean).map(renderTile).join("")}`)
    .join("");

  const details = {
    mobile: renderMobileSettingsPanel(),
    source: `
      <header>
        <span class="more-kicker">目前狀態</span>
        <h2>資料源狀態</h2>
      </header>
      <p>行情來源與保存、採集狀態分開核對。價格請依個股日期與備援標示判讀。</p>
      <dl>
        <div><dt>目前來源</dt><dd>${escapeHtml(sourceLabel)}</dd></div>
        <div><dt>更新時間</dt><dd>${escapeHtml(dataState.lastUpdated || "尚未更新")}</dd></div>
        <div><dt>明細</dt><dd>${escapeHtml(sourceMeta)}</dd></div>
        <div><dt>官方</dt><dd>${escapeHtml(officialInfo?.description || "可用")}</dd></div>
        <div><dt>券商</dt><dd>${escapeHtml(brokerInfo?.message || "券商 API 未設定")}</dd></div>
      </dl>
      <p>${escapeHtml(sourceDetail)}</p>
      ${renderMarketSessionWarnings()}
      <button class="more-primary" data-action="refresh-data" type="button">重新抓目前來源</button>
      ${renderOperationalStatus()}
    `,
    alerts: activePanel === "alerts" ? `
      <header>
        <span class="more-kicker">訊號提醒 · 隔日沖 ${signalCount ? `${signalCount} 檔` : "尚無訊號"}</span>
        <h2 id="alertCenterTitle" tabindex="-1">提醒中心</h2>
      </header>
      <p>${currentSource === "broker" ? "券商快照需手動更新。前景可開啟個股或自選串流。" : "前景約 10 秒查一次，背景最快 30 秒。關閉分頁後停止監看。"}</p>
      <div class="alert-tests">
        <button type="button" data-test-sound>試聽音效</button>
        ${notificationPermission === "granted" ? '<button type="button" data-test-notification>測試桌面通知</button>' : ""}
        <span class="${notificationTone}">桌面通知 · ${escapeHtml(notificationLabel)}</span>
      </div>
      ${notificationPermission === "default"
        ? `<button class="more-primary" data-action="enable-alert-notifications" type="button">開啟桌面通知</button>`
        : ""}
      <details id="alertGuide" ${document.getElementById("alertGuide")?.open ? "open" : ""}>
        <summary>監看規則與通知權限</summary>
        <p>每次啟用只提醒一次。穿越需連續兩筆同來源成交，間隔最多 60 秒。斷線後重新取樣。輪詢之間可能錯過短暫到價，沒有補播。</p>
        <p>本分頁記錄最後一次有效判定及最近一次盤中缺口，重整後重計。前景逾 30 秒、背景逾 90 秒未判定會提示。價齡包含輪詢等待與時鐘差，無法確認缺口中是否到價。</p>
        <p>每條提醒保留最近 10 筆觸發紀錄，刪除提醒也會刪除紀錄。判定成功不保證收到桌面通知。</p>
        ${notificationPermission === "denied" ? "<p>如需桌面通知，請到瀏覽器的網站設定允許通知。</p>" : ""}
      </details>
      <div id="alertCenterList">${renderAlertCenter()}</div>
    ` : "",
    risk: `
      <header>
        <span class="more-kicker">公式規則</span>
        <h2>風險規則</h2>
      </header>
      <p>注意股、處置股、全額交割股<strong>不再排除</strong>，改成在清單上<strong>標示</strong>（隔日沖、盤中選股、策略雷達都適用）。低流動性、高振幅、週轉資料未接一樣用標籤提示，不會自動下單。</p>
      <p class="risk-surv-warn">⚠ 處置股有實際交易限制：常需<strong>分盤集合競價</strong>（每 5 或 20 分才撮合）、<strong>預收全額款券</strong>、多半<strong>不能當沖</strong>——標示是提醒，不是買賣建議。</p>
      <label class="risk-surv-toggle">
        <span>
          <strong>顯示注意/處置股</strong>
          <small>關閉後，三個選股清單都會把它們藏起來</small>
        </span>
        <button class="surv-switch ${state.showSurveillance ? "is-on" : ""}" data-action="toggle-surveillance" type="button" role="switch" aria-checked="${state.showSurveillance}" aria-label="顯示注意/處置股">
          <i></i>
        </button>
      </label>
      <dl>
        <div><dt>目前清單中</dt><dd>${overnightState.surveillanceCount || 0} 檔注意/處置股</dd></div>
        <div><dt>低流動性</dt><dd>標籤提醒</dd></div>
        <div><dt>週轉率</dt><dd>依官方發行股數計算</dd></div>
      </dl>
    `,
  };

  detail.innerHTML = activePanel === "brokerGuide"
    ? renderBrokerSettingsPanel()
    : activePanel === "system"
      ? renderAccountManagementPanel()
      : activePanel === "backup"
        ? renderPersonalBackupPanel()
      : activePanel === "notesFeed"
        ? renderNotesFeedPanel()
        : details[activePanel] || details.source;
}

const SUPPLEMENTAL_MARKET_REFRESH_MS = 5 * 60 * 1000;
let supplementalMarketLastRequestedAt = 0;
let supplementalMarketTradeDate = "";
let marketDataRequestSeq = 0;
let marketDataController = null;

function refreshSupplementalMarketData({ force = false, liveUpdate = false } = {}) {
  if (document.hidden || getSelectedSource() !== "official") return false;
  const tradeDate = getCurrentTradeDate();
  const sameTradeDate = supplementalMarketTradeDate === tradeDate;
  if (!force && sameTradeDate && Date.now() - supplementalMarketLastRequestedAt < SUPPLEMENTAL_MARKET_REFRESH_MS) {
    return false;
  }
  supplementalMarketTradeDate = tradeDate;
  supplementalMarketLastRequestedAt = Date.now();
  if (liveUpdate) {
    // 自動行情輪詢的法人／融資券資料共用一次受保護提交，避免兩個 API 各重畫一次，
    // 也避免五分鐘補資料時清掉「更多」頁尚未送出的敏感表單。
    void Promise.allSettled([
      loadInstitutionalData({ renderNow: false }),
      loadMarginData({ renderNow: false }),
    ]).then((results) => {
      const applied = results.some((result) => result.status === "fulfilled" && result.value === true);
      if (applied && !document.hidden && getSelectedSource() === "official") renderLiveDataUpdate();
    });
  } else {
    void loadInstitutionalData();
    void loadMarginData();
  }
  return true;
}

function eligibleAlertQuoteCodes(quotes) {
  const today = getTaiwanClockParts().isoDate;
  return new Set((quotes || [])
    .filter((quote) => Stock1Quotes.eligibleSnapshot(quote, today))
    .map((quote) => normalizeStockCodeInput(quote.code))
    .filter(Boolean));
}

// 只改送出順序，追蹤集合與整輪提交仍用原始清單。25 檔即使各查兩個市場也放得進一批。
function planLiveQuotes(trackedCodes) {
  const tracked = new Set(trackedCodes);
  const ordered = new Set();
  const add = (code) => {
    const clean = normalizeStockCodeInput(code);
    if (tracked.has(clean)) ordered.add(clean);
  };
  if (state.screen === "technical") add(state.technicalCode);
  add(state.selectedCode);
  const byCode = new Map(stocks.map(stock => [stock.code, stock]));
  const active = priceAlertsState.alerts.filter(alert => alert.active && !alert.triggeredAt);
  const now = marketNow();
  for (const alert of active) {
    const stock = byCode.get(alert.code);
    if (stock && !quoteRoundStatus(stock, now, true).warning && pendingDistance(alert, stock.price)?.near) add(alert.code);
  }
  active.forEach(alert => add(alert.code));
  watchLists[state.watchList]?.forEach(add);
  (tradesState.portfolio?.holdings || []).forEach(holding => add(holding.code));
  Object.values(watchLists).forEach(list => list.forEach(add));
  const priority = Math.min(ordered.size, 25);
  trackedCodes.forEach(code => ordered.add(code));
  return { codes: [...ordered], priority };
}

// 每一批只處理自己請求的股票。失敗或缺列會保留舊價並中斷該檔的穿越基準。
function commitOfficialBatch(batch, quotes, failure) {
  const scope = new Set(batch);
  const byCode = new Map(stocks.map(stock => [stock.code, stock]));
  const accepted = [];
  const seen = new Set();
  for (const quote of quotes) {
    if (!scope.has(quote?.code) || seen.has(quote.code)) continue;
    seen.add(quote.code);
    const stock = byCode.get(quote.code);
    if (stock && olderQuote(stock, quote)) {
      // 保留較新的價格與穿越樣本，不拿既有價格代替倒序封包判定提醒。
      scope.delete(quote.code);
      continue;
    }
    if (stock) mergeOfficialQuote(stock, quote);
    else upsertStockFromQuote(quote);
    accepted.push(quote);
  }
  markMissingQuotes(scope, accepted, byCode);
  recordWatchRound(accepted, marketNow(), scope);
  if (!document.hidden) {
    checkPriceAlerts(eligibleAlertQuoteCodes(accepted), { renderNow: false, scope, failure });
  } else {
    // 切到背景時前景請求不再判定。被中斷的樣本不可拿來穿越。
    for (const alert of priceAlertsState.alerts) if (scope.has(alert.code)) crossSamples.delete(alert.id);
  }
  return accepted;
}

async function loadMarketData({ notify = false, renderNow = true, live = false } = {}) {
  const requestId = ++marketDataRequestSeq;
  marketDataController?.abort();
  const controller = new AbortController();
  marketDataController = controller;
  const trackedCodes = getTrackedQuoteCodes();
  const source = getSelectedSource();
  const auth = captureAuthScope();
  const requested = new Set(trackedCodes);
  const watchKey = () => JSON.stringify(Object.values(watchLists).map(list => [...list]));
  const watchAtStart = watchKey();
  function current() {
    if (controller.signal.aborted || requestId !== marketDataRequestSeq || source !== getSelectedSource()
        || auth.generation !== authScopeGeneration || auth.userId !== String(authState.user?.id || "")
        || watchAtStart !== watchKey()) return false;
    // 新增股票會改變 stocks 順序。只比對集合，避免先完成的批次使其餘批次作廢。
    const tracked = getTrackedQuoteCodes();
    return tracked.length === requested.size && tracked.every(code => requested.has(code));
  }
  if (quoteMonitor.source !== source) {
    quoteMonitor = newQuoteMonitor(source);
    crossSamples.clear();
    watchRound.clear();
  }
  const monitor = quoteMonitor;
  const started = performance.now();
  monitor.progress = null;
  monitor.pending = Date.now();
  renderSourceSwitch();
  try {
    // 後端每次最多接受 100 檔，避免單一公開請求被放大成數百個上游連線；
    // 三份自選股各可 100 檔，因此前端要分批並保留完整追蹤集合，不能靜默截掉第 101 檔以後。
    const liveOfficial = source === "official" && (live || (!document.hidden && isTaiwanMarketSession(new Date(marketNow()))));
    const { codes, priority } = liveOfficial
      ? planLiveQuotes(trackedCodes) : { codes: trackedCodes, priority: 0 };
    const batches = [];
    for (let index = 0; index < codes.length; index += 100) batches.push(codes.slice(index, index + 100));
    const incremental = source === "official" && batches.length > 1;
    let failedCount = 0;
    let finished = 0;
    const results = await Promise.all(batches.map(async (batch, index) => {
      const query = getSourceQuery() + (liveOfficial ? "&live=1" : "") + (index === 0 && priority ? "&priority=" + priority : "");
      let payload;
      try {
        payload = await fetchApi(`/api/quotes?codes=${encodeURIComponent(batch.join(","))}&${query}`, { signal: controller.signal });
        if (!payload?.ok || !Array.isArray(payload.quotes)) throw new Error(payload?.error || "API 回傳格式不正確");
      } catch (error) {
        if (!incremental || error?.status === 401 || error?.code === "AUTH_REQUIRED") throw error;
        if (!current()) return null;
        failedCount += batch.length;
        payload = null;
      }
      if (!incremental) return payload;
      if (!current()) return null;
      const accepted = commitOfficialBatch(batch, payload?.quotes || [], payload ? "" : "本批查詢失敗");
      finished++;
      monitor.progress = { finished, total: batches.length, failed: failedCount };
      if (finished < batches.length && !document.hidden && (live || renderNow)) renderLiveDataUpdate();
      if (!payload) return null;
      // 被拒絕的倒序、重複與跨批資料不能灌大覆蓋率。
      if (accepted.length === payload.quotes.length) return payload;
      const realtimeCount = accepted.filter(q => q.priceOrigin === "mis-z").length;
      return { ...payload, quotes: accepted, realtimeCount, fallbackCount: accepted.length - realtimeCount };
    }));
    if (!current()) return false;
    const payloads = results.filter(Boolean);
    if (failedCount && !payloads.length) throw new Error("所有行情批次均查詢失敗");
    if (incremental && finished !== batches.length) return false;
    const quotes = payloads.flatMap(payload => payload.quotes);
    const elapsed = performance.now() - started;
    if (!incremental) {
      const byCode = new Map(stocks.map(stock => [stock.code, stock]));
      for (const quote of quotes) {
        const existing = byCode.get(quote.code);
        if (existing) mergeOfficialQuote(existing, quote);
        else upsertStockFromQuote(quote);
      }
      markMissingQuotes(trackedCodes, quotes, byCode);
      if (monitor === quoteMonitor) recordWatchRound(quotes);
    }
    monitor.progress = null;
    monitor.failedCount = failedCount;
    monitor.deferredFallbacks = payloads.reduce((sum, p) => sum + (p.dataQuality?.deferredFallbacks || 0), 0);
    recordQuoteRound(monitor, quotes, trackedCodes, elapsed);
    dataState.mode = payloads[0]?.sourceKey || source;
    dataState.loadedOnce = true;
    dataState.source = [...new Set(payloads.map((payload) => payload.source).filter(Boolean))].join(" + ") || getSelectedSourceLabel();
    dataState.lastUpdated = formatLocalTime(payloads.map((payload) => payload.generatedAt).filter(Boolean).sort().at(-1));
    dataState.quoteCount = quotes.length;
    dataState.hasOtherFallback = quotes.some(q => q.priceOrigin && !["daily-close", "mis-z", "broker-last"].includes(q.priceOrigin));
    dataState.realtimeCount = payloads.reduce((sum, payload) => sum + (Number(payload.realtimeCount) || 0), 0);
    dataState.fallbackCount = payloads.reduce((sum, payload) => sum + (Number(payload.fallbackCount) || 0), 0);
    dataState.warnings = [...new Set(payloads.flatMap((payload) => payload.warnings || []).filter(Boolean))];
    dataState.degraded = failedCount > 0 || payloads.some((payload) => payload.dataQuality?.degraded === true);
    const realtimeErrors = [...new Set(payloads.map((payload) => payload.realtimeError).filter(Boolean))];
    if (failedCount) realtimeErrors.unshift(`分批查詢失敗 ${failedCount} 檔`);
    dataState.error = realtimeErrors.length ? `即時源部分失敗：${realtimeErrors.join("；")}` : "";
    // 這一輪拿到資料了（即使部分即時源失敗），就不是「畫面停住」的狀態。
    dataState.failedSince = "";
    // 到價狀態和本輪行情一起提交，避免同一批資料先畫一次、觸價後又立刻畫第二次。
    if (!incremental && !document.hidden) checkPriceAlerts(eligibleAlertQuoteCodes(quotes), { renderNow: false });
    if (renderNow) render();
    if (notify) {
      showToast(`${getSelectedSourceLabel()}已更新：${dataState.quoteCount} 檔` + (failedCount ? ` ・ 查詢失敗 ${failedCount} 檔` : ""));
    }
    if (source === "official" && renderNow) refreshSupplementalMarketData({ force: notify });
    return true;
  } catch (error) {
    if (!current()) return false;
    controller.abort();
    if (handleAuthRequired(error)) return false;
    monitor.progress = null;
    monitor.failedCount = 0;
    monitor.failures++;
    if (monitor === quoteMonitor) { watchRound.clear(); crossSamples.clear(); pauseMonitoring("行情查詢失敗"); }
    if (source === "broker") {
      switchToOfficialFallback(error.message || "券商行情失敗", { notify: true, refresh: true });
      return false;
    }
    dataState.mode = source;
    dataState.loadedOnce = true;
    dataState.source = getSelectedSourceLabel();
    dataState.quoteCount = 0;
    dataState.realtimeCount = 0;
    dataState.fallbackCount = 0;
    dataState.warnings = [];
    dataState.degraded = false;
    dataState.error = error.message;
    // 保留**第一次**失敗的時刻：連續失敗時使用者要知道「已經多久沒更新了」，
    // 每輪覆寫成現在時間的話反而永遠看起來像剛剛才失敗。
    // 刻意不清掉 lastUpdated——畫面上的價格確實還是那個時間點的，那個數字要留著給使用者對照。
    dataState.failedSince ||= formatLocalTime(new Date().toISOString());
    if (renderNow) render();
    if (notify) showToast(`${getSelectedSourceLabel()}更新失敗`);
    return false;
  } finally {
    if (requestId === marketDataRequestSeq) {
      marketDataController = null;
      monitor.pending = null;
      monitor.progress = null;
      renderSourceSwitch();
    }
  }
}

async function loadInstitutionalData({ notify = false, renderNow = true } = {}) {
  if (institutionalState.loading) return false;
  const codes = getTrackedQuoteCodes().join(",");
  const tradeDate = getCurrentTradeDate();
  const dateQuery = tradeDate ? `&date=${encodeURIComponent(tradeDate)}` : "";
  institutionalState.loading = true;
  try {
    const payload = await fetchApi(`/api/institutional?codes=${encodeURIComponent(codes)}${dateQuery}`);
    if (!payload.ok || !payload.records) {
      throw new Error(payload.error || "法人資料回傳格式不正確");
    }
    Object.values(payload.records).forEach(mergeInstitutionalRecord);
    institutionalState.loaded = true;
    institutionalState.loading = false;
    institutionalState.records = payload.records;
    institutionalState.source = payload.source || "TWSE/TPEx";
    institutionalState.asOf = payload.date || "";
    institutionalState.lastUpdated = formatLocalTime(payload.generatedAt);
    institutionalState.error = "";
    institutionalState.warnings = payload.warnings || [];
    if (renderNow) render();
    if (notify) showToast(`法人資料已更新：${payload.recordCount || 0} 檔`);
    return true;
  } catch (error) {
    institutionalState.loaded = false;
    institutionalState.loading = false;
    if (handleAuthRequired(error)) return false;
    institutionalState.error = error.message;
    if (renderNow) render();
    if (notify) showToast("法人資料更新失敗");
    return true;
  }
}

function mergeMarginRecord(record) {
  if (!record?.code) return;
  const stock = stocks.find((item) => item.code === record.code);
  if (stock) {
    stock.margin = record;
  }
}

async function loadMarginData({ notify = false, renderNow = true } = {}) {
  if (marginState.loading) return false;
  const codes = getTrackedQuoteCodes().join(",");
  marginState.loading = true;
  try {
    const payload = await fetchApi(`/api/margin?codes=${encodeURIComponent(codes)}`);
    if (!payload.ok || !payload.records) {
      throw new Error(payload.error || payload.warnings?.[0] || "融資券資料回傳格式不正確");
    }
    Object.values(payload.records).forEach(mergeMarginRecord);
    marginState.loaded = true;
    marginState.records = payload.records;
    marginState.source = payload.source || "TWSE/TPEx";
    marginState.asOf = payload.date || "";
    marginState.error = "";
    marginState.warnings = payload.warnings || [];
    if (renderNow) renderDetail();
    if (notify) showToast(`融資券已更新：${payload.recordCount || 0} 檔`);
    return true;
  } catch (error) {
    marginState.loaded = false;
    marginState.error = error.message;
    if (notify) showToast("融資券更新失敗");
    return true;
  } finally {
    marginState.loading = false;
  }
}

// 均量比（metrics.volumeRatio5）在上游歷史不足或 5 日均量為 0 時合法為 null。
// 舊寫法 `volumeRatio5 || stock.avgVol` 把 null 與合法 0 都吞掉：null 沿用舊值沒錯，
// 但 0 也被當成「沒資料」而丟棄。這裡只在有有限值時覆寫，null 保留既有值（可能仍是 null）。
function mergePickVolumeRatio(stock, pick) {
  const volumeRatio5 = finiteNumberOrNull(pick.metrics?.volumeRatio5);
  if (volumeRatio5 !== null) stock.avgVol = volumeRatio5;
}

function upsertStockFromPick(pick) {
  let stock = stocks.find((item) => item.code === pick.code);
  if (isQuoteBackedStock(stock)) {
    if (!stock.groups.includes("overnight")) stock.groups = [...stock.groups, "overnight"];
    if (pick.groupName && !stock.strategies.includes(pick.groupName)) {
      stock.strategies = [...stock.strategies, pick.groupName];
    }
    stock.stage = pick.metrics?.volumeRatio5 || stock.stage;
    stock.slope = pick.metrics?.closePosition ? pick.metrics.closePosition * 10 : stock.slope;
    if (Number.isFinite(Number(pick.metrics?.turnover))) stock.turnover = Number(pick.metrics.turnover);
    mergePickVolumeRatio(stock, pick);
    if (pick.surveillance) stock.surveillance = pick.surveillance;
    return stock;
  }
  if (!stock) {
    stock = {
      code: pick.code,
      name: pick.name,
      price: pick.price,
      change: pick.changePct || 0,
      changeText: formatSignedPercent(pick.changePct || 0),
      // 隔日沖訊號沒有單量（最新一筆成交量）欄位：保留未知，等官方報價接上；不硬寫 0（2026-09-09 第五批②，與 CUA-01 同類）。
      unit: null,
      total: pick.volumeLots || 0,
      signal: signalFromChange(pick.changePct),
      stage: pick.metrics?.volumeRatio5 || 0,
      slope: pick.metrics?.closePosition ? pick.metrics.closePosition * 10 : 0,
      streak: pick.score || 0,
      flow: Math.round((pick.metrics?.volumeRatio20 || 0) * 100),
      turnover: Number(pick.metrics?.turnover) || 0,
      avgVol: finiteNumberOrNull(pick.metrics?.volumeRatio5),
      groups: ["overnight"],
      strategies: [pick.groupName],
      // 用「隱含昨收→訊號日收盤」兩點起步，之後官方報價會把真實價格接上去；
      // 不再用均線值假造價格路徑。
      spark: [
        Number.isFinite(Number(pick.changePct)) ? pick.price / (1 + Number(pick.changePct) / 100) : null,
        pick.price,
      ].filter(Number.isFinite),
    };
    if (stock.spark.length < 2) stock.spark = [pick.price, pick.price];
    stocks.push(stock);
  }
  stock.name = pick.name;
  stock.price = pick.price;
  stock.change = pick.changePct || 0;
  stock.changeText = formatSignedPercent(pick.changePct || 0);
  stock.signal = signalFromChange(stock.change);
  stock.total = pick.volumeLots || stock.total;
  stock.stage = pick.metrics?.volumeRatio5 || stock.stage;
  stock.slope = pick.metrics?.closePosition ? pick.metrics.closePosition * 10 : stock.slope;
  if (Number.isFinite(Number(pick.metrics?.turnover))) stock.turnover = Number(pick.metrics.turnover);
  mergePickVolumeRatio(stock, pick);
  stock.surveillance = pick.surveillance || null;
  stock.official = true;
  stock.source = pick.source;
  stock.sourceKind = "overnight-signal";
  stock.quoteMissing = false;
  stock.priceOrigin = null;
  stock.corporateActionBaseline = false;
  stock.exchange = pick.exchange;
  stock.asOf = pick.asOf;
  stock.open = null;
  stock.high = null;
  stock.low = null;
  stock.previousClose = null;
  stock.priceChange = null;
  return stock;
}

// ===== 長查詢等待（2026-09-09 CUA-05，computer use 心得 F05）=====
// 舊文案「第一次約需 10–30 秒」「數十秒」是硬承諾，實測隔日沖 1 分 41 秒、策略 2 分多；提示也沒說可以先做別的事。
// 這裡只做純顯示：記本次請求 startedAt，每秒只改一個 [data-scan-wait] 節點的文字，不重畫整頁、不掛 aria-live、
// 不新增 server progress 或假百分比，也不動 fetchApi 的 600 秒 deadline。30 秒是說明切換門檻，不是承諾完成時間。
const SCAN_WAIT_SLOW_AFTER_MS = 30 * 1000;
const scanWaitTimers = new Map();

function scanWaitText(startedAt, now = Date.now()) {
  const elapsedSeconds = startedAt ? Math.max(0, Math.floor((now - startedAt) / 1000)) : 0;
  if (elapsedSeconds * 1000 < SCAN_WAIT_SLOW_AFTER_MS) return "正在讀取官方資料與計算，可先搜尋股票或使用其他頁面，完成後會自動顯示。";
  return `這次等待較久，來源可能較慢；仍在等待（已等 ${elapsedSeconds} 秒），可先使用其他頁面，完成後會自動顯示。`;
}

function scanWaitHtml(key, startedAt) {
  return `<span data-scan-wait="${escapeHtml(key)}">${escapeHtml(scanWaitText(startedAt))}</span>`;
}

function scanWaitTick(key, now = Date.now()) {
  const entry = scanWaitTimers.get(key);
  if (!entry) return;
  document.querySelectorAll(`[data-scan-wait="${key}"]`).forEach((node) => {
    const text = scanWaitText(entry.startedAt, now);
    if (node.textContent !== text) node.textContent = text;
  });
}

function ensureScanWaitTimer(key, startedAt) {
  if (!startedAt) return;
  const existing = scanWaitTimers.get(key);
  if (existing && existing.startedAt === startedAt) return;
  if (existing) window.clearInterval(existing.timer);
  scanWaitTimers.set(key, { startedAt, timer: window.setInterval(() => scanWaitTick(key), 1000) });
}

function stopScanWaitTimer(key) {
  const existing = scanWaitTimers.get(key);
  if (!existing) return;
  window.clearInterval(existing.timer);
  scanWaitTimers.delete(key);
}

function renderOvernightGroups() {
  if (!el.overnightGroups) return;
  const table = document.querySelector('[data-screen-panel="overnight"] .quote-table');
  const showFallbackTable = !overnightState.error && state.overnightView !== "performance"
    && !(overnightState.loading && !overnightState.loaded) && (!overnightState.loaded || !overnightState.groups);
  if (table) table.hidden = !showFallbackTable;
  renderListFilterStatus();
  if (overnightState.error) {
    stopScanWaitTimer("overnight");
    el.overnightGroups.hidden = false;
    el.overnightGroups.classList.remove("is-single-group");
    // 逾時只是本頁等候上限到了，不代表 server 採集失敗；給重試按鈕，重試是使用者操作、不零秒自動循環。
    const timedOut = overnightState.errorCode === "REQUEST_TIMEOUT";
    el.overnightGroups.innerHTML = `
      <div class="overnight-error">
        <strong>${timedOut ? "隔日沖清單等待逾時" : "官方隔日沖清單產生失敗"}</strong>
        <span>${escapeHtml(overnightState.error)}</span>
        <small>${timedOut ? "伺服器可能仍在處理，這不代表採集失敗；可稍後按「重試」，或先使用其他頁面。" : "請確認已用 npm start 啟動，並使用 http://127.0.0.1:5174/ 開啟。"}</small>
        <button class="more-primary" data-overnight-retry type="button">重試</button>
      </div>
    `;
    return;
  }
  if (state.overnightView === "performance") {
    el.overnightGroups.hidden = false;
    el.overnightGroups.classList.add("is-single-group");
    if (!backtestState.loaded && !backtestState.loading && !backtestState.error) {
      loadBacktestSummary();
    }
    if (!verifyHistoryState.loaded && !verifyHistoryState.loading && !verifyHistoryState.error) {
      loadVerifyHistory();
    }
    el.overnightGroups.innerHTML = `${renderVerifyHistory()}${renderBacktestPerformance()}`;
    return;
  }
  if (overnightState.loading && !overnightState.loaded) {
    el.overnightGroups.hidden = false;
    el.overnightGroups.classList.remove("is-single-group");
    ensureScanWaitTimer("overnight", overnightState.startedAt);
    el.overnightGroups.innerHTML = `<div class="overnight-empty is-loading"><span class="mini-spinner" aria-hidden="true"></span><strong>官方隔日沖清單產生中…</strong>${scanWaitHtml("overnight", overnightState.startedAt)}</div>`;
    return;
  }
  if (!overnightState.loaded || !overnightState.groups) {
    el.overnightGroups.hidden = true;
    el.overnightGroups.classList.remove("is-single-group");
    return;
  }

  const compactGroupHints = {
    strongContinuation: "收強・放量・站上均線",
    volumeDanger: "過熱／收弱・風險觀察",
    pullbackReversal: "回檔轉強・隔日觀察",
  };
  const readableGroupOrder = ["strongContinuation", "volumeDanger", "pullbackReversal"]
    .map((key) => [key, getOvernightGroupMeta(key).title, getOvernightGroupMeta(key).hint, compactGroupHints[key]]);
  const activeGroup = readableGroupOrder.find(([key]) => key === state.overnightView);
  const readableScoreGuide = {
    overview: ["分數", "公式符合度，不是勝率"],
    strongContinuation: ["強度籤", "越高代表續攻條件越完整"],
    volumeDanger: ["熱度籤", "越高代表過熱與波動越明顯"],
    pullbackReversal: ["轉強籤", "越高代表回到短線強勢的條件越多"],
  }[state.overnightView] || ["分數", "公式符合度，不是勝率"];
  const visibleGroups = state.overnightView === "overview"
    ? readableGroupOrder
    : readableGroupOrder.filter(([key]) => key === state.overnightView);
  const dateLabels = getOvernightDateLabels();
  const compactObservationLabel = dateLabels.observationDate
    ? `${compactDateLabel(dateLabels.signalDate)} → ${compactDateLabel(dateLabels.observationDate)} 觀察`
    : `${compactDateLabel(dateLabels.signalDate)} → 觀察日待確認`;
  const overviewPickLimit = 5;
  const cards = visibleGroups
    .map(([key, title, hint, compactHint]) => {
      // 關閉開關時，把注意/處置股從隔日沖清單藏起來（預設顯示）。
      const picks = (overnightState.groups[key] || []).filter((pick) => state.showSurveillance || !pick.surveillance);
      const displayedPicks = state.overnightView === "overview" ? picks.slice(0, overviewPickLimit) : picks;
      return `
        <article class="overnight-group ${state.overnightView === "overview" ? "is-overview" : "is-focused"}">
          <header>
            <div class="overnight-group-heading">
              <div class="overnight-group-titleline">
                <h2>${title}</h2>
                <strong class="overnight-group-count" title="符合條件共 ${picks.length} 檔">${picks.length}</strong>
              </div>
              <p class="overnight-group-meta">
                <span title="${dateLabels.signalLabel} → ${dateLabels.observationLabel}">${compactObservationLabel}</span>
                <span title="${hint}">${compactHint}</span>
              </p>
            </div>
          </header>
          <div class="overnight-picks">
            ${displayedPicks
              .map(
                (pick) => `
                  <button class="overnight-pick" ${overnightPickAttributes(pick, key)} type="button">
                    ${renderScoreBadge(pick, key)}
                    <span class="pick-main">
                      <strong>${escapeHtml(pick.name)}</strong>
                      <small>${pick.code} ${formatExchangeLabel(pick.exchange)}</small>
                      ${pick.surveillance ? `<span class="surv-line">${renderSurveillanceBadge(pick.surveillance)}</span>` : ""}
                    </span>
                    <span class="pick-quote">
                      <span>
                        <small>收盤價</small>
                        <strong>${formatNumber(pick.price)}</strong>
                      </span>
                      <span>
                        <small>漲幅</small>
                        <strong class="${toneFromNet(pick.changePct)}">${formatSignedPercent(pick.changePct)}</strong>
                      </span>
                    </span>
                    <span class="pick-reasons">
                      <em>條件</em>
                      ${renderReasonChips(pick.reasons)}
                    </span>
                    <span class="pick-risks">
                      <em>風險</em>
                      ${renderRiskChips(pick.riskTags)}${pick.fillRisk === "limit-up-locked" ? `<span class="pick-chip is-risk is-alert" title="訊號日整天只有漲停一個成交價：盤後追不到，次日開盤能不能買要看開盤；成績單的開盤進場口徑在觀察日也鎖死時會把它排除">漲停鎖死・買不到</span>` : ""}
                    </span>
                    ${renderFlowChips(pick)}
                    <span class="pick-backtest">
                      <em>回測</em>
                      ${renderBacktestChips(pick.recentBacktest)}
                    </span>
                  </button>
                `
              )
              .join("") || `<div class="overnight-empty">目前沒有符合條件的股票</div>`}
          </div>
          ${state.overnightView === "overview" && picks.length > displayedPicks.length
            ? `<button class="overnight-overview-more" data-overnight-view="${key}" type="button">看完整 ${picks.length} 檔</button>`
            : ""}
        </article>
      `;
    })
    .join("");

  el.overnightGroups.hidden = false;
  el.overnightGroups.classList.toggle("is-single-group", state.overnightView !== "overview");
  // 2026-09-09（CUA-07，computer use 心得 F07）：警告一則一整行、不限則數，手機首屏被四則說明占滿還沒看到股票。
  // 沿 renderDataTrustCompact 的「前 2 則＋（另有 N 則）」範本，但全文放原生 details（手機沒有 hover，不能只存 title）；
  // 展開狀態依同一個 data 鍵跨行情重繪保留（同 verificationFoldAttributes 的做法），⚠ 按鈕 toast 與摘要條單一 wrap 流不變。
  const warningList = (overnightState.warnings || []).filter(Boolean);
  const warningSpan = (warning) => `<span class="overnight-warning">⚠ ${escapeHtml(warning)}</span>`;
  const riskWarnings = warningList.filter(w => /注意|處置/.test(w) && /失敗|缺漏|不足|未完整|last-good/.test(w));
  const previewWarning = w => warningSpan(riskWarnings.includes(w) ? '注意／處置標記部分缺漏；查無標記不代表沒有風險。' : w);
  const riskAction = riskWarnings.length ? `<button type="button" class="watch-secondary-action" data-go-screen="surveillance">查看處置看板</button>` : '';
  let warnings;
  if (warningList.length > 2) {
    const previousFold = el.overnightGroups.querySelector("details[data-overnight-warnings-fold]");
    warnings = warningList.slice(0, 2).map(previewWarning).join("")
      + `<details data-overnight-warnings-fold${previousFold?.open ? " open" : ""}><summary>另有 ${warningList.length - 2} 則資料警告，展開看全部 ${warningList.length} 則</summary>${warningList.map(warningSpan).join("")}${riskAction}</details>`;
  } else {
    warnings = warningList.map(previewWarning).join("");
    if (riskWarnings.length) warnings += `<details data-overnight-warnings-fold${el.overnightGroups.querySelector('[data-overnight-warnings-fold]')?.open ? ' open' : ''}><summary>風險標記來源詳情</summary>${riskWarnings.map(warningSpan).join('')}${riskAction}</details>`;
  }
  el.overnightGroups.innerHTML = `
    <div class="overnight-summary">
      <div class="overnight-summary-primary">
        <!-- 這裡原本寫死「隔日沖總覽 v1」。它指的是面板版面版本，但畫面上從不顯示真正的
             公式版本（OVERNIGHT_FORMULA_VERSION 目前已是 v3），使用者看到的唯一一個「v」
             會被讀成引擎版本。標籤本身對使用者沒有資訊量，直接拿掉。 -->
        <strong>${state.overnightView === "overview" ? "隔日沖總覽" : `只看：${activeGroup?.[1] || "隔日沖分群"}`}</strong>
        <span><b>訊號日</b>${dateLabels.signalLabel}</span>
        <span><b>觀察日</b>${dateLabels.observationLabel}</span>
      </div>
      <div class="overnight-summary-facts">
        <span><b>來源</b><span class="provenance-badge" data-kind="official">${escapeHtml(overnightState.source)}</span></span>
        <span><b>注意／處置</b>${state.showSurveillance ? `標示中 ${overnightState.surveillanceCount} 檔` : "目前隱藏"}</span>
        <span><b>週轉率</b>依官方發行股數</span>
        ${state.overnightView === "overview" ? renderMarketStanceLine() + renderDisciplineBanner("inline") : ""}
        ${state.overnightView !== "overview" ? `<span>${activeGroup?.[2] || ""}</span>` : ""}
      </div>
      ${warnings ? `<div class="overnight-summary-warnings">${warnings}</div>` : ""}
    </div>
    ${state.overnightView === "overview" ? renderTodayFocusPanel() : ""}
    ${state.overnightView !== "overview" ? renderReadableScoreExplainer(state.overnightView) : ""}
    <div class="overnight-field-guide" aria-label="欄位說明">
      <span><strong>${escapeHtml(readableScoreGuide[0])}</strong>${escapeHtml(readableScoreGuide[1])}</span>
      <span><strong>收盤價</strong>訊號日官方日收</span>
      <span><strong>漲幅</strong>訊號日當日漲跌</span>
      <span><strong>30日回測</strong>有樣本才統計</span>
    </div>
    ${cards}
    ${state.overnightView === "overview" ? renderSignalVerification() : ""}
  `;
}

async function loadSignalVerification() {
  if (verifyState.loading) return;
  verifyState.loading = true;
  try {
    verifyState.data = await fetchApi("/api/overnight/verify");
    verifyState.error = "";
    verifyState.loaded = true;
  } catch (error) {
    if (!handleAuthRequired(error)) verifyState.error = error.message;
  } finally {
    verifyState.loading = false;
    renderOvernightGroups();
  }
}

async function loadBacktestSummary() {
  if (backtestState.loading) return;
  backtestState.loading = true;
  backtestState.error = "";
  renderOvernightGroups();
  try {
    backtestState.data = await fetchApi("/api/backtest/overnight?days=30");
    backtestState.loaded = true;
  } catch (error) {
    if (!handleAuthRequired(error)) backtestState.error = error.message;
  } finally {
    backtestState.loading = false;
    renderOvernightGroups();
  }
}

function renderSignalVerification() {
  if (verifyState.loading && !verifyState.data) {
    return `<section class="verify-panel is-pending"><strong>隔日表現驗證</strong><span>正在確認實際下一交易日...</span></section>`;
  }
  const data = verifyState.data;
  if (!data) {
    return verifyState.error
      ? `<section class="verify-panel is-pending"><strong>隔日表現驗證</strong><span>${escapeHtml(verifyState.error)}</span></section>`
      : "";
  }
  if (!data.available) {
    return `
      <section class="verify-panel is-pending">
        <strong>隔日表現驗證</strong>
        <span>${escapeHtml(data.message || "尚無可驗證的訊號")}</span>
      </section>
    `;
  }
  const summary = data.summary || {};
  // 勝率 ≥50% 才染紅；不再用「綠」表示不到一半——綠在本站是跌，會被讀成方向。
  const rateTone = (count, total) => (total && Number(count) / Number(total) >= 0.5 ? "positive" : "");
  const topRows = (data.rows || []).slice(0, 6);
  const isIntraday = data.observationPhase === "intraday";
  const phaseLabel = isIntraday ? "盤中暫定" : data.complete === false ? "正式收盤 · 部分待補" : "正式收盤";
  const coverageLabel = data.expectedSignals != null && Number.isFinite(Number(data.expectedSignals))
    ? `已驗證 ${Number(data.verifiedSignals || 0)}/${Number(data.expectedSignals || 0)}`
    : "";
  return `
    <section class="verify-panel">
      <header>
        <div>
          <strong>隔日表現驗證</strong>
          <span>${escapeHtml(compactDateLabel(data.signalDate))} 訊號 → ${escapeHtml(compactDateLabel(data.observationDate))} 實際下一交易日 · ${phaseLabel}</span>
        </div>
        <div class="verify-stats">
          ${coverageLabel ? `<span>${escapeHtml(coverageLabel)}</span>` : ""}
          <span class="${rateTone(summary.winAtOpenEntry, summary.openEntryTotal)}" title="次日開盤買、${isIntraday ? "現價" : "當日收盤"}賣，扣一買一賣模型費稅後淨報酬 > 0 的檔數——唯一實際做得到的口徑；一價漲停鎖死（開盤買不到）的檔不進分母">${glossLink('開盤進場勝率', '次日開盤進場')} ${summary.winAtOpenEntry ?? 0}/${summary.openEntryTotal ?? 0}</span>
          <span class="${rateTone(summary.winAtOpen, summary.total)}" title="訊號日收盤買的價格觀察（訊號算出來時已收盤，實際買不到）。訊號收盤至觀察日開盤的價格觀察、扣一買一賣模型費稅後淨報酬 > 0 的檔數；不是可成交保證">開盤賣勝率 ${summary.winAtOpen ?? 0}/${summary.total ?? 0}</span>
          <span class="${rateTone(summary.winAtClose, summary.total)}" title="${isIntraday ? "以現價賣出" : "觀察日收盤價賣出"}、扣費稅後淨報酬 > 0 的檔數">${isIntraday ? "現價賣勝率" : "收盤賣勝率"} ${summary.winAtClose ?? 0}/${summary.total ?? 0}</span>
          <span title="觀察日最高價曾碰到 +2%——盤中曾觸及，不是可實現損益；要在最高價出場得預掛限價單，觸及也不保證成交">盤中曾達 +2%：${summary.hitPlus2 ?? 0}/${summary.total ?? 0}</span>
          <span title="觀察日最低價曾碰到 −2%——與「曾達」可同時成立，高振幅的日子兩者常一起出現">盤中曾破 −2%：${summary.brokeMinus2 ?? 0}/${summary.total ?? 0}</span>
          <span>平均開盤進場 ${formatGrossWithNet(summary.avgOpenEntryReturn, summary.avgOpenEntryReturnNet)}</span>
          <span>平均開盤 ${formatGrossWithNet(summary.avgOpenReturn, summary.avgOpenReturnNet)}</span>
          <span>${isIntraday ? "平均現價" : "平均收盤"} ${formatGrossWithNet(summary.avgCurrentReturn, summary.avgCurrentReturnNet)}</span>
        </div>
      </header>
      <div class="verify-rows">
        ${topRows
          .map((row) => `
            <button class="verify-chip ${Number.isFinite(row.currentReturn) ? (row.currentReturn >= 0 ? "is-up" : "is-down") : ""}" data-overnight-code="${escapeHtml(row.code)}" data-overnight-exchange="${escapeHtml(row.exchange || '')}" type="button">
              <strong>${escapeHtml(row.name)}</strong>
              <span>${row.holdingOutcomes ? '價格 ' : ''}${formatSignedPercent(row.currentReturn)}</span>
              <small>高 ${formatSignedPercent(row.highReturn)}${row.hitPlus2 ? " ✓" : ""}</small>
              ${row.holdingOutcomes ? `<small class="holding-outcome ${toneFromNet(row.holdingOutcomes.close?.netPnl)}">${holdingOutcomeText(row.holdingOutcomes.close)}</small>` : ''}
            </button>
          `)
          .join("")}
      </div>
      ${summary.holdingCoverage ? `<p>假設 1 股、不再投入：開盤含息淨報酬 ${formatSignedPercent(summary.holdingMetrics?.avgOpenReturnNet?.value)}；收盤含息淨報酬 ${formatSignedPercent(summary.holdingMetrics?.avgCloseReturnNet?.value)}。開盤 ${holdingCoverageText(summary.holdingCoverage.open)}；收盤 ${holdingCoverageText(summary.holdingCoverage.close)}。原價格觀察與觸價事件另列；模型成本為原始價款的 0.471%，未計個人股利稅／補充保費，公告應收不代表實際入帳。</p>` : ''}
      <small>觀察日依官方交易日序列判定；每檔日期必須完全相等。基準＝訊號日收盤價。「曾達／曾破」看觀察日最高／最低，是盤中曾觸及、不是可實現損益；勝率看開盤賣／收盤賣扣費稅後是否為正。盤中結果不會寫入正式長期統計。</small>
    </section>
  `;
}

async function loadVerifyHistory() {
  if (verifyHistoryState.loading) return;
  verifyHistoryState.loading = true;
  try {
    verifyHistoryState.data = await fetchApi("/api/overnight/verify/history");
    verifyHistoryState.error = "";
    verifyHistoryState.loaded = true;
  } catch (error) {
    if (!handleAuthRequired(error)) verifyHistoryState.error = error.message;
  } finally {
    verifyHistoryState.loading = false;
    renderOvernightGroups();
  }
}

// 成績單依「快照建立當天大盤在季線上／下」分兩欄：同一批紀錄拆開看，才看得出是策略有效還是大盤在漲。
function renderVerifyRegimeLine(totals) {
  const by = totals?.byRegime;
  if (!by) return "";
  const rate = (hit, total) => (total ? `${Math.round((hit / total) * 100)}%` : "--");
  // 分層也套同一個最小天數：未滿只講累積進度，不印百分比（「季線下 1 天：60%」是誤導）；達到後附區間。
  const part = (label, bucket) => {
    if (!bucket?.days) return `${label} 0 天`;
    const minDays = Number(bucket.minDays) || 20;
    if (bucket.metricCoverage) {
      const entry = bucket.metricCoverage.winAtOpenEntry;
      const open = entry || bucket.metricCoverage.winAtOpen;
      const openLabel = entry ? "開盤進場" : "開盤觀察";
      const openHits = entry ? bucket.winAtOpenEntry : bucket.winAtOpen;
      const close = bucket.metricCoverage.winAtClose;
      return `${label}：${openLabel} ${open?.validDays >= minDays ? rate(openHits, open.validCount) : `累積中 ${open?.validDays || 0}/${minDays} 日`}・收盤觀察 ${close?.validDays >= minDays ? rate(bucket.winAtClose, close.validCount) : `累積中 ${close?.validDays || 0}/${minDays} 日`}`;
    }
    if (bucket.days < minDays) return `${label} ${bucket.days} 天（累積中 ${bucket.days}/${minDays}）`;
    const ci = bucket.ci?.winAtOpen;
    const ciText = ci && Number.isFinite(ci.low) && Number.isFinite(ci.high) ? `（區間 ${Math.round(ci.low * 100)}～${Math.round(ci.high * 100)}%）` : "";
    return `${label} ${bucket.days} 天：開盤賣 ${rate(bucket.winAtOpen, bucket.signals)}${ciText}・收盤賣 ${rate(bucket.winAtClose, bucket.signals)}`;
  };
  const unknown = by.unknown?.days ? `・位階未知 ${by.unknown.days} 天` : "";
  return `<p class="verify-regime" title="以快照建立當天的加權指數與 60 日均線的距離分層：高於 1% 季線上、低於 −1% 季線下、±1% 內季線附近（貼著均線那幾天分到上或下都是噪音）；同一批紀錄拆開看，不改任何選股">${glossLink("大盤", "大盤位階")}${part("季線上", by.aboveMa60)}｜${by.nearMa60?.days ? `${part("季線附近", by.nearMa60)}｜` : ""}${part("季線下", by.belowMa60)}${unknown}</p>`;
}

function verificationMetricNote(metric) {
  return metric ? `有效 ${metric.validCount}/${metric.totalCount}・缺 ${metric.missingCount}・${metric.validDays || 0} 個訊號／觀察日` : '欄位覆蓋未知';
}

function verificationMetricValue(metric, key, strategy) {
  if (metric?.reason === 'legacy-unknown-cost-model') return '未知（成本模型未記錄）';
  if (!Number.isFinite(metric?.value) || !metric.validCount) return '--';
  const count = strategy === 'swing' ? metric.validCount : metric.validDays;
  if (!(count >= 20)) return `累積中 ${count || 0}/20 ${strategy === 'swing' ? '筆' : '天'}`;
  return /Rate$|^winAt|^hitPlus|^brokeMinus/.test(key) ? `${formatNumber(metric.value * (strategy === 'overnight' ? 100 : 1),1)}%` : formatSignedPercent(metric.value);
}

function verificationIdentityNote(identity = {}) {
  const text = Object.entries(identity).map(([key,value]) => `${escapeHtml(key)} ${escapeHtml(value)}`).join(' · ');
  return `${text}${Object.values(identity).some(value => String(value).includes('legacy-unknown')) || !identity.returnBasis || !identity.costModelVersion ? '；缺少模型證據，未補造歷史口徑' : ''}`;
}

function holdingOutcomeText(outcome) {
  if (!Number.isFinite(outcome?.netPnl)) return '含息持有：未知（事件、來源或成本未完整）';
  const pnl = `${outcome.netPnl > 0 ? '+' : ''}${formatNumber(outcome.netPnl, 3)}`;
  return `含息持有 ${Number.isFinite(outcome.holdingReturnPct) ? formatSignedPercent(outcome.holdingReturnPct) : '報酬率未定義'}；模型損益 ${pnl} 元`;
}

function holdingCoverageText(coverage) {
  if (!coverage) return '';
  return `含息損益有效 ${coverage.validCount}/${coverage.totalCount}・報酬率有效 ${coverage.returnValidCount}/${coverage.totalCount}・缺 ${coverage.missingCount}・不支援 ${coverage.unsupportedCount}`;
}

function renderVerificationCostRisk(costRisk, strategy) {
  if (!costRisk) return '';
  if (strategy === 'overnight') return ['open','close'].map(key => `<div class="verification-cost-risk"><strong>${key === 'open' ? '開盤' : '收盤'}成本與風險</strong>${renderVerificationCostRisk(costRisk[key], 'swing')}</div>`).join('');
  const note = metric => `有效 ${escapeHtml(metric?.validCount ?? 0)}/${escapeHtml(metric?.totalCount ?? 0)}；缺 ${escapeHtml(metric?.missingCount ?? 0)}${metric?.reason ? `・${escapeHtml(metric.reason)}` : ''}`;
  const reasons = metric => Object.entries(metric?.missingReasons || {}).map(([reason,count]) => `${escapeHtml(reason)} ${escapeHtml(count)}`).join('；');
  const r = costRisk.netR;
  return `<div class="verification-cost-risk">
    <p>${glossLink('成本敏感度')}（假設壓力）：${escapeHtml(costRisk.costSensitivity?.scenarioVersion || '情境版本未知')}。以下為同組有效樣本的平均報酬，不是策略期望值。</p>
    ${(costRisk.costSensitivity?.scenarios || []).map(s => `<p>${s.extraCostBps === 0 ? '基準（額外 0 bps）' : `壓力（額外 ${escapeHtml(s.extraCostBps)} bps）`}：${formatSignedPercent(s.returnPct?.value)}；${note(s.returnPct)}${reasons(s.returnPct) ? `；${reasons(s.returnPct)}` : ''}</p>`).join('')}
    <p>${glossLink('事後 netR')} 平均：${Number.isFinite(r?.value) ? `${r.value.toFixed(2)}R` : '未定義'}；${note(r)}${reasons(r) ? `；${reasons(r)}` : ''}。</p>
  </div>`;
}

// 僅保存目前成績單的 disclosure；完整模型 key 避免別組模型借用展開狀態。
function verificationFoldAttributes(key) {
  const previous = [...document.querySelectorAll('details[data-verification-fold]')].find(node => node.dataset.verificationFold === key);
  return `data-verification-fold="${escapeHtml(key)}"${previous?.open ? ' open' : ''}`;
}

function renderVerificationBenchmarks(data, strategy) {
  if (!data) return '';
  const count = value => Number.isFinite(value) ? value : '--';
  const reasonText = reason => ({'pool-incomplete':'候選池證據未齊','price-evidence-missing':'價格證據待補',
    'official-session-price-missing':'指定交易日缺 K','official-price-source-unavailable':'官方價格來源暫不可用',
    'official-session-horizon-unavailable':'固定期間官方交易日尚未齊備','official-calendar-source-unavailable':'官方交易日來源暫不可用',
    'frozen-official-close-unproven':'凍結來源無法證明官方收盤','frozen-close-source-revision-mismatch':'歷史收盤與凍結原價不一致',
    'official-action-ratio-missing':'公司行動參考價比率不明','pool-evidence-incomplete':'候選池資料不足，依排程重試'}[reason] || reason);
  return `<div class="verification-benchmark"><strong>相對候選池的同期間報酬差</strong>
    ${data.window ? `<p>視圖截至 ${escapeHtml(data.window.asOf || '--')}，${strategy === 'swing' ? '近 90 個日曆日，' : ''}跨模型最多 ${count(data.window.limit)} 份正式採集，完整模型分組計算。本次 ${count(data.window.includedCaptures)}/${count(data.window.availableCaptures)} 份${data.window.fromDate ? `，日期 ${escapeHtml(data.window.fromDate)} → ${escapeHtml(data.window.throughDate)}` : ''}${data.window.hasOlder ? '；較早證據仍保存，未送入本次視圖' : ''}。</p>` : ''}
    <p>候選池含入選股，各市場依當時凍結名單等權；每市場資料完整才配對，缺漏不移除原候選。配對單位是已發布訊號，同股不同場景仍是不同觀察，不是帳戶或獨立部位績效。</p>
    <p>兩邊同為官方還原參考價格觀察，各扣 0.471% 近似成本；不含現金股利持有模型。固定期間與停損／達標退出分列；資料不足顯示未定義，缺漏未必隨機。</p>
    ${!(data.models || []).length ? `<p>${data.reason === 'outside-display-window' ? '目前顯示範圍內沒有凍結候選池紀錄；較早證據仍保留。' : '尚無可用的凍結候選池紀錄；舊池不回填。'}</p>` : ''}
    ${(data.models || []).map(model => {
      const key = `${strategy}:${model.modelKey}:benchmark`;
      const cohorts = (data.cohorts || []).filter(c => c.modelKey === model.modelKey);
      return `<div class="verification-model"><p>${model.horizon === 'next-open-to-session-15-close' ? '訊號後第 1 個官方交易日開盤 → 第 15 個官方交易日收盤' : '訊號日凍結官方收盤 → 次一官方交易日收盤'}。</p>
        <p>報酬差：${Number.isFinite(model.meanDifference) ? `${model.meanDifference > 0 ? '+' : ''}${model.meanDifference.toFixed(2)} 個百分點` : '未定義'}；配對訊號 ${count(model.pairedCount)}/${count(model.eligibleCount)}，有效日期 ${count(model.pairedDays)}/${count(model.eligibleDays)}。</p>
        <p>同一配對交集：入選平均 ${formatSignedPercent(model.strategyMean)}／候選池平均 ${formatSignedPercent(model.benchmarkMean)}。模型 ${escapeHtml(model.benchmarkSpec?.version || '未知')}。</p>
        <details ${verificationFoldAttributes(key)}><summary data-verification-summary="${escapeHtml(key)}">候選池覆蓋、進度與發布時間</summary>
          <p>原採集模型：${verificationIdentityNote(model.captureIdentity || {})}</p>
          <p>收盤發布晚於同次收盤，收盤價只作觀察；次開另揭露當時可得性。日 K 不證明成交。背景每輪至多一組採集、四檔、三個月，來源不足按排程重試，不保證短時間補完。</p>
          ${cohorts.map(cohort => `<div><strong>${escapeHtml(cohort.tradeDate || '--')}</strong><p>配對訊號 ${count(cohort.pairedCount)}/${count(cohort.eligibleCount)}；${cohort.status === 'complete' ? '證據已保存' : cohort.status === 'unavailable' ? '資料不足' : '背景待補'}，游標 ${count(cohort.cursor)}${cohort.reason ? `・${escapeHtml(reasonText(cohort.reason))}` : ''}。</p>
            ${Object.entries(cohort.poolCoverage || {}).map(([exchange,pool])=>`<p>${escapeHtml(exchange)} 池覆蓋 ${count(pool.validCount)}/${count(pool.eligibleCount)} 檔${pool.status !== 'complete' ? '，尚不配對' : ''}；${escapeHtml(pool.period?.entryDate || '--')} → ${escapeHtml(pool.period?.exitDate || '--')}。${[...new Set(pool.missingReasons || [])].map(reason=>escapeHtml(reasonText(reason))).join('、')}</p>`).join('')}
            ${Object.entries(cohort.missingReasons || {}).map(([reason,n])=>`<p>${escapeHtml(reasonText(reason))}：${count(n)} 筆訊號</p>`).join('')}
            ${(cohort.paired || []).some(row=>row.timing==='late-publication') ? '<p>含已知晚於開盤發布的價格觀察，不代表當時可進場。</p>' : ''}
            ${(cohort.paired || []).some(row=>['timing-uncertain','timing-unknown'].includes(row.timing)) ? '<p>含發布時間不確定的價格觀察，無法證明開盤前可得。</p>' : ''}
          </div>`).join('')}
        </details></div>`;
    }).join('')}</div>`;
}

function renderVerificationMeasurement(data, strategy) {
  const cohort = data.cohort;
  if (!cohort) return '';
  const head = cohort.headline || {};
  const holding = head.identity?.returnBasis === 'cash-holding-return';
  const coverage = data.captureCoverage || {};
  const labels = { avgResultPctNet: '歷史平均淨報酬', netProfitRate: '淨獲利率', targetHitRate: '達標率',
    avgOpenReturn: '開盤價格報酬', avgCloseReturn: '收盤價格報酬', avgHighReturn: '最高價格報酬',
    avgOpenReturnNet: '開盤觀察淨報酬', avgCloseReturnNet: '收盤觀察淨報酬', hitPlus2: '曾達+2%', brokeMinus2: '曾破−2%', winAtOpen: '開盤觀察淨獲利率', winAtClose: '收盤觀察淨獲利率' };
  return `<div class="verification-measurement">
    <p>${holding ? '假設 1 股含息持有結果，並列價格觀察' : '價格觀察'}・${strategy === 'swing' ? '訊號日後 15 個官方交易日窗口' : '下一實際交易日完整觀察'}；非可成交回測或帳戶收益。
      已發 ${head.issued || 0} 筆／${head.signalDays || 0} 個訊號日・成熟 ${head.matureCount || 0}・未成熟 ${head.immatureCount || 0}・成熟未知 ${head.unknownCount || 0}。
      完整紀錄自 ${escapeHtml(coverage.fullRecordStartDate || '尚未開始')}；採集連續覆蓋仍須核對官方日曆。</p>
    <details class="verification-denominators" ${verificationFoldAttributes(`${strategy}:denominators`)}><summary data-verification-summary="${strategy}:denominators">分母、模型與來源</summary>
      <p>有效部分為條件式統計，缺漏未必隨機；0 訊號日是採集成功，不是收益樣本日。日叢集區間仍假設日間獨立；波段跨日持有重疊不代表精度保證。</p>
      ${holding ? '<p>每筆固定假設 1 股、股利不再投入；成本＝原始價款 × 0.471%，報酬分母為原始價款。公告股利以假設應收估值，不代表已收到現金；未計個人股利稅與補充保費。來源範圍為官方除權息，配股欠可處分股數／零碎結算證據、現增參與未知或成本缺漏時不產生精確淨值。價格「曾達／曾破」仍只描述觸價事件。已結案的含息未知結果依當次證據保存，不會自動補算；原價格仍可查閱。</p>' : ''}
      <p>成本壓力只從已含基準成本的淨報酬再扣額外假設；100 bps＝1 個百分點，不重扣 0.471%。基準手續費採 6 折（乘 0.6），未計最低手續費、個人股利稅與補充保費。跳空已反映在原退出價，不重扣；壓力情境不改寫原價，也不代表日內低價以下實際可成交。</p>
      <p>事後 netR＝完整淨損益 ÷ 初始風險金額；初始風險＝（原始進場價−當時鎖定的有效停損價）×原始股數，不加成本，移停、公司行動與重開報表均不改分母。缺原始股數／停損或完整淨損益就未定義；隔日沖沒有事先計畫停損，不顯示 R 數值。選股卡的計畫淨 RR 與部位風險預算是不同用途。</p>
      ${strategy === 'swing' ? `<p>成熟日曆：${escapeHtml(cohort.calendar?.source || '官方月份覆蓋未知')}；已確認至 ${escapeHtml(cohort.calendar?.through || '--')}。足夠已知交易日可證成熟，但缺連續覆蓋時不宣稱精確總天數。</p>` : ''}
      <p>採集 ${coverage.completeCount ?? '--'}/${coverage.expectedCount ?? '--'} 個已知官方交易日；${escapeHtml(coverage.expectedDateReason || '日曆覆蓋未知')}。
        舊紀錄 ${data.population?.legacy?.samples || 0} ${strategy === 'swing' ? '筆驗證單' : '份快照'}，無完整 issued／未進場分母，原證據保留。</p>
      ${(cohort.models || []).map(model => `<div class="verification-model"><strong>${escapeHtml(model.identity?.entryModel || '模型未知')}</strong>
        <p>${verificationIdentityNote(model.identity)}</p>
        ${model.holdingCoverage ? `<p>${strategy === 'swing' ? holdingCoverageText(model.holdingCoverage) : `開盤 ${holdingCoverageText(model.holdingCoverage.open)}；收盤 ${holdingCoverageText(model.holdingCoverage.close)}`}</p>` : ''}
        <p>已發 ${model.issued || 0}・成熟 ${model.matureCount || 0}・未成熟 ${model.immatureCount || 0}・未知 ${model.unknownCount || 0}；未進場 ${model.noEntry || 0}／待補 ${model.pending || 0}／已估值 ${model.resolved ?? model.signals ?? 0}／未解 ${model.unresolved || 0}；分盤 ${model.periodicCallSamples || 0} 另列。</p>
        ${model.resultBasis === 'original-close-observation-exit-and-window' ? '<p>次開價格觀察沿用原收盤退出與窗口；發布時間不明者不進有效前向結果，並非完整交易模擬。</p>' : ''}
        ${Object.entries(model.metricCoverage || {}).filter(([key]) => labels[key]).map(([key,metric]) => `<p>${model.identity?.returnBasis === 'cash-holding-return' && /Net$|netProfitRate|winAt/.test(key) ? labels[key].replace('觀察','含息持有').replace('歷史平均','含息持有平均') : labels[key]}：${verificationMetricValue(metric,key,strategy)}；${verificationMetricNote(metric)}${metric.reason ? `・${escapeHtml(metric.reason)}` : ''}</p>`).join('')}
        ${renderVerificationCostRisk(model.costRisk, strategy)}
        ${(model.scenarios || []).some(s => s.costRisk) ? `<details ${verificationFoldAttributes(`${strategy}:${model.modelKey || JSON.stringify(model.identity)}:cost-strata`)}><summary data-verification-summary="${escapeHtml(`${strategy}:${model.modelKey || JSON.stringify(model.identity)}:cost-strata`)}">場景、位階與分盤成本明細</summary>${model.scenarios.map(s => `<div><strong>${escapeHtml(swingScenarioName(s.scenario))}・連續競價</strong>${renderVerificationCostRisk(s.costRisk, strategy)}${Object.entries(s.byRegime || {}).map(([key,group]) => `<strong>${escapeHtml(key)}</strong>${renderVerificationCostRisk(group.costRisk, strategy)}`).join('')}<strong>含分盤敏感度（非成交保證）</strong>${renderVerificationCostRisk(s.withPeriodicCall?.costRisk, strategy)}</div>`).join('')}</details>` : ''}
        ${strategy === 'overnight' && model.costRisk ? `<details ${verificationFoldAttributes(`${strategy}:${model.modelKey || JSON.stringify(model.identity)}:cost-strata`)}><summary data-verification-summary="${escapeHtml(`${strategy}:${model.modelKey || JSON.stringify(model.identity)}:cost-strata`)}">大盤位階成本明細</summary>${Object.entries(model.byRegime || {}).map(([key,group]) => `<strong>${escapeHtml(key)}</strong>${renderVerificationCostRisk(group.costRisk, strategy)}`).join('')}</details>` : ''}
        ${Object.entries(model.missingReasons || {}).map(([reason,count]) => `<p>${escapeHtml(reason)}：${count}</p>`).join('')}
      </div>`).join('')}
      ${renderVerificationBenchmarks(data.benchmarks, strategy)}
      ${(data.modelGroups || []).length ? `<p class="verification-saved-models">其他已存觀察模型：${data.modelGroups.map(group => `${verificationIdentityNote(group.identity)} ${group.samples ?? group.days ?? 0} ${strategy === 'swing' ? '筆' : '日'}`).join('；')}。其舊母體結果與原明細保留，不併入正式成熟比較。</p>` : ''}
      ${strategy === 'swing' ? (data.scenarios || []).map(s => `<div class="verification-original-results"><p>保留的原結案口徑・${escapeHtml(swingScenarioName(s.scenario))}：${s.resolved || 0} 筆；達標率 ${s.winRate == null ? '--' : `${formatNumber(s.winRate,1)}%`}；歷史平均淨報酬 ${formatSignedPercent(s.avgResultPctNet)}。${verificationMetricNote(s.metricCoverage?.avgResultPctNet)}</p>${swingDistributionLine(s)}</div>`).join('') : data.totals ? `<p>保留的原觀察口徑：${data.totals.days || 0} 日／${data.totals.signals || 0} 筆；平均開盤 ${formatSignedPercent(data.totals.avgOpenReturn)}；平均收盤 ${formatSignedPercent(data.totals.avgCloseReturn)}。</p>` : ''}
    </details></div>`;
}

function renderVerifyHistory() {
  if (verifyHistoryState.loading && !verifyHistoryState.data) {
    return `<div class="overnight-empty is-loading"><span class="mini-spinner" aria-hidden="true"></span>驗證紀錄計算中…</div>`;
  }
  const data = verifyHistoryState.data;
  if (!data) {
    return verifyHistoryState.error
      ? `<div class="overnight-empty">驗證紀錄讀取失敗：${escapeHtml(verifyHistoryState.error)}</div>`
      : "";
  }
  if (!data.records?.length) {
    return `<div class="overnight-empty">${escapeHtml(data.message || "尚未累積驗證紀錄")}</div>`;
  }
  const rate = (hit, total) => (Number.isFinite(hit) && total ? `${Math.round((hit / total) * 100)}%` : "--");
  // 手機（≤760px）一天一行：日期｜開盤進場｜淨期望值｜›，點 › 展開其餘欄位；先給 visibleDays 天，「顯示更早」一次 +20。
  // 桌機 CSS 不理這些 class／按鈕（全顯示、無 ›）。
  const rowClass = (record, index) => [
    index >= verifyHistoryState.visibleDays ? "is-older" : "",
    verifyHistoryState.expanded.has(String(record.asOf)) ? "is-expanded" : "",
  ].filter(Boolean).join(" ");
  const rowToggle = (record) => `<button class="verify-row-toggle" type="button" data-verify-toggle="${escapeHtml(String(record.asOf))}" aria-expanded="${verifyHistoryState.expanded.has(String(record.asOf)) ? "true" : "false"}" aria-label="展開這一天的其餘欄位">›</button>`;
  const netMobile = (record) => `<span class="verify-net-mobile" data-col="淨期望值">${Number.isFinite(record.openEntryNet?.avg) ? formatSignedPercent(record.openEntryNet.avg) : "--"}</span>`;
  const rows = data.records
    .map((record, index) => (record.status !== "final" || record.complete === false)
      ? `
        <div class="verify-history-row is-pending ${rowClass(record, index)}">
          <span data-col="訊號→觀察">${escapeHtml(compactDateLabel(record.asOf))}→${escapeHtml(compactDateLabel(record.observationDate))}</span>
          <span data-col="驗證檔數">${record.verified || 0}/${record.signals} 檔</span>
          <span class="verify-pending-note">${record.status === "partial" ? "部分官方行情待補，暫不納入累計" : "等待實際下一交易日的正式行情"}</span>
        </div>
      `
      : `
        <div class="verify-history-row ${rowClass(record, index)}">
          <span data-col="訊號→觀察">${escapeHtml(compactDateLabel(record.asOf))}→${escapeHtml(compactDateLabel(record.observationDate))}</span>
          <span data-col="驗證檔數">${record.verified} 檔</span>
          <span data-col="開盤進場">${rate(record.winAtOpenEntry, record.metricCoverage?.winAtOpenEntry?.validCount ?? record.verified)}</span>
          ${netMobile(record)}
          <span data-col="開盤觀察">${rate(record.winAtOpen, record.metricCoverage?.winAtOpen?.validCount ?? record.verified)}</span>
          <span data-col="曾達+2%">${rate(record.hitPlus2, record.metricCoverage?.hitPlus2?.validCount ?? record.verified)}</span>
          <span data-col="曾破−2%">${rate(record.brokeMinus2, record.metricCoverage?.brokeMinus2?.validCount ?? record.verified)}</span>
          <span data-col="平均開盤">${formatSignedPercent(record.avgOpenReturn)}</span>
          <span data-col="平均收盤">${formatSignedPercent(record.avgCloseReturn)}</span>
          ${rowToggle(record)}
        </div>
      `)
    .join("");
  const totals = data.cohort?.headline || data.totals;
  const holding = totals?.identity?.returnBasis === 'cash-holding-return';
  // 累計未滿 minDays 不染色、明講「累積中」；達到後附以「日」為叢集的 95% 信賴區間，染色看下界 ≥50%。
  // 15 天的區間約 ±8 個百分點——50% 與 57% 分不開，卻一個染色一個不染，那正是舊畫面的問題。
  const minDays = Number(totals?.minDays) || 20;
  const enoughDays = Boolean(totals) && Number(totals.days) >= minDays;
  const sufficient = field => (totals?.metricCoverage?.[field]?.validDays ?? totals?.days ?? 0) >= minDays;
  const ciText = (ci, field) => (sufficient(field) && ci && Number.isFinite(ci.low) && Number.isFinite(ci.high)
    ? `（區間 ${Math.round(ci.low * 100)}～${Math.round(ci.high * 100)}%）`
    : "");
  // 新母體的官方已知日期不證明歷史連續覆蓋；保留區間，首版不另給顯著性配色。
  // 染色看區間：下界 ≥ 50% 才算「贏面」；整個區間都在 50% 以下用琥珀提示（不是綠，綠＝跌）——
  // 使用者最需要被提醒的是後者，以前只有前者會變色。
  const ciTone = (ci, field) => {
    if (data.cohort || !sufficient(field) || totals?.metricCoverage?.[field]?.missingCount || !ci || !Number.isFinite(ci.low) || !Number.isFinite(ci.high)) return "";
    if (ci.low >= 0.5) return "positive";
    if (ci.high < 0.5) return "is-warn";
    return "";
  };
  // 淨期望值：夠天數才染色；正＝值得做（positive 是漲色），負＝琥珀提醒。
  const expectancyTone = (value, field) => {
    if (data.cohort || !sufficient(field) || !Number.isFinite(value)) return "";
    return value > 0 ? "positive" : value < 0 ? "is-warn" : "";
  };
  // 第一層只留三個數字（累計、開盤進場淨獲利率、淨期望值）；訊號日收盤買的觀察口徑、曾達／曾破、獲利因子、同期大盤
  // 全部收進「更多口徑」，手機預設收合、桌機展開。
  const verifyMoreOpen = !(typeof window.matchMedia === "function" && window.matchMedia("(max-width: 760px)").matches);
  const denom = field => totals?.metricCoverage?.[field]?.validCount ?? totals?.signals;
  const mainRate = field => {
    if (!denom(field)) return '--';
    if (!sufficient(field)) return `累積中 ${totals?.metricCoverage?.[field]?.validDays ?? totals?.days ?? 0}/${minDays} 天`;
    return rate(totals[field], denom(field));
  };
  return `
    <section class="verify-history" aria-label="實際驗證紀錄">
      <header>
        <div>
          <strong>${holding ? '假設含息持有與價格觀察紀錄' : '訊號價格觀察紀錄'}</strong>
          <span><strong>開盤進場</strong>＝次日開盤買、當日收盤賣，是唯一實際做得到的口徑；「開盤／收盤觀察」是訊號日收盤買的價格觀察——訊號算出來時已經收盤，實際買不到。每筆訊號只用官方認定的實際下一交易日對答案；部分資料不進累計。${holding ? '淨獲利率按完整模型含息淨損益是否為正計算' : '淨獲利率是開盤／收盤價格觀察扣模型費稅後為正的比例'}；「曾達／曾破」只是盤中曾觸及。各欄有效觀察未滿 ${minDays} 天不當結論。</span>
        </div>
        ${totals ? `
          <div class="verify-stats">
            <span>累計 ${totals.days} 天 / ${totals.signals} 檔${enoughDays ? "" : `・累積中 ${totals.days}/${minDays} 天`}</span>
            <span class="${ciTone(totals.ci?.winAtOpenEntry,'winAtOpenEntry')}" title="次日開盤買、當日收盤賣，扣模型費稅後淨報酬 > 0 的比例；觀察日一價漲停鎖死（開盤買不到）不進分母。${verificationMetricNote(totals.metricCoverage?.winAtOpenEntry)}">${glossLink('開盤進場淨獲利率', '次日開盤進場')} ${mainRate('winAtOpenEntry')}${ciText(totals.ci?.winAtOpenEntry,'winAtOpenEntry')}</span>
            <span class="${expectancyTone(totals.avgOpenEntryReturnNet, 'winAtOpenEntry')}" title="每筆「次日開盤買→當日收盤賣」扣模型費稅後的平均報酬：正才值得做，數字就是每做一筆平均賺賠多少個百分點；未計每筆最低手續費與滑價">${glossLink('淨期望值')} ${!sufficient('winAtOpenEntry') ? `累積中 ${totals?.metricCoverage?.winAtOpenEntry?.validDays ?? totals?.days ?? 0}/${minDays} 天` : Number.isFinite(totals.avgOpenEntryReturnNet) ? formatSignedPercent(totals.avgOpenEntryReturnNet) : '--'}</span>
            <details class="verify-more"${verifyMoreOpen ? " open" : ""}>
              <summary>更多口徑：訊號日收盤買的觀察（開盤／收盤）、曾達／曾破、獲利因子與連虧、同期大盤</summary>
              <span class="${ciTone(totals.ci?.winAtOpen,'winAtOpen')}" title="${verificationMetricNote(totals.metricCoverage?.winAtOpen)}">${glossLink(holding ? '開盤含息淨獲利率' : '開盤觀察淨獲利率',holding ? '假設含息持有' : '開盤賣勝率')} ${mainRate('winAtOpen')}${ciText(totals.ci?.winAtOpen,'winAtOpen')}</span>
              <span>平均開盤 ${holding ? `價格 ${formatSignedPercent(totals.avgOpenReturn)}；含息淨 ${formatSignedPercent(totals.avgOpenReturnNet)}` : formatGrossWithNet(totals.avgOpenReturn, totals.avgOpenReturnNet)}</span>
              <span class="${ciTone(totals.ci?.winAtClose,'winAtClose')}" title="${verificationMetricNote(totals.metricCoverage?.winAtClose)}">${glossLink(holding ? '收盤含息淨獲利率' : '收盤觀察淨獲利率',holding ? '假設含息持有' : '收盤賣勝率')} ${mainRate('winAtClose')}${ciText(totals.ci?.winAtClose,'winAtClose')}</span>
              <span class="${ciTone(totals.ci?.hitPlus2,'hitPlus2')}" title="觀察日最高價曾碰到 +2%（盤中曾觸及，不是可實現損益）">${glossLink('曾達+2%', '盤中曾達／曾破')} ${mainRate('hitPlus2')}${ciText(totals.ci?.hitPlus2,'hitPlus2')}</span>
              <span title="觀察日最低價曾碰到 −2%">${glossLink('曾破−2%', '盤中曾達／曾破')} ${mainRate('brokeMinus2')}</span>
              <span>平均隔日收 ${holding ? `價格 ${formatSignedPercent(totals.avgCloseReturn)}；含息淨 ${formatSignedPercent(totals.avgCloseReturnNet)}` : formatGrossWithNet(totals.avgCloseReturn, totals.avgCloseReturnNet)}</span>
              ${totals.openEntry ? `<span title="開盤進場淨口徑：獲利總和 ÷ 虧損總和；最長連虧與最差單日都以「觀察日」為單位（${totals.openEntry.days} 天）">${glossLink('獲利因子')} ${totals.openEntry.profitFactorNet != null ? `淨 ${totals.openEntry.profitFactorNet}` : '--'}・${glossLink('最長連虧', '中位數與最長連虧')} ${totals.openEntry.maxConsecutiveLossDays} 天${totals.openEntry.worstDay ? `・最差 ${escapeHtml(compactDateLabel(totals.openEntry.worstDay.day))} ${formatSignedPercent(totals.openEntry.worstDay.avgNet)}` : ''}</span>` : ''}
              ${Number.isFinite(totals?.indexBenchmark?.avgReturn) ? `<span title="同一批完成觀察日、同一段期間（訊號日收盤→觀察日收盤）、同樣日等權、同樣不扣成本：左邊是加權指數，右邊是訊號逐日平均隔日收（${totals.indexBenchmark.days} 天${totals.indexBenchmark.missingDays ? `，${totals.indexBenchmark.missingDays} 天指數缺值` : ""}）；兩邊都是價格觀察、不是可成交回測">${glossLink("同期大盤")} ${formatSignedPercent(totals.indexBenchmark.avgReturn)}${Number.isFinite(totals.indexBenchmark.strategyAvgReturn) ? `・訊號同口徑 ${formatSignedPercent(totals.indexBenchmark.strategyAvgReturn)}` : ""}</span>` : ""}
            </details>
          </div>
        ` : ""}
      </header>
      ${renderVerificationMeasurement(data, 'overnight')}
      ${renderVerifyRegimeLine(totals)}
      <div class="verify-history-table" tabindex="0" role="region" aria-label="每日觀察明細，可左右捲動">
      <div class="verify-history-row is-head">
        <span>訊號→觀察</span>
        <span>驗證檔數</span>
        <span>開盤進場</span>
        <span>開盤觀察</span>
        <span>曾達+2%</span>
        <span>曾破−2%</span>
        <span>平均開盤</span>
        <span>平均收盤</span>
      </div>
      ${rows}
      </div>
      ${data.records.length > verifyHistoryState.visibleDays
        ? `<button class="verify-older" type="button" data-verify-more>顯示更早 ${Math.min(20, data.records.length - verifyHistoryState.visibleDays)} 天（共 ${data.records.length} 天）</button>`
        : ""}
    </section>
  `;
}

function renderBacktestPerformance() {
  if (backtestState.loading) {
    return `<div class="overnight-empty is-loading"><span class="mini-spinner" aria-hidden="true"></span>回測計算中，可先看其他分頁，完成後會自動顯示…</div>`;
  }
  if (backtestState.error) {
    return `<div class="overnight-error"><strong>回測讀取失敗</strong><span>${escapeHtml(backtestState.error)}</span></div>`;
  }
  const data = backtestState.data;
  if (!data?.summary) {
    return `<div class="overnight-empty">尚未載入回測資料</div>`;
  }
  const rate = (value) => (Number.isFinite(Number(value)) ? `${(Number(value) * 100).toFixed(0)}%` : "--");
  const ret = (value) => (Number.isFinite(Number(value)) ? formatSignedPercent(value) : "--");
  const cards = Object.entries(data.summary)
    .map(([key, item]) => `
      <article class="performance-card is-${key === "volumeDanger" ? "danger" : key === "pullbackReversal" ? "reversal" : "momentum"}">
        <header>
          <strong>${escapeHtml(item.groupName || key)}</strong>
          <span>樣本 ${item.sampleSize ?? 0} 次</span>
        </header>
        <dl>
          <div><dt>開盤賣勝率</dt><dd>${rate(item.winAtOpenRate)}</dd></div>
          <div><dt>收盤賣勝率</dt><dd>${rate(item.winAtCloseRate)}</dd></div>
          <div><dt>盤中曾達 +2%</dt><dd>${rate(item.hitPlus2Rate)}</dd></div>
          <div><dt>盤中曾破 −2%</dt><dd>${rate(item.brokeMinus2Rate)}</dd></div>
          <div><dt>平均開盤</dt><dd>${ret(item.avgOpenReturn)}</dd></div>
          <div><dt>平均最高</dt><dd>${ret(item.avgHighReturn)}</dd></div>
          <div><dt>平均收盤</dt><dd>${formatGrossWithNet(item.avgCloseReturn, item.avgCloseReturnNet)}</dd></div>
        </dl>
      </article>
    `)
    .join("");
  return `
    <div class="overnight-summary">
      <strong>候選股自身的歷史統計（近 ${data.days || 30} 個交易日）</strong>
      <span>樣本股票：今天入選的 ${data.sampleCodes?.length || 0} 檔</span>
      <span>基準：訊號日收盤 → 實際下一交易日開高收</span>
      <span>產生：${escapeHtml(formatLocalTime(data.generatedAt))}</span>
    </div>
    <section class="performance-grid">${cards}</section>
    <div class="overnight-field-guide" aria-label="回測說明">
      <span><strong>這不是回測，是事後挑樣本（look-ahead）</strong>樣本只涵蓋「今天收盤後符合條件」的股票，再回頭看它們過去 30 天——入選條件（收在均線上）本身建立在未來價格路徑上，所以每個過去訊號的隔日報酬都被抬高。用零漂移隨機漫步實測，這種取樣法會把真實 edge 為 0 的策略算出 +0.3～0.5 個百分點的平均隔日報酬，與來回費稅 0.471% 同量級。請以上方「實際驗證紀錄（前向）」為準。</span>
    </div>
  `;
}

// ===== 市場位階／事件日曆（/api/market/breadth；只用官方源）=====
// 兩個引擎的多頭結構只看個股 MA60，使用者以前完全看不到「今天大盤在哪」；這一行把大盤位階、
// 漲跌家數、期指基差與未來 7 天的事件放在隔日沖總覽與策略雷達上方。5 分鐘內不重抓（伺服器同樣 5 分鐘快取）。
const marketBreadthState = { loaded: false, loading: false, loadedAt: 0, data: null, error: "" };
async function loadMarketBreadth({ force = false } = {}) {
  if (marketBreadthState.loading) return;
  if (!force && marketBreadthState.loaded && Date.now() - marketBreadthState.loadedAt < 5 * 60 * 1000) return;
  marketBreadthState.loading = true;
  try {
    marketBreadthState.data = await fetchApi("/api/market/breadth");
    marketBreadthState.error = "";
    marketBreadthState.loaded = true;
    marketBreadthState.loadedAt = Date.now();
  } catch (error) {
    marketBreadthState.error = error.message;
  } finally {
    marketBreadthState.loading = false;
    renderLiveDataUpdate();
  }
}

function renderMarketStanceLine() {
  const data = marketBreadthState.data;
  if (!data) {
    if (marketBreadthState.error) return `<p class="market-stance is-muted">市場位階暫時無法取得：${escapeHtml(marketBreadthState.error)}</p>`;
    return marketBreadthState.loading ? `<p class="market-stance is-muted">市場位階載入中…</p>` : "";
  }
  const t = data.taiex;
  const stance = t
    ? `${glossLink("大盤", "大盤位階")} ${Number(t.close).toLocaleString("en-US", { maximumFractionDigits: 2 })}・${t.aboveMa60 ? "季線上" : "季線下"}${t.aboveMa20 ? "・月線上" : "・月線下"}`
    : "大盤位階未知";
  const b = data.breadth || {};
  const breadth = b.total
    ? `漲 <span class="positive">${b.up}</span>／跌 <span class="negative">${b.down}</span>／平 ${b.flat}${Number.isFinite(b.upRatio) ? `（上漲 ${Math.round(b.upRatio * 100)}%）` : ""}`
    : "漲跌家數未知";
  // 夜盤價減現貨收盤不是基差（多了夜盤自己的變動），只有日盤才用「基差」這個詞；合約月份一起顯示。
  const basisLabel = data.basis?.session === "夜盤" ? "夜盤 vs 現貨收盤" : "期指基差";
  const basisMonth = data.basis?.contractMonth ? `（${escapeHtml(data.basis.contractMonth)}）` : "";
  const basis = data.basis && Number.isFinite(data.basis.points)
    ? `${glossLink(basisLabel, "期指基差")} ${data.basis.points >= 0 ? "+" : ""}${formatNumber(data.basis.points)}${basisMonth}`
    : "";
  const events = (data.events || []).length
    ? `本週事件：${data.events.map((e) => `${String(e.date).slice(4, 6)}/${String(e.date).slice(6, 8)} ${escapeHtml(e.label)}`).join("、")}`
    : "本週無結算／財報截止事件";
  const title = "大盤位階＝加權指數相對 20／60 日均線（只用來分層看成績單，不是選股濾網）；漲跌家數只算資料日等於基準日的上市櫃股票；期指基差＝台指期近月 − 加權指數（正＝正價差）。事件：台指期最後結算日（第三個週三，遇休市順延）、月營收公告截止（10 日）、季報截止。";
  // ⚠ 是按鈕不是 span：觸控沒有 hover、讀屏拿不到 title，點了用 toast 把 warnings 講出來。
  const warn = (data.warnings || []).length
    ? `<button type="button" class="market-stance-warn" aria-label="資料警告" data-stance-warnings="${escapeHtml(data.warnings.join("\n"))}" title="${escapeHtml(data.warnings.join("\n"))}">⚠</button>`
    : "";
  // 事件另包一個 span：手機上整行要 3 行，事件獨立換行比較好讀（桌機用 ::before 補分隔線）。
  return `<p class="market-stance" title="${escapeHtml(title)}">${[stance, breadth, basis].filter(Boolean).join("｜")}<span class="market-stance-events">${events}</span>${warn}</p>`;
}

// ===== 部位控管：單筆風險 % → 建議張數 =====
// 波段計畫給了進場與結構停損，卻沒說「買幾張」——這是散戶最常做錯的一件事。
// 建議張數 = floor(資金 × 風險% ÷ (每張的進場−停損損失))；停損不在進場下方或資金未填就不建議。
const CAPITAL_KEY = "stock1.capital.v1";
const RISK_PCT_KEY = "stock1.riskPct.v1";
const positionSizingState = { capital: 0, riskPct: 1, availableCash: null };
try {
  positionSizingState.capital = Math.max(0, Number(localStorage.getItem(CAPITAL_KEY)) || 0);
  const savedRisk = Number(localStorage.getItem(RISK_PCT_KEY));
  if (Number.isFinite(savedRisk) && savedRisk > 0) positionSizingState.riskPct = Math.min(5, savedRisk);
} catch {
  // localStorage 不可用時用預設。
}
// ===== 紀律提醒（本機偏好）=====
// 散戶最需要的不是下一個訊號，是「今天不該再做」的提醒：本月虧損上限（元）與連虧停手（筆）。
// 存在這台裝置、不進帳本；達到就在庫存頁與隔日沖總覽顯示橫幅，記完賣出也 toast。
const DISCIPLINE_KEY = "stock1.discipline.v1";
const disciplineState = { monthLossLimit: null, maxConsecutiveLosses: null };
try {
  const saved = JSON.parse(localStorage.getItem(DISCIPLINE_KEY) || "{}");
  if (Number(saved.monthLossLimit) > 0) disciplineState.monthLossLimit = Math.round(Number(saved.monthLossLimit));
  if (Number(saved.maxConsecutiveLosses) > 0) disciplineState.maxConsecutiveLosses = Math.floor(Number(saved.maxConsecutiveLosses));
} catch {
  // 本機偏好不可用時用預設（不提醒）。
}
function saveDiscipline({ monthLossLimit, maxConsecutiveLosses }) {
  disciplineState.monthLossLimit = Number(monthLossLimit) > 0 ? Math.round(Number(monthLossLimit)) : null;
  disciplineState.maxConsecutiveLosses = Number(maxConsecutiveLosses) > 0 ? Math.floor(Number(maxConsecutiveLosses)) : null;
  try {
    localStorage.setItem(DISCIPLINE_KEY, JSON.stringify(disciplineState));
  } catch {
    // 不影響顯示。
  }
}
function evaluateDiscipline(card = tradesState.scorecard) {
  const { month, streak, monthLossReached, streakReached } =
    Stock1Risk.evaluateLossLimits(card, disciplineState, taipeiTodayCompact());
  const breaches = [];
  if (monthLossReached) {
    breaches.push({ kind: "monthLoss", text: `本月已實現 ${formatMoney(month.realizedPnl, { signed: true })}，已到你設的本月虧損上限 ${formatMoney(disciplineState.monthLossLimit)}：這個月不再開新倉` });
  }
  if (streakReached) {
    breaches.push({ kind: "streak", text: `已連虧 ${streak} 筆，達到你設的停手線 ${disciplineState.maxConsecutiveLosses} 筆：先停一天，回頭看檢討再進場` });
  }
  return { breaches, month, streak };
}
function renderDisciplineBanner(variant = "panel") {
  const { breaches } = evaluateDiscipline();
  if (!breaches.length) return "";
  return `<p class="hold-discipline${variant === "inline" ? " is-inline" : ""}" role="status"><strong>${glossLink("紀律提醒")}</strong> ${breaches.map((item) => escapeHtml(item.text)).join("；")}</p>`;
}

const { positionSizeLots } = Stock1Risk;
function savePositionSizing({ capital, riskPct, availableCash }) {
  if (capital !== undefined) positionSizingState.capital = Math.max(0, Number(capital) || 0);
  if (riskPct !== undefined) positionSizingState.riskPct = Math.min(5, Math.max(0.1, Number(riskPct) || 1));
  if (availableCash !== undefined) positionSizingState.availableCash = availableCash === null || availableCash === '' ? null : Math.max(0, Number(availableCash));
  try {
    localStorage.setItem(CAPITAL_KEY, String(positionSizingState.capital));
    localStorage.setItem(RISK_PCT_KEY, String(positionSizingState.riskPct));
  } catch {
    // 不影響顯示。
  }
}
function renderPositionSizeStat(plan) {
  if (!positionSizeLots(positionSizingState.capital, positionSizingState.riskPct, plan?.entry, plan?.structuralStop)) return '';
  const input = { capital: positionSizingState.capital, riskPct: positionSizingState.riskPct, entry: plan.entry, stop: plan.structuralStop,
    availableCash: positionSizingState.availableCash, costPolicy: tradesState.settings };
  let sizing = Stock1Risk.calculateNewPositionSize({ ...input, unitShares: 1000 });
  if (!sizing) return '<div class="swing-stat swing-stat-size"><span>部位無法估算</span><small>買入費用設定未確認</small></div>';
  if (sizing.shares === 0) sizing = Stock1Risk.calculateNewPositionSize({ ...input, unitShares: 1 });
  const text = sizing.lots >= 1 ? `${sizing.lots} 張` : sizing.shares ? '不到 1 張' : '0 股';
  const odd = sizing.lots < 1 && sizing.shares > 0 ? `<small class="swing-stat-odd">零股 <strong>${sizing.shares} 股</strong>・手續費最低額依券商</small>` : '';
  return `<div class="swing-stat swing-stat-size"><span>${sizing.cashChecked ? '建議張數' : '按風險估算'} <i class="swing-stat-hint">風險 ${positionSizingState.riskPct}%</i></span><strong>${text}</strong>${odd}
    <small>${sizing.cashChecked ? `已按你提供的 ${formatMoney(sizing.availableCash)} 檢查` : '資金未檢查：未提供本次可投入金額'}</small>
    <small>需款 ${formatMoney(sizing.requiredCash)}（含買入手續費 ${formatMoney(sizing.buyFee)}）</small>
    <details><summary>部位估算假設</summary><p>新單初始風險約 ${formatMoney(sizing.initialRiskCash)}；以風險計算本金 × ${positionSizingState.riskPct}% 為預算。價差加來回成本 0.471% 近似，買費高於其中買側近似時補差額。買费按帳本目前設定：0.1425% × ${tradesState.settings.feeDiscount}，四捨五入、每筆最低 ${tradesState.settings.minFee} 元。整張不足時改估零股；按單筆委託計費，不含拆單、退出最低費差異、跳空與滑價。這些條件不能界定實際最壞損失。</p><p>風險計算本金是本機偏好，非券商可用現金。本次可投入金額只留本頁，重整或切換帳號清空。</p></details></div>`;
}

// ===== 計畫 → 到價提醒一鍵 =====
function createPlanAlerts(code, plan) {
  if (!authState.user) {
    // 登入閘就在手邊，不要叫人自己走「更多 → 帳號管理」三層。
    setLoginGateVisible(true, "登入後即可一鍵建立這三筆到價提醒（停損、目標、啟動移停）。");
    return { created: 0, skipped: 0, loginRequired: true };
  }
  const wanted = [
    ["<=", plan?.structuralStop, "結構停損"],
    [">=", plan?.target, "目標"],
    [">=", plan?.trailingTrigger, "啟動移停"],
  ].filter(([, price]) => Number.isFinite(Number(price)) && Number(price) > 0);
  let created = 0;
  let skipped = 0;
  for (const [op, price, label] of wanted) {
    const rounded = Math.round(Number(price) * 100) / 100;
    const exists = priceAlertsState.alerts.some((alert) => alert.code === code && !alert.cross && alert.op === op && Number(alert.price) === rounded);
    if (exists) {
      skipped += 1;
      continue;
    }
    if (addPriceAlert(code, op, rounded, { silent: true, note: label })) created += 1;
    else break; // 上限或其他原因；addPriceAlert 已 toast
  }
  if (created || skipped) showToast(`${code} 已建立 ${created} 筆計畫提醒${skipped ? `（${skipped} 筆已存在）` : ""}`);
  return { created, skipped };
}

let overnightLoadSeq = 0;
async function loadOvernightSignals({ notify = false } = {}) {
  const requestId = ++overnightLoadSeq;
  overnightState.loading = true;
  overnightState.error = "";
  overnightState.errorCode = "";
  overnightState.startedAt = Date.now();
  // 第一次載入或逾時後重試：立刻畫出等待狀態（含經過時間），不讓逾時卡與重試按鈕在請求期間原地不動。
  if (!overnightState.loaded) renderOvernightGroups();
  void loadMarketBreadth();
  try {
    const payload = await fetchApi("/api/overnight?limit=20");
    if (requestId !== overnightLoadSeq) return;
    if (!payload.ok || !payload.groups) throw new Error(payload.error || "API 回傳格式不正確");
    overnightState.loaded = true;
    overnightState.asOf = payload.asOf;
    overnightState.source = payload.source;
    overnightState.groups = payload.groups;
    overnightState.publication = payload.publication || null;
    overnightState.surveillanceCount = payload.surveillanceCount || 0;
    overnightState.warnings = payload.warnings || [];
    const picks = Object.values(payload.groups).flat();
    picks.forEach(upsertStockFromPick);
    try {
      await syncOfficialQuotesForCodes(picks.map((pick) => pick.code));
    } catch {
      // Keep the signal list visible if quote refresh is temporarily unavailable.
    }
    if (requestId !== overnightLoadSeq) return;
    render();
    loadSignalVerification();
    if (notify) showToast("隔日沖清單已更新");
  } catch (error) {
    if (requestId !== overnightLoadSeq) return;
    if (handleAuthRequired(error)) return;
    overnightState.loaded = false;
    overnightState.error = error.message;
    overnightState.errorCode = error.code || "";
    renderOvernightGroups();
    showToast(error.code === "REQUEST_TIMEOUT" ? "隔日沖清單等待逾時，伺服器可能仍在處理" : "隔日沖清單產生失敗");
  } finally {
    // 只有最新請求才結束 loading／清 startedAt；遲到的舊 finally 不能清掉新請求的計時。
    if (requestId === overnightLoadSeq) {
      overnightState.loading = false;
      overnightState.startedAt = 0;
      stopScanWaitTimer("overnight");
    }
  }
}

function strategyNeedsReload() {
  return !strategyState.loaded && !strategyState.loading;
}

let strategyLoadSeq = 0;

async function loadStrategyBoard({ notify = false, refresh = false } = {}) {
  // 每次載入給一個遞增序號並記住當下的場景；回來時若已被新的請求取代（例如使用者切了
  // tab、又按了重新整理），就整包丟棄，避免「強勢續攻」的結果蓋到「中軌攻防」的畫面上。
  const requestId = ++strategyLoadSeq;
  const requestedScenario = strategyState.scenario;
  strategyState.loading = true;
  strategyState.error = "";
  strategyState.errorCode = "";
  strategyState.startedAt = Date.now();
  renderStrategyBoard();
  try {
    // 強制重掃（refresh=1）伺服器要登入。訪客按「重新整理」只重新載入榜單、不帶 refresh=1——
    // 以前會拿到 401 → handleAuthRequired 直接跳出登入畫面（2026-09-16 使用者回報：按重新整理不該被要求登入）。
    const forceRescan = refresh && Boolean(authState.user);
    const refreshParam = forceRescan ? "&refresh=1" : "";
    void loadMarketBreadth();
    const payload = await fetchApi(`/api/swing?scenario=${encodeURIComponent(requestedScenario)}&limit=40${refreshParam}`);
    if (requestId !== strategyLoadSeq) return; // 已過期：有更新的請求接手了
    if (!payload.ok || !Array.isArray(payload.picks)) throw new Error(payload.error || "API 回傳格式不正確");
    strategyState.loaded = true;
    strategyState.asOf = payload.asOf || "";
    strategyState.source = payload.source || "";
    strategyState.picks = payload.picks;
    strategyState.publication = payload.publication || null;
    strategyState.scenarios = payload.scenarios || [];
    strategyState.matchedCount = payload.matchedCount || payload.picks.length;
    strategyState.candidateCount = payload.candidateCount || 0;
    strategyState.generatedAt = payload.generatedAt || "";
    strategyState.riskPolicy = payload.riskPolicy || "";
    strategyState.warnings = payload.warnings || [];
    if (notify) showToast(refresh && !forceRescan ? "策略雷達已重新載入（重新掃描要登入後才會做）" : "策略雷達已更新");
  } catch (error) {
    if (requestId !== strategyLoadSeq) return; // 過期的錯誤不要覆蓋目前場景的狀態
    if (handleAuthRequired(error)) return;
    strategyState.error = error.message;
    strategyState.errorCode = error.code || "";
    strategyState.publication = null; // 失敗的這次沒有發布身份；不留上一次成功的
    if (notify) showToast(error.code === "REQUEST_TIMEOUT" ? "策略雷達等待逾時，伺服器可能仍在處理" : "策略雷達計算失敗");
  } finally {
    if (requestId === strategyLoadSeq) {
      strategyState.loading = false;
      strategyState.startedAt = 0;
      stopScanWaitTimer("strategy");
      renderStrategyBoard();
    }
  }
}

function renderSwingCard(pick) {
  const changeTone = toneFromNet(pick.changePct);
  const rr = finiteNumberOrNull(pick.plan?.rr);
  const rrTone = !Number.isFinite(rr) ? "rr-na" : rr >= 2 ? "rr-high" : rr >= 1 ? "rr-mid" : "rr-low";
  const score = Math.round(Number(pick.score) || 0);
  const scoreTier = score >= 80 ? "is-high" : score >= 65 ? "is-mid" : "is-base";
  const warns = (pick.scenario?.warns || [])
    .map((warn) => `<span class="swing-warn">${warn}</span>`)
    .join("");
  const entry = positivePriceOrNull(pick.plan?.entry) ?? NaN;
  const stop = positivePriceOrNull(pick.plan?.structuralStop) ?? NaN;
  const target = positivePriceOrNull(pick.plan?.target) ?? NaN;
  const risk = Math.max(0, entry - stop);
  const reward = Math.max(0, target - entry);
  const riskRewardBar = risk > 0 && reward > 0
    ? `
      <div class="swing-rrbar" aria-hidden="true">
        <span class="swing-rrbar-tag loss">停損 ${formatNumber(stop)}</span>
        <span class="swing-rrbar-track">
          <i class="loss" style="flex:${risk.toFixed(2)}"></i>
          <b class="swing-rrbar-entry"></b>
          <i class="gain" style="flex:${reward.toFixed(2)}"></i>
        </span>
        <span class="swing-rrbar-tag gain">目標 ${formatNumber(target)}</span>
      </div>`
    : "";
  const bollMid = Number(pick.indicators?.bollMid);
  const price = Number(pick.price);
  const distToMid = Number.isFinite(bollMid) && bollMid ? ((price - bollMid) / bollMid) * 100 : null;
  const volRatio = Number(pick.volumeRatio5);
  // facts 拆成「標籤＋數值」：只有標籤是可點名詞（gloss-link），數值不可點，避免整串都帶虛線。
  const facts = [];
  if (Number.isFinite(bollMid)) facts.push({ lb: glossLink("中軌"), v: formatNumber(bollMid) });
  if (Number.isFinite(distToMid)) facts.push({ lb: glossLink("距中軌", "中軌"), v: `${distToMid >= 0 ? "+" : ""}${distToMid.toFixed(1)}%` });
  if (Number.isFinite(volRatio)) facts.push({ lb: glossLink("量比", "量比5"), v: volRatio.toFixed(2) });
  facts.push({ lb: "均量", v: `${Number(pick.avgVolLots || 0).toLocaleString("en-US")} 張` });
  const factsHtml = facts.map((fact) => `<span>${fact.lb} ${fact.v}</span>`).join("");
  // 進場提示：先點明「進場＝收盤價」（解決『右上收盤和左下進場為何相同』的疑惑），再依場景補上較佳買點。
  // 中軌攻防的結構停損就是中軌本身，「回測中軌再買」＝「買在停損價」並不合理 → 站穩中軌（收盤）即為進場。
  // 強勢續攻的停損在更下方（月線），5 日線遠在停損之上，回測 5 日線才是風險更小、盈虧比更好的買點。
  const scenarioKey = pick.scenario?.key;
  const closePrice = Number(pick.price);
  const structStop = stop;
  const ma5 = Number(pick.indicators?.ma5);
  let entryTipBody;
  if (
    scenarioKey === "strongContinuation" &&
    Number.isFinite(ma5) && Number.isFinite(closePrice) &&
    ma5 <= closePrice * 0.99 &&
    (!Number.isFinite(structStop) || ma5 > structStop)
  ) {
    const pullPct = ((closePrice - ma5) / closePrice) * 100;
    entryTipBody = `進場＝收盤價；想等更好價位，回測 <b>5 日線 ${formatNumber(ma5)}</b>（約 −${pullPct.toFixed(1)}%）是風險更小的買點。`;
  } else if (scenarioKey === "strongContinuation") {
    entryTipBody = `進場＝收盤價；沿上軌強勢、量能到位，現價即可進場。`;
  } else {
    entryTipBody = `進場＝收盤價；現價站穩中軌即為合理進場，跌破結構停損就出場。`;
  }
  const entryTipHtml = `<p class="swing-entry-tip"><span class="swing-entry-tip-tag">進場提示</span>${entryTipBody}</p>`;
  // 上榜亮點：把「為什麼被選出來、且划不划算」用白話講成一句，讓使用者不必自己讀那排數字去推。
  // 與場景說明(desc)互補：desc 講型態，這裡講這檔當下的強項（位置／量能／盈虧比／型態分）。
  const reasons = [];
  if (scenarioKey === "midBandDefense" && Number.isFinite(distToMid)) {
    reasons.push(Math.abs(distToMid) <= 1.5 ? "緊貼中軌、進場成本低" : "回到中軌附近");
  } else if (scenarioKey === "strongContinuation") {
    reasons.push("沿上軌強勢續攻");
  }
  if (Number.isFinite(volRatio)) {
    if (volRatio >= 1.2) reasons.push(`量能放大（量比 ${volRatio.toFixed(1)}）`);
    else if (volRatio >= 0.9) reasons.push("量能持穩");
  }
  // 「划不划算」要用**淨**盈虧比判斷（門檻也是套在淨值上）。用毛值講「相當划算」會在
  // 高風險設定上失準：毛 2.0 但停損很近時，扣掉來回成本後可能只剩 1.3。
  // 兩個數字都顯示，讓使用者看得出成本吃掉多少。
  const rrNet = finiteNumberOrNull(pick.plan?.rrNet);
  if (Number.isFinite(rr)) {
    const shown = Number.isFinite(rrNet) ? `盈虧比 ${rr.toFixed(1)}（淨 ${rrNet.toFixed(1)}）` : `盈虧比 ${rr.toFixed(1)}`;
    const judged = Number.isFinite(rrNet) ? rrNet : rr;
    reasons.push(judged >= 2 ? `${shown}、相當划算` : shown);
  }
  if (score >= 80) reasons.push(`型態分 ${score} 偏高`);
  const reasonHtml = reasons.length
    ? `<p class="swing-reason"><span class="swing-reason-tag">為何上榜</span>${reasons.join("、")}。</p>`
    : "";
  // 手機（≤760px）「為什麼入選」摺成一句（summary 印 reasons），桌機永遠展開、summary 由 CSS 隱藏；
  // 預設開合同 details.sv-fold 的 matchMedia 慣例。
  const swingWhyOpen = !(typeof window.matchMedia === "function" && window.matchMedia("(max-width: 760px)").matches);
  const whyBrief = reasons.length ? reasons.join("、") : String(pick.scenario?.desc || "");
  // 手機三格計畫：結構停損／目標旁標相對進場的百分比（桌機 CSS 不顯示）
  const pctFromEntry = (value) => {
    if (!Number.isFinite(value) || !Number.isFinite(entry) || entry <= 0) return "";
    const pct = ((value - entry) / entry) * 100;
    return `<i class="swing-stat-pct">${pct >= 0 ? "+" : ""}${pct.toFixed(1)}%</i>`;
  };
  // 收盤日期標示：少數個股的官方收盤資料會比大盤晚一個交易日（當月被限流漏抓、或官方逐檔尚未更新），
  // 這時卡片的「收盤」其實是前一交易日的價格，會與右側「即時報價」不同天。把實際日期標在「收盤」旁，
  // 避免使用者以為同一天卻對不上（例如利華卡片 6/12 收 45.1，右側面板是 6/15 即時 44.9）。
  const normDate = (d) => String(d || "").replace(/\//g, "-");
  const boardDate = normDate(strategyState.asOf);
  const pickDate = normDate(pick.asOf);
  const dateLagged = pickDate && boardDate && pickDate !== boardDate;
  // 收盤一律標出日期（例「06/15 收盤」），讓使用者一眼分辨是哪一天的收盤、不會跟右側今日即時搞混。
  const closeMD = pickDate ? pickDate.slice(5).replace("-", "/") : "";
  const closeLabel = closeMD ? `${closeMD} 收盤` : "收盤";
  const closeLabelClass = dateLagged ? "swing-price-label is-lagged" : "swing-price-label";
  const closeLabelTitle = dateLagged
    ? `這檔的官方收盤資料目前到 ${pickDate.replace(/-/g, "/")}（比大盤晚一個交易日）；右側面板顯示的是最新即時報價，所以可能不同天、數字不一樣。`
    : "當日官方收盤價（當日凍結）；右側面板是即時報價，盤中兩者會不同，屬正常。";
  // 股名帶 * ＝官方標記的「彈性面額股」（每股面額非新台幣 10 元），不是錯字也不是風險股。
  const isFlexPar = /[*＊]/.test(pick.name || "");
  const nameTitle = isFlexPar
    ? ' title="股名後的 * 是官方標記的「彈性面額股」：每股面額不是新台幣 10 元（可能 0.25／1／5 元…）。因此它的股價高低不能直接跟一般股票（面額 10 元）相比，看市值才準。這不是風險警示。"'
    : "";
  return `
    <article class="swing-card" data-swing-code="${escapeHtml(pick.code)}">
      <div class="swing-rank-badge ${scoreTier}" style="--score:${Math.max(6, Math.min(100, score))}%" title="策略評分 0–100：趨勢＋MACD動能＋貼近中軌＋量能＋流動性＋盈虧比綜合計算，越高代表型態越好且越划算；扣掉一買一賣手續費與證交稅之後的淨盈虧比小於 1 的設定不列入。RANK 依評分由高到低排名。">
        <small>RANK</small>
        <strong>${pick.rank}</strong>
        <em>${score}<i>分</i></em>
        <span class="swing-rank-bar"><b></b></span>
      </div>
      <div class="swing-head">
        <div class="swing-headline">
          <div class="swing-identity">
            <strong class="swing-nm"${nameTitle}>${escapeHtml(pick.name)}</strong>
            <span class="swing-code">${pick.code}</span>
            <span class="swing-market">${escapeHtml(pick.market || formatExchangeLabel(pick.exchange))}</span>
          </div>
          <span class="swing-quote-inline">
            <span class="${closeLabelClass}" title="${closeLabelTitle}">${closeLabel}</span>
            <span class="swing-price">${formatNumber(pick.price)}</span>
            <span class="swing-chg ${changeTone}">${formatSignedPercent(pick.changePct)}</span>
          </span>
        </div>
        <div class="swing-signal-line">
          <div class="swing-tags">
          <span class="swing-scenario-badge">${pick.scenario?.name ? glossLink(pick.scenario.name) : "—"}</span>
          ${pick.surveillance ? `<span class="surv-line swing-surv">${renderSurveillanceBadge(pick.surveillance)}</span>` : ""}
          ${pick.fillRisk === "limit-up-locked"
            ? `<span class="swing-warn is-alert" title="今天整天只有漲停這一個成交價，掛買單排不到，下方的「進場」價位今天買不到。訊號本身仍然成立，但這檔不會列入波段驗證統計。">漲停鎖死・今天買不到</span>`
            : ""}
          ${warns}
          ${renderFlowChips(pick, { inline: true })}
          </div>
          <p class="swing-desc">${escapeHtml(pick.scenario?.desc || "")}</p>
        </div>
        <details class="swing-why"${swingWhyOpen ? " open" : ""}>
          <summary><span class="swing-why-tag">為什麼入選</span><span class="swing-why-brief">${escapeHtml(whyBrief)}</span></summary>
          ${reasonHtml}
          <div class="swing-facts">${factsHtml}</div>
          ${entryTipHtml}
        </details>
      </div>
      <div class="swing-plan">
        <div class="swing-stat swing-stat-entry" title="建議進場價，預設＝當日收盤價，所以和右上角的收盤是同一個數字"><span>${glossLink("進場")}</span><strong>${formatNumber(pick.plan?.entry)}</strong></div>
        <div class="swing-stat" title="初始停損：進場後先設在收盤 −5%"><span>${glossLink("建議停損")} <i class="swing-stat-hint">−5%</i></span><strong>${formatNumber(pick.plan?.initialStop)}</strong></div>
        <div class="swing-stat" title="依支撐（擺動低點／布林下軌／月線）設的較大停損；盈虧比就是用它算的"><span>${glossLink("結構停損")}</span><strong>${formatNumber(pick.plan?.structuralStop)}${pctFromEntry(stop)}</strong></div>
        <div class="swing-stat swing-stat-sub" title="進階：股價漲到此價（收盤 +5%）後，改用移動停利往上跟、鎖住獲利。這只是提醒價：成績單的驗證不模擬移停，結案只看停損、目標與 15 日"><span>${glossLink("啟動移停")} <i class="swing-stat-hint">+5%</i></span><strong>${formatNumber(pick.plan?.trailingTrigger)}</strong></div>
        <div class="swing-stat" title="上方壓力或波段量測幅度推估的目標價${Number.isFinite(pick.plan?.nearestResistance)
          ? `。⚠ 上方 ${formatNumber(pick.plan.nearestResistance)} 還有一個更近的擺動高點，它太貼近收盤價（2% 內）所以不當目標用，但路上會先遇到它。`
          : ""}"><span>${glossLink("目標")}</span><strong>${formatNumber(pick.plan?.target)}${pctFromEntry(target)}</strong>${
          Number.isFinite(pick.plan?.nearestResistance) ? '<i class="swing-stat-hint is-warn">前有壓力</i>' : ""
        }</div>
        <div class="swing-stat swing-rr ${rrTone}" title="盈虧比＝(目標−進場)÷(進場−結構停損)。括號內是扣掉一買一賣手續費與證交稅之後的淨值，選股門檻用的是淨值（毛值會讓「剛好過關」的設定其實賠錢）"><span>${glossLink("盈虧比")}</span><strong>${Number.isFinite(rr) ? rr.toFixed(1) : "—"}${
          Number.isFinite(pick.plan?.rrNet) ? `<i class="swing-stat-hint">淨 ${pick.plan.rrNet.toFixed(1)}</i>` : ""
        }</strong></div>
        ${renderPositionSizeStat(pick.plan)}
      </div>
      ${riskRewardBar}
      <div class="swing-actions">
        <button type="button" class="swing-open" data-swing-code="${escapeHtml(pick.code)}" aria-label="${escapeHtml(pick.name)} ${escapeHtml(pick.code)} 策略明細">查看明細</button>
        <button type="button" class="swing-plan-alerts" data-plan-alerts="${escapeHtml(pick.code)}" data-plan-stop="${Number(pick.plan?.structuralStop) || ""}" data-plan-target="${Number(pick.plan?.target) || ""}" data-plan-trailing="${Number(pick.plan?.trailingTrigger) || ""}" title="一鍵建立三筆到價提醒：跌到結構停損、漲到目標、漲到啟動移停（需登入；已存在的不重複）">${authState.user ? "建立三筆到價提醒" : "登入後建立提醒"}</button>
      </div>
    </article>
  `;
}

const SWING_SCENARIO_INFO = {
  midBandDefense: { name: "中軌攻防", blurb: "回檔中軌站穩＋MACD 維持金叉", emptyHint: "可能整體偏強(個股多已噴出)，或還沒有回檔貼中軌的標的。" },
  strongContinuation: { name: "上軌續攻", blurb: "沿上軌強勢＋MACD 連續金叉", emptyHint: "可能盤勢轉弱，沿上軌的強勢股不足。" },
};

function swingScenarioInfo() {
  return SWING_SCENARIO_INFO[strategyState.scenario] || SWING_SCENARIO_INFO.midBandDefense;
}

// 發布身份 → 使用者看得懂的文案。kind 由 server 的 publishVerification 決定：
//   formal＝當日 canonical scope 的首次完整正式清單；correction＝同基準日的更正版本（不取代首次樣本）；
//   research＝非 canonical scope（例如較小候選池）；provisional＝來源未完整、之後會重算；
//   not-persisted＝這次沒有寫進資料庫。缺 kind 的舊回應只能說「未確認」，不能因為收盤時間就猜正式。
// 回傳的 kind 只對應既有 .provenance-badge[data-kind] 色調，不另發明樣式。
const STRATEGY_PUBLICATION_VIEWS = {
  formal: {
    label: "正式採集清單",
    kind: "frozen",
    title: "當日完整掃描的首次正式發布：一天只算一次、盤中不會跳動。內容為技術統計，非買賣建議，也不代表可成交或獲利。",
    recompute: "同一基準日的正式清單只算一次；要重算請按右下角「重新整理」。",
  },
  correction: {
    label: "更正版本",
    kind: "frozen",
    title: "同一基準日的更正版本；首次正式清單與其驗證樣本仍保留，不被這份取代。內容為技術統計，非買賣建議。",
    recompute: "這是同一基準日的更正版本，首次正式清單仍保留；要重算請按右下角「重新整理」。",
  },
  research: {
    label: "研究清單",
    kind: "estimated",
    title: "非正式範圍（例如較小的候選池）的研究清單，不進正式發布與驗證母體。非買賣建議。",
    recompute: "研究範圍的清單不進正式發布；要重算請按右下角「重新整理」。",
  },
  provisional: {
    label: "暫定清單・資料未完整",
    kind: "estimated",
    // 不承諾「會自動重算」：未持久化的暫定結果只有短快取，但已持久化的暫定快照當天可能被沿用，重算仍需重新整理。
    title: "掃描時來源尚未完整（例如上市／上櫃整批日期未對齊），這不是收盤凍結的正式清單，也不進正式驗證；資料補齊後按右下角「重新整理」可再算一次。非買賣建議。",
    recompute: "資料尚未完整，這份結果不算正式清單；資料補齊後按右下角「重新整理」可再算一次。",
  },
  "not-persisted": {
    label: "清單尚未確認保存",
    kind: "stale",
    title: "這次結果沒有成功寫入資料庫，不能當作已保存的正式清單；重新整理會再算一次。非買賣建議。",
    recompute: "本次結果尚未確認保存，重新整理會再算一次。",
  },
};
const STRATEGY_PUBLICATION_UNKNOWN_VIEW = {
  label: "發布狀態未確認",
  kind: "stale",
  title: "這份回應沒有附發布身份，無法判定是否為正式清單；非買賣建議。",
  recompute: "發布狀態未確認；要重算請按右下角「重新整理」。",
};

function strategyPublicationView(publication) {
  const kind = typeof publication?.kind === "string" ? publication.kind : "";
  return STRATEGY_PUBLICATION_VIEWS[kind] || STRATEGY_PUBLICATION_UNKNOWN_VIEW;
}

// 把 ISO 時間轉成台北時間的 HH:MM（顯示榜單何時計算）。即使使用者人在國外，計算時間也以台股時區呈現。
function formatClockFromIso(iso) {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  try {
    return new Intl.DateTimeFormat("zh-TW", {
      hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Taipei",
    }).format(date);
  } catch {
    return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
  }
}

// 把 ISO 轉成台北時區的 MM/DD（標示「計算」是哪一天，避免被當成即時時鐘）。
function formatTaipeiDate(iso) {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Taipei", month: "2-digit", day: "2-digit",
    }).formatToParts(date);
    const mm = parts.find((p) => p.type === "month")?.value;
    const dd = parts.find((p) => p.type === "day")?.value;
    return mm && dd ? `${mm}/${dd}` : "";
  } catch {
    return `${String(date.getMonth() + 1).padStart(2, "0")}/${String(date.getDate()).padStart(2, "0")}`;
  }
}

// 策略頁與全站輪詢共用同一個盤中邊界，避免 13:31–13:35 一處顯示盤中、另一處卻顯示已收盤。
// 2026-09-09（CUA-02）策略 meta 列改依發布身份顯示後，產品碼暫無呼叫端；保留為 market-clock 測試釘住的
// 公開時鐘 helper，供 CUA-04 的時段口徑沿用，不另發明第二個盤中判斷。
// eslint-disable-next-line no-unused-vars -- tests/frontend/market-clock 透過 global 讀
function isTaiwanMarketOpenNow(date = new Date()) {
  return isTaiwanMarketSession(date);
}

// ===== 波段前向驗證成績單（各場景實際勝率）=====
// 隔日沖有成績單、波段以前沒有。後端每天把看板 picks 存成驗證單、逐日用官方高低價推進，
// 這裡只負責 lazy 載入 /api/swing/verify 並渲染統計＋最近結案明細。
const swingVerifyState = {
  data: null,
  loading: false,
  error: "",
  at: 0,
};

function loadSwingVerify() {
  const age = Date.now() - swingVerifyState.at;
  if (swingVerifyState.loading || (swingVerifyState.data && age < 10 * 60e3) || (swingVerifyState.error && age < 60e3)) return;
  swingVerifyState.loading = true;
  swingVerifyState.at = Date.now();
  fetchApi("/api/swing/verify")
    .then((payload) => {
      swingVerifyState.data = payload;
      swingVerifyState.error = "";
    })
    .catch((error) => {
      swingVerifyState.error = error.message || "載入失敗";
    })
    .finally(() => {
      swingVerifyState.loading = false;
      swingVerifyState.at = Date.now();
      renderSwingVerifyPanel();
    });
}

function swingScenarioName(key) {
  const fromBoard = (strategyState.scenarios || []).find((item) => item.key === key)?.name;
  if (fromBoard) return fromBoard;
  return { midBandDefense: "中軌攻防", strongContinuation: "上軌續攻" }[key] || key;
}

// 分佈指標：PF／中位數／最長連虧／最差單日，以及「含處置股」的另一個口徑。
// headline 勝率的分母只算連續競價的樣本（處置期間是分盤集合競價，觸價判定在那些樣本上不成立）。
function swingDistributionLine(s) {
  const parts = [];
  const signed = (value) => `${value >= 0 ? "+" : ""}${value}%`;
  // 淨口徑優先（與勝率同一個定義），毛值括號並列；連虧以「結案日」為叢集，單位是天。
  if (s.profitFactorNet != null || s.profitFactor != null) {
    const net = s.profitFactorNet != null ? `淨 ${s.profitFactorNet}` : "";
    const gross = s.profitFactor != null ? `（毛 ${s.profitFactor}）` : "";
    parts.push(`${glossLink("獲利因子")} ${net}${gross}`.replace(/\s+$/, ""));
  }
  if (s.medianResultPctNet != null) parts.push(`${glossLink("中位", "中位數與最長連虧")} 淨 ${signed(s.medianResultPctNet)}`);
  else if (s.medianResultPct != null) parts.push(`${glossLink("中位", "中位數與最長連虧")} ${signed(s.medianResultPct)}`);
  if (s.maxConsecutiveLossDays) parts.push(`${glossLink("最長連虧", "中位數與最長連虧")} ${s.maxConsecutiveLossDays} 天`);
  if (s.worstDay?.day) parts.push(`最差單日 ${String(s.worstDay.day).slice(4, 6)}/${String(s.worstDay.day).slice(6, 8)} ${signed(s.worstDay.avgResultPct)}（${s.worstDay.count} 筆）`);
  const wp = s.withPeriodicCall;
  const periodic = wp && Number(wp.resolved) > Number(s.continuousResolved ?? wp.resolved)
    ? `含處置股 ${wp.winRate != null ? `${wp.winRate}%` : `${wp.wins}/${wp.resolved}`}（${wp.resolved} 筆）・主要勝率只算 ${s.continuousResolved} 筆連續競價的單`
    : "";
  if (!parts.length && !periodic) return "";
  return `<small class="sv-regime" title="PF＝獲利總和 ÷ 虧損總和；中位數與最長連虧看分佈，等權平均會把「整批停損的一週」和「平穩小虧」混成同一個數字。處置期間是分盤集合競價，那些樣本不進主要勝率的分母。">${[parts.join("・"), periodic].filter(Boolean).join("<br>")}</small>`;
}

// 口徑並陳：「次日開盤進場」——訊號要等收盤後才算得出，真實進場多半是次日開盤；只有新推進的單有。
function swingNextOpenLine(nextOpen) {
  if (!nextOpen || !Number(nextOpen.resolved)) return "";
  const rate = nextOpen.winRate != null ? `${nextOpen.winRate}%` : `${nextOpen.wins}/${nextOpen.resolved}`;
  const avg = nextOpen.avgResultPct != null ? `・平均 ${nextOpen.avgResultPct >= 0 ? "+" : ""}${nextOpen.avgResultPct}%` : "";
  const gap = Number(nextOpen.gapSkipped) > 0 ? `・跳空略過 ${Number(nextOpen.gapSkipped)}` : "";
  return `<small class="sv-regime" title="同一批驗證單改以「第一個交易日的開盤價」當進場價重算（扣費稅後淨報酬 > 0 算勝）。訊號依賴收盤後才發布的整批收盤，真實進場多半是次日開盤，所以並陳這個口徑；只有 2026-09-05 之後推進的單有這個數字。「跳空略過」＝第一根開盤已在停損下方或目標上方、這個口徑裡不會進場的單，不進分母。">${glossLink("次日開盤進場")} ${rate}（${nextOpen.resolved} 筆）${avg}${gap}</small>`;
}

// 場景勝率依驗證單建立當天的大盤位階（季線上／下）分兩欄；未達最小樣本只給筆數。
function swingRegimeLine(byRegime) {
  if (!byRegime) return "";
  const above = byRegime.aboveMa60 || {};
  const near = byRegime.nearMa60 || {};
  const below = byRegime.belowMa60 || {};
  if (!(above.resolved || near.resolved || below.resolved)) return "";
  const part = (label, bucket) => `${label} ${bucket.winRate != null ? `${bucket.winRate}%` : `${bucket.wins || 0}/${bucket.resolved || 0}`}`;
  return `<small class="sv-regime" title="以驗證單建立當天的加權指數與 60 日均線的距離分層（±1% 內算季線附近）；同一批紀錄拆開看，不改選股。未達最小樣本只顯示筆數。">${glossLink("大盤", "大盤位階")}${part("季線上", above)}・${near.resolved ? `${part("季線附近", near)}・` : ""}${part("季線下", below)}${byRegime.unknown?.resolved ? `・位階未知 ${byRegime.unknown.resolved} 筆` : ""}</small>`;
}

function renderSwingVerifyPanel() {
  const panel = el.swingVerify;
  if (!panel) return;
  if (state.screen !== "strategy") return; // 只在策略雷達頁維護
  const data = swingVerifyState.data;
  if (!data) {
    panel.hidden = true;
    return;
  }
  const measured = Boolean(data.cohort);
  const scenarios = data.cohort?.headline?.scenarios || data.scenarios || [];
  const hasAny = scenarios.some((s) => s.samples > 0);
  const legacySamples = (data.formulaVersions || [])
    .filter((item) => item.formulaVersion !== data.currentFormulaVersion)
    .reduce((sum, item) => sum + Number(item.samples || 0), 0);
  panel.hidden = false;
  if (!hasAny && !measured) {
    panel.innerHTML = `
      <div class="sv-head"><strong>場景勝率（前向驗證）</strong><small>現版今天起自動記錄每天的選股，之後依官方日 K 逐日對答案。${legacySamples ? `舊公式 ${legacySamples} 筆已保留，但不混入現版勝率。` : "用幾週累積出各場景的實際勝率。"}</small></div>
    `;
    return;
  }
  // 標題列右側放驗證規則摘要（完整說明在 title）；卡片明細補「平均持有天數」——
  // 內容變密、寬度自然吃滿，版面才不會左邊一小條字、右邊大片空白。
  const chips = scenarios
    .map((s) => {
      if (measured) {
        const metric = s.metricCoverage?.netProfitRate;
        const rate = s.netProfitRate == null ? `累積中 ${metric?.validCount || 0}/${s.winRateMinSamples || 20}` : `${formatNumber(s.netProfitRate, 1)}%`;
        const valid = finiteNumberOrNull(metric?.validCount);
        const threshold = positivePriceOrNull(s.winRateMinSamples) ?? 20;
        const evidence = valid !== null && valid >= 0 ? `<span class="sv-evidence">
          <span>有效 ${valid} 筆 · 門檻 ${threshold} 筆</span>
          <progress aria-label="有效樣本累積至門檻" max="${threshold}" value="${Math.min(valid,threshold)}"></progress>
        </span>` : "";
        return `<div class="sv-chip${s.scenario === strategyState.scenario ? " is-compared" : ""}"><div class="sv-chip-top"><strong>${escapeHtml(swingScenarioName(s.scenario))}</strong>
          <span class="sv-rate"><small>淨獲利率</small> ${rate}</span></div>
          ${evidence}
          <small>成熟 ${s.matureCount || 0}・未成熟 ${s.immatureCount || 0}・未知 ${s.unknownCount || 0}；達標率 ${s.targetHitRate == null ? '--' : `${formatNumber(s.targetHitRate,1)}%`}；已估值 ${s.continuousResolved || 0}（達標 ${s.wins || 0}・停損 ${s.losses || 0}・超時 ${s.expired || 0}）・待補 ${s.pending || 0}</small>
          <small>${data.cohort?.headline?.identity?.returnBasis === 'cash-holding-return' ? '含息持有平均淨報酬' : '歷史平均淨報酬'} ${formatSignedPercent(s.avgResultPctNet)}・${verificationMetricNote(s.metricCoverage?.avgResultPctNet)}</small>
          ${s.holdingCoverage ? `<small>${holdingCoverageText(s.holdingCoverage)}</small>` : ''}
          ${swingDistributionLine({ ...s, withPeriodicCall: null })}
          ${Object.entries(s.byRegime || {}).map(([key,value]) => `<small>${key === 'aboveMa60' ? '季線上' : key === 'belowMa60' ? '季線下' : '位階未知'}：有效 ${value.metricCoverage?.netProfitRate?.validCount || 0} 筆／${value.metricCoverage?.netProfitRate?.validDays || 0} 日，淨獲利率 ${value.netProfitRate == null ? '--' : `${formatNumber(value.netProfitRate,1)}%`}</small>`).join('')}
          ${s.periodicCallSamples ? `<small>含處置股觀察：${verificationMetricNote(s.withPeriodicCall?.metricCoverage?.avgResultPctNet)}</small>` : ''}
        </div>`;
      }
      const resolved = s.wins + s.losses + s.expired;
      // 樣本不足時不顯示百分比、也不染色——1 筆結案的「100%」在視覺上會跟累積數十筆的
      // 綠字長得一樣，那是誤導。改成把累積進度講出來，讓使用者知道還要等多久。
      const minSamples = Number(s.winRateMinSamples) || 20;
      const belowMinSamples = s.winRate == null && resolved > 0;
      const rate = s.winRate != null ? `${s.winRate}%` : belowMinSamples ? `累積中 ${resolved}/${minSamples}` : "--";
      const tone = s.winRate == null ? "" : s.winRate >= 50 ? "is-up" : "is-down";
      return `
        <div class="sv-chip">
          <div class="sv-chip-top">
            <strong>${escapeHtml(swingScenarioName(s.scenario))}</strong>
            <span class="sv-rate ${tone}"><small>勝率</small> ${rate}</span>
          </div>
          <small>結案 ${resolved}（達標 ${s.wins}・停損 ${s.losses}・超時 ${s.expired}）・追蹤中 ${s.pending}${s.stalled ? `<span class="sv-stalled" title="這些單因官方日 K 長期缺漏而停在缺口前，不會自行結案，也永遠不會進入上面的勝率分母。">（含卡住 ${s.stalled}）</span>` : ""}${s.avgResultPct != null ? `・平均 ${s.avgResultPct >= 0 ? "+" : ""}${s.avgResultPct}%${s.avgResultPctNet != null ? `（淨 ${s.avgResultPctNet >= 0 ? "+" : ""}${s.avgResultPctNet}%）` : ""}` : ""}${s.avgDaysHeld != null ? `・平均持有 ${s.avgDaysHeld} 天` : ""}</small>
          ${swingDistributionLine(s)}
          ${swingRegimeLine(s.byRegime)}
          ${swingNextOpenLine(s.nextOpenEntry)}
        </div>`;
    })
    .join("");
  const recentAll = data.recent || [];
  const recentLimit = 10;
  const recentRows = recentAll
    .slice(0, recentLimit)
    .map((r) => {
      const label = r.status === "win" ? "達標" : r.status === "loss" ? "停損" : "超時";
      const tone = !Number.isFinite(r.resultPct) ? '' : r.resultPct >= 0 ? "is-up" : "is-down";
      return `
        <div class="sv-row">
          <span>${r.resolvedAt ? `${String(r.resolvedAt).slice(4, 6)}/${String(r.resolvedAt).slice(6, 8)}` : "--"}</span>
          <span class="sv-name">${escapeHtml(r.name || r.code)} ${r.code}</span>
          <span>${escapeHtml(swingScenarioName(r.scenario))}</span>
          <span class="sv-outcome ${tone}">${label} ${r.holdingOutcome ? '價格 ' : ''}${r.resultPct != null ? (r.holdingOutcome ? formatSignedPercent(r.resultPct) : `${r.resultPct >= 0 ? '+' : ''}${r.resultPct}%`) : ''}${r.holdingOutcome ? `<small class="holding-outcome ${toneFromNet(r.holdingOutcome.netPnl)}">${holdingOutcomeText(r.holdingOutcome)}</small>` : ''}</span>
        </div>`;
    })
    .join("");
  // 手機上這面板約 675px、排在第一張波段卡之前：收成一行 summary（第一個場景的勝率），桌機預設展開。
  // jsdom 沒有 matchMedia → 視為桌機。
  const foldOpen = !(typeof window.matchMedia === "function" && window.matchMedia("(max-width: 760px)").matches);
  const foldSummary = (() => {
    if (measured) return `成熟訊號${data.cohort.headline?.identity?.returnBasis === 'cash-holding-return' ? '假設含息持有' : '價格觀察'}・${data.cohort.headline?.matureCount || 0} 筆・展開看場景`;
    const first = scenarios.find((s) => s.samples > 0) || scenarios[0];
    if (!first) return "場景勝率";
    const resolved = Number(first.continuousResolved ?? (first.wins + first.losses + first.expired)) || 0;
    const minSamples = Number(first.winRateMinSamples) || 20;
    const rate = first.winRate != null ? `${first.winRate}%` : resolved ? `累積中 ${resolved}/${minSamples}` : "--";
    return `場景勝率：${escapeHtml(swingScenarioName(first.scenario))} ${rate}（${resolved} 筆）${scenarios.length > 1 ? "・展開看全部場景" : ""}`;
  })();
  panel.innerHTML = `
    <div class="sv-head">
      <strong>${measured ? `場景成績（成熟訊號${data.cohort.headline?.identity?.returnBasis === 'cash-holding-return' ? '假設含息持有' : '價格觀察'}）` : '場景勝率（前向驗證）'}</strong>
      <small title="每天的選股依官方日 K 逐日對答案：先碰目標＝達標、先碰結構停損＝停損；同一天兩邊都碰到，保守記停損。漏開 App 會按日期補判，中間缺 K 則停住、不跳日。&#10;處置期間的標的是分盤集合競價（每 5 或 20 分鐘撮合一次），日 K 的最高／最低價只是幾十次撮合的極值，掛在停損／目標的單未必真的撮得到；這些樣本不進主要比較，另列分盤撮合筆數。&#10;除權息當天若官方比率還沒發布（計算結果表約次一營業日才有），該單會暫停推進而不是拿事件前的停損價去比事件後的價格；等比率到齊會自動接著判，觀察天數不會被吃掉。">官方日 K 逐日補驗・雙觸保守記停損${data.dataGapCount ? `・${data.dataGapCount} 筆待補缺口` : ""}${data.corporateActionPendingCount ? `・${data.corporateActionPendingCount} 筆等官方除權息比率` : ""}${data.periodicCallCount ? `・${data.periodicCallCount} 筆分盤撮合` : ""}${data.haltedCount ? `・${data.haltedCount} 筆停牌中` : ""}${data.deferredExitCount ? `・${data.deferredExitCount} 筆跌停鎖死順延出場` : ""}${legacySamples ? `・舊版 ${legacySamples} 筆另存` : ""}${!measured && data.allVersions && data.allVersions.versions > 1 ? `・全版本合併 ${data.allVersions.winRate != null ? `${data.allVersions.winRate}%` : `${data.allVersions.wins}/${data.allVersions.resolved}`}（${data.allVersions.resolved} 筆結案）` : ""}</small>
    </div>
    ${renderVerificationMeasurement(data, 'swing')}
    <details class="sv-fold"${foldOpen ? " open" : ""}>
      <summary>${foldSummary}</summary>
      <div class="sv-chips">${chips}</div>
    </details>
    ${recentRows ? `
      <details class="sv-details">
        <summary>最近 ${Math.min(recentLimit, recentAll.length)} 筆結案${recentAll.length > recentLimit ? `（共 ${recentAll.length} 筆）` : ""}</summary>
        ${recentRows}
      </details>` : ""}
  `;
}

// 比較表僅重排畫面可見候選，保留正式榜單順序與原始計畫。
const radarCompare = document.getElementById("radarCompare");
let radarOrder = "rank";
let lastRadarMarkup = "";

function radarRows(picks, order) {
  const rows = picks.filter(p => state.showSurveillance || !p.surveillance);
  if (order === "net") rows.sort((a,b) => {
    const left = finiteNumberOrNull(a.plan?.rrNet);
    const right = finiteNumberOrNull(b.plan?.rrNet);
    if (left === null || right === null) return Number(left === null) - Number(right === null);
    return right - left;
  });
  return rows.slice(0,5);
}

function radarRow(pick) {
  const plan = pick.plan || {};
  const net = finiteNumberOrNull(plan.rrNet);
  const [stop,entry,target] = [plan.structuralStop,plan.entry,plan.target].map(positivePriceOrNull);
  const valid = stop !== null && entry !== null && target !== null && stop < entry && entry < target;
  const marker = valid ? 100 * (entry - stop) / (target - stop) : null;
  const price = n => n === null ? "—" : formatQuotePrice(n);
  const flags = [pick.fillRisk === "limit-up-locked" && "漲停鎖死", pick.surveillance && "注意／處置",
    Number.isFinite(plan.nearestResistance) && "前有壓力", ...(pick.scenario?.warns || [])].filter(Boolean);
  return `<button class="radar-row" type="button" data-plan-jump="${escapeHtml(pick.code)}">
    <span class="radar-id">${escapeHtml(pick.name)}<small>${escapeHtml(pick.code)}</small></span>
    <span class="radar-levels">
      <span><small>結構停損</small>${price(stop)}</span><span><small>進場</small>${price(entry)}</span><span><small>目標</small>${price(target)}</span>
      ${valid ? `<i aria-hidden="true" style="--entry:${marker}%"></i>` : ""}
    </span>
    <span class="radar-net"><small>淨盈虧比</small>${net === null ? "—" : net.toFixed(2)}</span>
    ${flags.length ? `<span class="radar-flags">${escapeHtml(flags.join(" · "))}</span>` : ""}
  </button>`;
}

function renderRadarCompare() {
  const { loaded, loading, error, picks, warnings } = strategyState;
  const rows = loaded && !loading && !error ? radarRows(picks, radarOrder) : [];
  radarCompare.hidden = !rows.length;
  if (!rows.length) {
    lastRadarMarkup = "";
    radarCompare.replaceChildren();
    return;
  }
  const warning = (warnings || []).filter(Boolean);
  const markup = `<header><strong>計畫比較 · ${rows.length} 檔</strong>
    <div role="group" aria-label="比較順序"><button type="button" data-radar-order="rank" aria-pressed="${radarOrder === "rank"}">榜單順序</button>
    <button type="button" data-radar-order="net" aria-pressed="${radarOrder === "net"}">淨盈虧比</button></div></header>
    ${warning.length ? `<p class="radar-flags">資料可能不完整 · ${escapeHtml(warning[0])}</p>` : ""}
    ${rows.map(radarRow).join("")}
    <p>最多列 5 檔，點列查看入選條件。色帶按價差比例繪製，淨盈虧比已扣模型交易成本。</p>`;
  if (lastRadarMarkup !== markup) {
    radarCompare.innerHTML = markup;
    lastRadarMarkup = markup;
  }
}

radarCompare.addEventListener("click", event => {
  const button = event.target.closest("button");
  if (!button) return;
  if (button.dataset.radarOrder) {
    radarOrder = button.dataset.radarOrder;
    renderRadarCompare();
    radarCompare.querySelector('[aria-pressed="true"]')?.focus({preventScroll:true});
    return;
  }
  const card = [...el.strategyBoard.querySelectorAll(".swing-card")].find(n => n.dataset.swingCode === button.dataset.planJump);
  if (!card) return;
  const why = card.querySelector(".swing-why");
  why.open = true;
  const summary = why.querySelector("summary");
  if (summary.getClientRects().length) summary.focus({preventScroll:true});
  else {
    card.tabIndex = -1;
    card.focus({preventScroll:true});
  }
  why.scrollIntoView({block:"center"});
});

function renderStrategyBoard() {
  renderRadarCompare();
  // 場景勝率面板：進到策略雷達頁才 lazy 載入（10 分鐘內不重抓）。
  if (state.screen === "strategy") {
    loadSwingVerify();
    renderSwingVerifyPanel();
  }
  // 分頁標上各場景今天的命中數（資料現成：後端一次掃描已對每檔跑過所有場景偵測）。
  const scenarioCounts = {};
  (strategyState.scenarios || []).forEach((item) => { scenarioCounts[item.key] = item.count; });
  document.querySelectorAll("[data-swing-scenario]").forEach((button) => {
    const key = button.dataset.swingScenario;
    button.classList.toggle("is-active", key === strategyState.scenario);
    let badge = button.querySelector(".segment-count");
    if (Object.prototype.hasOwnProperty.call(scenarioCounts, key)) {
      if (!badge) {
        badge = document.createElement("span");
        badge.className = "segment-count";
        button.appendChild(badge);
      }
      const count = scenarioCounts[key] || 0;
      badge.textContent = count;
      badge.classList.toggle("is-zero", count === 0);
    } else if (badge) {
      badge.remove();
    }
  });
  const info = swingScenarioInfo();
  // 基準日用 MM/DD（與卡片「06/16 收盤」同格式、較精簡）；完整日期放 title。空結果文案也用它標明基準日。
  const asOfStr = String(strategyState.asOf || "");
  const baseMD = asOfStr.length >= 10 ? `${asOfStr.slice(5, 7)}/${asOfStr.slice(8, 10)}` : (asOfStr || "--");
  // 徽章與 tooltip 依實際發布身份，不再一律寫「收盤凍結」——provisional 是會重算的暫定清單，
  // research 不進正式發布，not-persisted 根本沒存；只有 formal／correction 才是一天只算一次的正式清單。
  const publicationView = strategyPublicationView(strategyState.publication);
  if (el.strategyMeta) {
    const genClock = formatClockFromIso(strategyState.generatedAt);
    const genDateRaw = formatTaipeiDate(strategyState.generatedAt);
    const timeTitle = `這份榜單於 ${genDateRaw || "--"} ${genClock} 算出（台北時間），採用 ${strategyState.asOf || "--"} 的官方收盤資料。${publicationView.recompute}`;
    el.strategyMeta.innerHTML = strategyState.loaded
      ? `
        <div class="strategy-statpanel">
          ${renderMarketStanceLine()}
          <div class="strategy-statbar">
            <span class="m" title="從流動性最好的 ${strategyState.candidateCount || "—"} 檔全市場個股中（依當日成交量每日重選、非固定名單），掃出符合型態的 ${strategyState.matchedCount} 檔（畫面顯示前 ${strategyState.picks.length} 檔）">命中 <span class="m-v">${strategyState.matchedCount}</span>／${strategyState.candidateCount || "—"} 檔</span>
            <span class="m-sep" aria-hidden="true"></span>
            <span class="m" title="這份榜單依據的官方收盤基準日：${strategyState.asOf || "--"}"><span class="m-v">${baseMD}</span> 收盤</span>
            ${genClock ? `<span class="m-sep" aria-hidden="true"></span><span class="m" title="${timeTitle}">計算 <span class="m-v">${genDateRaw ? `${genDateRaw} ` : ""}${genClock}</span></span>` : ""}
            <span class="m-sep" aria-hidden="true"></span>
            <span class="m" title="注意股／處置股改為標示、不再排除（可在『更多 → 風險規則』切換隱藏）；低流動性個股仍先濾掉">${state.showSurveillance ? `含 <span class="m-v2">注意／處置股</span>` : `已隱藏 <span class="m-v2">注意／處置股</span>`}</span>
            <span class="m-sep" aria-hidden="true"></span>
            <span class="m m-note provenance-badge" data-kind="${escapeHtml(publicationView.kind)}" data-publication-badge title="${escapeHtml(publicationView.title)}"><span class="note-ic" aria-hidden="true">ⓘ</span>${escapeHtml(publicationView.label)}・非買賣建議</span>
          </div>
        </div>
      `
      : `<p class="strategy-meta-note">${info.blurb}的波段標的，附進場／停損／目標／盈虧比參考。</p>`;
  }
  if (!el.strategyBoard) return;
  if (strategyState.loading) {
    ensureScanWaitTimer("strategy", strategyState.startedAt);
    el.strategyBoard.innerHTML = `<div class="strategy-empty is-loading"><span class="mini-spinner" aria-hidden="true"></span><strong>正在掃描全市場計算「${info.name}」型態…</strong><small>${scanWaitHtml("strategy", strategyState.startedAt)}</small></div>`;
    return;
  }
  if (strategyState.error) {
    stopScanWaitTimer("strategy");
    const timedOut = strategyState.errorCode === "REQUEST_TIMEOUT";
    el.strategyBoard.innerHTML = `<div class="strategy-empty is-error">${timedOut ? "策略雷達等待逾時" : "策略雷達計算失敗"}<small>${escapeHtml(strategyState.error)}${timedOut ? "；伺服器可能仍在處理，這不代表計算失敗。可稍後重試或先使用其他頁面。" : ""}</small><button class="more-primary" data-strategy-retry type="button">重試</button></div>`;
    return;
  }
  if (!strategyState.loaded) {
    el.strategyBoard.innerHTML = `<div class="strategy-empty">切到這頁會自動計算波段型態。<small>若沒有自動開始，按右下角「重新整理」。</small></div>`;
    return;
  }
  // 後端一直有回 warnings（掃描覆蓋率、公司行動未定案、單一市場、last-good…），
  // 前端也一直存進 strategyState.warnings——但**全檔沒有任何讀取點**，等於沒做。
  // server.mjs 組裝這批 warnings 的地方自己寫著：「這個失敗模式在開發期間三天內出現三次
  // （證交所限流），而且畫面上完全沒有跡象」。
  //
  // 沒有它的後果不是少一行字：證交所限流那天，看板照樣列出十幾檔、每張卡片照樣寫
  // 「進場 X／停損 Y／目標 Z／盈虧比 2.0」，而那些均線、布林、MACD 是跑在**沒還原權息**的
  // 價格上——與正常日完全無法分辨。
  //
  // 2026-09-09（CUA-02）：這段必須排在零候選分支之前。原本零筆就 return，限流那天掃出 0 檔
  // 會顯示成安心的「今天沒有符合…」，和真正空手的日子完全一樣。
  const boardWarnings = (strategyState.warnings || []).filter(Boolean);
  const warningHtml = boardWarnings.length
    ? `<div class="strategy-empty is-error" role="status">
        <strong>這次掃描有 ${boardWarnings.length} 項資料品質問題，下面的名單可能不完整或不準確</strong>
        <small>${escapeHtml(boardWarnings.slice(0, 3).join("；"))}${boardWarnings.length > 3 ? `（另有 ${boardWarnings.length - 3} 則）` : ""}</small>
      </div>`
    : "";
  if (!strategyState.picks.length) {
    // 有警告：只能說「本次可用資料」找不到，不能越過覆蓋證據說全市場沒有，也不推斷市場原因。
    el.strategyBoard.innerHTML = warningHtml + (boardWarnings.length
      ? `<div class="strategy-empty">本次可用資料未找到符合「${info.name}」的標的。<small>資料尚有缺漏（見上方警告），不代表全市場沒有符合；資料補齊後可按右下角「重新整理」再算一次，或先切換另一個場景。</small></div>`
      : `<div class="strategy-empty">${escapeHtml(baseMD)} 收盤的掃描沒有符合「${info.name}」的標的。<small>${info.emptyHint}可切換另一個場景，或按右下角「重新整理」再算一次。</small></div>`);
    return;
  }
  const visiblePicks = strategyState.picks.filter((pick) => state.showSurveillance || !pick.surveillance);
  el.strategyBoard.innerHTML = warningHtml + (visiblePicks.length
    ? visiblePicks.map(renderSwingCard).join("")
    : `<div class="strategy-empty">這個場景今天的標的都是注意/處置股，已被你隱藏。<small>到「更多 → 風險規則」可重新顯示。</small></div>`);
}

// === 策略雷達：個股波段型態健檢（搜尋任意股票 → 逐條檢核 + 交易計畫）===
const strategyInspectState = { loading: false, error: "", data: null, query: "" };

async function loadStrategyInspect(query) {
  const q = String(query || "").trim();
  if (!q) return;
  strategyInspectState.loading = true;
  strategyInspectState.error = "";
  strategyInspectState.query = q;
  renderStrategyInspect();
  try {
    const payload = await fetchApi(`/api/swing/inspect?code=${encodeURIComponent(q)}`);
    if (!payload.ok) throw new Error(payload.error || "查無資料");
    strategyInspectState.data = payload;
  } catch (error) {
    if (handleAuthRequired(error)) return;
    strategyInspectState.data = null;
    strategyInspectState.error = error.message || "健檢失敗";
  } finally {
    strategyInspectState.loading = false;
    renderStrategyInspect();
  }
}

function clearStrategyInspect() {
  strategyInspectState.data = null;
  strategyInspectState.error = "";
  strategyInspectState.query = "";
  const input = document.getElementById("strategyInspectInput");
  if (input) input.value = "";
  renderStrategyInspect();
}

function renderStrategyInspect() {
  const host = document.getElementById("strategyInspectResult");
  if (!host) return;
  const st = strategyInspectState;
  if (!st.loading && !st.error && !st.data) {
    host.hidden = true;
    host.innerHTML = "";
    return;
  }
  host.hidden = false;
  if (st.loading) {
    host.innerHTML = `<div class="strategy-empty is-loading"><span class="mini-spinner" aria-hidden="true"></span><strong>健檢「${escapeHtml(st.query)}」的波段型態…</strong></div>`;
    return;
  }
  if (st.error) {
    host.innerHTML = `<div class="inspect-card inspect-error"><button class="inspect-close" type="button" data-inspect-close aria-label="關閉">✕</button><strong>查不到「${escapeHtml(st.query)}」</strong><small>${escapeHtml(st.error)}</small></div>`;
    return;
  }
  host.innerHTML = renderInspectCard(st.data);
}

function renderInspectCard(d) {
  const v = d.verdict || {};
  const vClass = v.status === "match" ? "is-match" : v.status === "near" ? "is-near" : "is-none";
  const vIcon = v.status === "match" ? "✅" : v.status === "near" ? "⚠️" : "❌";
  const vText = v.status === "match"
    ? `符合 ${escapeHtml(v.name)}`
    : v.status === "near"
      ? `接近 ${escapeHtml(v.name)}（差 ${Number(v.failCount) || 0} 項）`
      : "目前不符合任一波段型態";
  const changeTone = toneFromNet(d.changePct);
  const md = String(d.asOf || "").slice(5).replace("-", "/");
  const labelClass = d.stale ? "swing-price-label is-lagged" : "swing-price-label";
  const labelTitle = d.stale
    ? `這檔官方收盤資料目前到 ${d.asOf}（比大盤晚一個交易日）`
    : "當日官方收盤價";

  const scenarioBlocks = (d.scenarios || []).map((s) => {
    const sIcon = s.passed ? "✅" : s.failCount <= 2 ? "⚠️" : "❌";
    const sStat = s.passed ? "符合" : `差 ${s.failCount} 項`;
    const items = (s.checks || []).map((c) =>
      `<li class="${c.pass ? "ok" : "no"}"><span class="ic" aria-hidden="true">${c.pass ? "✓" : "✗"}</span><span class="lb">${escapeHtml(c.label)}</span><span class="dt">${escapeHtml(c.detail || "")}</span></li>`
    ).join("");
    return `<div class="inspect-scenario ${s.passed ? "is-pass" : ""}">
        <div class="inspect-scenario-head"><strong>${glossLink(s.name)}</strong><span class="inspect-scenario-stat ${s.passed ? "ok" : "no"}">${sIcon} ${sStat}</span></div>
        <ul class="inspect-checks">${items}</ul>
      </div>`;
  }).join("");

  const rr = finiteNumberOrNull(d.rr);
  const rrNet = finiteNumberOrNull(d.plan?.rrNet);
  const rrTone = rrNet === null ? "rr-na" : rrNet >= 2 ? "rr-high" : rrNet >= 1 ? "rr-mid" : "rr-low";
  const rrNote = rrNet === null ? '淨盈虧比未知，無法核對成本後門檻。' : rrNet < 1 ? '扣模型成本後低於榜單門檻；此處仍提供試算。' : '';
  const entry = Number(d.plan?.entry);
  const stop = Number(d.plan?.structuralStop);
  const target = Number(d.plan?.target);
  const risk = Math.max(0, entry - stop);
  const reward = Math.max(0, target - entry);
  const rrBar = risk > 0 && reward > 0
    ? `<div class="swing-rrbar" aria-hidden="true">
        <span class="swing-rrbar-tag loss">停損 ${formatNumber(stop)}</span>
        <span class="swing-rrbar-track"><i class="loss" style="flex:${risk.toFixed(2)}"></i><b class="swing-rrbar-entry"></b><i class="gain" style="flex:${reward.toFixed(2)}"></i></span>
        <span class="swing-rrbar-tag gain">目標 ${formatNumber(target)}</span>
      </div>`
    : "";

  return `
    <article class="inspect-card">
      <button class="inspect-close" type="button" data-inspect-close aria-label="關閉">✕</button>
      <div class="inspect-verdict ${vClass}">
        <span class="inspect-verdict-ic" aria-hidden="true">${vIcon}</span>
        <span class="inspect-verdict-tx">${vText}</span>
        <span class="inspect-verdict-score">型態分 ${Math.round(Number(d.score) || 0)}</span>
      </div>
      <div class="swing-head">
        <div class="swing-headline">
          <strong class="swing-nm">${escapeHtml(d.name)}</strong>
          <span class="swing-code">${d.code}</span>
          <span class="swing-market">${escapeHtml(d.market || "")}</span>
          <span class="swing-quote-inline">
            <span class="${labelClass}" title="${labelTitle}">${md} 收盤</span>
            <span class="swing-price">${formatNumber(d.price)}</span>
            <span class="swing-chg ${changeTone}">${formatSignedPercent(d.changePct)}</span>
          </span>
        </div>
      </div>
      <div class="inspect-scenarios">${scenarioBlocks}</div>
      <p class="inspect-foot"><span class="ic-ok">✓</span> 通過　<span class="ic-no">✗</span> 未達成　·　σ＝離中軌的標準差（0＝貼中軌、2＝貼上軌）</p>
      <div class="inspect-plan-label">交易計畫<small>不論是否符合都試算給你參考</small></div>
      <div class="swing-plan">
        <div class="swing-stat swing-stat-entry"><span>${glossLink("進場")}</span><strong>${formatNumber(d.plan?.entry)}</strong></div>
        <div class="swing-stat"><span>${glossLink("建議停損")} <i class="swing-stat-hint">−5%</i></span><strong>${formatNumber(d.plan?.initialStop)}</strong></div>
        <div class="swing-stat"><span>${glossLink("結構停損")}</span><strong>${formatNumber(d.plan?.structuralStop)}</strong></div>
        <div class="swing-stat swing-stat-sub"><span>${glossLink("啟動移停")} <i class="swing-stat-hint">+5%</i></span><strong>${formatNumber(d.plan?.trailingTrigger)}</strong></div>
        <div class="swing-stat"><span>${glossLink("目標")}</span><strong>${formatNumber(d.plan?.target)}</strong></div>
        <div class="swing-stat swing-rr ${rrTone}"><span>${glossLink("盈虧比")}</span><strong>毛 ${rr === null ? '--' : rr.toFixed(1)}／淨 ${rrNet === null ? '--' : rrNet.toFixed(2)}</strong></div>
      </div>
      <p class="inspect-foot">毛值未扣成本；淨值已扣模型成本。${rrNote}試算參考，不保證成交。</p>
      ${rrBar}
      <button class="inspect-open" type="button" data-swing-code="${d.code}">查看完整個股詳情 →</button>
    </article>
  `;
}

function getActiveStrategyMeta() {
  for (const [universe, list] of Object.entries(strategies)) {
    const index = list.indexOf(state.strategy);
    if (index >= 0) {
      return { universe, index };
    }
  }
  return { universe: state.universe, index: -1 };
}

function average(values) {
  const usable = values.filter((value) => Number.isFinite(value));
  return usable.length ? usable.reduce((sum, value) => sum + value, 0) / usable.length : 0;
}

function recentTrendPercent(values) {
  const usable = values.filter((value) => Number.isFinite(value));
  if (usable.length < 2 || !usable[0]) return 0;
  return ((usable.at(-1) - usable[0]) / usable[0]) * 100;
}

function standardDeviation(values) {
  const usable = values.filter((value) => Number.isFinite(value));
  if (usable.length < 2) return 0;
  const mean = average(usable);
  const variance = average(usable.map((value) => (value - mean) ** 2));
  return Math.sqrt(variance);
}

function getStrategyScore(stock) {
  const { universe, index } = getActiveStrategyMeta();
  const spark = Array.isArray(stock.spark) ? stock.spark.map(Number).filter(Number.isFinite) : [];
  const last = spark.at(-1) || Number(stock.price) || 0;
  const recent = spark.slice(-10);
  const mean = average(recent);
  const deviation = standardDeviation(recent) || Math.max(Math.abs(mean) * 0.01, 1);
  const trend = recentTrendPercent(spark);
  const ma3 = average(spark.slice(-3));
  const ma8 = average(spark.slice(-8));
  const maBias = ma8 ? ((ma3 - ma8) / ma8) * 100 : 0;
  const bandPosition = deviation ? (last - mean) / deviation : 0;
  const change = Number(stock.change) || 0;
  const positive = Math.max(0, change);
  const negative = Math.max(0, -change);
  const flow = Number(stock.flow) || 0;
  const streak = Number(stock.streak) || 0;
  const turnover = Number(stock.turnover) || 0;
  const avgVol = Number(stock.avgVol) || 0;
  const stage = Number(stock.stage) || 0;
  const slope = Number(stock.slope) || 0;
  const flowBoost = Math.log10(Math.max(flow, 1));
  const streakBoost = Math.log10(Math.max(streak, 1));

  if (universe === "strong") {
    const scores = [
      positive * 10 + avgVol * 10 + flowBoost * 18 + trend * 1.2,
      flowBoost * 26 + streakBoost * 16 + turnover * 0.45 + positive * 3,
      trend * 5 + maBias * 10 + stage * 2.4 + slope * 1.8,
      positive * 12 + trend * 4 + avgVol * 8 + Math.max(0, slope) * 1.6,
      bandPosition * 28 + positive * 5 + avgVol * 7 + Math.max(0, maBias) * 8,
      positive * 8 + avgVol * 14 + flowBoost * 20 + Math.abs(change) * 3,
      (change >= -3 && change <= 5 ? 26 : 0) + Math.max(0, maBias) * 12 + trend * 2 + stage * 2,
      Math.max(0, -bandPosition) * 30 + negative * 8 + Math.max(0, maBias) * 6,
    ];
    return scores[index] ?? scores[0];
  }

  if (universe === "weak") {
    const scores = [
      negative * 10 + avgVol * 8 + flowBoost * 18,
      flowBoost * 24 + streakBoost * 14 + negative * 4,
      negative * 8 + Math.max(0, -maBias) * 12 + Math.max(0, -trend) * 4,
      Math.max(0, -maBias) * 14 + negative * 7 + flowBoost * 12,
      Math.max(0, -bandPosition) * 26 + negative * 5 + avgVol * 7,
      positive * 8 + Math.max(0, -maBias) * 10 + avgVol * 10,
    ];
    return scores[index] ?? scores[0];
  }

  if (universe === "intraday") {
    const scores = [
      stockIntradayScore(stock),
      positive * 16 + avgVol * 10 + Math.max(0, trend) * 8 + flowBoost * 14,
      negative * 16 + avgVol * 10 + Math.max(0, -trend) * 8 + flowBoost * 14,
    ];
    return scores[index] ?? scores[0];
  }

  if (universe === "turnover") {
    const scores = [
      turnover * 2.2 + avgVol * 10 + flowBoost * 18 + positive * 2,
      avgVol * 14 + Math.abs(change) * 7 + flowBoost * 18 + turnover,
      (stock.groups.includes("overnight") ? 28 : 0) + positive * 8 + avgVol * 9 + flowBoost * 16,
      avgVol * 12 + Math.abs(change) * 6 + flowBoost * 16 + streakBoost * 8,
    ];
    return scores[index] ?? scores[0];
  }

  return flow;
}

function getSortValue(stock, key, screen = state.screen) {
  if (key === "strategy" && screen === "screener") {
    return getStrategyScore(stock);
  }
  // 每欄的排序依據＝表頭上有箭頭標記的那個字（標的代號／漲跌幅／最高／總量／週轉率）。
  const map = {
    signal: Number(stock.code) || 0,
    price: Number(stock.change) || 0,
    stage: stock.high != null && Number.isFinite(Number(stock.high)) ? Number(stock.high) : Number(stock.price) || 0,
    flow: Number(stock.total) || 0,
    turnover: Number(stock.turnover) || 0,
  };
  return map[key] ?? (Number(stock.total) || 0);
}

function filterStocks(screen, signals) {
  let list = [...stocks];

  if (screen === "watchlist") {
    list = getActiveWatchStocks().filter((stock) => stockMatchesWatchFilter(stock, state.watchFilter, signals));
  } else if (screen === "overnight") {
    list = list.filter((stock) => stock.groups.includes("overnight"));
  } else if (screen === "screener") {
    const activeStrategies = strategies[state.universe] || [];
    if (activeStrategies.includes(state.strategy)) {
      list = list.filter((stock) => stockMatchesStrategy(stock, state.strategy));
    } else {
      list = list.filter((stock) => stock.groups.includes(state.universe));
    }
  } else {
    list = list.filter((stock) => stock.groups.includes(state.universe));
  }

  if (screen !== "watchlist") {
    // 關閉開關時，把注意/處置/全額交割股藏起來（預設顯示）。自選股分頁不受影響。
    if (!state.showSurveillance) {
      list = list.filter((stock) => !stock.surveillance);
    }
    if (state.direction === "up") {
      list = list.filter((stock) => stock.change > 0);
    }
    if (state.direction === "down") {
      list = list.filter((stock) => stock.change < 0);
    }
    if (state.watchOnly) {
      list = list.filter((stock) => isInAnyWatchList(stock.code));
    }
    if (state.minTurnover > 0) {
      list = list.filter((stock) => stock.turnover >= state.minTurnover);
    }
  }

  return list.sort((a, b) => {
    const first = getSortValue(a, state.sort, screen);
    const second = getSortValue(b, state.sort, screen);
    const diff = state.sortDir === "desc" ? second - first : first - second;
    if (diff !== 0) return diff;
    return a.code.localeCompare(b.code, "zh-Hant");
  });
}

function sparklineGeometry(points, change) {
  const width = 86;
  const height = 50;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const range = max - min || 1;
  const d = points
    .map((point, index) => {
      const x = (index / (points.length - 1 || 1)) * (width - 4) + 2;
      const y = height - 5 - ((point - min) / range) * (height - 12);
      return `${index === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(" ");
  const direction = signedDirection(change);
  const color = direction > 0 ? "var(--red)" : direction < 0 ? "var(--green)" : "#aab4be";
  return { width, height, d, color };
}

function sparkline({ width, height, d, color }) {
  return `
    <svg viewBox="0 0 ${width} ${height}" aria-hidden="true">
      <line class="spark-base" x1="2" x2="${width - 2}" y1="${height / 2}" y2="${height / 2}"></line>
      <path class="spark-line" d="${d}" stroke="${color}"></path>
    </svg>
  `;
}

// spark 可從昨收、開盤起算，後續只追加變價，沒有每點的時間和來源。
// 等距代表先後順序；不補點、不跨缺值連線，也不把圖中央當成昨收。
function watchObservationPrices(points) {
  if (!Array.isArray(points)) return [];
  for (const price of points) {
    if (!Number.isFinite(price) || price <= 0) return [];
  }
  return points;
}

// 清單也可能先收到隔日沖訊號。訊號價和推算漲跌幅不算本輪行情。
function hasWatchTrade(stock) {
  return (stock.sourceKind === "realtime" || stock.sourceKind === "broker-realtime")
    && !nonTradePrice(stock) && !stock.priceStale && positivePriceOrNull(stock.price) !== null;
}

function watchTrend(stock, points, status) {
  const closed = status === "收盤" && (stock.sourceKind === "daily-close" || stock.priceOrigin === "broker-close");
  const unavailable = !closed && (status || !hasWatchTrade(stock));
  const min = Math.min(...points);
  const max = Math.max(...points);
  // 只取得單一價格時 upsertStockFromQuote 會放 [price, price]，不能據此推斷橫盤。
  if (unavailable || points.length < 2 || points.at(-1) !== positivePriceOrNull(stock.price) ||
      (points.length === 2 && min === max)) {
    return '<span class="watch-trend is-empty" title="缺少可比較的觀察價" aria-hidden="true">—</span>';
  }
  const direction = closed || min === max ? 0 : signedDirection(stock.change);
  const ink = direction > 0 ? "var(--red)" : direction < 0 ? "var(--green)" : "var(--muted)";
  const y = price => min === max ? "17" : (29 - (price - min) / (max - min) * 24).toFixed(1);
  const line = points.map((price, i) =>
    `${i ? "L" : "M"}${(4 + 88 * i / (points.length - 1)).toFixed(1)} ${y(price)}`).join(" ");
  const label = `${closed ? "收盤" : "近期"}觀察價 ${formatQuotePrice(points[0])} 至 ${formatQuotePrice(points.at(-1))}，依序排列，非等時取樣`;
  return `<span class="watch-trend" title="可能含推算昨收、開盤及不同來源的價格，按先後排列，非等時取樣">
    <svg class="watch-trace" viewBox="0 0 96 34" preserveAspectRatio="none" role="img" aria-label="${escapeHtml(label)}">
      <path d="${line} V33 H4 Z" fill="${ink}" fill-opacity="0.1"></path>
      <path d="${line}" fill="none" stroke="${ink}" stroke-width="1.65" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"></path>
      <circle cx="92" cy="${y(points.at(-1))}" r="2.5" fill="${ink}"></circle>
    </svg>
  </span>`;
}

// 理由欄只放「別的欄位沒有」的資訊：漲跌幅、量比旁邊欄位都看得到，
// 塞數字進來只會重複又被截斷。
function getStockReason(stock, screen = state.screen, points = stock.spark) {
  const trend = recentTrendPercent(points || []);
  const avgVol = Number(stock.avgVol) || 0;

  if (screen === "watchlist") {
    if (Math.abs(stock.change) >= 5) return "最新交易日波動較大";
    if (trend >= 3) return "短線轉強";
    if (trend <= -3) return "短線轉弱";
    return "自選追蹤";
  }

  if (screen === "overnight") {
    const label = formatStrategyLabel(stock.strategies?.[0] || "") || "隔日沖訊號";
    if (avgVol >= 3) return `${label} ・ 爆量`;
    if (stock.change >= 5) return `${label} ・ 收盤強`;
    return label;
  }

  if (state.universe === "intraday") {
    if (stock.change >= 3) return "盤中急漲";
    if (stock.change <= -3) return "盤中急跌";
    if (avgVol >= 2) return "盤中放量";
    return "盤中異動";
  }

  if (state.universe === "weak") {
    if (stock.change <= -3) return "跌幅偏深";
    if (trend < 0) return "短線走弱";
    return "風險觀察";
  }

  if (state.universe === "turnover") {
    return avgVol >= 2 ? "換手熱絡" : "量能觀察";
  }

  if (avgVol >= 1.5 && stock.change > 0) return "放量上攻";
  if (trend > 1) return "短線向上";
  if (stock.change > 0) return "紅盤整理";
  return "等待轉強";
}

// 注意/處置/全額交割標籤：badge 顯示主標籤，處置/全額交割另帶短註（手機看得到），
// 完整說明（分盤撮合・預收款券・多不可當沖）放 title。
function surveillanceShortNote(kind) {
  return kind === "disposition" ? "分盤・預收" : kind === "changed" ? "預收全額" : "";
}

function renderSurveillanceBadge(info) {
  if (!info) return "";
  const shortNote = surveillanceShortNote(info.kind);
  // 注意股的 title 直接講「為什麼」（交易所公布的注意交易資訊原文）；完整說明在明細面板的「注意／處置」區。
  const tip = info.kind === "attention"
    ? `注意股${Number(info.count) > 1 ? `（累計 ${info.count} 次）` : ""}：${info.reason || "交易所今天列入注意交易資訊；點開明細看說明"}`
    : info.label + (info.note ? `：${info.note}` : "");
  return `<span class="surv-tag is-${escapeHtml(info.kind)}" title="${escapeHtml(tip)}">${escapeHtml(info.label)}</span>${shortNote ? `<small class="surv-note">${escapeHtml(shortNote)}</small>` : ""}`;
}

// 模板和盤中更新共用同一份顯示值。行情物件會原地改寫，這裡只保留已格式化的快照。
function quoteRowView(stock, screen, now = Date.now(), open = isTaiwanMarketSession(new Date(now)), signal) {
  // priceStale 只表示這筆是官方收盤／昨收，不代表漲跌方向消失。
  // 收盤相對昨收仍是有效的台股紅漲綠跌；新鮮度由「收盤」文字揭露。
  const movement = toneFromNet(stock.change);
  const hotChip = Math.abs(stock.change) > 9.7 ? (stock.change >= 0 ? "hot-red" : "hot-green") : "";
  const kbarSignal = stock.signal || signalFromChange(stock.change);
  const quoteChange = formatSignedPercent(stock.change);
  const insight = screen === "watchlist" ? signal || watchInsight(stock, now, open) : null;
  const near = insight?.nearest;
  const notes = [insight?.delta ? "本輪 " + formatSignedPrice(insight.delta) : "",
    near ? near.direction + " " + formatQuotePrice(near.target) + " 差 " + formatQuotePrice(near.gap) : ""].filter(Boolean);
  const points = screen === "watchlist" ? watchObservationPrices(stock.spark) : stock.spark;
  const reason = notes.length ? notes.join(" · ") : getStockReason(stock, screen, points);
  const dayHigh = positivePriceOrNull(stock.high);
  const dayLow = positivePriceOrNull(stock.low);
  const hasAlert = alertsForCode(stock.code).some((alert) => alert.active);
  const status = stock.quoteMissing ? "缺價" : referencePrice(stock) ? "參考價"
    : stock.priceOrigin === "yahoo" ? "備援"
    : stock.priceStale || stock.sourceKind === "daily-close" || stock.priceOrigin === "broker-close" ? "收盤"
    : insight?.warning || (open && ["realtime", "broker-realtime"].includes(stock.sourceKind)
      ? quoteTimeWarning(Stock1Risk.quoteStamp(stock.asOf), now) || (/^Yahoo/.test(stock.source) ? "備援" : "")
      : "");
  const label = ["查看", stock.name, stock.code, hasAlert && "🔔", reason,
    stock.surveillance?.label, surveillanceShortNote(stock.surveillance?.kind), status].filter(Boolean).join(" ");
  const spark = sparklineGeometry(points, stock.change);
  if (screen === "watchlist") spark.trend = watchTrend(stock, points, status);

  return {
    code: stock.code, name: stock.name, selected: stock.code === state.selectedCode ? "is-selected" : "",
    hasAlert, status, badge: renderSurveillanceBadge(stock.surveillance),
    label, reason, highlighted: Boolean(notes.length), kbarClass: `kbar ${kbarSignal}`,
    quoteClass: `stock-cell quote-value ${movement} ${stock.priceStale || nonTradePrice(stock) ? "is-stale" : ""}`,
    chipClass: `price-chip ${hotChip}`, price: formatQuotePrice(stock.price), quoteChange,
    high: formatOptionalNumber(dayHigh), low: formatOptionalNumber(dayLow),
    volumeClass: `stock-cell metric-stack ${movement}`,
    unit: formatOptionalNumber(stock.unit), total: formatOptionalNumber(stock.total),
    totalClass: stock.total > 5000 ? "flow-pill" : "",
    turnover: finiteNumberOrNull(stock.turnover) !== null ? `${formatNumber(stock.turnover)}%` : "--",
    avgVol: stock.avgVol ? formatNumber(stock.avgVol) : "--",
    ratioClass: stock.avgVol >= 1 ? movement : "",
    spark,
  };
}

function rowTemplate(stock, screen = state.screen, view = quoteRowView(stock, screen)) {
  const code = escapeHtml(view.code);
  const watch = screen === "watchlist";
  const isMarked = state.watchSelection.has(stock.code);
  const marked = isMarked ? "is-marked" : "";

  // 直接產生最終表格與原生按鈕。避免更新時逐列拆開舊按鈕、搬移子節點再補語意。
  const cells = `
    <span role="cell" class="stock-cell stock-main">
      <span class="${escapeHtml(view.kbarClass)}"><i class="kbar-dir" aria-hidden="true"></i></span>
      <button type="button" class="quote-stock-open${watch ? " watch-row-select" : ""}" data-code="${code}" aria-label="${escapeHtml(view.label)}">
        <span class="stock-name">
          <strong>${escapeHtml(view.name)}</strong>
          <span>${code}${view.hasAlert ? `<span class="alert-bell" title="已設到價提醒">🔔</span>` : ""}</span>
          <small class="stock-reason${view.highlighted ? " watch-insight" : ""}">${escapeHtml(view.reason)}</small>
          ${view.badge ? `<span class="surv-line">${view.badge}</span>` : ""}
        </span>
      </button>
    </span>
    <span role="cell" class="${view.quoteClass}">
      <span class="quote-price"><span class="${view.chipClass}">${view.price}</span></span>
      <span class="quote-change">${view.status ? `<small class="quote-kind">${view.status}</small>` : ""}<span>${view.quoteChange}</span></span>
    </span>
    <span role="cell" class="stock-cell metric-stack">
      <span class="positive">${view.high}</span>
      <span class="negative">${view.low}</span>
    </span>
    <span role="cell" class="${view.volumeClass}">
      <span>${view.unit}</span>
      <span class="flow-split"></span>
      <span class="${view.totalClass}">${view.total}</span>
    </span>
    <span role="cell" class="stock-cell metric-stack">
      <span>${view.turnover}</span>
      <span class="${view.ratioClass}">${view.avgVol}</span>
    </span>
    <span role="cell" class="stock-cell spark-cell">${sparkline(view.spark)}${watch ? view.spark.trend : ""}</span>
  `;

  const editing = watch && state.watchEditMode;
  const watchClasses = watch ? `watch-stock-row ${editing ? "is-editing" : ""} ${marked}` : "";
  const action = editing
    ? `<span role="cell"><button class="watch-select-box ${marked}" data-watch-select="${code}" type="button" aria-pressed="${isMarked}" aria-label="${isMarked ? "取消選取" : "選取"} ${escapeHtml(view.name)}">
        <i data-lucide="${isMarked ? "check" : "square"}"></i>
      </button></span>`
    : "";
  return `
    <div class="stock-row ${watchClasses} ${view.selected}" data-code="${code}" role="row" tabindex="-1">
      ${cells}
      ${action}
    </div>
  `;
}

function renderWatchEmptyState() {
  const activeCount = getActiveWatchStocks().length;
  if (!activeCount && watchLists[state.watchList]?.size) {
    return '<div class="empty-state watch-empty-state"><strong>清單已保存，等待載入報價</strong><span>可從上方行情時間查看連線並重新查詢。</span></div>';
  }
  const title = activeCount ? `目前沒有符合「${getWatchFilterLabel()}」的股票` : `清單 ${state.watchList} 還沒有股票`;
  const hint = activeCount
    ? "切回「全部」或調整篩選，就能看到完整清單。"
    : "加入常看的股票後，這裡會顯示即時走勢與漲跌狀態。";
  const action = activeCount
    ? `<button data-watch-filter="all" type="button">看全部</button>`
    : `<button data-empty-watch-add type="button">加入股票</button>`;
  return `
    <div class="empty-state watch-empty-state">
      <strong>${title}</strong>
      <span>${hint}</span>
      ${action}
    </div>
  `;
}

// 篩選抽屜的三個條件（方向／週轉率／只看自選）與風險開關任一生效時，「0 筆」是篩出來的，不是今天沒有。
function hasActiveListFilters() {
  return state.direction !== "all" || Number(state.minTurnover) > 0 || Boolean(state.watchOnly) || !state.showSurveillance;
}

function listFiltersApplyToCurrentScreen() {
  return state.screen === "screener" || (state.screen === "overnight"
    && document.querySelector('[data-screen-panel="overnight"] .quote-table')?.hidden === false);
}

function renderListFilterStatus() {
  const button = document.getElementById("filterOpen");
  if (!button) return;
  const active = state.direction !== "all" || state.minTurnover > 0 || state.watchOnly;
  const appliesHere = listFiltersApplyToCurrentScreen();
  button.classList.toggle("has-active-filter", active && appliesHere);
  button.title = active
    ? (appliesHere ? "篩選條件套用中（清單已被過濾，點開調整）" : "清單篩選已設定（不作用於目前頁面，點開查看範圍）")
    : "清單篩選（點開查看適用範圍）";
}

const quoteRenderer = Stock1QuoteRenderer.createRenderer(rowTemplate);

// 效能探針由這個入口分開量測增量更新與整表重建。
function patchScreenerRows(container, list, views) {
  return quoteRenderer.patch(container, list, views);
}

function renderRows(container, list, screen = state.screen, { live = false, signals } = {}) {
  syncQuoteTableHeader(container);
  if (!list.length) {
    // 還在第一次載入時顯示載入中，避免被誤會成「真的沒有符合的股票」。
    // 用三列固定高度的 skeleton 撐住版面（列高與真實 .stock-row 相同），文字給讀屏。
    if (!dataState.loadedOnce && !stocks.length && !dataState.error) {
      container.innerHTML = `
        <div class="list-skeleton" role="status" aria-label="行情載入中，正在抓官方報價">
          <div class="stock-row is-skeleton" aria-hidden="true"></div>
          <div class="stock-row is-skeleton" aria-hidden="true"></div>
          <div class="stock-row is-skeleton" aria-hidden="true"></div>
          <span class="list-skeleton-text">行情載入中，正在抓官方報價…</span>
        </div>`;
      return;
    }
    if (dataState.error && !stocks.length) {
      container.innerHTML = `<div class="empty-state">行情載入失敗：${escapeHtml(dataState.error)}<br />請按右下角「重新整理」再試一次。</div>`;
      return;
    }
    if (screen === "watchlist") {
      container.innerHTML = renderWatchEmptyState();
      return;
    }
    container.innerHTML = hasActiveListFilters()
      ? `<div class="empty-state">篩選後沒有符合的標的（不是今天沒有）。<br />到右上角「篩選」放寬方向、週轉率或「只看自選」，或到「更多 → 風險規則」重新顯示注意／處置股。</div>`
      : `<div class="empty-state">沒有符合條件的標的</div>`;
    return;
  }
  const screener = container === el.screenerRows && screen === "screener";
  // 讓各列之間沒有獨立的空白文字節點，增刪時不留下分隔符。
  const now = new Date();
  const open = isTaiwanMarketSession(now);
  const views = list.map(stock => quoteRowView(stock, screen, now.getTime(), open, signals?.get(stock.code)));
  if (screener && live && patchScreenerRows(container, list, views)) return;
  quoteRenderer.replace(container, list, views, screen, screener);
}

// 空結果和載入中也要同步表頭排序。只處理表頭，不走訪即將被替換的行情列。
function syncQuoteTableHeader(container) {
  const table = container.closest(".table-scroller");
  if (!table) return;
  table.setAttribute("role", "table");
  table.setAttribute("aria-label", "行情比較");
  if (container.getAttribute("role") !== "rowgroup") container.setAttribute("role", "rowgroup");
  const head = table.querySelector(".table-head");
  head.setAttribute("role", "row");
  for (const item of [...head.children]) {
    let header = item;
    if (item.getAttribute("role") !== "columnheader") {
      header = document.createElement("div");
      header.className = "quote-column-header";
      header.setAttribute("role", "columnheader");
      item.replaceWith(header);
      header.append(item);
    }
    const button = header.querySelector("[data-sort]");
    if (button?.dataset.sort === state.sort) header.setAttribute("aria-sort", state.sortDir === "asc" ? "ascending" : "descending");
    else header.removeAttribute("aria-sort");
  }
}

function renderStrategies() {
  const list = strategies[state.universe] || strategies.strong;
  if (!list.includes(state.strategy)) {
    state.strategy = list[0];
  }
  el.strategyStrip.innerHTML = list
    .map((item) => `<button class="${item === state.strategy ? "is-active" : ""}" data-strategy="${item}" type="button">
      <span>${item}</span>
      <small>${countStrategyMatches(item)}</small>
    </button>`)
    .join("");
}

// 觀察池包含自選、預設與策略股票，範圍不隨下方選股條件改變。
const marketPulse = document.getElementById("marketPulse");
let poolSort = "move";
let lastLeaderMarkup = "";

function poolSnapshot(pool, now, open) {
  const today = getTaiwanIsoDate(new Date(now));
  let day = open ? today : "";
  const rows = [];
  for (const stock of pool) {
    const stamp = Stock1Risk.quoteStamp(stock.asOf);
    if (!stamp || stamp.day > today || (stamp.timed && stamp.ms > now + CLOCK_TOLERANCE_MS)
      || stock.priceOrigin === "yahoo" || referencePrice(stock) || !Number.isFinite(stock.change) || !positivePriceOrNull(stock.price)
      || stock.quoteMissing || stock.riskQuote?.price === null) continue;
    if (open) {
      if (stamp.day !== today || !hasWatchTrade(stock) || quoteRoundStatus(stock, now, true).warning) continue;
    } else {
      const close = stock.sourceKind === "daily-close" || stock.priceOrigin === "broker-close";
      if (!close && !hasWatchTrade(stock)) continue;
      if (stamp.day > day) day = stamp.day;
    }
    rows.push({ stock, day: stamp.day });
  }
  const eligible = rows.filter(row => row.day === day).map(row => row.stock);
  let up = 0, down = 0, sum = 0;
  for (const stock of eligible) {
    if (stock.change > 0) up++;
    if (stock.change < 0) down++;
    sum += stock.change;
  }
  const count = eligible.length;
  return { day, eligible, count, up, down, flat: count - up - down, mean: count ? sum / count : null };
}

function poolRankings(eligible, mode) {
  const groups = new Map();
  const leaders = [];
  let unknown = 0;
  for (const stock of eligible) {
    if (stock.quoteIndustry) {
      const group = groups.get(stock.quoteIndustry) || { name: stock.quoteIndustry, sum: 0, count: 0 };
      group.sum += stock.change;
      group.count++;
      groups.set(group.name, group);
    } else unknown++;
    const value = mode === "volume" ? stock.total : mode === "turnover" ? stock.turnover : Math.abs(stock.change);
    if (Number.isFinite(value) && value >= 0) leaders.push({ stock, value });
  }
  const sectors = [...groups.values()].map(g => ({ ...g, mean: g.sum / g.count }))
    .sort((a,b) => b.mean - a.mean || a.name.localeCompare(b.name,"zh-Hant"));
  leaders.sort((a,b) => b.value - a.value || a.stock.code.localeCompare(b.stock.code));
  return { sectors, unknown, leaders: leaders.slice(0,5) };
}

function renderMarketPulse() {
  if (state.screen !== "screener" || document.documentElement.dataset.theme !== "graphite") return;
  const now = marketNow();
  const open = isTaiwanMarketSession(new Date(now));
  const { day, eligible, count, up, down, flat, mean } = poolSnapshot(stocks, now, open);
  const label = open ? "盤中" : day ? compactDateLabel(day) : "最近";
  const title = marketPulse.querySelector("#poolCount");
  title.textContent = label + "觀察池 " + count + "/" + stocks.length;
  const averageNode = marketPulse.querySelector("#poolMean");
  averageNode.textContent = count ? "平均 " + formatSignedPercent(mean) : "暫無可比報價";
  averageNode.className = toneFromNet(mean);
  marketPulse.querySelector(".pulse-caption b").textContent = marketPulse.open ? "收合" : "看排行";
  const bars = marketPulse.querySelector(".pool-track").children;
  [up,flat,down].forEach((n,i) => { bars[i].style.flexGrow = String(n); });
  const counts = marketPulse.querySelector(".pool-counts").children;
  ["漲 " + up, "平 " + flat, "跌 " + down, "未納入 " + (stocks.length - count)].forEach((v,i) => { counts[i].textContent = v; });
  if (!marketPulse.open) return;
  const { sectors, unknown, leaders } = poolRankings(eligible, poolSort);
  const max = Math.max(0.01, ...sectors.map(g => Math.abs(g.mean)));
  const groups = document.getElementById("poolGroups");
  groups.innerHTML = sectors.map(g => `<div class="${toneFromNet(g.mean)}"><span>${escapeHtml(g.name)} · ${g.count}</span><i aria-hidden="true"></i><b>${formatSignedPercent(g.mean)}</b></div>`).join("") || "尚無可比較的產業資料";
  [...groups.children].forEach((row,i) => row.style.setProperty("--size", Math.abs(sectors[i].mean) / max * 50 + "%"));
  const rank = document.getElementById("poolLeaders");
  const prior = document.activeElement?.dataset?.poolCode;
  const markup = leaders.map(({stock:s,value},i) => {
    const metric = poolSort === "volume" ? formatNumber(value) + " 張" : poolSort === "turnover" ? formatNumber(value,2) + "%" : formatQuotePrice(s.price);
    return `<button type="button" data-pool-code="${escapeHtml(s.code)}"><small>${i+1}</small><span>${escapeHtml(s.code)} ${escapeHtml(s.name)}</span><span>${metric}</span><b class="${toneFromNet(s.change)}">${formatSignedPercent(s.change)}</b></button>`;
  }).join("") || "沒有可排行的資料";
  if (markup !== lastLeaderMarkup) {
    lastLeaderMarkup = markup;
    rank.innerHTML = markup;
    if (prior) ([...rank.children].find(n => n.dataset.poolCode === prior) || marketPulse.querySelector("summary")).focus({preventScroll:true});
  }
  const unusual = eligible.filter(s => Math.abs(s.change) >= 5 || s.turnover >= 5).length;
  document.getElementById("poolBasis").textContent = "漲跌達 5% 或週轉率達 5% 共 " + unusual + " 檔。" + (open ? "只計入本輪確認的盤中成交。" : "只計入同一日期的最後成交或收盤。")
    + "觀察池獨立於下方篩選，不代表全市場。產業旁為檔數，未知 " + unknown + " 檔。漲跌幅度依絕對值排序，排行最多五檔。";
}

marketPulse.addEventListener("toggle", renderMarketPulse);
marketPulse.addEventListener("click", event => {
  const button = event.target.closest("button");
  if (!button) return;
  if (button.dataset.poolSort) {
    poolSort = button.dataset.poolSort;
    marketPulse.querySelectorAll("[data-pool-sort]").forEach(node => node.setAttribute("aria-pressed", String(node === button)));
    renderMarketPulse();
  } else if (button.dataset.poolCode) {
    state.selectedCode = state.technicalCode = button.dataset.poolCode;
    render();
    openDetailPanel([...marketPulse.querySelectorAll("[data-pool-code]")].find(n => n.dataset.poolCode === state.selectedCode) || marketPulse.querySelector("summary"));
  }
});

function renderStrategyInfo() {
  if (!el.strategyInfo) return;
  if (state.screen !== "screener") {
    el.strategyInfo.hidden = true;
    return;
  }
  const meta = getStrategyMeta(state.strategy);
  const count = filterStocks("screener").length;
  el.strategyInfo.hidden = false;
  el.strategyInfo.innerHTML = `
    <strong>${state.strategy}</strong>
    <span>${meta?.description || "本機推估策略，尚未接完整官方策略資料。"}</span>
    <small>符合 ${count} 檔 ・ 觀察池共 ${stocks.length} 檔（自選＋訊號＋預設清單，非全市場掃描）・ 價格以官方行情為準</small>
  `;
}

// ===== 處置看板：即將處置／處置中／即將出關／鉅額交易／注意股 =====
function surveillanceNeedsReload() {
  return !surveillanceBoardState.loading &&
    (!surveillanceBoardState.loaded || surveillanceBoardState.loadedDate !== getTaiwanClockParts().isoDate);
}

async function loadSurveillanceBoard({ notify = false } = {}) {
  if (surveillanceBoardState.loading) return;
  surveillanceBoardState.loading = true;
  surveillanceBoardState.error = "";
  renderSurveillanceScreen();
  try {
    const payload = await fetchApi("/api/surveillance-board");
    if (!payload.ok) throw new Error(payload.error || "處置看板資料產生失敗");
    surveillanceBoardState.data = payload;
    surveillanceBoardState.asOf = payload.asOf || "";
    surveillanceBoardState.loaded = true;
    surveillanceBoardState.loadedDate = getTaiwanClockParts().isoDate;
    maybeAlertMineNewlyListed(payload);
    if (notify) showToast("處置看板已更新");
  } catch (error) {
    if (handleAuthRequired(error)) return;
    surveillanceBoardState.error = error.message;
    if (notify) showToast("處置看板更新失敗");
  } finally {
    surveillanceBoardState.loading = false;
    renderSurveillanceScreen();
  }
}

function survStatusLine(item, tab) {
  const period = (item.startSlash && item.endSlash)
    ? `<span class="surv-period">處置 ${item.startSlash.slice(5)}–${item.endSlash.slice(5)}</span>` : "";
  if (tab === "aboutToDispose") {
    const start = item.startSlash?.slice(5) || "";
    const when = item.startsNextTradingDay
      ? `下一交易日 ${start} 起處置`
      : start ? `${start} 起處置` : "即將進入處置";
    return `<span class="surv-when is-soon">${when}</span>${period}`;
  }
  if (tab === "inDisposition" || tab === "aboutToRelease") {
    const end = item.endSlash?.slice(5) || "";
    const out = Number(item.daysToRelease) === 0
      ? "今日為處置最後一日"
      : item.releaseOnNextTradingDay
        ? `處置至下一交易日 ${end}`
        : end ? `處置至 ${end}` : "處置期間內";
    return `<span class="surv-when ${item.releaseSoon ? "is-release" : "is-in"}">${out}</span>${period}`;
  }
  if (tab === "blockTrades") {
    return `<span class="surv-when is-block">鉅額 ${item.count} 筆 · 共 ${item.valueYi} 億</span>`;
  }
  if (tab === "attention") {
    const fullReason = String(item.reason || "").replace(/\s+/g, " ").trim();
    const reason = fullReason.replace(/\s+/g, "").slice(0, 24);
    return `<span class="surv-when is-attn">注意 · 累計 ${item.count} 次</span>${reason ? `<span class="surv-period surv-reason" title="${escapeHtml(fullReason)}">${escapeHtml(reason)}</span>` : ""}`;
  }
  if (tab === "changedTrading") {
    const extra = item.periodic ? " · 兼分盤" : "";
    return `<span class="surv-when is-changed">全額交割${extra}</span><span class="surv-period">預收全額款券</span>`;
  }
  return "";
}

// 卡片左側色條＋狀態文字共用的「狀態分類鍵」：紅=即將處置、橘=處置中、青=即將出關、紫=鉅額、黃=注意。
function survStatusKey(item, tab) {
  if (tab === "aboutToDispose") return "soon";
  if (tab === "inDisposition" || tab === "aboutToRelease") return item.releaseSoon ? "release" : "in";
  if (tab === "blockTrades") return "block";
  if (tab === "attention") return "attn";
  if (tab === "changedTrading") return "changed";
  return "in";
}

function survCard(item, tab) {
  const price = Number.isFinite(item.price) ? formatNumber(item.price) : "--";
  const compactPriceClass = price.length >= 5 ? " is-compact" : "";
  const chg = Number.isFinite(item.changePct) ? formatSignedPercent(item.changePct) : "";
  const tone = toneFromNet(item.changePct);
  const ivBadge = item.interval ? `<span class="surv-iv">${item.interval}分盤</span>` : "";
  const mkt = formatExchangeLabel(item.exchange);
  const mktBadge = mkt ? `<span class="surv-market">${escapeHtml(mkt)}</span>` : "";
  const key = survStatusKey(item, tab);
  const mine = isInAnyWatchList(item.code);
  const newBadge = item.isNew
    ? `<span class="surv-tagbit is-new" title="${escapeHtml(item.newLabel || "較上次成功紀錄新增")}">新</span>`
    : "";
  const hotBadge = (tab === "attention" && item.nearDisposition)
    ? '<span class="surv-tagbit is-hot" title="注意累計次數偏高或持續升溫，較可能進入處置（僅供參考）">升溫</span>' : "";
  const daysBadge = (tab === "attention" && Number(item.daysOnList) >= 2)
    ? `<span class="surv-tagbit is-days" title="已連續被列為注意的天數（依本系統觀測）">連${item.daysOnList}天</span>` : "";
  const mineBadge = mine ? '<span class="surv-mine-star" title="自選股">★</span>' : "";
  const metaBits = `${mineBadge}${mktBadge}${ivBadge}${newBadge}${hotBadge}${daysBadge}`;
  const selected = state.selectedCode === item.code ? " is-selected" : "";
  return `
    <button class="surv-card is-${key}${mine ? " is-mine" : ""}${selected}" type="button" data-code="${item.code}">
      <strong class="surv-card-name">${escapeHtml(item.name || item.code)}</strong>
      <span class="surv-card-facts">
        <span class="surv-code">${escapeHtml(item.code)}</span>
        ${metaBits ? `<span class="surv-card-meta">${metaBits}</span>` : ""}
      </span>
      <span class="surv-card-quote ${tone}">
        <strong class="surv-price${compactPriceClass}">${price}</strong>
        ${chg ? `<span class="surv-change">${chg}</span>` : ""}
      </span>
      <span class="surv-card-status">${survStatusLine(item, tab)}${survMetricsHtml(item)}</span>
    </button>`;
}

// 卡片頁腳右側指標：週轉率維持輔助層級，成交量用獨立 class 提升可讀性。
function survMetricsHtml(item) {
  const parts = [];
  if ((item.quoteDateMismatch || item.priceStale) && item.quoteAsOf) {
    const label = item.priceStale ? "昨收" : `行情 ${compactDateLabel(item.quoteAsOf)}`;
    parts.push(`<span class="surv-metric-quote-date" title="此檔行情日期與看板主要行情日不同">${escapeHtml(label)}</span>`);
  }
  if (Number.isFinite(item.turnover)) parts.push(`<span class="surv-metric-turnover">週轉 ${formatNumber(item.turnover)}%</span>`);
  if (Number.isFinite(item.volumeLots)) parts.push(`<span class="surv-metric-volume">量 ${Math.round(item.volumeLots).toLocaleString("en-US")}</span>`);
  return parts.length ? `<span class="surv-metrics">${parts.join("")}</span>` : "";
}

// 自選股若「今日新進」處置/注意/全額交割，主動提醒一次（每 session 每檔只提醒一次，避免回到看板就重跳）。
const survAlertedThisSession = new Set();
function maybeAlertMineNewlyListed(payload) {
  if (!payload || !payload.hasHistory) return;
  const cats = { aboutToDispose: "處置", inDisposition: "處置", attention: "注意", changedTrading: "全額交割" };
  const fresh = [];
  const seen = new Set();
  for (const [cat, label] of Object.entries(cats)) {
    for (const it of (payload[cat] || [])) {
      if (it.isNew && isInAnyWatchList(it.code) && !seen.has(it.code) && !survAlertedThisSession.has(it.code)) {
        seen.add(it.code);
        survAlertedThisSession.add(it.code);
        fresh.push(`${it.name || it.code}（${label}）`);
      }
    }
  }
  if (fresh.length) {
    const when = payload.comparisonIsPreviousTradingDay
      ? "今日進入"
      : `較 ${payload.comparisonAsOf || "上次紀錄"} 新增於`;
    showToast(`⚠ 自選股${when}名單：${fresh.slice(0, 3).join("、")}${fresh.length > 3 ? ` 等 ${fresh.length} 檔` : ""}`);
  }
}

// 依分頁產生「精簡圖例」HTML：只留當頁會出現且不自明的 2–3 個符號，
// 完整解釋（分盤/連N天/全額交割定義…）都在「說明」彈窗 #survHelp。
// 分頁 → 後端歷史比對欄位。三個處置分頁共用同一份 disposition 名單。
const SURV_TAB_HISTORY_FIELD = {
  aboutToDispose: "disposition",
  inDisposition: "disposition",
  aboutToRelease: "disposition",
  attention: "attention",
  blockTrades: "block",
  changedTrading: "changed",
};
// 這一分頁的「新進／連 N 天」到底能不能比對。後端一直有算 staleHistoryFields
// （完全比不了）與 unreliableRemovalFields（比得出新進、但「消失」不代表出關），
// 但前端從來沒讀過——所以名單比對被關掉時，畫面照樣印「新 今日新進」，
// 而使用者只會看到一個沒有任何「新」標籤的分頁，讀起來像「今天沒有新進的」。
function survHistoryTrust(tab, data) {
  const field = SURV_TAB_HISTORY_FIELD[tab];
  if (!field || !data) return { field: "", canCompare: true, removalsUnreliable: false };
  return {
    field,
    canCompare: !(data.staleHistoryFields || []).includes(field),
    removalsUnreliable: (data.unreliableRemovalFields || []).includes(field),
  };
}

function survLegendHtml(tab, data = null) {
  const parts = ['<span><b class="lg-star">★</b> 自選股</span>'];
  if (tab === "aboutToDispose" || tab === "inDisposition" || tab === "aboutToRelease") {
    parts.push('<span><b class="lg-blue">藍字</b> 即將出關</span>');
  } else if (tab === "attention") {
    parts.push('<span><b class="lg-amber">升溫</b> 較可能進入處置</span>');
  }
  // 比不了的時候不可以留著「新」的圖例：那是在解釋一個當下不存在、也不會出現的標記。
  const trust = survHistoryTrust(tab, data);
  if (trust.canCompare) {
    const newLabel = data?.comparisonIsPreviousTradingDay ? "今日新進" : data?.comparisonAsOf ? "較上次新增" : "新進名單";
    parts.push(`<span><b class="lg-new">新</b> ${newLabel}</span>`);
  }
  return parts.join('<i class="lg-sep">·</i>');
}

// 比對狀態的一行說明。只有「比不了」與「出關不可信」才顯示，正常時完全不出現。
function survHistoryNoteHtml(tab, data) {
  const trust = survHistoryTrust(tab, data);
  if (!trust.field || !data) return "";
  if (!trust.canCompare) {
    const since = data.comparisonAsOf ? `與 ${escapeHtml(data.comparisonAsOf)} ` : "與前一份名單";
    return `<p class="surv-history-note">這一類今天無法${since}比對，<b>新進與連續天數暫不判定</b>（不是今天沒有新進）。</p>`;
  }
  if (trust.removalsUnreliable) {
    return `<p class="surv-history-note">這一類今天的來源沒抓到完整名單，<b>代號消失不代表已出關</b>，出關數暫不判定。</p>`;
  }
  return "";
}

function renderSurveillanceScreen() {
  if (!el.survBoard) return;
  const data = surveillanceBoardState.data;
  if (el.survLegend) el.survLegend.innerHTML = survLegendHtml(state.surveillanceTab, data);
  if (el.survMineToggle) {
    el.survMineToggle.classList.toggle("is-on", state.survMineOnly);
    el.survMineToggle.setAttribute("aria-checked", state.survMineOnly ? "true" : "false");
  }
  renderSurvToolbar(state.surveillanceTab);
  if (el.survTabs) {
    el.survTabs.querySelectorAll("[data-surv-tab]").forEach((btn) => {
      const key = btn.dataset.survTab;
      btn.classList.toggle("is-active", key === state.surveillanceTab);
      const em = btn.querySelector("em");
      if (em) em.textContent = data?.counts?.[key] != null ? data.counts[key] : "";
    });
  }
  if (el.survAsOf) {
    const queryDate = data?.queryDate || surveillanceBoardState.asOf;
    const quoteDate = data?.quoteAsOf;
    el.survAsOf.textContent = queryDate
      ? `查詢日 ${queryDate}${quoteDate && quoteDate !== queryDate ? ` · 行情 ${quoteDate}` : ""}`
      : "";
  }

  if (surveillanceBoardState.loading && !data) {
    if (el.survIntro) el.survIntro.textContent = "";
    el.survBoard.innerHTML = `
      <div class="surv-empty is-loading">
        <span class="mini-spinner"></span>
        <strong>處置／鉅額交易資料載入中…</strong>
        <small>第一次約 10–20 秒</small>
      </div>`;
    return;
  }
  if (surveillanceBoardState.error && !data) {
    if (el.survIntro) el.survIntro.textContent = "";
    el.survBoard.innerHTML = `<div class="surv-empty">載入失敗：${escapeHtml(surveillanceBoardState.error)}<br/>請點右下角「重新整理」再試。</div>`;
    return;
  }
  if (!data) {
    if (el.survIntro) el.survIntro.textContent = "";
    el.survBoard.innerHTML = `<div class="surv-empty">切到這頁會自動載入處置／鉅額交易看板。</div>`;
    return;
  }
  const tab = state.surveillanceTab;
  const list = data[tab] || [];
  const intro = {
    aboutToDispose: "已公告、還沒開始的處置（處置起日在未來）。",
    inDisposition: "正在處置期間內，多採分盤集合競價、預收款券。",
    aboutToRelease: "處置期間即將結束（今日或下一交易日為最後處置日）。",
    blockTrades: "當日鉅額（block trade）整批成交，依代號彙整金額。",
    attention: "被交易所列為注意（多為價量異常），尚未到處置。",
    changedTrading: "變更交易方法為全額交割（買賣須預收全額款券）；通常因財務或營運疑慮。",
  }[tab];
  const emptyHints = {
    aboutToDispose: "目前沒有已公告、即將進入處置的股票。",
    inDisposition: "目前沒有處置中的股票。",
    aboutToRelease: "今日或下一交易日沒有即將結束的處置股。",
    blockTrades: "今天還沒有鉅額交易資料（盤後才會公布）。",
    attention: "今天沒有被列為注意的股票。",
    changedTrading: "目前沒有被列為全額交割的股票。",
  };
  if (el.survIntro) el.survIntro.textContent = intro || "";
  const shown = survVisibleList(list, tab);
  // 本分頁有資料、但篩完是空的 → 那是**篩選條件**的結果，不是「今天沒有」。
  // 這兩句話對使用者的意義完全相反，而舊文案一律講後者：2026-07-31 的 55 檔注意股
  // 全部是上櫃，切到「上市」分頁會看到「今天沒有被列為注意的股票」，而上方分頁徽章
  // 同時顯示著 55。市場／分盤／搜尋三個篩選都會踩到，只有「只看自選」有專屬文案。
  const mineHiddenByFilters = state.survMineOnly && list.some((item) => isInAnyWatchList(item.code));
  const emptyMsg = list.length
    ? (mineHiddenByFilters
      ? `自選股在本分頁內，但被目前的市場、分盤或搜尋篩選排除（本分頁共 ${list.length} 檔）。請調整上方條件。`
      : state.survMineOnly
      ? `你的自選股目前沒有在這個分頁（本分頁共 ${list.length} 檔）。`
      : `篩選後沒有符合的（本分頁共 ${list.length} 檔）。`)
    : (emptyHints[tab] || "目前沒有資料。");
  const comparisonEntered = data.comparisonIsPreviousTradingDay ? data.enteredToday : data.enteredSinceComparison;
  const comparisonReleased = data.comparisonIsPreviousTradingDay ? data.releasedToday : data.releasedSinceComparison;
  const summaryLabel = data.comparisonIsPreviousTradingDay ? "較前一交易日" : data.comparisonAsOf ? `較 ${data.comparisonAsOf}` : "";
  // 出關不可信時，`releasedToday` 後端一律回 0（見 canTrustRemovals）——那是保守的正確做法，
  // 但把它印成「名單移除 0 檔」就變成一句斷言。0 與「不知道」要看得出差別。
  const removalsUnreliable = (data.unreliableRemovalFields || []).includes("disposition");
  const summary = data.hasHistory && (comparisonEntered || comparisonReleased)
    ? `<div class="surv-summary">${escapeHtml(summaryLabel)}新增處置 <b>${comparisonEntered || 0}</b> 檔　·　名單移除 ${
      removalsUnreliable
        ? '<b title="這一輪處置名單沒抓完整，代號消失不代表已出關">判定中</b>'
        : `<b>${comparisonReleased || 0}</b> 檔`
    }</div>`
    : "";
  el.survBoard.innerHTML = `
    ${summary}
    ${survHistoryNoteHtml(tab, data)}
    ${shown.length
      ? `<div class="surv-grid">${shown.map((item) => survCard(item, tab)).join("")}</div>`
      : `<div class="surv-empty">${emptyMsg}</div>`}
    ${(data.warnings || []).length ? `<div class="surv-warns">${data.warnings.map((w) => `<span>⚠ ${escapeHtml(w)}</span>`).join("")}</div>` : ""}
    <p class="surv-foot">資料來源：TWSE／TPEx 官方公告 · 技術／資訊參考，非買賣建議。</p>
  `;
}

// 哪些分頁有「分盤(5/20)」概念（處置相關才有）。
function survTabHasInterval(tab) {
  return tab === "aboutToDispose" || tab === "inDisposition" || tab === "aboutToRelease";
}

// 套用「只看自選股」＋市場/分盤篩選、搜尋、排序，回傳要顯示的清單。
function survVisibleList(list, tab) {
  let out = list.slice();
  if (state.survMineOnly) out = out.filter((i) => isInAnyWatchList(i.code));
  if (state.survMarket !== "all") {
    out = out.filter((i) => (i.exchange === "TPEx" ? "TPEx" : "TWSE") === state.survMarket);
  }
  if (survTabHasInterval(tab) && state.survInterval !== "all") {
    out = out.filter((i) => String(i.interval || "") === state.survInterval);
  }
  const q = state.survQuery.trim().toLowerCase();
  if (q) out = out.filter((i) => String(i.code).includes(q) || String(i.name || "").toLowerCase().includes(q));
  const s = state.survSort;
  const num = (v, dflt) => (Number.isFinite(v) ? v : dflt);
  if (s === "changeDesc") out.sort((a, b) => num(b.changePct, -1e9) - num(a.changePct, -1e9));
  else if (s === "changeAsc") out.sort((a, b) => num(a.changePct, 1e9) - num(b.changePct, 1e9));
  else if (s === "turnoverDesc") out.sort((a, b) => num(b.turnover, -1) - num(a.turnover, -1));
  else if (s === "code") out.sort((a, b) => String(a.code).localeCompare(String(b.code)));
  // default：保留 server 端既有排序（出關天數／注意次數／金額）。
  return out;
}

// 依當前 state 同步工具列控制元件的顯示狀態（排序值、市場/分盤 active、分盤列是否顯示、搜尋字）。
function renderSurvToolbar(tab) {
  if (el.survSort) el.survSort.value = state.survSort;
  if (el.survSearch && document.activeElement !== el.survSearch) el.survSearch.value = state.survQuery;
  if (el.survMarketChips) {
    el.survMarketChips.querySelectorAll("[data-surv-market]").forEach((button) => {
      const selected = button.dataset.survMarket === state.survMarket;
      button.classList.toggle("is-on", selected);
      button.setAttribute("aria-pressed", String(selected));
    });
  }
  const hasIv = survTabHasInterval(tab);
  if (el.survIntervalChips) {
    el.survIntervalChips.hidden = !hasIv;
    el.survIntervalChips.querySelectorAll("[data-surv-interval]").forEach((button) => {
      const selected = button.dataset.survInterval === state.survInterval;
      button.classList.toggle("is-on", selected);
      button.setAttribute("aria-pressed", String(selected));
    });
  }
}

// 技術分析頁的單檔處置/注意小標記（含停牌）
function renderTechnicalSurveillance() {
  const box = el.technicalSurveillance;
  if (!box) return;
  // 2026-09-09（CUA-08）：這段在 renderTechnicalAnalysis 的 loading return 之前執行，載入期間仍讀舊 payload，
  // 從處置股切到正常股時整個等待期間都掛著上一檔的處置／停牌徽章。載入中一律不顯示舊資料。
  const source = technicalState.loading ? null : technicalState.data;
  const surv = source?.surveillance;
  const halted = source?.halted;
  if (!surv && !halted) { box.hidden = true; box.innerHTML = ""; return; }
  box.hidden = false;
  // 停牌最嚴重（完全不能交易），優先顯示；若同時另有處置/注意標籤，併進文字提示。
  if (halted) {
    const since = halted.since ? `（自 ${halted.since.slice(5).replace("-", "/")}）` : "";
    const extra = surv ? `，另列${surv.label}` : "";
    box.className = "technical-surveillance is-halted";
    box.innerHTML = `
      <span class="ts-badge">停牌</span>
      <span class="ts-text">暫停交易中${since}，目前無法買賣${extra}</span>
    `;
    return;
  }
  let detail;
  if (surv.status === "aboutToDispose") {
    detail = `${surv.startSlash ? `${surv.startSlash.slice(5)} 起` : "即將"}處置${surv.startSlash ? `（期間 ${surv.startSlash.slice(5)}–${surv.endSlash.slice(5)}）` : ""}`;
  } else if (surv.status === "inDisposition") {
    const ending = Number(surv.daysToRelease) === 0
      ? "今日為最後處置日"
      : surv.releaseOnNextTradingDay
        ? `處置至下一交易日 ${surv.endSlash?.slice(5) || ""}`
        : `處置至 ${surv.endSlash?.slice(5) || "公告迄日"}`;
    detail = `處置中，${ending}`;
  } else if (surv.kind === "attention") {
    detail = "被列為注意股（價量異常）";
  } else {
    detail = surv.note || "";
  }
  box.className = `technical-surveillance is-${surv.kind}`;
  // 處置的三個交易限制拆成獨立 chips（白話、看得清楚），不再是一串暗紅小字；
  // 分盤間隔已知就寫進第一顆（「每 5 分鐘撮合一次」），不用使用者自己解讀「5 分盤」。
  const limits = surv.kind === "disposition"
    ? `<div class="ts-limits" aria-label="處置期間交易限制">
        <span>${surv.interval ? `每 ${surv.interval} 分鐘撮合一次` : "分盤集合競價"}</span>
        <span>預收款券</span>
        <span>多不可當沖</span>
      </div>`
    : "";
  box.innerHTML = `
    <span class="ts-badge">${escapeHtml(surv.label)}</span>
    <strong class="ts-text">${escapeHtml(detail)}</strong>
    ${limits}
  `;
}

// K 棒實體：漲＝空心（只描邊）、跌＝實心。台灣看盤軟體的常見約定，也是紅綠色弱下除顏色以外的
// Canvas 不會隨 CSS 變數自動換色。每張圖重畫前讀一次，不在逐根繪製或游標移動時讀樣式。
// 原版的圖底與漲跌色依圖表而異，保留各自的預設值。
function chartPalette() {
  const root = document.documentElement;
  const style = root.dataset.theme === "graphite" ? window.getComputedStyle(root) : null;
  const token = name => style?.getPropertyValue(name).trim();
  const up = token("--red");
  const down = token("--green");
  const muted = token("--muted");
  return {
    background: token("--bg"),
    up: up || "#ff2621", down: down || "#21df63",
    wickUp: up || "#ff4a45", bodyUp: up || "#ff3430", bodyDown: down || "#16c95b",
    oscUp: up || "#ff605c", oscDown: down || "#29d7b1",
    ma5: token("--cyan") || "#2db7ff", ma20: token("--yellow") || "#ffd94d",
    volumeMa: token("--orange-2") || "#ffb454",
    axis: muted || "#8aa0b5", label: muted || "#9fb2c6",
  };
}

// 第二編碼——--red 與 --green 在色弱視覺下明度相近，細細的 K 棒單靠色相分不出方向。
// 呼叫前 strokeStyle／fillStyle 已設成該方向的顏色；空心用**該圖自己的底色**把實體填掉再描邊
//（技術圖底是 #0d1218、明細圖是 #151617，寫死一個色會在另一張圖上留一塊比背景亮的灰塊）。
// 實體 <4px 時空心根本看不出來（描邊就蓋滿了），改畫漲色實心。
const DETAIL_CHART_BG = "#151617";
const TECHNICAL_CHART_BG = "#0d1218";
function drawCandleBody(context, up, x, y, width, height, background) {
  if (up && height >= 4) {
    const prevFill = context.fillStyle;
    context.fillStyle = background || DETAIL_CHART_BG;
    context.fillRect(x, y, width, height);
    context.fillStyle = prevFill;
    context.strokeRect(x + 0.5, y + 0.5, Math.max(1, width - 1), Math.max(1, height - 1));
    return;
  }
  context.fillRect(x, y, width, height);
}

function movingAverage(values, windowSize) {
  return values.map((_, index) => {
    const start = Math.max(0, index - windowSize + 1);
    const slice = values.slice(start, index + 1);
    return slice.reduce((sum, value) => sum + value, 0) / slice.length;
  });
}

const detailHistoryCache = new Map();

function ensureDetailHistory(code) {
  const clean = normalizeStockCodeInput(code);
  if (!clean) return;
  const entry = detailHistoryCache.get(clean);
  if (entry && (entry.loading || entry.candles || entry.failed)) return;
  detailHistoryCache.set(clean, { loading: true, candles: null });
  fetchApi(`/api/technical-analysis?code=${encodeURIComponent(clean)}&period=day`)
    .then((payload) => {
      if ((payload.code && String(payload.code) !== clean) || (payload.period && payload.period !== "day")) {
        throw new Error("個股日 K 回應標的或週期不符");
      }
      const rows = Array.isArray(payload.candles) ? payload.candles.slice(-60) : [];
      // 遇到不完整的日 K，只用缺口之後的連續資料，避免取更早的日期湊足五根。
      const gap = rows.findLastIndex(row => !row || ![row.open, row.high, row.low, row.close].every(Number.isFinite));
      const candles = rows.slice(gap + 1);
      detailHistoryCache.set(clean, { loading: false, candles: candles.length >= 5 ? candles : null,
        failed: candles.length < 5, actionAlert: Boolean(payload.corporateActions?.alert) });
    })
    .catch(() => {
      detailHistoryCache.set(clean, { loading: false, candles: null, failed: true });
    })
    .finally(() => {
      if (state.selectedCode === clean) {
        // 遲到的日 K 只補齊同檔圖表與摘要，不能清掉正在輸入的提醒或筆記。
        renderDetail({ preserveDrafts: true });
      }
    });
}

function drawDetailHistoryChart(context, stock, candles, width, height, palette) {
  const chartTop = 24;
  const chartBottom = height - 76;
  const chartHeight = chartBottom - chartTop;
  const left = 14;
  const rightLane = 58;
  const plotRight = width - rightLane;
  const step = (plotRight - left - 8) / Math.max(1, candles.length - 1);
  const candleWidth = Math.max(2, Math.min(8, step * 0.6));
  const prices = candles.flatMap((row) => [row.high, row.low]).filter(Number.isFinite);
  const currentPrice = referencePrice(stock) ? null : positivePriceOrNull(stock.price);
  if (Number.isFinite(currentPrice)) prices.push(currentPrice);
  const min = Math.min(...prices) * 0.995;
  const max = Math.max(...prices) * 1.005;
  const range = max - min || 1;
  const priceToY = (price) => chartBottom - ((price - min) / range) * chartHeight;
  const indexToX = (index) => left + index * step;

  context.strokeStyle = "rgba(255,255,255,0.12)";
  context.lineWidth = 1;
  for (let index = 0; index < 4; index += 1) {
    const y = chartTop + (chartHeight / 3) * index;
    context.beginPath();
    context.moveTo(8, y);
    context.lineTo(plotRight, y);
    context.stroke();
  }
  drawTechnicalLabelLane(context, plotRight, chartTop, chartBottom, width);
  context.fillStyle = palette.label;
  context.font = "700 11px 'Stock1 Plex Mono', IBM Plex Mono, monospace";
  context.textAlign = "left";
  context.fillText(`日K ${candles.length} 根 / 官方歷史`, left, 14);

  candles.forEach((candle, index) => {
    const x = indexToX(index);
    const up = candle.close >= candle.open;
    context.strokeStyle = up ? palette.up : palette.down;
    context.fillStyle = context.strokeStyle;
    context.lineWidth = 1;
    context.beginPath();
    context.moveTo(x, priceToY(candle.high));
    context.lineTo(x, priceToY(candle.low));
    context.stroke();
    const yOpen = priceToY(candle.open);
    const yClose = priceToY(candle.close);
    drawCandleBody(context, up, x - candleWidth / 2, Math.min(yOpen, yClose), candleWidth, Math.max(2, Math.abs(yClose - yOpen)), palette.background || DETAIL_CHART_BG);
  });

  const closes = candles.map((row) => row.close);
  const ma5 = movingAverage(closes, Math.min(5, closes.length));
  const ma20 = movingAverage(closes, Math.min(20, closes.length));
  const drawSeries = (series, color) => {
    context.strokeStyle = color;
    context.lineWidth = 2;
    context.beginPath();
    series.forEach((value, index) => {
      const x = indexToX(index);
      const y = priceToY(value);
      if (index === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    });
    context.stroke();
  };
  drawSeries(ma5, palette.ma5);
  drawSeries(ma20, palette.ma20);

  const maxVolume = Math.max(...candles.map((row) => Number(row.volumeLots) || 0), 1);
  context.save();
  context.globalAlpha = 0.7;
  candles.forEach((candle, index) => {
    const x = indexToX(index);
    const bar = ((Number(candle.volumeLots) || 0) / maxVolume) * 46;
    context.fillStyle = candle.close >= candle.open ? palette.up : palette.down;
    context.fillRect(x - candleWidth / 2, height - 16 - bar, candleWidth, bar);
  });

  context.restore();
  context.fillStyle = palette.axis;
  context.font = "700 11px 'Stock1 Plex Mono', IBM Plex Mono, monospace";
  context.textAlign = "left";
  context.fillText(String(candles[0]?.date || "").slice(5), left, height - 4);
  context.textAlign = "right";
  context.fillText(String(candles.at(-1)?.date || "").slice(5), plotRight, height - 4);

  const markPrice = Number.isFinite(currentPrice) ? currentPrice : candles.at(-1).close;
  const lastY = clampChartValue(priceToY(markPrice), chartTop + 4, chartBottom - 4);
  context.strokeStyle = "rgba(255,255,255,0.7)";
  context.lineWidth = 2;
  context.beginPath();
  context.moveTo(plotRight, lastY);
  context.lineTo(plotRight + 6, lastY);
  context.stroke();
  drawRightLaneBadge(context, formatNumber(markPrice), plotRight + 8, lastY, {
    background: "#686d73",
    color: "#ffffff",
    minY: chartTop + 4,
    maxY: chartBottom - 4,
    minWidth: 42,
    font: "700 13px 'Stock1 Plex Mono', IBM Plex Mono, monospace",
  });
}

// CSS 規範：`border-style` 是 none／hidden 時，used border-width 一律為 0——瀏覽器的
// getComputedStyle 早就回 0px，所以在真實環境這個函式等同於直接讀 borderWidth。
// 之所以要自己再判一次，是因為這條規則我們一直「借環境幫忙算」，而環境不一定照做：
// jsdom 30 對沒有邊框的 canvas 仍回 `borderLeftWidth:"16px"`（borderLeftStyle 是 "none"），
// 四邊扣下去技術圖與 zoom 圖會憑空少 32px。
// 拿不到 border-style 時寧可不扣：扣錯會把整張畫布縮小，不扣最多差幾 px。
function usedBorderWidth(style, side) {
  const lineStyle = String(style[`border${side}Style`] || "");
  if (!lineStyle || lineStyle === "none" || lineStyle === "hidden") return 0;
  return parseFloat(style[`border${side}Width`]) || 0;
}

// Canvas 一律以「實際可見的 CSS content box」配置 backing store。
// 隱藏頁面的 rect 會是 0；此時不可退回 canvas.width（那是 device px），否則高 DPR 下
// 每重畫一次都會再乘一次 DPR，造成 backing store 指數膨脹。
function prepareCanvas(canvas) {
  if (!canvas) return null;
  const rect = canvas.getBoundingClientRect?.();
  let width = Number(rect?.width) || 0;
  let height = Number(rect?.height) || 0;
  if (canvas.nodeType === 1 && width > 0 && height > 0) {
    const style = window.getComputedStyle?.(canvas);
    if (style) {
      width -= usedBorderWidth(style, "Left") + usedBorderWidth(style, "Right");
      height -= usedBorderWidth(style, "Top") + usedBorderWidth(style, "Bottom");
    }
  }
  if (width <= 1 || height <= 1) return null;
  const ratio = Math.max(1, Number(window.devicePixelRatio) || 1);
  const pixelWidth = Math.max(1, Math.round(width * ratio));
  const pixelHeight = Math.max(1, Math.round(height * ratio));
  if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
  if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
  const context = canvas.getContext("2d");
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  return { context, width, height, ratio, pixelWidth, pixelHeight };
}

function drawChart(stock) {
  if (!stock) return;
  const canvas = document.getElementById("priceChart");
  const metrics = prepareCanvas(canvas);
  if (!metrics) return;
  const { context, width, height } = metrics;
  const palette = chartPalette();
  context.clearRect(0, 0, width, height);
  context.fillStyle = palette.background || DETAIL_CHART_BG;
  context.fillRect(0, 0, width, height);

  const historyEntry = detailHistoryCache.get(stock.code);
  if (historyEntry?.candles?.length) {
    drawDetailHistoryChart(context, stock, historyEntry.candles, width, height, palette);
    return;
  }
  // 備援：官方日K還沒載入時，畫「實際觀測到的價格」折線。
  // 不再用 sine 波偽造K棒影線與成交量柱——沒有的資料就不畫。
  const values = (stock.spark || []).map(Number).filter(Number.isFinite);
  if (!values.length) return;

  const min = Math.min(...values) * 0.995;
  const max = Math.max(...values) * 1.005;
  const range = max - min || 1;
  const chartTop = 24;
  const chartBottom = height - 28;
  const chartHeight = chartBottom - chartTop;
  const left = 14;
  const rightLane = 58;
  const plotRight = width - rightLane;
  const step = (plotRight - left - 6) / Math.max(1, values.length - 1);
  const valueToY = (value) => chartBottom - ((value - min) / range) * chartHeight;

  context.strokeStyle = "rgba(255,255,255,0.12)";
  context.lineWidth = 1;
  for (let index = 0; index < 4; index += 1) {
    const y = chartTop + (chartHeight / 3) * index;
    context.beginPath();
    context.moveTo(8, y);
    context.lineTo(plotRight, y);
    context.stroke();
  }
  drawTechnicalLabelLane(context, plotRight, chartTop, chartBottom, width);
  context.fillStyle = palette.label;
  context.font = "700 11px 'Stock1 Plex Mono', IBM Plex Mono, monospace";
  context.textAlign = "left";
  context.fillText("盤中觀測價（官方日K載入中）", left, 15);

  context.strokeStyle = values.at(-1) >= values[0] ? palette.up : palette.down;
  context.lineWidth = 2.4;
  context.lineJoin = "round";
  context.beginPath();
  values.forEach((value, index) => {
    const x = left + index * step;
    const y = valueToY(value);
    if (index === 0) context.moveTo(x, y);
    else context.lineTo(x, y);
  });
  context.stroke();

  const lastY = valueToY(values.at(-1));
  context.strokeStyle = "white";
  context.lineWidth = 2;
  context.beginPath();
  context.moveTo(plotRight, lastY);
  context.lineTo(plotRight + 6, lastY);
  context.stroke();
  drawRightLaneBadge(context, formatNumber(values.at(-1)), plotRight + 8, lastY, {
    background: "#686d73",
    color: "#ffffff",
    minY: chartTop + 4,
    maxY: chartBottom - 4,
    minWidth: 42,
    font: "700 13px 'Stock1 Plex Mono', IBM Plex Mono, monospace",
  });
}

function roundRect(context, x, y, width, height, radius) {
  context.beginPath();
  context.moveTo(x + radius, y);
  context.arcTo(x + width, y, x + width, y + height, radius);
  context.arcTo(x + width, y + height, x, y + height, radius);
  context.arcTo(x, y + height, x, y, radius);
  context.arcTo(x, y, x + width, y, radius);
  context.closePath();
}

function normalizeStockCodeInput(value) {
  return String(value || "").trim().toUpperCase().replace(/[^0-9A-Z]/g, "");
}

function isValidSecurityCode(value) {
  return /^[0-9A-Z]{4,6}$/.test(normalizeStockCodeInput(value));
}

function formatTechnicalPeriod(period) {
  if (period === "week") return "週K";
  if (period === "month") return "月K";
  return "日K";
}

function formatTechnicalValue(value, digits = 2) {
  if (value == null) return "--";
  const number = Number(value);
  if (!Number.isFinite(number)) return "--";
  const text = number.toFixed(digits);
  // 只在有小數點時去尾零，避免整數值（例如 2150）被誤砍成 215。
  return text.includes(".") ? text.replace(/\.?0+$/, "") : text;
}

function getTaiwanClockParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const byType = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const weekdayIndex = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(byType.weekday);
  return {
    isoDate: `${byType.year}-${byType.month}-${byType.day}`,
    weekday: weekdayIndex,
    minutes: Number(byType.hour) * 60 + Number(byType.minute),
  };
}

function isTaiwanRegularSession(date = new Date()) {
  return isTaiwanMarketSession(date);
}

// 歷史資料的取得日期可能晚於末根。週、月也可能只累計到週中或月中。
function technicalBarLabel(last) {
  const date = extractIsoDate(last?.date);
  if (!date) return "末根收";
  const now = new Date(marketNow());
  const provisional = date === getTaiwanIsoDate(now) && isTaiwanRegularSession(now);
  return compactDateLabel(date) + (provisional ? "暫收" : "收");
}

function hydrateStockFromTechnical(payload) {
  const existing = stocks.find((stock) => stock.code === payload?.code);
  if (existing && existing.sourceKind !== "technical-history") return existing;
  const candles = payload?.candles || [];
  const last = candles.at(-1);
  const previous = candles.at(-2);
  if (!last) return;
  // 行情查詢失敗才退回圖表。只剩一根時沒有前期收盤，不能拿開盤價補。
  return upsertStockFromQuote({
    code: payload.code,
    name: payload.name,
    exchange: payload.exchange,
    source: payload.source,
    sourceKind: "technical-history",
    technicalPeriod: payload.period,
    asOf: last.date,
    price: last.close,
    previousClose: previous?.close,
    open: last.open,
    high: last.high,
    low: last.low,
    unitLots: null,
    volumeLots: last.volumeLots,
    transactions: null,
  });
}

async function syncDetailQuoteForTechnical(payload) {
  if (!payload?.code) return null;
  const existing = stocks.find((stock) => stock.code === payload.code);
  if (existing && existing.sourceKind !== "technical-history") return existing;
  try {
    const quotes = await syncOfficialQuotesForCodes([payload.code]);
    const stock = stocks.find((item) => item.code === payload.code);
    if (quotes.length && stock) return stock;
  } catch {
    // Keep the technical page usable even when the quote endpoint is temporarily unavailable.
  }
  return hydrateStockFromTechnical(payload);
}

// 輸入「2330」或「台積電」都可以：純代號直接用，其他文字查官方清單取最佳符合。
async function resolveStockQuery(rawText) {
  const text = String(rawText || "").trim();
  if (!text) return "";
  const code = normalizeStockCodeInput(text);
  const hasCjk = /[一-鿿]/.test(text);
  if (!hasCjk && isValidSecurityCode(code)) return code;
  const payload = await fetchApi(`/api/symbols?q=${encodeURIComponent(text)}`);
  const best = payload.results?.[0];
  if (!best) throw new Error(`官方清單找不到「${text}」，請確認名稱或改輸入代號。`);
  return best.code;
}

let technicalInputDirty = false;

// 進入技術分析頁時，畫面上的圖是不是「目前要看的那檔」：
// 從別的畫面點過股票（technicalCode 已換人）就需要重抓，不能停在上一檔的圖。
function technicalNeedsReload() {
  if (technicalState.loading) return false;
  const code = normalizeStockCodeInput(state.technicalCode);
  if (!code) return false;
  return !technicalState.data || technicalState.data.code !== code;
}

async function analyzeTechnicalFromInput({ notify = true } = {}) {
  // 輸入框是空的就沿用目前分析中的代號（例如清空後直接點週K），不要把圖洗掉。
  const raw = String(el.technicalCode?.value || "").trim() || state.technicalCode;
  if (!raw) {
    technicalState.data = null;
    technicalState.error = "請輸入股票代號或名稱";
    renderTechnicalAnalysis();
    return;
  }
  try {
    const code = await resolveStockQuery(raw);
    technicalInputDirty = false;
    state.technicalCode = code;
    loadTechnicalAnalysis({ notify });
  } catch (error) {
    technicalState.data = null;
    technicalState.error = error.message;
    renderTechnicalAnalysis();
  }
}

async function loadTechnicalAnalysis({ notify = false } = {}) {
  const code = normalizeStockCodeInput(state.technicalCode || el.technicalCode?.value || "");
  if (!code) {
    technicalState.error = "請先輸入股票代號";
    technicalState.data = null;
    renderTechnicalAnalysis();
    return;
  }
  state.technicalCode = code;
  // 請求序號：快速切換代號/週期時，只採用最後一次發出的請求，慢回應直接丟棄。
  const requestId = technicalState.requestId + 1;
  technicalState.requestId = requestId;
  technicalState.controller?.abort();
  const controller = new AbortController();
  technicalState.controller = controller;
  technicalState.loading = true;
  technicalState.error = "";
  renderTechnicalAnalysis();
  try {
    const payload = await fetchApi(`/api/technical-analysis?code=${encodeURIComponent(code)}&period=${encodeURIComponent(state.technicalPeriod)}`, { signal: controller.signal });
    if (technicalState.requestId !== requestId) return;
    if (!payload.ok) throw new Error(payload.error || "技術分析資料產生失敗");
    technicalState.data = payload;
    technicalState.error = "";
    await syncDetailQuoteForTechnical(payload);
    if (technicalState.requestId !== requestId) return;
    state.selectedCode = payload.code;
    if (notify) showToast(`已分析 ${payload.code} ${payload.name}`);
  } catch (error) {
    if (technicalState.requestId !== requestId) return;
    technicalState.data = null;
    technicalState.error = error.message;
    if (!handleAuthRequired(error) && notify) showToast(`技術分析失敗：${error.message}`);
  } finally {
    if (technicalState.requestId === requestId) {
      technicalState.controller = null;
      technicalState.loading = false;
      render();
    }
  }
}

function updateTechnicalPeriodButtons() {
  document.querySelectorAll("[data-analysis-period]").forEach((button) => {
    const selected = button.dataset.analysisPeriod === state.technicalPeriod;
    button.classList.toggle("is-active", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
}

// 主圖和副圖共用同一個可視範圍。逐根移動只更新讀數與游標，不重畫 canvas。
const technicalWatch = document.getElementById("technicalWatch");
function syncTechnicalWatch() {
  const names = new Map(stocks.map(s => [s.code, s.name]));
  const groups = Object.entries(watchLists).filter(([,list]) => list.size).map(([key,list]) =>
    `<optgroup label="清單 ${escapeHtml(key)}">${[...list].map(code =>
      `<option value="${escapeHtml(code)}">${escapeHtml(code)} ${escapeHtml(names.get(code) || "")}</option>`).join("")}</optgroup>`);
  technicalWatch.hidden = !groups.length;
  const html = '<option value="">自選股</option>' + groups.join("");
  if (technicalWatch.innerHTML !== html) technicalWatch.innerHTML = html;
}
technicalWatch.addEventListener("change", () => {
  if (!technicalWatch.value) return;
  el.technicalCode.value = technicalWatch.value;
  technicalWatch.value = "";
  void analyzeTechnicalFromInput({ notify: false });
});
document.getElementById("candleAlert").addEventListener("click", event => {
  const code = technicalState.data?.code;
  if (technicalState.loading || !code || !stocks.some(s => s.code === code)) {
    showToast("尚未取得這檔股票的資料");
    return;
  }
  state.selectedCode = code;
  renderDetail();
  if (!isDesktopDetailLayout()) openDetailPanel(event.currentTarget);
  focusDetailAlert();
});

document.getElementById("detailAlert").addEventListener("click", focusDetailAlert);
function focusDetailAlert() {
  if (!isDesktopDetailLayout()) setDetailSheetFull(true);
  requestAnimationFrame(() => {
    const field = el.priceAlertBox.querySelector('input[name="price"], [data-login-alerts]');
    field?.focus();
    field?.scrollIntoView?.({ block: "nearest" });
  });
}
el.technicalSummary.addEventListener("click", event => {
  const button = event.target.closest("[data-summary-notes]");
  if (!button) return;
  const expanded = el.technicalSummary.classList.toggle("show-notes");
  button.setAttribute("aria-expanded", String(expanded));
  button.textContent = expanded ? "收合" : "說明";
});

const candleWorkspace = { data: null, geometry: null, index: -1, anchor: null, hiddenLines: new Set() };
const candleTools = document.getElementById("candleTools");
const candleRange = document.getElementById("candleRange");
const candleReadout = document.getElementById("candleReadout");
const macdReadout = document.getElementById("macdReadout");
const priceCursor = document.getElementById("priceCursor");
const macdCursor = document.getElementById("macdCursor");
const candleCompare = document.getElementById("candleCompare");
const candleComparison = document.getElementById("candleComparison");
const candleSpans = document.querySelectorAll(".candle-span");

// 以圖上的兩個收盤價計算，無論往左或往右選，分母永遠是較早那一根。
function compareCandleCloses(data, anchor, cursor) {
  const start = Math.min(anchor, cursor), end = Math.max(anchor, cursor);
  const earlier = data.candles[start], later = data.candles[end];
  const from = positivePriceOrNull(earlier?.close), to = positivePriceOrNull(later?.close);
  const dates = [earlier, later].map(bar => Stock1Risk.quoteStamp(bar?.date)?.day);
  if (!dates[0] || !dates[1] || dates[0] >= dates[1]) return { reason: "日期無法核對" };
  if (data.corporateActions?.alert) return { reason: "公司行動待確認，暫停比較" };
  if (from === null || to === null) return { reason: "缺少有效收盤價" };
  const change = to - from;
  return { earlier, later, change, percent: change / from * 100, distance: end - start };
}

// ResizeObserver 會在字級變更時重畫整張圖，同一筆值不必重建文字節點。
function setCandleText(node, value) {
  if (node.textContent !== value) node.textContent = value;
}

function clearCandleComparison() {
  candleWorkspace.anchor = null;
  candleCompare.setAttribute("aria-pressed", "false");
  setCandleText(candleCompare, "比較");
  candleCompare.title = "固定所選 K 棒，再選另一根比較收盤價";
  candleComparison.hidden = true;
  for (const span of candleSpans) span.hidden = true;
  for (const node of candleComparison.children) setCandleText(node, "");
}

function renderCandleComparison() {
  const { data, geometry: g, index, anchor } = candleWorkspace;
  if (anchor === null) return;
  const active = document.documentElement.dataset.theme === "graphite";
  const [dates, move, basis] = candleComparison.children;
  const same = index === anchor;
  candleComparison.hidden = !active;
  for (const span of candleSpans) {
    span.hidden = !active || same;
    if (span.hidden) continue;
    const start = g.indexToX(anchor), end = g.indexToX(index);
    span.style.left = Math.min(start, end) + "px";
    span.style.width = Math.abs(start - end) + "px";
    span.classList.toggle("anchor-end", anchor > index);
  }
  if (!active) return;
  if (same) {
    setCandleText(dates, "已固定 " + data.candles[anchor].date);
    setCandleText(move, "");
    setCandleText(basis, "左右滑動圖表或按方向鍵選另一根");
    return;
  }
  const result = compareCandleCloses(data, anchor, index);
  if (result.reason) {
    setCandleText(dates, result.reason);
    setCandleText(move, "");
    setCandleText(basis, "");
    return;
  }
  const { earlier, later, change, percent, distance } = result;
  setCandleText(dates, earlier.date + " → " + later.date);
  move.className = toneFromNet(change);
  setCandleText(move, formatSignedPrice(change) + " (" + formatSignedPercent(percent) + ")");
  const adjusted = data.corporateActions?.adjusted ? "還原收盤" : "圖上收盤";
  setCandleText(basis, adjusted + " " + formatTechnicalValue(earlier.close) + " → " + formatTechnicalValue(later.close)
    + " · 相隔 " + distance + " 根");
}

candleCompare.addEventListener("click", () => {
  if (candleWorkspace.anchor !== null) return clearCandleComparison();
  if (!candleWorkspace.geometry || candleWorkspace.index < 0) return;
  candleWorkspace.anchor = candleWorkspace.index;
  candleCompare.setAttribute("aria-pressed", "true");
  candleCompare.textContent = "取消";
  candleCompare.title = "取消兩點比較";
  renderCandleComparison();
});

function resetCandleWorkspace() {
  clearCandleComparison();
  candleWorkspace.data = candleWorkspace.geometry = null;
  candleWorkspace.index = -1;
  candleTools.hidden = priceCursor.hidden = macdCursor.hidden = macdReadout.hidden = true;
  for (const cell of candleReadout.children) if (cell.textContent) cell.textContent = "";
  for (const cell of macdReadout.children) setCandleText(cell, "");
}

function inspectCandle(index, force = false) {
  const { data, geometry: g } = candleWorkspace;
  if (!g || data !== technicalState.data || technicalState.loading) return;
  const i = Math.max(g.viewStart, Math.min(g.viewEnd, index));
  if (!force && i === candleWorkspace.index) return;
  candleWorkspace.index = i;
  const c = data.candles[i];
  const values = [c.date, "開 " + formatTechnicalValue(c.open), "高 " + formatTechnicalValue(c.high),
    "低 " + formatTechnicalValue(c.low), "收 " + formatTechnicalValue(c.close), "量 " + formatTechnicalValue(c.volumeLots, 0) + " 張"];
  values.forEach((text, n) => {
    const cell = candleReadout.children[n];
    if (cell.textContent !== text) cell.textContent = text;
  });
  candleReadout.children[4].className = toneFromNet(c.close - c.open);
  // 選取的收盤對前一根，與 K 棒實體的開收方向分開標示。資料取自同一份歷史圖。
  const base = positivePriceOrNull(data.candles[i - 1]?.close);
  const change = !data.corporateActions?.alert && base && positivePriceOrNull(c.close)
    ? (c.close / base - 1) * 100 : null;
  const changeCell = document.getElementById("candleChange");
  setCandleText(changeCell, "較前 " + formatSignedPercent(change));
  changeCell.className = toneFromNet(change);
  candleReadout.classList.toggle("is-history", i !== g.viewEnd);
  for (const button of el.technicalChartMarkers.querySelectorAll("[data-inline-ma]")) {
    const key = button.dataset.inlineMa;
    const reading = formatTechnicalValue(key === "MA5" ? c.maShort : c.maMid);
    button.dataset.reading = reading;
    button.title = key + " " + reading + (button.getAttribute("aria-pressed") === "true" ? "，點選隱藏" : "，點選顯示");
  }
  const macdValues = [c.date, "DIF " + formatTechnicalValue(c.macd?.dif, 4),
    "DEA " + formatTechnicalValue(c.macd?.dea, 4), "OSC " + formatTechnicalValue(c.macd?.histogram, 4)];
  macdValues.forEach((value, n) => {
    const cell = macdReadout.children[n];
    const text = n === 3 ? value : value + " · ";
    if (cell.textContent !== text) cell.textContent = text;
  });
  macdReadout.lastElementChild.className = toneFromNet(c.macd?.histogram);
  for (const button of candleTools.querySelectorAll("[data-candle-step]")) {
    button.setAttribute("aria-disabled", String(button.dataset.candleStep === "-1" ? i === g.viewStart : i === g.viewEnd));
  }
  const x = g.indexToX(i);
  const y = g.priceToY(c.close);
  priceCursor.hidden = false;
  macdCursor.hidden = ![c.macd?.dif, c.macd?.dea, c.macd?.histogram].some(Number.isFinite);
  priceCursor.style.left = macdCursor.style.left = x + "px";
  priceCursor.style.top = g.top + "px";
  priceCursor.style.height = (g.lineBottom - g.top) + "px";
  priceCursor.style.setProperty("--close-y", (y - g.top) + "px");
  priceCursor.style.setProperty("--line-left", (g.left - x) + "px");
  priceCursor.style.setProperty("--line-width", (g.plotRight - g.left) + "px");
  renderCandleComparison();
}

function drawWorkspace(data) {
  if (!data?.candles?.length || technicalState.loading || technicalState.error) {
    resetCandleWorkspace();
    drawTechnicalChart(null);
    drawTechnicalMacdChart(null);
    return null;
  }
  const count = Number(candleRange.value) || data.candles.length;
  const viewStart = Math.max(0, data.candles.length - count);
  const previous = candleWorkspace.data === data ? candleWorkspace.index : -1;
  if (candleWorkspace.anchor !== null && (previous < 0 || candleWorkspace.anchor < viewStart)) clearCandleComparison();
  candleTools.hidden = macdReadout.hidden = false;
  const geometry = drawTechnicalChart(data, { viewStart, hiddenLines: candleWorkspace.hiddenLines });
  drawTechnicalMacdChart(data, viewStart);
  candleWorkspace.data = data;
  candleWorkspace.geometry = geometry;
  if (geometry) inspectCandle(previous < viewStart ? geometry.viewEnd : previous, true);
  return geometry;
}

function moveCandle(step) {
  const g = candleWorkspace.geometry;
  if (!g) return;
  inspectCandle(step === "latest" ? g.viewEnd : step === "first" ? g.viewStart : candleWorkspace.index + Number(step));
}
candleRange.addEventListener("change", () => drawWorkspace(technicalState.data));
candleTools.addEventListener("click", event => {
  const button = event.target.closest("[data-candle-step]");
  if (button) moveCandle(button.dataset.candleStep);
});
el.technicalChartMarkers.addEventListener("click", event => {
  const button = event.target.closest("[data-inline-ma]");
  if (!button) return;
  const key = button.dataset.inlineMa;
  const hidden = candleWorkspace.hiddenLines;
  if (hidden.has(key)) hidden.delete(key);
  else hidden.add(key);
  button.setAttribute("aria-pressed", String(!hidden.has(key)));
  drawWorkspace(technicalState.data);
});
function handleCandleKey(event) {
  const step = { ArrowLeft: -1, ArrowRight: 1, Home: "first", End: "latest" }[event.key];
  if (!step) return;
  event.preventDefault();
  moveCandle(step);
}
el.technicalChart.addEventListener("keydown", handleCandleKey);
candleCompare.addEventListener("keydown", handleCandleKey);
for (const plot of [el.technicalChart, el.technicalMacdChart]) {
  let touch = null;
  let dragged = false;
  plot.addEventListener("pointerdown", event => {
    dragged = false;
    touch = event.pointerType === "touch" && event.isPrimary ? event : null;
  });
  plot.addEventListener("pointercancel", () => { touch = null; });
  plot.addEventListener("pointerup", () => { touch = null; });
  if (plot === el.technicalChart) plot.addEventListener("click", event => {
    if (!dragged || !event.detail) openTechnicalZoom(event);
  });
  plot.addEventListener("pointermove", event => {
    const g = candleWorkspace.geometry;
    if (!g) return;
    if (event.pointerType === "touch") {
      if (!touch || touch.pointerId !== event.pointerId) return;
      const dx = Math.abs(event.clientX - touch.clientX);
      if (!dragged && (dx < 7 || dx < Math.abs(event.clientY - touch.clientY))) return;
      dragged = true;
    }
    const x = event.clientX - plot.getBoundingClientRect().left;
    if (x >= g.left - 5 && x <= g.plotRight) inspectCandle(g.indexFromX(x));
  });
}

function renderTechnicalAnalysis() {
  if (!el.technicalSummary) return;
  // 使用者改過輸入內容（還沒按分析）時不要回寫，否則自動刷新會吃掉打到一半的字。
  if (el.technicalCode && document.activeElement !== el.technicalCode && !technicalInputDirty) {
    el.technicalCode.value = state.technicalCode;
  }
  updateTechnicalPeriodButtons();
  syncTechnicalWatch();
  // 公司概況獨立於技術分析的成敗：就算官方 K 線不足也要照常顯示產業別與簡介。
  renderCompanyProfile();
  // 基本面區塊也獨立於 K 線成敗（月營收/EPS/估值/除權息，per-code lazy load）。
  renderFundamentalsPanel();
  // 這檔的處置/注意狀態小標記（資料來自 /api/technical-analysis 回傳的 surveillance）。
  renderTechnicalSurveillance();

  const data = technicalState.data;
  const periodLabel = formatTechnicalPeriod(state.technicalPeriod);
  if (technicalState.loading || technicalState.error || !data?.candles?.length) {
    resetCandleWorkspace();
    el.technicalTitle.textContent = [state.technicalCode, periodLabel].filter(Boolean).join(" ");
    el.technicalSubtitle.textContent = "";
    el.technicalBadge.textContent = technicalState.loading ? "分析中" : "等待分析";
    el.technicalBadge.className = "";
  }
  if (technicalState.loading) {
    el.technicalStatus.hidden = false;
    el.technicalStatus.textContent = `${state.technicalCode} ${periodLabel} 分析中，正在抓官方歷史 K 線。`;
    el.technicalStatus.className = "technical-status";
    el.technicalSummary.innerHTML = renderTechnicalLoading();
    el.technicalDetailGrid.innerHTML = "";
    renderTechnicalChartMarkers(null);
    drawTechnicalChart(null);
    drawTechnicalMacdChart(null);
    // 2026-09-09（CUA-08）：#technicalOhlc 只在 drawTechnicalChart 走到 renderChartOhlc 時才清，canvas 沒尺寸
    // （面板隱藏、尚未布局）時舊週期的整張 OHLC 表會留著，表頭還預設標日K。這裡不依賴 canvas 直接清並標新週期載入中。
    renderChartOhlc(el.technicalChart, { code: state.technicalCode, period: state.technicalPeriod }, [], { note: "載入中" });
    return;
  }
  if (technicalState.error) {
    el.technicalStatus.hidden = false;
    el.technicalStatus.textContent = technicalState.error;
    el.technicalStatus.className = "technical-status is-error";
    el.technicalSummary.innerHTML = renderTechnicalEmpty("查不到可用的技術分析資料", "請確認股票代號，或稍後再重抓官方資料。");
    el.technicalDetailGrid.innerHTML = "";
    renderTechnicalChartMarkers(null);
    drawTechnicalChart(null);
    drawTechnicalMacdChart(null);
    return;
  }
  if (!data?.candles?.length) {
    el.technicalStatus.hidden = false;
    el.technicalStatus.textContent = "輸入股票代號後，系統會用官方歷史資料計算技術分析。";
    el.technicalStatus.className = "technical-status";
    el.technicalSummary.innerHTML = renderTechnicalEmpty("尚未分析", "輸入股票代號後按分析，或點選日K / 週K / 月K。");
    el.technicalDetailGrid.innerHTML = "";
    renderTechnicalChartMarkers(null);
    drawTechnicalChart(null);
    drawTechnicalMacdChart(null);
    return;
  }

  const last = data.candles.at(-1);
  const macd = last?.macd || {};
  const signals = data.signals || {};
  const closeLabel = technicalBarLabel(last);
  // 官方公司行動欄位不齊時後端會把型態結論整組停掉。這裡必須跟著改寫文案——
  // 沿用「尚未同時滿足突破、量能、MACD 與均線條件」會把「沒評估」講成「評估過但沒過」。
  const suppressed = Boolean(signals.suppressed);
  // 「今天剛穿過」（breakout/breakdown）與「已經站在線的哪一側」（aboveResistance/belowSupport）
  // 是兩件事。只講事件的話，價格早就站上壓力線之後，畫面會同時顯示「壓力 3669.71」與
  // 「沒有明確突破」——使用者看到收盤 3750 高於壓力 3670，那句話等於在騙他。
  // 實例：2454 聯發科 2026-07-24。
  const trendState = suppressed
    ? "暫不判讀"
    : signals.breakout ? "突破壓力線"
      : signals.breakdown ? "跌破支撐線"
        : signals.aboveResistance ? "壓力線上方"
          : signals.belowSupport ? "支撐線下方"
            : "區間觀察";
  const badge = suppressed ? "暫不判讀" : signals.longWatch ? "做多觀察" : signals.risks?.length ? "風險提醒" : "技術觀察";
  const badgeClass = suppressed ? "is-neutral" : signals.longWatch ? "is-positive" : signals.risks?.length ? "is-risk" : "is-neutral";
  // 還原權息提示：純官方還原只放進下方明細（台股年年配息，天天掛警示等於沒警示）；
  // 只有估算還原或官方欄位不齊才升級成上方的醒目提示。
  const caNotes = data.corporateActions?.notes || [];
  if (data.corporateActions?.alert && caNotes.length) {
    el.technicalStatus.hidden = false;
    el.technicalStatus.className = "technical-status";
    el.technicalStatus.textContent = caNotes.join(" ");
  } else {
    el.technicalStatus.hidden = true;
    el.technicalStatus.className = "technical-status";
    el.technicalStatus.textContent = "";
  }
  el.technicalTitle.textContent = `${data.code} ${data.name} ${periodLabel}`;
  el.technicalSubtitle.textContent = `${closeLabel} ${formatTechnicalValue(last.close)} / MACD OSC ${formatTechnicalValue(macd.histogram, 4)} / ${trendState}`;
  el.technicalBadge.textContent = badge;
  el.technicalBadge.className = badgeClass;
  el.technicalSummary.innerHTML = `
    <article class="technical-score-card ${badgeClass}">
      <span>目前狀態</span>
      <strong>${badge}</strong>
      <p>${suppressed ? "官方公司行動的公式欄位未齊備，這段歷史價格沒有正確還原，暫不提供型態結論。" : signals.longWatch ? "符合做多觀察條件，但不是買賣建議。" : signals.risks?.length ? "出現風險條件，先降低解讀強度。" : "尚未同時滿足突破、量能、MACD 與均線條件。"}</p>
    </article>
    <article>
      <span>趨勢線</span>
      <strong>${trendState}</strong>
      <p>${suppressed ? "還原基礎不完整，不判斷突破或跌破。"
        : signals.breakout ? "收盤價突破近期壓力線。"
          : signals.breakdown ? "收盤價跌破上升支撐線。"
            : signals.aboveResistance ? "收盤價已在壓力線上方，但不是今天才突破的。"
              : signals.belowSupport ? "收盤價已在支撐線下方，但不是今天才跌破的。"
                : "目前沒有明確突破或跌破。"}</p>
    </article>
    <article>
      <span>MACD</span>
      <strong>${formatTechnicalValue(macd.histogram, 4)}</strong>
      <p>DIF ${formatTechnicalValue(macd.dif, 4)} / DEA ${formatTechnicalValue(macd.dea, 4)}</p>
    </article>
    <article>
      <span>量能</span>
      <strong>${formatTechnicalValue(last.volumeLots, 0)} 張</strong>
      <p>${suppressed ? "還原基礎不完整，暫不做量能判定。" : signals.checks?.volumeAbove20 ? "大於近 20 根平均量。" : "尚未高於近 20 根平均量。"}</p>
    </article>
  `;
  if (!suppressed && !signals.risks?.length) {
    const expanded = el.technicalSummary.classList.contains("show-notes");
    el.technicalSummary.insertAdjacentHTML("beforeend", `<button type="button" data-summary-notes aria-expanded="${expanded}">${expanded ? "收合" : "說明"}</button>`);
  }
  el.technicalDetailGrid.innerHTML = renderTechnicalDetails(data);
  renderTechnicalChartMarkers(data);
  const drawToken = technicalState.requestId;
  requestAnimationFrame(() => {
    // 2026-09-09（CUA-08 第四處外漏）：這個閉包抓的是排程當下的 payload。切週期時 click 先 render()（舊資料）
    // 再啟動載入，下一幀這裡會把舊週期 K 線畫回剛清空的圖——正是「週K 分析中」配舊指標的現場。
    if (technicalState.loading || technicalState.requestId !== drawToken || technicalState.data !== data) return;
    // canvas 尚無尺寸（隱藏分頁、尚未布局）時 drawTechnicalChart 回 null、不會更新 OHLC 表；
    // 不能讓表頭停在上一步的「載入中」，明說等圖表布局後再重繪（複審 N4）。
    const drawn = drawWorkspace(data);
    if (drawn === null) renderChartOhlc(el.technicalChart, data, [], { note: "圖表尚未布局，重繪後更新" });
  });
}

function projectTrendLinePrice(line, index) {
  if (!line || !Number.isFinite(line.slope) || !Number.isFinite(line.intercept)) return null;
  const value = line.slope * index + line.intercept;
  return Number.isFinite(value) ? value : null;
}

function renderTechnicalChartMarkers(data) {
  if (!el.technicalChartMarkers) return;
  if (!data?.candles?.length) {
    el.technicalChartMarkers.hidden = true;
    el.technicalChartMarkers.innerHTML = "";
    return;
  }

  const candles = data.candles;
  const lastIndex = candles.length - 1;
  const resistance = projectTrendLinePrice(data.trendLines?.resistance, lastIndex);
  const support = projectTrendLinePrice(data.trendLines?.support, lastIndex);

  // 關鍵價位：只留壓力 / 支撐 / 回撤；收盤已在卡片副標顯示，不重複。
  const priceMarkers = [];
  if (Number.isFinite(resistance)) priceMarkers.push({ label: "壓力", value: formatTechnicalValue(resistance), tone: "resistance" });
  if (Number.isFinite(support)) priceMarkers.push({ label: "支撐", value: formatTechnicalValue(support), tone: "support" });
  if (data.fibonacci?.active) {
    data.fibonacci.levels.forEach((level) => {
      priceMarkers.push({
        label: `回撤 ${level.ratio}`,
        value: formatTechnicalValue(level.price),
        tone: level.near ? "fib-near" : "fib",
      });
    });
  }

  // 線條圖例：精簡成「色點＋短名」。條件狀態（走勢/MA/MACD/量能）已在 K 線下方的摘要卡呈現，這裡不再重複。
  const legendMarkers = [
    { value: "MA5", tone: "ma-short" },
    { value: "MA20", tone: "ma-mid" },
    { value: "DIF", tone: "macd-dif" },
    { value: "DEA", tone: "macd-dea" },
    { value: "量·OSC", tone: "volume" },
  ];

  const renderPriceMarker = (marker) => `
    <span class="technical-chart-marker is-${marker.tone}">
      <em>${escapeHtml(marker.label)}</em>
      <strong>${escapeHtml(marker.value)}</strong>
    </span>
  `;
  const renderLegendMarker = (marker) => marker.value.startsWith("MA")
    ? `<button type="button" data-inline-ma="${marker.value}" aria-pressed="${!candleWorkspace.hiddenLines.has(marker.value)}" aria-label="主圖 ${marker.value}" class="technical-chart-marker is-${marker.tone} is-legend"><strong>${marker.value}</strong></button>`
    : `
    <span class="technical-chart-marker is-${marker.tone} is-legend">
      <strong>${escapeHtml(marker.value)}</strong>
    </span>
  `;

  const priceHtml = priceMarkers.map(renderPriceMarker).join("");
  const legendHtml = legendMarkers.map(renderLegendMarker).join("");
  const divider = priceHtml ? `<span class="technical-marker-divider" aria-hidden="true"></span>` : "";

  el.technicalChartMarkers.hidden = false;
  el.technicalChartMarkers.innerHTML = `${priceHtml}${divider}${legendHtml}`;
}

function renderTechnicalLoading() {
  return `
    <article class="technical-score-card">
      <span>分析中</span>
      <strong>讀取官方 K 線</strong>
      <p>正在計算 MA、MACD、swing high/low、趨勢線與費波回撤。</p>
    </article>
  `;
}

function renderTechnicalEmpty(title, text) {
  return `
    <article class="technical-score-card">
      <span>技術分析</span>
      <strong>${escapeHtml(title)}</strong>
      <p>${escapeHtml(text)}</p>
    </article>
  `;
}

// 還原權息明細：圖上的歷史價格已經不是當時的實際成交價，這件事一定要講。
// 用詞受規格約束——只有官方公告可以講「除權息」，跳空推測一律是「疑似／估算」。
function renderTechnicalCorporateActions(data) {
  const info = data.corporateActions;
  if (!info) return "";
  const monthDay = (compact) => `${String(compact).slice(4, 6)}/${String(compact).slice(6, 8)}`;
  // exchange-* 是交易所自己算出來的參考價（比我們套公式更可信），official 是官方公告＋公式，
  // 其餘都是跳空推測，一律講「估算」。
  const sourceLabel = (source) => (source === "exchange-result" || source === "exchange-quote"
    ? "交易所"
    : source === "official" ? "官方公告" : "估算");
  const eventList = info.events?.length
    ? info.events.map((event) => `<span>${escapeHtml(monthDay(event.date))}：×${escapeHtml(String(event.ratio ?? "--"))}（${escapeHtml(sourceLabel(event.source))}）</span>`).join("")
    // 「沒有偵測到」不等於「沒有發生」。偵測涵蓋除權息（官方參考價／公告公式）與 >10.5% 的
    // 跳空推測；幅度小於這個門檻的減資不會被發現，圖上會維持原始跳空。這是資料源的限制
    // （目前連接的來源未涵蓋減資／面額變更），寫成「沒有公司行動」會是過度宣稱。
    : '<span title="偵測範圍：官方除權息參考價與公告公式，加上超過 10.5% 的跳空推估。目前連接的來源未涵蓋減資，幅度小於 10.5% 時可能偵測不到，圖上會保留原始跳空。">'
      + "這段區間沒有偵測到公司行動，圖上就是原始成交價。</span>";
  const notes = (info.notes || []).map((note) => `<p>${escapeHtml(note)}</p>`).join("");
  return `
    <article>
      <h3>還原權息</h3>
      <div class="technical-level-list">${eventList}</div>
      ${notes}
    </article>
  `;
}

function renderTechnicalDetails(data) {
  const signals = data.signals || {};
  const fib = data.fibonacci || {};
  const suppressed = Boolean(signals.suppressed);
  const signalTags = signals.signals?.length ? signals.signals : ["尚未出現明確突破訊號"];
  const riskTags = signals.risks?.length ? signals.risks : ["目前沒有觸發風險條件"];
  const fibLevels = fib.active
    ? fib.levels.map((level) => `<span>${level.ratio}：${formatTechnicalValue(level.price)}${level.near ? " / 回測觀察區" : ""}</span>`).join("")
    : `<span>${suppressed ? "還原基礎不完整，暫不繪製費波回撤。" : "尚未偵測到突破，暫不繪製費波回撤。"}</span>`;
  const support = data.trendLines?.support;
  const resistance = data.trendLines?.resistance;
  // 停判期間四個條件全是未評估，不能畫成「評估過但沒過」的灰勾。
  const checksBlock = suppressed
    ? `<p>官方公司行動的公式欄位未齊備，四項條件都沒有評估。</p>`
    : `
      <div class="technical-checks">
        <span class="${signals.checks?.closeAboveResistance ? "is-pass" : ""}">突破壓力線</span>
        <span class="${signals.checks?.macdOk ? "is-pass" : ""}">MACD 轉強</span>
        <span class="${signals.checks?.volumeAbove20 ? "is-pass" : ""}">量大於 20 均量</span>
        <span class="${signals.checks?.aboveMovingAverages ? "is-pass" : ""}">站上 MA5 / MA20</span>
      </div>
    `;
  const signalBlock = suppressed
    ? `<div class="technical-chip-list"><span>暫不判讀突破與風險</span></div>`
    : `
      <div class="technical-chip-list">${signalTags.map((item) => `<span>${escapeHtml(item)}</span>`).join("")}</div>
      <div class="technical-chip-list is-risk">${riskTags.map((item) => `<span>${escapeHtml(item)}</span>`).join("")}</div>
    `;
  return `
    <article>
      <h3>做多觀察條件</h3>
      ${checksBlock}
    </article>
    <article>
      <h3>突破與風險</h3>
      ${signalBlock}
    </article>
    ${renderTechnicalCorporateActions(data)}
    <article>
      <h3>費波回撤</h3>
      <div class="technical-level-list">${fibLevels}</div>
    </article>
    <article>
      <h3>趨勢線依據</h3>
      <p>支撐線：${support ? `${support.points[0].date} ${formatTechnicalValue(support.points[0].price)} → ${support.points[1].date} ${formatTechnicalValue(support.points[1].price)}` : "高低點不足"}</p>
      <p>壓力線：${resistance ? `${resistance.points[0].date} ${formatTechnicalValue(resistance.points[0].price)} → ${resistance.points[1].date} ${formatTechnicalValue(resistance.points[1].price)}` : "高低點不足"}</p>
    </article>
  `;
}

function drawTechnicalCanvasLegend(context, items, x, y, maxX) {
  let cursorX = x;
  let cursorY = y;
  context.save();
  context.font = "700 13px 'Stock1 Plex Mono', IBM Plex Mono, Microsoft JhengHei, sans-serif";
  context.textBaseline = "middle";
  items.forEach((item) => {
    const textWidth = Math.ceil(context.measureText(item.label).width);
    const itemWidth = textWidth + 38;
    if (cursorX > x && cursorX + itemWidth > maxX) {
      cursorX = x;
      cursorY += 18;
    }
    context.strokeStyle = item.color;
    context.lineWidth = item.width || 3;
    context.lineCap = "round";
    if (item.dash) context.setLineDash(item.dash);
    context.beginPath();
    context.moveTo(cursorX, cursorY);
    context.lineTo(cursorX + 22, cursorY);
    context.stroke();
    context.setLineDash([]);
    context.fillStyle = "#cfe0ef";
    context.fillText(item.label, cursorX + 29, cursorY + 0.5);
    cursorX += itemWidth;
  });
  context.restore();
  return cursorY;
}

// 價格軸「漂亮刻度」：1-2-2.5-5×10^n 步進，刻度值都是整齊數（150/200/250…），
// 取代舊的「範圍÷4」等分（會出現 342.1/277.8 這種難讀的數字）。
function niceTicks(min, max, targetCount = 5) {
  const range = max - min;
  if (!Number.isFinite(range) || range <= 0) return [];
  const rough = range / Math.max(1, targetCount);
  const pow = Math.pow(10, Math.floor(Math.log10(rough)));
  // Heckbert 式就近取整：挑「最接近」的漂亮步進，而不是第一個 ≥ 的（那會偏粗、格線太少）。
  const fraction = rough / pow;
  const step = pow * (fraction < 1.5 ? 1 : fraction < 2.25 ? 2 : fraction < 3.5 ? 2.5 : fraction < 7 ? 5 : 10);
  const ticks = [];
  for (let value = Math.ceil(min / step) * step; value <= max + step * 1e-9; value += step) {
    ticks.push(Math.round(value * 1000) / 1000); // 消掉 2.5 步進的浮點殘渣
  }
  return ticks;
}

// 日期軸刻度：優先打在「月界」（跨年帶年份），比等距取樣好讀——
// 視窗很寬時抽稀成季界/年界；縮到不足兩個月界時回傳 null（呼叫端退回逐根取樣）。
function buildDateTicks(visible) {
  const dateOf = (i) => String(visible[i]?.date || "");
  const bounds = [];
  for (let i = 1; i < visible.length; i += 1) {
    if (dateOf(i) && dateOf(i - 1).slice(0, 7) !== dateOf(i).slice(0, 7)) bounds.push(i);
  }
  if (bounds.length < 2) return null;
  let list = bounds;
  if (bounds.length > 18) {
    const yearly = bounds.filter((i) => dateOf(i).slice(5, 7) === "01");
    if (yearly.length >= 2) {
      return yearly.map((i) => ({ i, label: `${dateOf(i).slice(0, 4)}年` }));
    }
  }
  if (list.length > 9) {
    const quarterly = list.filter((i) => ["01", "04", "07", "10"].includes(dateOf(i).slice(5, 7)));
    list = quarterly.length >= 2 ? quarterly : list.filter((_, idx) => idx % 2 === 0);
  }
  return list.map((i, idx) => {
    const d = dateOf(i);
    const month = Number(d.slice(5, 7));
    // 第一個刻度與每年 1 月帶上年份，一眼定位「現在看的是哪一年」。
    const label = idx === 0 || month === 1 ? `${d.slice(0, 4)}/${month}月` : `${month}月`;
    return { i, label };
  });
}

function renderChartOhlc(canvas,data,visible,{ note="" }={}) {
  const target=document.getElementById(canvas===el.technicalChart?'technicalOhlc':canvas===el.zoomChartCanvas?'zoomOhlc':'');if(!target)return;
  const values=visible.map(candle=>`<tr><th scope="row">${escapeHtml(String(candle.date).replace(/^(\d{4})(\d{2})(\d{2})$/,'$1/$2/$3').replaceAll('-','/'))}</th>${['open','high','low','close'].map(key=>`<td>${escapeHtml(String(finiteNumberOrNull(candle[key]) ?? '--'))}</td>`).join('')}</tr>`).join('');
  const open=target.open, focus=target.querySelector('summary')===document.activeElement?'summary':target.querySelector('.ohlc-scroller')===document.activeElement?'.ohlc-scroller':null;
  const region=target.querySelector('.ohlc-scroller'), scrollTop=region?.scrollTop || 0, scrollLeft=region?.scrollLeft || 0;
  const html=`<summary>讀取本圖日期與 OHLC 資料</summary><p>${escapeHtml(data?.code || '')} ${escapeHtml(formatTechnicalPeriod(data?.period || 'day'))}${note?`（${escapeHtml(note)}）`:''} · 與當下 K 線相同的座標與可見範圍。已還原／估算與缺漏依圖表原資料；不是歷史實際成交价。</p><div class="ohlc-scroller" tabindex="0" role="region" aria-label="本圖 OHLC 資料，可水平捲動"><table><caption>當下可見 ${visible.length} 根 K 線</caption><thead><tr><th scope="col">日期</th><th scope="col">開</th><th scope="col">高</th><th scope="col">低</th><th scope="col">收</th></tr></thead><tbody>${values}</tbody></table></div>`;
  if(target._ohlcHtml===html)return;target._ohlcHtml=html;target.innerHTML=html;target.open=open;
  const updated=target.querySelector('.ohlc-scroller');updated.scrollTop=scrollTop;updated.scrollLeft=scrollLeft;if(focus)target.querySelector(focus)?.focus({preventScroll:true});
}

// 價、量與獨立 MACD 副圖共用 X 軸。保留左側標價及觸控起點，窄版把空間還給 K 棒。
function technicalPlotLayout(width, height, enlarged) {
  const graphite = document.documentElement.dataset.theme === "graphite";
  const compact = graphite && width < 520;
  const uiScale = !enlarged ? 1 : graphite
    ? Math.max(1, Math.min(1.8, width / 760, height / 440))
    : Math.max(1.35, Math.min(2.1, width / 720));
  const left = enlarged ? Math.round((graphite ? 48 : 40) * uiScale) : 58;
  const right = graphite ? Math.round((compact ? 84 : 104) * uiScale)
    : enlarged ? Math.round(90 * uiScale) : width >= 520 ? 128 : 116;
  const plotRight = width - right;
  const candleRight = plotRight - (compact ? 7 : 12);
  const labelX = plotRight + (graphite ? 8 : enlarged ? Math.round(8 * uiScale) : 13);
  const chartWidth = Math.max(1, candleRight - left);
  return { graphite, uiScale, left, right, plotRight, candleRight, labelX, chartWidth };
}

function drawTechnicalChart(data, options = {}) {
  const canvas = options.canvas || el.technicalChart;
  if (!canvas) return null;
  const metrics = prepareCanvas(canvas);
  if (!metrics) return null;
  const { context, width, height } = metrics;
  const palette = chartPalette();
  context.clearRect(0, 0, width, height);
  context.fillStyle = palette.background || TECHNICAL_CHART_BG;
  context.fillRect(0, 0, width, height);

  if (!data?.candles?.length) {
    // 載入中由 resize／rAF 觸發的重繪不能把「代號 週期（載入中）」表頭洗成預設的日K（CUA-08 複審 S2）。
    if (canvas === el.technicalChart && technicalState.loading) renderChartOhlc(canvas, { code: state.technicalCode, period: state.technicalPeriod }, [], { note: "載入中" });
    else renderChartOhlc(canvas,null,[]);
    context.fillStyle = "#b8cadc";
    context.font = "700 18px Microsoft JhengHei, sans-serif";
    context.textAlign = "center";
    context.fillText("等待技術分析資料", width / 2, height / 2);
    return null;
  }

  const candles = data.candles;
  // 放大檢視時整體 UI 元素（座標字、價格標籤、留白）依畫布寬度等比放大，讓關鍵數字看得舒服。
  const { graphite, uiScale, left, right, plotRight, candleRight, labelX, chartWidth } =
    technicalPlotLayout(width, height, options.enlarged);
  const fontPx = (px) => Math.round(px * uiScale);
  // 放大時不在畫布上畫標題／圖例（改由彈窗 header 顯示），頂部留白可縮小。
  const shortZoom = graphite && options.enlarged && height < 320;
  const top = shortZoom ? 9 : options.enlarged ? Math.round(22 * uiScale) : 16;
  // 放大時在底部多保留一塊 MACD 副圖；內嵌小圖維持原本價＋量比例（MACD 走另一張 canvas）。
  const showMacd = !!options.enlarged;
  const priceBottom = Math.round(height * (shortZoom ? 0.51 : showMacd ? 0.56 : 0.76));
  const volumeTop = priceBottom + (showMacd ? Math.round(8 * uiScale) : 16);
  const volumeBottom = showMacd ? Math.round(height * (shortZoom ? 0.65 : 0.68)) : (height - 32);
  const macdTop = showMacd ? Math.round(height * (shortZoom ? 0.68 : 0.73)) : 0;
  const macdBottom = showMacd ? (height - Math.round(26 * uiScale)) : 0;
  const lineBottom = showMacd ? macdBottom : volumeBottom;
  // 可視視窗（縮放／平移）：預設整段；放大檢視可傳入 viewStart/viewEnd 只畫一段。
  const total = candles.length;
  const viewStart = Number.isInteger(options.viewStart) ? Math.max(0, Math.min(options.viewStart, total - 1)) : 0;
  const viewEnd = Number.isInteger(options.viewEnd) ? Math.max(viewStart, Math.min(options.viewEnd, total - 1)) : total - 1;
  const isFullView = viewStart === 0 && viewEnd === total - 1;
  const visible = candles.slice(viewStart, viewEnd + 1);
  renderChartOhlc(canvas,data,visible);
  const visN = Math.max(1, visible.length);
  const step = chartWidth / Math.max(1, visN - 1);
  const candleWidth = Math.max(options.enlarged && !graphite ? 3 : 1, Math.min(options.enlarged ? 16 : 9, step * 0.68));
  const fibPrices = (data.fibonacci?.levels || []).map((level) => level.price).filter(Number.isFinite);
  const priceValues = visible.flatMap((candle) => [candle.high, candle.low,
    graphite && options.hiddenLines?.has("MA5") ? null : candle.maShort,
    graphite && options.hiddenLines?.has("MA20") ? null : candle.maMid]).filter(Number.isFinite);
  // 整段檢視才把壓力/支撐/回撤價位納入範圍；放大某一段時只看該段 K 棒的高低，K 棒才會填滿畫面。
  if (isFullView) priceValues.push(...fibPrices);
  const min = Math.min(...priceValues) * 0.985;
  const max = Math.max(...priceValues) * 1.015;
  const range = max - min || 1;
  const priceToY = (price) => priceBottom - ((price - min) / range) * (priceBottom - top);
  const lx = (i) => left + i * step; // 可視範圍內的本地索引 → x（畫圖用）
  const indexToX = (index) => left + (index - viewStart) * step; // 絕對索引 → x（趨勢線／游標用）

  // 價格軸：1-2-5 漂亮刻度（150/200/250…），格線與標籤同一組；面板頂/底再補一條框線。
  context.strokeStyle = "rgba(255,255,255,0.08)";
  context.lineWidth = 1;
  for (const frameY of [top, priceBottom]) {
    context.beginPath();
    context.moveTo(left, frameY);
    context.lineTo(width - right, frameY);
    context.stroke();
  }
  drawTechnicalLabelLane(context, plotRight, top, priceBottom, width);
  context.fillStyle = palette.axis;
  context.font = `700 ${fontPx(graphite ? 12 : 11)}px 'Stock1 Plex Mono', IBM Plex Mono, monospace`;
  context.textAlign = "right";
  const tickCount = graphite ? clampChartValue(Math.floor((priceBottom - top) / fontPx(45)), 2, 7) : 5;
  for (const tickPrice of niceTicks(min, max, tickCount)) {
    const gridY = priceToY(tickPrice);
    context.strokeStyle = "rgba(255,255,255,0.08)";
    context.beginPath();
    context.moveTo(left, gridY);
    context.lineTo(width - right, gridY);
    context.stroke();
    // 貼著面板頂/底的標籤跳過：頂部避免壓到讀數，底部避免撞「Volume」窗格標籤。
    if (gridY < top + fontPx(10) || gridY > priceBottom - fontPx(10)) continue;
    if (graphite) context.fillText(formatTechnicalValue(tickPrice, 3), left - 8, gridY + fontPx(4), left - 10);
    else context.fillText(formatNumber(tickPrice), left - 8, gridY + fontPx(4));
  }
  // 縮小日期範圍時，趨勢線可能起於視窗外。
  const clipPrice = graphite || !isFullView;
  if (clipPrice) {
    context.save();
    context.beginPath();
    context.rect(left - candleWidth, top - 2, (plotRight - left) + candleWidth, (priceBottom - top) + 4);
    context.clip();
  }

  const lastIndex = graphite ? viewEnd : candles.length - 1;
  const trendLane = { labelX, plotRight, top, bottom: priceBottom, compact: true, showTick: false, graphite };
  drawTechnicalTrendLine(context, data.trendLines?.support, indexToX, priceToY, lastIndex + 1, "#4ce6d4", "支撐", trendLane);
  drawTechnicalTrendLine(context, data.trendLines?.resistance, indexToX, priceToY, lastIndex + 1, "#ff8093", "壓力", trendLane);
  drawTechnicalFibonacci(context, data.fibonacci, left, plotRight, priceToY, { labelX, plotRight, top, bottom: priceBottom, compact: true, showTicks: false });

  if (!options.hiddenLines?.has("MA5")) drawTechnicalSeries(context, visible.map((item) => item.maShort), lx, priceToY, palette.ma5, 1.7);
  if (!options.hiddenLines?.has("MA20")) drawTechnicalSeries(context, visible.map((item) => item.maMid), lx, priceToY, palette.ma20, 1.7);

  visible.forEach((candle, i) => {
    const x = lx(i);
    const yOpen = priceToY(candle.open);
    const yClose = priceToY(candle.close);
    const yHigh = priceToY(candle.high);
    const yLow = priceToY(candle.low);
    const up = candle.close >= candle.open;
    context.strokeStyle = up ? palette.wickUp : palette.down;
    context.fillStyle = up ? palette.bodyUp : palette.bodyDown;
    context.lineWidth = 1;
    context.beginPath();
    context.moveTo(x, yHigh);
    context.lineTo(x, yLow);
    context.stroke();
    drawCandleBody(context, up, x - candleWidth / 2, Math.min(yOpen, yClose), candleWidth, Math.max(2, Math.abs(yClose - yOpen)), palette.background || TECHNICAL_CHART_BG);
  });

  if (clipPrice) context.restore();

  const peakVolume = Math.max(...visible.map(item => item.volumeLots).filter(Number.isFinite));
  const maxVolume = Math.max(peakVolume, 1);
  context.save();
  context.globalAlpha = graphite ? 0.78 : 0.52;
  visible.forEach((candle, i) => {
    const x = lx(i);
    const barHeight = ((candle.volumeLots || 0) / maxVolume) * (volumeBottom - volumeTop);
    context.fillStyle = candle.close >= candle.open ? palette.bodyUp : palette.down;
    context.fillRect(x - candleWidth / 2, volumeBottom - barHeight, candleWidth, barHeight);
  });
  context.restore();
  // 均量線（5）：用絕對索引計算，視窗左緣也連續。放大檢視才畫，避免內嵌小圖變亂。
  if (options.enlarged) {
    const volToY = (v) => volumeBottom - (Math.max(0, v) / maxVolume) * (volumeBottom - volumeTop);
    const volMa = visible.map((_candle, i) => {
      const abs = viewStart + i;
      let sum = 0;
      let count = 0;
      for (let k = Math.max(0, abs - 4); k <= abs; k += 1) {
        const v = candles[k]?.volumeLots;
        if (Number.isFinite(v)) { sum += v; count += 1; }
      }
      if (graphite && count !== 5) return null;
      return count ? sum / count : null;
    });
    if (graphite) {
      context.save();
      context.beginPath();
      context.rect(left, volumeTop, chartWidth, volumeBottom - volumeTop);
      context.clip();
    }
    drawTechnicalSeries(context, volMa, lx, volToY, palette.volumeMa, 1.5);
    if (graphite) context.restore();
  }
  context.fillStyle = palette.label;
  context.font = `700 ${fontPx(11)}px 'Stock1 Plex Mono', IBM Plex Mono, monospace`;
  context.textAlign = "left";
  if (graphite) {
    context.textAlign = "right";
    context.fillText("量(張)", left - 8, volumeTop + fontPx(9), left - 10);
    if (showMacd && volumeBottom - volumeTop >= fontPx(26)) {
      context.fillStyle = palette.volumeMa;
      context.fillText("均量5", left - 8, volumeTop + fontPx(24));
      context.fillStyle = palette.label;
    }
    if (Number.isFinite(peakVolume) && volumeBottom - volumeTop >= fontPx(26)) {
      context.fillText("區間最大", width - 6, volumeTop + fontPx(9), right - 10);
      context.fillText(formatNumber(peakVolume, 2), width - 6, volumeTop + fontPx(24), right - 10);
    }
  } else context.fillText("Volume", left, volumeTop - 6);
  if (options.enlarged && !graphite) {
    const volW = context.measureText("Volume").width;
    context.fillStyle = palette.volumeMa;
    context.fillText("均量5", left + volW + fontPx(10), volumeTop - 6);
  }

  context.fillStyle = palette.axis;
  context.font = `700 ${fontPx(11)}px 'Stock1 Plex Mono', IBM Plex Mono, monospace`;
  context.textAlign = "center";
  let previousTickRight = -Infinity;
  const dateTicks = [];
  const drawDateTick = (tickX, tickLabel) => {
    const halfWidth = context.measureText(tickLabel).width / 2;
    if (tickX - halfWidth < previousTickRight + 8) return;
    previousTickRight = tickX + halfWidth;
    if (graphite && options.enlarged) dateTicks.push({ left: tickX - halfWidth, right: previousTickRight });
    // 放大時補上淡淡的垂直日期格線，方便對齊 K 棒（貫穿價量與 MACD）。
    if (options.enlarged) {
      context.strokeStyle = "rgba(255, 255, 255, 0.045)";
      context.lineWidth = 1;
      context.beginPath();
      context.moveTo(tickX, top);
      context.lineTo(tickX, lineBottom);
      context.stroke();
    }
    context.fillText(tickLabel, tickX, height - fontPx(8));
  };
  // 日期軸優先打「月界／季界／年界」；縮到視窗內不足兩個月界才退回逐根等距取樣。
  const monthTicks = buildDateTicks(visible);
  if (monthTicks) {
    monthTicks.forEach(({ i, label }) => drawDateTick(lx(i), label));
  } else {
    const dateTickCount = Math.min(options.enlarged ? 7 : Math.max(2, Math.min(5, Math.floor(chartWidth / 65) + 1)), visN);
    for (let tick = 0; tick < dateTickCount; tick += 1) {
      const localIndex = Math.round((visN - 1) * (tick / Math.max(1, dateTickCount - 1)));
      const tickDate = String(visible[localIndex]?.date || "");
      drawDateTick(lx(localIndex), data.period === "month" ? tickDate.slice(0, 7) : tickDate.slice(5));
    }
  }

  // MACD 副圖（放大檢視）：零軸 + OSC 柱 + DIF/DEA 線。數值由游標層同步顯示「被檢視那根」。
  let macdInfo = null;
  if (showMacd && macdBottom > macdTop) {
    const macdValues = visible.flatMap((item) => [item.macd?.dif, item.macd?.dea, item.macd?.histogram]).filter(Number.isFinite);
    if (macdValues.length) {
      const macdAbs = Math.max(...macdValues.map((value) => Math.abs(value)), 0.01);
      const macdMid = (macdTop + macdBottom) / 2;
      const macdToY = (value) => macdMid - (value / macdAbs) * ((macdBottom - macdTop) * 0.44);
      macdInfo = { mid: macdMid, toY: macdToY };
      // 標題（數值改由游標層顯示，跟著被檢視那根）
      context.fillStyle = palette.label;
      context.font = `700 ${fontPx(10)}px 'Stock1 Plex Mono', IBM Plex Mono, Microsoft JhengHei, sans-serif`;
      context.textAlign = "left";
      if (graphite && macdTop - volumeBottom < fontPx(16)) {
        context.textAlign = "right";
        context.fillText("MACD", left - 8, macdTop + fontPx(8));
      } else context.fillText("MACD 8,17,9", left, macdTop - fontPx(5));
      // 零軸
      context.strokeStyle = "rgba(255, 255, 255, 0.22)";
      context.lineWidth = 1;
      context.beginPath();
      context.moveTo(left, macdMid);
      context.lineTo(plotRight, macdMid);
      context.stroke();
      // OSC 柱
      visible.forEach((candle, i) => {
        const hist = candle.macd?.histogram;
        if (!Number.isFinite(hist)) return;
        const x = lx(i);
        const y = macdToY(hist);
        context.fillStyle = hist >= 0 ? palette.oscUp : palette.oscDown;
        context.fillRect(x - candleWidth / 2, Math.min(macdMid, y), candleWidth, Math.max(1, Math.abs(macdMid - y)));
      });
      drawTechnicalSeries(context, visible.map((item) => item.macd?.dif), lx, macdToY, "#f2f7fc", 1.6);
      drawTechnicalSeries(context, visible.map((item) => item.macd?.dea), lx, macdToY, "#a78bfa", 1.9);
    }
  }

  const last = candles[lastIndex];
  // 收盤虛線：對齊「目前可視範圍最後一根」，縮放／平移後仍正確。
  const lastVisible = visible.at(-1) || last;
  const lastX = lx(visN - 1);
  const lastY = priceToY(lastVisible.close);
  context.strokeStyle = "rgba(255,255,255,0.3)";
  context.lineWidth = 1;
  context.setLineDash([3, 4]);
  context.beginPath();
  context.moveTo(lastX + 4, lastY);
  context.lineTo(plotRight + 1, lastY);
  context.stroke();
  context.setLineDash([]);

  // 平移到較早的時段時，右軌跟隨視窗末根。趨勢線起點之前不反向外推。
  const projected = line => graphite && line?.points?.[0]?.index > lastIndex ? null : projectTrendLinePrice(line, lastIndex);
  const resistanceValue = projected(data.trendLines?.resistance);
  const supportValue = projected(data.trendLines?.support);
  const laneValue = (price) => formatTechnicalValue(price, graphite ? 2 : price >= 500 ? 0 : 1);
  const laneMarkers = [
    {
      label: "收",
      value: laneValue(last.close),
      price: last.close,
      color: "#f2f7fc",
      textColor: "#ffffff",
      background: "rgba(70, 78, 87, 0.96)",
      primary: true,
    },
  ];
  if (Number.isFinite(resistanceValue)) {
    laneMarkers.push({ label: "壓", value: laneValue(resistanceValue), price: resistanceValue, color: "#ff8093", dash: [4, 4] });
  }
  if (Number.isFinite(supportValue)) {
    laneMarkers.push({ label: "撐", value: laneValue(supportValue), price: supportValue, color: "#4ce6d4", dash: [4, 4] });
  }
  // MA5/MA20 最新值也掛右軸（線色小籤、和頂部圖例同色），與收/壓/撐共用同一套避讓。
  if (!options.hiddenLines?.has("MA5") && Number.isFinite(last?.maShort)) {
    laneMarkers.push({ label: "MA5", value: laneValue(last.maShort), price: last.maShort, color: palette.ma5 });
  }
  if (!options.hiddenLines?.has("MA20") && Number.isFinite(last?.maMid)) {
    laneMarkers.push({ label: "MA20", value: laneValue(last.maMid), price: last.maMid, color: palette.ma20 });
  }
  if (data.fibonacci?.active) {
    data.fibonacci.levels.forEach((level) => {
      if (!Number.isFinite(level.price)) return;
      laneMarkers.push({
        label: String(level.ratio),
        value: laneValue(level.price),
        price: level.price,
        color: level.near ? "#d8ccff" : "#9d7cff",
      });
    });
  }
  const laneLabelX = labelX;
  const priceLane = drawTechnicalRightLane(context, laneMarkers, {
    top,
    bottom: priceBottom,
    plotRight,
    labelX: laneLabelX,
    valueToY: priceToY,
    // 上限改用 labelX 起算，確保標籤右緣不會超出畫布被切掉。
    maxBadgeWidth: width - laneLabelX - (graphite ? 4 : options.enlarged ? Math.round(8 * uiScale) : 16),
    graphite,
    scale: uiScale,
  });

  // 回傳座標換算，給放大檢視的十字游標把指標位置對應回 K 棒。
  return {
    uiScale,
    candles,
    dateTicks,
    axisBackground: palette.background,
    width,
    height,
    left,
    plotRight,
    candleRight,
    laneLabelX,
    laneBadgeWidth: priceLane?.badgeWidth || 0,
    laneFontPx: priceLane?.fontPx || 0,
    laneBadges: priceLane?.badges || [],
    top,
    priceBottom,
    volumeTop,
    volumeBottom,
    macdTop,
    macdBottom,
    macd: macdInfo,
    lineBottom,
    step,
    candleWidth,
    chartWidth,
    viewStart,
    viewEnd,
    min,
    max,
    range,
    indexToX,
    priceToY,
    yToPrice: (y) => min + ((priceBottom - y) / (priceBottom - top)) * range,
    // 由 x 推回「絕對」K 棒索引（含可視視窗位移）。
    indexFromX: (x) => Math.max(viewStart, Math.min(viewEnd, viewStart + Math.round((x - left) / step))),
  };
}

// ===== 技術分析放大檢視（全螢幕 + 可拖曳十字游標，滑鼠／觸控通用） =====
const ZOOM_MIN_BARS = 18; // 縮放時最少顯示幾根 K 棒
const zoomChartState = {
  open: false,
  openSeq: 0,
  helpTimer: null,
  geometry: null,
  index: -1,
  pointerY: null,
  locked: false,
  viewStart: 0,
  viewCount: 0,
  readoutContentKey: "",
  readoutLayoutKey: "",
  readoutWidth: 0,
  readoutHeight: 0,
  readoutToolBounds: null,
};
let resetZoomPointerInteraction = () => {};

function invalidateZoomReadoutLayout({ content = false } = {}) {
  zoomChartState.readoutLayoutKey = "";
  zoomChartState.readoutWidth = 0;
  zoomChartState.readoutHeight = 0;
  zoomChartState.readoutToolBounds = null;
  if (content) zoomChartState.readoutContentKey = "";
}

function openTechnicalZoom(event) {
  if (technicalState.loading) {
    showToast("目前股票與週期仍在分析中，完成後即可放大；操作說明可先從問號開啟。");
    return;
  }
  if (!technicalState.data?.candles?.length) {
    showToast("先分析個股，才有圖可以放大");
    return;
  }
  if (!el.technicalZoomModal) return;
  closeZoomHelp();
  zoomChartState.openSeq += 1;
  openDialogLayer(el.technicalZoomModal, {
    trigger: event?.currentTarget || document.activeElement,
    initialFocus: ".chart-zoom-modal",
  });
  zoomChartState.open = true;
  finishOpenZoom({ fromWorkspace: true });
}

// 從任一列表的明細小圖（#priceChart）點進來：把該檔載入技術分析後開放大圖。
// 沿用技術頁同一套放大檢視（看每根/縮放平移/畫線/MACD/切週期）。固定先看日K，與小圖一致。
async function openZoomForStock(code, trigger = document.activeElement) {
  const clean = normalizeStockCodeInput(code);
  if (!clean) {
    showToast("先選一檔個股，才有圖可以放大");
    return;
  }
  if (!el.technicalZoomModal) return;
  closeZoomHelp();
  const openSeq = ++zoomChartState.openSeq;
  state.technicalPeriod = "day";
  state.technicalCode = clean;
  technicalInputDirty = false;
  // 已經載好同一檔的日K → 直接開，零延遲。
  if (technicalState.data?.code === clean && technicalState.data?.period === "day" && technicalState.data?.candles?.length) {
    // Reusing cached daily data also supersedes any pending period request.
    technicalState.requestId += 1;
    technicalState.loading = false;
    technicalState.error = "";
    renderTechnicalAnalysis();
    openDialogLayer(el.technicalZoomModal, { trigger, initialFocus: ".chart-zoom-modal" });
    zoomChartState.open = true;
    finishOpenZoom();
    return;
  }
  // 還沒載：先把放大圖外殼打開、顯示載入中，再背景抓官方完整技術分析。
  const stock = getSelectedStock();
  const name = stock && stock.code === clean ? ` ${stock.name}` : "";
  openDialogLayer(el.technicalZoomModal, { trigger, initialFocus: ".chart-zoom-modal" });
  zoomChartState.open = true;
  zoomChartState.locked = false;
  syncZoomSteps();
  if (el.zoomChartReadout) el.zoomChartReadout.hidden = true;
  if (el.zoomChartTitle) el.zoomChartTitle.textContent = `${clean}${name} 載入中…`;
  showZoomStatus("正在抓官方歷史 K 線…");
  refreshLucideIcons();
  await loadTechnicalAnalysis({ notify: false });
  // 載入期間使用者可能已關掉放大圖；或又點了別檔。
  if (openSeq !== zoomChartState.openSeq || !zoomChartState.open || state.technicalCode !== clean) return;
  if (technicalState.data?.code === clean && technicalState.data?.candles?.length) {
    finishOpenZoom();
  } else {
    closeTechnicalZoom();
    showToast(technicalState.error || `${clean} 沒有足夠的官方 K 線可以放大`);
  }
}

// 放大圖「資料已就緒」後的共用初始化：重設視窗、標題、畫線工具並開始繪圖。
// 由 openTechnicalZoom（技術頁）與 openZoomForStock（從各列表的明細小圖）共用。
function initializeZoomWindow(fromWorkspace = false) {
  const data = technicalState.data;
  const total = data.candles.length;
  const graphite = document.documentElement.dataset.theme === "graphite";
  // 只有同一份、同週期的內嵌圖能延續查價。跨股及切換週期都從新資料末根起看。
  const reuse = graphite && fromWorkspace && candleWorkspace.data === data && candleWorkspace.geometry;
  const count = reuse ? total - candleWorkspace.geometry.viewStart
    : graphite ? Math.min(total, window.innerWidth < 600 ? 30 : 60) : total;
  zoomChartState.viewStart = total - count;
  zoomChartState.viewCount = count;
  zoomChartState.index = reuse ? candleWorkspace.index : total - 1;
  zoomChartState.pointerY = null;
  for (const [label, selector] of [["MA5", ".is-ma5"], ["MA20", ".is-ma20"]]) {
    const marker = el.technicalZoomModal.querySelector(".zoom-legend-item" + selector);
    if (marker) marker.hidden = graphite && candleWorkspace.hiddenLines.has(label);
  }
}

function finishOpenZoom({ fromWorkspace = false } = {}) {
  resetZoomPointerInteraction();
  invalidateZoomReadoutLayout({ content: true });
  zoomChartState.locked = false;
  initializeZoomWindow(fromWorkspace);
  if (el.zoomChartTitle) {
    el.zoomChartTitle.textContent = `${technicalState.data.code} ${technicalState.data.name} ${formatTechnicalPeriod(technicalState.data.period)}`;
  }
  el.zoomChartReadout.hidden = true;
  syncZoomSteps();
  updateZoomPeriodButtons();
  showZoomStatus("");
  // 畫線工具：每次開啟回到游標模式，重建色票與狀態。
  drawState.tool = "cursor";
  drawState.pending = null;
  drawState.hoverId = null;
  renderDrawColors();
  updateDrawToolsUI();
  refreshLucideIcons();
  // 等彈窗 layout 完成、量得到尺寸再繪圖。用 setTimeout（背景分頁 rAF 會被節流），
  // 並「補畫直到讀數面板出現」自我修正首次開啟的版面競態。
  setTimeout(() => renderZoomWithRetry(8), 40);
  // 第一次打開放大圖，自動秀一次操作說明（看過就只能從右上角「？」再叫出來）。
  let helpSeen = true;
  try { helpSeen = !!localStorage.getItem(ZOOM_HELP_KEY); } catch {}
  if (!helpSeen) zoomChartState.helpTimer = setTimeout(() => {
    zoomChartState.helpTimer = null;
    // 延遲期間可能已關圖、手動看過說明，或有其他 dialog 接手焦點。
    if (!zoomChartState.open || el.technicalZoomModal.hidden || topDialogLayer() !== el.technicalZoomModal) return;
    try { helpSeen = !!localStorage.getItem(ZOOM_HELP_KEY); } catch { helpSeen = true; }
    if (!helpSeen) openZoomHelp();
  }, 380);
  else closeZoomHelp();
}

function renderZoomWithRetry(tries) {
  if (!zoomChartState.open) return;
  try {
    drawZoomChart();
    updateZoomReadout(zoomChartState.index);
  } catch {
    // 冷啟動偶發狀況，稍後再試。
  }
  if (tries > 0 && el.zoomChartReadout && el.zoomChartReadout.hidden) {
    setTimeout(() => renderZoomWithRetry(tries - 1), 50);
  }
}

function closeTechnicalZoom() {
  if (!el.technicalZoomModal) return;
  zoomChartState.openSeq += 1;
  resetZoomPointerInteraction();
  closeZoomHelp();
  closeDialogLayer(el.technicalZoomModal);
  zoomChartState.open = false;
  zoomChartState.geometry = null;
  // 全螢幕圖關閉後釋放大型 backing store；下次開啟會依實際 content box 重建。
  [el.zoomChartCanvas, el.zoomCrosshairCanvas].forEach((canvas) => {
    if (!canvas) return;
    canvas.width = 1;
    canvas.height = 1;
  });
}

const ZOOM_HELP_KEY = "stock1.zoomHelpSeen.v1";
function openZoomHelp(event) {
  if (!el.zoomChartHelp) return;
  clearTimeout(zoomChartState.helpTimer);
  zoomChartState.helpTimer = null;
  openDialogLayer(el.zoomChartHelp, {
    trigger: event?.currentTarget || document.activeElement,
    initialFocus: "#zoomChartHelpClose",
  });
  el.zoomChartHelp.querySelector(".chart-zoom-help-body").scrollTop = 0;
  refreshLucideIcons();
  try { localStorage.setItem(ZOOM_HELP_KEY, "1"); } catch {}
}
function closeZoomHelp() {
  clearTimeout(zoomChartState.helpTimer);
  zoomChartState.helpTimer = null;
  if (el.zoomChartHelp) closeDialogLayer(el.zoomChartHelp);
}

function updateZoomPeriodButtons() {
  if (!el.zoomChartPeriods) return;
  el.zoomChartPeriods.querySelectorAll("[data-zoom-period]").forEach((button) => {
    const selected = button.dataset.zoomPeriod === state.technicalPeriod;
    button.classList.toggle("is-active", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
}

function showZoomStatus(text) {
  const node = el.zoomChartStatus;
  if (!node) return;
  if (text) {
    node.textContent = text;
    node.hidden = false;
  } else {
    node.hidden = true;
    node.textContent = "";
  }
}

// 放大圖內切換 日/週/月：重新抓該週期官方歷史，再重繪。
async function setZoomPeriod(period) {
  if (!zoomChartState.open || (state.technicalPeriod === period && !technicalState.error)) return;
  const openSeq = zoomChartState.openSeq;
  const code = state.technicalCode;
  state.technicalPeriod = period;
  invalidateZoomReadoutLayout({ content: true });
  updateZoomPeriodButtons();
  zoomChartState.locked = false;
  zoomChartState.geometry = null;
  syncZoomSteps();
  if (el.zoomChartReadout) el.zoomChartReadout.hidden = true;
  showZoomStatus(`載入${formatTechnicalPeriod(period)}資料中…`);
  let requestId;
  try {
    const loading = loadTechnicalAnalysis({ notify: false });
    requestId = technicalState.requestId;
    await loading;
  } catch {
    // 結果由下方依 technicalState 判斷。
  }
  if (!zoomChartState.open || zoomChartState.openSeq !== openSeq
    || state.technicalCode !== code || state.technicalPeriod !== period
    || technicalState.requestId !== requestId) return;
  if (!technicalState.data?.candles?.length) {
    showZoomStatus(technicalState.error || "這個週期的官方歷史資料不足");
    return;
  }
  showZoomStatus("");
  initializeZoomWindow();
  if (el.zoomChartTitle) {
    el.zoomChartTitle.textContent = `${technicalState.data.code} ${technicalState.data.name} ${formatTechnicalPeriod(technicalState.data.period)}`;
  }
  renderZoomWithRetry(8);
}

function drawZoomChart() {
  if (!zoomChartState.open || !el.zoomChartCanvas || !technicalState.data) return;
  const total = technicalState.data.candles.length;
  // 夾住可視視窗（縮放／平移），確保永遠合法。
  let count = zoomChartState.viewCount;
  if (!Number.isInteger(count) || count <= 0 || count > total) count = total;
  count = Math.max(Math.min(ZOOM_MIN_BARS, total), Math.min(total, count));
  let start = Number.isInteger(zoomChartState.viewStart) ? zoomChartState.viewStart : 0;
  start = Math.max(0, Math.min(start, total - count));
  zoomChartState.viewCount = count;
  zoomChartState.viewStart = start;
  const viewEnd = start + count - 1;
  const hiddenLines = document.documentElement.dataset.theme === "graphite" ? candleWorkspace.hiddenLines : undefined;
  const geometry = drawTechnicalChart(technicalState.data, { canvas: el.zoomChartCanvas, enlarged: true, viewStart: start, viewEnd, hiddenLines });
  zoomChartState.geometry = geometry;
  if (!geometry) return;
  // 未鎖定時才把游標夾回可視範圍；鎖定代表使用者指定的是同一根 K 棒，
  // 不能因 resize／重畫就悄悄換成視窗邊緣的另一根。
  if (!zoomChartState.locked && (zoomChartState.index < start || zoomChartState.index > viewEnd)) {
    zoomChartState.index = Math.max(start, Math.min(viewEnd, zoomChartState.index < 0 ? viewEnd : zoomChartState.index));
  }
  // 游標層尺寸對齊底圖。
  const cross = el.zoomCrosshairCanvas;
  if (cross) prepareCanvas(cross);
  drawZoomCrosshair();
}

function redrawZoom() {
  drawZoomChart();
  updateZoomReadout(zoomChartState.index);
}

// 以 centerAbsIndex 為定點縮放：factor>1 → 看更多根（縮小）；factor<1 → 看更少根（放大）。
function zoomViewBy(factor, centerAbsIndex, centerX) {
  const geometry = zoomChartState.geometry;
  if (!geometry) return;
  const totalBars = geometry.candles.length;
  const minBars = Math.min(ZOOM_MIN_BARS, totalBars);
  let count = Math.round(zoomChartState.viewCount * factor);
  count = Math.max(minBars, Math.min(totalBars, count));
  if (count === zoomChartState.viewCount) return;
  const stepNew = geometry.chartWidth / Math.max(1, count - 1);
  let start = Math.round(centerAbsIndex - (centerX - geometry.left) / stepNew);
  start = Math.max(0, Math.min(start, totalBars - count));
  zoomChartState.viewStart = start;
  zoomChartState.viewCount = count;
  redrawZoom();
}

// 平移：以「根」為單位移動可視視窗。
function panViewByBars(deltaBars) {
  const geometry = zoomChartState.geometry;
  if (!geometry || !deltaBars) return;
  const totalBars = geometry.candles.length;
  const start = Math.max(0, Math.min(zoomChartState.viewStart + deltaBars, totalBars - zoomChartState.viewCount));
  if (start === zoomChartState.viewStart) return;
  zoomChartState.viewStart = start;
  redrawZoom();
}

function resetZoomView() {
  const total = technicalState.data?.candles?.length || 0;
  if (!total) return;
  zoomChartState.viewStart = 0;
  zoomChartState.viewCount = total;
  redrawZoom();
}

// ===== 手動畫線工具：趨勢線／水平線，以「日期＋價格」錨定（縮放／平移／切週期都不跑位），存 localStorage =====
const DRAW_COLORS = ["#ffce82", "#4ce6d4", "#ff7b87", "#6cc6ff", "#eaf2fb"];
const DRAW_STORE_KEY = "stock1.chartDrawings.v1";
const drawState = {
  tool: "cursor",   // cursor | trend | horizontal | erase
  color: DRAW_COLORS[0],
  pending: null,    // 趨勢線第一點 {date, price}
  pointer: null,    // 目前指標 {x, y}（css px，相對 canvas）
  hoverId: null,    // 橡皮擦 hover 高亮
  byCode: loadDrawingsStore(),
};

function loadDrawingsStore() {
  try {
    const obj = JSON.parse(window.localStorage.getItem(DRAW_STORE_KEY) || "{}");
    return obj && typeof obj === "object" ? obj : {};
  } catch { return {}; }
}
const MAX_DRAWINGS_PER_CODE = 40; // localStorage 有 5-10MB 上限，畫線無上限會默默塞爆
function saveDrawingsStore() {
  try {
    window.localStorage.setItem(DRAW_STORE_KEY, JSON.stringify(drawState.byCode));
  } catch {
    // 容量滿/隱私模式：告知使用者，而不是默默丟失新畫的線
    showToast("畫線太多存不下了，這條線重整後會消失（可用橡皮擦清掉舊線）");
  }
}
function currentDrawCode() { return String(technicalState.data?.code || state.technicalCode || ""); }
function currentDrawings() { return (drawState.byCode[currentDrawCode()] ||= []); }
function addDrawing(drawing) {
  drawing.id = `d_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const arr = currentDrawings();
  arr.push(drawing);
  while (arr.length > MAX_DRAWINGS_PER_CODE) arr.shift(); // 超限裁最舊的
  saveDrawingsStore();
}
function removeDrawing(id) {
  const arr = currentDrawings();
  const i = arr.findIndex((d) => d.id === id);
  if (i >= 0) { arr.splice(i, 1); saveDrawingsStore(); }
}
function undoDrawing() { const arr = currentDrawings(); if (arr.length) { arr.pop(); saveDrawingsStore(); } }
function clearDrawings() { drawState.byCode[currentDrawCode()] = []; saveDrawingsStore(); }

const drawDateNum = (s) => Number(String(s || "").replace(/\D/g, "")) || 0;
function indexForDate(candles, date) {
  if (!candles || !candles.length) return 0;
  const target = drawDateNum(date);
  const lastI = candles.length - 1;
  if (target <= drawDateNum(candles[0].date)) return 0;
  if (target >= drawDateNum(candles[lastI].date)) return lastI;
  let lo = 0;
  let hi = lastI;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (drawDateNum(candles[mid].date) < target) lo = mid + 1; else hi = mid;
  }
  if (lo > 0 && Math.abs(drawDateNum(candles[lo - 1].date) - target) <= Math.abs(drawDateNum(candles[lo].date) - target)) return lo - 1;
  return lo;
}
// 像素 → 錨點(日期, 價格)
function pixelToAnchor(geometry, x, y) {
  const candle = geometry.candles[geometry.indexFromX(x)];
  const clampedY = Math.max(geometry.top, Math.min(geometry.priceBottom, y));
  return { date: candle ? candle.date : "", price: geometry.yToPrice(clampedY) };
}
// 錨點 → 像素
function anchorToPixel(geometry, anchor) {
  return { x: geometry.indexToX(indexForDate(geometry.candles, anchor.date)), y: geometry.priceToY(anchor.price) };
}
// 趨勢線延伸後在圖左右緣的兩端點（給渲染與命中測試共用）
function trendEndpoints(geometry, d) {
  const a = anchorToPixel(geometry, d.p1);
  const b = anchorToPixel(geometry, d.p2);
  const left = geometry.left;
  const right = geometry.candleRight;
  if (a.x === b.x) return { x1: a.x, y1: geometry.top, x2: a.x, y2: geometry.priceBottom, a, b };
  const m = (b.y - a.y) / (b.x - a.x);
  return { x1: left, y1: a.y + m * (left - a.x), x2: right, y2: a.y + m * (right - a.x), a, b };
}
function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}
function hitTestDrawing(geometry, x, y) {
  const left = geometry.left;
  const right = geometry.candleRight;
  let best = null;
  let bestD = 10;
  for (const d of currentDrawings()) {
    let dist = Infinity;
    if (d.type === "h") {
      if (x >= left - 4 && x <= right + 4) dist = Math.abs(y - geometry.priceToY(d.price));
    } else if (d.type === "trend") {
      const e = trendEndpoints(geometry, d);
      dist = distToSegment(x, y, e.x1, e.y1, e.x2, e.y2);
    }
    if (dist < bestD) { bestD = dist; best = d.id; }
  }
  return best;
}

// 在游標層渲染所有畫線 + 預覽。
function renderZoomDrawings(ctx, geometry) {
  const left = geometry.left;
  const right = geometry.candleRight;
  const top = geometry.top;
  const bottom = geometry.priceBottom;
  const seg = (x1, y1, x2, y2, color, w, dash) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = w;
    ctx.setLineDash(dash || []);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.setLineDash([]);
  };
  const hTags = [];
  ctx.save();
  ctx.beginPath();
  ctx.rect(left, top, right - left, bottom - top);
  ctx.clip();
  for (const d of currentDrawings()) {
    const hovered = drawState.tool === "erase" && d.id === drawState.hoverId;
    const color = hovered ? "#ff5a54" : (d.color || "#ffce82");
    const w = hovered ? 3 : 1.8;
    if (d.type === "h") {
      const y = geometry.priceToY(d.price);
      seg(left, y, right, y, color, w);
      hTags.push({ y, price: d.price, color });
    } else if (d.type === "trend") {
      const e = trendEndpoints(geometry, d);
      seg(e.x1, e.y1, e.x2, e.y2, color, w);
      ctx.fillStyle = color;
      [e.a, e.b].forEach((p) => { ctx.beginPath(); ctx.arc(p.x, p.y, hovered ? 4 : 3, 0, Math.PI * 2); ctx.fill(); });
    }
  }
  // 趨勢線第一點已放、預覽到指標
  if (drawState.tool === "trend" && drawState.pending && drawState.pointer) {
    const a = anchorToPixel(geometry, drawState.pending);
    seg(a.x, a.y, drawState.pointer.x, drawState.pointer.y, drawState.color, 1.6, [6, 5]);
    ctx.fillStyle = drawState.color;
    ctx.beginPath();
    ctx.arc(a.x, a.y, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }
  // 水平線預覽（跟著指標 y）
  if (drawState.tool === "horizontal" && drawState.pointer) {
    const y = Math.max(top, Math.min(bottom, drawState.pointer.y));
    seg(left, y, right, y, drawState.color, 1.4, [6, 5]);
  }
  ctx.restore();
  // 水平線價格標籤（畫在右側軌，不裁切）
  const scale = geometry.uiScale || 1;
  ctx.font = `700 ${Math.round(11 * scale)}px 'Stock1 Plex Mono', IBM Plex Mono, monospace`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  for (const t of hTags) {
    const txt = formatTechnicalValue(t.price, 2);
    const bx = right + Math.round(3 * scale);
    const w = Math.min(ctx.measureText(txt).width + Math.round(12 * scale), geometry.width - bx - 1);
    if (w <= 12 * scale) continue;
    roundRect(ctx, bx, t.y - Math.round(9 * scale), w, Math.round(18 * scale), Math.round(4 * scale));
    ctx.fillStyle = "rgba(10, 15, 21, 0.92)";
    ctx.fill();
    ctx.strokeStyle = t.color;
    ctx.lineWidth = 1;
    roundRect(ctx, bx + 0.5, t.y - Math.round(9 * scale) + 0.5, w - 1, Math.round(18 * scale) - 1, Math.round(4 * scale));
    ctx.stroke();
    ctx.fillStyle = t.color;
    ctx.fillText(txt, bx + Math.round(6 * scale), t.y + 0.5, w - 12 * scale);
  }
  ctx.textBaseline = "alphabetic";
}

// 畫線模式：指標按下放點／刪除。
function handleDrawPointerDown(clientX, clientY) {
  const g = zoomChartState.geometry;
  const cross = el.zoomCrosshairCanvas;
  if (!g || !cross) return;
  const rect = cross.getBoundingClientRect();
  const x = clientX - rect.left;
  const y = clientY - rect.top;
  drawState.pointer = { x, y };
  if (drawState.tool === "horizontal") {
    addDrawing({ type: "h", price: pixelToAnchor(g, x, y).price, color: drawState.color });
  } else if (drawState.tool === "trend") {
    const anchor = pixelToAnchor(g, x, y);
    if (!drawState.pending) {
      drawState.pending = anchor;
    } else {
      addDrawing({ type: "trend", p1: drawState.pending, p2: anchor, color: drawState.color });
      drawState.pending = null;
    }
  } else if (drawState.tool === "erase") {
    const id = hitTestDrawing(g, x, y);
    if (id) { removeDrawing(id); drawState.hoverId = null; }
  }
  drawZoomCrosshair();
}

function handleDrawPointerMove(clientX, clientY) {
  const g = zoomChartState.geometry;
  const cross = el.zoomCrosshairCanvas;
  if (!g || !cross) return;
  const rect = cross.getBoundingClientRect();
  const x = clientX - rect.left;
  const y = clientY - rect.top;
  drawState.pointer = { x, y };
  if (drawState.tool === "erase") drawState.hoverId = hitTestDrawing(g, x, y);
  // 鎖定時仍可預覽／擦除畫線，但不得偷偷換掉已鎖定的 K 棒讀數。
  if (!zoomChartState.locked) {
    zoomChartState.index = g.indexFromX(x);
    zoomChartState.pointerY = y;
  }
  drawZoomCrosshair();
  updateZoomReadout(zoomChartState.index);
}

function setDrawTool(tool) {
  drawState.tool = tool;
  drawState.pending = null;
  drawState.hoverId = null;
  updateDrawToolsUI();
  if (zoomChartState.open) drawZoomCrosshair();
}

function renderDrawColors() {
  if (!el.zoomChartColors) return;
  el.zoomChartColors.innerHTML = DRAW_COLORS
    .map((c) => `<button type="button" class="zoom-color-swatch${c === drawState.color ? " is-active" : ""}" data-draw-color="${c}" style="--sw:${c}" aria-label="顏色 ${c}" aria-pressed="${c === drawState.color}"></button>`)
    .join("");
}

function updateDrawToolsUI() {
  // 色票群只在「會用到顏色」的工具（趨勢線／水平線）才滑出。
  const usesColor = drawState.tool === "trend" || drawState.tool === "horizontal";
  el.zoomChartTools?.classList.toggle("is-drawing", usesColor);
  el.zoomChartTools?.querySelectorAll("[data-draw-tool]").forEach((b) => {
    const selected = b.dataset.drawTool === drawState.tool;
    b.classList.toggle("is-active", selected);
    b.setAttribute("aria-pressed", String(selected));
  });
  el.zoomChartColors?.querySelectorAll("[data-draw-color]").forEach((b) => {
    const selected = b.dataset.drawColor === drawState.color;
    b.classList.toggle("is-active", selected);
    b.setAttribute("aria-pressed", String(selected));
  });
  invalidateZoomReadoutLayout();
}

function drawZoomCrosshair() {
  const cross = el.zoomCrosshairCanvas;
  const geometry = zoomChartState.geometry;
  if (!cross || !geometry) return;
  const ctx = cross.getContext("2d");
  const ratio = window.devicePixelRatio || 1;
  const cssW = cross.width / ratio;
  const cssH = cross.height / ratio;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);

  // 先畫使用者的手動畫線（在十字游標底下），永遠隨縮放／平移重新定位。
  renderZoomDrawings(ctx, geometry);

  const index = zoomChartState.index;
  if (index == null || index < 0) return;
  const candle = geometry.candles[index];
  if (!candle) return;
  const scale = geometry.uiScale || 1;
  const locked = zoomChartState.locked;
  const x = geometry.indexToX(index);

  // 垂直線／高亮貫穿到 MACD 副圖底部（若有）。
  const colBottom = geometry.lineBottom || geometry.volumeBottom;
  // 被檢視那根的「直欄高亮」：墊一條半透明直欄，一眼看出在看哪一根。
  const bandW = Math.max(8 * scale, geometry.step * 0.9);
  ctx.fillStyle = locked ? "rgba(255, 206, 130, 0.1)" : "rgba(255, 255, 255, 0.055)";
  ctx.fillRect(x - bandW / 2, geometry.top - 6, bandW, colBottom - geometry.top + 6);

  // 鎖定時用實線、較亮，當作明確的「凍結」訊號。
  ctx.strokeStyle = locked ? "rgba(255, 206, 130, 0.98)" : "rgba(245, 196, 90, 0.92)";
  ctx.lineWidth = Math.max(1, scale * (locked ? 1.1 : 0.85));
  ctx.setLineDash(locked ? [] : [5, 5]);
  // 垂直線（價格區 + 量能區 + MACD）
  ctx.beginPath();
  ctx.moveTo(x, geometry.top - 6);
  ctx.lineTo(x, colBottom);
  ctx.stroke();
  // 水平線：跟著手指／滑鼠的 Y（夾在價格區內），沒有就對齊收盤。
  let hy = Number.isFinite(zoomChartState.pointerY) ? zoomChartState.pointerY : geometry.priceToY(candle.close);
  hy = Math.max(geometry.top, Math.min(geometry.priceBottom, hy));
  ctx.beginPath();
  ctx.moveTo(geometry.left, hy);
  ctx.lineTo(geometry.plotRight, hy);
  ctx.stroke();
  ctx.setLineDash([]);

  // 收盤點（鎖定時加一圈外環強調）
  const cy = geometry.priceToY(candle.close);
  const dotR = 3.5 * Math.min(scale, 1.6);
  if (locked) {
    ctx.strokeStyle = "rgba(255, 206, 130, 0.95)";
    ctx.lineWidth = Math.max(1.5, scale);
    ctx.beginPath();
    ctx.arc(x, cy, dotR + 4, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = "#ffce82";
  ctx.beginPath();
  ctx.arc(x, cy, dotR, 0, Math.PI * 2);
  ctx.fill();

  // 游標日期籤：貼在日期軸上（垂直線正下方），不用回頭看左上讀數卡就知道指到哪一天。
  const dateLabel = String(candle.date || "").replace(/-/g, "/");
  if (dateLabel) {
    ctx.save();
    ctx.font = `700 ${Math.round(12 * scale)}px 'Stock1 Plex Mono', IBM Plex Mono, monospace`;
    const dPadX = Math.round(8 * scale);
    const dW = Math.ceil(ctx.measureText(dateLabel).width) + dPadX * 2;
    const dH = Math.round(20 * scale);
    const dX = Math.max(geometry.left, Math.min(geometry.plotRight - dW, x - dW / 2));
    const dY = Math.min(cssH - dH - 2, colBottom + Math.round(3 * scale));
    // 游標覆蓋日期的一部分時遮住整個刻度，移走後由底圖自動還原。
    for (const tick of geometry.dateTicks || []) {
      if (tick.left > dX + dW + 3 || tick.right < dX - 3) continue;
      ctx.fillStyle = geometry.axisBackground;
      ctx.fillRect(tick.left - 2, colBottom + 1, tick.right - tick.left + 4, cssH - colBottom);
    }
    ctx.fillStyle = locked ? "rgba(255, 206, 130, 0.98)" : "rgba(245, 196, 90, 0.94)";
    roundRect(ctx, dX, dY, dW, dH, 4);
    ctx.fill();
    ctx.fillStyle = "#211603";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(dateLabel, dX + dW / 2, dY + dH / 2 + 0.5);
    ctx.restore();
  }

  // 價格讀數：做成「貼在水平線上、停在版面乾淨處」的小標籤。維持在游標的精確高度（hy）讓語意明確，
  // 只沿著水平線往右找「最靠右的乾淨空檔」擺放——不擠進右側價格欄，也不蓋到 K 棒／讀數面板／工具列。
  const price = geometry.yToPrice(hy);
  const label = formatTechnicalValue(price, 2);
  ctx.font = `700 ${Math.round(12.5 * scale)}px 'Stock1 Plex Mono', IBM Plex Mono, monospace`;
  const padX = Math.round(9 * scale);
  const tagH = Math.round(22 * scale);
  const tagW = Math.ceil(ctx.measureText(label).width) + padX * 2;
  const bandPad = Math.round(4 * scale);
  const bandTop = hy - tagH / 2 - bandPad;
  const bandBot = hy + tagH / 2 + bandPad;

  // 蒐集會在「這條水平線高度」擋到標籤的 x 區間：縱向觸及此高度的 K 棒，以及浮動的讀數面板／工具列。
  const obstacles = [];
  const cw = (geometry.candleWidth || 6) + bandPad;
  for (let i = geometry.viewStart; i <= geometry.viewEnd; i += 1) {
    const c = geometry.candles[i];
    if (!c) continue;
    const hiY = geometry.priceToY(c.high);
    const loY = geometry.priceToY(c.low);
    if (hiY <= bandBot && loY >= bandTop) {
      const cx = geometry.indexToX(i);
      obstacles.push([cx - cw / 2, cx + cw / 2]);
    }
  }
  const canvasRect = cross.getBoundingClientRect();
  [el.zoomChartReadout, el.zoomChartTools].forEach((node) => {
    if (!node || node.hidden) return;
    const r = node.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const ry1 = r.top - canvasRect.top;
    const ry2 = r.bottom - canvasRect.top;
    if (ry1 <= bandBot && ry2 >= bandTop) {
      obstacles.push([r.left - canvasRect.left - bandPad, r.right - canvasRect.left + bandPad]);
    }
  });

  // 在 [left, plotRight) 內把障礙扣掉，算出所有「寬度夠的乾淨間隙」。
  const slotMin = geometry.left + 2;
  const slotMax = geometry.plotRight - 4;
  const merged = [];
  obstacles
    .map(([a, b]) => [Math.max(slotMin, a), Math.min(slotMax, b)])
    .filter(([a, b]) => b > a)
    .sort((p, q) => p[0] - q[0])
    .forEach((iv) => {
      const last = merged[merged.length - 1];
      if (last && iv[0] <= last[1]) last[1] = Math.max(last[1], iv[1]);
      else merged.push([iv[0], iv[1]]);
    });
  const gaps = [];
  let cur = slotMin;
  merged.forEach(([a, b]) => {
    if (a - cur >= tagW) gaps.push([cur, a]);
    cur = Math.max(cur, b);
  });
  if (slotMax - cur >= tagW) gaps.push([cur, slotMax]);
  // 擺放原則：讀數緊貼「十字交叉點（垂直線 x）」——你正在看的地方，但**刻意往左或右錯開一點點**，
  // 不正壓在游標上（避免被鼠標箭頭擋到）。clear 用固定像素（鼠標大小不隨圖縮放）。預設往左
  // （箭頭主體朝右下，左側最乾淨）；左側被擋才換右側。整條被擋（罕見）才退而求其次。
  const anchorX = x;
  const clear = 18;                       // 與游標保持的水平淨距（避開鼠標箭頭），固定像素
  const edgePad = Math.round(8 * scale);  // 與真實障礙邊緣的呼吸空間
  const exclLo = anchorX - clear;
  const exclHi = anchorX + clear;
  let tagX = null;
  let bestDist = Infinity;
  const consider = (cand, g0, g1) => {
    const lo = g0 + edgePad;
    const hi = g1 - edgePad - tagW;
    const c = hi >= lo ? Math.max(lo, Math.min(hi, cand)) : (g0 + g1) / 2 - tagW / 2;
    // 必須落在 gap 內、且不與游標排除帶 [exclLo, exclHi] 重疊。
    if (c >= g0 - 0.5 && c + tagW <= g1 + 0.5 && (c + tagW <= exclLo || c >= exclHi)) {
      const d = Math.abs(c + tagW / 2 - anchorX);
      if (d < bestDist) { bestDist = d; tagX = c; }
    }
  };
  gaps.forEach(([g0, g1]) => {
    consider(exclLo - tagW, g0, g1); // 先試游標左側（預設偏好）
    consider(exclHi, g0, g1);        // 再試游標右側
  });
  if (tagX == null) tagX = exclLo - tagW; // 退路：放游標左側，下面再夾回畫布
  tagX = Math.max(slotMin, Math.min(slotMax - tagW, tagX));
  const tagYtop = Math.max(geometry.top + 1, Math.min(geometry.priceBottom - tagH - 1, hy - tagH / 2));

  // 標籤就騎在水平線上（線從中間穿過），語意清楚不需引線；右側軸緣點一個小點標出實際價位，方便對照右欄。
  ctx.fillStyle = "rgba(245, 196, 90, 0.9)";
  ctx.beginPath();
  ctx.arc(geometry.plotRight + 1, hy, 2.4 * Math.min(scale, 1.6), 0, Math.PI * 2);
  ctx.fill();
  roundRect(ctx, tagX, tagYtop, tagW, tagH, Math.round(5 * scale));
  ctx.fillStyle = "rgb(245, 196, 90)";
  ctx.fill();
  ctx.strokeStyle = "rgba(26, 18, 6, 0.55)";
  ctx.lineWidth = 1;
  roundRect(ctx, tagX + 0.5, tagYtop + 0.5, tagW - 1, tagH - 1, Math.round(5 * scale));
  ctx.stroke();
  ctx.fillStyle = "#1a1206";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, tagX + tagW / 2, tagYtop + tagH / 2 + 1);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";

  // MACD 副圖：在被檢視那根的 DIF/DEA 線上點出對應點（數值顯示在讀數面板）。
  if (geometry.macd && candle.macd) {
    const m = candle.macd;
    const toY = geometry.macd.toY;
    const macdDotR = 3 * Math.min(scale, 1.6);
    if (Number.isFinite(m.dif)) {
      ctx.fillStyle = "#f2f7fc";
      ctx.beginPath();
      ctx.arc(x, toY(m.dif), macdDotR, 0, Math.PI * 2);
      ctx.fill();
    }
    if (Number.isFinite(m.dea)) {
      ctx.fillStyle = "#a78bfa";
      ctx.beginPath();
      ctx.arc(x, toY(m.dea), macdDotR, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function syncZoomSteps(index = -1, count = 0) {
  for (const button of document.querySelectorAll("#zoomSteps button")) {
    const step = button.dataset.zoomStep;
    const blocked = !count || (step === "-1" ? index <= 0 : step !== "lock" && index >= count - 1);
    if (button.getAttribute("aria-disabled") !== String(blocked)) button.setAttribute("aria-disabled", String(blocked));
    if (step === "lock") {
      if (button.getAttribute("aria-pressed") === String(zoomChartState.locked)) continue;
      button.setAttribute("aria-pressed", String(zoomChartState.locked));
      button.title = zoomChartState.locked ? "解除鎖定" : "鎖定十字游標";
    }
  }
}

function updateZoomReadout(index) {
  const box = el.zoomChartReadout;
  const geometry = zoomChartState.geometry;
  if (!box || !geometry) return;
  const candle = geometry.candles[index];
  if (!candle) {
    box.hidden = true;
    return;
  }
  const prev = geometry.candles[index - 1];
  const change = !technicalState.data?.corporateActions?.alert && Number.isFinite(prev?.close) && prev.close > 0
    && Number.isFinite(candle.close) && candle.close > 0 ? candle.close - prev.close : null;
  const changePct = change != null && prev.close ? (change / prev.close) * 100 : null;
  // 台股慣例：漲（紅）跌（綠）。
  const dir = change == null ? "flat" : change > 0 ? "up" : change < 0 ? "down" : "flat";
  const arrow = dir === "up" ? "▲" : dir === "down" ? "▼" : "—";
  const changeText = change == null
    ? "—"
    : `${arrow} ${formatTechnicalValue(Math.abs(change), 2)} (${formatTechnicalValue(Math.abs(changePct), 2)}%)`;
  // 前根收盤可算區間漲跌，無法證明當日觸及漲跌停，尤其是週 K、月 K。
  const vol = Number.isFinite(candle.volumeLots) ? Math.round(candle.volumeLots).toLocaleString("en-US") : "—";
  const hv = (price) => (Number.isFinite(price) ? formatTechnicalValue(price, 2) : "—");
  const tick = (label, value, cls = "") => `<span class="zoom-tick"><em>${label}</em><b class="${cls}">${escapeHtml(String(value))}</b></span>`;
  const macd = candle.macd || {};
  const oscCls = !Number.isFinite(macd.histogram) ? "" : macd.histogram >= 0 ? "is-osc-up" : "is-osc-down";
  const macdRow = (Number.isFinite(macd.histogram) || Number.isFinite(macd.dif) || Number.isFinite(macd.dea))
    ? `<div class="zoom-metrics zoom-macd">
        <span class="zoom-tick"><em>OSC</em><b class="${oscCls}">${escapeHtml(formatTechnicalValue(macd.histogram, 3))}</b></span>
        ${tick("DIF", formatTechnicalValue(macd.dif, 2), "is-dif")}
        ${tick("DEA", formatTechnicalValue(macd.dea, 2), "is-dea")}
      </div>`
    : "";
  const contentKey = [
    technicalState.data?.code,
    technicalState.data?.period,
    index,
    zoomChartState.locked ? 1 : 0,
    candle.date,
    change,
    candle.open,
    candle.high,
    candle.low,
    candle.close,
    candle.volumeLots,
    candle.maShort,
    candle.maMid,
    macd.histogram,
    macd.dif,
    macd.dea,
  ].join("|");
  const contentChanged = contentKey !== zoomChartState.readoutContentKey;
  box.hidden = false;
  if (contentChanged) {
    syncZoomSteps(index, geometry.candles.length);
    zoomChartState.readoutContentKey = contentKey;
    zoomChartState.readoutLayoutKey = "";
    box.classList.toggle("is-up", dir === "up");
    box.classList.toggle("is-down", dir === "down");
    box.classList.toggle("is-flat", dir === "flat");
    box.classList.toggle("is-locked", zoomChartState.locked);
    box.innerHTML = `
      <div class="zoom-readout-head">
        <span class="zoom-readout-date">${escapeHtml(String(candle.date || ""))}</span>
        <span class="zoom-readout-period">${escapeHtml(formatTechnicalPeriod(technicalState.data?.period || "day"))}</span>
        <span class="zoom-readout-lock">已鎖定</span>
      </div>
      <div class="zoom-readout-price">
        <b class="zoom-readout-close">${hv(candle.close)}</b>
        <span class="zoom-readout-change">${changeText}</span>
      </div>
      <div class="zoom-ohl">
        ${tick("開", hv(candle.open))}
        ${tick("高", hv(candle.high), "is-hi")}
        ${tick("低", hv(candle.low), "is-lo")}
      </div>
      <div class="zoom-metrics">
        <span class="zoom-tick zoom-vol"><em>量</em><b>${escapeHtml(vol)}<i>張</i></b></span>
        ${tick("MA5", hv(candle.maShort), "is-ma5")}
        ${tick("MA20", hv(candle.maMid), "is-ma20")}
      </div>
      ${macdRow}
    `;
  }
  positionZoomReadout();
}

// 讀數面板智慧定位：永遠待在價格圖內（避開左側 Y 軸座標與右側價格標籤），
// 並滑動到游標的「對角」角落，才不會擋到正在看的那根 K 棒與十字游標。
function positionZoomReadout() {
  // 石墨外觀將讀值列固定在畫布上方，免除逐次移動時的浮層定位和尺寸量測。
  if (document.documentElement.dataset.theme === "graphite") return;
  const box = el.zoomChartReadout;
  const geometry = zoomChartState.geometry;
  if (!box || !geometry || box.hidden) return;
  const m = Math.round(12 * (geometry.uiScale || 1));
  const plotW = geometry.plotRight - geometry.left;
  const plotH = geometry.priceBottom - geometry.top;
  // 寬度上限縮進圖內，確保左右都不壓到座標／價格標籤。
  const maxW = Math.max(168, Math.min(390, plotW - 2 * m));
  // 太窄（手機）時統計改單欄，長數字（成交量）才不會溢出。
  const narrow = maxW < 240;
  const layoutKey = `${zoomChartState.readoutContentKey}|${Math.round(maxW)}|${narrow ? 1 : 0}`;
  let hw = zoomChartState.readoutWidth;
  let hh = zoomChartState.readoutHeight;
  if (layoutKey !== zoomChartState.readoutLayoutKey || !hw || !hh) {
    box.style.maxWidth = `${maxW}px`;
    box.classList.toggle("is-narrow", narrow);
    hw = box.offsetWidth;
    hh = box.offsetHeight;
    zoomChartState.readoutLayoutKey = layoutKey;
    zoomChartState.readoutWidth = hw;
    zoomChartState.readoutHeight = hh;
    zoomChartState.readoutToolBounds = null;
  }

  const index = zoomChartState.index;
  const candle = geometry.candles[index];
  const cx = geometry.indexToX(index);
  const cy = Number.isFinite(zoomChartState.pointerY)
    ? Math.max(geometry.top, Math.min(geometry.priceBottom, zoomChartState.pointerY))
    : geometry.priceToY(candle ? candle.close : geometry.yToPrice(geometry.top));
  const midX = geometry.left + plotW / 2;
  const midY = geometry.top + plotH / 2;

  // 用門檻做遲滯，避免游標在中線附近時面板來回跳動。
  let side = zoomChartState.hudSide || "L";
  if (cx > midX + plotW * 0.1) side = "L";
  else if (cx < midX - plotW * 0.1) side = "R";
  let vert = zoomChartState.hudVert || "B";
  if (cy > midY + plotH * 0.1) vert = "T";
  else if (cy < midY - plotH * 0.1) vert = "B";
  zoomChartState.hudSide = side;
  zoomChartState.hudVert = vert;

  let leftPx = side === "L" ? geometry.left + m : geometry.plotRight - m - hw;
  let topPx = vert === "T" ? geometry.top + m : geometry.priceBottom - m - hh;
  leftPx = Math.max(4, Math.min(leftPx, geometry.width - hw - 4));

  // 避開浮動的畫線工具列：只要面板水平範圍會疊到工具列，就把上緣壓到它底下。
  // 不限定 vert==='T'：面板很高時即使對齊底部，上緣仍可能頂到工具列（窄螢幕尤其明顯）。
  let minTop = 4;
  let toolBounds = zoomChartState.readoutToolBounds;
  if (!toolBounds && el.zoomChartTools && box.offsetParent) {
    const sRect = box.offsetParent.getBoundingClientRect();
    const tRect = el.zoomChartTools.getBoundingClientRect();
    toolBounds = {
      left: tRect.left - sRect.left,
      right: tRect.right - sRect.left,
      bottom: tRect.bottom - sRect.top,
    };
    zoomChartState.readoutToolBounds = toolBounds;
  }
  if (toolBounds) {
    const overlapsX = leftPx < toolBounds.right + 8 && leftPx + hw > toolBounds.left - 8;
    if (overlapsX) minTop = toolBounds.bottom + 10;
  }
  const topCap = Math.max(minTop, geometry.height - hh - 4);
  topPx = Math.max(minTop, Math.min(topPx, topCap));
  box.style.left = `${Math.round(leftPx)}px`;
  box.style.top = `${Math.round(topPx)}px`;
  box.style.right = "auto";
  box.style.bottom = "auto";
}

function handleZoomPointer(event) {
  const geometry = zoomChartState.geometry;
  const cross = el.zoomCrosshairCanvas;
  if (!zoomChartState.open || !geometry || !cross) return;
  // 鎖定後游標凍結在該根 K 棒，移動／拖曳都不更動，方便把手指移開細看。
  if (zoomChartState.locked) return;
  const rect = cross.getBoundingClientRect();
  const index = geometry.indexFromX(event.clientX - rect.left);
  zoomChartState.index = index;
  zoomChartState.pointerY = event.clientY - rect.top;
  drawZoomCrosshair();
  updateZoomReadout(index);
}

// 點兩下：鎖定／解除鎖定目前這根 K 棒。
function toggleZoomLock() {
  zoomChartState.locked = !zoomChartState.locked;
  drawZoomCrosshair();
  updateZoomReadout(zoomChartState.index);
  showToast(zoomChartState.locked ? "已鎖定這根 K 棒 · 再點兩下解除" : "已解除鎖定");
}

// 鍵盤逐根移動：把游標移到指定 K 棒，水平線對齊該根收盤。
function stepZoomToIndex(target) {
  const geometry = zoomChartState.geometry;
  if (!geometry || !zoomChartState.open) return;
  const index = Math.max(0, Math.min(geometry.candles.length - 1, target));
  zoomChartState.index = index;
  const candle = geometry.candles[index];
  if (candle) zoomChartState.pointerY = geometry.priceToY(candle.close);
  // 移到可視範圍外時，順勢把視窗捲過去（縮放狀態下逐根也能一路看下去）。
  if (index < zoomChartState.viewStart || index > zoomChartState.viewStart + zoomChartState.viewCount - 1) {
    const total = geometry.candles.length;
    let start = index < zoomChartState.viewStart ? index : index - zoomChartState.viewCount + 1;
    start = Math.max(0, Math.min(start, total - zoomChartState.viewCount));
    zoomChartState.viewStart = start;
    redrawZoom();
    return;
  }
  drawZoomCrosshair();
  updateZoomReadout(index);
}

function stepZoomIndex(delta) {
  stepZoomToIndex((zoomChartState.index ?? 0) + delta);
}

function drawTechnicalMacdChart(data, viewStart = 0) {
  const canvas = el.technicalMacdChart;
  if (!canvas) return null;
  const metrics = prepareCanvas(canvas);
  if (!metrics) return null;
  const { context, width, height } = metrics;
  const palette = chartPalette();
  context.clearRect(0, 0, width, height);
  context.fillStyle = palette.background || "#0b1016";
  context.fillRect(0, 0, width, height);

  if (!data?.candles?.length) {
    context.fillStyle = "#b8cadc";
    context.font = "700 16px Microsoft JhengHei, sans-serif";
    context.textAlign = "center";
    context.fillText("等待 MACD 資料", width / 2, height / 2);
    return;
  }

  const candles = data.candles.slice(viewStart);
  // 與主圖使用相同左右邊界，讓上下兩張圖的 K 棒位置對齊。
  const { graphite, left, right, plotRight, chartWidth, labelX } = technicalPlotLayout(width, height, false);
  const top = graphite ? 12 : 48;
  const bottom = height - (graphite ? 12 : 22);
  const step = chartWidth / Math.max(1, candles.length - 1);
  const candleWidth = Math.max(1, Math.min(9, step * 0.62));
  const macdValues = candles.flatMap((item) => [item.macd?.dif, item.macd?.dea, item.macd?.histogram]).filter(Number.isFinite);

  if (!macdValues.length) {
    context.fillStyle = "#b8cadc";
    context.font = "700 16px Microsoft JhengHei, sans-serif";
    context.textAlign = "center";
    context.fillText("MACD 資料不足", width / 2, height / 2);
    return;
  }

  const macdAbs = Math.max(...macdValues.map((value) => Math.abs(value)), 0.01);
  const macdMid = (top + bottom) / 2;
  const macdToY = (value) => macdMid - (value / macdAbs) * ((bottom - top) * 0.44);
  const indexToX = (index) => left + index * step;

  const last = candles.at(-1)?.macd || {};
  context.fillStyle = "#d8e6f3";
  context.font = "700 13px 'Stock1 Plex Mono', IBM Plex Mono, Microsoft JhengHei, sans-serif";
  context.textAlign = "left";
  if (graphite) {
    // 圖例與讀值在 DOM，圖內只標刻度。零軸須與正負柱交界精確對齊。
    context.textAlign = "right";
    context.fillStyle = palette.axis;
    for (const value of [macdAbs, 0, -macdAbs]) {
      context.fillText(formatTechnicalValue(value, 3), left - 8, macdToY(value) + 4, left - 10);
    }
  } else {
    context.fillText(`最新 OSC ${formatTechnicalValue(last.histogram, 4)}`, left, 16);
    drawTechnicalCanvasLegend(context, [
      { label: "DIF 白線", color: "#f2f7fc", width: 3 },
      { label: "DEA 紫線", color: "#a78bfa", width: 3 },
      { label: "OSC 柱", color: palette.oscUp, width: 5 },
    ], left + 162, 16, plotRight - 8);
  }

  const gridPad = graphite ? (bottom - top) * 0.06 : 0;
  drawTechnicalGrid(context, left, right, top + gridPad, bottom - gridPad, width, graphite ? 2 : 3);
  drawTechnicalLabelLane(context, plotRight, top, bottom, width);
  context.strokeStyle = "rgba(255,255,255,0.32)";
  context.lineWidth = 1;
  context.beginPath();
  context.moveTo(left, macdMid);
  context.lineTo(plotRight, macdMid);
  context.stroke();

  candles.forEach((candle, index) => {
    const hist = candle.macd?.histogram;
    if (!Number.isFinite(hist)) return;
    const x = indexToX(index);
    context.fillStyle = hist >= 0 ? palette.oscUp : palette.oscDown;
    context.fillRect(x - candleWidth / 2, Math.min(macdMid, macdToY(hist)), candleWidth, Math.max(1, Math.abs(macdMid - macdToY(hist))));
  });
  drawTechnicalSeries(context, candles.map((item) => item.macd?.dif), indexToX, macdToY, "#f2f7fc", 2);
  drawTechnicalSeries(context, candles.map((item) => item.macd?.dea), indexToX, macdToY, "#a78bfa", 2.4);

  const macdLaneMarkers = [];
  if (Number.isFinite(last.histogram)) {
    macdLaneMarkers.push({
      label: "柱",
      value: formatTechnicalValue(last.histogram, 2),
      price: last.histogram,
      color: last.histogram >= 0 ? palette.oscUp : palette.oscDown,
      primary: true,
    });
  }
  if (Number.isFinite(last.dif)) {
    macdLaneMarkers.push({ label: "DIF", value: formatTechnicalValue(last.dif, 2), price: last.dif, color: "#f2f7fc" });
  }
  if (Number.isFinite(last.dea)) {
    macdLaneMarkers.push({ label: "DEA", value: formatTechnicalValue(last.dea, 2), price: last.dea, color: "#a78bfa" });
  }
  drawTechnicalRightLane(context, macdLaneMarkers, {
    top,
    bottom,
    plotRight,
    labelX,
    valueToY: macdToY,
    graphite,
    maxBadgeWidth: graphite ? width - labelX - 4 : width - plotRight - 16,
  });

  if (graphite) return;
  context.fillStyle = "#b8cadc";
  context.font = "700 12px 'Stock1 Plex Mono', IBM Plex Mono, Microsoft JhengHei, sans-serif";
  context.textAlign = "left";
  context.fillText(`最新 DIF ${formatTechnicalValue(last.dif, 4)}   DEA ${formatTechnicalValue(last.dea, 4)}`, left, height - 8, width - left - 8);
}

function drawTechnicalGrid(context, left, right, top, bottom, width, count) {
  context.strokeStyle = "rgba(255,255,255,0.08)";
  context.lineWidth = 1;
  for (let index = 0; index <= count; index += 1) {
    const y = top + ((bottom - top) / count) * index;
    context.beginPath();
    context.moveTo(left, y);
    context.lineTo(width - right, y);
    context.stroke();
  }
}

function clampChartValue(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function drawTechnicalLabelLane(context, plotRight, top, bottom, width) {
  context.save();
  context.fillStyle = "rgba(255,255,255,0.025)";
  context.fillRect(plotRight + 1, top, width - plotRight - 2, bottom - top);
  context.strokeStyle = "rgba(255,255,255,0.12)";
  context.setLineDash([3, 5]);
  context.beginPath();
  context.moveTo(plotRight, top);
  context.lineTo(plotRight, bottom);
  context.stroke();
  context.restore();
}

function drawRightLaneTick(context, plotRight, y, color, options = {}) {
  const minY = options.minY ?? 0;
  const maxY = options.maxY ?? 9999;
  const tickY = clampChartValue(y, minY, maxY);
  const startX = plotRight + (options.offsetX ?? 8);
  const length = options.length ?? 24;
  context.save();
  context.strokeStyle = color;
  context.lineWidth = options.lineWidth ?? 3;
  context.lineCap = "round";
  if (options.dash) context.setLineDash(options.dash);
  context.beginPath();
  context.moveTo(startX, tickY);
  context.lineTo(startX + length, tickY);
  context.stroke();
  if (options.dot) {
    context.fillStyle = color;
    context.beginPath();
    context.arc(startX + length + 5, tickY, 3.5, 0, Math.PI * 2);
    context.fill();
  }
  if (options.text) {
    const font = options.font || "700 12px 'Stock1 Plex Mono', IBM Plex Mono, Microsoft JhengHei, sans-serif";
    context.setLineDash([]);
    context.font = font;
    context.textAlign = "left";
    context.textBaseline = "middle";
    const text = String(options.text);
    const textX = startX + length + 7;
    const textWidth = Math.ceil(context.measureText(text).width);
    context.fillStyle = "rgba(8,12,16,0.72)";
    roundRect(context, textX - 4, tickY - 10, textWidth + 8, 20, 5);
    context.fill();
    context.fillStyle = options.textColor || color;
    context.fillText(text, textX, tickY + 0.5);
  }
  context.restore();
  return tickY;
}

function layoutRightLaneMarkers(markers, minY, maxY, gap = 33) {
  const sorted = markers
    .map((marker, index) => ({
      ...marker,
      index,
      y: clampChartValue(marker.y, minY, maxY),
    }))
    .sort((a, b) => a.y - b.y);

  sorted.forEach((marker, index) => {
    if (index === 0) return;
    marker.y = Math.max(marker.y, sorted[index - 1].y + gap);
  });

  for (let index = sorted.length - 1; index >= 0; index -= 1) {
    const marker = sorted[index];
    marker.y = clampChartValue(marker.y, minY, maxY);
    if (index < sorted.length - 1) {
      marker.y = Math.min(marker.y, sorted[index + 1].y - gap);
    }
    marker.y = clampChartValue(marker.y, minY, maxY);
  }

  return sorted;
}

// 把右側所有價位標籤（收盤、壓力、支撐、費波）收進同一條標籤欄：
// 自動錯開避免互相重疊，再用折線把標籤連回實際價位。
function drawTechnicalRightLane(context, markers, lane) {
  const scale = lane.scale || 1;
  const px = (value) => Math.round(value * scale);
  const inset = lane.graphite ? px(13) : 15;
  const gap = lane.graphite ? px(25) : px(28);
  let usable = (markers || []).filter((marker) => Number.isFinite(marker.price));
  if (lane.graphite) {
    // 橫放時只排下能完整顯示的標籤，依序保留收、壓、撐、均線和回撤。
    // 移出可視價格區間的價位不吸附在圖框上，避免被誤認為區間極值。
    const capacity = Math.max(0, 1 + Math.floor((lane.bottom - lane.top - inset * 2) / gap));
    usable = usable.filter(marker => {
      const y = lane.valueToY(marker.price);
      return y >= lane.top && y <= lane.bottom;
    }).slice(0, capacity);
  }
  if (!usable.length) return null;
  const entries = usable.map((marker) => ({
    ...marker,
    anchorY: clampChartValue(lane.valueToY(marker.price), lane.top + 2, lane.bottom - 2),
    y: lane.valueToY(marker.price),
  }));
  const maxBadgeWidth = Math.max(px(40), lane.maxBadgeWidth || 999);
  const innerPad = px(lane.graphite ? 8 : 12);
  const textOf = (m) => `${m.label} ${m.value}`;
  const fontFor = (m, fp) => `700 ${m.primary ? fp + 1 : fp}px 'Stock1 Plex Mono', IBM Plex Mono, Microsoft JhengHei, sans-serif`;
  const widestText = (fp) => {
    let w = 0;
    entries.forEach((m) => { context.font = fontFor(m, fp); w = Math.max(w, Math.ceil(context.measureText(textOf(m)).width)); });
    return w;
  };
  // 自動縮字：把最寬的標籤（多半是回撤價）縮到塞得進欄位，確保連小數都完整、不被切。
  // 下限用「絕對」小字級（不隨 uiScale 放大），這樣高價股的長標籤（如「0.382 486.8」）也縮得進去。
  let fontPx = px(13);
  const floorPx = 12;
  let maxTextW = widestText(fontPx);
  while (maxTextW + innerPad > maxBadgeWidth && fontPx > floorPx) {
    fontPx -= 1;
    maxTextW = widestText(fontPx);
  }
  // 統一徽章寬度＝最寬標籤所需寬（夾在欄位內），讓整排徽章對齊、右緣不超出畫布。
  const badgeWidth = Math.min(maxBadgeWidth, maxTextW + innerPad);
  const laidOut = layoutRightLaneMarkers(entries, lane.top + inset, lane.bottom - inset, gap);
  const heightOf = m => lane.graphite ? px(m.primary ? 24 : 21) : px(m.primary ? 27 : 24);
  laidOut.forEach((marker) => {
    const isPrimary = Boolean(marker.primary);
    const text = textOf(marker);
    context.save();

    context.strokeStyle = marker.color;
    context.globalAlpha = isPrimary ? 0.9 : 0.6;
    context.lineWidth = isPrimary ? 1.6 : 1.1;
    if (marker.dash) context.setLineDash(marker.dash);
    const elbowX = lane.labelX - 6;
    context.beginPath();
    context.moveTo(lane.plotRight + 1, marker.anchorY);
    context.lineTo(elbowX, marker.anchorY);
    context.lineTo(elbowX, marker.y);
    context.lineTo(lane.labelX - 1, marker.y);
    context.stroke();
    context.setLineDash([]);

    context.globalAlpha = 1;
    context.fillStyle = marker.color;
    context.beginPath();
    context.arc(lane.plotRight + 1, marker.anchorY, (isPrimary ? 3.6 : 3) * Math.min(scale, 1.5), 0, Math.PI * 2);
    context.fill();

    const badgeHeight = heightOf(marker);
    const badgeY = marker.y - badgeHeight / 2;
    const badgeRadius = px(lane.graphite ? 4 : 6);
    context.fillStyle = marker.background || "rgba(10, 15, 21, 0.94)";
    roundRect(context, lane.labelX, badgeY, badgeWidth, badgeHeight, badgeRadius);
    context.fill();
    context.strokeStyle = marker.color;
    context.globalAlpha = isPrimary ? 0.95 : 0.7;
    context.lineWidth = Math.max(1, scale * 0.9);
    roundRect(context, lane.labelX + 0.5, badgeY + 0.5, badgeWidth - 1, badgeHeight - 1, badgeRadius);
    context.stroke();
    context.globalAlpha = 1;

    // 文字裁切在徽章內：即使極端情況也不會溢出畫布把小數切掉。
    context.save();
    roundRect(context, lane.labelX, badgeY, badgeWidth, badgeHeight, badgeRadius);
    context.clip();
    context.font = fontFor(marker, fontPx);
    context.fillStyle = marker.textColor || marker.color;
    context.textAlign = "left";
    context.textBaseline = "middle";
    if (lane.graphite) context.fillText(text, lane.labelX + innerPad / 2, marker.y + 0.5, badgeWidth - innerPad);
    else context.fillText(text, lane.labelX + px(6), marker.y + 0.5);
    context.restore();

    context.restore();
  });
  // 回傳各徽章中心 y 與高度，供放大圖游標讀數「智慧避讓」不蓋到這些靜態標籤。
  return { labelX: lane.labelX, badgeWidth, fontPx, badges: laidOut.map((m) => ({ y: m.y, h: heightOf(m) })) };
}

function drawRightLaneBadge(context, text, x, y, options = {}) {
  const font = options.font || "700 12px 'Stock1 Plex Mono', IBM Plex Mono, Microsoft JhengHei, sans-serif";
  const height = options.height || 27;
  const minY = options.minY ?? 0;
  const maxY = options.maxY ?? 9999;
  context.save();
  context.font = font;
  const width = Math.max(options.minWidth || 42, Math.ceil(context.measureText(text).width) + 15);
  const top = clampChartValue(y - height / 2, minY, Math.max(minY, maxY - height));
  context.fillStyle = options.background || "rgba(45,50,57,0.92)";
  roundRect(context, x, top, width, height, 6);
  context.fill();
  if (options.border) {
    context.strokeStyle = options.border;
    context.lineWidth = 1;
    roundRect(context, x + 0.5, top + 0.5, width - 1, height - 1, 6);
    context.stroke();
  }
  context.fillStyle = options.color || "#ffffff";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(text, x + width / 2, top + height / 2 + 0.5);
  context.restore();
  return { x, y: top, width, height };
}

function drawTechnicalSeries(context, values, indexToX, valueToY, color, width = 2) {
  context.strokeStyle = color;
  context.lineWidth = width;
  context.beginPath();
  let started = false;
  values.forEach((value, index) => {
    if (!Number.isFinite(value)) return;
    const x = indexToX(index);
    const y = valueToY(value);
    if (!started) {
      context.moveTo(x, y);
      started = true;
    } else {
      context.lineTo(x, y);
    }
  });
  if (started) context.stroke();
}

function drawTechnicalTrendLine(context, line, indexToX, priceToY, length, color, label, lane = {}) {
  if (!line?.points?.length || (lane.graphite && line.points[0].index >= length)) return;
  const startIndex = line.points[0].index;
  const endIndex = length - 1;
  const x1 = indexToX(startIndex);
  const y1 = priceToY(line.slope * startIndex + line.intercept);
  const x2 = indexToX(endIndex);
  const y2 = priceToY(line.slope * endIndex + line.intercept);
  context.save();
  context.strokeStyle = color;
  context.lineWidth = lane.graphite ? 1.7 : 2.5;
  context.shadowColor = color;
  context.shadowBlur = lane.graphite ? 0 : 7;
  context.setLineDash(lane.graphite && label === "支撐" ? [3, 4] : [9, 6]);
  context.beginPath();
  context.moveTo(x1, y1);
  context.lineTo(x2, y2);
  context.stroke();
  context.restore();
  context.setLineDash([]);
  if (lane.labelX) {
    const connectorEnd = lane.showTick === false && Number.isFinite(lane.plotRight)
      ? lane.plotRight + 1
      : lane.labelX - 4;
    context.strokeStyle = color;
    context.lineWidth = 1;
    context.beginPath();
    context.moveTo(x2, y2);
    context.lineTo(connectorEnd, y2);
    context.stroke();
    if (lane.compact) {
      if (lane.showTick !== false) {
        const valueText = formatTechnicalValue(line.slope * endIndex + line.intercept);
        drawRightLaneTick(context, lane.plotRight ?? lane.labelX - 8, y2, color, {
          minY: lane.top + 4,
          maxY: lane.bottom - 4,
          length: 8,
          lineWidth: 3,
          dot: true,
          text: valueText,
          textColor: color,
        });
      }
      return;
    }
    drawRightLaneBadge(context, label, lane.labelX, y2, {
      background: "rgba(13,18,24,0.82)",
      border: color,
      color,
      minWidth: 36,
      height: 22,
      minY: lane.top + 4,
      maxY: lane.bottom - 4,
      font: "700 12px Microsoft JhengHei, sans-serif",
    });
  }
}

function drawTechnicalFibonacci(context, fibonacci, left, right, priceToY, lane = {}) {
  if (!fibonacci?.active) return;
  context.font = "700 12px 'Stock1 Plex Mono', IBM Plex Mono, Microsoft JhengHei, sans-serif";
  const labels = fibonacci.levels
    .map((level, index) => ({ level, index, y: priceToY(level.price) }))
    .sort((a, b) => a.y - b.y);
  const minY = (lane.top ?? 0) + 18;
  const maxY = (lane.bottom ?? 9999) - 18;
  labels.forEach((item, index) => {
    if (index > 0 && item.y - labels[index - 1].labelY < 19) {
      item.labelY = labels[index - 1].labelY + 19;
    } else {
      item.labelY = item.y;
    }
  });
  for (let index = labels.length - 1; index >= 0; index -= 1) {
    const item = labels[index];
    item.labelY = clampChartValue(item.labelY, minY, maxY);
    if (index < labels.length - 1 && labels[index + 1].labelY - item.labelY < 19) {
      item.labelY = labels[index + 1].labelY - 19;
    }
    item.labelY = clampChartValue(item.labelY, minY, maxY);
  }
  labels.sort((a, b) => a.index - b.index).forEach(({ level, y, labelY }) => {
    context.strokeStyle = level.near ? "rgba(157,124,255,0.88)" : "rgba(157,124,255,0.34)";
    context.lineWidth = level.near ? 2 : 1;
    context.setLineDash(level.near ? [] : [2, 7]);
    context.beginPath();
    context.moveTo(left, y);
    context.lineTo(right, y);
    context.stroke();
    context.setLineDash([]);
    const labelText = `${level.ratio} ${formatTechnicalValue(level.price)}`;
    if (lane.labelX) {
      if (lane.compact && lane.showTicks === false) return;
      context.strokeStyle = "rgba(157,124,255,0.48)";
      context.lineWidth = 1;
      context.beginPath();
      context.moveTo(right, y);
      context.lineTo(lane.labelX - 3, labelY);
      context.stroke();
      if (lane.compact) {
        drawRightLaneTick(context, lane.plotRight ?? right, labelY, level.near ? "#d8ccff" : "#9d7cff", {
          minY,
          maxY,
          length: level.near ? 27 : 19,
          lineWidth: level.near ? 4 : 2,
          dash: level.near ? null : [3, 5],
        });
        return;
      }
      drawRightLaneBadge(context, labelText, lane.labelX, labelY, {
        background: level.near ? "rgba(64,45,130,0.86)" : "rgba(28,24,45,0.82)",
        border: level.near ? "rgba(216,204,255,0.72)" : "rgba(157,124,255,0.35)",
        color: level.near ? "#f1ebff" : "#cfc1ff",
        minWidth: 64,
        height: 22,
        minY,
        maxY,
        font: "700 11px 'Stock1 Plex Mono', IBM Plex Mono, Microsoft JhengHei, sans-serif",
      });
    }
  });
}

// 個股明細的「到價提醒」盒：目前這檔的提醒清單＋新增表單。
// 使用者輸入到一半時不重繪（同公司簡介的作法），避免 10 秒輪詢吃掉打到一半的數字。
function renderPriceAlertBox(stock) {
  const box = el.priceAlertBox;
  if (!box) return;
  if (!stock) {
    box.hidden = true;
    box.innerHTML = "";
    return;
  }
  const draft = box.querySelector("[data-alert-form]");
  const sameStock = draft && authState.user && draft.dataset.alertCode === stock.code;
  if (box.contains(document.activeElement) && (sameStock || (!draft && !authState.user))) return;
  box.hidden = false;
  box.classList.toggle("is-help-open", detailSheetState.alertHelpOpen);
  const alerts = alertsForCode(stock.code);
  const rows = alerts
    .map((alert) => `
      <div class="alert-row ${alert.triggeredAt ? "is-done" : ""}">
        <span class="alert-cond">${alertDirection(alert)} ${formatNumber(alert.price)}</span>
        <span class="alert-state">${alert.triggeredAt ? `已觸發 ${escapeHtml(formatLocalTime(alert.triggeredAt))}` : "等待中"}</span>
        <button class="alert-del" data-alert-remove="${escapeHtml(alert.id)}" type="button" aria-label="刪除這個提醒">刪除</button>
      </div>
    `)
    .join("");
  const broker = getSelectedSource() === "broker";
  // 與「更多 → 訊號提醒」同一份事實（tests/frontend/background-price-alerts 釘住的兩條路）：
  // 前景每 10 秒；分頁切到背景改走背景監看（只抓有提醒的檔、盤中最快 30 秒一輪、發桌面通知）；瀏覽器整個關掉就收不到。
  const phase = getQuoteSessionPhase();
  const backgroundNote = "；切到背景改為只監看有提醒的檔、盤中最快 30 秒一輪並發桌面通知；瀏覽器整個關掉就收不到（沒有伺服器推播）";
  const runtimeHint = !broker
    ? phase === "open"
      ? `頁面顯示於前景時每 10 秒用最新即時價判斷${backgroundNote}`
      : `頁面顯示於前景時每 10 秒用最新行情判斷（目前非盤中，只有${quotePriceNoun(phase)}，不會有新成交）${backgroundNote}`
    : "券商模式不自動輪詢，快照須手動更新。開啟富邦逐筆後，前景依本檔新成交判斷，斷線後穿越重新取樣";
  const clockNote = authState.user ? alertClockNote(stock) : "";
  box.innerHTML = `
    <div class="alert-head">
      <strong>到價提醒</strong>
      <span class="alert-mode">${!authState.user ? "需登入" : broker ? "快照／逐筆" : phase === "open" ? "前景約 10 秒查詢" : "等候開盤"}</span>
      <button type="button" class="alert-help-toggle" data-alert-help aria-expanded="${detailSheetState.alertHelpOpen ? "true" : "false"}" aria-label="到價提醒怎麼運作">ⓘ</button>
      <small>${authState.user ? `${runtimeHint}。只採用提醒建立後、時間在兩分鐘內的成交報價。參考價、Yahoo 備援與收盤價不觸發。觸發一次即停。` : "登入後可建立到價提醒；提醒依帳號保存"}</small>
    </div>
    ${clockNote ? `<p class="alert-clock">${escapeHtml(clockNote)}</p>` : ""}
    ${rows}
    ${authState.user ? `
      <form class="alert-form" data-alert-form data-alert-code="${escapeHtml(stock.code)}">
        <select name="op" aria-label="提醒條件">
          <option value=">=">漲到</option>
          <option value="<=">跌到</option>
          <option value="cross-up">向上穿越</option>
          <option value="cross-down">向下穿越</option>
        </select>
        <input name="price" type="number" step="0.01" min="0.01" inputmode="decimal" placeholder="目標價" aria-label="目標價" required />
        <button type="submit">新增</button>
      </form>
      <small class="cross-hint" hidden>穿越需先看到目標另一側的成交價，再到達或越過目標。缺價或斷線後重新取樣。</small>` : `<button class="more-primary" data-login-alerts type="button">登入後建立提醒</button>`}
  `;
  // 行情刷新或切換分類時保留同一檔未送出的目標價。換股與登出不帶入草稿。
  if (sameStock) {
    box.querySelector("[data-alert-form]").replaceWith(draft);
    updateCrossHint(draft);
  }
}

// 沿用庫存風險的時間容許值。報價時間較早也可能只是這段時間沒有新成交。
function quoteTimeWarning(stamp, nowMs) {
  const issue = Stock1Quotes.quoteIssue(stamp, nowMs);
  if (issue === "ahead") return "時間異常";
  if (issue === "late") return "舊報價";
  return issue ? "時間不明" : "";
}

// 時鐘讓提醒暫停或經過校正時要說出來，否則畫面看起來只像還沒到價。
function alertClockNote(stock) {
  const stamp = Stock1Risk.quoteStamp(stock?.asOf);
  if (["realtime", "broker-realtime"].includes(stock?.sourceKind) && stamp?.timed
      && stamp.ms > marketNow() + CLOCK_TOLERANCE_MS) {
    return `報價時間比${serverClock ? "" : "裝置或"}主機時鐘快，這檔提醒暫停。請校正電腦時間`;
  }
  const offset = serverClockOffset();
  if (Math.abs(offset) <= CLOCK_TOLERANCE_MS) return "";
  const seconds = Math.round(Math.abs(offset) / 1000);
  return `裝置時鐘${offset > 0 ? "慢" : "快"}約 ${seconds < 120 ? `${seconds} 秒` : `${Math.round(seconds / 60)} 分鐘`}，提醒已改用伺服器時間判斷`;
}

function getQuoteDisplayContext(stock, now = new Date(marketNow())) {
  const noLive = stock?.priceStale === true;
  const sourceKind = stock?.sourceKind || "";
  const stamp = Stock1Risk.quoteStamp(stock?.asOf);
  const quoteDate = stamp?.day || extractIsoDate(stock?.asOf);
  const today = getTaiwanClockParts(now).isoDate;
  const realtimeSource = sourceKind === "realtime" || sourceKind === "broker-realtime";
  const staleByDate = Boolean(realtimeSource && quoteDate && quoteDate !== today);
  const warning = realtimeSource && isTaiwanRegularSession(now) ? quoteTimeWarning(stamp, now.getTime()) : "";
  let label;
  if (stock?.quoteMissing) {
    label = positivePriceOrNull(stock.price) === null ? "本輪缺價" : "本輪缺價・前次報價";
  } else if (referencePrice(stock)) {
    label = "MIS 參考價" + (warning ? "・" + warning : "");
  } else if (stock?.priceOrigin === "broker-close") {
    label = "券商收盤價";
  } else if (stock?.priceOrigin === "daily-close" && noLive) {
    label = quoteDate ? `${compactDateLabel(quoteDate)} 收盤` : "最近收盤";
  } else if (noLive) {
    label = isTaiwanRegularSession(now)
      ? "暫無即時成交・顯示昨收"
      : quoteDate
        ? `${compactDateLabel(quoteDate)} 收盤`
        : "最近收盤";
  } else if (warning === "時間異常") {
    label = warning;
  } else if (staleByDate) {
    label = `最後成交 ${compactDateLabel(quoteDate)}`;
  } else if (warning) {
    label = warning === "舊報價" ? `${Math.floor((now.getTime() - stamp.ms) / 60000)} 分鐘前報價` : warning;
  } else if (stock?.priceOrigin === "yahoo" || /^Yahoo/.test(stock?.source)) {
    label = "Yahoo 備援";
  } else if (realtimeSource && quoteDate === today && !isTaiwanRegularSession(now)) {
    label = "最後成交";
  } else if (sourceKind === "daily-close" && quoteDate && quoteDate !== today) {
    label = `${compactDateLabel(quoteDate)} 收盤`;
  } else {
    label = {
      "realtime": "盤中即時",
      "daily-close": "今日收盤",
      "broker-realtime": "券商即時",
      "overnight-signal": "訊號日收盤",
      "technical-history": stock?.technicalPeriod === "week" ? "歷史週K" : stock?.technicalPeriod === "month" ? "歷史月K" : "歷史日K",
    }[sourceKind] || "官方資料";
  }
  return { label, noLive, staleByDate, stale: Boolean(nonTradePrice(stock) || noLive || staleByDate || warning || sourceKind === "daily-close") };
}

function getDetailScreenContext(stock) {
  if (state.screen !== "surveillance" || !surveillanceBoardState.data || !stock?.code) return "";
  const tab = state.surveillanceTab;
  const visible = survVisibleList(surveillanceBoardState.data[tab] || [], tab);
  return visible.some((item) => item.code === stock.code) ? "" : "不在目前篩選";
}

// 明細面板的「注意／處置／全額交割」說明（2026-09-16 使用者問「為什麼注意？要注意什麼？」）：
// 為什麼＝交易所公布的原文（注意交易資訊／處置期間），要注意什麼＝白話講交易限制與升級風險。只顯示、不下判斷。
// 交易所的注意交易資訊原文常把多款黏成一段（「…漲幅達35.88%(第一款)最近三十個營業日…(第二款)…(第四款)」），
// 在「(第X款)」處切成一款一條；沒有款號的原文原樣一段。只切字串、不改內容。
function splitAttentionReason(text) {
  const source = String(text || "").replace(/\s+/g, " ").trim();
  if (!source) return [];
  const marker = /[（(]第[一二三四五六七八九十百]+款[)）]/g;
  const trim = (part) => part.replace(/^[、，,;；。 ]+|[、，,;；。 ]+$/g, "");
  const items = [];
  let last = 0;
  for (const match of source.matchAll(marker)) {
    items.push({ clause: match[0].slice(1, -1), text: trim(source.slice(last, match.index)) });
    last = match.index + match[0].length;
  }
  const tail = trim(source.slice(last));
  if (tail) items.push({ clause: "", text: tail });
  return items.filter((item) => item.text || item.clause);
}

function renderDetailSurveillance(stock) {
  const box = el.detailSurveillance;
  if (!box) return;
  const info = stock?.surveillance;
  if (!info || !info.kind) {
    box.hidden = true;
    box.innerHTML = "";
    delete box.dataset.key;
    return;
  }
  const key = JSON.stringify([stock.code, info]);
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  box.hidden = false;
  const stats = [];
  let why;
  let whyList = "";
  let what = "";
  if (info.kind === "attention") {
    if (Number(info.count) > 1) stats.push(`累計 ${info.count} 次`);
    if (Number(info.daysOnList) > 1) stats.push(`連 ${info.daysOnList} 天`);
    const reasonItems = splitAttentionReason(info.reason);
    if (reasonItems.length >= 2) {
      // 多款：標籤列只留「為什麼」，下面一款一條
      whyList = `<ol class="detail-surv-list">${reasonItems.map((item) => `<li>${item.clause ? `<b>${escapeHtml(item.clause)}</b>` : ""}${escapeHtml(item.text)}</li>`).join("")}</ol>`;
      why = " ";
    } else {
      why = info.reason
        ? escapeHtml(info.reason)
        : "交易所今天把它列入「注意交易資訊」（這筆名單沒附具體條款文字）。";
    }
    what = "注意股本身還沒有交易限制，但它是「處置」的前一步：累計次數多或連續多日，交易所可能改列處置——分盤撮合（每 5 或 20 分鐘才成交一次）、買賣先預收款券、多半不能當沖，到時想賣不一定賣得到你要的價位。追高前先想好停損。";
  } else if (info.kind === "disposition") {
    if (Number.isFinite(info.daysToRelease)) stats.push(info.releaseOnNextTradingDay ? "下一交易日出關" : `還有 ${info.daysToRelease} 天出關`);
    why = `交易所已把它列為處置股${info.periodText ? `（${escapeHtml(info.periodText)}）` : ""}：價量連續異常被列管。`;
    what = `${escapeHtml(info.note || "分盤撮合・預收款券・多不可當沖")}。分盤代表每 5 或 20 分鐘才撮合一次，掛單不會即時成交；買賣要先把款券交給券商。處置期滿若未延長，從下一交易日起解除。`;
  } else if (info.kind === "changed") {
    why = "交易所把它列為全額交割（變更交易方法），多因財務或營運疑慮。";
    what = `${escapeHtml(info.note || "預收全額款券")}：買進要先全額付款、賣出要先交付股票，流動性通常較差。`;
  } else {
    why = escapeHtml(info.note || "");
  }
  box.innerHTML = `
    <details>
      <summary class="detail-surv-head">
        <span class="surv-tag is-${escapeHtml(info.kind)}">${escapeHtml(info.label || "")}</span>
        ${info.kind === "disposition" || info.kind === "changed" ? `<b>${escapeHtml(info.note || (info.kind === "changed" ? "預收全額款券" : "分盤撮合"))}</b>` : ""}
        ${stats.length ? `<small>${escapeHtml(stats.join("・"))}</small>` : ""}
        <span class="surv-more">原因與限制</span>
      </summary>
      ${why ? `<p class="detail-surv-why"><strong>為什麼</strong>${why.trim()}</p>` : ""}${whyList}
      ${what ? `<p class="detail-surv-what"><strong>要注意什麼</strong>${what}</p>` : ""}
      <button type="button" class="detail-surv-link" data-go-screen="surveillance">處置看板 ›</button>
    </details>`;
}

// 逐筆成交獨立於整批快照，不能以部分欄位覆蓋高低價、持股估值或其他提醒的樣本。
let brokerTape = null;
function clearTapeSamples(code) {
  for (const alert of priceAlertsState.alerts) {
    if (alert.code === code) crossSamples.delete(alert.id);
  }
}

function watchTapePlan() {
  const list = watchLists[state.watchList];
  if (state.screen !== "watchlist" || !list) return null;
  const alerts = priceAlertsState.alerts.filter(a => a.active && !a.triggeredAt).map(a => a.code);
  const codes = [...new Set([state.selectedCode, ...alerts, ...list])].filter(c => list.has(c));
  return { key: state.watchList + ":" + [...list].join(","), codes: codes.slice(0, 8), total: list.size };
}

function syncWatchTape() {
  const plan = watchTapePlan();
  const show = Boolean(plan && authState.user && getSelectedSource() === "broker");
  if (brokerTape?.multi && (!show || plan.key !== brokerTape.key || !isCurrentAuthScope(brokerTape.scope))) stopBrokerTape();
  document.getElementById("watchTape").hidden = !show;
  document.getElementById("streamToggle").disabled = Boolean(brokerTape?.multi);
  document.getElementById("watchStreamToggle").disabled = Boolean(brokerTape && !brokerTape.multi);
  if (!show) document.getElementById("watchStreamState").textContent = "";
  if (show && !brokerTape?.multi) {
    document.getElementById("watchStreamState").textContent = brokerTape ? "請先停止個股串流"
      : plan.total ? `將訂閱 ${plan.codes.length} / ${plan.total} 檔 · ${plan.codes.join("、")}` : "請先加入自選股";
  }
}

// 匿名、固定空間的樣本窗。跨時鐘差保留負值，不把偏差冒充為零延遲。
function tapeSummary(tape) {
  function stats(key) {
    const values = tape.samples.map(s => s[key]).filter(Number.isFinite).sort((a,b) => a-b);
    const percentile = p => values[Math.ceil(values.length * p) - 1] ?? null;
    return { n: values.length, p50: percentile(.5), p95: percentile(.95), negative: values.filter(v => v < 0).length };
  }
  return {
    schema: 1, source: "broker-stream", requested: tape.entries.size,
    confirmed: [...tape.entries.values()].filter(row => row.ready).length,
    reconnects: tape.retries, accepted: tape.accepted, clockWarnings: tape.warnings,
    activeSymbols: [...tape.entries.values()].filter(row => row.count > 0).length,
    elapsedMs: Math.round(performance.now() - tape.started), windowLimit: 500,
    exchangeToServerMs: stats("server"), exchangeToBrowserMs: stats("browser"),
  };
}

function drawWatchTape(tape) {
  if (brokerTape !== tape || !tape.multi) return;
  const now = marketNow();
  clearTimeout(tape.expiry);
  const waits = [...tape.entries.values()].filter(row => row.last && !row.issue)
    .map(row => row.last + Stock1Quotes.TRADE_MAX_AGE_MS + 1 - now).filter(ms => ms > 0);
  if (waits.length) tape.expiry = setTimeout(() => drawWatchTape(tape), Math.min(...waits));
  const report = tapeSummary(tape);
  const host = document.getElementById("watchStreamRows");
  for (const [code, row] of tape.entries) {
    if (!row.node) {
      row.node = document.createElement("div");
      row.node.innerHTML = "<span></span><b></b><small></small>";
      row.node.firstElementChild.textContent = code + " " + row.name;
      row.node.firstElementChild.title = row.node.firstElementChild.textContent;
      host.append(row.node);
    }
    const stale = row.last && now - row.last > Stock1Quotes.TRADE_MAX_AGE_MS;
    row.node.children[1].textContent = row.price && !row.issue && !stale ? formatQuotePrice(row.price) : "—";
    row.node.lastElementChild.textContent = row.issue || (stale ? "超過 30 秒無新成交" : row.last
      ? new Date(row.last + 28800000).toISOString().slice(11,23) + " · 單量 " + formatNumber(row.size)
      : row.ready ? "已訂閱 · 等待成交" : "等待確認");
  }
  if (tape.feed) document.getElementById("watchStreamState").textContent =
    `已確認 ${report.confirmed} / ${report.requested} 檔 · 清單共 ${tape.total} 檔`;
  const label = v => v.n ? `${v.p50} / ${v.p95} ms（${v.n} 筆）` : "尚無樣本";
  document.getElementById("watchStreamStats").textContent =
    `有成交 ${report.activeSymbols} 檔 · 有效 ${report.accepted} 筆 · 重試 ${report.reconnects} 次 · 時間警示 ${report.clockWarnings} 次。最近 500 筆 P50 / P95，主機 ${label(report.exchangeToServerMs)}，瀏覽器 ${label(report.exchangeToBrowserMs)}。`;
}

function scheduleWatchTape(tape) {
  if (!tape.multi || tape.paint) return;
  tape.paint = setTimeout(() => {
    tape.paint = null;
    drawWatchTape(tape);
  }, 250);
}

function resetTapeRows(tape, reason) {
  for (const [code, row] of tape.entries) {
    clearTapeSamples(code);
    if (reason && !networkOffline) pauseMonitoring(reason, code);
    Object.assign(row, { ready: false, last: 0, issue: reason, price: null });
  }
  if (tape.multi) drawWatchTape(tape);
  else document.getElementById("streamTrade").hidden = true;
}

function stopBrokerTape(reason = "") {
  const tape = brokerTape;
  if (!tape) return;
  brokerTape = null;
  clearTimeout(tape.timer);
  clearTimeout(tape.paint);
  clearTimeout(tape.expiry);
  tape.feed?.close();
  resetTapeRows(tape, "逐筆已停止，快照需手動更新");
  document.getElementById("watchStreamRows").replaceChildren();
  document.getElementById("watchStreamReport").hidden = true;
  document.getElementById("watchStreamStats").textContent = "";
  document.getElementById("watchStreamToggle").textContent = "開啟自選串流";
  document.getElementById("streamToggle").textContent = "開啟串流";
  syncBrokerTape(getSelectedStock());
  document.getElementById(tape.multi ? "watchStreamState" : "streamState").textContent =
    reason || "已停止，提醒改由手動更新判斷";
}

function syncBrokerTape(stock) {
  syncWatchTape();
  const host = document.getElementById("brokerTape");
  const show = Boolean(stock && authState.user && getSelectedSource() === "broker");
  if (brokerTape && !brokerTape.multi && (!show || stock.code !== brokerTape.code || !isCurrentAuthScope(brokerTape.scope))) stopBrokerTape();
  host.hidden = !show || Boolean(brokerTape?.multi);
  if (!show || host.dataset.code !== stock.code) {
    host.dataset.code = show ? stock.code : "";
    document.getElementById("streamState").textContent = show ? "僅限前景，切換個股會停止" : "";
  }
}

function startBrokerTape(multi = false) {
  const stock = getSelectedStock();
  const status = document.getElementById(multi ? "watchStreamState" : "streamState");
  if (!authState.user || getSelectedSource() !== "broker" || (!multi && !stock) || document.hidden || brokerTape) return;
  const plan = multi ? watchTapePlan() : { codes: [stock.code] };
  if (!plan?.codes.length) return;
  if (networkOffline || !window.EventSource) { status.textContent = "目前無法連線，請檢查網路或瀏覽器"; return; }
  if (marketDataController || quoteMonitor.source !== "broker" || !quoteMonitor.received) {
    status.textContent = "請先完成券商行情重新整理";
    return;
  }
  const entries = new Map(plan.codes.map(code => {
    const item = stocks.find(s => s.code === code);
    return [code, { name: item?.name || "", dividend: item?.dividend }];
  }));
  const tape = { ...plan, listId: state.watchList, code: stock?.code, multi, entries, scope: captureAuthScope(), retries: 0,
    samples: [], accepted: 0, warnings: 0, started: performance.now() };
  brokerTape = tape;
  for (const alert of priceAlertsState.alerts) {
    if (entries.has(alert.code) && monitorFor(alert)?.last?.source === "broker") alertMonitoring.delete(alert.id);
  }
  document.getElementById(multi ? "watchStreamToggle" : "streamToggle").textContent = "停止串流";
  document.getElementById("watchStreamReport").hidden = !multi;
  syncBrokerTape(stock);
  const current = () => brokerTape === tape && isCurrentAuthScope(tape.scope) && !document.hidden
    && !networkOffline && getSelectedSource() === "broker"
    && (multi ? state.screen === "watchlist" && state.watchList === tape.listId : getSelectedStock()?.code === tape.code);
  function connect() {
    if (brokerTape !== tape) return;
    if (!current()) return stopBrokerTape();
    resetTapeRows(tape, "");
    status.textContent = "正在訂閱 " + plan.codes.join("、") + "…";
    let feed;
    try { feed = new window.EventSource("/api/broker/stream?code=" + plan.codes.map(encodeURIComponent).join("&code=")); }
    catch { return stopBrokerTape("無法開啟，請重新整理券商行情"); }
    tape.feed = feed;
    const fail = () => {
      if (brokerTape !== tape || feed !== tape.feed) return;
      clearTimeout(tape.timer);
      tape.feed = null;
      feed.close();
      resetTapeRows(tape, "逐筆連線中斷");
      if (!current() || tape.retries >= 3) return stopBrokerTape("串流中斷，請關閉其他訂閱並重新整理券商行情");
      const seconds = 6 * 2 ** tape.retries++;
      status.textContent = "串流中斷，" + seconds + " 秒後重試 · 穿越重新取樣";
      tape.timer = setTimeout(connect, seconds * 1000);
    };
    const arm = () => {
      clearTimeout(tape.timer);
      tape.timer = setTimeout(fail, 25000);
    };
    arm();
    feed.onerror = fail;
    feed.onmessage = event => {
      if (brokerTape !== tape || feed !== tape.feed) return;
      if (!current()) return stopBrokerTape();
      let msg;
      try { msg = JSON.parse(event.data); } catch { return fail(); }
      if (msg?.kind === "heartbeat") {
        arm();
        if (multi) scheduleWatchTape(tape);
        else {
          const row = entries.get(tape.code);
          if (!row.issue && row.last && marketNow() - row.last > Stock1Quotes.TRADE_MAX_AGE_MS) {
            status.textContent = "已訂閱 · 超過 30 秒無新成交";
            document.getElementById("streamTrade").hidden = true;
          }
        }
        return;
      }
      const code = msg?.code;
      const row = entries.get(code);
      if (!row) return fail();
      const pause = reason => {
        arm();
        row.issue = reason;
        pauseMonitoring(reason, code);
        clearTapeSamples(code);
        if (multi) scheduleWatchTape(tape);
        else {
          status.textContent = reason + (row.last ? " · 保留上次有效成交" : "");
        }
      };
      if (msg.kind === "ready") {
        row.ready = true;
        row.issue = "";
        arm();
        if (multi) scheduleWatchTape(tape);
        else status.textContent = "已訂閱 " + code + " · 等待新成交";
        return;
      }
      if (msg.kind === "unconfirmed" && !row.ready) return pause("訂閱未確認，提醒暫停");
      if (!row.ready) return;
      if (msg.kind === "rejected") {
        tape.warnings++;
        return pause(msg.reason === "late" ? "成交落後超過 30 秒，提醒暫停" : "主機時鐘偏慢，提醒暫停");
      }
      if (msg.kind !== "trade" || !Number.isSafeInteger(msg.time) || !Number.isFinite(msg.price) || msg.price <= 0) return;
      const ms = Math.floor(msg.time / 1000);
      const now = marketNow();
      if (ms < row.last || getTaiwanClockParts(new Date(ms)).isoDate !== getTaiwanClockParts(new Date(now)).isoDate) return;
      const issue = Stock1Quotes.timeIssue(ms, now, Stock1Quotes.TRADE_MAX_AGE_MS);
      if (issue) {
        tape.warnings++;
        return pause(issue === "ahead" ? "成交時間比裝置時鐘快，提醒暫停" : "成交落後超過 30 秒，提醒暫停");
      }
      arm();
      Object.assign(row, { last: ms, issue: "", price: msg.price, size: msg.size });
      if (multi) {
        row.count = (row.count || 0) + 1;
        tape.samples[tape.accepted++ % 500] = { server: msg.receivedAt - ms, browser: now - ms };
        scheduleWatchTape(tape);
      } else {
        status.textContent = code + " · 串流中，依成交判斷提醒";
        document.getElementById("streamTrade").hidden = false;
        document.getElementById("streamPrice").textContent = formatQuotePrice(msg.price);
        document.getElementById("streamTime").textContent = new Date(ms + 28800000).toISOString().slice(11, 23) + " · 單量 " + formatNumber(msg.size);
      }
      const trade = { code, name: row.name, price: msg.price, asOf: new Date(ms).toISOString(),
        sourceKind: "broker-realtime", priceOrigin: "broker-stream", source: "富邦逐筆", dividend: row.dividend };
      if (checkPriceAlerts(null, { renderNow: false, trade })) renderLiveDataUpdate();
    };
  }
  connect();
}

document.getElementById("watchStreamDownload").addEventListener("click", () => {
  if (!brokerTape?.multi) return;
  const anchor = document.createElement("a");
  anchor.href = URL.createObjectURL(new Blob([JSON.stringify(tapeSummary(brokerTape), null, 2)], { type: "application/json" }));
  anchor.download = "stream-summary.json";
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(anchor.href), 1000);
});
document.getElementById("watchStreamToggle").addEventListener("click", () => {
  if (brokerTape?.multi) stopBrokerTape();
  else startBrokerTape(true);
});

document.getElementById("streamToggle").addEventListener("click", () => {
  if (brokerTape) stopBrokerTape();
  else startBrokerTape();
});
window.addEventListener("pagehide", () => stopBrokerTape());
document.addEventListener("visibilitychange", () => {
  if (document.hidden) stopBrokerTape("切至背景已停止，回到前景可重新開啟");
});

function publicQuoteAge(stock, now) {
  if (!stock?.official || stock.priceStale || stock.quoteMissing || !positivePriceOrNull(stock.price)) return "";
  const label = { "mis-z":"MIS 成交", yahoo:"Yahoo 備援", "mis-pz":"MIS 參考", "mis-oz":"MIS 參考" }[stock.priceOrigin];
  if (!label || stock.sourceKind !== "realtime") return "";
  const stamp = Stock1Risk.quoteStamp(stock.asOf);
  if (!stamp?.timed) return label + "時間不明";
  const diff = now - stamp.ms;
  if (diff < -2000) return label + "時間超前，請確認時鐘";
  if (stamp.day !== getTaiwanClockParts(new Date(now)).isoDate) return label + " · 非今日報價";
  const seconds = Math.max(0, Math.floor(diff / 1000));
  const age = seconds < 60 ? seconds + " 秒" : Math.floor(seconds / 60) + " 分 " + seconds % 60 + " 秒";
  return `${label} · 距今 ${age}`;
}

function refreshDetailAge(stock = getSelectedStock()) {
  const node = document.getElementById("detailAge");
  const now = marketNow();
  const label = getSelectedSource() === "official" && isTaiwanMarketSession(new Date(now))
    ? publicQuoteAge(stock, now) : "";
  if (node.textContent !== label) node.textContent = label;
  node.hidden = !label;
}

// 明細只讀當下快照和已載入的日 K。昨日以前的收盤基準和含盤中價的 MA5 分開計算。
function detailPulseMetrics(stock, history, day) {
  const price = positivePriceOrNull(stock.price);
  const open = positivePriceOrNull(stock.open);
  const high = positivePriceOrNull(stock.high);
  const low = positivePriceOrNull(stock.low);
  const validOpen = open !== null && (!high || open <= high) && (!low || open >= low);
  const result = {
    openChange: validOpen && price !== null ? (price / open - 1) * 100 : null,
    averageChange: null, volumePercent: null, mean: null, meanVolume: null,
    basis: history?.loading ? "日 K 載入中" : "缺少五筆可核對的先前日 K"
  };
  if (!history?.candles || !day) return result;
  // 日 K 可能已含當日資料，不能把還在累計的量列入分母。
  const days = history.candles.slice(-6).map(bar => ({
    day: Stock1Risk.quoteStamp(bar.date)?.day,
    close: positivePriceOrNull(bar.close),
    volume: finiteNumberOrNull(bar.volumeLots)
  }));
  if (days.at(-1)?.day === day) days.pop();
  const prior = days.slice(-5);
  if (prior.length < 5 || prior.some((bar, i) => !bar.day || bar.day >= day ||
    (i > 0 && bar.day <= prior[i - 1].day))) return result;
  const last = prior.at(-1);
  if (stock.corporateActionBaseline || history.actionAlert) {
    result.basis = "涉及公司行動，暫停跨日比較";
    return result;
  }
  if (last.close === null || last.close !== positivePriceOrNull(stock.previousClose)) {
    result.basis = "最近日 K 收盤與昨收無法核對";
    return result;
  }
  if (price !== null && prior.every(bar => bar.close !== null)) {
    result.mean = average(prior.map(bar => bar.close));
    result.averageChange = (price / result.mean - 1) * 100;
  }
  const total = finiteNumberOrNull(stock.total);
  if (prior.every(bar => bar.volume !== null && bar.volume >= 0)) {
    result.meanVolume = average(prior.map(bar => bar.volume));
    if (result.meanVolume > 0 && total !== null && total >= 0) result.volumePercent = total / result.meanVolume * 100;
  }
  result.basis = `日 K 截至 ${last.day}，五日收盤均價 ${formatQuotePrice(result.mean)}，日均量 ${formatOptionalNumber(result.meanVolume, 1)} 張`;
  return result;
}

function renderDetailPulse(stock, live) {
  const pulse = document.getElementById("detailPulse");
  pulse.hidden = !live;
  if (!live || pulse.dataset.code !== stock?.code) pulse.open = false;
  pulse.dataset.code = stock?.code || "";
  if (!live) return;
  const data = detailPulseMetrics(stock, detailHistoryCache.get(stock.code), Stock1Risk.quoteStamp(stock.asOf)?.day);
  for (const [id, value] of [["pulseOpen", data.openChange], ["pulseAverage", data.averageChange]]) {
    const node = document.getElementById(id);
    node.textContent = formatSignedPercent(value);
    node.className = toneFromNet(value);
  }
  const ratio = data.volumePercent;
  document.getElementById("pulseVolume").textContent = ratio === null ? "--" : formatNumber(ratio, 1) + "%";
  const gauge = document.getElementById("pulseGauge");
  gauge.hidden = ratio === null;
  gauge.style.setProperty("--volume", Math.min(100, ratio / 2) + "%");
  document.getElementById("pulseBasis").textContent = data.basis + "。";
}

function detailFeedInterrupted() {
  return networkOffline || awaitingReconnect || quoteMonitor.failures > 0;
}

function renderDetail({ preserveDrafts = false } = {}) {
  const stock = getSelectedStock();
  syncBrokerTape(stock);
  refreshDetailAge(stock);
  const keepForms = preserveDrafts && stock && el.detailPanel.dataset.stockCode === stock.code;
  el.detailPanel.dataset.stockCode = stock?.code || "";
  if (!keepForms) renderPriceAlertBox(stock);
  renderDetailSurveillance(stock);
  el.detailPanel.classList.toggle("is-empty", !stock);
  const range = document.getElementById("detailRange");
  range.hidden = true;
  const pendingCount = stock ? alertsForCode(stock.code).filter(a => a.active && !a.triggeredAt).length : 0;
  const alertButton = document.getElementById("detailAlert");
  const alertLabel = pendingCount ? "提醒 " + pendingCount + " 筆" : "設提醒";
  if (alertButton.textContent !== alertLabel) alertButton.textContent = alertLabel;
  if (!stock) {
    // 無股票時依實際請求狀態顯示；失敗或終止的空資料不可持續宣稱載入中。
    renderDetailPulse(null, false);
    document.getElementById("watchToggle").disabled = true;
    const loading = !dataState.loadedOnce && !dataState.error;
    const placeholders = {
      detailName: dataState.error ? "行情載入失敗" : loading ? "資料載入中" : "尚無行情資料",
      detailTags: dataState.error ? "請按右下角「重新整理」再試一次。" : loading ? "正在抓官方報價" : "沒有可顯示的標的",
      detailPrice: "--",
      detailChange: "",
    };
    for (const [id, text] of Object.entries(placeholders)) {
      const node = document.getElementById(id);
      if (node) node.textContent = text;
    }
    // 報價還沒進來，不該留著上一檔的漲跌底色與 stale 邊框。
    document.getElementById("priceHero")?.classList.remove("is-up", "is-down", "is-flat", "is-stale");
    return;
  }
  const indicatorAliasMap = {
    主力成交量: "量價摘要",
    量能集中: "量價摘要",
    外資投信: "法人籌碼",
    自營商: "法人籌碼",
    融資融券: "風險提醒",
    布林均線: "技術均線",
  };
  if (indicatorAliasMap[state.indicator]) state.indicator = indicatorAliasMap[state.indicator];
  if (!indicatorLabels.includes(state.indicator)) state.indicator = indicatorLabels[0];
  if (state.detailTab === "K線") state.detailTab = "均線";
  const validDetailTabs = ["即時", "均線", "法人", "基本面"];
  if (!validDetailTabs.includes(state.detailTab)) state.detailTab = "即時";
  const now = new Date(marketNow());
  const quoteContext = getQuoteDisplayContext(stock, now);
  const interrupted = isTaiwanRegularSession(now) && detailFeedInterrupted() && hasWatchTrade(stock);
  const noLive = quoteContext.noLive; // 即時無成交價，顯示的 price 是退回的官方收盤價（不是真現價）
  const changeNum = Number(stock.change) || 0;
  const hasChange = finiteNumberOrNull(stock.change) !== null && positivePriceOrNull(stock.price) !== null;
  const isFlat = !hasChange || Math.abs(changeNum) < 0.005; // 漲跌幅四捨五入後為 0.00% ＝平盤
  // 凌晨／盤後看到上一交易日「最後成交」仍有明確漲跌方向，應維持台股紅漲綠跌；
  // 收盤價仍有相對昨收的有效漲跌；是否即時由上方「收盤」標記揭露。
  // 只有平盤才使用中性色，避免把實際收漲／收跌誤畫成灰色。
  const neutral = isFlat;
  // 原本這裡還有一個 movement，只被下面「第 5 格」的渲染用掉，而那是死碼：
  // .chart-metric.positive 從來沒有可見效果（em 與 strong 各有明確色，會蓋掉繼承來的顏色），
  // 而且就算補上規則也是拿「股價方向」去染總量／週轉／法人合計／殖利率四個不同的東西。
  document.getElementById("detailName").textContent = `${stock.code} ${stock.name}`;
  const exchangeLabel = formatExchangeLabel(stock.exchange);
  const sourceKindLabel = interrupted ? "待更新・前次報價"
    : stock.priceOrigin === "mis-z" && !stock.quoteMissing && quoteContext.label === "盤中即時"
    ? "MIS 成交" : quoteContext.label;
  const tagsEl = document.getElementById("detailTags");
  // 「最後成交 07/24」已經是判讀過的結論，後面再接一次完整時戳「2026/07/24 13:30:00」
  // 等於同一個日期講兩次，格式還不一致，而且在 430px 的欄寬剛好把副標擠成兩行。
  // 結論已含那個日期時只補時間；沒含時保留原樣。完整時戳移到 title。
  // 官方報價的 asOf 是「2026/07/24 13:30:00」；fixture／其他來源可能給 ISO，先轉成本地「MM/DD HH:mm:ss」，
  // 不把「2026-09-07T02:00:00.000Z」這種 UTC 字串印給使用者（手機標題列還會因此折成兩行）。
  const asOfRaw = String(stock.asOf || "");
  const timestamp = Stock1Risk.quoteStamp(asOfRaw);
  const asOfText = timestamp?.timed && /(?:Z|[+-]\d{2}:\d{2})$/.test(asOfRaw)
    ? compactDateLabel(timestamp.day) + " " + new Date(timestamp.ms).toLocaleTimeString("zh-TW", { hourCycle: "h23", timeZone: "Asia/Taipei" })
    : asOfRaw;
  const asOfDateMatch = asOfText.match(/(\d{4})\/(\d{2})\/(\d{2})/);
  const asOfMonthDay = asOfDateMatch ? `${asOfDateMatch[2]}/${asOfDateMatch[3]}` : "";
  const asOfTime = (asOfText.match(/\d{2}:\d{2}/) || [""])[0];
  const asOfLabel = asOfMonthDay && sourceKindLabel.includes(asOfMonthDay) ? asOfTime : asOfText;
  tagsEl.textContent = stock.official
    ? [exchangeLabel, sourceKindLabel, asOfLabel, getDetailScreenContext(stock)].filter(Boolean).join(" ・ ")
    : `${formatStrategyLabel(stock.strategies[0])} ・ ${stock.groups.includes("overnight") ? "隔日沖訊號" : "盤中觀察"} ・ 本機推估`;
  tagsEl.title = stock.official
    ? `資料來源：${stock.source || "官方"}${stock.priceOrigin ? " (" + stock.priceOrigin + ")" : ""}${asOfText ? ` / ${asOfText}` : ""}`
    : "";
  document.getElementById("detailPrice").textContent = formatQuotePrice(stock.price);
  document.getElementById("detailChange").textContent = !hasChange ? "漲跌 --" : noLive
    ? `收盤 ${stock.priceChange !== undefined && stock.priceChange !== null ? `${formatSignedPrice(stock.priceChange)} ` : ""}(${formatSignedPercent(stock.change)})`
    : isFlat
      ? "平盤 0.00%"
      : stock.priceChange !== undefined && stock.priceChange !== null
        ? `${formatSignedPrice(stock.priceChange)} (${formatSignedPercent(stock.change)})`
        : `${stock.change >= 0 ? "▲" : "▼"}${Math.abs(stock.change).toFixed(2)}%`;
  // 漲跌方向與新鮮度都用 class 交給 CSS（與 .market-pill / .chart-zoom-readout 同機制）。
  // 舊寫法是 app.js 唯一一處 inline 顏色，而 #434a56 是全 repo 唯一出現的那個色碼；
  // 更麻煩的是 inline style 會永久遮蔽 CSS 裡的背景規則，樣式沒有辦法覆寫。
  const heroEl = document.getElementById("priceHero");
  heroEl.classList.toggle("is-up", !neutral && changeNum > 0);
  heroEl.classList.toggle("is-down", !neutral && changeNum < 0);
  heroEl.classList.toggle("is-flat", neutral);
  // 新鮮度第一次有視覺編碼：底色仍守台股紅漲綠跌（方向不可被新鮮度蓋掉），
  // 「這不是即時成交」只用琥珀邊框揭露，配色沿用 .market-pill.is-stale。
  heroEl.classList.toggle("is-stale", quoteContext.stale || interrupted);
  // 策略基準收盤：若這檔同時在策略雷達榜單上（多半是從卡片點進來的），把卡片用的「官方收盤（當日凍結）」
  // 並排顯示在即時報價下方，讓使用者一眼看懂上方即時 vs 榜單基準的關係，不必回去卡片對照。
  const basisEl = document.getElementById("detailStrategyBasis");
  if (basisEl) {
    const basis = (strategyState.picks || []).find((pick) => pick.code === stock.code);
    if (basis) {
      const iso = String(basis.asOf || "");
      const monthDay = iso.length >= 10 ? `${iso.slice(5, 7)}/${iso.slice(8, 10)} ` : "";
      const scenarioName = basis.scenario?.name
        ? `${basis.scenario.name}${basis.rank ? ` RANK ${basis.rank}` : ""}`
        : "策略雷達";
      basisEl.innerHTML = `<span class="dsb-tag">📌 ${scenarioName}</span><span class="dsb-body">策略基準：<b>${monthDay}收盤 ${formatNumber(basis.price)}</b>；上方是${escapeHtml(quoteContext.label)}，盤中或跨交易日時兩者不同，屬正常。</span>`;
      basisEl.hidden = false;
    } else {
      basisEl.hidden = true;
      basisEl.innerHTML = "";
    }
  }
  const maTab = detailMovingAverages(stock);
  const maMetric = (label, value) => {
    const tone = maTab.price === null ? "na" : maDiffTone(value);
    return { label, value: formatOptionalNumber(value), tone, flag: maFlag(tone) };
  };
  const institutional = stock.institutional;
  const institutionalStatus = institutionalState.loading
    ? "法人載入中"
    : institutional
      ? `法人 ${institutional.asOf}`
      : institutionalState.error
        ? "法人更新失敗"
        : "法人無資料";
  // 價與均線的差才有方向（均價本身是水準值）。這與同一面板往下約 200px 的「技術均線」指標
  // 用的是同一個判斷（buildIndicatorDetail 的 stock.price >= ma5），兩處顏色從此一致。
  const priceNum = finiteNumberOrNull(stock.price);
  const maDiffTone = (maValue) => (
    priceNum === null || finiteNumberOrNull(maValue) === null ? "na" : metricToneFromNet(priceNum - maValue)
  );
  // 紅綠色盲下 MA 那兩格的顏色是**唯一**的編碼（法人有 +/-、營收 YoY 有 ▲▼，均線什麼都沒有），
  // 所以再給一個文字編碼。用詞與同一面板往下 200px 的「技術均線」指標一致。
  const maFlag = (tone) => (tone === "up" ? "價在上" : tone === "down" ? "價在下" : "");
  // 區間只採用這筆報價的高低，不以走勢樣本代替交易日極值。
  const dayHighNum = positivePriceOrNull(stock.high);
  const dayLowNum = positivePriceOrNull(stock.low);
  // 高＝低（一價到底／漲停鎖死／spark 只有一點）時收盤位置無定義；
  // noLive 時 price 是退回的官方收盤價、不是這一天的成交，兩種情形都不標。
  const canFlagPosition = dayHighNum !== null && dayLowNum !== null
    && dayHighNum > dayLowNum && priceNum !== null && !noLive
    && priceNum >= dayLowNum && priceNum <= dayHighNum;
  const intraday = ["realtime", "broker-realtime"].includes(stock.sourceKind);
  const liveRange = hasWatchTrade(stock) && !interrupted && !quoteContext.stale && isTaiwanRegularSession(now);
  renderDetailPulse(stock, liveRange);
  if (canFlagPosition && !stock.quoteMissing && (liveRange || stock.sourceKind === "daily-close")) {
    const position = (priceNum - dayLowNum) / (dayHighNum - dayLowNum) * 100;
    range.style.setProperty("--position", position + "%");
    const opening = positivePriceOrNull(stock.open);
    const inRange = opening !== null && opening >= dayLowNum && opening <= dayHighNum;
    range.classList.toggle("has-opening", inRange);
    if (inRange) range.style.setProperty("--opening", ((opening - dayLowNum) / (dayHighNum - dayLowNum)) * 100 + "%");
    document.getElementById("detailGap").textContent = "距高 " + formatNumber(dayHighNum - priceNum);
    document.getElementById("rangePrevious").textContent = (stock.corporateActionBaseline ? "除權息基準 " : "昨收 ") + formatQuotePrice(stock.previousClose);
    document.getElementById("rangePosition").textContent = (liveRange ? "區間位置 " : "收盤位置 ") + formatNumber(position, 1) + "%";
    range.title = "最低價為 0%，最高價為 100%";
    range.hidden = false;
  }
  const atDayHigh = canFlagPosition && Math.abs(priceNum - dayHighNum) < 1e-9;
  const atDayLow = canFlagPosition && Math.abs(priceNum - dayLowNum) < 1e-9;
  // 「張」在五個格子裡各印一次，還把最長的字串塞進最窄的格子（實測 +1,200 張 溢出 3px）。
  // 單位改由註腳講一次。formatShareLots 本身不動——formatters.test.mjs 直接驗它。
  const netLots = (value) => String(formatShareLots(value)).replace(/\s*張$/, "");
  const baselineLabel = stock.corporateActionBaseline ? "除權息基準"
    : stock.technicalPeriod === "week" ? "前週收" : stock.technicalPeriod === "month" ? "前月收" : "昨收";
  const detailMetrics = {
    即時: [
      // 開高低都是「水準值」，沒有正負可言 → 不上色，語意由 label 承擔。
      // 舊寫法把「高」寫死紅、「低」寫死綠，在下跌 3.23% 的日子裡紅色的最高價會被讀成利多。
      { label: "開", value: formatQuotePrice(stock.open), tone: "neutral" },
      { label: "高", value: formatQuotePrice(dayHighNum), tone: "neutral", flag: atDayHigh && (!intraday || liveRange) ? (liveRange ? "在最高" : "收最高") : "" },
      { label: "低", value: formatQuotePrice(dayLowNum), tone: "neutral", flag: atDayLow && (!intraday || liveRange) ? (liveRange ? "在最低" : "收最低") : "" },
      // 成交量是水準值；而且 --yellow 是注意股專用色、--violet 是處置股專用色，
      // 明細面板不該佔用風險標示的色彩語彙。
      { label: "單量", value: formatOptionalNumber(stock.unit), tone: "neutral" },
      { label: "總量", value: formatOptionalNumber(stock.total), tone: finiteNumberOrNull(stock.total) === null ? "na" : "neutral" },
    ],
    均線: [
      { label: baselineLabel, value: formatQuotePrice(stock.previousClose), tone: "neutral" },
      maMetric(maTab.usingDaily || !maTab.length ? "MA5" : "樣本均", maTab.ma5),
      maMetric(maTab.length && maTab.length < 20 ? `${maTab.length}筆均` : "MA20", maTab.maLong),
      // 量比與週轉率的「高低算好算壞」沒有既定門檻，強度判斷留在下方「量價摘要」（那裡已有門檻與說明）。
      { label: "量比5", value: formatOptionalNumber(stock.avgVol), tone: finiteNumberOrNull(stock.avgVol) === null ? "na" : "neutral" },
      { label: "週轉", value: finiteNumberOrNull(stock.turnover) === null ? "--" : `${formatNumber(stock.turnover)}%`, tone: finiteNumberOrNull(stock.turnover) === null ? "na" : "neutral" },
    ],
    法人: institutional
      ? [
          // 買賣超本身就有正負，紅綠必須跟著值走。舊寫法把投信寫死紅、自營寫死綠，
          // 於是「紅色的 -800（賣超）」與「綠色的 +500（買超）」會直接讀成相反的意思。
          { label: "外陸資", value: netLots(institutional.foreignNet), tone: metricToneFromNet(institutional.foreignNet) },
          // 官方 T86 的「三大法人合計」含外資自營商，但它不在外陸資／投信／自營三欄裡。
          // 少了這一格，畫面上四個數字永遠加不起來（實測差額正好等於外資自營商）。
          { label: "外資自營", value: netLots(institutional.foreignDealerNet), tone: metricToneFromNet(institutional.foreignDealerNet) },
          { label: "投信", value: netLots(institutional.trustNet), tone: metricToneFromNet(institutional.trustNet) },
          { label: "自營", value: netLots(institutional.dealerNet), tone: metricToneFromNet(institutional.dealerNet) },
          { label: "合計", value: netLots(institutional.totalNet), tone: metricToneFromNet(institutional.totalNet) },
          // 「狀態」原本是第 6 格。6 欄格線是 span2×3 ＋ span3×2＝剛好 5 格，
          // 第 6 格會長出只填 1/3 的孤行；而且「法人 2026-07-24」是句子，塞進 111px 必然截字。
          // 已移到格線下方的註腳（detailNotes）。
        ]
      : [
          // 沒有資料時舊寫法的顏色最花（紅／綠／黃／紫），真正的錯誤反而最不顯眼。
          // 而且 label 與有資料時對不起來（外資 vs 外陸資、少了外資自營與合計），
          // 切分頁時格子會跳。改成與有資料分支一一對應的 5 格。
          { label: "外陸資", value: "未揭露", tone: "na" },
          { label: "外資自營", value: "未揭露", tone: "na" },
          { label: "投信", value: "未揭露", tone: "na" },
          { label: "自營", value: "未揭露", tone: "na" },
          { label: "合計", value: "未揭露", tone: "na" },
        ],
    // 切到基本面籤才 lazy 抓（其餘時候只讀既有快取，不觸發網路）。
    基本面: fundamentalsChips(
      state.detailTab === "基本面"
        ? ensureFundamentals(stock.code)
        : fundamentalsState.byCode.get(String(stock.code || "").trim()) || null
    ),
  };
  document.getElementById("chartMetrics").classList.toggle("is-snapshot", state.detailTab === "即時");
  document.getElementById("chartMetrics").innerHTML = (detailMetrics[state.detailTab] || detailMetrics["即時"])
    .map((metric) => `
      <span class="chart-metric is-${metric.tone || "neutral"}">
        <em>${glossMaybe(metric.label)}</em>
        <strong>${escapeHtml(metric.value)}</strong>
        ${metric.flag ? `<b class="cm-flag">${escapeHtml(metric.flag)}</b>` : ""}
      </span>
    `)
    .join("");
  // 狀態／來源／單位這類句子放在格線下方講一次，不佔數字格（會截字，也會長出孤行）。
  const fundamentalsEntry = fundamentalsState.byCode.get(String(stock.code || "").trim()) || null;
  const detailNotes = {
    即時: "",
    均線: maTab.note,
    法人: institutional
      ? `${institutionalStatus}・買賣超單位：張`
      : `${institutionalStatus}・來源 ${institutionalState.source || "TWSE/TPEx"}`,
    基本面: fundamentalsNote(fundamentalsEntry),
  };
  const noteText = detailNotes[state.detailTab] || "";
  const noteEl = document.getElementById("chartMetricsNote");
  if (noteEl) {
    noteEl.textContent = noteText;
    noteEl.hidden = !noteText;
    // 載入失敗要比「還沒抓到」顯眼，與格子的 is-warn 同一套判準。
    const failed = (state.detailTab === "法人" && Boolean(institutionalState.error))
      || (state.detailTab === "基本面" && Boolean(fundamentalsEntry?.error));
    noteEl.classList.toggle("is-warn", failed);
  }
  document.querySelectorAll(".detail-tabs button").forEach((button) => {
    button.classList.toggle("is-active", button.dataset.detailTab === state.detailTab);
  });
  document.getElementById("indicatorBlocks").innerHTML = indicatorLabels
    .map((label) => {
      const meta = getIndicatorButtonMeta(label, stock);
      return `
        <button class="${label === state.indicator ? "is-active" : ""} is-${meta.tone}" data-indicator="${label}" type="button" aria-pressed="${label === state.indicator}">
          <span>${label}</span>
          <small class="provenance-badge" data-kind="${meta.tone === "local" ? "official" : meta.tone === "estimate" ? "estimated" : "stale"}">${meta.badge}</small>
        </button>
      `;
    })
    .join("");
  const indicatorDetails = buildIndicatorDetail(stock, maTab);
  const indicatorDetail = indicatorDetails[state.indicator] || indicatorDetails[indicatorLabels[0]];
  document.getElementById("indicatorDetail").innerHTML = `
    <header class="is-${escapeHtml(indicatorDetail.statusTone || "neutral")}">
      <div>
        <strong>${escapeHtml(indicatorDetail.title)}</strong>
        <span>${escapeHtml(indicatorDetail.summary)}</span>
      </div>
      <em>${escapeHtml(indicatorDetail.status)}</em>
    </header>
    <div class="indicator-metrics">
      ${indicatorDetail.metrics.map((metric) => `
        <div class="indicator-metric ${metric.tone || "neutral"}">
          <span>${escapeHtml(metric.label)}</span>
          <strong>${escapeHtml(metric.value)}</strong>
        </div>
      `).join("")}
    </div>
    <p>${escapeHtml(indicatorDetail.note)}</p>
  `;
  const watch = document.getElementById("watchToggle");
  const selected = (watchLists[state.watchList] || watchLists[1]).has(stock.code);
  watch.disabled = false;
  watch.setAttribute("aria-pressed", String(selected));
  watch.setAttribute("aria-label", "自選股");
  watch.title = selected ? "移出自選股" : "加入自選股";
  if (!keepForms) renderStockNotes(stock);
  ensureDetailHistory(stock.code);
  refreshLucideIcons();
  requestAnimationFrame(() => drawChart(stock));
}

async function loadStockNotes(code) {
  if (notesState.loading) return;
  notesState.loading = true;
  notesState.code = code;
  try {
    const payload = await fetchApi(`/api/notes?code=${encodeURIComponent(code)}`);
    if (notesState.code !== code) return;
    notesState.notes = payload.notes || [];
    notesState.error = "";
  } catch (error) {
    if (!handleAuthRequired(error)) notesState.error = error.message;
  } finally {
    notesState.loading = false;
    renderStockNotes(getSelectedStock());
  }
}

async function submitStockNote(code, text) {
  try {
    const payload = await fetchApi("/api/notes", {
      method: "POST",
      body: JSON.stringify({ code, text }),
    });
    notesState.code = code;
    notesState.notes = payload.notes || [];
    notesState.error = "";
    notesFeedState.loaded = false;
    renderStockNotes(getSelectedStock());
    showToast("備註已分享給所有帳號");
  } catch (error) {
    if (!handleAuthRequired(error)) {
      notesState.error = error.message;
      renderStockNotes(getSelectedStock());
    }
  }
}

async function deleteStockNote(code, id) {
  try {
    const payload = await fetchApi(`/api/notes?code=${encodeURIComponent(code)}&id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    notesState.notes = payload.notes || [];
    notesFeedState.loaded = false;
    renderStockNotes(getSelectedStock());
    showToast("備註已刪除");
  } catch (error) {
    if (!handleAuthRequired(error)) showToast(`刪除失敗：${error.message}`);
  }
}

function renderStockNotes(stock) {
  const container = document.getElementById("stockNotes");
  if (!container || !stock) return;
  // 使用者正在輸入時不重繪，避免打到一半被清掉。
  if (container.contains(document.activeElement)) return;

  if (notesState.code !== stock.code) {
    notesState.notes = [];
    notesState.error = "";
    loadStockNotes(stock.code);
  }
  const notes = notesState.code === stock.code ? notesState.notes : [];
  // 伺服器不再回 userId（免登入端點會外洩內部 id），改由它算好的 canManage 決定能不能刪。
  const canDelete = (note) => Boolean(authState.user && note.canManage);
  const list = notes.length
    ? [...notes]
        .reverse()
        .map((note) => `
          <div class="note-item">
            <div class="note-meta">
              <strong>${escapeHtml(note.userName || "")}</strong>
              <span>${escapeHtml(formatLocalTime(note.createdAt))}</span>
              ${canDelete(note)
                ? `<button data-note-delete="${escapeHtml(note.id)}" type="button" aria-label="刪除備註">刪除</button>`
                : ""}
            </div>
            <p>${escapeHtml(note.text)}</p>
          </div>
        `)
        .join("")
    : `<p class="notes-hint">${notesState.loading ? "備註載入中..." : "還沒有人留言。"}</p>`;
  const composer = authState.user
    ? `
      <form class="note-form" data-note-form>
        <textarea name="text" rows="2" maxlength="500" aria-label="新增共享備註" placeholder="例如：今天爆量但收下影線，明天開高我想出一半"></textarea>
        <button class="primary-button" type="submit">送出</button>
      </form>
    `
    : `<p class="notes-hint">備註所有人可見；要留言請先到「更多 → 帳號管理」登入。</p>`;
  container.innerHTML = `
    <header><strong>共享備註</strong><span>${escapeHtml(stock.code)} / 所有帳號共見</span></header>
    <div class="note-list">${list}</div>
    ${notesState.error ? `<p class="notes-hint is-error">${escapeHtml(notesState.error)}</p>` : ""}
    ${composer}
  `;
}

// ===== 基本面 =====
// per-code lazy load：成功後 30 分鐘內不重抓；失敗 60 秒後允許重試。
function ensureFundamentals(code) {
  const clean = String(code || "").trim();
  if (!clean) return null;
  const entry = fundamentalsState.byCode.get(clean);
  const age = entry ? Date.now() - (entry.at || 0) : Infinity;
  const fresh = entry && (entry.loading || (entry.data && age < 30 * 60e3) || (entry.error && age < 60e3));
  if (fresh) return entry;
  const next = { loading: true, data: entry?.data || null, error: "", at: Date.now() };
  fundamentalsState.byCode.set(clean, next);
  fetchApi(`/api/fundamentals?code=${encodeURIComponent(clean)}`)
    .then((payload) => {
      if (payload?.ok === false) {
        next.error = payload.error || "基本面載入失敗";
      } else {
        next.data = payload;
        next.error = "";
      }
    })
    .catch((error) => {
      next.error = error.message || "基本面載入失敗";
    })
    .finally(() => {
      next.loading = false;
      next.at = Date.now();
      // 這是背景載入的回呼，使用者可能正在「更多 → 帳號管理」打密碼或券商金鑰。
      // 一般 render() 會重建 active screen 並清掉未送出草稿；背景重繪一律走受保護版本。
      renderLiveDataUpdate();
    });
  return next;
}

// 官方月營收單位是「千元」→ 顯示成台股慣用的 億／萬。
function formatRevenueYi(thousandTwd) {
  if (!Number.isFinite(thousandTwd)) return "--";
  const yi = thousandTwd / 100000;
  if (yi >= 100) return `${Math.round(yi).toLocaleString("zh-TW")} 億`;
  if (yi >= 1) return `${yi.toFixed(1)} 億`;
  return `${Math.round(thousandTwd / 10).toLocaleString("zh-TW")} 萬`;
}

// 基本面分頁的註腳：狀態／來源這類句子不放進數字格。
// 刻意與 fundamentalsChips 分開回傳，不改它的簽章（既有測試直接驗那個陣列的長度與內容）。
function fundamentalsNote(entry) {
  if (entry?.data) return "";
  if (entry?.loading) return "基本面載入中";
  if (entry?.error) return "基本面載入失敗，稍後會自動重試。";
  return "尚未取得基本面資料。";
}

// detail panel「基本面」籤的 5 顆 chip（獨立函式方便測試）。
function fundamentalsChips(entry) {
  const f = entry?.data;
  if (!f) {
    // 沒有資料時全部走 na 灰。舊寫法在無資料時反而顏色最花（紅／綠／黃／紫），
    // 錯誤訊息完全不突出。「狀態」是句子不是數字（實測「基本面載入中」在 111px 格子裡溢出 21px），
    // 已移到格線下方的註腳（見 fundamentalsNote）；這裡改成與有資料分支一一對應的 5 格，
    // 切分頁時格子不會跳。
    return [
      { label: "月營收", value: "N/A", tone: "na" },
      { label: "營收YoY", value: "N/A", tone: "na" },
      { label: "EPS", value: "N/A", tone: "na" },
      { label: "本益比", value: "N/A", tone: "na" },
      { label: "殖利率", value: "N/A", tone: "na" },
    ];
  }
  const rev = f.revenue?.latest;
  const eps = f.eps?.latest;
  const val = f.valuation;
  return [
    { label: rev ? `${Number(rev.yearMonth.slice(5, 7))}月營收` : "月營收", value: rev ? formatRevenueYi(rev.revenue) : "--", tone: "neutral" },
    // 營收 YoY 有正負，紅綠必須跟著值走。舊寫法寫死紅，於是「▼15.30%」是紅色的
    // ——箭頭說衰退、顏色說成長，兩個編碼互相打臉。現在 ▲▼ 與色相永遠同向。
    { label: "營收YoY", value: Number.isFinite(rev?.yoy) ? formatSignedPercent(rev.yoy) : "--", tone: metricToneFromNet(rev?.yoy) },
    // EPS 是水準值，本身不上色；但虧損（負 EPS）是有方向的事實，值得標出來。
    // 舊寫法寫死綠，賺錢與賠錢同色。
    { label: eps ? `EPS ${eps.period.slice(4)}` : "EPS", value: eps ? formatNumber(eps.eps) : "--", tone: finiteNumberOrNull(eps?.eps) === null ? "na" : Number(eps.eps) < 0 ? "down" : "neutral" },
    // 本益比與殖利率的「高低算好算壞」是主觀判斷，沒有可依據的門檻（也不得新增）→ 不上色。
    { label: "本益比", value: Number.isFinite(val?.pe) ? formatNumber(val.pe) : "--", tone: Number.isFinite(val?.pe) ? "neutral" : "na" },
    { label: "殖利率", value: Number.isFinite(val?.dividendYield) ? `${formatNumber(val.dividendYield)}%` : "--", tone: Number.isFinite(val?.dividendYield) ? "neutral" : "na" },
  ];
}

// 技術分析頁的基本面區塊：月營收長條（歷史逐月累積）＋EPS 近 4 季＋估值＋下次除權息。
function renderFundamentalsPanel() {
  const container = el.fundamentalsPanel;
  if (!container) return;
  const code = String(state.technicalCode || "").trim();
  if (!code) {
    container.hidden = true;
    container.innerHTML = "";
    return;
  }
  const entry = ensureFundamentals(code);
  container.hidden = false;
  const f = entry?.data;
  if (!f) {
    const status = entry?.loading ? "載入中…" : entry?.error ? entry.error : "暫無資料";
    container.innerHTML = `<div class="fund-head"><strong>基本面</strong><span class="fund-asof">${escapeHtml(status)}</span></div>`;
    return;
  }
  const rev = f.revenue?.latest;
  const revHist = (f.revenue?.history || []).slice(-12);
  const maxRev = Math.max(...revHist.map((h) => h.revenue || 0), 1);
  const bars = revHist.map((h) => {
    const heightPct = Math.max(8, Math.round(((h.revenue || 0) / maxRev) * 100));
    const up = !Number.isFinite(h.yoy) || h.yoy >= 0;
    const tip = `${h.period} 營收 ${formatRevenueYi(h.revenue)}${Number.isFinite(h.yoy) ? `，YoY ${h.yoy.toFixed(1)}%` : ""}`;
    return `
      <div class="rev-bar-item" title="${escapeHtml(tip)}">
        <i class="rev-bar ${up ? "is-up" : "is-down"}" style="height:${heightPct}%"></i>
        <small>${escapeHtml(h.period.slice(5))}</small>
      </div>`;
  }).join("");
  const revHint = revHist.length < 3
    ? `<p class="fund-hint">長條圖會隨每月官方公布逐月累積（目前 ${revHist.length} 期）。</p>`
    : "";
  const epsHist = (f.eps?.history || []).slice(-4);
  const epsRows = epsHist.length
    ? epsHist.map((h) => `<div class="fund-row"><span>${escapeHtml(h.period)}</span><b>${formatNumber(h.eps)}</b></div>`).join("")
    : `<div class="fund-row is-empty">暫無資料</div>`;
  const val = f.valuation;
  const valRows = val
    ? `
      <div class="fund-row"><span>本益比</span><b>${Number.isFinite(val.pe) ? formatNumber(val.pe) : "--（虧損或無值）"}</b></div>
      <div class="fund-row"><span>殖利率</span><b>${Number.isFinite(val.dividendYield) ? `${formatNumber(val.dividendYield)}%` : "--"}</b></div>
      <div class="fund-row"><span>股價淨值比</span><b>${Number.isFinite(val.pbr) ? formatNumber(val.pbr) : "--"}</b></div>
      ${Number.isFinite(val.dps) ? `<div class="fund-row"><span>每股股利</span><b>${formatNumber(val.dps)}</b></div>` : ""}`
    : `<div class="fund-row is-empty">暫無資料</div>`;
  const nextDiv = (f.dividends || [])[0];
  const dividendFreshness = String(f.freshness?.dividends?.status || "fresh");
  const emptyDividendText = dividendFreshness === "unavailable"
    ? "除權息來源暫時無法確認"
    : dividendFreshness === "stale"
      ? "沿用資料中未見近期除權息"
      : "近期無除權息";
  // 現金與配股**不是互斥的**——「除權息」本來就是兩者都有。舊寫法是三元式，
  // 只要有現金就不顯示配股：6944 是配股 30%＋息 17 元（參考價 1030→779），
  // 畫面卻只寫「現金 17 元」，配股 30% 完全看不到 → 使用者不會去補登除權配股紀錄
  // → 帳本的股數就會一直少（而漏登的後果不只是假虧損，是之後想賣會被賣超檢查擋下）。
  //
  // 比率一律同時給百分比與「每仟股 N 股」：官方 OpenAPI 回的是比率（0.1），
  // 但同一份報表的網頁版是以每仟股股數呈現，只印裸的 0.1 會讓人不知道單位（見 D-41）。
  const ratioText = (ratio) => `${formatNumber(ratio * 100)}%（每仟股 ${formatNumber(ratio * 1000)} 股）`;
  const divParts = [];
  if (Number.isFinite(nextDiv?.cashDividend) && nextDiv.cashDividend > 0) {
    divParts.push(`現金 ${formatNumber(nextDiv.cashDividend)} 元`);
  }
  if (Number.isFinite(nextDiv?.stockRatio) && nextDiv.stockRatio > 0) {
    divParts.push(`配股 ${ratioText(nextDiv.stockRatio)}`);
  }
  if (Number.isFinite(nextDiv?.subscriptionRatio) && nextDiv.subscriptionRatio > 0) {
    const price = Number.isFinite(nextDiv.subscriptionPrice) && nextDiv.subscriptionPrice > 0
      ? `＠${formatNumber(nextDiv.subscriptionPrice)} 元` : "";
    divParts.push(`現增 ${ratioText(nextDiv.subscriptionRatio)}${price}`);
  }
  const divRows = nextDiv
    ? `<div class="fund-row"><span>${escapeHtml(nextDiv.kind || "除權息")} ${nextDiv.exDate ? `${nextDiv.exDate.slice(4, 6)}/${nextDiv.exDate.slice(6, 8)}` : ""}</span><b>${divParts.length ? escapeHtml(divParts.join("・")) : "--"}</b></div>`
    : `<div class="fund-row is-empty">${emptyDividendText}</div>`;
  const yoyDirection = signedDirection(rev?.yoy);
  const yoyBadge = Number.isFinite(rev?.yoy)
    ? `<b class="${yoyDirection > 0 ? "is-pos" : yoyDirection < 0 ? "is-neg" : ""}">YoY ${formatSignedPercent(rev.yoy)}</b>`
    : "";
  // YoY 破 100% 多半是去年同月基期異常（停工/事件），不是真的翻倍成長——標注避免誤讀。
  const yoyBaseWarn = Number.isFinite(rev?.yoy) && rev.yoy > 100
    ? `<p class="fund-hint is-warn">YoY 超過 100%：去年同月基期偏低，別直接當持續成長率解讀。</p>`
    : "";
  const asOfBits = [
    rev ? `月營收 ${rev.yearMonth}` : "",
    val?.asOf ? `估值 ${val.asOf.slice(4, 6)}/${val.asOf.slice(6, 8)}` : "",
  ].filter(Boolean).join(" · ");
  container.innerHTML = `
    <div class="fund-head">
      <strong>基本面</strong>
      <span class="fund-asof">${escapeHtml(asOfBits)}</span>
    </div>
    ${(() => {
      // 只印第 1 則會漏掉最重要的那則。buildFundamentals 是把「比率量級異常」（疑似上游把
      // 單位從比率改成每仟股股數，會讓整段 K 線塌陷）unshift 到最前面**之後**，
      // 才 unshift 各來源的新鮮度警告——於是那條 D-41 的防護網被擠到 index 1，
      // 在最需要它的時候顯示不出來。改成比照 renderDataTrustCompact：前 2 則＋剩餘則數，
      // 完整清單放 title。
      const warnings = f.warnings || [];
      if (!warnings.length) return "";
      const shown = warnings.slice(0, 2).join("；");
      const rest = warnings.length > 2 ? `（另有 ${warnings.length - 2} 則）` : "";
      return `<p class="fund-hint is-warn" title="${escapeHtml(warnings.join("\n"))}">${escapeHtml(shown)}${rest}</p>`;
    })()}
    <div class="fund-grid">
      <div class="fund-block fund-block-rev">
        <header>月營收 ${yoyBadge}</header>
        ${revHist.length ? `<div class="rev-bars">${bars}</div>` : `<div class="fund-row is-empty">暫無資料</div>`}
        ${yoyBaseWarn}
        ${revHint}
      </div>
      <div class="fund-block">
        <header>每股盈餘 EPS <b class="fund-note">單季</b></header>
        ${epsRows}
        <p class="fund-hint">官方只公布最新一季；近 4 季合計會隨歷史累積自動補齊。</p>
      </div>
      <div class="fund-block">
        <header>估值</header>
        ${valRows}
      </div>
      <div class="fund-block">
        <header>除權息</header>
        ${divRows}
      </div>
    </div>
  `;
}

async function loadCompanyInfo(code) {
  const clean = String(code || "").trim();
  if (!clean) return;
  companyState.loading = true;
  companyState.code = clean;
  companyState.error = "";
  companyState.editing = false;
  renderCompanyProfile();
  try {
    const payload = await fetchApi(`/api/company?code=${encodeURIComponent(clean)}`);
    if (companyState.code !== clean) return;
    companyState.data = payload;
    companyState.error = "";
  } catch (error) {
    if (companyState.code !== clean) return;
    if (!handleAuthRequired(error)) companyState.error = error.message;
  } finally {
    if (companyState.code === clean) {
      companyState.loading = false;
      renderCompanyProfile();
    }
  }
}

async function saveCompanySummary(code, summary) {
  const clean = String(code || "").trim();
  if (!clean) return;
  try {
    const payload = await fetchApi("/api/company", {
      method: "PUT",
      body: JSON.stringify({ code: clean, summary }),
    });
    companyState.code = clean;
    companyState.data = payload;
    companyState.error = "";
    companyState.editing = false;
    renderCompanyProfile();
    showToast("公司簡介已更新");
  } catch (error) {
    if (!handleAuthRequired(error)) {
      companyState.error = error.message;
      renderCompanyProfile();
    }
  }
}

function renderCompanyProfile() {
  const container = el.companyProfile;
  if (!container) return;
  const code = String(state.technicalCode || "").trim();
  if (!code) {
    container.hidden = true;
    container.innerHTML = "";
    return;
  }
  // 切換到別檔時先清空再載入（與共享備註相同的同步策略）。
  if (companyState.code !== code) {
    companyState.data = null;
    companyState.error = "";
    companyState.editing = false;
    loadCompanyInfo(code);
  }
  // 使用者正在編輯（textarea 取得焦點）時不重繪，避免打到一半被清掉。
  if (container.contains(document.activeElement)) return;

  const data = companyState.code === code ? companyState.data : null;
  const industry = data?.industry || "";
  const summary = data?.summary || "";
  container.hidden = false;

  const industryChip = industry
    ? `<span class="company-industry-chip">${escapeHtml(industry)}</span>`
    : `<span class="company-industry-chip is-empty">產業別未知</span>`;
  const errorHtml = companyState.error
    ? `<p class="company-summary-text is-error">${escapeHtml(companyState.error)}</p>`
    : "";

  // 編輯狀態才展開成表單；其餘時候整個概況收成一行。
  if (companyState.editing && authState.user) {
    container.innerHTML = `
      <div class="company-profile-row">
        <strong>公司概況</strong>
        ${industryChip}
      </div>
      ${errorHtml}
      <form class="company-form" data-company-form>
        <textarea name="summary" rows="3" maxlength="800" aria-label="公司簡介內容" placeholder="例如：原料藥與保健食品代工，主力產品為機能性益生菌與膠原蛋白原料。">${escapeHtml(summary)}</textarea>
        <div class="company-form-actions">
          <button class="primary-button" type="submit">儲存</button>
          <button class="ghost-button" type="button" data-company-cancel>取消</button>
        </div>
      </form>
    `;
    return;
  }

  const updatedMeta = data?.updatedByName
    ? `${data.updatedByName} · ${formatLocalTime(data.updatedAt)} 更新`
    : "";
  const summaryHtml = summary
    ? `<p class="company-summary-inline"${updatedMeta ? ` title="${escapeHtml(updatedMeta)}"` : ""}>${escapeHtml(summary)}</p>`
    : `<p class="company-summary-inline is-empty">${companyState.loading ? "載入中…" : "尚無公司簡介"}</p>`;
  const editControl = authState.user
    ? `<button class="company-edit-button" type="button" data-company-edit>${summary ? "編輯" : "新增簡介"}</button>`
    : `<span class="company-summary-meta">登入後可編輯</span>`;

  container.innerHTML = `
    <div class="company-profile-row">
      <strong>公司概況</strong>
      ${industryChip}
      ${summaryHtml}
      ${editControl}
    </div>
    ${errorHtml}
  `;
}

function resetSearchState() {
  searchState.controller?.abort();
  searchState.controller = null;
  searchState.token += 1;
  searchState.query = "";
  searchState.loading = false;
  searchState.remote = [];
  searchState.remoteMeta = null;
  searchState.error = "";
  window.clearTimeout(searchState.timer);
  searchState.timer = null;
}

// 用官方全市場清單（上市＋上櫃）搜尋代號或名稱。
async function loadSymbolSearch(query, token = searchState.token) {
  if (searchState.token !== token || searchState.query !== query) return;
  searchState.controller?.abort();
  const controller = new AbortController();
  searchState.controller = controller;
  searchState.loading = true;
  renderSearchResults();
  try {
    const payload = await fetchApi(`/api/symbols?q=${encodeURIComponent(query)}`, { signal: controller.signal });
    if (searchState.token !== token || searchState.query !== query) return;
    searchState.remote = payload.results || [];
    searchState.remoteMeta = {
      generatedAt: payload.generatedAt || "",
      degraded: payload.dataQuality?.degraded === true,
      warnings: Array.isArray(payload.warnings) ? payload.warnings.filter(Boolean).map(String) : [],
    };
    searchState.error = "";
  } catch (error) {
    if (searchState.token !== token || searchState.query !== query) return;
    searchState.remote = [];
    searchState.remoteMeta = null;
    searchState.error = error.message;
  } finally {
    if (searchState.token === token && searchState.query === query) {
      searchState.controller = null;
      searchState.loading = false;
      renderSearchResults();
    }
  }
}

function handleSearchInput(value) {
  const text = String(value || "").trim();
  // Input starts a new query immediately, including while its debounce is pending.
  const token = ++searchState.token;
  searchState.controller?.abort();
  searchState.controller = null;
  searchState.query = text;
  searchState.error = "";
  searchState.remote = [];
  searchState.remoteMeta = null;
  searchState.loading = Boolean(text);
  window.clearTimeout(searchState.timer);
  searchState.timer = null;
  renderSearchResults();
  if (!text) return;
  searchState.timer = window.setTimeout(() => loadSymbolSearch(text, token), 250);
}

function renderSearchResults() {
  const query = searchState.query;
  const text = query.trim().toUpperCase();
  const matches = stocks
    .filter((stock) => !text || stock.code.includes(text) || String(stock.name).toUpperCase().includes(text))
    .slice(0, 12);
  const localCodes = new Set(matches.map((stock) => stock.code));
  const remoteRows = (searchState.remote || []).filter((item) => !localCodes.has(item.code)).slice(0, 20 - matches.length);

  const localHtml = matches
    .map(
      (stock) => `
        <button class="search-result" data-code="${stock.code}" type="button">
          <span>
            <strong>${escapeHtml(stock.name)}</strong>
            <span>${stock.code}${formatExchangeLabel(stock.exchange) ? ` ・ ${formatExchangeLabel(stock.exchange)}` : ""} ・ ${stock.official ? "官方資料" : formatStrategyLabel(stock.strategies[0])}</span>
          </span>
          <strong class="${toneFromNet(stock.change)}">${stock.changeText}</strong>
        </button>
      `
    )
    .join("");

  const remoteHtml = remoteRows
    .map(
      (item) => `
        <button class="search-result" data-code="${item.code}" type="button">
          <span>
            <strong>${escapeHtml(item.name)}</strong>
            <span>${item.code} ・ ${formatExchangeLabel(item.exchange)} ・ 官方清單</span>
          </span>
          <strong class="${toneFromNet(item.changePct)}">${formatSignedPercent(item.changePct)}</strong>
        </button>
      `
    )
    .join("");

  // 遠端列的漲跌是官方整批 reference 的最近收盤，不是 MIS 即時；把信封的取得時間與降級狀態放在遠端列上方。
  const meta = searchState.remoteMeta;
  const remoteHeadHtml = remoteRows.length && meta?.generatedAt
    ? `<div class="search-status search-asof" title="${escapeHtml(meta.warnings.join("\n"))}">官方清單 ・ ${escapeHtml(formatLocalTime(meta.generatedAt))} 取得 ・ 漲跌為最近收盤${meta.degraded ? " ・ 資料降級" : ""}</div>`
    : "";

  const total = matches.length + remoteRows.length;
  const statusHtml = searchState.loading && !total
    ? `<div class="search-status">正在搜尋官方清單...</div>`
    : searchState.error
      ? `<div class="search-status is-error">${escapeHtml(searchState.error)}</div>`
      : !total
        ? `<div class="search-status">${text ? `找不到「${escapeHtml(query.trim())}」，試試其他關鍵字。` : "輸入股票代號或名稱（例如 2330 或 台積電）。ETF 也可以加入自選股。"}</div>`
        : "";

  el.searchResults.innerHTML = `${localHtml}${remoteHeadHtml}${remoteHtml}${statusHtml}`;
}

function showToast(message, duration, replaceKey) {
  const stack = document.getElementById("toastStack");
  if (!stack) return;
  if(replaceKey)for(const prior of stack.querySelectorAll('[data-toast-key]'))if(prior.dataset.toastKey===replaceKey)prior.remove();
  const toast = document.createElement("div");
  toast.className = "toast";
  if(replaceKey)toast.dataset.toastKey=replaceKey;
  // 每則各自是一個 status：容器 aria-atomic=false，新增一則時讀屏只唸新的，不重唸整個堆疊。
  toast.setAttribute("role", "status");
  toast.textContent = message;
  stack.appendChild(toast);
  // 顯示時間跟著訊息長度走（長訊息如同步失敗說明要留得住）；
  // 重要通知（例如到價提醒）由呼叫端指定更長的 duration。
  const holdMs = Number.isFinite(duration)
    ? duration
    : Math.min(6500, Math.max(1900, String(message).length * 85));
  window.setTimeout(() => {
    toast.classList.add("is-leaving");
    window.setTimeout(() => toast.remove(), 180);
  }, holdMs);
}

// 切換主畫面（底部導覽、桌機側欄、更多頁入口、滑動切頁共用）：推 history、清自選編輯態、該頁需要時補載資料。
function activateScreen(screen) {
  if (!screen) return;
  if (state.screen !== screen) {
    // 桌機切頁後明細仍常駐，但縮到手機時不應重新開啟上一頁的抽屜。
    const leaveDetail = isDesktopDetailLayout() && el.detailPanel.classList.contains("is-open");
    if (leaveDetail) closeDetailPanel({ viaHistory: true });
    try {
      if (leaveDetail && history.state?.view === "detail") history.replaceState({ view: "screen", screen }, "");
      else history.pushState({ view: "screen", screen }, "");
    } catch {
      // 歷史 API 不可用時仍正常切換畫面。
    }
  }
  state.screen = screen;
  if (state.screen !== "watchlist") {
    state.watchEditMode = false;
    clearWatchSelection();
  }
  if (state.screen === "screener" && state.universe === "overnight") {
    state.universe = "strong";
    state.sort = "strategy";
    state.sortDir = "desc";
  }
  render();
  if (state.screen === "technical" && technicalNeedsReload()) {
    loadTechnicalAnalysis();
  }
  if (state.screen === "strategy" && strategyNeedsReload()) {
    loadStrategyBoard();
  }
  if (state.screen === "surveillance" && surveillanceNeedsReload()) {
    loadSurveillanceBoard();
  }
}

function updateActiveNav() {
  document.querySelectorAll(".nav-action").forEach((button) => {
    const active = button.dataset.screen === state.screen;
    button.classList.toggle("is-active", active);
    if (active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
  // 5 籤模式下盤中選股／處置看板收在「更多」：在這兩頁時底部的「更多」亮起當代理（桌機側欄不套）
  const proxy = navTabsMode() === "5" && NAV_HIDDEN_IN_5.includes(state.screen);
  document.querySelectorAll('.bottom-nav .nav-action[data-screen="more"]').forEach((button) => button.classList.toggle("is-active-proxy", proxy));
  document.querySelectorAll(".screen").forEach((screen) => {
    screen.classList.toggle("is-active", screen.dataset.screenPanel === state.screen);
  });
  const titleMap = {
    overnight: "隔日沖",
    screener: "盤中選股",
    strategy: "策略雷達",
    watchlist: "自選股",
    technical: "技術分析",
    surveillance: "處置看板",
    more: "更多",
  };
  el.title.textContent = titleMap[state.screen];
  // 記住最後看的畫面：盤中打開多半想看自選股，不必每次都從隔日沖開始。
  try {
    localStorage.setItem(LAST_SCREEN_KEY, state.screen);
  } catch {
    // 私密視窗或配額滿了都不影響看盤。
  }
}

function renderWatchTabs() {
  document.querySelectorAll(".watch-tabs button[data-watch-list]").forEach((button) => {
    const listKey = button.dataset.watchList;
    button.classList.toggle("is-active", listKey === state.watchList);
    button.setAttribute("aria-pressed", String(listKey === state.watchList));
    if (listKey === "hold") {
      button.innerHTML = "<span>庫存損益</span>";
      return;
    }
    const count = (watchLists[listKey] || new Set()).size;
    button.innerHTML = `<span>清單 ${listKey}</span><em>${count}</em>`;
  });
}

function syncTabListAccessibility(tabList, selectedTab = null) {
  if (!tabList) return;
  const tabs = [...tabList.children].filter((child) => child.matches?.("button"));
  if (!tabs.length) return;
  const activeTab = tabs.includes(selectedTab)
    ? selectedTab
    : tabs.find((tab) => tab.classList.contains("is-active")) || tabs[0];
  tabs.forEach((tab) => {
    const selected = tab === activeTab;
    if (selectedTab) tab.classList.toggle("is-active", selected);
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-selected", selected ? "true" : "false");
    tab.tabIndex = selected ? 0 : -1;
  });
}

function syncTabAccessibility() {
  document.querySelectorAll('[role="tablist"]').forEach((tabList) => {
    syncTabListAccessibility(tabList);
  });
}

// 精簡模式只統計畫面中的可比報價，缺值與待查不得算作平盤。
function watchBreadth(visible, signals) {
  let up = 0, flat = 0, down = 0, sum = 0;
  for (const stock of visible) {
    const signal = signals.get(stock.code);
    if (!signal || signal.warning || !hasWatchTrade(stock) || !Number.isFinite(stock.change)) continue;
    if (stock.change > 0) up++;
    else if (stock.change < 0) down++;
    else flat++;
    sum += stock.change;
  }
  const count = up + flat + down;
  return { up, flat, down, count, average: count ? sum / count : null };
}

function renderWatchBreadth(visible, signals) {
  const { up, flat, down, count, average } = watchBreadth(visible, signals);
  const note = "只統計目前顯示、漲跌幅已知且無報價警示的股票";
  const expanded = el.watchBrief?.querySelector(".watch-breadth")?.open;
  return `<details class="watch-breadth"${expanded ? " open" : ""}>
  <summary id="watchScope" title="查看統計範圍與走勢說明">
    <span class="watch-sample" aria-label="${note}，共 ${count} 檔，顯示 ${visible.length} 檔">可比 <b>${count}/${visible.length}</b></span>
    ${count ? `<svg viewBox="0 0 ${count} 4" preserveAspectRatio="none" aria-hidden="true">
      <rect width="${up}" height="4" fill="var(--red)"></rect>
      <rect x="${up}" width="${flat}" height="4" fill="var(--muted)"></rect>
      <rect x="${up + flat}" width="${down}" height="4" fill="var(--green)"></rect>
    </svg>
    <span class="positive">漲 <b>${up}</b></span><span>平 <b>${flat}</b></span><span class="negative">跌 <b>${down}</b></span>
    <span class="watch-mean">平均 <b class="${toneFromNet(average)}">${formatSignedPercent(average)}</b></span>`
    : `<span>${visible.length ? "目前沒有可比較的漲跌幅" : "目前沒有顯示中的股票"}</span>`}
  </summary>
  <p>可比檔數／顯示檔數。漲平跌與平均只計算目前畫面中有漲跌幅的有效成交，排除待查、參考價、備援、選股訊號及收盤快照。下方篩選按鈕統計整份已載入清單。</p>
  <p>觀測走勢按各檔價格範圍縮放，可能含推算昨收、開盤和不同來源的變價。橫軸代表先後順序，時間間隔不固定。資料不足時顯示「—」。</p>
  </details>`;
}

function renderWatchBrief(signals) {
  if (!el.watchBrief) return;
  watchSignalKey = JSON.stringify([...signals]);
  const stats = getWatchStats(signals);
  const total = stats.activeStocks.length;
  const strongest = stats.strongest;
  const filters = [
    ["all", total], ["up", stats.upCount], ["down", stats.downCount], ["active", stats.activeCount],
    ...["moved", "near", "review"].map(key => [key, stats.activeStocks.filter(s => stockMatchesWatchFilter(s, key, signals)).length]),
  ];
  const hints = {
    moved: "同一來源連續兩輪的盤中價差，與今日漲跌分開計算。",
    near: "距未觸發的提醒價 1% 以內，僅採用兩分鐘內的盤中報價。",
    review: "含缺價及盤中未確認、超過兩分鐘或僅有收盤價的股票。",
    active: "漲跌幅達 5%、量比達 3 倍或週轉率達 5%。",
  };
  const missing = [...(watchLists[state.watchList] || [])].filter(code => !signals.has(code));
  el.watchBrief.innerHTML = `
    <div class="watch-brief-top">
      <span>顯示 <b>${stats.visibleStocks.length} / ${total}</b> 檔</span>
      <span>平均 <b class="${toneFromNet(stats.avgChange)}">${total ? formatSignedPercent(stats.avgChange) : "—"}</b></span>
      ${strongest ? `<span title="${escapeHtml(strongest.name)}">最高 ${escapeHtml(strongest.code)} <b class="${toneFromNet(strongest.change)}">${formatSignedPercent(strongest.change)}</b></span>` : ""}
    </div>
    ${renderWatchBreadth(stats.visibleStocks, signals)}
    <div class="watch-quick-filters" role="group" aria-label="自選股快速篩選">
      ${filters.map(([key,count]) => `
        <button class="segment ${state.watchFilter === key ? "is-active" : ""}" data-watch-filter="${key}" type="button" aria-pressed="${state.watchFilter === key}">
          ${getWatchFilterLabel(key)}<span class="segment-count${count ? "" : " is-zero"}">${count}</span>
        </button>`).join("")}
    </div>
    ${hints[state.watchFilter] ? `<p class="watch-brief-hint">${hints[state.watchFilter]}</p>` : ""}
    ${state.watchFilter === "near" ? '<button type="button" class="watch-secondary-action" data-setting="alerts">開啟提醒中心 ›</button>' : ""}
    ${missing.length ? `<p class="watch-brief-hint watch-missing">尚未載入 ${escapeHtml(missing.join("、"))}，未列入統計</p>` : ""}
  `;
}

function renderWatchManager(signals = watchSignals(getActiveWatchStocks())) {
  const visible = new Set(filterStocks("watchlist", signals).map(s => s.code));
  // 本輪變價等條件隨行情改變，離開畫面的股票不可仍在移除名單。
  for (const code of state.watchSelection) if (!visible.has(code)) state.watchSelection.delete(code);
  const selectedCount = state.watchSelection.size;
  const visibleCount = visible.size;
  renderWatchTabs();
  renderWatchBrief(signals);
  if (el.watchManageBar) {
    el.watchManageBar.hidden = !state.watchEditMode;
  }
  if (el.watchManageSummary) {
    el.watchManageSummary.textContent = selectedCount
      ? `已選 ${selectedCount} 檔`
      : "管理模式：點選股票列，選取要移除的股票";
  }
  if (el.watchRemoveSelected) {
    el.watchRemoveSelected.disabled = selectedCount === 0;
    const removeLabel = el.watchRemoveSelected.querySelector("span");
    if (removeLabel) {
      removeLabel.textContent = selectedCount ? `移除 ${selectedCount} 檔` : "移除所選";
    }
  }
  if (el.watchSelectVisible) {
    el.watchSelectVisible.disabled = visibleCount === 0;
  }
  if (el.watchClearSelection) {
    el.watchClearSelection.disabled = selectedCount === 0;
  }
  if (el.watchTableHead) {
    el.watchTableHead.classList.toggle("is-editing", state.watchEditMode);
  }
  if (el.watchEdit) {
    el.watchEdit.classList.toggle("is-editing", state.watchEditMode);
    el.watchEdit.setAttribute("aria-pressed", state.watchEditMode ? "true" : "false");
    el.watchEdit.innerHTML = state.watchEditMode
      ? '<i data-lucide="check"></i><span>完成</span>'
      : '<i data-lucide="list-minus"></i><span>管理</span>';
  }
}

let persistedSelectedCode = "";

function refreshLucideIcons() {
  // createIcons 會掃描整份 document；只有新 render 真的產生尚未轉換的 <i> 時才需要呼叫。
  // 已轉成 SVG 的靜態圖示不必在每次 10 秒行情更新時重掃一次。
  if (window.lucide && document.querySelector("i[data-lucide]")) {
    window.lucide.createIcons();
  }
}

// 手機版（≤760px）表頭藏起來後的排序入口：每個 .table-scroller 前放一顆 .mobile-sort（桌機 CSS 隱藏）。
// 選項直接從該表頭的 [data-sort] 按鈕讀（title「依漲跌幅排序」→「漲跌幅」），所以三個行情表各自對應自己的欄位。
function syncMobileSortControls(screenEl) {
  if (!screenEl) return;
  for (const scroller of screenEl.querySelectorAll(".table-scroller")) {
    const buttons = [...scroller.querySelectorAll(".table-head [data-sort]")];
    if (!buttons.length) continue;
    let control = scroller.previousElementSibling?.classList.contains("mobile-sort") ? scroller.previousElementSibling : null;
    if (!control) {
      control = document.createElement("div");
      control.className = "mobile-sort";
      const options = buttons.map((button) => {
        const label = (/依(.+?)排序/.exec(button.getAttribute("title") || "")?.[1]) || button.textContent.replace(/\s+/g, " ").trim();
        return `<option value="${escapeHtml(button.dataset.sort)}">${escapeHtml(label)}</option>`;
      }).join("");
      const trend = screenEl.dataset.screenPanel === "watchlist"
        ? '<span class="watch-compact-heading">觀測走勢</span>' : "";
      control.innerHTML = `${trend}<label>排序 <select data-mobile-sort aria-label="排序欄位">${options}</select></label><button type="button" data-mobile-sort-dir aria-label="切換排序方向"></button>`;
      scroller.parentNode.insertBefore(control, scroller);
    }
    const select = control.querySelector("[data-mobile-sort]");
    if (select && [...select.options].some((option) => option.value === state.sort)) select.value = state.sort;
    const dir = control.querySelector("[data-mobile-sort-dir]");
    if (dir) {
      dir.textContent = state.sortDir === "asc" ? "▲ 小→大" : "▼ 大→小";
      dir.setAttribute("aria-pressed", state.sortDir === "asc" ? "true" : "false");
    }
  }
}

function renderActiveScreen({ live = false } = {}) {
  const activeScreen = document.querySelector(`[data-screen-panel="${state.screen}"]`);
  syncMobileSortControls(activeScreen);
  activeScreen?.querySelectorAll(".table-head button").forEach((button) => {
    const sorted = button.dataset.sort === state.sort;
    button.classList.toggle("is-sorted", sorted);
    if (sorted) button.dataset.sortDir = state.sortDir;
    else delete button.dataset.sortDir;
  });

  if (state.screen === "overnight") {
    document.querySelectorAll("[data-overnight-view]").forEach((button) => {
      button.classList.toggle("is-active", button.dataset.overnightView === state.overnightView);
    });
    renderRows(el.overnightRows, filterStocks("overnight"), "overnight");
    renderOvernightGroups();
    return;
  }

  if (state.screen === "screener") {
    renderMarketPulse();
    renderStrategies();
    document.querySelectorAll("[data-universe]").forEach((button) => {
      button.classList.toggle("is-active", button.dataset.universe === state.universe);
    });
    document.querySelectorAll(".focus-switch button").forEach((button) => {
      const strategy = button.dataset.focus === "danger" ? "換手高危" : "量能熱區";
      button.classList.toggle("is-active", state.strategy === strategy);
    });
    const screenerHead = document.querySelector('[data-screen-panel="screener"] .screen-head');
    screenerHead?.classList.toggle("is-turnover-mode", state.universe === "turnover");
    renderRows(el.screenerRows, filterStocks("screener"), "screener", { live });
    renderStrategyInfo();
    return;
  }

  if (state.screen === "strategy") {
    renderStrategyBoard();
    return;
  }

  if (state.screen === "watchlist") {
    const signals = watchSignals(getActiveWatchStocks());
    renderRows(el.watchRows, filterStocks("watchlist", signals), "watchlist", { signals });
    renderWatchManager(signals);
    renderHoldingsPanel();
    return;
  }

  if (state.screen === "technical") {
    renderTechnicalAnalysis();
    return;
  }

  if (state.screen === "surveillance") {
    renderSurveillanceScreen();
    return;
  }

  if (state.screen === "more") renderMorePanel();
}

function isEditableDraftControl(node) {
  if (!(node instanceof Element)) return false;
  if (node.matches("textarea, select, [contenteditable=true]")) return true;
  if (!node.matches("input")) return false;
  return !["button", "submit", "reset", "hidden", "image", "file"].includes(String(node.type || "text").toLowerCase());
}

function hasUnsavedFormDraft(root) {
  if (!root) return false;
  return [...root.querySelectorAll("input, textarea, select")].some((control) => {
    const type = String(control.type || "").toLowerCase();
    if (["button", "submit", "reset", "hidden", "image", "file"].includes(type)) return false;
    if (type === "checkbox" || type === "radio") return control.checked !== control.defaultChecked;
    if (control instanceof HTMLSelectElement) {
      const options = [...control.options];
      if (control.multiple) return options.some((option) => option.selected !== option.defaultSelected);
      const explicitDefault = options.findIndex((option) => option.defaultSelected);
      // 單選 select 沒寫 selected 時，瀏覽器會隱含選第一項；這是初始值，不是使用者草稿。
      const defaultIndex = explicitDefault >= 0 ? explicitDefault : (options.length ? 0 : -1);
      return control.selectedIndex !== defaultIndex;
    }
    return control.value !== control.defaultValue;
  });
}

// 作用中清單和明細會以 innerHTML 更新；背景行情刷新前記住可重建控制項的穩定 data-* 身分，
// 重畫後把鍵盤焦點放回同一筆資料。使用者已移到別處時不搶焦點。
function captureLiveFocus() {
  const active = document.activeElement;
  if (!(active instanceof Element) || active === document.body || active === document.documentElement) return null;
  const scope = active.closest("[id]");
  return {
    element: active,
    id: active.id || "",
    scopeId: scope?.id || "",
    tagName: active.tagName.toLowerCase(),
    data: [...active.attributes]
      .filter((attribute) => attribute.name.startsWith("data-"))
      .map((attribute) => [attribute.name, attribute.value]),
  };
}

function restoreLiveFocus(snapshot) {
  if (!snapshot) return;
  const current = document.activeElement;
  if (current && current !== document.body && current !== document.documentElement) return;
  if (snapshot.element.isConnected) {
    // insertBefore 搬移同一列時，原按鈕仍在文件內，但焦點可能已經掉到 body。
    if (snapshot.scopeId === "screenerRows") snapshot.element.focus({ preventScroll: true });
    return;
  }

  let replacement = snapshot.id ? document.getElementById(snapshot.id) : null;
  if (!replacement && snapshot.data.length) {
    const scope = snapshot.scopeId ? document.getElementById(snapshot.scopeId) : document;
    replacement = [...(scope?.getElementsByTagName(snapshot.tagName) || [])].find((candidate) =>
      snapshot.data.every(([name, value]) => candidate.getAttribute(name) === value)
    ) || null;
  }
  if (replacement instanceof HTMLElement && !replacement.hasAttribute("disabled") && !replacement.closest("[hidden]")) {
    replacement.focus({ preventScroll: true });
  }
}

function render({ preserveLiveDrafts = false, restoreFocus = false } = {}) {
  const focusSnapshot = restoreFocus ? captureLiveFocus() : null;
  const activeScreen = document.querySelector(`[data-screen-panel="${state.screen}"]`);
  const detailPanel = document.getElementById("detailPanel");
  const active = document.activeElement;
  const activeEditable = isEditableDraftControl(active);
  // 背景輪詢絕不能清掉尚未送出的券商憑證、密碼、帳號或到價表單。
  // 一般使用者動作仍走 render() 預設路徑，成功送出後可正常清空敏感欄位。
  const preserveActiveScreen = preserveLiveDrafts && Boolean(activeScreen) && (
    (activeEditable && activeScreen.contains(active))
    || (state.screen === "more" && hasUnsavedFormDraft(activeScreen))
  );
  const preserveDetail = preserveLiveDrafts && Boolean(detailPanel) && (
    (activeEditable && detailPanel.contains(active))
    || hasUnsavedFormDraft(detailPanel)
  );

  if (state.selectedCode && state.selectedCode !== persistedSelectedCode) {
    persistedSelectedCode = state.selectedCode;
    try {
      window.localStorage.setItem(
        SELECTED_CODE_STORAGE_KEY,
        JSON.stringify({ code: state.selectedCode, date: getTaiwanClockParts().isoDate })
      );
    } catch {
      // 無法寫入儲存空間時忽略，只是下次開啟不會記住。
    }
  }
  updateActiveNav();
  if (!preserveActiveScreen) {
    renderActiveScreen({ live: preserveLiveDrafts });
    pulseChangedQuotes();
  }
  renderListFilterStatus();
  renderMarketPill();
  renderDataStatus();
  // 只保留同檔表單，行情、時間、區間與走勢仍隨本輪更新。
  renderDetail({ preserveDrafts: preserveDetail });
  syncTabAccessibility();
  refreshLucideIcons();
  if (restoreFocus) restoreLiveFocus(focusSnapshot);
}

function renderLiveDataUpdate() {
  // WebKit 在替換整批行情列時可能把捲動位置歸零。桌機捲選股面板，
  // 窄版捲整頁。只保留輪詢前的位置，使用者主動切頁、篩選、排序仍走 render()。
  const panel = state.screen === "screener" ? el.screenerRows.closest(".screen") : null;
  const pageTop = panel && document.scrollingElement?.scrollTop;
  const panelTop = panel?.scrollTop;
  render({ preserveLiveDrafts: true, restoreFocus: true });
  if (panelTop) panel.scrollTop = panelTop;
  if (pageTop) document.scrollingElement.scrollTop = pageTop;
}

document.addEventListener("keydown", (event) => {
  const currentTab = event.target.closest?.('[role="tab"]');
  const tabList = currentTab?.parentElement?.closest?.('[role="tablist"]');
  if (!currentTab || !tabList || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
  const tabs = [...tabList.children].filter((child) => child.matches?.('[role="tab"]'));
  if (tabs.length < 2) return;
  event.preventDefault();
  const currentIndex = Math.max(0, tabs.indexOf(currentTab));
  const nextIndex = event.key === "Home"
    ? 0
    : event.key === "End"
      ? tabs.length - 1
      : (currentIndex + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
  tabs[nextIndex].focus();
  tabs[nextIndex].click();
});

function updateCrossHint(form) {
  form.nextElementSibling.hidden = !form.elements.op.value.startsWith("cross-");
}
el.priceAlertBox.addEventListener("change", event => {
  if (event.target.name === "op") updateCrossHint(event.target.form);
});

document.addEventListener("submit", (event) => {
  if (event.target === el.technicalForm) {
    event.preventDefault();
    state.screen = "technical";
    analyzeTechnicalFromInput({ notify: true });
    return;
  }
  if (event.target.closest("#strategyInspectForm")) {
    event.preventDefault();
    loadStrategyInspect(document.getElementById("strategyInspectInput")?.value || "");
    return;
  }
  const brokerForm = event.target.closest("[data-broker-settings-form]");
  if (brokerForm) {
    event.preventDefault();
    saveBrokerSettingsFromForm(brokerForm);
  }
  const adminForm = event.target.closest("[data-admin-user-form]");
  if (adminForm) {
    event.preventDefault();
    createAdminUserFromForm(adminForm);
  }
  const passwordForm = event.target.closest("[data-password-form]");
  if (passwordForm) {
    event.preventDefault();
    changeOwnPasswordFromForm(passwordForm);
  }
  const noteForm = event.target.closest("[data-note-form]");
  if (noteForm) {
    event.preventDefault();
    const textarea = noteForm.querySelector("textarea");
    const text = String(textarea?.value || "").trim();
    if (!text) return;
    textarea.value = "";
    textarea.blur();
    submitStockNote(state.selectedCode, text);
  }
  const companyForm = event.target.closest("[data-company-form]");
  if (companyForm) {
    event.preventDefault();
    const textarea = companyForm.querySelector("textarea");
    const summary = String(textarea?.value || "").trim();
    textarea?.blur();
    saveCompanySummary(state.technicalCode, summary);
  }
  const alertForm = event.target.closest("[data-alert-form]");
  if (alertForm) {
    event.preventDefault();
    const op = alertForm.elements.op?.value || ">=";
    const price = alertForm.elements.price?.value || "";
    const direction = op === "<=" || op === "cross-down" ? "<=" : ">=";
    if (addPriceAlert(alertForm.dataset.alertCode, direction, price, { cross: op.startsWith("cross-") })) {
      alertForm.reset();
      if (alertForm.contains(document.activeElement)) document.activeElement.blur();
      render();
    }
  }
  const dividendReceiveForm = event.target.closest("[data-dividend-receive-form]");
  if (dividendReceiveForm) {
    event.preventDefault();
    const record = tradesState.records.find((item) => item.id === dividendReceiveForm.dataset.recordId);
    const receivedDate = String(dividendReceiveForm.elements.receivedDate?.value || "");
    const receivedAmount = Number(dividendReceiveForm.elements.receivedAmount?.value);
    const receiveMode = dividendReceiveForm.dataset.receiveMode || "receive";
    const expectedStatus = receiveMode === "correct" ? "received" : "receivable";
    if (!record || record.side !== "dividend" || record.status !== expectedStatus) {
      showToast("這筆股利狀態已在其他視窗變更，請重新整理後再試");
      return;
    }
    if (!isValidTradeDateInput(receivedDate)) {
      showToast("請選擇有效的入帳日，且不可晚於台北今天");
      return;
    }
    if (compactTradeDate(receivedDate) < tradeDateOf(record)) {
      showToast("入帳日不可早於股利認列日");
      return;
    }
    if (!Number.isFinite(receivedAmount) || receivedAmount < 0) {
      showToast("實收金額必須是 0 或正數");
      return;
    }
    document.activeElement?.blur?.();
    const submitButton = dividendReceiveForm.querySelector("[data-dividend-receive]");
    if (submitButton && !tradesState.mutating) {
      submitButton.disabled = true;
      submitButton.setAttribute("aria-busy", "true");
      submitButton.textContent = "儲存中…";
    }
    updateTradeRecord(record.id, { status: "received", receivedDate, receivedAmount });
    return;
  }
  const tradeForm = event.target.closest("[data-trade-form]");
  if (tradeForm) {
    event.preventDefault();
    if (tradesState.mutating) return;
    const editingId = String(tradesEditingId || "");
    const editingRecord = editingId ? tradesState.records.find((record) => record.id === editingId) : null;
    if (editingId && (!editingRecord || editingRecord.side === "dividend")) {
      showToast("找不到要修正的交易紀錄，請重新整理後再試");
      return;
    }
    const sideValue = tradeForm.elements.side?.value;
    const code = normalizeStockCodeInput(tradeForm.elements.code?.value);
    const instrumentType = tradeForm.elements.instrumentType?.value || "stock";
    const session = tradeForm.elements.session?.value || "unknown";
    const requestedDayTradeStatus = sideValue === "sell" ? tradeForm.elements.dayTradeStatus?.value || "none" : "none";
    const canKeepLegacyDayTrade = editingRecord && tradeDayTradeOf(editingRecord).status === "legacyDeclared";
    const allowedDayTradeStatuses = new Set([
      "none",
      "brokerConfirmed",
      "userConfirmed",
      ...(canKeepLegacyDayTrade ? ["legacyDeclared"] : []),
    ]);
    const dayTradeStatus = allowedDayTradeStatuses.has(requestedDayTradeStatus) ? requestedDayTradeStatus : "none";
    const isConfirmedDayTrade = ["brokerConfirmed", "userConfirmed"].includes(dayTradeStatus);
    const matchedText = String(tradeForm.elements.matchedShares?.value || "").trim();
    const matchedShares = isConfirmedDayTrade
      ? Number(matchedText)
      : dayTradeStatus === "legacyDeclared" ? Number(tradeDayTradeOf(editingRecord).matchedShares || 0) : 0;
    const feeText = String(tradeForm.elements.feeAmountTwd?.value || "").trim();
    const taxText = String(tradeForm.elements.taxAmountTwd?.value || "").trim();
    const executedTime = String(tradeForm.elements.executedTime?.value || "").trim();
    const stockMeta = stocks.find((stock) => stock.code === code);
    const market = stockMeta?.exchange === "TPEx" ? "TPEx" : stockMeta?.exchange ? "TWSE" : "unknown";
    const fields = {
      code,
      market,
      instrumentType,
      instrumentSource: "user",
      side: sideValue === "sell" ? "sell" : sideValue === "dividend" ? "dividend" : "buy",
      price: Number(tradeForm.elements.price?.value),
      shares: Number(tradeForm.elements.shares?.value),
      date: tradeForm.elements.date?.value || "",
      tradeDate: tradeForm.elements.date?.value || "",
      executedAt: executedTime
        ? `${tradeForm.elements.date?.value || ""}T${executedTime.length === 5 ? `${executedTime}:00` : executedTime}+08:00`
        : "",
      session: sideValue === "dividend" ? "unknown" : session,
      brokerAccountId: editingRecord?.brokerAccountId || "default",
      currency: "TWD",
      dayTrade: {
        status: dayTradeStatus,
        matchedShares,
        pairId: String(editingRecord?.dayTrade?.pairId || ""),
      },
      ...(feeText ? { feeAmountTwd: Number(feeText), feeSource: "broker" } : {}),
      ...(sideValue === "sell" && taxText ? { taxAmountTwd: Number(taxText), taxSource: "broker" } : {}),
      ...(sideValue === "dividend" ? {
        status: "received",
        receivedDate: tradeForm.elements.date?.value || "",
        receivedAmount: Number(tradeForm.elements.receivedAmount?.value),
        fee: null,
        feeAmountTwd: null,
      } : {}),
    };
    clearTradeFormError(tradeForm);
    if (!isValidSecurityCode(fields.code)) {
      showTradeFormError(tradeForm, "code", "請輸入 4～6 碼的英數證券代號");
      return;
    }
    if (editingRecord && fields.side === "dividend") {
      showTradeFormError(tradeForm, "side", "買賣紀錄不能改成股利；請另新增一筆股利紀錄");
      return;
    }
    if (!isValidTradeDateInput(fields.date)) {
      showTradeFormError(tradeForm, "date", "請選擇有效的成交日，且不可晚於台北今天");
      return;
    }
    if (!Number.isFinite(fields.price) || fields.price <= 0 || !Number.isInteger(fields.shares) || fields.shares <= 0) {
      showTradeFormError(tradeForm, "price", "成交價要是正數，股數要是正整數（1 張 = 1000 股）");
      return;
    }
    if (feeText && (!Number.isFinite(fields.feeAmountTwd) || fields.feeAmountTwd < 0)) {
      showTradeFormError(tradeForm, "feeAmountTwd", "券商實際手續費必須是 0 或正數");
      return;
    }
    if (taxText && (!Number.isFinite(fields.taxAmountTwd) || fields.taxAmountTwd < 0)) {
      showTradeFormError(tradeForm, "taxAmountTwd", "券商實際證交稅必須是 0 或正數");
      return;
    }
    if (isConfirmedDayTrade) {
      if (fields.side !== "sell" || instrumentType !== "stock") {
        showTradeFormError(tradeForm, "dayTradeStatus", "股票當沖減半稅率只適用已確認的股票賣出");
        return;
      }
      if (!Number.isInteger(matchedShares) || matchedShares <= 0 || matchedShares > fields.shares) {
        showTradeFormError(tradeForm, "matchedShares", "請填券商確認的當沖配對股數，且不可超過本筆成交股數");
        return;
      }
      if (["oddLot", "block"].includes(session)) {
        showTradeFormError(tradeForm, "session", "零股與鉅額交易不適用現股當沖");
        return;
      }
    }
    if (fields.side === "dividend" && (!String(tradeForm.elements.receivedAmount?.value || "").trim() || !Number.isFinite(fields.receivedAmount) || fields.receivedAmount < 0)) {
      showTradeFormError(tradeForm, "receivedAmount", "手動記錄已入帳股利時，請填實際收到的總金額");
      return;
    }
    const formDraft = captureTradeFormDraft(tradeForm);
    document.activeElement?.blur?.(); // 讓面板可重繪
    const submitButton = tradeForm.querySelector('button[type="submit"]');
    if (submitButton && !tradesState.mutating) {
      submitButton.disabled = true;
      submitButton.setAttribute("aria-busy", "true");
      submitButton.textContent = "儲存中…";
    }
    if (editingRecord) {
      saveEditedTradeRecord(editingRecord.id, fields, {
        feeProvided: feeText !== "",
        taxProvided: fields.side === "sell" && taxText !== "",
      }, formDraft);
    } else {
      addTradeRecord(fields, formDraft);
    }
  }
});

// 交易紀錄刪除＋除息日「記應收」及實際入帳／更正（庫存損益面板）。
document.addEventListener("click", (event) => {
  const editCancel = event.target.closest("[data-trade-edit-cancel]");
  if (editCancel) {
    editCancel.blur();
    cancelTradeEdit();
    return;
  }
  const editBtn = event.target.closest("[data-trade-edit]");
  if (editBtn) {
    editBtn.blur();
    beginTradeEdit(editBtn.dataset.tradeEdit);
    return;
  }
  const loadMore = event.target.closest("[data-trade-load-more]");
  if (loadMore) {
    // 必須先 blur：真實瀏覽器點擊會把焦點留在這顆 button 上，而 renderHoldingsPanel()
    // 遇到 panel 內有 activeElement 就會 early-return（保護表單輸入），畫面因此完全不動。
    // jsdom 的 .click() 不移動焦點，所以既有測試看不出來。其餘同層 handler 都已 blur。
    loadMore.blur();
    tradesHistoryLimit = Math.min(tradesState.records.length, tradesHistoryLimit + 40);
    renderHoldingsPanel();
    return;
  }
  const removeBtn = event.target.closest("[data-trade-remove]");
  if (removeBtn) {
    removeBtn.blur();
    removeTradeRecord(removeBtn.dataset.tradeRemove);
    return;
  }
  const caQuick = event.target.closest("[data-corporate-action-quick]");
  if (caQuick) {
    // 必須先 blur：renderHoldingsPanel 遇到 panel 內有 activeElement 就會 early-return，
    // 沒 blur 的話畫面完全不動（「載入更多」踩過同一個坑）。
    caQuick.blur();
    if (!tradesState.mutating) {
      caQuick.disabled = true;
      caQuick.setAttribute("aria-busy", "true");
      caQuick.textContent = "儲存除權配股中…";
    }
    const exDate = caQuick.dataset.exDate;
    addTradeRecord({
      id: `ca-${caQuick.dataset.code}-${exDate}`,
      code: caQuick.dataset.code,
      side: "corporateAction",
      date: exDate,
      tradeDate: exDate,
      stockRatio: Number(caQuick.dataset.stockRatio) || 0,
      subscriptionRatio: Number(caQuick.dataset.subscriptionRatio) || 0,
      subscriptionPrice: Number(caQuick.dataset.subscriptionPrice) || 0,
      createdAt: new Date().toISOString(),
    });
    return;
  }
  const exportCsv = event.target.closest('[data-action="export-trades-csv"]');
  if (exportCsv) {
    downloadTradesCsv(exportCsv.dataset.csv);
    return;
  }
  const divQuick = event.target.closest("[data-dividend-quick]");
  if (divQuick) {
    divQuick.blur();
    if (!tradesState.mutating) {
      divQuick.disabled = true;
      divQuick.setAttribute("aria-busy", "true");
      divQuick.textContent = "儲存應收中…";
    }
    const relatedTrade = tradesState.records.find((record) => record.code === divQuick.dataset.code && record.side !== "dividend");
    const exDate = divQuick.dataset.exDate;
    addTradeRecord({
      id: divQuick.dataset.recordId,
      code: divQuick.dataset.code,
      market: divQuick.dataset.exchange === "TPEx" ? "TPEx" : "TWSE",
      instrumentType: relatedTrade ? tradeInstrumentOf(relatedTrade) : "stock",
      instrumentSource: relatedTrade?.instrumentSource || "user",
      side: "dividend",
      price: Number(divQuick.dataset.cash),
      shares: Number(divQuick.dataset.shares),
      date: exDate,
      tradeDate: exDate,
      executedAt: "",
      session: "unknown",
      brokerAccountId: relatedTrade?.brokerAccountId || "default",
      currency: "TWD",
      dayTrade: { status: "none", matchedShares: 0, pairId: "" },
      exDate,
      eventId: divQuick.dataset.eventId,
      entitledShares: Number(divQuick.dataset.shares),
      source: "official-event",
      status: "receivable",
      fee: null,
      feeAmountTwd: null,
    });
  }
});
document.addEventListener("change", (event) => {
  const personalBackupFile = event.target.closest("#personalBackupFile");
  if (personalBackupFile) {
    void previewPersonalBackupFile(personalBackupFile);
    return;
  }
  if (event.target.closest("#personalBackupConfirm")) {
    syncPersonalBackupControls();
    return;
  }
  const tradeCodeInput = event.target.closest('[data-trade-form] input[name="code"]');
  if (tradeCodeInput) {
    const form = tradeCodeInput.closest("[data-trade-form]");
    tradeCodeInput.value = normalizeStockCodeInput(tradeCodeInput.value);
    form.dataset.productUserEditVersion = "0";
    refreshTradeInstrumentProfile(form);
    return;
  }
  const tradeControl = event.target.closest('[data-trade-form] select[name="side"], [data-trade-form] select[name="instrumentType"], [data-trade-form] [data-trade-daytrade-status]');
  if (tradeControl) {
    const form = tradeControl.closest("[data-trade-form]");
    if (tradeControl.name === "instrumentType") {
      form.dataset.productUserEditVersion = String(Number(form.dataset.productUserEditVersion || 0) + 1);
    }
    syncTradeFormControls(form, { focusDividend: tradeControl.name === "side" && tradeControl.value === "dividend" });
    return;
  }
  const discountInput = event.target.closest("[data-trade-discount]");
  if (!discountInput) return;
  discountInput.blur();
  saveTradeSettings(discountInput.value);
});

document.addEventListener("input", (event) => {
  if (event.target.closest("#personalBackupPassword")) syncPersonalBackupControls();
});

// 到價提醒的刪除（detail 面板與「更多 → 訊號提醒」兩處共用同一個 data 屬性）。
document.addEventListener("click", (event) => {
  // 手機導覽（M5）：底部籤數 5／7；加到主畫面（只在瀏覽器給了 beforeinstallprompt 時才有這顆鈕）
  const navTabs = event.target.closest("[data-nav-tabs]");
  if (navTabs) {
    try {
      localStorage.setItem(NAV_TABS_KEY, navTabs.dataset.navTabs === "7" ? "7" : "5");
    } catch {
      // 私密視窗存不了也照樣切換這一次
    }
    applyNavTabsMode();
    render();
    return;
  }
  if (event.target.closest("[data-pwa-install]")) {
    const prompt = pwaState.deferredPrompt;
    if (!prompt) return;
    pwaState.deferredPrompt = null;
    Promise.resolve(prompt.prompt()).then(() => prompt.userChoice).then((choice) => {
      if (choice?.outcome === "accepted") pwaState.installed = true;
      renderLiveDataUpdate();
    }).catch(() => renderLiveDataUpdate());
    return;
  }
  // 手機逐日表（M4）：› 展開單日其餘欄位（只改 DOM＋記進 Set，不整頁重繪）；「顯示更早」一次 +20 天
  const verifyToggle = event.target.closest("[data-verify-toggle]");
  if (verifyToggle) {
    const key = verifyToggle.dataset.verifyToggle;
    const open = !verifyHistoryState.expanded.has(key);
    if (open) verifyHistoryState.expanded.add(key); else verifyHistoryState.expanded.delete(key);
    verifyToggle.closest(".verify-history-row")?.classList.toggle("is-expanded", open);
    verifyToggle.setAttribute("aria-expanded", open ? "true" : "false");
    return;
  }
  if (event.target.closest("[data-verify-more]")) {
    verifyHistoryState.visibleDays += 20;
    render();
    return;
  }
  // 手機的到價提醒說明摺在 ⓘ 後面（桌機 CSS 不顯示這顆鈕）
  const helpToggle = event.target.closest("[data-alert-help]");
  if (helpToggle) {
    detailSheetState.alertHelpOpen = !detailSheetState.alertHelpOpen;
    helpToggle.setAttribute("aria-expanded", detailSheetState.alertHelpOpen ? "true" : "false");
    helpToggle.closest(".price-alert-box")?.classList.toggle("is-help-open", detailSheetState.alertHelpOpen);
    return;
  }
  const rearm = event.target.closest("[data-alert-rearm]");
  if (rearm) { rearmAlert(rearm.dataset.alertRearm); return; }
  const toggleHistory = event.target.closest("[data-alert-history]");
  if (toggleHistory) {
    const id = toggleHistory.dataset.alertHistory;
    const open = !expandedAlertHistory.has(id);
    if (open) expandedAlertHistory.add(id); else expandedAlertHistory.delete(id);
    toggleHistory.setAttribute("aria-expanded", String(open));
    toggleHistory.textContent = toggleHistory.textContent.replace(/[▴▾]$/, open ? "▴" : "▾");
    toggleHistory.nextElementSibling.hidden = !open;
    return;
  }
  const removeBtn = event.target.closest("[data-alert-remove]");
  if (!removeBtn) return;
  removePriceAlert(removeBtn.dataset.alertRemove);
  render();
});

el.loginForm?.addEventListener("submit", (event) => {
  event.preventDefault();
  loginWithCredentials(el.loginUsername?.value || "", el.loginPassword?.value || "");
});
document.getElementById("loginClose")?.addEventListener("click", () => setLoginGateVisible(false, ""));

function openStrategyLegend(trigger = document.activeElement) {
  const legend = document.getElementById("strategyLegend");
  if (!legend) return;
  openDialogLayer(legend, { trigger, initialFocus: "#strategyLegendClose" });
  legend.querySelector(".legend-modal-body").scrollTop = 0;
  document.getElementById("strategyLegendToggle")?.setAttribute("aria-expanded", "true");
}

function closeStrategyLegend() {
  const legend = document.getElementById("strategyLegend");
  if (legend) closeDialogLayer(legend);
  document.getElementById("strategyLegendToggle")?.setAttribute("aria-expanded", "false");
}

// 原生 button 會自行把 Enter／Space 轉成 click；這兩種既有自訂 role=button 元件則用同一條
// 委派路徑補齊鍵盤操作。卡片內若是另一個可互動控制項，交還給該控制項，避免連帶開啟卡片。
document.addEventListener("keydown", (event) => {
  if (event.repeat || !["Enter", " ", "Spacebar"].includes(event.key)) return;
  const target = event.target instanceof Element ? event.target : null;
  if (!target) return;

  const glossTrigger = target.closest("[data-glossary-term]");
  if (glossTrigger) {
    event.preventDefault();
    glossTrigger.click();
    return;
  }

});

document.addEventListener("click", async (event) => {
  // 名詞點擊：攔在最前面 → 開名詞解釋並跳到該詞，且不讓事件冒泡去觸發「點卡片開詳情」。
  const glossTrigger = event.target.closest("[data-glossary-term]");
  if (glossTrigger) {
    const glossOpener = glossTrigger.closest("button, a[href], [role=button], [tabindex]") || document.activeElement;
    openGlossaryAtTerm(glossTrigger.dataset.glossaryTerm || "", glossOpener);
    return;
  }

  const noteDelete = event.target.closest("[data-note-delete]");
  if (noteDelete) {
    deleteStockNote(state.selectedCode, noteDelete.dataset.noteDelete);
    return;
  }

  if (event.target.closest("[data-company-edit]")) {
    companyState.editing = true;
    renderCompanyProfile();
    return;
  }

  if (event.target.closest("[data-company-cancel]")) {
    companyState.editing = false;
    renderCompanyProfile();
    return;
  }

  const filter = event.target.closest("[data-alert-filter]");
  if (filter) {
    alertFilter = filter.dataset.alertFilter;
    document.getElementById("alertCenterList").innerHTML = renderAlertCenter();
    document.querySelector('[data-alert-filter][aria-pressed="true"]')?.focus({ preventScroll: true });
    return;
  }
  if (event.target.closest("[data-test-sound]")) {
    showToast(playAlertBeep() ? "已嘗試播放，若沒有聲音請檢查裝置音量與瀏覽器設定" : "此裝置無法播放提醒音效");
    return;
  }
  if (event.target.closest("[data-test-notification]")) {
    const sent = notifyPriceAlert({id:"test"}, "提醒中心測試", "這是測試通知，沒有觸發到價提醒。", { test: true });
    showToast(sent ? "已送出測試通知，請檢查系統通知" : "無法送出，請檢查瀏覽器通知權限");
    return;
  }
  const stockButton = event.target.closest("[data-alert-stock]");
  if (stockButton) {
    const code = normalizeStockCodeInput(stockButton.dataset.alertStock);
    const scope = authScopeGeneration;
    const stock = stocks.find(s => s.code === code) || await ensureStockForDetailCode(code);
    if (scope !== authScopeGeneration || state.screen !== "more" || state.morePanel !== "alerts") return;
    if (!stock) { showToast("尚未取得這檔股票的報價"); return; }
    state.selectedCode = state.technicalCode = code;
    renderDetail();
    refreshLucideIcons();
    openDetailPanel(stockButton);
    return;
  }

  const noteOpen = event.target.closest("[data-note-open]");
  if (noteOpen) {
    const code = normalizeStockCodeInput(noteOpen.dataset.noteOpen);
    await ensureStockForDetailCode(code);
    state.selectedCode = code;
    state.technicalCode = code;
    render();
    openDetailPanel(noteOpen);
    return;
  }

  const reloadNotesFeed = event.target.closest('[data-action="reload-notes-feed"]');
  if (reloadNotesFeed) {
    loadNotesFeed();
    return;
  }

  if (event.target.id === "personalBackupModal") {
    closePersonalBackupRestore();
    return;
  }
  const closePersonalBackup = event.target.closest('[data-action="close-personal-backup"]');
  if (closePersonalBackup) {
    closePersonalBackupRestore();
    return;
  }
  const downloadBackup = event.target.closest('[data-action="download-personal-backup"]');
  if (downloadBackup) {
    await downloadPersonalBackup(downloadBackup);
    return;
  }
  const downloadMachine = event.target.closest('[data-action="download-machine-export"]');
  if (downloadMachine) {
    await downloadMachineExport(downloadMachine);
    return;
  }
  const openPersonalRestore = event.target.closest('[data-action="open-personal-restore"]');
  if (openPersonalRestore) {
    openPersonalBackupRestore(openPersonalRestore);
    return;
  }
  const applyPersonalRestore = event.target.closest('[data-action="restore-personal-backup"]');
  if (applyPersonalRestore) {
    await restorePersonalBackup();
    return;
  }

  const sourceOption = event.target.closest("[data-source-option]");
  if (sourceOption) {
    const nextSource = sourceOption.dataset.sourceOption === "broker" ? "broker" : "official";
    if (nextSource === "broker") {
      if (!authState.user) {
        // 未登入：先帶去教學頁看怎麼申請與串接，不直接擋在登入畫面。
        state.screen = "more";
        state.morePanel = "brokerGuide";
        render();
        showToast("券商資料需要登入後設定，先看這頁的申請教學");
        return;
      }
      if (!sourceState.sources?.broker && !sourceState.loading) {
        await loadSourceStatus();
      }
      if (!isBrokerSourceReady()) {
        switchToOfficialFallback(sourceState.sources?.broker?.message || "券商 API 未設定", {
          notify: true,
          refresh: getSelectedSource() !== "official",
        });
        // 還沒設定富邦 API：直接帶去教學與設定頁，而不是只留一句提示。
        state.screen = "more";
        state.morePanel = "brokerGuide";
        if (!brokerSettingsState.loaded) loadBrokerSettings();
        render();
        return;
      }
    }
    if (sourceState.selected !== nextSource) {
      if (getSelectedSource() !== nextSource) { crossSamples.clear(); pauseMonitoring("已切換來源，等待新成交"); }
      sourceState.selected = nextSource;
      saveDataSource();
      dataState.mode = nextSource;
      dataState.error = "";
      marketState.error = "";
      render();
      loadMarketSummary({ notify: true });
      loadMarketData({ notify: true });
      showToast(`已切換為${getSelectedSourceLabel()}`);
    }
    return;
  }

  const adminReset = event.target.closest("[data-admin-reset]");
  if (adminReset) {
    resetAdminUserPassword(adminReset.dataset.adminReset, adminReset.dataset.adminUsername || "");
    return;
  }
  const adminDelete = event.target.closest("[data-admin-delete]");
  if (adminDelete) {
    deleteAdminUser(adminDelete.dataset.adminDelete, adminDelete.dataset.adminUsername || "");
    return;
  }

  if (event.target.closest('#operationalStatusToggle') && !operationalStatusState.loaded) {
    void loadOperationalStatus();
  }
  if (event.target.closest('[data-action="refresh-operational-status"]')) {
    void loadOperationalStatus();
    renderLiveDataUpdate();
    return;
  }
  const moreAction = event.target.closest('[data-action="refresh-data"], [data-action="enable-alert-notifications"], [data-action="open-filter"], [data-action="test-broker"], [data-action="delete-broker"], [data-action="reload-users"], [data-action="logout"], [data-action="toggle-surveillance"]');
  if (moreAction) {
    if (moreAction.dataset.action === "refresh-data") {
      loadMarketSummary({ notify: true });
      loadMarketData({ notify: true });
      // 掃描進行中不重複啟動第二次（序號守門只會丟棄舊回應，server 仍會多跑一輪）。
      if (overnightState.loading) showToast("隔日沖清單仍在產生中，完成後會自動更新，不重複啟動");
      else loadOvernightSignals({ notify: true });
    }
    if (moreAction.dataset.action === "enable-alert-notifications") {
      moreAction.blur();
      void requestPriceAlertNotifications().then(() => render());
    }
    if (moreAction.dataset.action === "toggle-surveillance") {
      setShowSurveillance(!state.showSurveillance);
      showToast(state.showSurveillance ? "已顯示注意/處置股（含風險標示）" : "已隱藏注意/處置股");
    }
    if (moreAction.dataset.action === "open-filter") {
      openFilterDrawer(moreAction);
    }
    if (moreAction.dataset.action === "test-broker") {
      testBrokerSettings();
    }
    if (moreAction.dataset.action === "delete-broker") {
      deleteBrokerSettings();
    }
    if (moreAction.dataset.action === "reload-users") {
      loadAdminUsers();
    }
    if (moreAction.dataset.action === "logout") {
      logout();
    }
    return;
  }

  const watchFilter = event.target.closest("[data-watch-filter]");
  if (watchFilter) {
    state.watchFilter = watchFilter.dataset.watchFilter;
    clearWatchSelection();
    render();
    el.watchBrief.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
    return;
  }

  const emptyWatchAdd = event.target.closest("[data-empty-watch-add]");
  if (emptyWatchAdd) {
    openWatchAddModal();
    return;
  }

  const watchSelect = event.target.closest("[data-watch-select]");
  if (watchSelect) {
    toggleWatchSelection(watchSelect.dataset.watchSelect);
    render();
    return;
  }

  const watchRemove = event.target.closest("[data-watch-remove]");
  if (watchRemove) {
    const code = watchRemove.dataset.watchRemove;
    const stock = stocks.find((item) => item.code === code);
    const list = watchLists[state.watchList] || watchLists[1];
    list.delete(code);
    saveWatchLists();
    if (state.selectedCode === code) {
      const nextStock = stocks.find((item) => list.has(item.code));
      if (nextStock) {
        state.selectedCode = nextStock.code;
      }
    }
    render();
    showToast(`${stock?.name || code} 已從自選股清單 ${state.watchList} 刪除`);
    return;
  }

  const watchTab = event.target.closest("[data-watch-list]");
  if (watchTab) {
    state.screen = "watchlist";
    state.watchList = watchTab.dataset.watchList;
    state.watchFilter = "all";
    state.watchEditMode = false;
    clearWatchSelection();
    render();
    return;
  }

  const detailTab = event.target.closest("[data-detail-tab]");
  if (detailTab) {
    state.detailTab = detailTab.dataset.detailTab;
    renderDetail();
    syncTabListAccessibility(detailTab.closest('[role="tablist"]'), detailTab);
    return;
  }

  const indicator = event.target.closest("[data-indicator]");
  if (indicator) {
    state.indicator = indicator.dataset.indicator;
    renderDetail();
    return;
  }

  const analysisPeriod = event.target.closest("[data-analysis-period]");
  if (analysisPeriod) {
    state.screen = "technical";
    state.technicalPeriod = analysisPeriod.dataset.analysisPeriod;
    render();
    analyzeTechnicalFromInput({ notify: true });
    return;
  }

  const setting = event.target.closest("[data-setting]");
  if (setting) {
    const settingName = setting.dataset.setting;
    if (settingName === "glossary") {
      openGlossary("", true, setting);
      return;
    }
    state.morePanel = settingName;
    if (settingName === "backup" && !authState.user) {
      setLoginGateVisible(true, "登入後才能備份或復原個人資料");
      render();
      return;
    }
    if (settingName === "backup") {
      render();
      return;
    }
    if (settingName === "system" && !authState.user) {
      setLoginGateVisible(true, "登入後才能管理帳號");
      render();
      return;
    }
    if (settingName === "system") {
      if (authState.user?.role === "admin" && !adminUsersState.loaded) loadAdminUsers();
      showToast("帳號管理");
      render();
      return;
    }
    if (settingName === "notesFeed") {
      if (!notesFeedState.loaded) loadNotesFeed();
      render();
      return;
    }
    if (settingName === "source") {
      showToast(`${getSelectedSourceLabel()}：${dataState.error || dataState.source || "等待更新"}`);
    } else if (settingName === "brokerGuide") {
      if (!brokerSettingsState.loaded) loadBrokerSettings();
      showToast("券商 API 金鑰請只放在後端設定，不要放手機網頁");
    } else if (settingName === "alerts") {
      alertFilter = "all";
      activateScreen("more");
      const heading = document.getElementById("alertCenterTitle");
      heading?.focus({ preventScroll: true });
      heading?.scrollIntoView?.({ block: "start" });
      return;
    } else if (settingName === "risk") {
      showToast("風險規則已固定套用在隔日沖公式");
    }
    render();
    return;
  }

  const overnightPick = event.target.closest("[data-overnight-code]");
  if (overnightPick) {
    const code = normalizeStockCodeInput(overnightPick.dataset.overnightCode);
    const group = overnightPick.dataset.overnightGroup;
    const exchange = overnightPick.dataset.overnightExchange;
    const displayed = (overnightState.groups?.[group] || []).filter(pick=>pick.code===code && pick.exchange===exchange && pick.group===group);
    const pick = displayed.length === 1 ? displayed[0] : {code,exchange,group:group || null};
    const publication = !overnightPick.classList.contains('verify-chip') && displayed.length === 1
      && overnightPick.dataset.overnightCapture === overnightState.publication?.captureId ? overnightState.publication : null;
    detailTradePlanContext = tradePlanFromDisplayedPick(pick,'overnight',publication);
    await ensureStockForDetailCode(code);
    state.selectedCode = code;
    state.technicalCode = state.selectedCode;
    render();
    openDetailPanel(overnightPick);
    return;
  }

  const legendToggle = event.target.closest("#strategyLegendToggle");
  if (legendToggle) {
    const legend = document.getElementById("strategyLegend");
    if (legend) {
      const willOpen = legend.hidden;
      if (willOpen) openStrategyLegend(legendToggle);
      else closeStrategyLegend();
    }
    return;
  }

  // 關閉「看懂每個數字」浮層：點 ✕ 按鈕、或點半透明背景（點 modal 內容不會觸發）。
  if (event.target.closest("#strategyLegendClose") || event.target.id === "strategyLegend") {
    closeStrategyLegend();
    return;
  }

  // 訪客的原地登入入口（庫存空態、到價提醒框）：記住來源，成功後回原處續作，取消回原按鈕。
  const loginHoldings = event.target.closest("[data-login-holdings]");
  if (loginHoldings) {
    openLoginGateFor("holdings", loginHoldings, "登入以使用交易帳本；每個帳號的交易紀錄各自獨立");
    return;
  }
  const loginAlerts = event.target.closest("[data-login-alerts]");
  if (loginAlerts) {
    openLoginGateFor("alerts", loginAlerts, "登入後可建立到價提醒；提醒依帳號保存");
    return;
  }

  // 逾時／失敗後的重試按鈕：使用者操作才重送，進行中不重複啟動。
  const overnightRetry = event.target.closest("[data-overnight-retry]");
  if (overnightRetry) {
    overnightRetry.blur();
    if (!overnightState.loading) loadOvernightSignals({ notify: true });
    return;
  }
  const strategyRetry = event.target.closest("[data-strategy-retry]");
  if (strategyRetry) {
    strategyRetry.blur();
    if (!strategyState.loading) {
      strategyState.error = "";
      strategyState.errorCode = "";
      loadStrategyBoard({ notify: true });
    }
    return;
  }

  const swingScenario = event.target.closest("[data-swing-scenario]");
  if (swingScenario) {
    const key = swingScenario.dataset.swingScenario;
    const scenarioChanged = key !== strategyState.scenario;
    if (scenarioChanged) {
      strategyState.scenario = key;
      strategyState.loaded = false;
      strategyState.picks = [];
      strategyState.matchedCount = 0;
      strategyState.warnings = [];
      strategyState.publication = null;
    }
    state.screen = "strategy";
    render();
    // 換場景一定重抓（即使另一個場景還在載入中也要抓新的）；序號守門會丟棄過期的舊回應。
    if (scenarioChanged || strategyNeedsReload()) loadStrategyBoard();
    return;
  }

  const survTab = event.target.closest("[data-surv-tab]");
  if (survTab) {
    state.surveillanceTab = survTab.dataset.survTab;
    renderSurveillanceScreen();
    syncTabListAccessibility(survTab.closest('[role="tablist"]'), survTab);
    return;
  }

  if (event.target.closest("#survMineToggle")) {
    setSurvMineOnly(!state.survMineOnly);
    return;
  }
  const survMarketChip = event.target.closest("[data-surv-market]");
  if (survMarketChip) {
    state.survMarket = survMarketChip.dataset.survMarket;
    renderSurveillanceScreen();
    return;
  }
  const survIvChip = event.target.closest("[data-surv-interval]");
  if (survIvChip) {
    state.survInterval = survIvChip.dataset.survInterval;
    renderSurveillanceScreen();
    return;
  }

  const survCardEl = event.target.closest(".surv-card");
  if (survCardEl) {
    const code = normalizeStockCodeInput(survCardEl.dataset.code);
    await ensureStockForDetailCode(code);
    state.selectedCode = code;
    state.technicalCode = code;
    render();
    openDetailPanel(survCardEl);
    return;
  }

  if (event.target.closest("[data-inspect-close]")) {
    clearStrategyInspect();
    return;
  }

  // 卡片內的 details（部位估算假設、手機的「為什麼入選」）點 summary 只開合，不開明細
  if (event.target.closest('.swing-stat-size details, .swing-why > summary')) return;
  const swingPick = event.target.closest("[data-swing-code]");
  if (swingPick) {
    const code = normalizeStockCodeInput(swingPick.dataset.swingCode);
    const displayed = strategyState.picks.filter(pick=>pick.code===code && pick.scenario?.key===strategyState.scenario);
    detailTradePlanContext = displayed.length===1 && !swingPick.classList.contains('inspect-open')
      ? tradePlanFromDisplayedPick(displayed[0],'swing',strategyState.publication) : null;
    await ensureStockForDetailCode(code);
    state.selectedCode = code;
    state.technicalCode = state.selectedCode;
    render();
    openDetailPanel(swingPick);
    return;
  }

  const nav = event.target.closest(".nav-action");
  if (nav) {
    activateScreen(nav.dataset.screen);
    return;
  }
  // 「更多 → 外觀與手機」的盤中選股／處置看板入口（5 籤模式下這兩頁不在底部導覽）
  const goScreen = event.target.closest("[data-go-screen]");
  if (goScreen) {
    activateScreen(goScreen.dataset.goScreen);
    return;
  }

  const overnightView = event.target.closest("[data-overnight-view]");
  if (overnightView) {
    state.screen = "overnight";
    state.overnightView = overnightView.dataset.overnightView;
    state.watchEditMode = false;
    clearWatchSelection();
    render();
    return;
  }

  const segment = event.target.closest(".segment");
  if (segment) {
    state.universe = segment.dataset.universe;
    state.screen = state.universe === "overnight" ? "overnight" : "screener";
    state.watchEditMode = false;
    clearWatchSelection();
    if (state.screen === "screener") {
      state.sort = "strategy";
      state.sortDir = "desc";
    }
    render();
    return;
  }

  const strategy = event.target.closest("[data-strategy]");
  if (strategy) {
    state.strategy = strategy.dataset.strategy;
    state.sort = "strategy";
    state.sortDir = "desc";
    render();
    return;
  }

  const focus = event.target.closest(".focus-switch button");
  if (focus) {
    state.strategy = focus.dataset.focus === "danger" ? "換手高危" : "量能熱區";
    state.universe = "turnover";
    state.sort = "strategy";
    state.sortDir = "desc";
    render();
    return;
  }

  const mobileSortDir = event.target.closest("[data-mobile-sort-dir]");
  if (mobileSortDir) {
    state.sortDir = state.sortDir === "desc" ? "asc" : "desc";
    render();
    return;
  }

  const sort = event.target.closest(".table-head button[data-sort]");
  if (sort) {
    if (state.sort === sort.dataset.sort) {
      state.sortDir = state.sortDir === "desc" ? "asc" : "desc";
    } else {
      state.sort = sort.dataset.sort;
      state.sortDir = "desc";
    }
    render();
    return;
  }

  const searchResult = event.target.closest(".search-result");
  if (searchResult) {
    const code = normalizeStockCodeInput(searchResult.dataset.code);
    state.selectedCode = code;
    state.technicalCode = code;
    if (state.addMode) {
      if (!addCodeToWatchList(code, state.watchList)) return;
      state.screen = "watchlist";
      state.watchFilter = "all";
      state.addMode = false;
      closeSearchModal();
      render();
      showToast(`已加入自選股清單 ${state.watchList}`);
      // 名稱搜尋來的股票可能還沒有報價：補抓一次，列表才會立刻出現。
      // 補抓完成是背景回呼，使用者可能已切到別頁或正在打字：走受保護重繪，不裸 render()。
      ensureStockForDetailCode(code).then(() => renderLiveDataUpdate());
      return;
    }
    closeSearchModal({ restoreFocus: false });
    await ensureStockForDetailCode(code);
    render();
    openDetailPanel(searchResult);
    return;
  }

  const stockRow = event.target.closest(".stock-row");
  if (stockRow) {
    if (state.screen === "watchlist" && state.watchEditMode) {
      toggleWatchSelection(stockRow.dataset.code);
      render();
      return;
    }
    const opener = stockRow.querySelector(".quote-stock-open") || stockRow;
    state.selectedCode = stockRow.dataset.code;
    state.technicalCode = state.selectedCode;
    render();
    openDetailPanel(opener);
    return;
  }
});

function closeSearchModal({ restoreFocus = true } = {}) {
  state.addMode = false;
  resetSearchState();
  closeDialogLayer(el.searchModal, { restoreFocus });
}

document.getElementById("searchOpen").addEventListener("click", (event) => {
  state.addMode = false;
  resetSearchState();
  openDialogLayer(el.searchModal, { trigger: event.currentTarget, initialFocus: "#searchInput" });
  el.searchInput.value = "";
  el.searchInput.placeholder = "輸入股票名稱或代號";
  renderSearchResults();
});

function openWatchAddModal(trigger = document.activeElement) {
  state.watchEditMode = false;
  clearWatchSelection();
  state.addMode = true;
  resetSearchState();
  openDialogLayer(el.searchModal, { trigger, initialFocus: "#searchInput" });
  el.searchInput.value = "";
  el.searchInput.placeholder = `搜尋並加入自選股清單 ${state.watchList}`;
  renderSearchResults();
}

document.getElementById("watchAdd").addEventListener("click", (event) => {
  openWatchAddModal(event.currentTarget);
});

document.getElementById("watchEdit").addEventListener("click", () => {
  state.watchEditMode = !state.watchEditMode;
  clearWatchSelection();
  render();
});

document.getElementById("watchSelectVisible").addEventListener("click", () => {
  selectVisibleWatchStocks();
  render();
});

document.getElementById("watchClearSelection").addEventListener("click", () => {
  clearWatchSelection();
  render();
});

document.getElementById("watchRemoveSelected").addEventListener("click", () => {
  const removedCount = removeSelectedWatchStocks();
  render();
  if (removedCount) {
    showToast(`已從自選股清單 ${state.watchList} 移除 ${removedCount} 檔`);
  }
});

document.getElementById("searchClose").addEventListener("click", () => {
  closeSearchModal();
});

el.searchModal.addEventListener("click", (event) => {
  if (event.target === el.searchModal) {
    closeSearchModal();
  }
});

el.searchInput.addEventListener("input", (event) => {
  handleSearchInput(event.target.value);
});

el.technicalCode?.addEventListener("input", () => {
  technicalInputDirty = el.technicalCode.value.trim() !== state.technicalCode;
});

el.searchInput.addEventListener("keydown", (event) => {
  if (event.key !== "Enter") return;
  event.preventDefault();
  const firstResult = el.searchResults.querySelector(".search-result");
  if (firstResult) firstResult.click();
});

function openFilterDrawer(trigger = document.activeElement) {
  const scopeNote = document.getElementById("filterScopeNote");
  if (scopeNote) scopeNote.textContent = `${listFiltersApplyToCurrentScreen() ? "這組條件會篩選目前的行情列表。" : "目前頁面不受這組條件影響。"}適用盤中選股與隔日沖行情列表，不改變隔日沖訊號、策略雷達或成績單；自選股與處置看板使用各頁的篩選。`;
  el.directionFilter.value = state.direction;
  el.turnoverFilter.value = state.minTurnover;
  el.turnoverValue.textContent = `${state.minTurnover}%`;
  el.watchOnlyFilter.checked = state.watchOnly;
  openDialogLayer(el.filterDrawer, { trigger, initialFocus: "#filterClose" });
}

function closeFilterDrawer() {
  closeDialogLayer(el.filterDrawer);
}

document.getElementById("filterOpen").addEventListener("click", (event) => {
  openFilterDrawer(event.currentTarget);
});

document.getElementById("filterClose").addEventListener("click", () => {
  closeFilterDrawer();
});

el.filterDrawer.addEventListener("click", (event) => {
  if (event.target === el.filterDrawer) {
    closeFilterDrawer();
  }
});

el.turnoverFilter.addEventListener("input", (event) => {
  el.turnoverValue.textContent = `${event.target.value}%`;
});

document.getElementById("filterApply").addEventListener("click", () => {
  state.direction = el.directionFilter.value;
  state.minTurnover = Number(el.turnoverFilter.value);
  state.watchOnly = el.watchOnlyFilter.checked;
  closeFilterDrawer();
  render();
});

document.getElementById("detailClose").addEventListener("click", () => {
  closeDetailPanel();
});

// 手機明細 sheet 的把手手勢（M3）：在標題列按住拖曳——往上拉 60px 拉滿、往下拉 80px 關閉、
// 拉滿時往下 40px 回半屏、原地點一下切換半屏／全屏。桌機（≥1040px）是常駐 aside，整段不作用。
function resolveDetailSheetGesture({ dy, moved, full }) {
  if (!moved) return "toggle";
  if (dy >= 80) return "close";
  if (dy <= -60) return full ? "none" : "expand";
  if (dy >= 40 && full) return "collapse";
  return "none";
}

function setDetailSheetFull(full) {
  detailSheetState.full = Boolean(full);
  el.detailPanel.classList.toggle("is-full", detailSheetState.full);
  const expand = document.getElementById("detailExpand");
  expand.setAttribute("aria-expanded", String(detailSheetState.full));
  expand.title = detailSheetState.full ? "縮回半屏" : "展開個股明細";
  expand.setAttribute("aria-label", expand.title);
}

document.getElementById("detailPulse").addEventListener("toggle", event => {
  if (event.target.open && !isDesktopDetailLayout() && detailIsDialogLayer()) setDetailSheetFull(true);
});

document.getElementById("detailExpand").addEventListener("click", () => {
  setDetailSheetFull(!detailSheetState.full);
  if (!detailSheetState.full) el.detailPanel.scrollTop = 0;
});

(() => {
  const header = el.detailPanel.querySelector(".detail-top");
  if (!header) return;
  let drag = null;
  header.addEventListener("pointerdown", (event) => {
    if (isDesktopDetailLayout() || event.target.closest("button, a, input, select, textarea")) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    drag = { id: event.pointerId, startY: event.clientY, dy: 0, moved: false };
    try { header.setPointerCapture(event.pointerId); } catch { /* 舊瀏覽器沒有 pointer capture 也能用 */ }
    el.detailPanel.classList.add("is-dragging");
  });
  header.addEventListener("pointermove", (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    drag.dy = event.clientY - drag.startY;
    if (Math.abs(drag.dy) > 8) drag.moved = true;
    // 往下拖跟著手指走；往上拖放手時才決定要不要拉滿
    el.detailPanel.style.transform = drag.dy > 0 ? `translateY(${drag.dy}px)` : "";
  });
  const finish = (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    const gesture = resolveDetailSheetGesture({ dy: drag.dy, moved: drag.moved, full: detailSheetState.full });
    drag = null;
    el.detailPanel.classList.remove("is-dragging");
    el.detailPanel.style.transform = "";
    if (gesture === "close") closeDetailPanel();
    else if (gesture === "expand") setDetailSheetFull(true);
    else if (gesture === "collapse") setDetailSheetFull(false);
    else if (gesture === "toggle") setDetailSheetFull(!detailSheetState.full);
  };
  header.addEventListener("pointerup", finish);
  header.addEventListener("pointercancel", finish);
})();

// 左右滑動切換底部分頁（M5）：只吃 touch、只在 ≤760px；main.workspace 在手機設 touch-action: pan-y，
// 瀏覽器才不會把水平滑動當成捲動而發 pointercancel。橫向捲動區（chips、表格）自己實作手勢，不受影響。
function swipeBlockedAt(target) {
  if (!(target instanceof Element)) return true;
  if (target.closest("input, textarea, select, canvas, [contenteditable], .modal-backdrop, .detail-panel")) return true;
  if (typeof topDialogLayer === "function" && topDialogLayer()) return true;
  if (el.detailPanel?.classList.contains("is-open") && !isDesktopDetailLayout()) return true;
  for (let node = target; node && node !== document.body; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (/(auto|scroll)/.test(style.overflowX) && node.scrollWidth > node.clientWidth + 1) return true;
  }
  return false;
}
(() => {
  const main = document.querySelector("main.workspace");
  if (!main) return;
  let swipe = null;
  main.addEventListener("pointerdown", (event) => {
    if (event.pointerType !== "touch" || !isPhoneLayout()) { swipe = null; return; }
    swipe = { id: event.pointerId, x: event.clientX, y: event.clientY, at: Date.now(), blocked: swipeBlockedAt(event.target) };
  }, { passive: true });
  main.addEventListener("pointerup", (event) => {
    if (!swipe || event.pointerId !== swipe.id) return;
    const gesture = resolveScreenSwipe({ dx: event.clientX - swipe.x, dy: event.clientY - swipe.y, elapsed: Date.now() - swipe.at, blocked: swipe.blocked });
    swipe = null;
    if (!gesture) return;
    const screens = visibleNavScreens();
    const index = screens.indexOf(state.screen);
    if (index < 0) return;
    const target = screens[index + (gesture === "next" ? 1 : -1)];
    if (target) activateScreen(target);
  }, { passive: true });
  main.addEventListener("pointercancel", () => { swipe = null; }, { passive: true });
})();

// PWA 安裝：留住 beforeinstallprompt，等使用者在「更多 → 外觀與手機」按下才 prompt（不在開頁時跳）
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  pwaState.deferredPrompt = event;
  renderLiveDataUpdate();
});
window.addEventListener("appinstalled", () => {
  pwaState.deferredPrompt = null;
  pwaState.installed = true;
  renderLiveDataUpdate();
});

document.getElementById("watchToggle").addEventListener("click", () => {
  const stock = getSelectedStock();
  if (!stock) return;
  const list = watchLists[state.watchList] || watchLists[1];
  if (list.has(stock.code)) {
    list.delete(stock.code);
    state.watchSelection.delete(stock.code);
    saveWatchLists();
    showToast(`已移出自選股清單 ${state.watchList}`);
  } else {
    if (!addCodeToWatchList(stock.code, state.watchList)) return;
    showToast(`已加入自選股清單 ${state.watchList}`);
  }
  render();
});

document.getElementById("marketPill").addEventListener("click", () => {
  marketState.selected = marketState.selected === "tx" ? "taiex" : "tx";
  renderMarketPill();
  const market = marketState.markets[marketState.selected];
  showToast(market ? `${market.label}：${formatMarketMove(market.change)} / ${market.asOf}` : "市場資料尚未載入");
});

document.getElementById("refreshData").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  if (button.disabled) return;
  button.disabled = true;
  const originalHTML = button.innerHTML;
  button.classList.add("is-updating");
  button.innerHTML = '<span class="mini-spinner" aria-hidden="true"></span>更新中…';
  refreshGlobalLoadingBar(true); // 使用者主動按 → 立刻顯示頂端進度條（不等 400ms 去抖動）
  try {
    const tasks = [ensureMarketSessionStatus({ force: true }), loadMarketSummary(), loadMarketData({ notify: true }), loadOvernightSignals()];
    if (state.screen === "technical") {
      tasks.push(loadTechnicalAnalysis());
    }
    if (state.screen === "strategy") {
      strategyState.loaded = false;
      strategyState.error = "";
      tasks.push(loadStrategyBoard({ notify: true, refresh: true }));
    }
    if (state.screen === "surveillance") {
      surveillanceBoardState.loaded = false;
      surveillanceBoardState.error = "";
      tasks.push(loadSurveillanceBoard({ notify: true }));
    }
    if (state.screen === "overnight" && state.overnightView === "performance") {
      backtestState.loaded = false;
      backtestState.error = "";
      verifyHistoryState.loaded = false;
      verifyHistoryState.error = "";
      tasks.push(loadBacktestSummary(), loadVerifyHistory());
    }
    await Promise.allSettled(tasks);
  } finally {
    button.disabled = false;
    button.classList.remove("is-updating");
    button.innerHTML = originalHTML;
  }
});

let autoRefreshInFlight = false;
let liveSummaryPending = null;

// 摘要比個股晚到時只補畫指數與狀態，不阻塞下一輪個股，也不再重建表單。
function refreshLiveSummary() {
  if (liveSummaryPending) return liveSummaryPending;
  liveSummaryPending = loadMarketSummary({ renderNow: false }).then(applied => {
    if (applied && !autoRefreshInFlight && !document.hidden && getSelectedSource() === "official") {
      renderMarketPill();
      renderDataStatus();
    }
  }).finally(() => { liveSummaryPending = null; });
  return liveSummaryPending;
}

async function refreshLiveData() {
  if (document.hidden || autoRefreshInFlight || getSelectedSource() !== "official") return;
  // 鎖要在第一個 await 前取得；否則 timer 與 visibilitychange 可同時通過 guard，
  // 各送一整組市場／個股請求。等待交易日曆時頁面狀態也可能改變，完成後必須重驗。
  if (loginGateLocked()) return; // 站台鎖定且未登入：每 10 秒的行情輪詢也全是 401，不發
  autoRefreshInFlight = true;
  try {
    await ensureMarketSessionStatus();
    if (document.hidden || getSelectedSource() !== "official") return;
    const stockSession = isTaiwanMarketSession();
    const futuresNightSession = isTaiwanFuturesNightSession();
    if (!stockSession && !futuresNightSession) return;

    let quoteApplied = false;
    if (stockSession) {
      void refreshLiveSummary();
      quoteApplied = await loadMarketData({ renderNow: false, live: true }) === true;
    } else {
      // 夜盤時段只有台指期在動，個股報價不再變動，只更新市場指數。
      await refreshLiveSummary();
    }
    if (document.hidden || getSelectedSource() !== "official" || loginGateLocked()) return;
    // 個股與到價狀態一起提交，摘要若已回來也一起畫。
    renderLiveDataUpdate();
    if (quoteApplied) refreshSupplementalMarketData({ liveUpdate: true });
  } finally {
    autoRefreshInFlight = false;
  }
}

// 兩條路互斥：refreshLiveData 只在前景跑，refreshBackgroundPriceAlerts 只在背景跑。
window.setInterval(() => {
  void refreshLiveData();
  void refreshBackgroundPriceAlerts();
  syncQuotePhaseCopy();
  if (!document.hidden) {
    renderSourceSwitch();
    refreshWatchWarnings();
  }
}, 10 * 1000);

// 價齡只讀本地時鐘，不發請求或重跑提醒。收合的手機明細不需要每秒更新。
window.setInterval(() => {
  if (document.hidden) return;
  const age = document.getElementById("detailAge");
  if (!age.hidden && age.getClientRects().length) refreshDetailAge();
  // 沒有新快照時，跨過價齡門檻也要撤下比較值；只在失效的那一輪重畫。
  if (!document.getElementById("detailPulse").hidden) {
    const now = new Date(marketNow());
    if (detailFeedInterrupted() || !isTaiwanRegularSession(now) || getQuoteDisplayContext(getSelectedStock(), now).stale) {
      renderDetail({ preserveDrafts: true });
    }
  }
}, 1000);

document.addEventListener("visibilitychange", () => {
  // 瀏覽器回到前景時立即補一次；in-flight guard 會合併和 10 秒 timer 撞在一起的情況。
  if (!document.hidden) {
    void refreshLiveData();
    scheduleCanvasRedraw("detail", "technical", "zoom");
  }
});

// PWA：只在安全環境註冊（localhost 就算，符合我們「各自在自己電腦跑」的用法；
// 未來部署 HTTPS 後手機也能「加到主螢幕」）。sw.js 走 network-first，
// 整包複製更新 code 後重整一次就是新版，不會卡舊快取。
if (window.isSecureContext && navigator.serviceWorker) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").catch(() => {
      // 註冊失敗（例如直接開 file://）不影響看盤功能
    });
  });
}

// 三種圖表共用同一個 resize 排程：同一幀不論 ResizeObserver／window resize
// 進來多少次，每個可見圖最多重畫一次。
const canvasRedrawDirty = new Set();
let canvasRedrawFrame = 0;
function scheduleCanvasRedraw(...kinds) {
  kinds.forEach((kind) => canvasRedrawDirty.add(kind));
  if (canvasRedrawFrame) return;
  canvasRedrawFrame = window.requestAnimationFrame(() => {
    canvasRedrawFrame = 0;
    const dirty = new Set(canvasRedrawDirty);
    canvasRedrawDirty.clear();
    if (dirty.has("detail")) drawChart(getSelectedStock());
    if (dirty.has("technical") && state.screen === "technical") {
      // 2026-09-09（CUA-08）：technicalState.data 在載入期間刻意保留（放大入口守衛用），但 resize／rAF 重繪不能拿它
      // 把舊週期 K 線畫回剛清空的圖；載入中一律畫空白等待。
      const technicalData = technicalState.loading || technicalState.error ? null : technicalState.data;
      drawWorkspace(technicalData);
    }
    if (dirty.has("zoom") && zoomChartState.open) {
      invalidateZoomReadoutLayout();
      drawZoomChart();
      updateZoomReadout(zoomChartState.index);
    }
  });
}

let canvasResizeObserver = null;
function initCanvasResizeObserver() {
  if (canvasResizeObserver || typeof window.ResizeObserver !== "function") return;
  const targetKinds = new Map([
    [el.priceChart?.parentElement, "detail"],
    [el.technicalChart?.closest(".technical-chart-card"), "technical"],
    [el.zoomChartStage, "zoom"],
    [document.querySelector('.bottom-nav'), "nav"],
  ].filter(([target]) => target));
  canvasResizeObserver = new window.ResizeObserver((entries) => {
    entries.forEach((entry) => {
      const kind = targetKinds.get(entry.target);
      if (kind === 'nav') document.documentElement.style.setProperty('--bottom-nav-height',`${entry.target.getBoundingClientRect().height}px`);
      else if (kind) scheduleCanvasRedraw(kind);
    });
  });
  targetKinds.forEach((_kind, target) => canvasResizeObserver.observe(target));
}

let canvasDprMedia = null;
function watchCanvasDpr() {
  canvasDprMedia?.removeEventListener?.("change", watchCanvasDpr);
  canvasDprMedia = window.matchMedia?.(`(resolution: ${window.devicePixelRatio || 1}dppx)`) || null;
  canvasDprMedia?.addEventListener?.("change", watchCanvasDpr, { once: true });
  if (canvasDprMedia) scheduleCanvasRedraw("detail", "technical", "zoom");
}

initCanvasResizeObserver();
watchCanvasDpr();
window.addEventListener("resize", () => scheduleCanvasRedraw("detail", "technical", "zoom"));

// 切換密度只換排版，保留行情列與目前的鍵盤焦點。
document.addEventListener("stock1:watch-density", event => {
  const compact = document.documentElement.dataset.watchDensity === "compact";
  showToast((compact ? "已切換至精簡列表" : "已展開完整價量") + (event.detail.temporary ? "，僅本頁有效" : ""));
});

// 外觀切換只需重畫像素，保留目前畫面、表單草稿與行情訂閱。
document.addEventListener("stock1:appearance", event => {
  renderMarketPulse();
  scheduleCanvasRedraw("detail", "technical", "zoom");
  const name = document.documentElement.dataset.theme === "classic" ? "原版" : "石墨";
  showToast("已切換至" + name + "外觀" + (event.detail.temporary ? "，僅本頁有效" : ""));
});

window.addEventListener("popstate", (event) => {
  // 手機返回鍵：先關個股詳情，再退回上一個主畫面。
  if (el.detailPanel.classList.contains("is-open")) {
    closeDetailPanel({ viaHistory: true });
    return;
  }
  const entry = event.state;
  if (entry?.view === "screen" && entry.screen) {
    state.screen = entry.screen;
    if (state.screen !== "watchlist") {
      state.watchEditMode = false;
      clearWatchSelection();
    }
    render();
    if (state.screen === "technical" && technicalNeedsReload()) {
      loadTechnicalAnalysis();
    }
    if (state.screen === "strategy" && strategyNeedsReload()) {
      loadStrategyBoard();
    }
    if (state.screen === "surveillance" && surveillanceNeedsReload()) {
      loadSurveillanceBoard();
    }
  }
});

// === 名詞 / 觀念解釋（全站可開的詞彙表）===
// 目的：朋友看不懂某些功能/名詞時，從 header「📖」或「更多」點開即可查；可搜尋、可依分類篩。
// def 內含刻意排版的 HTML（<strong> 等）→ 輸出時不 escape；term/aliases/分類值才 escape。
const GLOSSARY_CATS = ["畫面說明", "看盤基礎", "隔日沖（短線）", "策略雷達（波段）", "技術指標", "風險與制度", "成績單與決策"];
const GLOSSARY = [
  {term:'達標與淨獲利',aliases:['達標率','淨獲利'],cat:'成績單與決策',def:'達標是價格達到事先設定的目標；淨獲利是在完整已知成本後損益大於零。達標不保證能成交或獲利，未達標也可能以正報酬結束。日 K 的觸價只是價格觀察；實際計畫只有完整成交、費稅與公司行動資料才能計算完整淨損益。'},
  {term:'資料覆蓋',aliases:['coverage'],cat:'成績單與決策',def:'已具備資料的範圍與完整母體相比。股數、市值、日期與成本各有自己的分母；來源缺漏不能填成零，部分關聯成交不能代表完整計畫損益。'},
  {term:'比較基準',aliases:['基準'],cat:'成績單與決策',def:'必須先固定比較期間、母體、成本與資料可用時間。候選池同期間價格觀察差，不等於原停損策略超額收益，也不是帳戶資產曲線。'},
  // —— 畫面說明（原本只在分頁的 title 提示裡，手機沒有 hover 看不到）——
  { term: "隔日沖（畫面）", aliases: ["隔日沖頁", "隔日沖"], cat: "畫面說明", def: "<strong>用途：</strong>看訊號日收盤後的三種短線型態，觀察實際下一交易日的慣性。<strong>當前數字：</strong>正式掃描最多 260 檔候選，每群最多 20 個訊號；每筆只對實際下一交易日，通常觀察約 1 個交易日。<strong>限制：</strong>「策略表現」是今天入選股票的歷史回看，有事後挑樣本偏誤；官方日 K 價格也不保證掛單成交。<strong>下一步：</strong>先切三群看市場位階與風險標籤，再開個股明細；判斷策略累積效果時看前向成績單，波段規劃改到「策略雷達」。" },
  { term: "強勢續攻／爆量高危／回檔轉強（分頁）", aliases: ["分頁"], cat: "畫面說明", def: "<strong>強勢續攻</strong>：訊號日收盤強勢（收在高檔、量能放大、站上均線）。<strong>爆量高危</strong>：今天爆量、振幅大或收盤轉弱的高風險股，用來提醒控管追高（看當天，不是買進建議）。<strong>回檔轉強</strong>：小漲收紅、守住短均、回檔後重新轉強。三群平行判定，同一檔可能同時進兩群。" },
  { term: "盤中選股（畫面）", aliases: ["盤中選股"], cat: "畫面說明", def: "<strong>用途：</strong>盤中用動能與換手條件快速整理正在看的股票。<strong>當前數字：</strong>盤中約每 10 秒更新，只篩自選、隔日沖與搜尋等已載入股票池。<strong>限制：</strong>這是本機即時粗估，不是全市場掃描；資料來源失敗或不在盤中時不會假造即時結論。<strong>下一步：</strong>選動能／換手模式並調整清單篩選，開個股明細核對；要全市場波段型態與完整進出場計畫，改看「策略雷達」。" },
  { term: "策略雷達（畫面）", aliases: ["策略雷達"], cat: "畫面說明", def: "<strong>用途：</strong>從全市場流動性候選找中軌攻防與上軌續攻，提供進場、結構停損、目標與淨盈虧比。<strong>當前數字：</strong>每個交易日從上市櫃普通股取成交量前 240 檔，兩個場景各最多 40 個正式訊號；訊號日後滿 15 個官方交易日才屬成熟母體。淨獲利率與達標率各自使用該欄 20 筆有效樣本；信賴區間另需該欄 20 個不同有效日期，兩個門檻不能互借。<strong>限制：</strong>已結案但未成熟仍不進成熟比較；成熟但該欄缺值時保持未知，也不借別欄分母。日 K 觸價與假設含息結果都不是實際成交或帳戶績效。<strong>下一步：</strong>先看場景卡，再展開「分母、模型與來源」核對成熟、逐欄有效數與缺漏原因，最後才建立或調整自己的交易計畫。" },
  { term: "自選股（畫面）", aliases: ["自選股"], cat: "畫面說明", def: "<strong>用途：</strong>管理三組自選、查看行情摘要，並用交易帳本追蹤庫存與已實現損益。<strong>當前數字：</strong>登入後三組清單與帳本同步到伺服器；費稅來源分成估算、券商實際、手動與歷史資料。<strong>限制：</strong>費稅欄位留白才會依成交日、商品與預設券商方案估算；填入 0 元也是有效的實際值，紀錄上的來源標示用來區分估算、券商實際、手動與歷史。仍沒有自動當沖配對、先賣後買或多券商費率引擎。<strong>下一步：</strong>先登錄成交，再依券商對帳單填實際費稅；日後可用「修正」更新，清空實際值才會改回估算。" },
  { term: "技術分析（畫面）", aliases: ["技術分析"], cat: "畫面說明", def: "<strong>用途：</strong>把個股價格、量能、型態、基本面與公司概況放在同一頁核對。<strong>當前數字：</strong>可切日／週／月三種 K 線；「放大」支援縮放、逐根 OHLC 讀值與最多 40 筆趨勢線。<strong>限制：</strong>K 線先在日線層還原權息再聚合；公司行動資料不足時會抑制型態結論，指標與壓力支撐也不是買賣保證。<strong>下一步：</strong>輸入代號後先確認資料日期與來源，再切週期；需要逐根比較時開放大圖與資料閱讀區。" },
  { term: "處置看板（畫面）", aliases: ["處置看板"], cat: "畫面說明", def: "<strong>用途：</strong>集中查看官方風險公告與分盤交易狀態。<strong>當前數字：</strong>分成即將處置、處置中、即將出關、鉅額、注意、全額交割六類；處置期間可能每 5 或 20 分鐘撮合一次。<strong>限制：</strong>「新進／連 N 天／出關」依本機每日快照比對，伺服器沒開或來源不完整時只能顯示判定中；篩選後 0 檔不等於官方名單為空。<strong>下一步：</strong>先看分頁總數與資料警告，再用市場、分盤、搜尋或自選篩選，開卡片核對公告期間與最新可用報價。" },
  { term: "更多（畫面）", aliases: ["更多"], cat: "畫面說明", def: "<strong>用途：</strong>集中管理看盤設定、帳號與維護工具。<strong>當前數字：</strong>分成看盤設定與帳號與維護兩組，包含名詞、資料源、風險、提醒、帳號、個人備份、富邦 API、共享備註及版本。<strong>限制：</strong>個人資料需登入；版本比對或外部來源無法連線時會顯示無法確認，不會冒充最新。個人備份 v2 包含交易計畫，舊 v1 缺少計畫時會保留目前計畫。<strong>下一步：</strong>先登入並查看資料源狀態；要移機或回復資料時進「個人資料備份」，先下載，再用安全預覽確認取代範圍。" },
  // —— 看盤基礎 ——
  { term: "漲跌幅", aliases: ["漲幅", "跌幅"], cat: "看盤基礎", def: "今天的收盤（或現價）相對<strong>昨天收盤</strong>漲跌的百分比。台股慣例<strong>紅漲綠跌</strong>（和歐美相反），本 App 全站都照這個顏色。" },
  { term: "振幅", cat: "看盤基礎", def: "當天<strong>最高價到最低價</strong>的範圍占昨收的百分比，衡量盤中波動大小。振幅大代表上下劇烈、風險較高。" },
  { term: "收盤位置", aliases: ["位置"], cat: "看盤基礎", def: "收盤價落在「當日最高～最低」區間的位置：<strong>0%＝收在最低</strong>、<strong>100%＝收在最高</strong>。越高代表買盤把價守在高檔、收盤越強勢。" },
  { term: "量比5", aliases: ["量比", "量能"], cat: "看盤基礎", def: "今天成交量 ÷ 最近 5 日平均量。<strong>大於 1</strong>＝今天比近期熱、有放量；<strong>小於 1</strong>＝量縮。判斷「有沒有量」最快的指標。" },
  { term: "週轉率", cat: "看盤基礎", def: "當日成交股數 ÷ 公司流通在外股數，看「換手」熱度。小型股週轉率高常代表題材熱、波動大。" },
  { term: "單量 / 總量", aliases: ["單量", "總量"], cat: "看盤基礎", def: "<strong>單量</strong>＝最近一筆成交的張數；<strong>總量</strong>＝今天累計成交張數（<strong>1 張＝1000 股</strong>）。" },
  { term: "三大法人（外資／投信／自營）", aliases: ["法人", "外資", "投信", "自營", "三大法人", "法人籌碼"], cat: "看盤基礎", def: "<strong>法人</strong>＝用大資金操作的機構。<strong>外資</strong>＝國外機構（影響大盤最大）；<strong>投信</strong>＝國內基金公司（常做中小型股、有作帳行情）；<strong>自營</strong>＝券商用自有資金買賣（偏短線）。詳情面板「法人」頁顯示三者的<strong>買賣超</strong>（正＝買超、負＝賣超）；法人同步買超常是較強的支撐。" },
  { term: "即時 vs 收盤（昨收）", aliases: ["即時", "收盤", "昨收", "凍結"], cat: "看盤基礎", def: "<strong>即時報價</strong>會隨盤中跳動；<strong>收盤</strong>是當日結算後固定的價。盤中還沒收盤、又拿不到即時價時，會先顯示<strong>昨收</strong>（前一交易日收盤）。所以策略卡片（收盤、整天凍結）和右側面板（即時）盤中本來就可能不同，屬正常。" },

  // —— 隔日沖（短線）——
  { term: "隔日沖", cat: "隔日沖（短線）", def: "一種<strong>短線</strong>操作——依訊號日收盤型態，觀察<strong>實際下一交易日</strong>的延續慣性，通常抱約 1 個交易日。本 App 會用官方交易日曆確認觀察日，不把週末或連假算成隔日。" },
  { term: "強勢續攻（隔日沖）", aliases: ["強勢續攻"], cat: "隔日沖（短線）", def: "隔日沖型態：訊號日收盤強（收在高檔、量能放大、站上均線），觀察下一交易日是否延續。和策略雷達的「<strong>上軌續攻</strong>」是不同週期——後者是抱數天到數週的波段。" },
  { term: "爆量高危", cat: "隔日沖（短線）", def: "今天爆量、振幅大或收盤轉弱的股，屬<strong>高風險</strong>，用來提醒控管追高，<strong>不是買進建議</strong>。" },
  { term: "回檔轉強", cat: "隔日沖（短線）", def: "訊號日小漲收紅 K、守住短均、回檔後重新轉強，觀察下一交易日能否延續。" },
  { term: "強度（分）", aliases: ["強度"], cat: "隔日沖（短線）", def: "隔日沖卡片的 0~100 分，代表「續攻條件的完整度」，<strong>不是下一交易日上漲的機率</strong>。" },
  { term: "回測（隔日表現回測）", aliases: ["回測"], cat: "隔日沖（短線）", def: "把型態套用到過去相同情況，統計<strong>實際下一交易日</strong>的表現。卡片上「回測 N 次 / +2 X% / 收 Y%」＝過去出現 N 次、其中下一交易日最高漲過 +2% 的比例與收盤平均報酬。是歷史統計，不是勝率保證。" },

  // —— 策略雷達（波段）——
  { term: "波段", cat: "策略雷達（波段）", def: "比隔日沖長的操作週期，通常抱<strong>數天到數週</strong>，賺一整段趨勢。「策略雷達」篩的就是這種、並附完整進出場計畫。" },
  { term: "掃描範圍（前 240 檔）", aliases: ["240", "掃描範圍", "候選池", "掃描池"], cat: "策略雷達（波段）", def: "策略雷達不是掃全台股，而是每個交易日從<strong>上市櫃普通股</strong>中排除停牌、下市與日量太小的標的，再取<strong>當日成交量最大的前 240 檔</strong>掃型態。注意／處置／變更交易股<strong>保留並醒目標示</strong>，可由風險開關隱藏，不會偷偷從候選池消失。所以「命中 8／240」的 240＝<strong>當天的候選池</strong>，<strong>不是全市場只有 240 檔</strong>。這份名單依當日成交量每個交易日重選；低量股容易滑價、想賣卻賣不掉，本來就不適合波段，所以不納入。" },
  { term: "中軌攻防", cat: "策略雷達（波段）", def: "波段型態——股價回檔到<strong>布林中軌</strong>（約等於月線 MA20）附近站穩、MACD 維持金叉，準備再往上攻。較穩、常是剛起漲的位置。" },
  { term: "上軌續攻", aliases: ["強勢續攻（波段）"], cat: "策略雷達（波段）", def: "波段型態——股價沿<strong>布林上軌</strong>強勢延伸（距中軌 1.3~3σ）、均線多頭、MACD 連續金叉。較強、趨勢已發動。<small>（舊名「強勢續攻」，為和隔日沖區隔而改名。）</small>" },
  { term: "RANK / 評分", aliases: ["RANK", "評分", "型態分"], cat: "策略雷達（波段）", def: "評分 0~100，綜合趨勢、MACD 動能、貼軌位置、量能、流動性、盈虧比算出，越高代表型態越好且越划算；<strong>RANK</strong> 就是依分數由高到低排名，RANK 1＝當日最高分。盈虧比小於 1 的不列入。" },
  { term: "進場", cat: "策略雷達（波段）", def: "建議進場價，預設<strong>＝當日收盤價</strong>（所以常和右上角「收盤」是同一個數字）。" },
  { term: "建議停損（−5%）", aliases: ["建議停損", "初始停損"], cat: "策略雷達（波段）", def: "進場後的<strong>初始停損</strong>，固定設在收盤 −5%，控制單筆最大虧損。" },
  { term: "結構停損", cat: "策略雷達（波段）", def: "依下方<strong>支撐</strong>（擺動低點／布林下軌／月線）設的較大停損，是盈虧比計算用的防守價。" },
  { term: "啟動移停（+5%）", aliases: ["啟動移停", "移動停利"], cat: "策略雷達（波段）", def: "進階——股價漲到收盤 +5% 後，改用「<strong>移動停利</strong>」往上跟，鎖住已有獲利。這只是一個提醒價：<strong>成績單的驗證不模擬移停</strong>，結案只看結構停損、目標與 15 日超時，所以畫面上的勝率與獲利因子都是「不移停」的結果。" },
  { term: "目標", cat: "策略雷達（波段）", def: "推估的目標價，取上方壓力或波段量測幅度（本波回檔前的高低差往上投射）。" },
  { term: "盈虧比", aliases: ["風險報酬比", "RR"], cat: "策略雷達（波段）", def: "＝（目標 − 進場）÷（進場 − 結構停損），也就是「<strong>賺的空間 ÷ 賠的風險</strong>」，越大越划算；小於 1（風險大於報酬）的設定 App 會<strong>直接濾掉</strong>。卡片底部色條：綠＝到停損的風險、紅＝到目標的空間。" },

  // —— 技術指標 ——
  { term: "均線（MA5 / MA20 / MA60）", aliases: ["均線", "MA", "月線", "季線", "週線"], cat: "技術指標", def: "最近 N 日收盤的平均線。MA5＝週線、<strong>MA20≈月線</strong>、MA60≈季線。價在均線上方＝偏多；短均在長均之上（MA5＞MA20）＝<strong>多頭排列</strong>。" },
  { term: "MACD / 金叉", aliases: ["MACD", "金叉", "DIF", "DEA"], cat: "技術指標", def: "用兩條 EMA 的差（DIF）與其平均（DEA）衡量動能。DIF 由下往上穿過 DEA＝<strong>金叉</strong>（動能轉強）。本 App 要求「<strong>連續</strong>金叉幾天」才算數，濾掉只有一根 K 的假訊號。" },
  { term: "布林通道（中軌／上軌／下軌、σ）", aliases: ["布林", "布林通道", "中軌", "上軌", "下軌", "標準差", "sigma", "σ"], cat: "技術指標", def: "以 MA20 為<strong>中軌</strong>，上下各加減「2 倍標準差」畫出<strong>上軌、下軌</strong>。<strong>σ（標準差）</strong>衡量價格離中軌多遠：0σ＝貼中軌、2σ＝貼上軌。貼上軌＝強勢延伸、貼中軌＝回檔防守。" },
  { term: "ATR", aliases: ["平均真實波幅"], cat: "技術指標", def: "平均真實波幅，衡量近期每天平均波動多少，常用來抓合理的停損距離。" },

  // —— 風險與制度 ——
  { term: "注意股 / 處置股", aliases: ["注意股", "處置股", "分盤交易"], cat: "風險與制度", def: "證交所對股價／週轉異常的股票發布「<strong>注意</strong>」（只是提醒、無交易限制），情節更重會「<strong>處置</strong>」——常需<strong>分盤集合競價</strong>（每 5 或 20 分才撮合）、<strong>預收全額款券</strong>、多半<strong>不能當沖</strong>。本 App 的選股清單<strong>會顯示並標示</strong>這些股票（可在『更多 → 風險規則』切換隱藏），讓你知情而非靜默濾掉。" },
  { term: "變更交易 / 全額交割", aliases: ["變更交易", "全額交割"], cat: "風險與制度", def: "財務或經營有疑慮被列管的股票，買進要先<strong>全額付款</strong>（全額交割）。風險高；本 App 會<strong>保留並醒目標示</strong>，讓你自行判斷，也可在風險規則中切換隱藏。" },
  { term: "彈性面額股（股名帶 *）", aliases: ["彈性面額", "星號", "*"], cat: "風險與制度", def: "股名後的「<strong>*</strong>」是官方標記「每股面額不是新台幣 10 元」的股票，<strong>不是錯字、也不是風險警示</strong>。它的股價高低不能直接和一般股（面額 10 元）相比，要看市值才準。" },
  { term: "還原股價（除權息）", aliases: ["還原股價", "除權息", "除息", "除權"], cat: "風險與制度", def: "除權息當天股價會因配息／配股產生制度性跳空，<strong>不等於真的大跌</strong>。App 優先用官方現金股利、股票股利與現增資料還原歷史價；舊區段若只有大跳空可推估，會明示「<strong>疑似／估算還原</strong>」，不把推測冒充官方事件。官方公告欄位未齊時，策略雷達會暫停該檔判定，避免錯算均線。<br><strong>偵測範圍的界線</strong>：目前連接的官方來源以除權息為主，<strong>尚未涵蓋減資、面額變更、股票分割事件</strong>。這幾類事件靠「跳空超過 10.5%」推估——偵測到的大幅跳空會標成估算，但<strong>幅度小於 10.5% 的減資偵測不到</strong>，那段圖會保留原始跳空。所以技術分析頁寫「沒有偵測到公司行動」是指<strong>沒查到</strong>，不是保證沒發生。" },
  { term: "流動性", aliases: ["流動性", "滑價", "低流動性"], cat: "風險與制度", def: "一檔股票好不好買賣、進出會不會大幅影響價格。量太小（低流動性）容易<strong>滑價</strong>、想賣卻賣不掉，不適合波段，所以策略雷達只掃<strong>流動性前 240 檔</strong>（這 240 檔依當日成交量<strong>每個交易日重選</strong>，不是固定名單）。" },
  // —— 成績單與決策（第二輪：這些數字以前只在 title 裡解釋，觸控與讀屏拿不到）——
  { term: '成本敏感度', aliases: ['bps','成本壓力'], cat: '成績單與決策', def: '在已含基準成本的淨報酬上，另扣 0／10／25／50 bps 的假設成本，100 bps 等於 1 個百分點。例如基準 1%、額外 25 bps 後為 0.75%。不再扣已含的 0.471%，也不再扣退出價內的跳空；不改寫成交價或日內高低價。情境只是看結果是否容易反轉，不是實測滑價、可成交回測或帳戶收益。按原模型、成熟窗口與分盤分層，缺完整含息報酬不估算。' },
  { term: '事後 netR', aliases: ['netR','R 倍數'], cat: '成績單與決策', def: '完整淨損益 ÷ 初始風險金額。初始風險＝（該模型原始進場價−當時鎖定有效停損價）×原始股數，有限且大於零；分母不再加成本。950 元淨損益、500 元原始風險為 1.9R；負損益保留負 R。移停、公司行動與重開報表不改原始風險。缺股數、有效停損或完整損益就無 R，不能用固定 2% 補造。隔日沖未計畫停損不顯示 R 數值。選股卡的計畫淨 RR 與含成本部位預算是另一用途。' },
  { term: '假設含息持有', aliases: ['含息持有','含息淨獲利率'], cat: '成績單與決策', def: '每筆新訊號固定假設 1 股，保存原始價格與風險，股利不再投入。含息損益包含退出價款與公告假設應收股利，減原始投入及模型成本；成本是原始價款的 0.471%，未計個人股利稅與補充保費。新股須有退出前可處分證據；現增追加投入只列絕對損益，未定義多時點報酬率。這不是實際成交、實際入帳或帳戶收益。已保存為未知的含息結果不會自動補算；可檢視原價格觀察與缺漏原因。' },
  { term: "開盤賣勝率／收盤賣勝率", aliases: ["開盤賣勝率", "收盤賣勝率", "勝率"], cat: "成績單與決策", def: "隔日沖成績單的勝率：訊號日收盤至<strong>實際下一交易日</strong>的開盤價（或收盤價）之價格觀察，扣掉一買一賣的手續費與證交稅（來回約 0.471%）後<strong>淨報酬 > 0</strong> 才算淨獲利；並非可成交回測或帳戶收益。「盤中曾達 +2%／曾破 −2%」只是盤中曾觸及的價位，不是可實現損益，不要當勝率讀。" },
  { term: "信賴區間（成績單的括號）", aliases: ["信賴區間", "區間"], cat: "成績單與決策", def: "95% 信賴區間描述估計的不確定性：在抽樣與模型假設成立時，長期重複抽樣並用相同方法建立的區間，約 95% 會涵蓋真實參數；不是說這一次區間有 95% 機率包含真實勝率。本 App 以「日」為叢集處理同日股票共同波動，依該欄有效日期計算，未滿 20 個有效日期不顯示。日叢集仍不能消除日間相依，市場變化也可能使假設不成立；區間下界與歷史成績均不保證未來績效。" },
  { term: "獲利因子（PF）", aliases: ["獲利因子", "PF"], cat: "成績單與決策", def: "所有獲利單的報酬總和 ÷ 所有虧損單的虧損總和。<strong>大於 1</strong> 代表賺的比賠的多，1.5 以上算健康。它看的是「幅度」不是「次數」：勝率不高但賺大賠小的策略，獲利因子仍可能很好。" },
  { term: "中位數與最長連虧", aliases: ["中位數", "中位", "最長連虧", "最差單日"], cat: "成績單與決策", def: "<strong>中位數</strong>是把所有結案報酬排序後正中間的那個值，不像平均會被一兩筆極端值拉走。<strong>最長連虧</strong>是連續虧損最長的一串，用來想像最壞時要撐多久；「最差單日」是同一天結案的單平均最差的那一天。" },
  { term: "大盤位階（季線上／下）", aliases: ["大盤位階", "位階", "季線上", "季線下", "月線上", "月線下"], cat: "成績單與決策", def: "加權指數收盤相對 20 日（月線）與 60 日（季線）均線的位置。只用來把成績單<strong>分層看</strong>（季線上／季線附近／季線下各算一組；收盤與季線距離在 ±1% 內算「季線附近」——貼著均線那幾天分到上或下都是噪音），不是選股濾網——它不會改變任何選股結果。" },
  { term: "期指基差", aliases: ["基差", "夜盤 vs 現貨收盤", "夜盤"], cat: "成績單與決策", def: "台指期近月價格減加權指數。正數（正價差）通常代表期貨偏多、負數偏空。只有<strong>日盤</strong>同一交易日的數字才叫基差；15:00 後期交所給的是夜盤價，減 13:30 的現貨收盤等於「夜盤自己的漲跌＋基差」，畫面上會改標「夜盤 vs 現貨收盤」。結算週換月時基差會跳一個月的持有成本，所以合約月份一起顯示。" },
  { term: "建議張數與單筆風險 %", aliases: ["建議張數", "單筆風險", "部位控管", "資金"], cat: "成績單與決策", def: "風險預算＝風險本金 × 單筆風險% ÷ 100。每股近似損失＝進場價−結構停損價＋進場價 × 0.471%；整張初估上限為<strong>風險預算 ÷（每股近似損失 × 1000）</strong>，向下取整。實際估算再補買費超過已含進場價款 0.0855% 的差額；買費按價款 × 0.1425% × 目前折數四捨五入，並套最低買費。選出符合預算的整張數，不足一張才估零股。風險本金不代表可用現金；只有另填「可用現金」才檢查價款＋買費需款，未填時標示「資金未檢查」。這是停損情境估計，不保證成交或實際損失上限，未含跳空、滑價與流動性限制。風險本金與比例是本機偏好；可用現金只存本頁，重新整理或切換帳號會清空。" },
  { term: "盤中曾達／曾破", aliases: ["曾達", "曾破", "曾達+2%", "曾破−2%", "盤中曾達"], cat: "成績單與決策", def: "觀察日的<strong>最高價曾碰到 +2%</strong>／<strong>最低價曾碰到 −2%</strong>——只是盤中曾觸及的價位（最大有利／不利幅度），<strong>不是可實現損益</strong>，兩者同一天可以同時成立。要在最高價出場是事後才知道的；真正能執行的是開盤賣或收盤賣的淨獲利率。" },
  { term: "同期大盤", aliases: ["同期大盤", "同期加權指數", "指數基準"], cat: "成績單與決策", def: "隔日沖成績單的對照組：每個完成觀察日「訊號日收盤→觀察日收盤」的<strong>加權指數</strong>報酬，日等權平均，與「平均隔日收」看同一段期間。訊號的平均隔日收若長期<strong>低於同期大盤</strong>，表示選出來的股票沒有比直接抱指數好；高於才有超額。兩邊都是價格觀察，不是可成交回測，也不含費稅。" },
  { term: "融資使用率與券資比", aliases: ["融資使用率", "券資比", "融資", "融券"], cat: "風險與制度", def: "<strong>融資使用率</strong>＝融資餘額 ÷ 融資限額：偏高（本站 60% 起標警示）代表散戶槓桿籌碼重，大跌時容易出現斷頭賣壓。<strong>券資比</strong>＝融券餘額 ÷ 融資餘額：偏高（30% 起標警示）代表空單多，急漲時可能軋空，但也代表有人看空。兩者都是前一交易日的官方餘額，只標示、不進選股評分。" },
  { term: "當沖比", aliases: ["當沖比率", "當沖", "暫停先賣後買當沖"], cat: "風險與制度", def: "當日沖銷成交股數 ÷ 當日總成交股數（證交所每日當沖統計，目前只接上市）。比率高（本站 40% 起標警示）代表那天的量有很大一部分是當天買當天賣沖出來的，收盤後留下來的籌碼比看起來少，隔日沖策略尤其要當心。「暫停先賣後買當沖」是主管機關對該檔的限制註記。只標示、不進評分。" },
  { term: "即將除權息", aliases: ["即將除息", "即將除權", "除權息預告"], cat: "風險與制度", def: "官方預告未來 10 天內的除權息日。當天參考價會依股利下調，看起來像跌但不是；進場前先想三件事：會不會填息、單筆 ≥ 2 萬的股利要扣 2.11% 二代健保補充保費、股利要計入所得。系統的驗證引擎會用官方參考價還原，不會把除息缺口記成虧損。" },
  { term: "紀律提醒", aliases: ["紀律提醒", "本月虧損上限", "連虧停手"], cat: "成績單與決策", def: "你自己設的兩條停手線：<strong>本月虧損上限</strong>（元，看本月已實現）與<strong>連虧停手</strong>（筆，看最新一筆往前數的連續虧損）。達到就在庫存損益頁與隔日沖總覽顯示橫幅，記完賣出也會提醒。它不會擋你下單，只是把「今天不該再做」講出來；存在這台裝置，不進帳本。" },
  { term: "我的成績單", aliases: ["我的成績單", "帳本成績單", "交割款", "今年稅務估算"], cat: "成績單與決策", def: "庫存損益頁裡量<strong>你自己</strong>成交的成績，和策略成績單（量系統訊號）是兩回事。已實現＝賣出價金−賣出費稅−加權平均成本（成本含買進手續費）；勝率、獲利因子、每筆平均、最長連虧都以「每筆賣出」為單位，未滿 20 筆不當結論。「交割款」是 T+2：成交日後第 2 個交易日，買進要付價金＋手續費、賣出收價金−費稅，開休市表沒載入時只跳週末。" },
  { term: "淨期望值", aliases: ["期望值", "淨期望", "每筆平均淨報酬"], cat: "成績單與決策", def: "每做一筆平均賺賠多少：把每筆的<strong>淨報酬</strong>（扣一買一賣的模型費稅）平均起來。勝率高不代表賺錢——十筆贏九筆各賺 0.3%、輸一筆賠 4%，期望值還是負的；反過來也成立。隔日沖成績單的淨期望值用「次日開盤買、當日收盤賣」這個做得到的口徑算，正才值得做；未計每筆最低手續費與滑價，小額部位實際會更差一點。" },
  { term: "次日開盤進場", aliases: ["次日開盤進場", "開盤進場", "開盤進場淨獲利率", "開盤進場勝率", "跳空略過"], cat: "成績單與決策", def: "唯一實際做得到的進場口徑：訊號要等 13:30 收盤後的整批資料才算得出來，訊號日收盤已經買不到，真實進場是<strong>次日開盤</strong>。隔日沖成績單的「開盤進場」＝次日開盤買、當日收盤賣，扣模型費稅後淨報酬 > 0 算贏；觀察日整天只有漲停一個成交價（一價鎖死）代表開盤買不到，不進分母。波段驗證則是同一批驗證單改以第一個交易日的開盤價當進場價重算並陳；開盤已經在停損下方或目標上方的單這個口徑裡根本不會進場，記作「跳空略過」、不進分母。" },
];
const glossaryState = { cat: "", q: "", screenQuery: false };

function renderGlossary() {
  const body = document.getElementById("glossaryBody");
  const catsEl = document.getElementById("glossaryCats");
  if (!body || !catsEl) return;
  body.scrollTop = 0;
  const chips = [{ label: "全部", value: "" }, ...GLOSSARY_CATS.map((c) => ({ label: c, value: c }))];
  catsEl.innerHTML = chips
    .map((c) => `<button type="button" class="glossary-chip${glossaryState.cat === c.value ? " is-active" : ""}" data-glossary-cat="${escapeHtml(c.value)}">${escapeHtml(c.label)}</button>`)
    .join("");
  const q = glossaryState.q.trim().toLowerCase();
  const stripTags = (s) => String(s).replace(/<[^>]+>/g, "");
  const queryMatches = GLOSSARY.filter((item) => {
    if (!q) return true;
    const hay = `${item.term} ${(item.aliases || []).join(" ")} ${stripTags(item.def)}`.toLowerCase();
    return hay.includes(q);
  });
  const matched = queryMatches.filter((item) => !glossaryState.cat || item.cat === glossaryState.cat);
  if (!matched.length) {
    const scope = glossaryState.cat ? `「${escapeHtml(glossaryState.cat)}」分類內` : "";
    const recovery = queryMatches.length
      ? `其他分類有 ${queryMatches.length} 筆相關說明。<br /><button class="glossary-chip" type="button" data-glossary-cat="">改查全部分類</button>`
      : '換個關鍵字試試，例如「量比」「布林」「盈虧比」。';
    body.innerHTML = `<p class="glossary-empty">${scope}找不到「${escapeHtml(glossaryState.q)}」相關的名詞。<br />${recovery}</p>`;
    return;
  }
  const byCat = new Map();
  for (const item of matched) {
    if (!byCat.has(item.cat)) byCat.set(item.cat, []);
    byCat.get(item.cat).push(item);
  }
  body.innerHTML = GLOSSARY_CATS.filter((c) => byCat.has(c))
    .map(
      (c) => `
      <section class="glossary-section">
        <h3>${escapeHtml(c)}</h3>
        <dl>
          ${byCat
            .get(c)
            .map(
              (item) => `
            <div data-term-idx="${GLOSSARY.indexOf(item)}">
              <dt>${escapeHtml(item.term)}${item.aliases && item.aliases.length ? `<span class="glossary-alias">${escapeHtml(item.aliases.join(" / "))}</span>` : ""}</dt>
              <dd>${item.def}</dd>
            </div>`
            )
            .join("")}
        </dl>
      </section>`
    )
    .join("");
}

function openGlossary(presetQuery = "", focusInput = true, trigger = document.activeElement, presetCat = "") {
  const modal = document.getElementById("glossaryModal");
  const input = document.getElementById("glossarySearch");
  if (!modal) return;
  glossaryState.cat = GLOSSARY_CATS.includes(presetCat) ? presetCat : "";
  glossaryState.q = presetQuery || "";
  glossaryState.screenQuery = false;
  if (input) input.value = glossaryState.q;
  renderGlossary();
  openDialogLayer(modal, {
    trigger,
    initialFocus: focusInput ? "#glossarySearch" : ".glossary-modal",
  });
  // hidden 時設 scrollTop 不會清掉瀏覽器保存的位置，必須在顯示後重設。
  document.getElementById("glossaryBody").scrollTop = 0;
}

function closeGlossary() {
  const modal = document.getElementById("glossaryModal");
  if (modal) closeDialogLayer(modal);
}

// 找名詞在 GLOSSARY 的索引：先精準比對 term、再比對 aliases、最後做包含式模糊比對，
// 讓卡片只要傳短標籤（如「量比」「建議停損」）也能對到正確條目。
function findGlossaryIndex(term) {
  const t = String(term || "").trim();
  if (!t) return -1;
  let i = GLOSSARY.findIndex((g) => g.term === t);
  if (i >= 0) return i;
  i = GLOSSARY.findIndex((g) => (g.aliases || []).includes(t));
  if (i >= 0) return i;
  i = GLOSSARY.findIndex((g) => g.term.includes(t));
  if (i >= 0) return i;
  return GLOSSARY.findIndex((g) => (g.aliases || []).some((a) => a.includes(t) || t.includes(a)));
}

// 從卡片/面板的名詞點進來：開整份名詞表 → 捲到該詞、閃一下 highlight。
// 不聚焦搜尋框（避免手機跳鍵盤，也讓目標詞保持在視窗內）。
function openGlossaryAtTerm(term, trigger = document.activeElement) {
  const idx = findGlossaryIndex(term);
  openGlossary(idx < 0 ? String(term || "") : "", false, trigger);
  if (idx < 0) return;
  const node = document.querySelector(`#glossaryBody [data-term-idx="${idx}"]`);
  requestAnimationFrame(() => {
    if (!node?.isConnected || document.getElementById("glossaryModal").hidden) return;
    node.scrollIntoView({ block: "center", behavior: "smooth" });
    node.classList.add("is-flash");
    setTimeout(() => node.classList.remove("is-flash"), 1700);
  });
}

// 把文字包成可點的名詞（虛線底線提示），點擊 → 開名詞解釋並跳到該詞。term 預設＝顯示文字。
function glossLink(label, term = label) {
  return `<span class="gloss-link" data-glossary-term="${escapeHtml(term)}" role="button" tabindex="0" aria-haspopup="dialog" aria-controls="glossaryModal" title="點看「${escapeHtml(term)}」說明">${escapeHtml(label)}</span>`;
}

// 把卡片/面板上的「指標標籤、風險標、回測、強度」對應到名詞表的條目；
// 對得到就回可點 gloss-link、對不到就原樣輸出（escape）。供隔日沖卡片、詳情指標等共用。
const METRIC_GLOSS_TERMS = {
  "漲幅": "漲幅", "量比5": "量比5", "量比": "量比5", "位置": "收盤位置", "收盤位置": "收盤位置",
  "振幅": "振幅", "高振幅": "振幅", "低流動性": "流動性", "爆量過熱": "量比5", "收盤轉弱": "收盤位置",
  "週轉": "週轉率", "週轉未接": "週轉率",
  "單量": "單量 / 總量", "總量": "單量 / 總量", "昨收": "即時 vs 收盤（昨收）",
  "MA5": "均線", "MA20": "均線", "盤中均": "均線",
  "外資": "三大法人（外資／投信／自營）", "投信": "三大法人（外資／投信／自營）", "自營": "三大法人（外資／投信／自營）",
  "回測": "回測（隔日表現回測）",
  "強度": "強度（分）", "熱度": "強度（分）", "轉強": "強度（分）",
};
function metricTerm(label) {
  const key = String(label || "").trim();
  if (METRIC_GLOSS_TERMS[key]) return METRIC_GLOSS_TERMS[key];
  if (/MA\d|均線/.test(key)) return "均線";
  return null;
}
function glossMaybe(label, term) {
  const t = term || metricTerm(label);
  return t ? glossLink(label, t) : escapeHtml(label);
}

document.getElementById("glossaryOpen")?.addEventListener("click", (event) => openGlossary("", true, event.currentTarget));
document.getElementById("glossaryClose")?.addEventListener("click", closeGlossary);

// 技術分析放大檢視：點圖或「放大」鈕開啟；X／點背景／Esc 關閉；游標用 Pointer Events（滑鼠＋觸控通用）。
el.technicalZoomOpen?.addEventListener("click", openTechnicalZoom);
// 各列表共用的明細小圖：點圖／點「放大」鈕 → 用技術頁同一套放大檢視看這檔（隔日沖/盤中選股/策略雷達/自選股皆可）。
el.priceChart?.addEventListener("click", (event) => openZoomForStock(state.selectedCode, event.currentTarget));
el.detailZoomOpen?.addEventListener("click", (event) => { event.stopPropagation(); openZoomForStock(state.selectedCode, event.currentTarget); });
el.technicalChart?.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" && event.key !== " ") return;
  event.preventDefault();
  openTechnicalZoom(event);
});
el.priceChart?.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" && event.key !== " ") return;
  event.preventDefault();
  openZoomForStock(state.selectedCode, event.currentTarget);
});
// 處置看板工具列：搜尋（即時過濾，不奪焦）、排序（存偏好）。
el.survSearch?.addEventListener("input", () => { state.survQuery = el.survSearch.value; renderSurveillanceScreen(); });
el.survSort?.addEventListener("change", () => {
  state.survSort = el.survSort.value;
  try { window.localStorage.setItem(SURV_SORT_KEY, state.survSort); } catch {}
  renderSurveillanceScreen();
});
// 處置看板說明卡：開／關（X／點背景／Esc）。
el.survHelpOpen?.addEventListener("click", (event) => {
  if (!el.survHelp) return;
  openDialogLayer(el.survHelp, { trigger: event.currentTarget, initialFocus: "#survHelpClose" });
  el.survHelp.querySelector(".surv-help-body").scrollTop = 0;
  refreshLucideIcons();
});
el.survHelpClose?.addEventListener("click", () => { if (el.survHelp) closeDialogLayer(el.survHelp); });
el.survHelp?.addEventListener("click", (event) => { if (event.target === el.survHelp) closeDialogLayer(el.survHelp); });
el.zoomChartClose?.addEventListener("click", closeTechnicalZoom);
el.technicalZoomModal?.addEventListener("click", (event) => {
  if (event.target === el.technicalZoomModal) closeTechnicalZoom();
  const button = event.target.closest("[data-zoom-step]");
  if (!button || button.getAttribute("aria-disabled") === "true" || !zoomChartState.geometry) return;
  const step = button.dataset.zoomStep;
  if (step === "lock") toggleZoomLock();
  else if (step === "latest") stepZoomToIndex(zoomChartState.geometry.candles.length - 1);
  else stepZoomIndex(Number(step));
});
// 操作說明：放大圖右上角「？」、內嵌技術頁「？」都開同一張；X／「知道了」／點背景關閉。
el.zoomChartHelpOpen?.addEventListener("click", openZoomHelp);
el.technicalHelpOpen?.addEventListener("click", openZoomHelp);
el.zoomChartHelpClose?.addEventListener("click", closeZoomHelp);
el.zoomChartHelpGot?.addEventListener("click", closeZoomHelp);
el.zoomChartHelp?.addEventListener("click", (event) => {
  if (event.target === el.zoomChartHelp) closeZoomHelp();
});
el.zoomChartPeriods?.addEventListener("click", (event) => {
  const button = event.target.closest("[data-zoom-period]");
  if (button) setZoomPeriod(button.dataset.zoomPeriod);
});
el.zoomChartTools?.addEventListener("click", (event) => {
  const toolBtn = event.target.closest("[data-draw-tool]");
  if (toolBtn) { setDrawTool(toolBtn.dataset.drawTool); return; }
  const swatch = event.target.closest("[data-draw-color]");
  if (swatch) { drawState.color = swatch.dataset.drawColor; updateDrawToolsUI(); return; }
  const actionBtn = event.target.closest("[data-draw-action]");
  if (actionBtn) {
    if (actionBtn.dataset.drawAction === "undo") {
      undoDrawing();
      if (zoomChartState.open) drawZoomCrosshair();
    } else if (actionBtn.dataset.drawAction === "clear") {
      if (currentDrawings().length && window.confirm("清除這檔的所有畫線？")) {
        clearDrawings();
        if (zoomChartState.open) drawZoomCrosshair();
      }
    }
  }
});
if (el.zoomCrosshairCanvas) {
  const crossCanvas = el.zoomCrosshairCanvas;
  let zoomLastTapTime = 0;
  let zoomLastTapX = 0;
  const zoomPointers = new Map();   // pointerId -> { x, y, type }
  let zoomPanLastX = null;          // 滑鼠拖曳平移：上一個 clientX
  let zoomPinch = null;             // 雙指縮放：{ startDist, startCount, centerAbsIndex }
  let zoomPointerMoveFrame = 0;
  let pendingZoomPointerMove = null;
  let zoomDrawTouchCandidate = null; // 畫線觸控延後到 pointerup 才提交，先等是否出現第二指
  let zoomGestureUsedMultiTouch = false;

  const localX = (clientX) => clientX - crossCanvas.getBoundingClientRect().left;
  const touchPoints = () => [...zoomPointers.values()].filter((p) => p.type === "touch");
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

  function startPinch(pts) {
    const g = zoomChartState.geometry;
    if (!g) return;
    const midX = (pts[0].x + pts[1].x) / 2 - crossCanvas.getBoundingClientRect().left;
    zoomPinch = { startDist: Math.max(1, dist(pts[0], pts[1])), startCount: zoomChartState.viewCount, centerAbsIndex: g.indexFromX(midX) };
  }
  function handlePinch(pts) {
    const g = zoomChartState.geometry;
    if (!g || !zoomPinch) return;
    const midX = (pts[0].x + pts[1].x) / 2 - crossCanvas.getBoundingClientRect().left;
    const d = Math.max(1, dist(pts[0], pts[1]));
    const total = g.candles.length;
    const minBars = Math.min(ZOOM_MIN_BARS, total);
    let count = Math.max(minBars, Math.min(total, Math.round(zoomPinch.startCount * (zoomPinch.startDist / d))));
    const stepNew = g.chartWidth / Math.max(1, count - 1);
    let start = Math.max(0, Math.min(Math.round(zoomPinch.centerAbsIndex - (midX - g.left) / stepNew), total - count));
    if (count !== zoomChartState.viewCount || start !== zoomChartState.viewStart) {
      zoomChartState.viewCount = count;
      zoomChartState.viewStart = start;
      redrawZoom();
    }
  }

  crossCanvas.addEventListener("pointerdown", (event) => {
    try { crossCanvas.setPointerCapture?.(event.pointerId); } catch { /* 某些指標無法 capture，忽略即可 */ }
    zoomPointers.set(event.pointerId, { x: event.clientX, y: event.clientY, type: event.pointerType });
    // 畫線模式：放點／刪除（雙指仍可縮放）。
    if (drawState.tool !== "cursor") {
      if (event.pointerType === "touch") {
        const pts = touchPoints();
        if (pts.length >= 2) {
          zoomGestureUsedMultiTouch = true;
          zoomDrawTouchCandidate = null;
          if (!zoomChartState.locked) startPinch(pts);
          return;
        }
        // 第一指先只提供預覽；若後續出現第二指，就確定是 pinch 而不是畫線。
        zoomGestureUsedMultiTouch = false;
        zoomDrawTouchCandidate = { pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY };
        handleDrawPointerMove(event.clientX, event.clientY);
        return;
      }
      handleDrawPointerDown(event.clientX, event.clientY);
      return;
    }
    const now = Date.now();
    const isDoubleTap = now - zoomLastTapTime < 320 && Math.abs(event.clientX - zoomLastTapX) < 32;
    zoomLastTapTime = now;
    zoomLastTapX = event.clientX;
    // 點兩下（滑鼠雙擊／手機快速點兩下）→ 鎖定／解除目前位置這根 K 棒。
    if (isDoubleTap && zoomChartState.geometry) {
      if (!zoomChartState.locked) {
        zoomChartState.index = zoomChartState.geometry.indexFromX(localX(event.clientX));
        zoomChartState.pointerY = event.clientY - crossCanvas.getBoundingClientRect().top;
      }
      toggleZoomLock();
      return;
    }
    if (event.pointerType === "touch") {
      const pts = touchPoints();
      if (pts.length >= 2) {
        if (!zoomChartState.locked) startPinch(pts);
        return;
      } // 雙指 → 縮放／平移
      handleZoomPointer(event);                          // 單指 → 十字游標
    } else {
      zoomPanLastX = zoomChartState.locked ? null : event.clientX; // 鎖定時不啟動平移
    }
  });

  function processZoomPointerMove(event) {
    if (!zoomChartState.open) return;
    // 畫線模式：預覽／hover（雙指仍可縮放）。
    if (drawState.tool !== "cursor") {
      if (event.pointerType === "touch" && touchPoints().length >= 2) {
        zoomGestureUsedMultiTouch = true;
        zoomDrawTouchCandidate = null;
        if (!zoomChartState.locked) handlePinch(touchPoints());
        return;
      }
      if (event.pointerType === "touch" && zoomDrawTouchCandidate?.pointerId === event.pointerId) {
        zoomDrawTouchCandidate.clientX = event.clientX;
        zoomDrawTouchCandidate.clientY = event.clientY;
      }
      handleDrawPointerMove(event.clientX, event.clientY);
      return;
    }
    if (event.pointerType === "touch") {
      const pts = touchPoints();
      if (pts.length >= 2) { handlePinch(pts); return; }  // 雙指縮放
      if (zoomChartState.locked) return;
      handleZoomPointer(event);                            // 單指十字游標
      return;
    }
    // 滑鼠：按住拖曳＝平移；單純移動(hover)＝十字游標。
    if (zoomChartState.locked) return;
    if ((event.buttons & 1) && zoomPanLastX != null && zoomChartState.geometry) {
      const deltaBars = -Math.round((event.clientX - zoomPanLastX) / zoomChartState.geometry.step);
      if (deltaBars !== 0) { panViewByBars(deltaBars); zoomPanLastX = event.clientX; }
      return;
    }
    handleZoomPointer(event);
  }

  function flushZoomPointerMove() {
    if (zoomPointerMoveFrame) {
      window.cancelAnimationFrame?.(zoomPointerMoveFrame);
      zoomPointerMoveFrame = 0;
    }
    const pending = pendingZoomPointerMove;
    pendingZoomPointerMove = null;
    if (pending) processZoomPointerMove(pending);
  }

  crossCanvas.addEventListener("pointermove", (event) => {
    if (zoomPointers.has(event.pointerId)) {
      zoomPointers.set(event.pointerId, { x: event.clientX, y: event.clientY, type: event.pointerType });
    }
    // Pointer Events 在高更新率滑鼠／觸控板上一幀可能進來數十次；只保留最新座標，
    // 每個 animation frame 最多重畫一次，避免重複 canvas＋readout layout。
    pendingZoomPointerMove = {
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      clientX: event.clientX,
      clientY: event.clientY,
      buttons: event.buttons,
    };
    if (zoomPointerMoveFrame) return;
    zoomPointerMoveFrame = window.requestAnimationFrame(() => {
      zoomPointerMoveFrame = 0;
      const pending = pendingZoomPointerMove;
      pendingZoomPointerMove = null;
      if (pending) processZoomPointerMove(pending);
    });
  });

  const endZoomPointer = (event, { cancelled = false } = {}) => {
    // pointerup 前先套用最後一筆移動，拖曳／雙指手勢才不會少掉收尾距離。
    if (pendingZoomPointerMove) flushZoomPointerMove();
    const shouldCommitDrawTouch = !cancelled && drawState.tool !== "cursor" &&
      event.pointerType === "touch" && !zoomGestureUsedMultiTouch &&
      zoomDrawTouchCandidate?.pointerId === event.pointerId && touchPoints().length === 1;
    if (shouldCommitDrawTouch) {
      handleDrawPointerDown(event.clientX, event.clientY);
    }
    zoomPointers.delete(event.pointerId);
    if (touchPoints().length < 2) zoomPinch = null;
    if (event.pointerType === "touch" && touchPoints().length === 0) {
      zoomDrawTouchCandidate = null;
      zoomGestureUsedMultiTouch = false;
    }
    if (event.pointerType !== "touch") zoomPanLastX = null;
  };
  crossCanvas.addEventListener("pointerup", (event) => endZoomPointer(event));
  crossCanvas.addEventListener("pointercancel", (event) => endZoomPointer(event, { cancelled: true }));

  // 滾輪：以游標為定點縮放。
  crossCanvas.addEventListener("wheel", (event) => {
    if (!zoomChartState.open || !zoomChartState.geometry || zoomChartState.locked) return;
    event.preventDefault();
    const cx = localX(event.clientX);
    zoomViewBy(event.deltaY > 0 ? 1.18 : 1 / 1.18, zoomChartState.geometry.indexFromX(cx), cx);
  }, { passive: false });

  resetZoomPointerInteraction = () => {
    if (zoomPointerMoveFrame) window.cancelAnimationFrame?.(zoomPointerMoveFrame);
    zoomPointerMoveFrame = 0;
    pendingZoomPointerMove = null;
    zoomPointers.clear();
    zoomPanLastX = null;
    zoomPinch = null;
    zoomDrawTouchCandidate = null;
    zoomGestureUsedMultiTouch = false;
    zoomLastTapTime = 0;
    zoomLastTapX = 0;
  };
}
document.addEventListener("keydown", (event) => {
  if (!el.technicalZoomModal || el.technicalZoomModal.hidden || topDialogLayer() !== el.technicalZoomModal) return;
  // OHLC 文字表格保留原生捲動鍵；焦點回到圖表控制項時仍使用既有快捷鍵。
  if (event.target.closest?.("#zoomOhlc")) return;
  // 畫線模式時，方向鍵/縮放鍵交給瀏覽器，避免和放點衝突的誤觸（保留 Delete 刪除 hover 線）。
  if (drawState.tool !== "cursor") {
    if ((event.key === "Delete" || event.key === "Backspace") && drawState.hoverId) {
      event.preventDefault();
      removeDrawing(drawState.hoverId);
      drawState.hoverId = null;
      drawZoomCrosshair();
    }
    return;
  }
  // 鍵盤左右鍵：一根一根看（鎖定中也能逐根移動，方便精準對齊）。
  if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
    event.preventDefault();
    stepZoomIndex(event.key === "ArrowLeft" ? -1 : 1);
  } else if (event.key === "Home" || event.key === "End") {
    event.preventDefault();
    const len = zoomChartState.geometry?.candles?.length || 0;
    if (len) stepZoomToIndex(event.key === "Home" ? 0 : len - 1);
  } else if (!zoomChartState.locked && (event.key === "ArrowUp" || event.key === "+" || event.key === "=")) {
    event.preventDefault();
    const mid = zoomChartState.viewStart + Math.floor(zoomChartState.viewCount / 2);
    zoomViewBy(1 / 1.25, mid, zoomChartState.geometry ? (zoomChartState.geometry.left + zoomChartState.geometry.chartWidth / 2) : 0);
  } else if (!zoomChartState.locked && (event.key === "ArrowDown" || event.key === "-" || event.key === "_")) {
    event.preventDefault();
    const mid = zoomChartState.viewStart + Math.floor(zoomChartState.viewCount / 2);
    zoomViewBy(1.25, mid, zoomChartState.geometry ? (zoomChartState.geometry.left + zoomChartState.geometry.chartWidth / 2) : 0);
  } else if (event.key === "0" || event.key === "r" || event.key === "R") {
    event.preventDefault();
    resetZoomView();
  }
});
document.getElementById("glossarySearch")?.addEventListener("input", (event) => {
  glossaryState.q = event.target.value || "";
  glossaryState.screenQuery = false;
  renderGlossary();
});
// 「這一頁是什麼」：分頁的定義以前只藏在 title 提示裡，手機沒有 hover 永遠看不到。
// 打開名詞解釋的「畫面說明」分類，並以目前畫面名稱當關鍵字，第一眼就是這一頁的條目。
const SCREEN_HELP_TERMS = {
  overnight: "隔日沖",
  screener: "盤中選股",
  strategy: "策略雷達",
  watchlist: "自選股",
  technical: "技術分析",
  surveillance: "處置看板",
  more: "更多",
};
function openScreenHelp(trigger = document.activeElement) {
  openGlossary(SCREEN_HELP_TERMS[state.screen] || "", false, trigger, "畫面說明");
  glossaryState.screenQuery = true;
}
document.getElementById("screenHelp")?.addEventListener("click", (event) => openScreenHelp(event.currentTarget));

// 波段卡片的「建立三筆到價提醒」：用 capture 階段攔下並停止傳遞，否則同一個點擊會順便把卡片打開。
document.addEventListener("click", (event) => {
  const target = event.target instanceof Element ? event.target : null;
  const button = target?.closest("[data-plan-alerts]");
  if (!button) return;
  event.stopPropagation();
  event.preventDefault();
  createPlanAlerts(button.dataset.planAlerts, {
    structuralStop: Number(button.dataset.planStop),
    target: Number(button.dataset.planTarget),
    trailingTrigger: Number(button.dataset.planTrailing),
  });
}, true);

// 市場位階的 ⚠：把 warnings 用 toast 講出來（title 只有滑鼠看得到）。
document.addEventListener("click", (event) => {
  const target = event.target instanceof Element ? event.target : null;
  const button = target?.closest("[data-stance-warnings]");
  if (!button) return;
  event.preventDefault();
  showToast(button.dataset.stanceWarnings || "市場位階資料有警告", 8000);
});

// 部位控管輸入：資金與單筆風險 % 只存在這台裝置（localStorage），改了就重繪波段卡片的建議張數。
function syncPositionSizingInputs() {
  const capital = document.getElementById("swingCapital");
  const risk = document.getElementById("swingRiskPct");
  const availableCash = document.getElementById("swingAvailableCash");
  if (availableCash && document.activeElement !== availableCash) availableCash.value = positionSizingState.availableCash == null ? "" : String(positionSizingState.availableCash);
  if (capital && document.activeElement !== capital) capital.value = positionSizingState.capital ? String(positionSizingState.capital) : "";
  if (risk && document.activeElement !== risk) risk.value = String(positionSizingState.riskPct);
  // 資金沒填時整列只是一段說明文（手機上佔 177px、排在第一張卡之前）：收成一顆，填了資金或手動點開才展開。
  const bar = document.querySelector(".swing-risk-bar");
  if (bar) {
    const collapsed = !positionSizingState.capital && !positionSizingState.manualOpen;
    bar.classList.toggle("is-collapsed", collapsed);
    const toggle = bar.querySelector("[data-risk-toggle]");
    if (toggle) {
      toggle.setAttribute("aria-expanded", String(!collapsed));
      toggle.textContent = collapsed ? "設定資金 → 顯示建議張數" : "部位控管：資金與單筆風險";
    }
  }
}
syncPositionSizingInputs();
document.addEventListener("click", (event) => {
  const toggle = event.target instanceof Element ? event.target.closest("[data-risk-toggle]") : null;
  if (!toggle) return;
  const bar = toggle.closest(".swing-risk-bar");
  positionSizingState.manualOpen = Boolean(bar?.classList.contains("is-collapsed"));
  syncPositionSizingInputs();
  if (positionSizingState.manualOpen) document.getElementById("swingCapital")?.focus();
});
document.addEventListener("input", (event) => {
  const target = event.target instanceof Element ? event.target : null;
  if (!target || !["swingCapital", "swingRiskPct", "swingAvailableCash"].includes(target.id)) return;
  savePositionSizing(target.id === "swingCapital" ? { capital: target.value } : target.id === "swingAvailableCash" ? { availableCash: target.value } : { riskPct: target.value });
  if (strategyState.loaded) renderStrategyBoard();
});

// 常駐說明條的收合（看過一次就不用每次佔四行）與手機版資料來源 pill 的展開。
const SCOPE_NOTE_COLLAPSED_KEY = "stock1.scopeNoteCollapsed.v1";
function applyScopeNoteCollapsed(collapsed) {
  document.querySelectorAll(".screen-scope-note").forEach((note) => {
    note.classList.toggle("is-collapsed", collapsed);
    const toggle = note.querySelector("[data-scope-note-toggle]");
    if (toggle) {
      toggle.textContent = collapsed ? "展開" : "收合";
      toggle.setAttribute("aria-expanded", String(!collapsed));
    }
  });
}
try {
  applyScopeNoteCollapsed(localStorage.getItem(SCOPE_NOTE_COLLAPSED_KEY) === "1");
} catch {
  // localStorage 不可用時維持展開。
}
document.addEventListener("click", (event) => {
  const target = event.target instanceof Element ? event.target : null;
  if (!target) return;
  const scopeToggle = target.closest("[data-scope-note-toggle]");
  if (scopeToggle) {
    const collapsed = scopeToggle.getAttribute("aria-expanded") !== "false";
    applyScopeNoteCollapsed(collapsed);
    try {
      localStorage.setItem(SCOPE_NOTE_COLLAPSED_KEY, collapsed ? "1" : "0");
    } catch {
      // 不影響顯示。
    }
    return;
  }
  const pill = target.closest("#sourcePill");
  if (pill) {
    const wrapper = pill.closest(".source-switch");
    const expanded = !wrapper.classList.contains("is-expanded");
    wrapper.classList.toggle("is-expanded", expanded);
    pill.setAttribute("aria-expanded", String(expanded));
    return;
  }
  // 選完來源就把 pill 收回去（桌機不受影響：pill 與展開狀態都只在手機 CSS 生效）。
  if (target.closest("[data-source-option]")) {
    const wrapper = target.closest(".source-switch");
    wrapper?.classList.remove("is-expanded");
    document.getElementById("sourcePill")?.setAttribute("aria-expanded", "false");
  }
});
const glossaryModalEl = document.getElementById("glossaryModal");
glossaryModalEl?.addEventListener("click", (event) => {
  if (event.target === glossaryModalEl) {
    closeGlossary();
    return;
  }
  const chip = event.target.closest("[data-glossary-cat]");
  if (chip) {
    const restoreFocus = document.activeElement === chip;
    // 頁名只用來定位第一次開啟的畫面說明；切分類後不再限制名詞。
    // 使用者自行輸入的搜尋則保留，仍可搭配分類篩選。
    if (glossaryState.screenQuery) {
      glossaryState.q = "";
      glossaryState.screenQuery = false;
      document.getElementById("glossarySearch").value = "";
    }
    glossaryState.cat = chip.dataset.glossaryCat || "";
    renderGlossary();
    if (restoreFocus) document.querySelector("#glossaryCats .is-active")?.focus();
  }
});

// 單一 capture handler：Tab 只在最上層循環；Esc 一次只處理一層，避免三個 listener 連續關閉。
document.addEventListener("keydown", (event) => {
  const top = topDialogLayer();
  if (event.key === "Tab" && top) {
    trapDialogTab(event);
    return;
  }
  if (event.key !== "Escape") return;
  const expandedSource = document.querySelector('.source-switch.is-expanded');
  if (!top && expandedSource) {
    expandedSource.classList.remove('is-expanded');
    const pill = document.getElementById('sourcePill');
    pill?.setAttribute('aria-expanded', 'false');
    pill?.focus();
    event.preventDefault();
    return;
  }
  if (!top) {
    closeDetailPanel();
    return;
  }
  event.preventDefault();
  event.stopImmediatePropagation();

  if (top === el.zoomChartHelp) {
    closeZoomHelp();
  } else if (top === el.technicalZoomModal) {
    // 畫線中：先取消未完成的線，再退回游標；第三次才真正關閉放大圖。
    if (drawState.pending) {
      drawState.pending = null;
      drawZoomCrosshair();
    } else if (drawState.tool !== "cursor") {
      setDrawTool("cursor");
    } else {
      closeTechnicalZoom();
    }
  } else if (top === document.getElementById("glossaryModal")) {
    closeGlossary();
  } else if (top === document.getElementById("strategyLegend")) {
    closeStrategyLegend();
  } else if (top === el.searchModal) {
    closeSearchModal();
  } else if (top === el.filterDrawer) {
    closeFilterDrawer();
  } else if (top === el.survHelp) {
    closeDialogLayer(el.survHelp);
  } else if (top === document.getElementById("personalBackupModal")) {
    closePersonalBackupRestore();
  } else if (top === el.loginGate) {
    setLoginGateVisible(false, "");
  } else if (top === el.detailPanel) {
    closeDetailPanel();
  } else {
    closeDialogLayer(top);
  }
}, true);

async function initializeApp() {
  try {
    history.replaceState({ view: "screen", screen: state.screen }, "");
  } catch {
    // 歷史 API 不可用時略過。
  }
  render();
  // 目前先做本機看盤：未登入也能看行情；登入只影響自選股同步與券商設定。
  const isAuthenticated = await loadCurrentUser();
  if (authState.requireLogin && !isAuthenticated) {
    // REQUIRE_LOGIN=on 的站台：未登入時所有 API 都 401，資料請求一筆都不發；登入成功後 loginWithCredentials 補跑。
    authState.bootDeferred = true;
    return;
  }
  await startDataLoads(isAuthenticated);
}

async function startDataLoads(isAuthenticated) {
  if (isAuthenticated) {
    await loadWatchListsFromServer();
    await loadAlertsFromServer();
    await loadTradesFromServer();
    await loadBrokerSettings();
  } else if (getSelectedSource() === "broker") {
    sourceState.selected = "official";
    saveDataSource();
  }
  await loadSourceStatus();
  if (getSelectedSource() === "broker" && !isBrokerSourceReady()) {
    switchToOfficialFallback(sourceState.sources?.broker?.message || "券商 API 未設定");
  }
  loadMarketSummary();
  loadMarketData();
  loadOvernightSignals();
  if (state.screen === "technical") {
    loadTechnicalAnalysis();
  }
  if (state.screen === "strategy") {
    loadStrategyBoard();
  }
  if (state.screen === "surveillance") {
    loadSurveillanceBoard();
  }
}

// 僅保留本分頁目前來源的計時與報價時間，不保存價格、帳號或代號。
function newQuoteMonitor(source) {
  return { source, received: null, pending: null, progress: null, failedCount: 0, samples: [], stamps: [], fallback: 0, missing: 0, failures: 0 };
}
let quoteMonitor = newQuoteMonitor(null);
let networkOffline = navigator.onLine === false;
let awaitingReconnect = false;

function recordQuoteRound(monitor, quotes, codes, duration) {
  const byCode = new Map(quotes.map(q => [q.code, q]));
  const stamps = [];
  let missing = 0, fallback = 0;
  for (const code of codes) {
    const q = byCode.get(code);
    if (!q || positivePriceOrNull(q.price) === null) missing++;
    else if (q.priceStale || q.sourceKind === "daily-close" || nonTradePrice(q)) fallback++;
    else stamps.push(Stock1Risk.quoteStamp(q.asOf));
  }
  monitor.samples = [...monitor.samples.slice(-19), Math.round(duration)];
  Object.assign(monitor, { received: Date.now(), pending: null, stamps, missing, fallback, failures: 0 });
  if (monitor === quoteMonitor && !networkOffline) awaitingReconnect = false;
}

function quoteHealthView(monitor, now, open) {
  const { stamps, fallback, missing, received, failures, pending, samples } = monitor;
  const ages = [];
  let unknown = 0, old = 0;
  const marketAt = now + serverClockOffset(); // now 與收發時刻都是裝置時間，只有報價需要校正
  for (const stamp of stamps) {
    if (!stamp?.timed || stamp.ms > marketAt + CLOCK_TOLERANCE_MS) { unknown++; continue; }
    const age = Math.max(0, marketAt - stamp.ms);
    if (age > Stock1Risk.QUOTE_TOLERANCE_MS) old++;
    ages.push(age);
  }
  ages.sort((a,b) => a - b);
  const seconds = ms => Math.max(0, Math.floor(ms / 1000)) + " 秒";
  const gap = received === null ? null : now - received;
  const waiting = pending !== null && now - pending >= 20000;
  const stalled = open && monitor.source === "official" && gap >= 30000;
  let warning = "";
  if (networkOffline) warning = "裝置離線";
  else if (monitor.progress) warning = `行情更新 ${monitor.progress.finished}/${monitor.progress.total} 批` + (waiting ? " ・ 超過 20 秒" : "");
  else if (failures) warning = "查詢失敗 " + failures + " 次";
  else if (awaitingReconnect) warning = "已連網，待確認行情";
  else if (waiting) warning = "回應超過 20 秒";
  else if (stalled) warning = seconds(gap) + "未收到行情";
  else if (monitor.failedCount) warning = `查詢失敗 ${monitor.failedCount} 檔`;
  else if (received !== null && missing && !stamps.length && !fallback) warning = "未取得報價";
  else if (open && old) warning = "舊報價 " + old + " 檔";
  else if (open && unknown) warning = "時間待確認 " + unknown + " 檔";
  else if (missing) warning = "缺價 " + missing + " 檔";
  else if (open && fallback && !stamps.length) warning = "僅有備援或參考價";
  else if (dataState.error || dataState.degraded) warning = "部分來源異常";
  const median = values => {
    const mid = Math.floor(values.length / 2);
    return (values[mid] + values[Math.floor((values.length - 1) / 2)]) / 2;
  };
  return {
    warning,
    status: warning || (received === null ? "等待首次回應" : !open ? "非盤中" : monitor.source === "broker" ? "券商手動更新" : "已收到回應"),
    last: gap === null ? "尚未收到" : seconds(gap) + "前",
    cost: samples.length ? samples.at(-1) + " ms" : "—",
    typical: samples.length ? Math.round(median([...samples].sort((a,b) => a - b))) + " ms" : "—",
    age: !open ? "非盤中不判定" : ages.length ? "中位 " + seconds(median(ages)) + " · 最久 " + seconds(ages.at(-1)) : "無有效時間",
    coverage: open ? [ages.length - old, old, unknown, fallback, missing] : null,
  };
}

function renderQuoteHealth() {
  const trigger = document.getElementById("quoteHealthOpen");
  const meta = document.getElementById("sourceMeta");
  const dialog = document.getElementById("quoteHealthModal");
  if (!trigger || !meta || !dialog) return;
  const source = getSelectedSource();
  const monitor = quoteMonitor.source === source ? quoteMonitor : newQuoteMonitor(source);
  const open = isTaiwanMarketSession();
  const view = quoteHealthView(monitor, Date.now(), open);
  trigger.classList.toggle("is-warning", Boolean(view.warning));
  if (view.warning) meta.textContent = view.warning + (monitor.received !== null && !view.warning.includes("未收到") ? " · 上次回應 " + view.last : "");
  trigger.setAttribute("aria-label", meta.textContent + "，查看行情連線與延遲");
  if (dialog.hidden) return;
  const put = (id, value) => { document.getElementById(id).textContent = value; };
  put("qhState", getSelectedSourceLabel() + " · " + view.status);
  put("qhLast", view.last);
  put("qhCost", view.cost);
  put("qhTypical", view.typical);
  put("qhSamples", "最近 " + monitor.samples.length + " 輪中位數");
  put("qhAge", view.age);
  const deferred = monitor.deferredFallbacks || 0;
  document.getElementById("qhFallback").hidden = !deferred || Boolean(monitor.failures);
  put("qhFallback", `上輪有 ${deferred} 檔備援等待達 1.5 秒，已先顯示可用行情。Yahoo 備援不觸發提醒。`);
  const counts = document.getElementById("qhCounts");
  counts.hidden = !view.coverage;
  if (view.coverage) view.coverage.forEach((n, i) => { counts.children[i].querySelector("b").textContent = n; });
  put("qhHint", networkOffline ? "請檢查裝置網路。離線期間無法取得新行情。" :
    monitor.progress ? "已收到的批次先更新。下方統計沿用上一輪，全部回應後更新。" :
    monitor.failures ? "請檢查網路和本機服務。畫面可能保留上次價格。" :
    monitor.failedCount ? `本輪查詢失敗 ${monitor.failedCount} 檔，保留舊價並暫停該批提醒。其餘股票已分別更新。` :
    source === "broker" ? "券商快照手動查詢，逐筆成交另見個股明細與自選股。" :
    open ? "盤中前景約每 10 秒查詢。滿 30 秒沒有新回應會提示。" : "非盤中暫停自動查詢個股。");
  document.getElementById("qhRetry").disabled = networkOffline || monitor.pending !== null || loginGateLocked();
}

const healthModal = document.getElementById("quoteHealthModal");
document.getElementById("quoteHealthOpen").addEventListener("click", event => {
  openDialogLayer(healthModal, { trigger: event.currentTarget, initialFocus: "#qhClose" });
  renderSourceSwitch();
});
healthModal.addEventListener("click", event => {
  if (event.target === healthModal || event.target.closest("#qhClose")) closeDialogLayer(healthModal);
});
document.getElementById("qhRetry").addEventListener("click", () => {
  if (!networkOffline && !loginGateLocked() && !marketDataController) void loadMarketData({ notify: true });
});
function refreshWatchWarnings() {
  if (document.hidden) return;
  if (state.screen === "screener") renderMarketPulse();
  if (state.screen === "more" && state.morePanel === "alerts") {
    const list = document.getElementById("alertCenterList");
    if (!list) return;
    const next = renderAlertCenter();
    if (next === list.innerHTML) return;
    const focus = captureLiveFocus();
    list.innerHTML = next;
    restoreLiveFocus(focus);
    return;
  }
  if (state.screen !== "watchlist" || state.watchList === "hold") return;
  const signals = watchSignals(getActiveWatchStocks());
  const key = JSON.stringify([...signals]);
  if (watchSignalKey !== key) renderLiveDataUpdate();
}
window.addEventListener("offline", () => {
  networkOffline = true;
  pauseMonitoring("裝置離線");
  stopBrokerTape("網路離線，已停止串流");
  crossSamples.clear();
  watchRound.clear();
  refreshWatchWarnings();
  renderSourceSwitch();
});
window.addEventListener("online", () => {
  networkOffline = false;
  pauseMonitoring("已連網，等待新成交");
  crossSamples.clear();
  awaitingReconnect = true;
  refreshWatchWarnings();
  renderSourceSwitch();
  if (!marketDataController) void refreshLiveData();
});

initializeApp();
