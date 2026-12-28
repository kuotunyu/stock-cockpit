// 登入防爆破：同帳號 15 分鐘內失敗 10 次先擋下（429）。
// 記憶體版、重啟歸零；容量有上限並以 Map 插入順序維護 LRU，避免陌生帳號洪水吃光記憶體。
// 兩層限流：同帳號 15 分鐘 10 次（防對單一帳號猜密碼），同來源 15 分鐘 50 次（防同一台機器
// 換帳號輪流猜）。兩個 store 同一套實作。
// 同帳號的鎖定不分來源：任何連得到的裝置都能用 10 次錯誤暫時鎖住某個帳號，同來源 50 次擋不住這件事。
// 鎖定期間那個帳號不能登入、改密碼或復原個人資料；已登入的 session 照常可用，重啟伺服器會歸零。
export const LOGIN_FAIL_LIMIT = 10;
export const ADDRESS_FAIL_LIMIT = 50;
export const LOGIN_FAIL_WINDOW_MS = 15 * 60 * 1000;
export const LOGIN_FAILURE_MAX_ENTRIES = 2048;

export function createLoginLimits() {
  const loginFailures = new Map(); // usernameLower → { count, firstAt }
  const addressFailures = new Map(); // clientAddress → { count, firstAt }

  function pruneFailureStore(store, now = Date.now()) {
    for (const [key, entry] of store) {
      if (now - entry.firstAt > LOGIN_FAIL_WINDOW_MS) store.delete(key);
    }
    while (store.size > LOGIN_FAILURE_MAX_ENTRIES) {
      const oldestKey = store.keys().next().value;
      if (oldestKey === undefined) break;
      store.delete(oldestKey);
    }
  }

  function isBlockedIn(store, key, limit, now = Date.now()) {
    pruneFailureStore(store, now);
    const entry = store.get(key);
    if (!entry) return false;
    // 讀取也算近期使用，避免容量滿時先淘汰正在被防護的鍵。
    store.delete(key);
    store.set(key, entry);
    return entry.count >= limit;
  }

  function recordFailureIn(store, key, now = Date.now()) {
    pruneFailureStore(store, now);
    const entry = store.get(key);
    store.delete(key);
    store.set(key, entry
      ? { count: entry.count + 1, firstAt: entry.firstAt }
      : { count: 1, firstAt: now });
    pruneFailureStore(store, now);
  }

  function pruneLoginFailures(now = Date.now()) {
    pruneFailureStore(loginFailures, now);
  }

  function isLoginBlocked(usernameLower, now = Date.now()) {
    return isBlockedIn(loginFailures, usernameLower, LOGIN_FAIL_LIMIT, now);
  }

  function recordLoginFailure(usernameLower, now = Date.now()) {
    recordFailureIn(loginFailures, usernameLower, now);
  }

  function isAddressBlocked(address, now = Date.now()) {
    return Boolean(address) && isBlockedIn(addressFailures, address, ADDRESS_FAIL_LIMIT, now);
  }

  function recordAddressFailure(address, now = Date.now()) {
    if (address) recordFailureIn(addressFailures, address, now);
  }

  function resetLoginFailuresForTest() {
    loginFailures.clear();
    addressFailures.clear();
  }

  function getLoginFailureSnapshotForTest() {
    return { size: loginFailures.size, keys: [...loginFailures.keys()] };
  }

  return {
    pruneLoginFailures, isLoginBlocked, recordLoginFailure, isAddressBlocked, recordAddressFailure,
    resetLoginFailuresForTest, getLoginFailureSnapshotForTest,
    clearAccountFailures: (usernameLower) => loginFailures.delete(usernameLower),
  };
}
