/* global stocks, priceAlertsState, crossSamples, watchRound, quoteMonitor, dataState */
import { OPEN, END, disconnected, symbols, quote, chart, ledger } from "./model.mjs";
import samples from "./samples.mjs";

let time = 3580;
const now = () => OPEN+time*1000;
const WallDate = Date;
window.Date = class extends WallDate {
  constructor(...args) { super(...(args.length ? args : [now()])); }
  static now() { return now(); }
  toLocaleString(locale,options) {
    return super.toLocaleString(locale,{timeZone:"Asia/Taipei",...options});
  }
};
function memory() {
  const map = new Map();
  return {getItem:key=>map.get(key)??null,setItem:(key,value)=>map.set(key,String(value)),removeItem:key=>map.delete(key),clear:()=>map.clear()};
}
for (const name of ["localStorage","sessionStorage"]) Object.defineProperty(window,name,{value:memory()});
Object.defineProperty(window,"Notification",{value:undefined});
Object.defineProperty(navigator,"serviceWorker",{value:null});
localStorage.setItem("stock1-selected-code-v1",JSON.stringify({date:"2026-09-07",code:"2330"}));

const visitor = {id:"replay",username:"replay",displayName:"重播訪客",role:"user"};
const preset = () => ({id:"replay-cross",code:"2330",op:">=",price:1220,active:true,cross:true,history:[],createdAt:new Date(OPEN).toISOString()});
const store = new Map([
  ["watchlists",{ok:true,rev:1,lists:{1:symbols.slice(0,8).map(s=>s.code),2:["2382","3034","2303"],3:[]}}],
  ["alerts",{ok:true,rev:1,alerts:[preset()]}],
  ["trade-plans",{ok:true,rev:1,schemaVersion:1,plans:[]}],
  ["trades",samples.trades]
]);
let notes = [], noteId = 0;
function answer(url, method, body) {
  const route = url.pathname.slice(5);
  const q = url.searchParams;
  const code = q.get("code");
  const symbol = symbols.find(s=>s.code===code);
  const generatedAt = new Date().toISOString();
  if (store.has(route)) {
    const old = store.get(route);
    if (method==="PUT") {
      if (body.rev!==old.rev) return {ok:false,error:"請重讀資料"};
      const next = {...old,...body,rev:old.rev+1};
      if (route==="trades") {
        next.portfolio = ledger(next.records);
        if (!next.portfolio.ok) return next.portfolio;
      }
      store.set(route,next);
    }
    return store.get(route);
  }
  switch (route) {
    case "auth/me": return {ok:true,user:visitor,warnings:{}};
    case "market-session": return {ok:true,stock:{tradingDay:true,date:"20260907"},warnings:[]};
    case "quotes": {
      if (disconnected(time)) return {ok:false,error:"重播斷線"};
      const codes = (q.get("codes")||"").split(",");
      const quotes = symbols.filter(s=>codes.includes(s.code)).map(s=>quote(s,time));
      return {ok:true,quotes,sourceKey:"official",source:"合成行情",generatedAt,realtimeCount:quotes.length,warnings:[]};
    }
    case "markets": {
      if (disconnected(time)) return {ok:false,error:"重播斷線"};
      const data = structuredClone(samples.markets);
      data.markets.tx = {...data.markets.futures,key:"tx"};
      delete data.markets.futures;
      data.generatedAt = generatedAt;
      data.source = "合成行情";
      for (const market of Object.values(data.markets)) {
        const base = market.price-market.change;
        const change = Math.round(quote(symbols[0],time).change*4+70*Math.cos(time/350));
        Object.assign(market,{source:data.source,price:base+change,change,changePct:change/base*100,asOf:generatedAt});
      }
      return data;
    }
    case "symbols": return {ok:true,generatedAt,results:symbols.filter(s=>(s.code+s.name).includes(q.get("q")||""))
      .map(s=>disconnected(time)?s:quote(s,time))};
    case "technical-analysis": return symbol ? chart(symbol,q.get("period")) : {ok:false,error:"請選擇重播清單中的股票"};
    case "company": return {ok:true,code,summary:"合成資料，僅供互動體驗"};
    case "instrument-profile": return {ok:true,status:"unknown"};
    case "notes":
    case "notes/recent": {
      if (method==="POST") notes.unshift({...body,id:String(++noteId),author:visitor.displayName,createdAt:generatedAt,canManage:true});
      if (method==="DELETE") notes = notes.filter(n=>n.id!==q.get("id"));
      return {ok:true,notes:notes.filter(n=>!(code||body.code)||n.code===(code||body.code))};
    }
    case "swing": if (q.get("scenario")==="strongContinuation") return samples["swing?scenario=strongContinuation"]; break;
  }
  return Object.hasOwn(samples,route) ? samples[route] : {ok:false,error:"此功能需要正式後端，重播未提供"};
}
window.fetch = async (path, options={}) => {
  const url = new URL(path,location.href);
  if (url.origin!==location.origin || !url.pathname.startsWith("/api/")) throw Error("Replay only");
  const data = answer(url,options.method||"GET",JSON.parse(options.body||"{}"));
  return new Response(JSON.stringify(data),{status:data.ok===false?400:200,headers:{"Content-Type":"application/json",Date:new Date().toUTCString()}});
};

