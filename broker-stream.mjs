// 單一帳號的一條只讀訂閱。瀏覽器只收到白名單欄位，不轉傳 SDK 訊息或錯誤。
import { toTaipeiCompactDate } from "./date-utils.mjs";

function parseTrade(message, code) {
  if (message?.event !== "data" || message.channel !== "trades") return null;
  const d = message.data;
  if (!d || d.symbol !== code || d.isTrial || d.isDelayedOpen || d.isDelayedClose || d.intradayOddLot
      || !Number.isFinite(d.price) || d.price <= 0 || !Number.isFinite(d.size) || d.size <= 0
      || !Number.isSafeInteger(d.time) || !Number.isSafeInteger(d.serial) || d.serial < 0) return null;
  return { kind: "trade", code, price: d.price, size: d.size, time: d.time, serial: d.serial };
}

// 合格回空字串。ahead／late 通常是主機時鐘或連線延遲，另一個交易日則單純不採用。
function tradeTimeIssue(tick, now) {
  const ms = Math.floor(tick.time / 1000);
  if (toTaipeiCompactDate(ms) !== toTaipeiCompactDate(now)) return "other-day";
  return ms > now + 2000 ? "ahead" : now - ms > 30000 ? "late" : "";
}

export function tradeTick(message, code, now = Date.now()) {
  const tick = parseTrade(message, code);
  return tick && !tradeTimeIssue(tick, now) ? tick : null;
}

export function streamTrades({ socket, code, codes = [code], response, valid, release }) {
  let stopped = false;
  const states = new Map(codes.map(symbol => [symbol, { ready: false, last: null, rejected: "" }]));
  let confirmed = 0;
  let lastContact = Date.now();
  const deadline = setTimeout(() => {
    if (!confirmed) return stop();
    for (const [symbol, state] of states) {
      if (!state.ready) send({ kind: "unconfirmed", code: symbol });
    }
  }, 12000);
  const heartbeat = setInterval(() => {
    if (!valid() || Date.now() - lastContact > 70000) return stop();
    if (confirmed) send({ kind: "heartbeat" });
  }, 10000);

  function stop() {
    if (stopped) return;
    stopped = true;
    clearInterval(heartbeat);
    clearTimeout(deadline);
    socket.off("message", receive);
    socket.off("disconnect", stop);
    // SDK 關閉尚在握手的 socket 時仍可能非同步發出 error。
    socket.off("error", stop);
    socket.on("error", ignoreClosedSocket);
    try { socket.disconnect(); } catch { /* 已斷線 */ }
    release();
    if (!response.destroyed && !response.writableEnded) response.end();
  }

  function send(value) {
    if (stopped || response.destroyed || !valid()) return stop();
    if (!response.write("data: " + JSON.stringify(value) + "\n\n")) stop();
  }

  function receive(raw) {
    if (stopped) return;
    let message;
    try { message = JSON.parse(raw); } catch { return stop(); }
    if (!message || message.event === "error" || !valid()) return stop();
    lastContact = Date.now();
    if (message.event === "subscribed") {
      const items = Array.isArray(message.data) ? message.data : [message.data];
      for (const item of items) {
        const state = states.get(item?.symbol);
        if (!state || state.ready || item.channel !== "trades") continue;
        state.ready = true;
        if (++confirmed === states.size) clearTimeout(deadline);
        send({ kind: "ready", code: item.symbol });
      }
      return;
    }
    const symbol = message.data?.symbol;
    const state = states.get(symbol);
    if (!state?.ready) return;
    const tick = parseTrade(message, symbol);
    const last = state.last;
    if (!tick || (last && (tick.time < last.time || tick.serial <= last.serial))) return;
    const issue = tradeTimeIssue(tick, lastContact);
    if (issue) {
      if (issue !== "other-day" && issue !== state.rejected) {
        state.rejected = issue;
        send({ kind: "rejected", code: symbol, reason: issue });
      }
      return;
    }
    state.rejected = "";
    state.last = tick;
    send({ ...tick, receivedAt: lastContact });
  }

  response.once("close", stop);
  response.once("error", stop);
  socket.on("message", receive);
  socket.on("error", stop);
  socket.on("disconnect", stop);
  async function connect() {
    await socket.connect();
    if (stopped || !valid()) return stop();
    await socket.subscribe(codes.length === 1 ? { channel: "trades", symbol: codes[0] } : { channel: "trades", symbols: codes });
  }
  void connect().catch(stop);
  return stop;
}

function ignoreClosedSocket() {}
