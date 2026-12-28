import {OPEN,END} from "./model.mjs";
const $ = selector => document.querySelector(selector);
const frame = $("iframe"), play = $("#play"), seek = $("#seek"), scene = $("#scene"), hint = $("#hint");
const format = t => new Date(OPEN+(t+28800)*1000).toISOString().slice(11,19);
let queue = Promise.resolve();
let t = 3580, running = false, last = 0, elapsed = 0;
function run(value) {
  running = value;
  play.textContent = running ? "暫停" : t===END ? "重播" : "播放";
  last = performance.now();
  elapsed = 0;
}
function record(event) {
  const table = $("tbody");
  const row = table.insertRow(0);
  const {time,offline,price,trigger,asOf,armed} = event;
  const status = offline ? "中斷" : trigger ? "已觸發" : !armed ? "未啟用" : time===10840 ? "重建基準" : "監看中";
  for (const text of [format(time),offline||!asOf?"—":format((Date.parse(asOf)-OPEN)/1000),offline?"—":price??"—",status]) {
    row.insertCell().textContent = text;
  }
  if (table.rows.length>12) table.deleteRow(-1);
  hint.classList.toggle("fault",offline);
  hint.textContent = offline ? "模擬斷線 · 保留前價，12:00:40 重新連線" :
    event.closed ? "收盤 · 2330 收在 "+price+"，可查看明細與提醒紀錄" :
    time>=10840 && time<10870 ? "重連首筆只建立基準，跳價不算穿越" :
    time>=7180 && time<7300 ? "盤中急跌 · 點進個股查看高低價和漲跌幅" :
    time>=10790 && time<10800 ? "即將斷線 · 觀察 2330 重連後是否誤報" :
    trigger ? "2330 已於 "+format((Date.parse(trigger)-OPEN)/1000)+" 向上穿越 1,220 · 查看紀錄" :
    armed ? "2330 監看中 · 向上穿越 1,220 時提醒" : "點選股票查看明細，或搜尋 2382 加入自選";
}
function move(target,jump=false) {
  queue = queue.then(()=>advance(target,jump)).catch(()=>{
    run(false);
    hint.textContent = "重播中斷，請按重設重新開始";
  });
  return queue;
}
async function advance(target,jump) {
  if (jump) $("tbody").replaceChildren();
  do {
    t = jump ? target : Math.min(target,t+5);
    record(await frame.contentWindow.advance(t,jump,t===target));
  } while (t<target);
  seek.value = t;
  $("#clock").textContent = format(t);
  seek.setAttribute("aria-valuetext",format(t));
  if (t===END) run(false);
}
function tick(ms) {
  if (running) {
    elapsed += Math.min(250,ms-last)*Number($("#speed").value);
    const steps = Math.floor(elapsed/5000);
    if (steps>0) {
      elapsed -= steps*5000;
      move(Math.min(END,t+steps*5));
    }
  }
  last = ms;
  requestAnimationFrame(tick);
}
async function init() {
  if (!frame.contentWindow.advance) { hint.textContent="載入失敗，請重新整理頁面"; return; }
  await move(t,true);
  play.disabled = false;
  play.onclick = async () => {
    if (t===END) await move(0,true);
    run(!running);
  };
  $("#step").onclick = () => {run(false); if (t<END) move(t+5);};
  $("#reset").onclick = () => location.reload();
  $("#log").onclick = () => {run(false); $("dialog").showModal();};
  scene.onchange = async () => {
    run(false);
    await move(Number(scene.value),true);
    scene.value = "";
    run(true);
  };
  seek.oninput = () => {
    run(false);
    hint.textContent = "放開以跳至 "+format(Number(seek.value));
  };
  seek.onchange = () => {run(false); scene.value=""; move(Number(seek.value),true);};
  document.addEventListener("visibilitychange",()=>{ if(document.hidden) run(false); });
  scene.value = "";
  run(!document.hidden && !matchMedia("(prefers-reduced-motion: reduce)").matches);
  requestAnimationFrame(tick);
}
if (frame.contentWindow.advance) init();
else window.addEventListener("replay-ready",init,{once:true});
