import { createHash, randomBytes } from "node:crypto";

export const MAX_SESSIONS_PER_USER = 10;

export function hashToken(token) {
  return createHash("sha256").update(token).digest("hex");
}

export function parseCookies(cookieHeader = "") {
  return String(cookieHeader)
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean)
    .reduce((cookies, part) => {
      const index = part.indexOf("=");
      if (index === -1) return cookies;
      // decodeURIComponent 對「裸 %」會丟 URIError（例如值裡有 "100%" 或 "50%off"）。
      // 這個函式被 getAuthContext 在**每一支 API 之前**呼叫，所以一個解不開的 cookie
      // 會讓整個 /api/* 回 500 URI malformed：畫面每一格「載入失敗」，
      // 而且自選股與交易紀錄的 PUT 也全部失敗、資料存不進去。
      //
      // 更麻煩的是 cookie 綁 host 不綁 port——同一台機器上**任何其他 localhost 專案**
      // 寫過一次這種 cookie 就會波及這裡，與本專案的 sid 完全無關，使用者不可能查得出原因。
      //
      // 解不開的那一筆直接跳過（等同「沒有這個 cookie」）：最壞情況是視同未登入，
      // 遠好過整個 API 掛掉。其餘 cookie 照常解析，不會被一顆壞的拖累。
      try {
        cookies[decodeURIComponent(part.slice(0, index))] = decodeURIComponent(part.slice(index + 1));
      } catch {
        // 忽略這一筆
      }
      return cookies;
    }, {});
}

function serializeCookie(name, value, options = {}) {
  const parts = [`${encodeURIComponent(name)}=${encodeURIComponent(value)}`];
  parts.push(`Path=${options.path || "/"}`);
  parts.push(`SameSite=${options.sameSite || "Lax"}`);
  if (options.httpOnly !== false) parts.push("HttpOnly");
  if (options.secure) parts.push("Secure");
  if (options.maxAge !== undefined) parts.push(`Max-Age=${Math.max(0, Math.floor(options.maxAge))}`);
  return parts.join("; ");
}

function pruneSessionsForLogin(db, userId, nowTime = Date.now()) {
  const active = (Array.isArray(db.sessions) ? db.sessions : [])
    .filter((session) => new Date(session?.expiresAt).getTime() > nowTime);
  const sameUser = active
    .filter((session) => session.userId === userId)
    .sort((a, b) => {
      const aTime = new Date(a.createdAt).getTime();
      const bTime = new Date(b.createdAt).getTime();
      return (Number.isFinite(aTime) ? aTime : 0) - (Number.isFinite(bTime) ? bTime : 0);
    });
  const keepExisting = new Set(sameUser.slice(-(MAX_SESSIONS_PER_USER - 1)));
  db.sessions = active.filter((session) => session.userId !== userId || keepExisting.has(session));
}


export function createSessionService({
  loadDb, commitDbMutation, skipDbMutation, sessionMaxAgeMs, isSecureRequest, clock = () => Date.now(),
}) {
  async function getAuthContext(request) {
    const cookies = parseCookies(request.headers.cookie);
    const token = cookies.sid;
    if (!token) return { user: null, session: null };
    const db = await loadDb();
    const tokenHash = hashToken(token);
    const nowTime = clock();
    const session = db.sessions.find(
      (item) => item.tokenHash === tokenHash && new Date(item.expiresAt).getTime() > nowTime
    );
    if (!session) return { user: null, session: null };
    const user = db.users.find((item) => item.id === session.userId);
    return { user: user || null, session: user ? session : null };
  }

  function createSession(db, userId) {
    const token = randomBytes(32).toString("base64url");
    const now = new Date(clock());
    // 不等重啟才整理：每次成功登入都清全域過期項，並只保留同帳號最新的有效 session。
    pruneSessionsForLogin(db, userId, now.getTime());
    const session = {
      id: `s_${randomBytes(8).toString("hex")}`,
      userId,
      tokenHash: hashToken(token),
      createdAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + sessionMaxAgeMs).toISOString(),
    };
    db.sessions.push(session);
    return { token, session };
  }

  function setSessionCookie(response, request, token, maxAgeMs = sessionMaxAgeMs) {
    response.setHeader(
      "Set-Cookie",
      serializeCookie("sid", token, {
        maxAge: maxAgeMs / 1000,
        secure: isSecureRequest(request),
      })
    );
  }

  function clearSessionCookie(response, request) {
    response.setHeader(
      "Set-Cookie",
      serializeCookie("sid", "", {
        maxAge: 0,
        secure: isSecureRequest(request),
      })
    );
  }

  async function revokeSession(auth) {
    await commitDbMutation((db) => {
      const sessions = db.sessions.filter((session) => session.id !== auth.session.id);
      if (sessions.length === db.sessions.length) return skipDbMutation();
      db.sessions = sessions;
      return undefined;
    });
  }

  return { getAuthContext, createSession, setSessionCookie, clearSessionCookie, revokeSession };
}
