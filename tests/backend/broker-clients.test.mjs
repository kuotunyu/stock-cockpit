import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { createBrokerClients } from "../../broker-clients.mjs";
import { createBrokerFeed } from "../../broker-feed.mjs";
import { FubonSDK } from "../helpers/fake-broker.mjs";

function fixture() {
  const created = [];
  const versions = new Map([["u", "v1"], ["other", "v1"]]);
  const pool = createBrokerClients({
    isCurrent: (id, version) => versions.get(id) === version,
    brokerCertFilePath: () => "sample.pfx",
    withPromiseTimeout: promise => promise,
    makeSdk() {
      const sdk = new FubonSDK();
      sdk.logouts = 0;
      sdk.logout = () => sdk.logouts++;
      created.push(sdk);
      return sdk;
    },
  });
  const get = (id = "u", version = versions.get(id)) => pool.getFubonStockClient({}, id, version);
  return { pool, created, versions, get };
}

test("同帳號併發登入共用一次初始化，跨帳號分開，關閉可重複呼叫", async () => {
  const { pool, created, get } = fixture();
  const [a, b, other] = await Promise.all([get(), get(), get("other")]);
  assert.equal(a, b);
  assert.notEqual(a, other);
  assert.equal(created.length, 2);
  await Promise.all([pool.closeAllFubonClients(), pool.closeAllFubonClients()]);
  assert.deepEqual(created.map(sdk => sdk.logouts), [1, 1]);
  assert.equal(pool.readyClient("other"), null);
});

test("舊登入晚於新憑證完成，不可覆寫或清掉新連線", async () => {
  const { pool, created, versions, get } = fixture();
  const started = Promise.withResolvers();
  const finish = Promise.withResolvers();
  const old = get();
  created[0].login = () => { started.resolve(); return finish.promise; };
  await started.promise;
  versions.set("u", "v2");
  const closing = pool.closeFubonClient("u");
  const current = await get();
  finish.resolve();
  await assert.rejects(old, /取消/);
  await closing;
  await assert.rejects(get("u", "v1"), /失效/);
  assert.equal(await get(), current);
  assert.deepEqual(created.map(sdk => sdk.logouts), [1, 0]);
  await pool.closeAllFubonClients();
});

test("舊行情失敗不能關掉新版 REST 連線，初始化失敗後可重試", async () => {
  const { pool, created, versions, get } = fixture();
  const pending = get();
  created[0].initRealtime = () => { throw new Error("offline"); };
  await assert.rejects(pending, /offline/);
  assert.equal(pool.readyClient("u"), null);
  const previous = await get();
  versions.set("u", "v2");
  const next = await get();
  await pool.closeFubonClient("u", previous);
  assert.equal(pool.readyClient("u").stockClient, next);
  assert.deepEqual(created.map(sdk => sdk.logouts), [1, 1, 0]);
  await pool.closeAllFubonClients();
});

test("只關閉同 Session 的串流，冷卻滿五秒換新 socket，撤銷憑證即停止送值", async t => {
  const { pool, versions, get } = fixture();
  t.after(() => pool.closeAllFubonClients());
  await get();
  let now = 100;
  const feed = createBrokerFeed({
    clock: () => now, readyClient: pool.readyClient, sessionActive: () => true,
    jsonResponse: (response, status) => { response.status = status; },
  });
  const open = () => {
    const response = new EventEmitter();
    response.writeHead = status => { response.status = status; };
    response.flushHeaders = () => {};
    response.end = () => { response.closed = true; };
    response.frames = [];
    response.write = data => { response.frames.push(data); return true; };
    feed({ request: { headers: { accept: "text/event-stream" } }, response,
      requestUrl: new URL("http://localhost/?code=2330"), auth: { user: { id: "u" }, session: { id: "s" } } });
    return response;
  };
  const first = open();
  await new Promise(resolve => setImmediate(resolve));
  const socket = pool.readyClient("u").sdk.marketdata.webSocketClient.stock;
  pool.stopSessionStream({ userId: "u", id: "other" });
  assert.equal(first.closed, undefined);
  assert.equal(open().status, 429);
  pool.stopSessionStream({ userId: "u", id: "s" });
  assert.equal(first.closed, true);
  now += 4999;
  assert.equal(open().status, 429);
  now++;
  const second = open();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(second.status, 200);
  const next = pool.readyClient("u").sdk.marketdata.webSocketClient.stock;
  assert.notEqual(socket, next);
  assert.equal(second.frames.length, 2);
  versions.delete("u");
  next.emit("message", "{}");
  assert.equal(second.closed, true);
  assert.equal(second.frames.length, 2);
  assert.equal(open().status, 409);
});
