// 單一帳號的一條只讀訂閱。瀏覽器只收到白名單欄位，不轉傳 SDK 訊息或錯誤。
import { toTaipeiCompactDate } from "./date-utils.mjs";

export function tradeTick(message, code, now = Date.now()) {
  if (message?.event !== "data" || message.channel !== "trades") return null;
  const d = message.data;
  if (!d || d.symbol !== code || d.isTrial || d.isDelayedOpen || d.isDelayedClose || d.intradayOddLot
      || !Number.isFinite(d.price) || d.price <= 0 || !Number.isFinite(d.size) || d.size <= 0
      || !Number.isSafeInteger(d.time) || !Number.isSafeInteger(d.serial) || d.serial < 0) return null;
  const ms = Math.floor(d.time / 1000);
  if (ms > now + 2000 || now - ms > 30000 || toTaipeiCompactDate(ms) !== toTaipeiCompactDate(now)) return null;
  return { kind: "trade", code, price: d.price, size: d.size, time: d.time, serial: d.serial };
}

export function streamTrades({ socket, code, response, valid, release }) {
  let stopped = false;
  let ready = false;
  let last = null;
  let lastContact = Date.now();
  const deadline = setTimeout(stop, 12000);
  const heartbeat = setInterval(() => {
    if (!valid() || Date.now() - lastContact > 70000) return stop();
    if (ready) send({ kind: "heartbeat" });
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
      if (!items.some(item => item?.symbol === code && item.channel === "trades")) return;
      clearTimeout(deadline);
      ready = true;
      send({ kind: "ready", code });
      return;
    }
    if (!ready) return;
    const tick = tradeTick(message, code);
    if (!tick || (last && (tick.time < last.time || tick.serial <= last.serial))) return;
    last = tick;
    send(tick);
  }

  response.once("close", stop);
  response.once("error", stop);
  socket.on("message", receive);
  socket.on("error", stop);
  socket.on("disconnect", stop);
  async function connect() {
    await socket.connect();
    if (stopped || !valid()) return stop();
    await socket.subscribe({ channel: "trades", symbol: code });
  }
  void connect().catch(stop);
  return stop;
}

function ignoreClosedSocket() {}
