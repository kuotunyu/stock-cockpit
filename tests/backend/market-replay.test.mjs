import test from "node:test";
import assert from "node:assert/strict";
import { END, symbols, quote, chart, ledger } from "../../replay/model.mjs";

test("隨機跳轉只看到當時為止的高低價，回到開盤不洩漏午盤",()=>{
  for (const symbol of symbols) {
    const close = quote(symbol,END);
    let low=Infinity,high=-Infinity,volume=0;
    for (let t=0;t<=END;t+=5) {
      const q=quote(symbol,t);
      low=Math.min(low,q.price);
      high=Math.max(high,q.price);
      assert.equal(q.low,low);
      assert.equal(q.high,high);
      assert.ok(q.volumeLots>=volume);
      volume=q.volumeLots;
    }
    assert.deepEqual(quote(symbol,END),close);
    for (const period of ["day","week","month"]) {
      const {candles}=chart(symbol,period);
      assert.equal(candles.at(-1).close,close.previousClose);
      assert.equal(candles.at(-1).date,"2026/09/04");
    }
  }
});
test("模擬帳本只計手動填寫的費稅，賣超拒絕整筆更新",()=>{
  const buy={side:"buy",code:"2330",date:"2026-09-07",createdAt:"09:00",price:1200,shares:100,feeAmountTwd:20};
  const sell={...buy,side:"sell",createdAt:"10:00",price:1220,shares:50,taxAmountTwd:10};
  assert.equal(ledger([sell]).ok,false);
  const result=ledger([sell,buy]);
  assert.equal(result.holdings[0].cost,60010);
  assert.equal(Math.round(result.realized[0].pnl),960);
});
