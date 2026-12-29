import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { streamTrades, tradeTick } from "../../broker-stream.mjs";
import { bootServer } from "../helpers/test-server.mjs";

const code = "2330";
const message = (patch, now = Date.now()) => ({ event: "data", channel: "trades",
  data: { symbol: code, time: now * 1000, serial: 1, price: 100, size: 3, ...patch } });

test("正式成交限定本檔、當日、合理價量與微秒時間", () => {
  const now = Date.parse("2026-09-07T10:00:00+08:00");
  for (const patch of [{ symbol: "2317" }, { time: now }, { time: (now - 31000) * 1000 },
    { time: (now + 3000) * 1000 }, { price: null }, { price: -2 }, { size: 0 }, { serial: null },
    { isTrial: true }, { isDelayedOpen: true }, { intradayOddLot: true }]) {
    assert.equal(tradeTick(message(patch, now), code, now), null);
  }
  assert.equal(tradeTick(message({}, now), code, now).price, 100);
});

test("僅訂閱成交，確認前不送值，過濾重複及逆序，session 失效立即關閉", async t => {
  const socket = new EventEmitter();
  const response = new EventEmitter();
  const frames = [];
  let valid = true, closed = 0, released = 0;
  response.write = s => frames.push(JSON.parse(s.slice(6)));
  response.end = () => response.emit("close");
  socket.connect = async () => {};
  socket.disconnect = () => closed++;
  socket.subscribe = params => { socket.params = params; };
  const stop = streamTrades({ socket, response, code, valid: () => valid, release: () => released++ });
  t.after(stop);
  await Promise.resolve();
  assert.deepEqual(socket.params, { symbol: code, channel: "trades" });
  const send = m => socket.emit("message", JSON.stringify(m));
  send(message({}));
  assert.equal(frames.length, 0);
  send({ event: "subscribed", data: { channel: "trades", symbol: code } });
  const now = Date.now();
  send(message({ secret: "hidden" }, now));
  send(message({}, now));
  send(message({ serial: 2 }, now - 1));
  send(message({ serial: 3, price: 102 }, now));
  assert.deepEqual(frames.map(x => x.kind), ["ready", "trade", "trade"]);
  assert.equal(frames[1].secret, undefined);
  valid = false;
  send(message({ serial: 4 }));
  assert.equal(frames.length, 3);
  assert.equal(closed, 1);
  assert.equal(released, 1);
});

test("成交時間與主機時鐘不符時通知瀏覽器，同一原因只送一次，恢復後可再通知", async t => {
  const socket = new EventEmitter();
  const response = new EventEmitter();
  const frames = [];
  response.write = s => frames.push(JSON.parse(s.slice(6)));
  response.end = () => {};
  socket.connect = async () => {};
  socket.disconnect = () => {};
  socket.subscribe = () => {};
  t.after(streamTrades({ socket, response, code, valid: () => true, release: () => {} }));
  await Promise.resolve();
  // 固定在台北白天，「落後 40 秒」才不會剛好跨日。
  const now = Date.parse("2026-09-07T10:00:00+08:00");
  t.mock.method(Date, "now", () => now);
  const send = m => socket.emit("message", JSON.stringify(m));
  send({ event: "subscribed", data: { channel: "trades", symbol: code } });
  send(message({ time: (now + 5000) * 1000 }, now));
  send(message({ time: (now + 6000) * 1000 }, now));
  send(message({ time: (now - 40000) * 1000 }, now));
  send(message({ serial: 5 }, now));
  send(message({ serial: 6, time: (now + 5000) * 1000 }, now));
  // 試撮、別檔與其他交易日不是時鐘問題。
  send(message({ time: (now + 5000) * 1000, serial: 7, isTrial: true }, now));
  send(message({ time: (now + 5000) * 1000, serial: 8, symbol: "2317" }, now));
  send(message({ time: (now + 86400000) * 1000, serial: 9 }, now));
  assert.deepEqual(frames.map(x => x.reason || x.kind), ["ready", "ahead", "late", "trade", "ahead"]);
  assert.ok(frames.every(x => x.kind === "heartbeat" || x.code === code));
});

test("行情入口要求登入、同源與已建立的本人券商連線", async t => {
  const srv = await bootServer({ routes: [] });
  t.after(srv.close);
  const url = "/api/broker/stream?code=2330";
  const headers = { accept: "text/event-stream" };
  assert.equal((await srv.raw(url, { headers })).status, 401);
  assert.equal((await srv.api(url, { headers: { ...headers, origin: "https://example.org" } })).status, 403);
  assert.equal((await srv.api(url + ",2317", { headers })).status, 400);
  for (const suffix of ["&code=2330", "&code=", "&code=abc", Array.from({length:8},(_,i) => "&code=100"+i).join("")]) {
    assert.equal((await srv.api(url+suffix, { headers })).status, 400);
  }
  assert.equal((await srv.api(url + "&code=0050", { headers })).status, 409);
  assert.equal((await srv.api(url, { headers })).status, 409);
});

test("部分確認逾時保留健康訂閱，晚到確認可恢復，序號與時鐘拒絕逐檔隔離", async t => {
  t.mock.timers.enable({apis:["setTimeout","setInterval"]});
  const now = Date.parse("2026-09-07T10:00:00+08:00");
  t.mock.method(Date, "now", () => now);
  const frames = [];
  const socket = new EventEmitter(), response = new EventEmitter();
  response.write = line => frames.push(JSON.parse(line.slice(6)));
  response.end = socket.connect = socket.disconnect = () => {};
  socket.subscribe = params => { socket.params = params; };
  const codes = [code,"0050"];
  t.after(streamTrades({socket,response,codes,valid:()=>true,release(){}}));
  await Promise.resolve();
  assert.deepEqual(socket.params,{channel:"trades",symbols:codes});
  const emit = value => socket.emit("message",JSON.stringify(value));
  const confirm = symbol => emit({event:"subscribed",data:{channel:"trades",symbol}});
  confirm(code);
  confirm(code);
  confirm("9999");
  emit(message({symbol:"0050"},now));
  t.mock.timers.tick(12000);
  assert.deepEqual(frames.map(x=>x.kind),["ready","heartbeat","unconfirmed"]);
  assert.equal(frames.at(-1).code,"0050");
  emit(message({},now));
  confirm("0050");
  for (const symbol of codes) {
    emit(message({symbol,serial:2},now+5000));
    emit(message({symbol,serial:3},now+5000));
    emit(message({symbol,serial:2},now));
    emit(message({symbol,serial:2},now));
  }
  assert.deepEqual(frames.filter(x=>x.kind==="trade").map(x=>x.code),[code,code,"0050"]);
  assert.deepEqual(frames.filter(x=>x.kind==="rejected").map(x=>x.code),codes);
});
