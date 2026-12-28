const $ = selector=>document.querySelector(selector);
const scenarios = {
  old:["舊報價倒序","第二筆報價比第一筆早 10 秒。檢查 1,225 是否蓋過較新的 1,210。"],
  missing:["成交價缺漏","第二筆沒有成交價。前價仍可顯示，但下一筆要先重新建立基準。"],
  duplicate:["重複成交序號","第二筆沿用序號 1，卻攜帶不同的價格。觀察哪一筆成交能通過串流過濾。"],
  clock:["裝置時鐘偏差","調整裝置時間，再切換校正。報價比判定時間快超過 2 秒時，提醒會暫停。", -180],
  delay:["官方快照延遲","第二筆晚到。快照超過 120 秒視為舊報價，連續取樣間隔超過 60 秒就不能確認穿越。",135],
  late:["券商逐筆延遲","逐筆成交最多容許落後 30 秒。把延遲改為 30 秒、31 秒，比較提醒結果。",31],
  disconnect:["串流斷線","第二筆抵達前斷線，第三筆重新訂閱。觀察重連首筆為何不能證明穿越。"]
};
const frame = $("iframe");
const stamp = iso=>iso ? new Date(Date.parse(iso)+28800000).toISOString().slice(11,19) : "—";
let active="old", position=1, rows=[], timer;
const button = (label,onClick)=>{
  const el = document.createElement("button");
  el.textContent=label;
  el.onclick=onClick;
  return el;
};
function stop() {
  clearInterval(timer);
  timer=null;
  $("#play").textContent="逐筆播放";
}
function chart() {
  if (!rows.length) return;
  const width=$("#chart").clientWidth;
  const height=width<500?145:172;
  const x=i=>width*(i+.5)/5;
  const y=p=>height-24-(p-1210)*(height-54)/20;
  const svg=[`<rect x="${x(position)-width*.086}" width="${width*.172}" y="8" height="${height-14}" rx="9" fill="#1c3542"/>`];
  for(const p of [1210,1220,1230]){
    svg.push(`<path d="M0 ${y(p)}H${width}" stroke="${p===1220?"#9db4c5":"#29404e"}" stroke-dasharray="5 5"/>
      <text x="0" y="${y(p)-8}" font-size="12.5" fill="#b9cbd6">${p}</text>`);
  }
  for(const key of ["price","shown"]){
    const input=key==="price";
    const color=input?"#ffca7d":"#63e6c5";
    rows.forEach((row,i)=>{
      const p=row[key],prev=rows[i-1]?.[key];
      if(p===null) return;
      if(prev!=null) svg.push(`<path d="M${x(i-1)} ${y(prev)}L${x(i)} ${y(p)}" stroke="${color}" stroke-width="${input?4:2}" stroke-dasharray="${input?"6 6":"none"}"/>`);
      svg.push(`<circle cx="${x(i)}" cy="${y(p)}" r="${input?7:4}" fill="${input?"#111f2a":color}" stroke="${color}" stroke-width="2"/>`);
    });
  }
  $("#chart").innerHTML=`<svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none">${svg.join("")}</svg>`;
}
function focusStep(i) {
  position=i;
  const row=rows[i];
  $("#state").textContent=row.fired?"穿越已確認":row.trigger?"已觸發過":row.baseline==null?"等待重新取樣":"監看中";
  $("#reason").textContent=row.reason;
  $("#count").textContent=`事件 ${i+1} / 5`;
  for(const k of ["event","received","device","decision"]) $("#"+k).textContent=stamp(row[k]);
  for(const k of ["price","shown","baseline"]) $("#"+k).textContent=row[k]??"—";
  $("#fired").textContent=row.fired?"是":"否";
  $("pre").textContent=JSON.stringify(row,null,2);
  $("#prev").disabled=i===0;
  $("#next").disabled=i===4;
  [...$("#steps").children].forEach((el,j)=>el.setAttribute("aria-pressed",String(j===i)));
  chart();
}
function selectStep(i) {stop();focusStep(i);}
function calculate() {
  stop();
  const param=Number($("#amount").value);
  $("#value").textContent=param+" 秒";
  const run=frame.contentWindow.experiment;
  const config={fault:active,delay:param,skew:param,correct:$("#correct").checked};
  const normal=run({...config,control:true}).find(row=>row.fired)?.received;
  rows=run(config);
  const actual=rows.find(row=>row.fired)?.received;
  $("#normal").textContent=stamp(normal);
  $("#actual").textContent=actual?stamp(actual):"未觸發";
  const delta=(Date.parse(actual)-Date.parse(normal))/1000;
  $("#diff").textContent=actual?(delta===0?"相同":(delta>0?"+":"")+delta+" 秒"):"—";
  $("#steps").replaceChildren(...rows.map((row,i)=>{
    const el=button(stamp(row.received).slice(3),()=>selectStep(i));
    el.setAttribute("aria-label",`事件 ${i+1}，收到時間 ${stamp(row.received)}，${row.reason}`);
    const tag=document.createElement("small");
    tag.textContent=row.fired?"觸發":i===1?"注入":row.trigger?"完成":row.baseline==null?"暫停":"取樣";
    el.append(tag);
    return el;
  }));
  focusStep(1);
}
function choose(key) {
  active=key;
  const [name,guide,start]=scenarios[key];
  $("#name").textContent=name;
  $("#source").textContent=["duplicate","late","disconnect"].includes(key)?"券商逐筆":"官方快照";
  $("#guide").textContent=guide;
  $("#tuning").hidden=start===undefined;
  $("#sync").hidden=key!=="clock";
  $("#correct").checked=true;
  $("#parameter").textContent=key==="clock"?"裝置偏差":"額外延遲";
  Object.assign($("#amount"),{min:key==="clock"?-300:0,max:key==="clock"?300:180,value:start??0});
  for (const el of $("#cases").children) el.setAttribute("aria-pressed",String(el.dataset.case===key));
  calculate();
}
function init() {
  Object.entries(scenarios).forEach(([key,[name]],i)=>{
    const el=button(name,()=>{history.replaceState(null,"","#"+key);choose(key);});
    const id=document.createElement("span");
    id.textContent="0"+(i+1);
    el.prepend(id);
    el.dataset.case=key;
    $("#cases").append(el);
  });
  $("#amount").oninput=calculate;
  $("#correct").onchange=calculate;
  $("#reset").onclick=()=>choose(active);
  $("#next").onclick=()=>selectStep(position+1);
  $("#prev").onclick=()=>selectStep(position-1);
  $("#play").onclick=()=>{
    if(timer) return stop();
    focusStep(0);
    $("#play").textContent="暫停";
    timer=setInterval(()=>{
      focusStep(position+1);
      if(position===4) stop();
    },1300);
  };
  document.addEventListener("visibilitychange",()=>{if(document.hidden) stop();});
  window.addEventListener("resize",chart);
  choose(Object.hasOwn(scenarios,location.hash.slice(1))?location.hash.slice(1):active);
}
if (frame.contentWindow.experiment) init();
else window.addEventListener("experiment-ready",init,{once:true});
setTimeout(()=>{
  if(!rows.length) {
    $("#name").textContent="實驗尚未啟動";
    $("#reason").textContent="請確認網路連線，並在前景重新載入本頁。";
  }
},15000);
