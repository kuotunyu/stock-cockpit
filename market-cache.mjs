import { singleFlight } from "./request-scheduler.mjs";

// 官方主檔類載入器共用的「TTL 新鮮 → single-flight → 退避期內回 last-good → 失敗保留舊值」骨架。
// 原本 reference／公司主檔／商品主檔／交易日曆四支各自抄了一份同樣的 25 行；抄漏一行
// （例如忘了在 finally 清 inFlight）就會把永不 resolve 的 promise 存進快取，整個面板卡死。
// state 沿用 { value, expiresAt, retryAt, lastError, inFlight } 形狀；load(previousValue) 回新值或 throw。
export async function loadWithLastGood(state, { ttlMs, retryMs, load }) {
  const now = Date.now();
  if (state.value && state.expiresAt > now) return { status: "fresh", value: state.value, error: "" };
  if (state.inFlight) return state.inFlight;
  if (state.retryAt > now) {
    return { status: state.value ? "stale" : "unavailable", value: state.value, error: state.lastError };
  }
  state.inFlight = (async () => {
    try {
      const value = await load(state.value);
      state.value = value;
      state.expiresAt = Date.now() + ttlMs;
      state.retryAt = 0;
      state.lastError = "";
      return { status: "fresh", value, error: "" };
    } catch (error) {
      state.lastError = String(error?.message || error || "未知錯誤");
      state.retryAt = Date.now() + retryMs;
      return { status: state.value ? "stale" : "unavailable", value: state.value, error: state.lastError };
    }
  })().finally(() => {
    state.inFlight = null;
  });
  return state.inFlight;
}

export function createFundamentalsCache() {
  const flights = new Map();
  const fundamentalsSourceCache = new Map(); // sourceKey → { expiresAt, value: Map }
  // 各維度共用的 TTL 快取殼：抓失敗且無快取 → 回空 Map（呼叫端補 warning，不擋整頁）。
  // 每個來源這一輪的狀態：fresh（剛抓到）／stale（這輪失敗、沿用過期快取）／unavailable（失敗且沒有快取）。
  // 以前 catch 全吞、回舊值不帶狀態，呼叫端分不出「來源掛了」和「官方沒這檔」，
  // 畫面把幾小時前的快取當成新鮮資料顯示，沒有任何揭露。
  const fundamentalsSourceStatus = new Map(); // key → { status, at, error }

  async function fetchFundamentalsSource(key, ttlMs, fetcher) {
    const cached = fundamentalsSourceCache.get(key);
    if (cached && cached.expiresAt > Date.now()) return cached.value;
    return singleFlight(flights, key, async () => {
      const at = new Date().toISOString();
      try {
        const value = await fetcher();
        if (value.size) {
          fundamentalsSourceCache.set(key, { expiresAt: Date.now() + ttlMs, value });
          fundamentalsSourceStatus.set(key, { status: "fresh", at, error: "" });
          return value;
        }
        fundamentalsSourceStatus.set(key, { status: cached ? "stale" : "unavailable", at, error: "來源回了空資料" });
        return cached?.value || value;
      } catch (error) {
        fundamentalsSourceStatus.set(key, { status: cached ? "stale" : "unavailable", at, error: String(error?.message || error) });
        return cached?.value || new Map();
      }
    });
  }

  function fundamentalsSourceState(key) {
    return fundamentalsSourceStatus.get(key) || { status: "unknown", at: "", error: "" };
  }

  function resetFundamentalsSourceCacheForTest({ expireOnly = false } = {}) {
    if (expireOnly) {
      for (const entry of fundamentalsSourceCache.values()) entry.expiresAt = 0;
      return;
    }
    fundamentalsSourceCache.clear();
    fundamentalsSourceStatus.clear();
  }

  // 股利公告有獨立的市場覆蓋狀態與降級期限，只共用快取的清除週期。
  return {
    fetchFundamentalsSource, fundamentalsSourceState, resetFundamentalsSourceCacheForTest,
    peekDividends: () => fundamentalsSourceCache.get("dividends"),
    storeDividends: entry => fundamentalsSourceCache.set("dividends", entry),
  };
}
