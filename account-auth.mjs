import { bumpSharedRev } from "./data-revisions.mjs";
import { portableError } from "./personal-backup.mjs";
import { pbkdf2Sync, randomBytes, timingSafeEqual } from "node:crypto";
import { requireCurrentMutationAuth } from "./access-policy.mjs";

const passwordIterations = 210000;
// 空 DB 第一次啟動時自動種下去的密碼。README 明文寫著它，而 repo 是公開的。
export const SEEDED_ADMIN_PASSWORD = "admin1234";
// `usingDefaultAdminPassword` 回答的是「**這個行程**的環境變數設定安不安全」，
// 那是 validateStartupSecurity 的 fail-closed 判準，不能動。
// 但「**這個帳號現在的密碼**是不是系統種的那一組」是另一個問題，答案只存在於 DB 裡。
// 兩件事原本被混成同一個布林值，造成畫面上那顆「預設密碼」警示燈永遠說錯話：
//   在 UI 改完密碼 → 燈還是說「仍是預設密碼」（env 沒變）
//   在既有 DB 上設 ADMIN_PASSWORD → 燈變綠，但種 admin 只在空 DB 生效，hash 根本沒換
// 所以改用 user.passwordSource 這個持久化欄位回答第二個問題。
export const PASSWORD_SOURCE_SEEDED = "seed-default";
export const PASSWORD_SOURCE_USER = "user-set";
// 標記看密碼本身，不看是誰設的：手動設回 README 公開的那一組，風險和系統種的一樣。
export function passwordSourceOf(password) {
  return password === SEEDED_ADMIN_PASSWORD ? PASSWORD_SOURCE_SEEDED : PASSWORD_SOURCE_USER;
}
export function usesSeededPassword(user) {
  return user?.passwordSource === PASSWORD_SOURCE_SEEDED;
}

export function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  const hash = pbkdf2Sync(String(password), salt, passwordIterations, 32, "sha256").toString("hex");
  return `pbkdf2$${passwordIterations}$${salt}$${hash}`;
}

export function verifyPassword(password, storedHash) {
  const [version, iterationsText, salt, expected] = String(storedHash || "").split("$");
  if (version !== "pbkdf2" || !salt || !expected) return false;
  const iterations = Number(iterationsText);
  if (!Number.isFinite(iterations) || iterations < 100000) return false;
  const actual = pbkdf2Sync(String(password), salt, iterations, 32, "sha256").toString("hex");
  const actualBuffer = Buffer.from(actual, "hex");
  const expectedBuffer = Buffer.from(expected, "hex");
  if (actualBuffer.length !== expectedBuffer.length) return false;
  return timingSafeEqual(actualBuffer, expectedBuffer);
}

export function sanitizeUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName || user.username,
    role: user.role || "user",
  };
}

const USERNAME_PATTERN = /^[a-zA-Z0-9_.-]{3,32}$/;
// 有效格式但不存在的帳號仍跑相同 PBKDF2 成本，降低由回應時間枚舉帳號的可能。
const LOGIN_DUMMY_PASSWORD_HASH = "pbkdf2$210000$9f4a0b16c3d2e1785a6b7c8d9e0f1234$d8cb59449180229ce643dbfa695193d724691239c48204c4ba3356f498fe3ebe";

export function isValidUsername(value) {
  return typeof value === "string" && USERNAME_PATTERN.test(value);
}

