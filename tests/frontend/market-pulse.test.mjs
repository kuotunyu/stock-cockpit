import test from "node:test";
import assert from "node:assert/strict";
import { createAppWindow } from "../helpers/dom-harness.mjs";

const now = Date.parse("2026-09-07T10:00:00+08:00");
const quote = { code:"2330", price:100, change:0, asOf:new Date(now).toISOString(),
  sourceKind:"realtime", priceOrigin:"mis-z", source:"MIS" };

test("觀察池只計本輪確認成交，區分平盤、缺漏、備援與過期", async t => {
  const app = await createAppWindow();
  t.after(app.cleanup);
  app.evalIn("isTaiwanMarketSession = () => true; quoteMonitor = newQuoteMonitor('official')");
  const rows = [quote, { ...quote, code:"2317", change:2 }, { ...quote, code:"2454", change:-3 },
    ...[{priceOrigin:"yahoo"}, {priceOrigin:"mis-pz"}, {quoteMissing:true}, {priceStale:true},
      {price:null}, {change:null}, {asOf:"2026-09-07T01:00:00Z"}].map((v,i) => ({...quote,code:String(i),...v}))];
  app.win.recordWatchRound(rows, now);
  const r = app.win.poolSnapshot([...rows,{ ...quote, code:"9999" }],now,true);
  assert.deepEqual([r.count,r.up,r.flat,r.down,r.mean],[3,1,1,1,-1/3]);
  app.evalIn("networkOffline = true");
  assert.equal(app.win.poolSnapshot(rows,now,true).mean,null);
});

test("休市只比較最新同日，族群採等權，缺產業與缺量分開處理", async t => {
  const app = await createAppWindow();
  t.after(app.cleanup);
  const close = { ...quote, sourceKind:"daily-close", priceOrigin:"daily-close", asOf:"2026-09-04" };
  const r = app.win.poolSnapshot([{...close,quoteIndustry:"甲",total:0,change:2},
    {...close,code:"2317",quoteIndustry:"甲",total:500,change:-4},
    {...close,code:"2454",total:null}, {...close,asOf:"2026-09-03"},
    {...close,asOf:"2026-09-07T03:00:00Z"}, {...quote,priceOrigin:"yahoo"}],now,false);
  assert.equal(r.count,3);
  const { sectors,unknown,leaders } = app.win.poolRankings(r.eligible,"volume");
  assert.deepEqual([sectors.length,sectors[0].mean,unknown],[1,-1,1]);
  assert.deepEqual(Array.from(leaders,x=>x.value),[500,0]);
  assert.equal(app.win.poolRankings(r.eligible,"move").leaders[0].stock.code,"2317");
  assert.equal(app.win.poolRankings(r.eligible,"turnover").leaders.length,0);
});
