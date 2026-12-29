import test from "node:test";
import assert from "node:assert/strict";
import { createFundamentalsCache, loadWithLastGood } from "../../market-cache.mjs";
import { mapLimit, singleFlight } from "../../request-scheduler.mjs";
import { fetchJson, fetchJsonWithRetry } from "../../upstream-json.mjs";

test("日期 A、B、A 交錯，A 只抓一次，失敗後可重試", async () => {
  const tasks = new Map();
  const started = [];
  const read = key => singleFlight(tasks, key, () => {
    started.push(key);
    if (key === "A") throw new Error("busy");
    return key;
  });
  const a = read("A");
  const b = read("B");
  assert.equal(read("A"), a);
  await assert.rejects(a, /busy/);
  assert.equal(await b, "B");
  assert.deepEqual(started, ["A", "B"]);
  assert.equal(tasks.size, 0);
  assert.equal(await singleFlight(tasks, "A", () => 42), 42);
});

test("清除後重新查詢，舊工作的 finally 不會移除新的請求", async () => {
  const tasks = new Map();
  const gate = Promise.withResolvers();
  const old = singleFlight(tasks, "key", () => "old");
  tasks.clear();
  const next = singleFlight(tasks, "key", () => gate.promise);
  await old;
  assert.equal(tasks.get("key"), next);
  gate.resolve("new");
  assert.equal(await next, "new");
  assert.equal(tasks.size, 0);
});

test("限制並行數且結果保持輸入順序", async () => {
  let active = 0;
  let peak = 0;
  const gates = [Promise.withResolvers(), Promise.withResolvers()];
  const work = mapLimit([1, 2, 3], 2, async (value, index) => {
    peak = Math.max(peak, ++active);
    if (index < 2) await gates[index].promise;
    active--;
    return value * 2;
  });
  gates[1].resolve();
  await new Promise(resolve => setImmediate(resolve));
  gates[0].resolve();
  assert.deepEqual(await work, [2, 4, 6]);
  assert.equal(peak, 2);
  await assert.rejects(mapLimit([1], 0, () => 1), RangeError);
});

test("基本面同來源並行讀取共享一次呼叫，過期空回應保留舊值並揭露狀態", async () => {
  const cache = createFundamentalsCache();
  const read = cache.fetchFundamentalsSource;
  const data = new Map([["2330", 123]]);
  let calls = 0;
  const load = () => { calls++; return data; };
  const results = await Promise.all(Array.from({ length: 20 }, () => read("eps", 60000, load)));
  assert.ok(results.every(result => result === data));
  assert.equal(await read("eps", 60000, load), data);
  assert.equal(calls, 1);
  cache.resetFundamentalsSourceCacheForTest({ expireOnly: true });
  assert.equal(await read("eps", 60000, () => new Map()), data);
  assert.equal(cache.fundamentalsSourceState("eps").status, "stale");
  await read("revenue", 60000, () => { throw new Error("down"); });
  assert.equal(cache.fundamentalsSourceState("revenue").status, "unavailable");
  await read("eps", 60000, load);
  assert.equal(cache.fundamentalsSourceState("eps").status, "fresh");
  assert.equal(calls, 2);
});

test("主檔到期、失敗退避與恢復以完成時間計算", async t => {
  let now = 1000;
  t.mock.method(Date, "now", () => now);
  const state = { value: null };
  let attempts = 0;
  const read = () => loadWithLastGood(state, { ttlMs: 100, retryMs: 20, load: async () => {
    now += 5;
    if (++attempts === 2) throw new Error("503");
    return { attempts };
  } });
  const [a, b] = await Promise.all([read(), read()]);
  assert.equal(a.value, b.value);
  now = 1104;
  assert.equal((await read()).status, "fresh");
  now++;
  assert.deepEqual(await read(), { status: "stale", value: a.value, error: "503" });
  now = 1129;
  assert.equal((await read()).status, "stale");
  now++;
  assert.equal((await read()).value.attempts, 3);
  assert.equal(state.lastError, "");
});

test("回應本文逾時保留主機資訊，零次重試不重送", async t => {
  const timeout = new DOMException("timeout", "TimeoutError");
  const request = t.mock.method(globalThis, "fetch", async () => ({
    ok: true, json: async () => { throw timeout; },
  }));
  await assert.rejects(fetchJson("https://source.example/data"), /逾時.*source.example/);
  await assert.rejects(fetchJsonWithRetry("https://source.example/data", {}, 0), /逾時/);
  assert.equal(request.mock.callCount(), 2);
});