export function createAccountService({
  loadDb, commitDbMutation, createSession, defaultWatchListPayload, limits,
}) {
  const { isLoginBlocked, recordLoginFailure, isAddressBlocked, recordAddressFailure, clearAccountFailures } = limits;

  function reauthenticateRestore(auth, input, clientAddress) {
    const usernameLower = auth.user.username.toLowerCase();
    if (isLoginBlocked(usernameLower) || isAddressBlocked(clientAddress)) {
      throw portableError("REAUTH_RATE_LIMITED", "密碼嘗試次數過多，請稍後再試", 429);
    }
    if (!verifyPassword(String(input?.currentPassword || ""), auth.user.passwordHash)) {
      recordLoginFailure(usernameLower);
      recordAddressFailure(clientAddress);
      throw portableError("REAUTH_FAILED", "目前密碼不正確", 403);
    }
    clearAccountFailures(usernameLower);
  }

  function recheckRestorePassword(currentUser, input) {
    if (!verifyPassword(String(input?.currentPassword || ""), currentUser.passwordHash)) {
      recordLoginFailure(currentUser.username.toLowerCase());
      throw portableError("REAUTH_FAILED", "目前密碼已變更，請重新輸入並再次預覽", 403);
    }
  }

  async function login(input, clientAddress) {
    const username = String(input.username || "").trim();
    const password = String(input.password || "");
    if (!isValidUsername(username)) {
      throw Object.assign(new Error("帳號或密碼錯誤"), { status: 401 });
    }
    const usernameLower = username.toLowerCase();
    if (isAddressBlocked(clientAddress)) {
      throw Object.assign(new Error("這個來源短時間內登入失敗太多次，已暫時鎖定，請 15 分鐘後再試。"), { status: 429 });
    }
    if (isLoginBlocked(usernameLower)) {
      throw Object.assign(new Error("嘗試次數過多，這個帳號已暫時鎖定，請 15 分鐘後再試。"), { status: 429 });
    }
    const db = await loadDb();
    const user = db.users.find((item) => item.username.toLowerCase() === usernameLower);
    const passwordMatches = verifyPassword(password, user?.passwordHash || LOGIN_DUMMY_PASSWORD_HASH);
    if (!user || !passwordMatches) {
      recordLoginFailure(usernameLower);
      recordAddressFailure(clientAddress);
      throw Object.assign(new Error("帳號或密碼錯誤"), { status: 401 });
    }
    const verifiedPasswordHash = user.passwordHash;
    clearAccountFailures(usernameLower);
    return commitDbMutation((currentDb) => {
      const currentUser = currentDb.users.find((item) => item.id === user.id);
      if (!currentUser || currentUser.passwordHash !== verifiedPasswordHash) {
        throw Object.assign(new Error("帳號或密碼錯誤"), { status: 401 });
      }
      const { token } = createSession(currentDb, currentUser.id);
      return { token, user: currentUser };
    });
  }

  async function changePassword(auth, input, clientAddress) {
    const currentPassword = String(input.currentPassword || "");
    const newPassword = String(input.newPassword || "");
    // 「猜目前密碼」和登入是同一件事：拿到 cookie 的人不能在這裡無限次線上猜。
    // 與登入、個人資料復原共用同一組 15 分鐘計次。
    const usernameLower = auth.user.username.toLowerCase();
    if (isLoginBlocked(usernameLower) || isAddressBlocked(clientAddress)) {
      throw Object.assign(new Error("密碼嘗試次數過多，請 15 分鐘後再試。"), { status: 429 });
    }
    if (!verifyPassword(currentPassword, auth.user.passwordHash)) {
      recordLoginFailure(usernameLower);
      recordAddressFailure(clientAddress);
      throw Object.assign(new Error("目前密碼不正確"), { status: 400 });
    }
    if (newPassword.length < 8) {
      throw Object.assign(new Error("新密碼至少需要 8 個字。"), { status: 400 });
    }
    await commitDbMutation((db) => {
      const { user, session } = requireCurrentMutationAuth(db, auth);
      if (!verifyPassword(currentPassword, user.passwordHash)) {
        recordLoginFailure(usernameLower);
        recordAddressFailure(clientAddress);
        throw new Error("目前密碼不正確");
      }
      user.passwordHash = hashPassword(newPassword);
      user.passwordSource = passwordSourceOf(newPassword);
      user.updatedAt = new Date().toISOString();
      // 換密碼後把這個人其他裝置的 session 全登出，只留目前操作中的這個。
      db.sessions = db.sessions.filter((s) => s.userId !== user.id || s.id === session.id);
    });
    clearAccountFailures(usernameLower);
  }

  async function createUser(auth, input) {
    const username = String(input.username || "").trim();
    const password = String(input.password || "");
    // 顯示名會被複製進每則共享備註的 userName，設上限免得一個帳號把 DB 撐大。
    const displayName = String(input.displayName || username).trim().slice(0, 64);
    const role = input.role === "admin" ? "admin" : "user";
    if (!isValidUsername(username)) {
      throw new Error("帳號需為 3-32 個英數字、底線、句點或連字號。");
    }
    if (password.length < 8) {
      throw new Error("密碼至少需要 8 個字。");
    }
    return commitDbMutation((currentDb) => {
      requireCurrentMutationAuth(currentDb, auth, { admin: true });
      if (currentDb.users.some((item) => item.username.toLowerCase() === username.toLowerCase())) {
        throw new Error("帳號已存在。");
      }
      const now = new Date().toISOString();
      const created = {
        id: `u_${randomBytes(8).toString("hex")}`,
        username,
        displayName,
        role,
        passwordHash: hashPassword(password),
        passwordSource: passwordSourceOf(password),
        createdAt: now,
        updatedAt: now,
      };
      currentDb.users.push(created);
      currentDb.watchLists ||= {};
      currentDb.watchLists[created.id] = defaultWatchListPayload();
      return created;
    });
  }

  async function resetPassword(auth, input) {
    const targetId = String(input.id || "");
    const password = String(input.password || "");
    if (password.length < 8) {
      throw new Error("密碼至少需要 8 個字。");
    }
    const target = await commitDbMutation((currentDb) => {
      requireCurrentMutationAuth(currentDb, auth, { admin: true });
      const currentTarget = currentDb.users.find((item) => item.id === targetId);
      if (!currentTarget) {
        throw Object.assign(new Error("找不到這個帳號"), { status: 404 });
      }
      currentTarget.passwordHash = hashPassword(password);
      currentTarget.passwordSource = passwordSourceOf(password);
      currentTarget.updatedAt = new Date().toISOString();
      // 重設後強制該帳號所有裝置重新登入。
      currentDb.sessions = currentDb.sessions.filter((s) => s.userId !== currentTarget.id);
      return currentTarget;
    });
    clearAccountFailures(target.username.toLowerCase());
    return target;
  }

  async function deleteUser(auth, id) {
    const result = await commitDbMutation((currentDb) => {
      const { user: currentAdmin } = requireCurrentMutationAuth(currentDb, auth, { admin: true });
      const target = currentDb.users.find((item) => item.id === id);
      if (!target) throw Object.assign(new Error("找不到這個帳號"), { status: 404 });
      if (target.id === currentAdmin.id) throw new Error("不能刪除自己正在使用的帳號。");
      if (target.role === "admin" && currentDb.users.filter((u) => u.role === "admin").length <= 1) {
        throw new Error("至少要保留一個管理者帳號。");
      }
      currentDb.users = currentDb.users.filter((u) => u.id !== id);
      currentDb.sessions = currentDb.sessions.filter((s) => s.userId !== id);
      if (currentDb.watchLists) delete currentDb.watchLists[id];
      if (currentDb.priceAlerts) delete currentDb.priceAlerts[id];
      if (currentDb.trades) delete currentDb.trades[id];
      if (currentDb.tradePlans) delete currentDb.tradePlans[id];
      if (currentDb.brokerCredentials) delete currentDb.brokerCredentials[id];
      if (currentDb.dataRevs) delete currentDb.dataRevs[id];
      let removedStockNotes = false;
      if (currentDb.stockNotes) {
        for (const code of Object.keys(currentDb.stockNotes)) {
          const beforeCount = (currentDb.stockNotes[code] || []).length;
          currentDb.stockNotes[code] = (currentDb.stockNotes[code] || []).filter((note) => note.userId !== id);
          if (currentDb.stockNotes[code].length !== beforeCount) removedStockNotes = true;
          if (!currentDb.stockNotes[code].length) delete currentDb.stockNotes[code];
        }
      }
      if (removedStockNotes) bumpSharedRev(currentDb, "stockNotes");
      return { username: target.username, users: currentDb.users.map(sanitizeUser) };
    });
    clearAccountFailures(result.username.toLowerCase());
    return result;
  }

  return { login, changePassword, createUser, resetPassword, deleteUser, reauthenticateRestore, recheckRestorePassword };
}
