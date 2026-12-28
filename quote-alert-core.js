// 行情與提醒判定。時間與前一筆樣本均由呼叫端提供，不持有分頁狀態。
(function (root) {
  "use strict";
  const { quoteStamp, QUOTE_TOLERANCE_MS } = root.Stock1Risk;
  const CLOCK_TOLERANCE_MS = 2000;
  const TRADE_MAX_AGE_MS = 30000;
  const CROSS_GAP_MS = 60000;

  function finiteNumberOrNull(value) {
    if (value === null || value === undefined || value === "") return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }

  function positivePriceOrNull(value) {
    const number = finiteNumberOrNull(value);
    return number !== null && number > 0 ? number : null;
  }

  function referencePrice(quote) {
    return quote?.priceOrigin === "mis-pz" || quote?.priceOrigin === "mis-oz";
  }

  function nonTradePrice(quote) {
    return Boolean(quote?.quoteMissing || (quote?.priceOrigin && !["mis-z", "broker-last"].includes(quote.priceOrigin))
      || /^Yahoo/.test(quote?.source || ""));
  }

  function eligibleSnapshot(quote, today) {
    return ["realtime", "broker-realtime"].includes(quote?.sourceKind)
      && !nonTradePrice(quote) && quote.priceStale !== true
      && positivePriceOrNull(quote.price) !== null && quoteStamp(quote.asOf)?.day === today;
  }

  // HTTP Date 精度為秒，將來回時間納入誤差。若範圍含零，保留裝置時間。
  function clockBounds(previous, header, sentAt, receivedAt) {
    const served = Date.parse(header || "");
    if (![served, sentAt, receivedAt].every(Number.isFinite) || receivedAt < sentAt) return previous;
    const low = served - receivedAt;
    const high = served + 1000 - sentAt;
    const next = previous && { low: Math.max(previous.low, low), high: Math.min(previous.high, high) };
    // 無交集表示時鐘可能剛被調整。
    return next && next.low <= next.high ? next : { low, high };
  }

  function clockOffset(bounds) {
    return bounds ? Math.min(bounds.high, Math.max(bounds.low, 0)) : 0;
  }

  function timeIssue(ms, now, maxAge = QUOTE_TOLERANCE_MS) {
    if (!Number.isFinite(ms) || !Number.isFinite(now)) return "unknown";
    return ms > now + CLOCK_TOLERANCE_MS ? "ahead" : now - ms > maxAge ? "late" : "";
  }

  function quoteIssue(stamp, now) {
    return stamp?.timed ? timeIssue(stamp.ms, now) : "unknown";
  }

  // 重疊的請求、伺服器重啟或備援來源都可能送來較舊的報價。只比較同一種來源，使用者切換來源時照常更新。
  function olderQuote(stock, quote, now) {
    if (positivePriceOrNull(stock.price) === null || positivePriceOrNull(quote.price) === null) return false;
    const prior = quoteStamp(stock.asOf);
    const next = quoteStamp(quote.asOf);
    if (!prior?.timed || !next || quoteIssue(prior, now) === "ahead") return false;
    if (quote.sourceKind === "daily-close") return stock.sourceKind === "realtime" && next.day < prior.day;
    return quote.sourceKind === stock.sourceKind && ["realtime", "broker-realtime"].includes(quote.sourceKind)
      && next.timed && next.ms < prior.ms;
  }

  // sample 為 null 時清除穿越基準。重複或倒序的同來源封包則保留原樣本。
  function evaluateAlert({ alert, stock, prior, now, selectedSource, trade = false }) {
    const price = positivePriceOrNull(stock?.price);
    const stamp = quoteStamp(stock?.asOf);
    const created = Date.parse(alert.createdAt);
    if (price === null || stock.priceStale || (!trade && nonTradePrice(stock))
      || quoteIssue(stamp, now) || !Number.isFinite(created) || stamp.ms < created) {
      return { sample: null, record: null };
    }
    const down = alert.op === "<=";
    const hit = down ? price <= alert.price : price >= alert.price;
    const source = stock.priceOrigin || stock.sourceKind || "unknown";
    // 容許的時鐘誤差內，報價可能略晚於 now。伺服器不收觸發早於報價的紀錄。
    const detail = { triggeredAt: new Date(Math.max(now, stamp.ms)).toISOString(), price, quotedAt: new Date(stamp.ms).toISOString(), source };
    if (!alert.cross) return { sample: null, record: hit ? detail : null };

    const key = JSON.stringify([alert.createdAt, alert.code, alert.op, alert.price, stamp.day, source, stock.source, selectedSource]);
    if (prior?.key === key && stamp.ms <= prior.ms) return { sample: prior, record: null };
    const sample = { key, ms: stamp.ms, price, observed: now };
    if (!hit || prior?.key !== key || now - prior.observed > CROSS_GAP_MS || stamp.ms - prior.ms > CROSS_GAP_MS
      || now - prior.ms > QUOTE_TOLERANCE_MS || (down ? prior.price <= alert.price : prior.price >= alert.price)) {
      return { sample, record: null };
    }
    return { sample: null, record: { ...detail, fromPrice: prior.price, fromQuotedAt: new Date(prior.ms).toISOString() } };
  }

  root.Stock1Quotes = Object.freeze({
    CLOCK_TOLERANCE_MS, TRADE_MAX_AGE_MS, finiteNumberOrNull, positivePriceOrNull,
    referencePrice, nonTradePrice, eligibleSnapshot, clockBounds, clockOffset,
    timeIssue, quoteIssue, olderQuote, evaluateAlert
  });
})(globalThis);
