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

  // 這些原因與 evaluateAlert 共用，單獨用於說明為何無法判定。
  function alertInputIssue(alert, stock, now, trade = false, stamp = quoteStamp(stock?.asOf)) {
    if (positivePriceOrNull(stock?.price) === null || (!trade && stock.quoteMissing)) return "本輪缺價";
    if (stock.priceStale) return "收盤或過期價格";
    if (!trade && nonTradePrice(stock)) return referencePrice(stock) ? "參考價" : "備援或非成交價";
    const issue = quoteIssue(stamp, now);
    if (issue) return { unknown: "成交時間不明", ahead: "成交時間超前", late: "報價超過 2 分鐘" }[issue];
    const created = Date.parse(alert.createdAt);
    if (!Number.isFinite(created)) return "啟用時間不明";
    return stamp.ms < created ? "成交早於提醒啟用" : "";
  }

  // 監看提示門檻與觸發規則分開。只保存最近的判定及最近一次盤中缺口。
  const sameDay = (a, b) => Math.floor((a + 28800000) / 86400000) === Math.floor((b + 28800000) / 86400000);
  function checkDeadline(last) {
    return Math.min(last.at + (last.background ? 90000 : 30000),
      last.quoted + (last.source === "stream" ? TRADE_MAX_AGE_MS : QUOTE_TOLERANCE_MS));
  }

  function monitorGap(previous, now, open) {
    if (!open) return null;
    const last = previous?.last;
    const gap = previous?.gap && sameDay(previous.gap.start, now) ? previous.gap : null;
    if (!gap?.pending && last?.open && last.source !== "broker" && sameDay(last.at, now) && now > checkDeadline(last)) {
      return { start: checkDeadline(last), pending: true, reason: "未及時取得可判定資料" };
    }
    return gap;
  }

  function observeMonitor(previous, { now, open, reason = "", source, quoted, background = false }) {
    const last = previous?.last;
    let gap = monitorGap(previous, now, open);
    if (reason) {
      if (open && !gap?.pending) gap = { start: now, pending: true, reason };
      return { last, gap, reason, issueAt: now };
    }
    if (gap?.pending) gap = open && now >= gap.start ? { ...gap, pending: false, end: now } : null;
    return { last: { at: now, quoted, source, open, background }, gap, reason: "" };
  }

  function monitorStatus(entry, { now, open, offline, source, cross, sampled }) {
    const last = entry?.last;
    if (!open) return { tone: "idle", label: "非盤中" };
    if (offline) return { tone: "risk", label: "裝置離線" };
    if (entry?.reason && sameDay(entry.issueAt, now)) return { tone: "risk", label: entry.reason };
    if (source === "broker") return { tone: "risk", label: "券商快照僅手動更新" };
    if (!last?.open || last.source !== source || !sameDay(last.at, now)) {
      return { tone: "wait", label: source === "stream" ? "等待首筆逐筆成交" : "等待有效報價" };
    }
    if (now < last.at - CLOCK_TOLERANCE_MS || last.quoted > now + CLOCK_TOLERANCE_MS) {
      return { tone: "risk", label: "時鐘異常" };
    }
    if (source === "stream" && now - last.quoted > TRADE_MAX_AGE_MS) return { tone: "risk", label: "逐筆逾 30 秒無新成交" };
    if (now - last.quoted > QUOTE_TOLERANCE_MS) return { tone: "risk", label: "報價超過 2 分鐘" };
    if (now > checkDeadline(last)) return { tone: "risk", label: "判定中斷" };
    if (cross && (!sampled || now - last.quoted > CROSS_GAP_MS)) return { tone: "wait", label: "等待穿越重新取樣" };
    return { tone: "ok", label: "監看中" };
  }

  // sample 為 null 時清除穿越基準。重複或倒序的同來源封包則保留原樣本。
  function evaluateAlert({ alert, stock, prior, now, selectedSource, trade = false }) {
    const price = positivePriceOrNull(stock?.price);
    const stamp = quoteStamp(stock?.asOf);
    if (alertInputIssue(alert, stock, now, trade, stamp)) {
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
    timeIssue, quoteIssue, olderQuote, evaluateAlert, alertInputIssue, observeMonitor, monitorGap, monitorStatus
  });
})(globalThis);
