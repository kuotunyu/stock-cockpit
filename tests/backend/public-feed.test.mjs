import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { setImmediate as turn } from "node:timers/promises";
import { classify, summarize } from "../../scripts/public-feed-probe.mjs";
import { createQuoteProviders } from "../../quote-providers.mjs";
import { createMisFeed } from "../../mis-feed.mjs";
import { mapLimit } from "../../request-scheduler.mjs";

const now = Date.parse("2026-12-29T10:01:00+08:00");
const quote = {symbol:"2317.TW",regularMarketPrice:105,regularMarketTime:now/1000-10};
const yahoo = meta => ({chart:{result:[{meta}]}});
const row = {c:"2330",ex:"tse",d:"20261229",t:"10:00:59",z:"101",y:"100"};

test("取樣分開計算有效成交、缺價、非當日、時間異常與錯誤代號", () => {
  const mis = patch => classify("mis",{rtcode:"0000",msgArray:[{...row,...patch}]},"2330",now);
  assert.equal(mis({}).ageMs,1000);
  assert.equal(mis({z:"-",pz:"99"}).status,"no-trade");
  assert.equal(mis({t:""}).status,"no-time");
  assert.equal(mis({d:"20261228"}).status,"other-day");
  assert.equal(mis({t:"10:01:03"}).status,"ahead");
  assert.equal(mis({ex:"otc"}).status,"missing");
  assert.equal(classify("yahoo",yahoo(quote),"2330",now).status,"invalid");
  assert.equal(classify("yahoo",yahoo({...quote,symbol:"2330.TW"}),"2330",now).ageMs,10000);
});

test("重算收盤樣本，重複時間不能當成多次價格更新", async () => {
  const report = JSON.parse(await readFile(new URL("../../docs/benchmarks/public-feed-20261229.json",import.meta.url)));
  assert.deepEqual(summarize(report.rounds),report.summary);
  assert.deepEqual(report.summary.map(s=>s.medianResponseMs),[399,399,695.5,692.5]);
  assert.ok(report.summary.every(s=>s.observed===6 && s.distinctTimes===1));
  for (const r of report.rounds.flat()) for (const v of Object.values(r.values)) {
    assert.equal(Date.parse(r.receivedAt)-Date.parse(v.quoteAt),v.ageMs);
  }
});

function provider(fetchJson) {
  return createQuoteProviders({
    mapLimit, fetchJson, dataSourceLabels:{official:"官方"},
    getReferenceData:async()=>({byCode:new Map([["2317",{code:"2317",exchange:"TWSE",price:90,priceOrigin:"daily-close",rawDate:"20261228"}]])}),
    fetchMisQuotesBudgeted:async()=>({rows:[row],heldRows:new Map(),throttledCodes:new Set(),staleServed:0}),
    getCompanyDirectory:async()=>({issuedShares:new Map()}), quoteExpiry:()=>Date.now()+9500,
    peekDividendSchedule:()=>null, computeTurnoverPct:()=>null,
  }).getQuotes;
}

test("同批 Yahoo 慢 6 秒，優先批與後批在 1500 ms 提交 MIS，晚到資料只供下一輪使用", async t => {
  t.mock.timers.enable({apis:["Date","setTimeout"],now});
  const gate = Promise.withResolvers();
  let calls = 0;
  const read = provider(async () => {calls++;return gate.promise;});
  const codes = ["2330","2317"];
  const results = [];
  const requests = [[1,false],[0,true],[0,false]].map(([priority,live],i) =>
    read(codes,priority,live).then(data => { results[i] = {data,elapsed:Date.now()-now}; }));
  await turn();
  t.mock.timers.tick(1499);
  await turn();
  assert.equal(results.length,0);
  t.mock.timers.tick(1);
  await turn();
  assert.equal(results.length,2);
  for (const {data,elapsed} of results) {
    assert.equal(elapsed,1500);
    assert.equal(data.dataQuality.deferredFallbacks,1);
    assert.deepEqual(data.quotes.map(q=>q.priceOrigin),["mis-z","daily-close"]);
    assert.match(data.warnings.join(" "), /Yahoo/);
  }
  const snapshot = JSON.stringify(results);
  t.mock.timers.tick(4500);
  gate.resolve(yahoo(quote));
  await Promise.all(requests);
  assert.equal(results[2].elapsed,6000);
  assert.equal(JSON.stringify(results.slice(0,2)),snapshot);
  t.mock.timers.tick(4000);
  const next = await read(codes,1);
  assert.equal(next.quotes[1].priceOrigin,"yahoo");
  assert.equal(next.dataQuality.deferredFallbacks,0);
  assert.equal(next.realtimeCount,1);
  assert.equal(calls,1);
});

test("錯誤代號不能覆蓋收盤，無官方底稿的 Yahoo 仍帶原代號", async t=>{
  t.mock.timers.enable({apis:["Date"],now});
  const read=provider(async()=>yahoo({...quote,symbol:"2454.TW"}));
  const result=await read(["2317","2454"],1);
  assert.deepEqual(result.quotes.map(q=>[q.code,q.priceOrigin]),[["2317","daily-close"],["2454","yahoo"]]);
});

test("僅剩一個 MIS 請求額度時，保留熱股並讓其餘通道輪替，不加發請求",async()=>{
  for (const known of [true,false]) {
    const requests = [];
    const codes = Array.from({length:100},(_,i)=>String(3000+i));
    const reference={byCode:new Map(known ? codes.map(c=>[c,{exchange:"TWSE"}]) : [])};
    let clock=now;
    const feed=createMisFeed({clock:()=>clock, fetchJson:async url=>{
      requests.push(new URL(url).searchParams.get("ex_ch").split("|"));
      return {rtcode:"0000",msgArray:[]};
    }});
    feed.configureMisBudgetForTest({capacity:1,refillMs:10000,ttlMs:10000});
    await feed.fetchMisQuotesBudgeted(codes.slice(0,25),reference,25);
    for(let i=0;i<2;i++) {
      clock+=10000;
      await feed.fetchMisQuotesBudgeted(codes,reference,25);
    }
    assert.equal(requests.length,3);
    const per=known?1:2;
    const reserved=Math.floor(25/per)*per;
    assert.equal(requests[1].length,50);
    assert.deepEqual(requests[1].slice(0,reserved),requests[0].slice(0,reserved));
    assert.deepEqual(requests[2].slice(0,reserved),requests[0].slice(0,reserved));
    assert.ok(requests[2].slice(reserved).every(c=>!requests[1].includes(c)));
  }
});
