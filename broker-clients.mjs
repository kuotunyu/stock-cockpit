async function createSdk() {
  const { FubonSDK } = await import("fubon-neo");
  return new FubonSDK();
}

// 同一帳號與憑證版本共用建立中的連線。清理只處理被撤下的那一代。
export function createBrokerClients({
  brokerCertFilePath, withPromiseTimeout, isCurrent, makeSdk = createSdk,
}) {
  const clients = new Map();

  async function logout(sdk) {
    if (typeof sdk?.logout !== "function") return;
    try {
      await withPromiseTimeout(Promise.resolve(sdk.logout()), 3000, "富邦登出");
    } catch {
      console.warn("[Stock1] 富邦 session 清理失敗");
    }
  }

  async function closeFubonClient(userId, expectedStockClient) {
    const entry = clients.get(userId);
    if (!entry || (expectedStockClient && entry.stockClient !== expectedStockClient)) return;
    clients.delete(userId);
    entry.stopStream?.();
    if (entry.sdk) await logout(entry.sdk);
    else await entry.promise.catch(() => {});
  }

  async function closeAllFubonClients() {
    await Promise.allSettled([...clients.keys()].map(id => closeFubonClient(id)));
  }

  function checkVersion(userId, updatedAt) {
    if (!isCurrent(userId, updatedAt)) throw new Error("券商設定已失效，請重新連線");
  }

  async function connect(entry, credentials, userId) {
    const assertActive = () => {
      if (clients.get(userId) !== entry) throw new Error("券商連線已取消");
      checkVersion(userId, entry.updatedAt);
    };
    const certFile = brokerCertFilePath(credentials);
    if (!certFile) {
      throw new Error("憑證檔設定是舊格式（完整路徑）。請到「更多 → 富邦 API」把憑證放進 .data/certs/ 後重新儲存（填檔名即可）。");
    }
    const sdk = await makeSdk();
    try {
      assertActive();
      await withPromiseTimeout(
        Promise.resolve(sdk.login(credentials.personalId, credentials.password, certFile, credentials.certPassword)),
        8000,
        "富邦登入",
      );
      assertActive();
      await withPromiseTimeout(Promise.resolve(sdk.initRealtime()), 8000, "富邦即時行情初始化");
      const stockClient = sdk.marketdata.restClient.stock;
      assertActive();
      Object.assign(entry, { sdk, stockClient });
      return stockClient;
    } catch (error) {
      await logout(sdk);
      throw error;
    }
  }

  async function getFubonStockClient(credentials, userId, updatedAt = "") {
    checkVersion(userId, updatedAt);
    const existing = clients.get(userId);
    if (existing?.updatedAt === updatedAt) return existing.stockClient ?? existing.promise;
    if (existing) {
      await closeFubonClient(userId);
      return getFubonStockClient(credentials, userId, updatedAt);
    }
    const entry = { updatedAt };
    clients.set(userId, entry);
    entry.promise = connect(entry, credentials, userId).catch(error => {
      if (clients.get(userId) === entry) clients.delete(userId);
      throw error;
    });
    return entry.promise;
  }

  function readyClient(id) {
    const entry = clients.get(id);
    return entry?.sdk && isCurrent(id, entry.updatedAt) ? entry : null;
  }

  function stopSessionStream(session) {
    const entry = clients.get(session.userId);
    if (entry?.streamSession === session.id) entry.stopStream?.();
  }

  function stopAllStreams() {
    for (const entry of clients.values()) entry.stopStream?.();
  }

  return { getFubonStockClient, closeFubonClient, closeAllFubonClients, readyClient, stopSessionStream, stopAllStreams };
}
