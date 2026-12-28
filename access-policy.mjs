// REQUIRE_LOGIN=on：公網上的免登入端點等於幫任何人放大對上游（證交所／櫃買）的請求，也會把訊號與
// 成績單攤給所有人看；未登入一律 401（帶 requireLogin 讓前端直接開登入閘、不再發其他請求）。
export async function authorizeRoute(mode, requireLoginMode, resolveAuth) {
  if (mode === "open" || (mode === "none" && !requireLoginMode)) return { auth: null };
  if (!["none", "optional", "user", "admin"].includes(mode)) {
    throw new Error("Unknown route authorization mode");
  }
  const auth = await resolveAuth();
  if (!auth.user && requireLoginMode) {
    return { status: 401, body: { ok: false, error: "這個站台需要先登入", code: "AUTH_REQUIRED", requireLogin: true } };
  }
  if (!auth.user && (mode === "user" || mode === "admin")) {
    return { status: 401, body: { ok: false, error: "需要先登入", code: "AUTH_REQUIRED" } };
  }
  if (mode === "admin" && auth.user.role !== "admin") {
    return { status: 403, body: { ok: false, error: "需要管理者權限" } };
  }
  return { auth };
}

export function canManageNote(viewer, userId) {
  return Boolean(viewer) && (userId === viewer.id || viewer.role === "admin");
}

// 請求可能在讀 body、查官方資料或 transaction queue 中等待很久；正式 mutation 前
// 必須用最新 DB 重驗 session、有效期、帳號與角色，不能信任入口時保存的 auth 物件。
export function requireCurrentMutationAuth(db, auth, { admin = false } = {}) {
  const sessionId = String(auth?.session?.id || "");
  const expectedUserId = String(auth?.user?.id || "");
  const now = Date.now();
  const session = (Array.isArray(db.sessions) ? db.sessions : []).find((item) => (
    item.id === sessionId
    && item.userId === expectedUserId
    && new Date(item.expiresAt).getTime() > now
  ));
  const user = session && (Array.isArray(db.users) ? db.users : []).find((item) => item.id === session.userId);
  if (!session || !user) {
    throw Object.assign(new Error("登入狀態已失效，請重新登入"), { status: 401, code: "AUTH_REQUIRED" });
  }
  if (admin && user.role !== "admin") {
    throw Object.assign(new Error("需要管理者權限"), { status: 403, code: "ADMIN_REQUIRED" });
  }
  return { user, session };
}
