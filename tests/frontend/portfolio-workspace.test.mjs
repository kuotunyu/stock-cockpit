import test from "node:test";
import assert from "node:assert/strict";
import { createAppWindow } from "../helpers/dom-harness.mjs";
import { portfolioSample } from "../helpers/portfolio-sample.mjs";

test("配置採同口徑分母，缺價仍可看成本，前五之外合併且不變更原順序", async t => {
  const app = await createAppWindow();
  t.after(app.cleanup);
  const rows = Array.from({length:8},(_,i)=>({holding:{code:String(i),cost:10},value:i || null}));
  const mix = app.win.portfolioSlices(rows,"value");
  assert.deepEqual([mix.total,mix.count,mix.slices.length,mix.slices.at(-1).amount],[28,7,6,3]);
  assert.equal(mix.slices[0].weight,25);
  assert.equal(app.win.portfolioSlices(rows,"cost").total,80);
  assert.equal(app.win.portfolioSlices(rows.slice(0,1),"value").count,0);
  assert.equal(app.win.portfolioSlices([{holding:{cost:0}}],"cost").slices[0].weight,null);
  assert.equal(rows[0].holding.code,"0");
});

test("只彙總買賣費稅，保留零值，舊資料缺欄不推算總額", async t => {
  const app = await createAppWindow();
  t.after(app.cleanup);
  const {records} = portfolioSample();
  const e = app.win.ledgerExpenses([...records,{side:"dividend",fee:500},{side:"corporateAction"}]);
  assert.deepEqual([e.buys,e.sells,e.fees,e.taxes,e.estimated],[5,1,319,64,6]);
  const old = [{side:"sell",feeAmountTwd:0,fee:100,tax:null}];
  const x = app.win.ledgerExpenses(old);
  assert.deepEqual([x.fees,x.missingFee,x.missingTax,x.legacy],[0,0,1,1]);
  assert.match(app.win.renderLedgerExpenses(old),/合計（元）<b>—/);
});