const script = document.createElement("script");
script.src = "app.js";
await new Promise((resolve,reject)=>{
  script.onload = resolve;
  script.onerror = reject;
  document.head.append(script);
});
// The player owns polling. Navigation, quote merging and alert evaluation stay in app.js.
window.refreshLiveData = window.refreshBackgroundPriceAlerts = async () => {};
await window.replayBoot;
// Overnight picks can expand the tracked set and invalidate the concurrent boot request.
// Prime all rows before computing the initial sparklines and enabling playback.
if (!await window.loadMarketData({renderNow:false})) await window.loadMarketData({renderNow:false});
const demo = () => priceAlertsState.alerts.find(a=>a.id==="replay-cross");
window.advance = async (next,seek,paint) => {
  const offline = disconnected(next);
  const changed = offline!==disconnected(time);
  time = next;
  if (seek) {
    watchRound.clear();
    crossSamples.clear();
    Object.assign(quoteMonitor,window.newQuoteMonitor("official"));
    for (const stock of stocks) {
      stock.asOf = "";
      const s = symbols.find(item=>item.code===stock.code);
      stock.spark = [];
      const end = offline ? 10795 : time;
      if (s) for (let at=Math.max(0,end-390); at<=end; at+=30) {
        if (!disconnected(at)) stock.spark.push(quote(s,at).price);
      }
    }
    const alert = demo();
    if (alert) {
      Object.assign(alert,preset(),{triggeredAt:null});
      store.get("alerts").alerts = structuredClone(priceAlertsState.alerts);
    }
  }
  if (changed) window.dispatchEvent(new Event(offline?"offline":"online"));
  if (!offline || seek) {
    const cursor = time;
    if (offline) time = 10795;
    await window.loadMarketData({renderNow:false,live:true});
    if (paint) await window.loadMarketSummary({renderNow:false});
    time = cursor;
    if (offline) crossSamples.clear();
  }
  if (paint) {
    window.syncQuotePhaseCopy();
    window.renderLiveDataUpdate();
  }
  const stock = stocks.find(s=>s.code==="2330");
  return {time,offline,asOf:stock?.asOf,price:stock?.price,trigger:demo()?.triggeredAt,armed:demo()?.active,
    count:dataState.quoteCount,closed:time===END};
};

if (new URLSearchParams(location.search).has("faults")) {
  const { createExperiment } = await import("./fault-engine.mjs");
  window.experiment = createExperiment(seconds=>{ time = seconds; },preset);
  if (parent!==window) parent.dispatchEvent(new Event("experiment-ready"));
} else if (parent!==window) parent.dispatchEvent(new Event("replay-ready"));
