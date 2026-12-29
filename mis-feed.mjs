import { toTaipeiCompactDate, toCompactDate } from "./date-utils.mjs";
import { cleanCode, parsePositivePrice, misRowTime } from "./quote-quality.mjs";

export function createMisFeed({ fetchJson, clock = () => Date.now(), misTestDefaults = false }) {
  // ===== MIS 請求預算與逐檔快取（2026-09-17）=====
  // 使用者的底線：「不要讓我被 Ban 或限流」。以前這裡沒有任何全站上限：每個 /api/quotes 依「代號清單」各自快取，
  // 清單不同就各打一次 MIS——一個人用沒事，搬上 Zeabur 幾個朋友各有各的自選股，請求量就乘上人數；到價提醒的背景輪詢、
  // 處置看板也各打各的。MIS 沒有公開額度（坊間經驗值約每 5 秒 3 個請求），回應自己標 userDelay=5000。
  // 2026-09-17 盤中實測：資料本身就比 MIS 時鐘舊 5～13 秒，密集查詢時還出現 20～60 秒不更新——再快也快不過來源，
  // 所以不縮短輪詢，改成保證「不管多少人用，對 MIS 的請求都不超過預算」：
  //   ① 逐檔快取：每檔即時列保留 ttlMs（與原本整包快取同為 10 秒），不同清單重疊的代號只抓一次；
  //   ② token bucket：最多連發 capacity 個、之後每 refillMs 補 1 個（長期 0.4 req/s）；
  //   ③ 超過預算的批次這一輪不打上游：有舊列（staleMaxMs 內）就沿用，沒有就退回收盤備援，並在 warnings 明講；
  //   ④ 序列化：同時進來的請求排隊，後者看得到前者剛抓的列，不會同時各抓一份。
  // 測試環境預設「不限、不重用」（capacity=Infinity、ttl=0），行為與改動前完全相同；要測預算的測試用 configureMisBudgetForTest 開。
  const MIS_BATCH_CHANNELS = 50;
  const MIS_ROW_CACHE_MAX = 4000;
  const misBudget = misTestDefaults
    ? { capacity: Infinity, refillMs: 2500, tokens: Infinity, updatedAt: 0 }
    : { capacity: 3, refillMs: 2500, tokens: 3, updatedAt: 0 };
  const misRowPolicy = misTestDefaults ? { ttlMs: 0, staleMaxMs: 0 } : { ttlMs: 10 * 1000, staleMaxMs: 5 * 60 * 1000 };
  const misRowCache = new Map(); // code → { row | null, requestedAt, fetchedAt }
  const misLastTrades = new Map(); // code → { row, at }，當日報價時間最新的一筆成交（z）
  let misQueue = Promise.resolve();

  // 純函式（budget 可注入）：拿得到 token 才准打 MIS。
  function takeMisToken(now = clock(), budget = misBudget) {
    if (!Number.isFinite(budget.capacity)) return true;
    if (!budget.updatedAt) budget.updatedAt = now;
    const refill = Math.floor((now - budget.updatedAt) / budget.refillMs);
    if (refill > 0) {
      budget.tokens = Math.min(budget.capacity, budget.tokens + refill);
      budget.updatedAt += refill * budget.refillMs;
    }
    if (budget.tokens <= 0) return false;
    budget.tokens -= 1;
    return true;
  }
  function configureMisBudgetForTest({ capacity = Infinity, refillMs = 2500, ttlMs = 0, staleMaxMs = 0 } = {}) {
    Object.assign(misBudget, { capacity, refillMs, tokens: capacity, updatedAt: 0 });
    Object.assign(misRowPolicy, { ttlMs, staleMaxMs });
    misRowCache.clear();
    misLastTrades.clear();
  }

  function misChannelsFor(code, reference) {
    const fallback = reference.byCode.get(code);
    if (fallback?.exchange === "TPEx") return [`otc_${code}.tw`];
    if (fallback?.exchange === "TWSE") return [`tse_${code}.tw`];
    // reference 在單一市場降級時不能武斷猜上市；兩個 channel 一起詢問，MIS 只會回存在的那檔。
    return [`tse_${code}.tw`, `otc_${code}.tw`];
  }

  async function requestMisBatch(channels) {
    const timestamp = clock();
    const url = `https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch=${encodeURIComponent(channels.join("|"))}&json=1&delay=0&_=${timestamp}`;
    // 排隊的請求會等前一個：MIS 平常一秒內回，給 8 秒就夠，避免一個卡住的連線把整條隊伍拖 20 秒。
    const payload = await fetchJson(url, { timeoutMs: 8000, headers: { referer: "https://mis.twse.com.tw/stock/index.jsp" } });
    // 查無代號時 rtcode 仍是 0000。錯誤包若當成「全部沒有報價」，會洗掉整批快取又轉打 Yahoo。
    if (!Array.isArray(payload?.msgArray) || (payload.rtcode !== undefined && String(payload.rtcode) !== "0000")) {
      throw new Error("證交所即時行情回應異常");
    }
    return payload.msgArray;
  }

  // MIS 常在兩筆成交之間回 z="-"，也可能漏列或由較舊的節點回應。保留當日最後成交，避免價格退回更早的備援。
  function rememberMisTrade(code, row) {
    const at = misRowTime(row);
    // 未來時間（含本機時鐘偏慢）不能留下，否則會擋住之後的正常成交。
    if (at === null || at > clock() + 120_000 || parsePositivePrice(row.z) === null) return;
    if (at < (misLastTrades.get(code)?.at ?? -Infinity)) return;
    misLastTrades.delete(code);
    misLastTrades.set(code, { row, at });
    if (misLastTrades.size > MIS_ROW_CACHE_MAX) misLastTrades.delete(misLastTrades.keys().next().value);
  }

  // 本輪的列與保留的成交擇一，整列採用，不拼接欄位。參考價必須比成交新才會取代它。
  function latestMisRow(code, row, daily) {
    const kept = misLastTrades.get(code);
    if (!kept || kept.row === row) return row;
    if (toTaipeiCompactDate(kept.at) !== toTaipeiCompactDate(clock())) {
      misLastTrades.delete(code);
      return row;
    }
    const priced = ["z", "pz", "oz"].some(key => parsePositivePrice(row?.[key]) !== null);
    const at = misRowTime(row);
    if (priced && at !== null && (at > kept.at || (at === kept.at && parsePositivePrice(row.z) !== null))) return row;
    // 當日官方收盤已公布就以收盤為準。
    if (!priced && toCompactDate(daily?.rawDate || daily?.asOf || "") === toTaipeiCompactDate(clock())) return row;
    return kept.row;
  }

  function setMisRow(code, row, requestedAt, fetchedAt) {
    misRowCache.delete(code);
    misRowCache.set(code, { row, requestedAt, fetchedAt });
    if (misRowCache.size > MIS_ROW_CACHE_MAX) {
      for (const key of misRowCache.keys()) {
        misRowCache.delete(key);
        if (misRowCache.size <= MIS_ROW_CACHE_MAX * 0.9) break;
      }
    }
  }

  // 前景約每 10 秒一輪。優先檔從送出時計算，留 500ms 給計時器與網路抖動。
  // 備援期限仍從收到資料起算，所有批次仍共用排隊與額度。
  const MIS_POLL_JITTER_MS = 500;
  async function fetchMisQuotesNow(codes, reference, priorityCount) {
    const requested = [...new Set(codes)];
    const startedAt = clock();
    const wanted = requested.filter((code, index) => {
      const hit = misRowCache.get(code);
      if (!hit) return true;
      return index < priorityCount
        ? startedAt - hit.requestedAt >= misRowPolicy.ttlMs - MIS_POLL_JITTER_MS
        : startedAt - hit.fetchedAt >= misRowPolicy.ttlMs;
    });
    // 首批最多保留一半通道給目前查看、提醒與自選。其餘名額先補缺列和最舊資料。
    const preferred = new Set(requested.slice(0, priorityCount));
    const reserved = new Set();
    let remaining = MIS_BATCH_CHANNELS / 2;
    for (const code of wanted) {
      if (!preferred.has(code)) break;
      remaining -= misChannelsFor(code, reference).length;
      if (remaining < 0) break;
      reserved.add(code);
    }
    wanted.sort((a, b) => {
      if (reserved.has(a) || reserved.has(b)) return Number(reserved.has(b)) - Number(reserved.has(a));
      return (misRowCache.get(a)?.fetchedAt ?? -1) - (misRowCache.get(b)?.fetchedAt ?? -1);
    });
    const batches = [];
    let current = { codes: [], channels: [] };
    for (const code of wanted) {
      const channels = misChannelsFor(code, reference);
      if (current.channels.length && current.channels.length + channels.length > MIS_BATCH_CHANNELS) {
        batches.push(current);
        current = { codes: [], channels: [] };
      }
      current.codes.push(code);
      current.channels.push(...channels);
    }
    if (current.channels.length) batches.push(current);

    const fetchedNow = new Set();
    const throttledCodes = new Set();
    const failedCodes = new Set();
    let error = null;
    for (const batch of batches) {
      if (!takeMisToken()) {
        for (const code of batch.codes) throttledCodes.add(code);
        continue;
      }
      try {
        const requestedAt = clock();
        const rows = await requestMisBatch(batch.channels);
        const fetchedAt = clock();
        const byCode = new Map();
        for (const row of rows) {
          const code = cleanCode(row.c);
          if (code) byCode.set(code, row);
        }
        for (const code of batch.codes) {
          const row = byCode.get(code) || null;
          setMisRow(code, row, requestedAt, fetchedAt);
          rememberMisTrade(code, row);
          fetchedNow.add(code);
        }
      } catch (batchError) {
        error ||= batchError;
        for (const code of batch.codes) failedCodes.add(code);
      }
    }

    const finishedAt = clock();
    const rows = [];
    const heldRows = new Map(); // 改用保留成交的代號 → 本輪原始列（可能沒有）
    let staleServed = 0;
    for (const code of requested) {
      const hit = misRowCache.get(code);
      const age = hit ? finishedAt - hit.fetchedAt : Infinity;
      const missed = throttledCodes.has(code) || failedCodes.has(code);
      const current = fetchedNow.has(code) || age < (missed ? misRowPolicy.staleMaxMs : misRowPolicy.ttlMs) ? hit?.row || null : null;
      const row = latestMisRow(code, current, reference.byCode.get(code));
      if (!row) continue;
      if (row !== current) heldRows.set(code, current);
      if (missed) staleServed += 1;
      rows.push(row);
    }
    return { rows, heldRows, throttledCodes, staleServed, error: error ? (error.message || String(error)) : null };
  }

  // 回 { rows, heldRows, throttledCodes, staleServed, error }；排隊執行，永不因上一個請求失敗而卡住隊伍。
  function fetchMisQuotesBudgeted(codes, reference, priorityCount = 0) {
    const run = misQueue.then(() => fetchMisQuotesNow(codes, reference, priorityCount));
    misQueue = run.catch(() => {});
    return run;
  }

  // 舊介面（處置看板用）：只要列；全部失敗且沒有任何列可用時照舊 throw，由呼叫端的 try/catch 降級。
  async function fetchMisQuotes(codes, reference) {
    const result = await fetchMisQuotesBudgeted(codes, reference);
    if (result.error && !result.rows.length) throw new Error(result.error);
    return result.rows;
  }

  // 不公開列快取，讓清單快取與優先檔共用同一個更新期限。
  function quoteExpiry(normalizedCodes, priorityCount, now) {
    // 不同使用者的清單交疊時，整包快取不可把優先檔的下一輪查詢再推遲十秒。
    let expiresAt = now + 10_000;
    for (const code of normalizedCodes.slice(0, priorityCount)) {
      const requestedAt = misRowCache.get(code)?.requestedAt ?? now;
      const due = requestedAt + 10_000 - MIS_POLL_JITTER_MS;
      // 已到期但上游失敗或額度用完時，保留退避，避免同一清單立即重試。
      if (due > now) expiresAt = Math.min(expiresAt, due);
    }
    return expiresAt;
  }

  return { takeMisToken, configureMisBudgetForTest, fetchMisQuotesBudgeted, fetchMisQuotes, quoteExpiry };
}
