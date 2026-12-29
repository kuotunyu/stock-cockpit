import { unique, compactDaysDiff } from "./verification-calendar.mjs";
import { toTaipeiCompactDate, toTaipeiTime, compactToIsoDate, compactToSlashDate } from "./date-utils.mjs";
import { cleanCode, parsePositivePrice, normalizeMisQuote, normalizeFubonQuote, normalizeYahooQuote, misRowTime } from "./quote-quality.mjs";

export function createQuoteProviders({
  dataSourceLabels, normalizeDataSource, safeBrokerCredentialStatus, getUserBrokerCredentials,
  fetchJson, withPromiseTimeout, getMarketSummary, getCompanyDirectory,
  computeTurnoverPct, peekDividendSchedule, getReferenceData, mapLimit,
  closeFubonClient, getFubonStockClient, fetchMisQuotesBudgeted, quoteExpiry,
}) {
  let quoteCache = {
    key: "",
    expiresAt: 0,
    value: null,
  };

  // Yahoo 即時報價（meta.regularMarketPrice）：官方 MIS 對部分股票會回 z="-"（無最新成交價），
  // 這時用 Yahoo 的即時價補上，盤中才看得到真實現價而不是退回昨收。30 秒快取避免頻繁輪詢狂打 Yahoo。
  const yahooQuoteCache = new Map();
  const yahooQuoteInFlight = new Map();
  const YAHOO_QUOTE_CACHE_MAX = 256;
  const LIVE_FALLBACK_WAIT_MS = 1500;
  function pruneYahooQuoteCache(now = Date.now()) {
    for (const [key, entry] of yahooQuoteCache) {
      if (!entry || entry.expiresAt <= now) yahooQuoteCache.delete(key);
    }
    while (yahooQuoteCache.size >= YAHOO_QUOTE_CACHE_MAX) {
      yahooQuoteCache.delete(yahooQuoteCache.keys().next().value);
    }
  }
  async function fetchYahooQuoteForSuffix(code, suffix) {
    const cacheKey = `${code}:${suffix}`;
    const cached = yahooQuoteCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) return cached.value;
    if (yahooQuoteInFlight.has(cacheKey)) return yahooQuoteInFlight.get(cacheKey);
    const task = (async () => {
      const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(code)}.${suffix}?range=1d&interval=1d`;
      let value = null;
      try {
        const payload = await fetchJson(url, { headers: { "user-agent": "Mozilla/5.0" } });
        const meta = payload?.chart?.result?.[0]?.meta;
        const price = parsePositivePrice(meta?.regularMarketPrice);
        if (meta && (!meta.symbol || meta.symbol === code + "." + suffix) && !payload.chart.error && price !== null) {
          const marketTime = Number(meta.regularMarketTime);
          const marketDate = Number.isFinite(marketTime) && marketTime > 0
            ? toTaipeiCompactDate(new Date(marketTime * 1000))
            : "";
          value = {
            price,
            previousClose: parsePositivePrice(meta.chartPreviousClose ?? meta.previousClose),
            open: parsePositivePrice(meta.regularMarketOpen),
            high: parsePositivePrice(meta.regularMarketDayHigh),
            low: parsePositivePrice(meta.regularMarketDayLow),
            marketState: meta.marketState || "",
            rawDate: marketDate,
            at: marketTime * 1000,
            asOf: marketDate
              ? `${compactToSlashDate(marketDate)} ${toTaipeiTime(marketTime * 1000)}`
              : "",
          };
        }
      } catch {
        value = null;
      }
      pruneYahooQuoteCache();
      yahooQuoteCache.delete(cacheKey);
      yahooQuoteCache.set(cacheKey, { value, expiresAt: Date.now() + 30 * 1000 });
      return value;
    })().finally(() => {
      yahooQuoteInFlight.delete(cacheKey);
    });
    yahooQuoteInFlight.set(cacheKey, task);
    return task;
  }

  async function fetchYahooQuote(code, exchange, expired) {
    const suffixes = exchange === "TPEx" ? ["TWO"] : exchange === "TWSE" ? ["TW"] : ["TW", "TWO"];
    for (const suffix of suffixes) {
      if (expired()) return null;
      const value = await fetchYahooQuoteForSuffix(code, suffix);
      if (value) return value;
    }
    return null;
  }

  async function getQuotes(codes, priority = 0, live = false) {
    const normalizedCodes = [...new Set(codes.map(cleanCode).filter(Boolean))];
    const priorityCount = Number.isInteger(priority) && priority > 0 ? Math.min(priority, 25, normalizedCodes.length) : 0;
    const bounded = live || priorityCount > 0;
    const cacheKey = Number(bounded) + ":" + priorityCount + ":" + normalizedCodes.join(",");
    const now = Date.now();
    if (quoteCache.value && quoteCache.key === cacheKey && quoteCache.expiresAt > now) {
      return quoteCache.value;
    }

    const reference = await getReferenceData();
    const fallbackQuotes = new Map();
    for (const code of normalizedCodes) {
      const quote = reference.byCode.get(code);
      if (quote) fallbackQuotes.set(code, quote);
    }

    let realtimeRows = [];
    let realtimeError;
    let heldRows = new Map();
    let misThrottledCodes = new Set();
    let misStaleServed = 0;
    try {
      const mis = await fetchMisQuotesBudgeted(normalizedCodes, reference, priorityCount);
      realtimeRows = mis.rows;
      realtimeError = mis.error;
      heldRows = mis.heldRows;
      misThrottledCodes = mis.throttledCodes;
      misStaleServed = mis.staleServed;
    } catch (error) {
      realtimeError = error.message;
    }

    const realtimeQuotes = new Map();
    const misRowsByCode = new Map();
    for (const row of realtimeRows) {
      const code = cleanCode(row.c);
      if (code) {
        misRowsByCode.set(code, row);
        realtimeQuotes.set(code, normalizeMisQuote(row, fallbackQuotes.get(code)));
      }
    }

    // 官方 MIS 沒給即時成交價（priceStale，price 退回昨收）的股票，改用 Yahoo 即時價補上，
    // 盤中才看得到真實現價而不是昨收。Yahoo 有 30 秒快取，並限制同時抓取數避免狂打。
    const staleCodes = normalizedCodes.filter((code) => {
      // 這一輪因 MIS 預算沒去問的代號不轉嫁給 Yahoo（那只是把被限流的風險搬到另一個上游，而且 Yahoo 慢 20 分鐘）；下一輪就會補上。
      if (misThrottledCodes.has(code)) return false;
      const q = realtimeQuotes.get(code);
      // 沿用保留成交時仍查備援：MIS 長時間缺價，Yahoo 可能已有較新的成交。
      return !q || q.priceStale || q.price === null || heldRows.has(code);
    });
    let deferredFallbacks = 0;
    if (staleCodes.length) {
      // 只限制前景輪詢各批的等待。已發出的查詢仍由共用快取接手，不能更改已提交的回應。
      let expired = false;
      let completed = 0;
      const work = mapLimit(staleCodes, 4, async (code) => {
        if (expired) return;
        const ref = fallbackQuotes.get(code);
        const y = await fetchYahooQuote(code, ref?.exchange, () => expired);
        if (expired) return;
        completed++;
        if (!y || !Number.isFinite(y.price) || y.rawDate !== toTaipeiCompactDate()) return;
        const held = heldRows.has(code);
        if (held && y.at <= misRowTime(misRowsByCode.get(code))) return;
        // 回到本輪原始 MIS 列，避免把顯示用的舊收盤或保留的成交混入 Yahoo 的當日報價。
        const row = held ? heldRows.get(code) : misRowsByCode.get(code);
        realtimeQuotes.set(code, { ...normalizeYahooQuote(y, row, ref), code });
      });
      if (bounded) {
        let timer;
        const deadline = new Promise(resolve => {
          timer = setTimeout(() => {
            expired = true;
            deferredFallbacks = staleCodes.length - completed;
            resolve();
          }, LIVE_FALLBACK_WAIT_MS);
        });
        try { await Promise.race([work, deadline]); }
        finally { clearTimeout(timer); }
      } else {
        await work;
      }
    }

    const quotes = normalizedCodes
      .map((code) => realtimeQuotes.get(code) || fallbackQuotes.get(code))
      .filter(Boolean)
      // referenceCache 是全站共享的 last-good；後續 enrichment 一律改副本，不能依呼叫順序污染快取。
      .map((quote) => ({ ...quote }));

    const companyDirectory = await getCompanyDirectory();
    const issuedShares = companyDirectory.issuedShares;
    // 除息旗標：給持股頁「即將除息」提示與到價提醒的除息日加註。
    // peek 是非阻塞 O(1)（冷啟動第一輪可能拿不到，屬設計取捨）。
    const dividendMap = peekDividendSchedule();
    const todayCompact = toTaipeiCompactDate();
    for (const quote of quotes) {
      const industry = companyDirectory.companyMeta?.get(quote.code)?.industry;
      if (industry) quote.industry = industry;
      quote.issuedShares = issuedShares.get(quote.code) ?? null;
      quote.turnoverPct = computeTurnoverPct(quote.volumeLots, quote.issuedShares);
      const upcoming = dividendMap?.get(quote.code)?.[0] || null; // 最近一筆未來除權息
      quote.dividend = upcoming
        ? {
            exDate: compactToIsoDate(upcoming.exDate),
            kind: upcoming.kind,
            cash: upcoming.cashDividend,
            stockRatio: upcoming.stockRatio,
            isToday: upcoming.exDate === todayCompact,
            daysUntil: compactDaysDiff(todayCompact, upcoming.exDate),
          }
        : null;
    }

    const body = {
      ok: quotes.length > 0,
      generatedAt: new Date().toISOString(),
      sourceKey: "official",
      sourceLabel: dataSourceLabels.official,
      error: quotes.length ? null : "官方來源查無這些代號的報價",
      requestedCodes: normalizedCodes,
      quoteCount: quotes.length,
      source: realtimeQuotes.size ? "TWSE MIS + official daily close fallback" : "Official daily close fallback",
      // 只計入 MIS 成交欄，參考價、收盤、Yahoo 與缺價另計。
      realtimeCount: quotes.filter(quote => quote.priceOrigin === "mis-z").length,
      fallbackCount: quotes.filter(quote => quote.priceOrigin !== "mis-z").length,
      realtimeError,
      referenceCounts: reference.counts,
      missingCodes: normalizedCodes.filter((code) => !quotes.some((quote) => quote.code === code)),
      warnings: unique([...(reference.warnings || []), ...(companyDirectory.warnings || []),
        ...(deferredFallbacks ? [`Yahoo 備援等待達 1.5 秒，${deferredFallbacks} 檔尚未完成，先顯示已取得的行情。`] : []),
        ...(misThrottledCodes.size ? [`即時來源限速保護中：這一輪有 ${misThrottledCodes.size} 檔沒有向證交所重新查詢（${misStaleServed} 檔沿用稍早的即時價，其餘暫顯示收盤價），下一輪補上。這是為了不被證交所限流。`] : [])]),
      dataQuality: {
        degraded: Boolean(reference.degraded || companyDirectory.degraded),
        referenceComplete: Boolean(reference.coverageComplete),
        markets: reference.markets,
        // MIS 請求預算用完：不是來源壞掉，所以不算 degraded，另外標示。
        throttled: misThrottledCodes.size > 0,
        deferredFallbacks,
      },
      notes: [
        "price, open, high, low, previousClose, volumeLots are sourced from official endpoints when available.",
        "strategy fields in the UI are still local screening logic until separate validated datasets are connected.",
      ],
      quotes,
    };

    const expiresAt = quoteExpiry(normalizedCodes, priorityCount, now);
    quoteCache = {
      key: cacheKey,
      expiresAt,
      value: body,
    };
    return body;
  }

  function brokerUnavailable(extra = {}) {
    return {
      ok: false,
      generatedAt: new Date().toISOString(),
      sourceKey: "broker",
      sourceLabel: dataSourceLabels.broker,
      source: "Broker API",
      status: "not_configured",
      configured: false,
      error: "券商 API 未設定",
      message: "尚未設定券商 API，已保留 provider 介面。",
      ...extra,
    };
  }

  async function getConfiguredBrokerQuotes(codes, auth) {
    const requestedCodes = [...new Set(codes.map(cleanCode).filter(Boolean))];
    if (!auth?.user) {
      return brokerUnavailable({
        status: "auth_required",
        error: "需要先登入",
        message: "券商資料需要登入後讀取個人 API 設定。",
        requestedCodes,
        quoteCount: 0,
        realtimeCount: 0,
        fallbackCount: 0,
        quotes: [],
      });
    }

    const { credentials, saved } = await getUserBrokerCredentials(auth.user.id);
    if (!credentials) {
      return brokerUnavailable({
        status: saved?.decryptError ? "credential_error" : "not_configured",
        error: saved?.decryptError ? "券商 API 設定無法解密，請重新設定。" : "券商 API 未設定",
        message: saved?.decryptError ? "券商設定使用的主密鑰可能已變更。" : "尚未設定富邦新一代 API。",
        requestedCodes,
        quoteCount: 0,
        realtimeCount: 0,
        fallbackCount: 0,
        quotes: [],
      });
    }

    if (!credentials.personalId || !credentials.password || !credentials.certPath || !credentials.certPassword) {
      return brokerUnavailable({
        status: "incomplete",
        configured: true,
        error: "富邦 API 設定不完整",
        message: "富邦新一代 SDK 需要身分證字號、登入密碼、憑證檔路徑與憑證密碼。",
        requestedCodes,
        quoteCount: 0,
        realtimeCount: 0,
        fallbackCount: 0,
        quotes: [],
      });
    }

    let officialReference;
    try {
      officialReference = await getQuotes(requestedCodes);
    } catch {
      officialReference = null;
    }
    const fallbackByCode = new Map((officialReference?.quotes || []).map((quote) => [quote.code, quote]));

    try {
      const stockClient = await getFubonStockClient(credentials, auth.user.id, saved?.updatedAt || "");
      const warnings = [];
      const quotes = [];
      for (const code of requestedCodes) {
        try {
          const rawQuote = await withPromiseTimeout(stockClient.intraday.quote({ symbol: code }), 8000, `${code} 富邦行情`);
          const quote = normalizeFubonQuote(rawQuote, fallbackByCode.get(code));
          if (Number.isFinite(quote.price)) quotes.push(quote);
          else warnings.push(`${code}: 券商與官方來源皆無有效價格`);
        } catch (error) {
          warnings.push(`${code}: ${error.message}`);
        }
      }
      if (!quotes.length) {
        await closeFubonClient(auth.user.id, stockClient);
        return brokerUnavailable({
          status: "broker_error",
          configured: true,
          available: false,
          error: "富邦行情讀取失敗",
          message: "富邦行情讀取失敗，前端應切回官方資料。",
          requestedCodes,
          quoteCount: 0,
          realtimeCount: 0,
          fallbackCount: 0,
          warnings,
          quotes: [],
        });
      }
      return {
        ok: true,
        generatedAt: new Date().toISOString(),
        sourceKey: "broker",
        sourceLabel: dataSourceLabels.broker,
        requestedCodes,
        quoteCount: quotes.length,
        source: "Fubon Neo market data",
        realtimeCount: quotes.filter(quote => quote.priceOrigin === "broker-last").length,
        fallbackCount: quotes.filter(quote => quote.priceOrigin !== "broker-last").length,
        warnings: unique([...(officialReference?.warnings || []), ...warnings]),
        broker: safeBrokerCredentialStatus(credentials, saved),
        notes: [
          "Fubon provider uses market-data quote endpoint only.",
          "No order, account, position, inventory, or accounting APIs are called.",
        ],
        quotes,
      };
    } catch (error) {
      return brokerUnavailable({
        status: "broker_error",
        configured: true,
        available: false,
        error: "富邦行情初始化失敗",
        message: "富邦 SDK 登入或即時行情初始化失敗，前端應切回官方資料。",
        requestedCodes,
        quoteCount: 0,
        realtimeCount: 0,
        fallbackCount: 0,
        warnings: [error.message],
        quotes: [],
      });
    }
  }

  async function getConfiguredBrokerMarketSummary(auth) {
    if (!auth?.user) {
      return brokerUnavailable({
        status: "auth_required",
        error: "需要先登入",
        message: "券商資料需要登入後讀取個人 API 設定。",
        markets: {},
      });
    }
    const { credentials, saved } = await getUserBrokerCredentials(auth.user.id);
    if (!credentials) {
      return brokerUnavailable({
        status: saved?.decryptError ? "credential_error" : "not_configured",
        error: saved?.decryptError ? "券商 API 設定無法解密，請重新設定。" : "券商 API 未設定",
        message: saved?.decryptError ? "券商設定使用的主密鑰可能已變更。" : "尚未設定富邦新一代 API。",
        markets: {},
        warnings: ["券商市場指數尚未啟用，未設定時不產生假資料。"],
      });
    }

    const official = await getMarketSummary();
    return {
      ...official,
      sourceKey: "broker",
      sourceLabel: dataSourceLabels.broker,
      source: "Fubon Neo market data + official index fallback",
      broker: safeBrokerCredentialStatus(credentials, saved),
      warnings: [
        ...(official.warnings || []),
        "第一版券商模式的市場指數先沿用官方指數 fallback，個股報價才使用富邦行情。",
      ],
    };
  }

  const dataProviders = {
    official: {
      key: "official",
      label: dataSourceLabels.official,
      configured: true,
      available: true,
      status: "ready",
      getQuotes: (codes, _auth, priority, live) => getQuotes(codes, priority, live),
      getMarkets: getMarketSummary,
    },
    broker: {
      key: "broker",
      label: dataSourceLabels.broker,
      configured: false,
      available: false,
      status: "not_configured",
      getQuotes: getConfiguredBrokerQuotes,
      getMarkets: getConfiguredBrokerMarketSummary,
    },
  };

  function getDataProvider(source) {
    return dataProviders[normalizeDataSource(source)];
  }

  return { getQuotes, getConfiguredBrokerQuotes, getDataProvider };
}
