import test from "node:test";
import assert from "node:assert/strict";
import { createAppWindow } from "../helpers/dom-harness.mjs";

test("隔日摘要遵守隱藏設定，風險與缺分數不被誤標", async t => {
  const app = await createAppWindow();
  t.after(app.cleanup);
  app.evalIn(`state.showSurveillance=false;
    overnightState.groups={volumeDanger:[{code:"1111",surveillance:true},{code:"2222"}]}`);
  assert.equal(app.win.getOvernightTopPick("volumeDanger").code,"2222");
  const html = app.win.renderFocusPickCard("volumeDanger",{
    name:"A",code:"2222",score:null,fillRisk:"limit-up-locked",riskTags:["<svg>"]
  });
  assert.match(html,/漲停鎖死/);
  assert.doesNotMatch(html,/<meter|<svg>/);
  app.evalIn("overnightState.groups.volumeDanger.pop()");
  assert.equal(app.win.getOvernightTopPick("volumeDanger"),null);
});

test("淨盈虧比排序保留零、缺值在後、不修改原排名，無有效價差不畫色帶", async t => {
  const app = await createAppWindow();
  t.after(app.cleanup);
  app.evalIn("state.showSurveillance=false");
  const picks = [null,0,2,3,1].map((rrNet,i)=>({code:String(i),name:"<測試>",plan:{rrNet},surveillance:i===3}));
  assert.deepEqual(Array.from(app.win.radarRows(picks,"net"),p=>p.code),["2","4","1","0"]);
  assert.deepEqual(Array.from(app.win.radarRows(picks,"rank"),p=>p.code),["0","1","2","4"]);
  assert.doesNotMatch(app.win.radarRow(picks[0]),/0\.00|--entry|<測試>/);
  assert.match(app.win.radarRow(picks[1]),/0\.00/);
  assert.equal(app.win.radarRows([...picks,...picks],"net").length,5);
});
