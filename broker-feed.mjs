import { streamTrades } from "./broker-stream.mjs";
import { SECURITY_CODE_PATTERN } from "./quote-quality.mjs";

export function createBrokerFeed({ readyClient, sessionActive, requestPublicOrigin, jsonResponse, clock = () => Date.now() }) {
  // 僅接受本站 EventSource，且必須先用本人帳號成功取得券商快照。
  return function apiBrokerStream({ request, requestUrl, response, auth }) {
    const origin = request.headers.origin;
    const site = request.headers["sec-fetch-site"];
    const codes = requestUrl.searchParams.getAll("code");
    const reject = (status, error) => jsonResponse(response, status, { ok: false, error });
    if (request.headers.accept !== "text/event-stream" || (site && site !== "same-origin")
        || (origin && origin !== requestPublicOrigin(request))) return reject(403, "僅限本站行情串流");
    if (!codes.length || codes.length > 8 || new Set(codes).size !== codes.length || codes.some(code => !SECURITY_CODE_PATTERN.test(code))) return reject(400, "股票代號格式錯誤");
    const id = auth.user.id;
    const cached = readyClient(id);
    const valid = () => Boolean(cached && cached === readyClient(id) && sessionActive(id, auth.session.id, clock()));
    if (!valid()) return reject(409, "請先重新整理券商行情");
    if (cached.stopStream || clock() < cached.nextStreamAt) return reject(429, "已有串流或連線過於頻繁");
    cached.nextStreamAt = clock() + 5000;
    let socket;
    try {
      // SDK 會保留舊 socket 的事件與驗證狀態，重訂時取得獨立 client。
      if (cached.streamUsed) {
        cached.sdk.initRealtime();
        cached.stockClient = cached.sdk.marketdata.restClient.stock;
      }
      socket = cached.sdk.marketdata.webSocketClient.stock;
      cached.streamUsed = true;
    } catch { return reject(503, "券商暫時無法連線"); }
    response.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "private, no-store, no-transform",
      "X-Accel-Buffering": "no",
    });
    response.flushHeaders();
    cached.streamSession = auth.session.id;
    cached.stopStream = streamTrades({ socket, codes, response, valid,
      release: () => { cached.stopStream = null; cached.streamSession = null; },
    });
  };
}
