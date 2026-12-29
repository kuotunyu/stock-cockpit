export async function fetchJson(url, options = {}) {
  // 一定要有逾時：上游「連線成功但永不回應」時，若沒有這層，single-flight 快取
  // 會存住永不 resolve 的 promise，整個面板卡到重開伺服器為止。
  const { timeoutMs = 20000, ...rest } = options;
  try {
    const response = await fetch(url, {
      ...rest,
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        "accept": "application/json,text/plain,*/*",
        "user-agent": "Stock1 local dashboard/0.1",
        ...rest.headers,
      },
    });
    if (!response.ok) {
      throw new Error(`${response.status} ${response.statusText}`);
    }
    // 標頭已到，讀取回應本文仍可能逾時。
    return await response.json();
  } catch (error) {
    if (error?.name === "TimeoutError" || error?.cause?.name === "TimeoutError") {
      throw new Error(`上游回應逾時（超過 ${Math.round(timeoutMs / 1000)} 秒）：${new URL(url).host}`, { cause: error });
    }
    throw error;
  }
}

export function withPromiseTimeout(promise, timeoutMs, label = "操作") {
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label}逾時（超過 ${Math.round(timeoutMs / 1000)} 秒）`)), timeoutMs);
  });
  return Promise.race([Promise.resolve(promise), deadline]).finally(() => clearTimeout(timer));
}

export async function fetchJsonWithRetry(url, options = {}, retries = 1) {
  try {
    return await fetchJson(url, options);
  } catch (error) {
    if (retries <= 0) throw error;
    await new Promise((resolve) => setTimeout(resolve, 900));
    return fetchJsonWithRetry(url, options, retries - 1);
  }
}
